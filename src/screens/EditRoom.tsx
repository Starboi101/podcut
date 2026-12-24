import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { EpisodeTitle, EpisodeTop } from '../components/EpisodeHeader'
import { Ghost } from '../components/Ghost'
import { ExportSheet } from '../components/ExportSheet'
import { Icon } from '../components/Icon'
import { Sheet } from '../components/Sheet'
import { useToast } from '../components/Toast'
import { analyse } from '../lib/audio'
import {
  bufferFor,
  clipEnd,
  clipLen,
  cutRange,
  editWords,
  mixDown,
  srcAt,
  tightenPauses,
  trimTo,
  muteRange,
  tileLen,
  wordSpan,
  type EditWord,
  startDoc,
  docLength,
  duplicate,
  editTranscript,
  Engine,
  exportWav,
  loadDoc,
  remove,
  saveDoc,
  snap,
  splitAt,
  updateClip,
  updateTrack,
  addTrack as addTrackTo,
  removeTrack,
  type Clip,
  type EditDoc,
  type Track,
  type TrackId,
  type TrackKind,
} from '../lib/edit'
import { BEDS, bedAudio, peaksOf, roomToneFrom } from '../lib/beds'
import { SFX, sfxAudio } from '../lib/sfx'
import { animate, ghostAt, parts, reset, takeOver, useDrag, useEdgeBack } from '../lib/gestures'
import { clamp, rubber, styleAll } from '../lib/motion'
import { audioRoom, putAudio, useData } from '../lib/store'
import { isPending, RoomError, saveEditAsVersion } from '../lib/editSave'
import { fmt, haptic, plural, uid } from '../lib/util'
import { isWide, useWide } from '../lib/wide'
import Missing from './Missing'
import { canEdit as roleCanEdit, roleWord, useRole } from '../lib/teams'

const LANE_MIN = 38 // how far tracks shrink so they all stay in view
const LANE_EMPTY = 36
const GAP = 4
const RULER = 22
// The track names' column and the tallest a track gets. A laptop has room for
// whole names and bigger waves.
const headWidth = (wide: boolean) => (wide ? 168 : 100)
const laneMax = (wide: boolean) => (wide ? 96 : 54)

// Where each track sits. Empty tracks take less room, and the ones with audio
// share what's left of `room` (the visible height).
function laneLayout(doc: EditDoc, room: number, max: number) {
  const used = new Set(doc.clips.map((c) => c.track))
  const empty = doc.tracks.filter((x) => !used.has(x.id)).length
  const full = doc.tracks.length - empty
  const each = full ? Math.floor((room - RULER - empty * (LANE_EMPTY + GAP)) / full) - GAP : max
  const tall = Math.max(LANE_MIN, Math.min(max, each))
  let top = RULER
  const lanes = doc.tracks.map((x) => {
    const lane = { top, height: used.has(x.id) ? tall : LANE_EMPTY, empty: !used.has(x.id) }
    top += lane.height + GAP
    return lane
  })
  return { lanes, height: top }
}

type Drag = { id: string; mode: 'move' | 'in' | 'out'; x0: number; y0: number; orig: Clip; base: EditDoc; moved: boolean }

export default function EditRoom() {
  const { id } = useParams()
  const wide = useWide()
  const HEAD = headWidth(wide)
  const LANE = laneMax(wide)
  const d = useData()
  const nav = useNavigate()
  const [toast, flash] = useToast()
  const ep = d.episodes.find((e) => e.id === id)
  const versions = useMemo(() => d.versions.filter((v) => v.episodeId === id).sort((a, b) => b.number - a.number), [d.versions, id])
  const latest = versions[0]
  // Only the owner and editors work in the edit room; everyone else suggests on the rough cut.
  const role = useRole(ep?.showId, ep?.id ?? null, ep?.ownerId, d.me.id)
  const allowed = roleCanEdit(role)

  const [doc, setDoc] = useState<EditDoc | null>(null)
  const [past, setPast] = useState<EditDoc[]>([])
  const [future, setFuture] = useState<EditDoc[]>([])
  const [sel, setSel] = useState<string | null>(null)
  const [pps, setPps] = useState(8) // pixels per second
  const [t, setT] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [sheet, setSheet] = useState<null | 'add' | 'export' | 'reset' | 'track' | 'newtrack'>(null)
  const [addTrack, setAddTrack] = useState<TrackId>('')
  const [trackName, setTrackName] = useState('')
  const [newKind, setNewKind] = useState<TrackKind>('voice')
  const [sureRemove, setSureRemove] = useState(false)
  const liveT = useRef(0)
  const posRef = useRef(0) // playhead time while paused
  const scrollEnd = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const overHead = useRef<HTMLSpanElement>(null)
  const [tab, setTab] = useState<'clip' | 'words' | 'sound' | 'fx' | 'tracks'>('clip')
  const [fxPick, setFxPick] = useState<string | null>(null)
  const previewCtx = useRef<AudioContext | null>(null)
  const previewSrc = useRef<AudioBufferSourceNode | null>(null)
  const [wordSel, setWordSel] = useState<[number, number] | null>(null)
  const [exporting, setExporting] = useState(false)
  const [extraPeaks, setExtraPeaks] = useState<Map<string, { peaks: number[]; duration: number }>>(new Map())
  const [viewW, setViewW] = useState(280)
  const [viewH, setViewH] = useState(400)
  const playheadRef = useRef<HTMLSpanElement>(null)
  const wordsApi = useRef<WordsApi | null>(null)
  const timeRef = useRef<HTMLSpanElement>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const engine = useRef(new Engine())
  const scroller = useRef<HTMLDivElement>(null)
  const timeline = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const [snapLine, setSnapLine] = useState<number | null>(null)
  // The edit as it was when a drag began: tracks keep their heights until the clip is let go.
  const [dragBase, setDragBase] = useState<EditDoc | null>(null)
  const dragging = Boolean(dragBase)
  const fileInput = useRef<HTMLInputElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  useEdgeBack(frameRef, '/', Boolean(ep))
  // Pull the edit room down by its header and the rough cut comes forward from behind.
  const pullEls = useRef<ReturnType<typeof parts> | null>(null)
  const PULL = 320
  const pull = useDrag({
    axis: 'y',
    onStart: () => {
      pullEls.current = parts(frameRef.current?.querySelector<HTMLElement>(':scope > .page') ?? null, 'cut')
      const e = pullEls.current
      styleAll([e.page, e.ghost], { transition: 'none', animation: 'none' })
    },
    onMove: (dy) => {
      const e = pullEls.current!
      if (dy < 0) return styleAll([e.page], { transform: `translateY(${rubber(dy, 0) * 0.3}px)` })
      const p = clamp(dy / PULL, 0, 1)
      styleAll([e.page], { transform: `translateY(${dy * 0.85}px) scale(${1 - 0.12 * p})`, borderRadius: '28px', filter: `brightness(${1 - 0.35 * p})` })
      ghostAt(e.ghost, p)
    },
    onEnd: (dy, v) => {
      const e = pullEls.current!
      animate([e.page, e.ghost], 420)
      if (dy > PULL * 0.35 || v > 0.5) {
        engine.current.stop()
        styleAll([e.page], { transform: 'translateY(75%) scale(.82)', opacity: '0' })
        ghostAt(e.ghost, 1)
        takeOver(() => nav(`/e/${id}/cut`, { replace: true }), 280)
      } else {
        styleAll([e.page], { transform: 'none', borderRadius: '0px', filter: 'none' })
        ghostAt(e.ghost, 0)
        reset([e.page, e.ghost], 430)
      }
    },
  })

  // Load or start the edit.
  useEffect(() => {
    if (!ep || !latest || doc || !allowed) return
    void loadDoc(ep.id).then(async (saved) => {
      const start = saved ?? (await startDoc(ep.id, latest))
      setDoc(start)
      const len = docLength(start) || 1
      // Open with the whole edit in view. The tools take the right side on a laptop.
      const wide = isWide()
      const room = wide ? window.innerWidth - Math.min(440, Math.max(360, window.innerWidth * 0.3)) : Math.min(window.innerWidth, 520)
      setPps(Math.max(4, Math.min(40, ((room - headWidth(wide)) * (wide ? 0.72 : 0.62)) / len)))
      start.clips.forEach((c) => void bufferFor(c.audioKey).catch(() => {}))
    })
  }, [ep, latest, doc, allowed])

  // Move the playhead while playing.
  useEffect(() => {
    if (!playing) return
    let raf = 0
    const tick = () => {
      const now = engine.current.time()
      liveT.current = now
      // Move the playhead and clock directly, so the timeline doesn't redraw every frame.
      if (timeRef.current) timeRef.current.textContent = fmt(now)
      const total = doc ? docLength(doc) : 0
      if (overHead.current && total) overHead.current.style.left = `${(now / total) * 100}%`
      if (doc && now >= total) {
        const v = engine.current.stop()
        posRef.current = v
        setT(v)
        setPlaying(false)
        return
      }
      // The playhead stays still and the tracks glide under it.
      if (scroller.current) scroller.current.scrollLeft = now * pps
      wordsApi.current?.show(now)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, doc, pps])
  useEffect(
    () => () => {
      engine.current.stop()
      void previewCtx.current?.close()
    },
    [],
  )

  const restartIfPlaying = useCallback(
    async (next: EditDoc) => {
      if (!engine.current.playing) return
      const now = engine.current.stop()
      await engine.current.play(next, now)
    },
    [],
  )

  const commit = useCallback(
    (next: EditDoc, before?: EditDoc) => {
      if (!doc) return
      const stamped = { ...next, updatedAt: Date.now() }
      setPast((p) => [...p.slice(-60), before ?? doc])
      setFuture([])
      setDoc(stamped)
      void saveDoc(stamped)
      void restartIfPlaying(stamped)
    },
    [doc, restartIfPlaying],
  )

  // Waveform for any source a clip can play, by audio file.
  const peakMap = useMemo(() => {
    const m = new Map<string, { peaks: number[]; duration: number }>()
    for (const v of d.versions) m.set(v.audioKey, { peaks: v.peaks, duration: v.duration })
    for (const i of d.ideas) if (i.audioKey && i.peaks) m.set(i.audioKey, { peaks: i.peaks, duration: i.duration })
    for (const [k, v] of extraPeaks) if (!m.has(k)) m.set(k, v)
    return m
  }, [d.versions, d.ideas, extraPeaks])
  // Beds, room tone and added files have no saved waveform: work one out.
  useEffect(() => {
    if (!doc) return
    const missing = [...new Set(doc.clips.map((c) => c.audioKey))].filter((k) => !peakMap.has(k))
    for (const k of missing)
      void peaksOf(k)
        .then((p) => setExtraPeaks((m) => new Map(m).set(k, p)))
        .catch(() => {})
  }, [doc, peakMap])
  const timeNow = useCallback(() => (engine.current.playing ? engine.current.time() : posRef.current), [])
  // The edit's words, laid on its timeline (only while the Words tab is open).
  const words = useMemo<EditWord[]>(() => (doc && tab === 'words' ? editWords(doc, d.versions) : []), [doc, tab, d.versions])
  const downRef = useRef<(ev: React.PointerEvent, c: Clip, mode: Drag['mode']) => void>(() => {})
  const downStable = useCallback((ev: React.PointerEvent, c: Clip, mode: Drag['mode']) => downRef.current(ev, c, mode), [])

  // Measure the visible part of the tracks, for the fixed playhead and the track heights.
  const hasDoc = Boolean(doc)
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const tl = timeline.current
    const measure = () => {
      setViewW(el.clientWidth)
      if (tl) setViewH(tl.clientHeight)
    }
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    if (tl) ro.observe(tl)
    measure()
    return () => ro.disconnect()
  }, [hasDoc])
  // Zooming keeps the same moment under the playhead.
  useLayoutEffect(() => {
    if (scroller.current && !engine.current.playing) scroller.current.scrollLeft = posRef.current * pps
  }, [pps, viewW])

  if (!d.ready) return null
  if (!ep) return <Missing />
  if (!allowed)
    return (
      <div className="frame">
        <div className="page dark er-page">
          <header className="top" style={{ paddingBottom: 2 }}>
            <EpisodeTop ep={ep} stage="edit" action={<span style={{ width: 40 }} />} />
          </header>
          <main className="scroll" style={{ padding: '12px 20px 40px', display: 'flex', flexDirection: 'column', gap: 14 }}>
            <EpisodeTitle ep={ep} sub="edit room" size={20} />
            <p className="rise" style={{ margin: 0, color: '#B9B5AC', fontSize: 14, lineHeight: 1.5 }}>
              You’re a {roleWord(role).toLowerCase()} here, so the edit room is for the owner and editors.
              {role === 'suggester' ? ' On the rough cut you can suggest cuts and moves, and they decide.' : ' You can listen on the rough cut.'}
            </p>
            <Link to={`/e/${ep.id}/cut`} className="pill light tap" replace>
              Go to the rough cut
            </Link>
          </main>
        </div>
      </div>
    )

  const selected = doc?.clips.find((c) => c.id === sel)
  const nowT = () => (engine.current.playing ? engine.current.time() : posRef.current)
  const length = doc ? docLength(doc) : 0
  const width = Math.max(length + 20, 30) * pps

  const togglePlay = async () => {
    if (!doc) return
    haptic()
    if (playing) {
      const v = engine.current.stop()
      posRef.current = v
      setT(v)
      setPlaying(false)
    } else {
      setBusy('Loading audio')
      try {
        const from = posRef.current >= length - 0.05 ? 0 : posRef.current
        if (from === 0 && scroller.current) scroller.current.scrollLeft = 0
        await engine.current.play(doc, from)
        setPlaying(true)
      } catch {
        flash('Could not load the audio for this edit.')
      }
      setBusy(null)
    }
  }
  const seek = (to: number, smooth = true) => {
    const v = Math.max(0, Math.min(length, to))
    posRef.current = v
    wordsApi.current?.show(v)
    setT(v)
    if (playing && doc) void engine.current.play(doc, v)
    else {
      engine.current.from = v
      scroller.current?.scrollTo({ left: v * pps, behavior: smooth ? 'smooth' : 'auto' })
    }
  }
  // Scrolling the tracks while paused scrubs the playhead.
  const onScroll = () => {
    const sc = scroller.current
    if (!sc || engine.current.playing) return
    let v = Math.max(0, Math.min(length, sc.scrollLeft / pps))
    // The scroll lands on whole pixels: keep an exact seek (a tapped word) if this is just rounding.
    if (Math.abs(v - posRef.current) <= 1.5 / pps) v = posRef.current
    posRef.current = v
    wordsApi.current?.show(v)
    engine.current.from = v
    if (timeRef.current) timeRef.current.textContent = fmt(v)
    if (overHead.current && length) overHead.current.style.left = `${(v / length) * 100}%`
    clearTimeout(scrollEnd.current)
    scrollEnd.current = setTimeout(() => setT(v), 140)
  }
  const undo = () => {
    if (!past.length || !doc) return
    const prev = past[past.length - 1]!
    setPast(past.slice(0, -1))
    setFuture([doc, ...future])
    setDoc(prev)
    void saveDoc(prev)
    void restartIfPlaying(prev)
  }
  const redo = () => {
    if (!future.length || !doc) return
    const next = future[0]!
    setFuture(future.slice(1))
    setPast([...past, doc])
    setDoc(next)
    void saveDoc(next)
    void restartIfPlaying(next)
  }

  // ---- Dragging clips and their edges ----
  const srcMax = (c: Clip) => {
    const v = d.versions.find((x) => x.audioKey === c.audioKey)
    const i = d.ideas.find((x) => x.audioKey === c.audioKey)
    return v?.duration ?? i?.duration ?? c.srcOut
  }
  const onDown = (ev: React.PointerEvent, c: Clip, mode: Drag['mode']) => {
    if (!doc) return
    ev.stopPropagation()
    ;(ev.currentTarget as Element).setPointerCapture(ev.pointerId)
    drag.current = { id: c.id, mode, x0: ev.clientX, y0: ev.clientY, orig: c, base: doc, moved: false }
    setDragBase(doc)
    setSel(c.id)
  }
  downRef.current = onDown
  const onMove = (ev: React.PointerEvent) => {
    const g = drag.current
    if (!g || !doc) return
    const dx = (ev.clientX - g.x0) / pps
    if (!g.moved && Math.abs(ev.clientX - g.x0) < 4 && Math.abs(ev.clientY - g.y0) < 6) return
    g.moved = true
    const o = g.orig
    const tol = 10 / pps
    let p: Partial<Clip> = {}
    if (g.mode === 'move') {
      let at = Math.max(0, o.at + dx)
      const a = snap(g.base, at, o.id, t, tol)
      const b = snap(g.base, at + clipLen(o), o.id, t, tol)
      if (a.snapped) at = a.t
      else if (b.snapped) at = b.t - clipLen(o)
      setSnapLine(a.snapped ? a.t : b.snapped ? b.t : null)
      // Drag up or down to move between tracks.
      const y = ev.clientY - ev.currentTarget.getBoundingClientRect().top
      const below = laneLayout(g.base, viewH, LANE).lanes.findIndex((l) => y < l.top + l.height + GAP / 2)
      const track = doc.tracks[below < 0 ? doc.tracks.length - 1 : below]!.id
      p = { at: Math.max(0, at), track }
    } else if (o.loop) {
      // A looping bed: stretch or shrink it from either end, as long as you like.
      if (g.mode === 'in') {
        const at = Math.max(0, Math.min(clipEnd(o) - 0.5, o.at + dx))
        const tl = tileLen(o)
        p = { at, len: clipEnd(o) - at, off: ((((o.off ?? 0) + at - o.at) % tl) + tl) % tl }
      } else p = { len: Math.max(0.5, clipLen(o) + dx) }
    } else if (g.mode === 'in') {
      const delta = Math.max(-o.srcIn, Math.min(clipLen(o) - 0.3, dx))
      let at = o.at + delta
      const s = snap(g.base, at, o.id, t, tol)
      if (s.snapped && s.t - o.at >= -o.srcIn && s.t - o.at <= clipLen(o) - 0.3) at = s.t
      setSnapLine(s.snapped ? at : null)
      p = { at, srcIn: o.srcIn + (at - o.at) }
    } else {
      let end = Math.min(o.at + (srcMax(o) - o.srcIn), Math.max(o.at + 0.3, clipEnd(o) + dx))
      const s = snap(g.base, end, o.id, t, tol)
      if (s.snapped && s.t > o.at + 0.3 && s.t <= o.at + (srcMax(o) - o.srcIn)) end = s.t
      setSnapLine(s.snapped ? end : null)
      p = { srcOut: o.srcIn + (end - o.at) }
    }
    setDoc(updateClip(g.base, o.id, p))
  }
  const onUp = () => {
    const g = drag.current
    drag.current = null
    setDragBase(null)
    setSnapLine(null)
    if (g?.moved && doc) {
      haptic()
      commit(doc, g.base)
    }
  }

  const peaksFor = (key: string) => peakMap.get(key) ?? null
  // ---- Tools ----
  const doSplit = () => {
    if (!doc) return
    const t = nowT()
    const target = selected && t > selected.at && t < clipEnd(selected) ? selected : doc.clips.find((c) => t > c.at + 0.05 && t < clipEnd(c) - 0.05 && (!selected || c.track === selected.track))
    if (!target) return flash('Move the playhead over a clip to split it.')
    haptic()
    commit(splitAt(doc, target.id, t))
  }
  const doDelete = (ripple: boolean) => {
    if (!doc || !selected) return
    haptic()
    commit(remove(doc, selected.id, ripple))
    setSel(null)
  }
  const doDuplicate = () => {
    if (!doc || !selected) return
    const r = duplicate(doc, selected.id)
    commit(r.doc)
    setSel(r.id)
  }

  const doTrim = (side: 'start' | 'end') => {
    if (!doc || !selected) return
    const t = nowT()
    if (t <= selected.at + 0.05 || t >= clipEnd(selected) - 0.05) return flash('Move the playhead inside the clip to trim it there.')
    haptic()
    const next = trimTo(doc, selected.id, t, side)
    commit(next)
    // Keep the kept part picked.
    if (side === 'start') setSel(next.clips.find((c) => c.track === selected.track && Math.abs(c.at - t) < 0.01)?.id ?? null)
  }

  // ---- Sound effects ----
  const effectsTrack = doc?.tracks.find((x) => x.kind === 'sfx')
  const withEffectsTrack = (base: EditDoc) => {
    if (base.tracks.some((x) => x.kind === 'sfx')) return base
    return addTrackTo(base, 'sfx', 'Effects')
  }
  const previewFx = async (id: string) => {
    haptic()
    setFxPick(id)
    try {
      const { key } = await sfxAudio(id)
      const buf = await bufferFor(key)
      previewSrc.current?.stop()
      previewCtx.current ??= new AudioContext()
      await previewCtx.current.resume()
      const src = previewCtx.current.createBufferSource()
      src.buffer = buf
      src.connect(previewCtx.current.destination)
      src.start()
      previewSrc.current = src
    } catch {
      flash('That sound could not be made on this device.')
    }
  }
  const addFx = async () => {
    if (!doc || !fxPick) return
    const fx = SFX.find((x) => x.id === fxPick)!
    setBusy('fx')
    try {
      const { key, duration } = await sfxAudio(fx.id)
      await bufferFor(key)
      const next = withEffectsTrack(doc)
      const tr = next.tracks.find((x) => x.kind === 'sfx')!
      const c: Clip = { id: uid(), track: tr.id, audioKey: key, name: fx.name, srcIn: 0, srcOut: duration, at: nowT(), gain: 1, fadeIn: 0, fadeOut: 0 }
      haptic()
      commit({ ...next, clips: [...next.clips, c] })
      setSel(c.id)
      flash(`${fx.name} added at ${fmt(c.at)}. Drag it to move it, or pick it to change its volume.`)
    } catch {
      flash('That sound could not be added.')
    }
    setBusy(null)
  }

  // ---- Words ----
  const tapWord = (i: number) => {
    haptic()
    const w = words[i]!
    if (wordSel && i >= wordSel[0] && i <= wordSel[1]) return setWordSel(null)
    // First tap picks a word; a second tap stretches the pick to it.
    if (wordSel && wordSel[0] === wordSel[1] && Math.abs(i - wordSel[0]) < 400) setWordSel([Math.min(i, wordSel[0]), Math.max(i, wordSel[0])])
    else setWordSel([i, i])
    seek(w.s, false)
  }
  const cutWords = () => {
    if (!doc || !wordSel) return
    const [a, b] = wordSpan(words, wordSel[0], wordSel[1])
    const n = wordSel[1] - wordSel[0] + 1
    haptic()
    commit(cutRange(doc, a, b))
    setWordSel(null)
    posRef.current = a
    setT(a)
    flash(`Cut ${n === 1 ? 'a word' : `${n} words`}, ${(b - a).toFixed(1)}s. Undo puts ${n === 1 ? 'it' : 'them'} back.`)
  }
  // Bleep the picked words: their audio goes silent and a tone covers them.
  const bleepWords = async () => {
    if (!doc || !wordSel) return
    const a = Math.max(0, words[wordSel[0]]!.s - 0.02)
    const b = words[wordSel[1]]!.e + 0.02
    setBusy('bleep')
    try {
      const { key, duration } = await sfxAudio('bleep')
      await bufferFor(key)
      const next = withEffectsTrack(muteRange(doc, a, b))
      const tr = next.tracks.find((x) => x.kind === 'sfx')!
      const c: Clip = { id: uid(), track: tr.id, audioKey: key, name: 'Bleep', srcIn: 0, srcOut: duration, at: a, gain: 1, fadeIn: 0.006, fadeOut: 0.006, loop: true, len: b - a, off: 0 }
      haptic()
      commit({ ...next, clips: [...next.clips, c] })
      setWordSel(null)
      flash('Bleeped. Undo takes it back.')
    } catch {
      flash('The bleep could not be made.')
    }
    setBusy(null)
  }
  const tighten = () => {
    if (!doc) return
    const r = tightenPauses(doc, words)
    if (!r.count) return flash('No long pauses to tighten.')
    haptic()
    commit(r.doc)
    setWordSel(null)
    flash(`Tightened ${plural(r.count, 'long pause')}, ${r.saved.toFixed(1)}s shorter.`)
  }

  // ---- Sound: beds and room tone ----
  const musicTrack = doc?.tracks.find((x) => x.kind === 'music')
  const roomTrack = doc?.tracks.find((x) => x.kind === 'room')
  const bedClip = doc?.clips.find((c) => c.loop && c.track === musicTrack?.id)
  const roomClip = doc?.clips.find((c) => c.loop && c.track === roomTrack?.id)
  const voiceLength = doc ? Math.max(0, ...doc.clips.filter((c) => doc.tracks.find((x) => x.id === c.track)?.kind === 'voice').map(clipEnd)) || docLength(doc) : 0
  // Lay a looping sound under the whole edit on a track of `kind`, swapping out
  // the loop that was there.
  const underEverything = (base: EditDoc, kind: 'music' | 'room', audioKey: string, duration: number, name: string, extra: Partial<Clip>) => {
    let next = base
    if (!next.tracks.some((x) => x.kind === kind)) next = addTrackTo(next, kind, kind === 'music' ? 'Music' : 'Room tone')
    const tr = next.tracks.find((x) => x.kind === kind)!
    const c: Clip = { id: uid(), track: tr.id, audioKey, name, srcIn: 0, srcOut: duration, at: 0, gain: 1, fadeIn: 0, fadeOut: 0, loop: true, len: Math.max(1, voiceLength), off: 0, ...extra }
    return { ...next, clips: [...next.clips.filter((x) => !(x.loop && x.track === tr.id)), c] }
  }
  const pickBed = async (id: string) => {
    if (!doc) return
    const bed = BEDS.find((b) => b.id === id)!
    haptic()
    setBusy('bed:' + id)
    try {
      const { key, duration } = await bedAudio(id)
      await bufferFor(key)
      commit(underEverything(doc, 'music', key, duration, bed.name, { fadeIn: 2, fadeOut: 4 }))
      flash(`${bed.name} is under the whole edit. It dips whenever someone talks.`)
    } catch {
      flash('That bed could not be made on this device.')
    }
    setBusy(null)
  }
  const fillRoom = async () => {
    if (!doc || !latest) return
    haptic()
    setBusy('room')
    try {
      const r = await roomToneFrom(latest.audioKey)
      await bufferFor(r.key)
      let next = underEverything(doc, 'room', r.key, r.duration, r.real ? 'Room tone' : 'Quiet room', { fadeIn: 0.5, fadeOut: 1 })
      const rt = next.tracks.find((x) => x.kind === 'room')!
      next = updateTrack(next, rt.id, { gain: 1, muted: false })
      commit(next)
      flash(r.real ? 'Room tone from your own recording now fills every gap.' : 'No quiet moment to learn from, so a soft quiet room fills the gaps.')
    } catch {
      flash('Room tone could not be made.')
    }
    setBusy(null)
  }

  const addSource = async (audioKey: string, name: string, duration: number) => {
    if (!doc) return
    const music = doc.tracks.find((x) => x.id === addTrack)?.kind === 'music'
    const c: Clip = { id: uid(), track: addTrack, audioKey, name, srcIn: 0, srcOut: duration, at: nowT(), gain: 1, fadeIn: music ? 1 : 0, fadeOut: music ? 2 : 0 }
    commit({ ...doc, clips: [...doc.clips, c] })
    setSel(c.id)
    setSheet(null)
    void bufferFor(audioKey).catch(() => flash('That audio could not be read.'))
  }
  const addFile = async (f: File) => {
    setBusy('Reading the file')
    const { duration } = await analyse(f, 10)
    const full = audioRoom(duration)
    if (full) {
      setBusy(null)
      return flash(full)
    }
    const key = await putAudio(f)
    setBusy(null)
    await addSource(key, f.name.replace(/\.[^.]+$/, ''), duration)
  }

  const doExport = async (asVersion: boolean) => {
    if (!doc || !latest) return
    if (playing) {
      engine.current.stop()
      setPlaying(false)
    }
    setBusy('Mixing the edit')
    try {
      if (asVersion) {
        const v = await saveEditAsVersion(ep, doc, d.versions)
        setDoc({ ...doc, fromVersion: v.id })
        setBusy(null)
        setSheet(null)
        flash(`Saved as v${v.number}. Your share link, clips and exports now use it.`)
        return true
      } else {
        const { blob } = await exportWav(doc)
        const a = document.createElement('a')
        a.href = URL.createObjectURL(blob)
        a.download = `${ep.title.replace(/[^\w -]/g, '').slice(0, 40)} edit.wav`
        a.click()
        setBusy(null)
        setSheet(null)
      }
    } catch (e) {
      setBusy(null)
      flash(e instanceof RoomError ? e.message : 'The mix did not finish. Try a shorter edit.')
    }
  }

  const ticks = pps > 20 ? 5 : pps > 8 ? 15 : pps > 3 ? 30 : 60
  const OFF = Math.round(viewW * (wide ? 0.22 : 0.32))
  const openTrack = (tr: Track) => {
    setAddTrack(tr.id)
    setTrackName(tr.name)
    setSureRemove(false)
    setSheet('track')
  }
  const curTrack = doc?.tracks.find((x) => x.id === addTrack)
  const layout = doc ? laneLayout(dragBase ?? doc, viewH, LANE) : null
  const speakers = doc?.tracks.filter((x) => x.kind === 'voice').length ?? 0
  const fromV = versions.find((v) => v.id === doc?.fromVersion)?.number ?? latest?.number

  return (
    <div ref={frameRef} className="frame">
      <Ghost kind="library" />
      {latest && <Ghost kind="cut" title={ep.title} />}
      <div className={'page dark er-page' + (sheet ? ' dimmed' : '')}>
        <header className={'top' + (latest ? ' edit-pull' : '')} style={{ paddingBottom: 2 }} {...(latest ? pull : {})}>
          {latest && <span className="edit-grip" aria-hidden="true" title="Pull down for the rough cut" />}
          <EpisodeTop
            ep={ep}
            stage="edit"
            action={
              latest ? (
                <button className="er-save" onClick={() => setSheet('export')}>
                  Save
                </button>
              ) : (
                <span style={{ width: 40 }} />
              )
            }
          />
        </header>

        {!latest ? (
          <main className="scroll" style={{ padding: '12px 20px 40px', display: 'flex', flexDirection: 'column', gap: 14 }}>
            <EpisodeTitle ep={ep} sub="edit room" size={20} />
            <p className="rise" style={{ margin: 0, color: '#B9B5AC', fontSize: 14, lineHeight: 1.5 }}>
              The edit room lays your latest cut out on tracks, one for each voice. Upload a rough cut first, then come back here.
            </p>
            <Link to={`/e/${ep.id}/upload`} className="pill light tap">
              <Icon name="upload" />
              Upload a rough cut
            </Link>
          </main>
        ) : !doc ? (
          <div className="row" style={{ justifyContent: 'center', padding: 40 }}>
            <span className="spinner" />
          </div>
        ) : (
          <>
            <div className="er-titleblock">
              <span className="er-title">{ep.title}</span>
              <span className="er-ver mono">
                v{fromV} → v{latest.number + 1}
              </span>
            </div>

            <div className="er-tl-wrap">
              <div ref={timeline} className="er-timeline">
                <div className="er-heads" style={{ width: HEAD }}>
                  <div style={{ height: RULER, flexShrink: 0 }} />
                  {doc.tracks.map((tr, li) => (
                    <button key={tr.id} className={'er-head' + (tr.muted ? ' muted' : '') + (layout!.lanes[li]!.empty ? ' bare' : '')} style={{ height: layout!.lanes[li]!.height, marginBottom: GAP }} onClick={() => openTrack(tr)} aria-label={`${tr.name} track settings`}>
                      <span className="er-dot" style={{ background: tr.color }} />
                      <span className="er-name">{tr.name}</span>
                      {tr.muted && <span className="er-sub">muted</span>}
                    </button>
                  ))}
                </div>
                <div ref={scroller} className="er-lanes" onScroll={onScroll}>
                  <div style={{ display: 'flex', width: OFF + width + (viewW - OFF) }}>
                    <div style={{ width: OFF, flexShrink: 0 }} />
                    <div
                      style={{ position: 'relative', width, flexShrink: 0, height: layout!.height }}
                      onPointerMove={onMove}
                      onPointerUp={onUp}
                      onPointerCancel={onUp}
                      onClick={(ev) => {
                        if (drag.current) return
                        const r = ev.currentTarget.getBoundingClientRect()
                        seek((ev.clientX - r.left) / pps)
                        setSel(null)
                      }}
                    >
                      <div className="mono er-ruler" aria-hidden="true" style={{ height: RULER }}>
                        {Array.from({ length: Math.ceil(width / pps / ticks) + 1 }, (_, i) => i * ticks).map((sec) => (
                          <span key={sec} style={{ left: sec * pps }}>
                            {fmt(sec)}
                          </span>
                        ))}
                      </div>
                      {doc.tracks.map((tr, li) => (
                        <div key={tr.id} className="er-lane" style={{ top: layout!.lanes[li]!.top, height: layout!.lanes[li]!.height, opacity: tr.muted ? 0.3 : 1 }}>
                          {doc.clips
                            .filter((c) => c.track === tr.id)
                            .map((c) => (
                              <ClipView key={c.id} c={c} tr={tr} on={sel === c.id} pps={pps} dragging={dragging} peaks={peaksFor(c.audioKey)} onDown={downStable} />
                            ))}
                        </div>
                      ))}
                      {snapLine !== null && <span aria-hidden="true" className="er-snap" style={{ top: RULER - 4, left: snapLine * pps }} />}
                    </div>
                    <div style={{ width: viewW - OFF, flexShrink: 0 }} />
                  </div>
                </div>
              </div>
              <span ref={playheadRef} aria-hidden="true" className="er-playhead" style={{ left: HEAD + OFF }} />
            </div>

            <div className="er-clock">
              <span className="er-tools">
                <button className="er-tool" aria-label="Undo" disabled={!past.length} onClick={undo}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M8 5L4 9l4 4M4 9h10a5.5 5.5 0 010 11H9" />
                  </svg>
                </button>
                <button className="er-tool" aria-label="Redo" disabled={!future.length} onClick={redo}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M16 5l4 4-4 4M20 9H10a5.5 5.5 0 000 11h5" />
                  </svg>
                </button>
              </span>
              <span className="mono">
                <span ref={timeRef}>{fmt(playing ? liveT.current : t)}</span> / {fmt(length)}
              </span>
              <span className="er-tools">
                <button className="er-tool" aria-label="Zoom out" onClick={() => setPps(Math.max(1, pps / 1.6))}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <path d="M6 12h12" />
                  </svg>
                </button>
                <button className="er-tool" aria-label="Zoom in" onClick={() => setPps(Math.min(120, pps * 1.6))}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <path d="M6 12h12M12 6v12" />
                  </svg>
                </button>
              </span>
            </div>
            <div className="er-transport">
              <button className="er-key" aria-label="Back to the start" onClick={() => seek(0)}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true">
                  <path d="M6 5v14M18 5L8 12l10 7z" />
                </svg>
              </button>
              <button className="er-key wide" onClick={doSplit}>
                Split here
              </button>
              <button className="er-key" aria-label={playing ? 'Pause' : 'Play'} onClick={togglePlay}>
                {busy === 'Loading audio' ? (
                  <span className="spinner" />
                ) : playing ? (
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M7 5h4v14H7zM13 5h4v14h-4z" />
                  </svg>
                ) : (
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M7 4.5l13 7.5-13 7.5z" />
                  </svg>
                )}
              </button>
            </div>

            <section className="er-panel">
              {(tab !== 'sound' || musicTrack) && (
                <div className={'er-panel-top er-chips' + (tab === 'clip' && selected ? ' clip' : '')}>
                  {tab === 'clip' && !selected && <span className="er-hint">Whole edit. Pick a clip to change just that one.</span>}
                  {tab === 'clip' && selected && (
                    <>
                      <button className="er-chip" onClick={() => doDelete(true)}>
                        RIPPLE
                      </button>
                      <button className="er-chip" onClick={() => doDelete(false)}>
                        DELETE
                      </button>
                      <button className="er-chip" onClick={doDuplicate}>
                        COPY
                      </button>
                      <button className="er-chip" aria-label="Trim start to here" onClick={() => doTrim('start')}>
                        TRIM START
                      </button>
                      <button className="er-chip" aria-label="Trim end to here" onClick={() => doTrim('end')}>
                        TRIM END
                      </button>
                    </>
                  )}
                  {tab === 'tracks' && (
                    <button
                      className="er-chip"
                      onClick={() => {
                        setNewKind('voice')
                        setTrackName('')
                        setSheet('newtrack')
                      }}
                    >
                      + TRACK
                    </button>
                  )}
                  {tab === 'words' && (
                    <>
                      <button className="er-chip accent-fill" disabled={!wordSel} onClick={cutWords}>
                        {wordSel ? `CUT ${wordSel[1] - wordSel[0] + 1 === 1 ? 'WORD' : `${wordSel[1] - wordSel[0] + 1} WORDS`}` : 'CUT'}
                      </button>
                      <button className="er-chip" disabled={!wordSel || busy === 'bleep'} onClick={bleepWords}>
                        BLEEP
                      </button>
                      <button className="er-chip" onClick={tighten}>
                        TIGHTEN
                      </button>
                    </>
                  )}
                  {tab === 'sound' && musicTrack && (
                    <button className={'er-chip' + (musicTrack.duck !== false ? ' accent' : '')} aria-pressed={musicTrack.duck !== false} onClick={() => commit(updateTrack(doc, musicTrack.id, { duck: musicTrack.duck === false }))}>
                      {musicTrack.duck !== false ? 'DIPS UNDER VOICES' : 'STEADY MUSIC'}
                    </button>
                  )}
                  {tab === 'fx' && (
                    <button className="er-chip accent-fill" disabled={!fxPick || busy === 'fx'} onClick={addFx}>
                      {fxPick ? `ADD AT ${fmt(t)}` : 'TAP TO HEAR'}
                    </button>
                  )}
                </div>
              )}

              <div className={'er-panel-body' + (tab === 'words' || tab === 'sound' || tab === 'fx' || tab === 'tracks' || (tab === 'clip' && selected) ? ' tall' : '')} key={tab}>
                {tab === 'words' && <WordsPanel words={words} sel={wordSel} onTap={tapWord} apiRef={wordsApi} timeNow={timeNow} />}
                {tab === 'sound' && (
                  <>
                    <div className="er-beds" role="list" aria-label="Music beds">
                      {BEDS.map((b) => {
                        const on = bedClip?.name === b.name
                        return (
                          <button key={b.id} role="listitem" className={'er-bed' + (on ? ' on' : '')} aria-pressed={on} onClick={() => (on ? commit({ ...doc, clips: doc.clips.filter((c) => c.id !== bedClip!.id) }) : pickBed(b.id))} disabled={busy?.startsWith('bed:')}>
                            <span className="er-bed-bars" aria-hidden="true">
                              {busy === 'bed:' + b.id ? <span className="spinner" /> : b.bars.map((h, i) => <i key={i} style={{ height: h * 3, animationDelay: `${i * 70}ms` }} />)}
                            </span>
                            <span className="er-bed-name">{b.name}</span>
                            <span className="er-bed-sub mono">{on ? 'ON' : b.sub}</span>
                          </button>
                        )
                      })}
                    </div>
                    {musicTrack && bedClip && <TickSlider label="Music" value={musicTrack.gain} min={0} max={1.5} show={`${Math.round(musicTrack.gain * 100)}%`} accent onChange={(v) => setDoc(updateTrack(doc, musicTrack.id, { gain: v }))} onDone={(before) => commit(doc, before)} doc={doc} />}
                    <button className={'er-roomrow' + (roomClip ? ' on' : '')} onClick={fillRoom} disabled={busy === 'room'}>
                      <span className="er-room-dots" aria-hidden="true">
                        {Array.from({ length: 18 }, (_, i) => (
                          <i key={i} />
                        ))}
                      </span>
                      <span style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, textAlign: 'left' }}>
                        <span className="er-bed-name">{busy === 'room' ? 'Listening for the room…' : roomClip ? 'Room tone fills the gaps' : 'Fill gaps with room tone'}</span>
                        <span className="er-bed-sub mono">{roomClip ? 'TAP TO MAKE IT AGAIN' : 'TAKEN FROM YOUR RECORDING'}</span>
                      </span>
                    </button>
                    {roomTrack && roomClip && <TickSlider label="Room" value={roomTrack.gain} min={0} max={2} show={`${Math.round(roomTrack.gain * 100)}%`} onChange={(v) => setDoc(updateTrack(doc, roomTrack.id, { gain: v }))} onDone={(before) => commit(doc, before)} doc={doc} />}
                  </>
                )}
                {tab === 'fx' && (
                  <>
                    <div className="er-fx" role="list" aria-label="Sound effects">
                      {SFX.map((fx) => (
                        <button key={fx.id} role="listitem" className={'er-bed' + (fxPick === fx.id ? ' on' : '')} aria-pressed={fxPick === fx.id} onClick={() => previewFx(fx.id)}>
                          <span className="er-bed-bars" aria-hidden="true">
                            {fx.shape.map((h, i) => (
                              <i key={i} style={{ height: h * 2.6 }} />
                            ))}
                          </span>
                          <span className="er-bed-name">{fx.name}</span>
                          <span className="er-bed-sub mono">{fx.sub}</span>
                        </button>
                      ))}
                    </div>
                    {effectsTrack ? (
                      <TickSlider label="Effects" value={effectsTrack.gain} min={0} max={1.5} show={`${Math.round(effectsTrack.gain * 100)}%`} accent onChange={(v) => setDoc(updateTrack(doc, effectsTrack.id, { gain: v }))} onDone={(before) => commit(doc, before)} doc={doc} />
                    ) : (
                      <p className="er-hint">Tap a sound to hear it, then add it at the playhead. It lands on its own Effects track.</p>
                    )}
                  </>
                )}
                {tab === 'clip' &&
                  (selected ? (
                    <>
                      <TickSlider label="Volume" value={selected.gain} min={0} max={2} show={`${Math.round(selected.gain * 100)}%`} accent onChange={(v) => setDoc(updateClip(doc, selected.id, { gain: v }))} onDone={(before) => commit(doc, before)} doc={doc} />
                      <TickSlider label="Fade in" value={selected.fadeIn} min={0} max={Math.min(10, clipLen(selected) / 2)} show={`${selected.fadeIn.toFixed(1)}s`} onChange={(v) => setDoc(updateClip(doc, selected.id, { fadeIn: v }))} onDone={(before) => commit(doc, before)} doc={doc} />
                      <TickSlider label="Fade out" value={selected.fadeOut} min={0} max={Math.min(10, clipLen(selected) / 2)} show={`${selected.fadeOut.toFixed(1)}s`} onChange={(v) => setDoc(updateClip(doc, selected.id, { fadeOut: v }))} onDone={(before) => commit(doc, before)} doc={doc} />
                    </>
                  ) : (
                    <>
                      <TickSlider label="Fade in" value={doc.fadeIn ?? 0} min={0} max={Math.max(0.1, Math.min(15, length / 2))} show={`${(doc.fadeIn ?? 0).toFixed(1)}s`} onChange={(v) => setDoc({ ...doc, fadeIn: v })} onDone={(before) => commit(doc, before)} doc={doc} />
                      <TickSlider label="Fade out" value={doc.fadeOut ?? 0} min={0} max={Math.max(0.1, Math.min(15, length / 2))} show={`${(doc.fadeOut ?? 0).toFixed(1)}s`} accent onChange={(v) => setDoc({ ...doc, fadeOut: v })} onDone={(before) => commit(doc, before)} doc={doc} />
                    </>
                  ))}
                {tab === 'tracks' &&
                  doc.tracks.map((tr) => (
                    <div key={tr.id} className="er-trackrow">
                      <span className="er-dot" style={{ background: tr.color }} />
                      <button className="er-trackname" onClick={() => openTrack(tr)}>
                        {tr.name}
                      </button>
                      {tr.kind === 'voice' && (
                        <button className={'er-chip' + (tr.polish ? ' accent' : '')} aria-pressed={!!tr.polish} onClick={() => {
                          commit(updateTrack(doc, tr.id, { polish: !tr.polish }))
                          if (!tr.polish) flash(`${tr.name} polished: rumble cut, clearer, levels evened out.`)
                        }}>
                          {tr.polish ? 'POLISHED' : 'POLISH'}
                        </button>
                      )}
                      <button className={'er-chip' + (tr.muted ? ' accent' : '')} aria-pressed={tr.muted} onClick={() => commit(updateTrack(doc, tr.id, { muted: !tr.muted }))}>
                        {tr.muted ? 'MUTED' : 'MUTE'}
                      </button>
                    </div>
                  ))}
              </div>

              <Overview doc={doc} length={length} t={t} headRef={overHead} onSeek={(f, smooth) => seek(f * length, smooth)} peaksFor={peaksFor} />

              <nav className="er-tabs" aria-label="Edit tools">
                {(
                  [
                    ['clip', 'Clip'],
                    ['words', 'Words'],
                    ['sound', 'Sound'],
                    ['fx', 'Effects'],
                    ['tracks', 'Tracks'],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    aria-current={tab === k ? 'page' : undefined}
                    onClick={() => {
                      setTab(k)
                      if (k !== 'words') setWordSel(null)
                    }}
                  >
                    {label}
                  </button>
                ))}
              </nav>
            </section>
          </>
        )}
      </div>

      <input ref={fileInput} type="file" accept="audio/*" hidden onChange={(e) => e.target.files?.[0] && addFile(e.target.files[0])} />

      <Sheet open={sheet === 'track'} onClose={() => setSheet(null)} label="Track">
        {curTrack && doc && (
          <>
            <div className="row" style={{ gap: 10 }}>
              <span className="er-dot" style={{ background: curTrack.color, width: 14, height: 14 }} />
              <h2 style={{ margin: 0 }}>{curTrack.name}</h2>
            </div>
            <label className="field">
              Name
              <input
                className="input"
                value={trackName}
                onChange={(e) => setTrackName(e.target.value)}
                onBlur={() => trackName.trim() && trackName.trim() !== curTrack.name && commit(updateTrack(doc, curTrack.id, { name: trackName.trim() }))}
                placeholder={curTrack.kind === 'voice' ? 'e.g. Sam, co-host' : 'Music'}
              />
            </label>
            <div className="row" style={{ gap: 8 }}>
              <button className="pill soft" style={{ flex: 1 }} onClick={() => commit(updateTrack(doc, curTrack.id, { muted: !curTrack.muted }))}>
                {curTrack.muted ? 'Unmute' : 'Mute'}
              </button>
              <button className="pill" style={{ flex: 1 }} onClick={() => setSheet('add')}>
                <Icon name="plus" /> Add audio
              </button>
            </div>
            <label className="field">
              Track volume · {Math.round(curTrack.gain * 100)}%
              <input type="range" min={0} max={1.5} step={0.05} value={curTrack.gain} onChange={(e) => setDoc(updateTrack(doc, curTrack.id, { gain: Number(e.target.value) }))} onPointerUp={() => commit(doc)} style={{ width: '100%', accentColor: '#E8542A' }} />
            </label>
            <button
              className="pill soft"
              disabled={doc.tracks.length <= 1}
              style={{ color: sureRemove ? '#fff' : 'var(--accent-ink)', background: sureRemove ? '#E8542A' : undefined }}
              onClick={() => {
                const n = doc.clips.filter((c) => c.track === curTrack.id).length
                if (n && !sureRemove) return setSureRemove(true)
                commit(removeTrack(doc, curTrack.id))
                setSheet(null)
                flash(`Removed ${curTrack.name}. Undo brings it back.`)
              }}
            >
              {sureRemove ? `Remove it and its ${plural(doc.clips.filter((c) => c.track === curTrack.id).length, 'clip')}` : 'Remove this track'}
            </button>
          </>
        )}
      </Sheet>

      <Sheet open={sheet === 'newtrack'} onClose={() => setSheet(null)} label="New track">
        <h2>New track</h2>
        <p>One track per voice keeps everyone easy to find. A solo show needs just one.</p>
        <div className="row" style={{ gap: 6 }}>
          {(
            [
              ['voice', 'A voice'],
              ['music', 'Music'],
              ['room', 'Room tone'],
              ['sfx', 'Effects'],
            ] as [TrackKind, string][]
          ).map(([k, label]) => (
            <button key={k} className={'chip' + (newKind === k ? ' on' : '')} aria-pressed={newKind === k} onClick={() => setNewKind(k)}>
              {label}
            </button>
          ))}
        </div>
        <label className="field">
          Name
          <input className="input" value={trackName} onChange={(e) => setTrackName(e.target.value)} placeholder={newKind === 'voice' ? `e.g. Guest ${Math.max(1, speakers)}` : newKind === 'music' ? 'Music' : newKind === 'sfx' ? 'Effects' : 'Room tone'} />
        </label>
        <button
          className="pill"
          onClick={() => {
            if (!doc) return
            const name = trackName.trim() || (newKind === 'voice' ? `Guest ${Math.max(1, speakers)}` : newKind === 'music' ? 'Music' : newKind === 'sfx' ? 'Effects' : 'Room tone')
            commit(addTrackTo(doc, newKind, name))
            setSheet(null)
            haptic()
          }}
        >
          Add track
        </button>
      </Sheet>

      <Sheet open={sheet === 'add'} onClose={() => setSheet(null)} label="Add audio">
        <h2>Add to {curTrack?.name}</h2>
        <p>It goes in at the playhead ({fmt(t)}).</p>
        <button className="option" onClick={() => fileInput.current?.click()}>
          <span style={{ width: 40, height: 40, borderRadius: 12, background: 'var(--ink)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="upload" />
          </span>
          <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span className="option-title">Choose an audio file</span>
            <span className="option-sub">Music, room tone, a pickup</span>
          </span>
        </button>
        {d.ideas.filter((i) => i.audioKey && i.showId === ep.showId).length > 0 && <p style={{ marginTop: 4 }}>Voice memos from this show</p>}
        <div className="list">
          {d.ideas
            .filter((i) => i.audioKey && i.showId === ep.showId)
            .map((i) => (
              <button key={i.id} className="option" style={{ padding: '10px 14px' }} onClick={() => addSource(i.audioKey!, i.title, i.duration)}>
                <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span className="option-title" style={{ fontSize: 14 }}>
                    {i.title}
                  </span>
                  <span className="option-sub mono">{fmt(i.duration)}</span>
                </span>
                <Icon name="plus" size={16} />
              </button>
            ))}
          {versions.map((v) => (
            <button key={v.id} className="option" style={{ padding: '10px 14px' }} onClick={() => addSource(v.audioKey, `v${v.number} full cut`, v.duration)}>
              <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span className="option-title" style={{ fontSize: 14 }}>
                  Whole v{v.number}
                </span>
                <span className="option-sub mono">{fmt(v.duration)}</span>
              </span>
              <Icon name="plus" size={16} />
            </button>
          ))}
        </div>
        {busy === 'Reading the file' && (
          <div className="row" style={{ gap: 8 }}>
            <span className="spinner" /> Reading the file…
          </div>
        )}
      </Sheet>

      <Sheet open={sheet === 'export'} onClose={() => !busy && setSheet(null)} label="Save the edit">
        <h2>Save the edit</h2>
        <p>Mixes every track into one file. Saving it as a new version puts it in Rough cut, and your share link plays it, with the transcript and notes following the words.</p>
        {busy === 'Mixing the edit' ? (
          <div className="row" style={{ gap: 10, padding: '14px 0' }}>
            <span className="spinner" />
            <span style={{ fontWeight: 600 }}>Mixing the edit…</span>
          </div>
        ) : (
          <>
            <button className="pill" onClick={() => doExport(true)}>
              Save as v{(latest?.number ?? 0) + 1}
            </button>
            <button className="pill soft" onClick={async () => {
                if (!past.length && !isPending(doc, d.versions)) return nav(`/e/${ep.id}/cut?share=1`)
                if (await doExport(true)) nav(`/e/${ep.id}/cut?share=1`)
              }}>
              Save and share
            </button>
            <button
              className="pill soft"
              onClick={() => {
                setSheet(null)
                setExporting(true)
              }}
            >
              Export a clean file
            </button>
            <button className="pill soft" onClick={() => nav(`/e/${ep.id}/cut`)}>
              Go to Rough cut
            </button>
            <button className="er-startover" onClick={() => setSheet('reset')}>
              Start over from v{latest?.number}
            </button>
          </>
        )}
      </Sheet>

      <Sheet open={sheet === 'reset'} onClose={() => setSheet(null)} label="Start over">
        <h2>Start over from v{latest?.number}?</h2>
        <p>This clears your edit and lays v{latest?.number} out again: one track per voice, cut into pieces at the pauses. You can still undo it.</p>
        <button
          className="pill"
          onClick={() => {
            if (!latest || !doc) return
            setSel(null)
            setSheet(null)
            void startDoc(ep.id, latest).then(commit)
          }}
        >
          Start over
        </button>
      </Sheet>
      {doc && (
        <ExportSheet
          open={exporting}
          onClose={() => setExporting(false)}
          title={ep.title}
          show={d.shows.find((s) => s.id === ep.showId)}
          what="the edit"
          lines={editTranscript(doc, d.versions)}
          getAudio={async () => {
            if (engine.current.playing) {
              engine.current.stop()
              setPlaying(false)
            }
            return mixDown(doc)
          }}
        />
      )}
      {toast}
    </div>
  )
}

// The edit as text. Tap a word to pick it (and move the playhead there), tap
// another to stretch the pick, then Cut: the audio goes with the words.
// A red line sits under the word at the playhead and glides along with the
// audio. It is moved straight on the page (no redraw), so it can follow every frame.
type WordsApi = { show: (time: number) => void }
const wordAt = (words: EditWord[], time: number) => {
  // First word that hasn't ended yet (binary search: this runs every frame).
  let lo = 0
  let hi = words.length
  while (lo < hi) {
    const m = (lo + hi) >> 1
    if (words[m]!.e > time) hi = m
    else lo = m + 1
  }
  return lo < words.length ? lo : -1
}
const WordsPanel = memo(function WordsPanel({ words, sel, onTap, apiRef, timeNow }: { words: EditWord[]; sel: [number, number] | null; onTap: (i: number) => void; apiRef: React.MutableRefObject<WordsApi | null>; timeNow: () => number }) {
  const box = useRef<HTMLDivElement>(null)
  const line = useRef<HTMLSpanElement>(null)
  const cur = useRef(-1)
  const lastTop = useRef<number | null>(null)
  const userScroll = useRef(0)

  const place = useCallback(
    (i: number, force = false) => {
      const el = box.current
      const ln = line.current
      if (!el || !ln) return
      if (i === cur.current && !force) return
      el.querySelector('.er-w.now')?.classList.remove('now')
      cur.current = i
      const w = i >= 0 ? el.querySelector<HTMLElement>(`[data-i="${i}"]`) : null
      if (!w) {
        ln.style.opacity = '0'
        lastTop.current = null
        return
      }
      w.classList.add('now')
      // The word's own box, minus the trailing space.
      const r = w.getClientRects()
      const first = r[0]
      const last = r[r.length - 1]!
      const host = el.getBoundingClientRect()
      const left = (first ? first.left : last.left) - host.left
      const top = last.bottom - host.top
      const width = Math.max(6, (first && r.length === 1 ? first.width : last.width) - spaceW(w))
      // Gliding along a line; jumping (no slide back across) when the text wraps.
      const wrap = lastTop.current !== null && Math.abs(lastTop.current - top) > 2
      ln.style.transition = wrap || lastTop.current === null ? 'none' : ''
      ln.style.transform = `translate(${left}px, ${top - 3}px)`
      ln.style.width = `${width}px`
      ln.style.opacity = '1'
      lastTop.current = top
      // Keep the word in view while it plays, unless they just scrolled the text.
      const sc = el.parentElement
      if (sc && Date.now() - userScroll.current > 2500) {
        const sr = sc.getBoundingClientRect()
        const wr = last
        if (wr.bottom > sr.bottom - 36 || wr.top < sr.top + 8) sc.scrollBy({ top: wr.top - sr.top - sr.height * 0.35, behavior: force ? 'auto' : 'smooth' })
      }
    },
    [],
  )

  useEffect(() => {
    apiRef.current = { show: (time) => place(wordAt(words, time)) }
    return () => {
      apiRef.current = null
    }
  }, [apiRef, words, place])
  // A redraw (a new pick, a cut) can wipe the marker class: put it back.
  useLayoutEffect(() => {
    place(wordAt(words, timeNow()), true)
  })
  // Opening the tab: start with the playhead's word in the middle.
  useEffect(() => {
    box.current?.querySelector('.now')?.scrollIntoView({ block: 'center' })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // Text reflows on resize: line up the marker again.
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => place(cur.current, true))
    ro.observe(el)
    return () => ro.disconnect()
  }, [place])
  useEffect(() => {
    const sc = box.current?.parentElement
    if (!sc) return
    const mark = () => (userScroll.current = Date.now())
    sc.addEventListener('wheel', mark, { passive: true })
    sc.addEventListener('touchmove', mark, { passive: true })
    return () => {
      sc.removeEventListener('wheel', mark)
      sc.removeEventListener('touchmove', mark)
    }
  }, [])

  if (!words.length) return <p className="er-hint">No words yet. Add a transcript to the rough cut, and the edit reads like text here.</p>
  const paras: { speaker: string; from: number; to: number }[] = []
  words.forEach((w, i) => {
    const last = paras[paras.length - 1]
    if (last && last.speaker === w.speaker && w.s - words[i - 1]!.e < 2.5) last.to = i
    else paras.push({ speaker: w.speaker, from: i, to: i })
  })
  return (
    <div
      ref={box}
      className="er-words"
      onClick={(e) => {
        const i = (e.target as HTMLElement).dataset.i
        if (i) onTap(Number(i))
      }}
    >
      <span ref={line} className="er-words-line" aria-hidden="true" />
      {paras.map((p) => (
        <p key={p.from}>
          <span className="er-words-who mono">{speakerLabel(p.speaker)}</span>
          {words.slice(p.from, p.to + 1).map((w, k) => {
            const i = p.from + k
            const on = sel && i >= sel[0] && i <= sel[1]
            return (
              <span key={i} data-i={i} className={'er-w' + (on ? ' on' : '') + (w.guess ? ' guess' : '')}>
                {w.w}{' '}
              </span>
            )
          })}
        </p>
      ))}
    </div>
  )
})

// Width of the space after a word, so the line ends with the word.
let spaceCache: { font: string; w: number } | null = null
const spaceW = (el: HTMLElement) => {
  const font = getComputedStyle(el).font
  if (spaceCache?.font === font) return spaceCache.w
  const ctx = document.createElement('canvas').getContext('2d')
  if (!ctx) return 0
  ctx.font = font
  spaceCache = { font, w: ctx.measureText(' ').width }
  return spaceCache.w
}

const speakerLabel = (s: string) => {
  const k = s.trim().toUpperCase()
  return !k || k === 'NARRATION' || k === 'NARRATOR' ? 'HOST' : k
}

// A whole-edit strip under the tools: tap or drag it to jump anywhere.
function Overview({ doc, length, t, headRef, onSeek, peaksFor }: { doc: EditDoc; length: number; t: number; headRef: React.RefObject<HTMLSpanElement | null>; onSeek: (f: number, smooth: boolean) => void; peaksFor: (k: string) => { peaks: number[]; duration: number } | null }) {
  const N = 90
  const bars = useMemo(() => {
    const out = new Array<number>(N).fill(0)
    if (!length) return out
    for (const c of doc.clips) {
      const tr = doc.tracks.find((x) => x.id === c.track)
      if (!tr || tr.muted) continue
      const pk = peaksFor(c.audioKey)
      for (let i = 0; i < N; i++) {
        const at = ((i + 0.5) / N) * length
        if (at < c.at || at > clipEnd(c)) continue
        const src = srcAt(c, at - c.at)
        const v = pk ? (pk.peaks[Math.min(pk.peaks.length - 1, Math.floor((src / (pk.duration || 1)) * pk.peaks.length))] ?? 0.3) : 0.4
        out[i] = Math.max(out[i]!, v * c.gain * tr.gain)
      }
    }
    return out
  }, [doc, length, peaksFor])
  const at = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))
  }
  return (
    <div
      className="er-overview"
      role="slider"
      aria-label="Jump in the edit"
      aria-valuenow={Math.round(length ? (t / length) * 100 : 0)}
      tabIndex={0}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        onSeek(at(e), false)
      }}
      onPointerMove={(e) => e.buttons && onSeek(at(e), false)}
    >
      <svg viewBox={`0 0 ${N} 20`} preserveAspectRatio="none" aria-hidden="true">
        {bars.map((v, i) => {
          const h = Math.max(1.2, Math.min(1, v) * 18)
          return <rect key={i} x={i + 0.35} width={0.3} y={10 - h / 2} height={h} />
        })}
      </svg>
      <span className="er-ov-edge" style={{ left: 3 }} />
      <span className="er-ov-edge" style={{ right: 3 }} />
      <span ref={headRef} className="er-ov-head" style={{ left: `${length ? (t / length) * 100 : 0}%` }} />
    </div>
  )
}

// A flat slider drawn as tick marks with one bright marker. Drag anywhere on it.
function TickSlider({ label, value, min, max, show, accent, onChange, onDone, doc }: { label: string; value: number; min: number; max: number; show: string; accent?: boolean; onChange: (v: number) => void; onDone: (before: EditDoc) => void; doc: EditDoc }) {
  const g = useRef<{ x: number; v: number; w: number; before: EditDoc } | null>(null)
  const f = max > min ? (value - min) / (max - min) : 0
  const set = (v: number) => onChange(Math.max(min, Math.min(max, Math.round(v * 100) / 100)))
  return (
    <div
      className="er-tick"
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={show}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        const r = e.currentTarget.querySelector('.er-ticks')!.getBoundingClientRect()
        g.current = { x: e.clientX, v: value, w: r.width, before: doc }
      }}
      onPointerMove={(e) => {
        if (!g.current) return
        set(g.current.v + ((e.clientX - g.current.x) / g.current.w) * (max - min))
      }}
      onPointerUp={() => {
        if (g.current) onDone(g.current.before)
        g.current = null
      }}
      onPointerCancel={() => (g.current = null)}
      onKeyDown={(e) => {
        const step = (max - min) / 20
        if (e.key === 'ArrowRight') set(value + step)
        if (e.key === 'ArrowLeft') set(value - step)
      }}
      onKeyUp={(e) => (e.key === 'ArrowRight' || e.key === 'ArrowLeft') && onDone(doc)}
    >
      <span className="er-tick-label">{label}</span>
      <span className="er-ticks">
        {Array.from({ length: 13 }, (_, i) => (
          <i key={i} />
        ))}
        <b className={accent ? 'accent' : ''} style={{ left: `${f * 100}%` }} />
      </span>
      <span className="er-tick-value mono">{show}</span>
    </div>
  )
}

// One clip. Memoised so dragging a clip only redraws that clip.
const ClipView = memo(function ClipView({ c, tr, on, pps, dragging, peaks, onDown }: { c: Clip; tr: Track; on: boolean; pps: number; dragging: boolean; peaks: { peaks: number[]; duration: number } | null; onDown: (ev: React.PointerEvent, c: Clip, mode: 'move' | 'in' | 'out') => void }) {
  const w = Math.max(10, clipLen(c) * pps - 3)
  const bars = Math.max(2, Math.min(220, Math.floor(w / 4)))
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={on}
      aria-label={`${tr.name} clip at ${fmt(c.at)}, ${Math.round(clipLen(c))} seconds`}
      className={'er-clip' + (on ? ' on' : '')}
      onPointerDown={(ev) => onDown(ev, c, 'move')}
      onClick={(ev) => ev.stopPropagation()}
      style={{
        left: c.at * pps,
        width: w,
        background: tr.soft,
        ['--c' as string]: tr.color,
        transition: dragging ? 'none' : undefined,
      }}
    >
      {peaks && (
        <svg className="er-wave" viewBox={`0 0 ${bars} 40`} preserveAspectRatio="none" aria-hidden="true">
          {Array.from({ length: bars }, (_, i) => {
            const at = srcAt(c, ((i + 0.5) / bars) * clipLen(c))
            const k = Math.min(peaks.peaks.length - 1, Math.max(0, Math.floor((at / (peaks.duration || 1)) * peaks.peaks.length)))
            const h = Math.max(2, Math.min(38, (peaks.peaks[k] ?? 0.3) * 36 * c.gain))
            return <rect key={i} x={i + 0.32} width={0.36} y={20 - h / 2} height={h} />
          })}
        </svg>
      )}
      <FadeShape len={clipLen(c)} fadeIn={c.fadeIn} fadeOut={c.fadeOut} />
      <span className="er-clip-name">{c.name}</span>
      {on && (
        <>
          <span aria-label="Trim start" role="slider" aria-valuenow={Math.round(c.srcIn)} className="er-trim in" onPointerDown={(ev) => onDown(ev, c, 'in')} />
          <span aria-label="Trim end" role="slider" aria-valuenow={Math.round(c.srcOut)} className="er-trim out" onPointerDown={(ev) => onDown(ev, c, 'out')} />
        </>
      )}
    </div>
  )
})

function FadeShape({ len, fadeIn, fadeOut }: { len: number; fadeIn: number; fadeOut: number }) {
  if (!fadeIn && !fadeOut) return null
  const a = (fadeIn / len) * 100
  const b = 100 - (fadeOut / len) * 100
  return (
    <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}>
      <path d={`M0 100 L${a} 0 L${b} 0 L100 100`} fill="rgba(255,255,255,0.10)" stroke="rgba(255,255,255,0.55)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
