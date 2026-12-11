import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { EpisodeTitle, EpisodeTop } from '../components/EpisodeHeader'
import { Ghost } from '../components/Ghost'
import { Icon } from '../components/Icon'
import { Sheet } from '../components/Sheet'
import { useToast } from '../components/Toast'
import { analyse } from '../lib/audio'
import {
  bufferFor,
  clipEnd,
  clipLen,
  docFromVersion,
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
import { animate, ghostAt, parts, reset, takeOver, useDrag, useEdgeBack } from '../lib/gestures'
import { clamp, rubber, styleAll } from '../lib/motion'
import { putAudio, saveEpisode, saveVersion, useData } from '../lib/store'
import { fmt, haptic, plural, uid } from '../lib/util'
import Missing from './Missing'

const LANE = 56
const GAP = 8
const RULER = 26
const HEAD = 104

type Drag = { id: string; mode: 'move' | 'in' | 'out'; x0: number; y0: number; orig: Clip; base: EditDoc; moved: boolean }

export default function EditRoom() {
  const { id } = useParams()
  const d = useData()
  const nav = useNavigate()
  const [toast, flash] = useToast()
  const ep = d.episodes.find((e) => e.id === id)
  const versions = useMemo(() => d.versions.filter((v) => v.episodeId === id).sort((a, b) => b.number - a.number), [d.versions, id])
  const latest = versions[0]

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
  const playheadRef = useRef<HTMLSpanElement>(null)
  const timeRef = useRef<HTMLSpanElement>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const engine = useRef(new Engine())
  const scroller = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const [snapLine, setSnapLine] = useState<number | null>(null)
  const [dragging, setDragging] = useState(false)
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
    if (!ep || !latest || doc) return
    void loadDoc(ep.id).then((saved) => {
      const start = saved ?? docFromVersion(ep.id, latest)
      setDoc(start)
      const len = docLength(start) || 1
      setPps(Math.max(4, Math.min(40, (window.innerWidth - 110) / len)))
      start.clips.forEach((c) => void bufferFor(c.audioKey).catch(() => {}))
    })
  }, [ep, latest, doc])

  // Move the playhead while playing.
  useEffect(() => {
    if (!playing) return
    let raf = 0
    const tick = () => {
      const now = engine.current.time()
      liveT.current = now
      // Move the playhead and clock directly, so the timeline doesn't redraw every frame.
      if (playheadRef.current) playheadRef.current.style.transform = `translateX(${now * pps}px)`
      if (timeRef.current) timeRef.current.textContent = fmt(now)
      if (doc && now >= docLength(doc)) {
        setT(engine.current.stop())
        setPlaying(false)
        return
      }
      const sc = scroller.current
      if (sc) {
        const x = now * pps
        if (x > sc.scrollLeft + sc.clientWidth * 0.8 || x < sc.scrollLeft) sc.scrollTo({ left: x - sc.clientWidth * 0.2, behavior: 'smooth' })
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, doc, pps])
  useEffect(() => () => void engine.current.stop(), [])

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
    return m
  }, [d.versions, d.ideas])
  const downRef = useRef<(ev: React.PointerEvent, c: Clip, mode: Drag['mode']) => void>(() => {})
  const downStable = useCallback((ev: React.PointerEvent, c: Clip, mode: Drag['mode']) => downRef.current(ev, c, mode), [])

  if (!d.ready) return null
  if (!ep) return <Missing />

  const selected = doc?.clips.find((c) => c.id === sel)
  const nowT = () => (engine.current.playing ? engine.current.time() : t)
  const length = doc ? docLength(doc) : 0
  const width = Math.max(length + 20, 30) * pps

  const togglePlay = async () => {
    if (!doc) return
    haptic()
    if (playing) {
      setT(engine.current.stop())
      setPlaying(false)
    } else {
      setBusy('Loading audio')
      try {
        await engine.current.play(doc, t >= length - 0.05 ? 0 : t)
        setPlaying(true)
      } catch {
        flash('Could not load the audio for this edit.')
      }
      setBusy(null)
    }
  }
  const seek = (to: number) => {
    const v = Math.max(0, Math.min(length, to))
    setT(v)
    if (playing && doc) void engine.current.play(doc, v)
    else engine.current.from = v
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
    setDragging(true)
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
      const lane = Math.round((ev.clientY - ev.currentTarget.getBoundingClientRect().top - RULER - LANE / 2) / (LANE + GAP))
      const track = doc.tracks[Math.max(0, Math.min(doc.tracks.length - 1, lane))]!.id
      p = { at: Math.max(0, at), track }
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
    setDragging(false)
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
    const key = await putAudio(f)
    const { duration } = await analyse(f, 10)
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
      const { blob, duration } = await exportWav(doc)
      if (asVersion) {
        const audioKey = await putAudio(blob)
        const { peaks } = await analyse(blob)
        const n = latest.number + 1
        const v = {
          id: uid(),
          episodeId: ep.id,
          number: n,
          summary: 'Edited in the edit room.',
          fileName: `${ep.title.replace(/[^\w -]/g, '').slice(0, 40)}_v${n}.wav`,
          audioKey,
          mime: 'audio/wav',
          duration,
          peaks,
          transcript: editTranscript(doc, d.versions),
          transcriptStatus: 'done' as const,
          createdAt: Date.now(),
        }
        await saveVersion(v)
        await saveEpisode({ ...ep, stage: 'edit', liveVersionId: v.id })
        await saveDoc({ ...doc, fromVersion: v.id })
        setBusy(null)
        setSheet(null)
        flash(`Saved as v${n}. Your share link now plays it.`)
      } else {
        const a = document.createElement('a')
        a.href = URL.createObjectURL(blob)
        a.download = `${ep.title.replace(/[^\w -]/g, '').slice(0, 40)} edit.wav`
        a.click()
        setBusy(null)
        setSheet(null)
      }
    } catch {
      setBusy(null)
      flash('The mix did not finish. Try a shorter edit.')
    }
  }

  const ticks = pps > 20 ? 5 : pps > 8 ? 15 : pps > 3 ? 30 : 60
  const openTrack = (tr: Track) => {
    setAddTrack(tr.id)
    setTrackName(tr.name)
    setSureRemove(false)
    setSheet('track')
  }
  const curTrack = doc?.tracks.find((x) => x.id === addTrack)
  const speakers = doc?.tracks.filter((x) => x.kind === 'voice').length ?? 0

  return (
    <div ref={frameRef} className="frame">
      <Ghost kind="library" />
      {latest && <Ghost kind="cut" title={ep.title} />}
      <div className={'page dark' + (sheet ? ' dimmed' : '')}>
        <header className={'top' + (latest ? ' edit-pull' : '')} style={{ paddingBottom: 6 }} {...(latest ? pull : {})}>
          {latest && <span className="edit-grip" aria-hidden="true" title="Pull down for the rough cut" />}
          <EpisodeTop
            ep={ep}
            stage="edit"
            action={
              latest ? (
                <button className="icon-btn" aria-label="Export the edit" onClick={() => setSheet('export')}>
                  <Icon name="upload" />
                </button>
              ) : (
                <span style={{ width: 40 }} />
              )
            }
          />
          <div style={{ color: '#FAFAF8' }}>
            <EpisodeTitle ep={ep} sub={latest ? `edit room · from ${'v' + (versions.find((v) => v.id === doc?.fromVersion)?.number ?? latest.number)} · ${speakers === 1 ? 'solo' : `${speakers} voices`}` : 'edit room'} size={20} />
          </div>
        </header>

        {!latest ? (
          <main className="scroll" style={{ padding: '12px 20px 40px', display: 'flex', flexDirection: 'column', gap: 14 }}>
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
            <div className="er-transport">
              <span className="er-time">
                <span ref={timeRef}>{fmt(playing ? liveT.current : t)}</span>
                <small> / {fmt(length)}</small>
              </span>
              <span className="er-words">
                <button className="er-word" onClick={undo} disabled={!past.length}>
                  undo
                </button>
                <button className="er-word" onClick={redo} disabled={!future.length}>
                  redo
                </button>
              </span>
              <button className="say-btn er-play" onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'}>
                {busy === 'Loading audio' ? <span className="spinner" /> : playing ? 'pause' : 'play'}
              </button>
            </div>

            <div className="er-timeline">
              <div className="er-heads" style={{ width: HEAD }}>
                <div className="er-zoom" style={{ height: RULER }}>
                  <button aria-label="Zoom out" onClick={() => setPps(Math.max(1, pps / 1.6))}>
                    −
                  </button>
                  <button aria-label="Zoom in" onClick={() => setPps(Math.min(120, pps * 1.6))}>
                    +
                  </button>
                </div>
                {doc.tracks.map((tr) => (
                  <button key={tr.id} className={'er-head' + (tr.muted ? ' muted' : '')} style={{ height: LANE, marginBottom: GAP }} onClick={() => openTrack(tr)} aria-label={`${tr.name} track settings`}>
                    <span className="er-dot" style={{ background: tr.color }} />
                    <span className="er-name">{tr.name}</span>
                    {tr.muted && <span className="er-sub">muted</span>}
                  </button>
                ))}
                <button
                  className="er-add"
                  onClick={() => {
                    setNewKind('voice')
                    setTrackName('')
                    setSheet('newtrack')
                  }}
                >
                  + track
                </button>
              </div>
              <div ref={scroller} className="er-lanes">
                <div
                  style={{ position: 'relative', width, height: RULER + doc.tracks.length * (LANE + GAP) }}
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
                    <div key={tr.id} className="er-lane" style={{ top: RULER + li * (LANE + GAP), height: LANE, opacity: tr.muted ? 0.35 : 1 }}>
                      {doc.clips
                        .filter((c) => c.track === tr.id)
                        .map((c) => (
                          <ClipView key={c.id} c={c} tr={tr} on={sel === c.id} pps={pps} dragging={dragging} peaks={peaksFor(c.audioKey)} onDown={downStable} />
                        ))}
                    </div>
                  ))}
                  {snapLine !== null && <span aria-hidden="true" className="er-snap" style={{ top: RULER - 4, left: snapLine * pps }} />}
                  <span ref={playheadRef} aria-hidden="true" className="er-playhead" style={{ transform: `translateX(${(playing ? liveT.current : t) * pps}px)` }}>
                    <span />
                  </span>
                </div>
              </div>
            </div>

            <main className="scroll" style={{ padding: '6px 16px 40px', display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="er-tools">
                <button className="er-tool" onClick={doSplit}>
                  split
                </button>
                <button className="er-tool" onClick={() => doDelete(true)} disabled={!selected}>
                  ripple
                </button>
                <button className="er-tool" onClick={() => doDelete(false)} disabled={!selected}>
                  delete
                </button>
                <button className="er-tool" onClick={doDuplicate} disabled={!selected}>
                  copy
                </button>
              </div>
              {selected ? (
                <div key={selected.id} className="er-inspect rise">
                  <div className="row between">
                    <span className="serif" style={{ fontSize: 15, fontStyle: 'italic', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '68%' }}>
                      “{selected.name}”
                    </span>
                    <span className="mono" style={{ fontSize: 11, color: '#B9B5AC' }}>
                      {fmt(selected.at)} · {clipLen(selected).toFixed(1)}s
                    </span>
                  </div>
                  <Slider label="Volume" value={selected.gain} min={0} max={2} step={0.05} show={`${Math.round(selected.gain * 100)}%`} onChange={(v) => setDoc(updateClip(doc, selected.id, { gain: v }))} onDone={(before) => commit(doc, before)} doc={doc} />
                  <div className="row" style={{ gap: 14 }}>
                    <div style={{ flex: 1 }}>
                      <Slider label="Fade in" value={selected.fadeIn} min={0} max={Math.min(10, clipLen(selected) / 2)} step={0.1} show={`${selected.fadeIn.toFixed(1)}s`} onChange={(v) => setDoc(updateClip(doc, selected.id, { fadeIn: v }))} onDone={(before) => commit(doc, before)} doc={doc} />
                    </div>
                    <div style={{ flex: 1 }}>
                      <Slider label="Fade out" value={selected.fadeOut} min={0} max={Math.min(10, clipLen(selected) / 2)} step={0.1} show={`${selected.fadeOut.toFixed(1)}s`} onChange={(v) => setDoc(updateClip(doc, selected.id, { fadeOut: v }))} onDone={(before) => commit(doc, before)} doc={doc} />
                    </div>
                  </div>
                </div>
              ) : (
                <p className="er-hint">Tap a clip to shape it, drag to move it between voices, pull its edges to trim. Tap a track’s name to rename, mute or add audio.</p>
              )}
              <button className="say-btn" style={{ width: '100%', fontSize: 22, height: 58 }} onClick={() => setSheet('export')}>
                save as v{latest.number + 1}
              </button>
              <button onClick={() => setSheet('reset')} style={{ alignSelf: 'center', fontSize: 12.5, color: '#8A867D', textDecoration: 'underline', minHeight: 36 }}>
                Start over from v{latest.number}
              </button>
            </main>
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
              <input type="range" min={0} max={1.5} step={0.05} value={curTrack.gain} onChange={(e) => setDoc(updateTrack(doc, curTrack.id, { gain: Number(e.target.value) }))} onPointerUp={() => commit(doc)} style={{ width: '100%', accentColor: '#B4441A' }} />
            </label>
            <button
              className="pill soft"
              disabled={doc.tracks.length <= 1}
              style={{ color: sureRemove ? '#fff' : '#9A2B12', background: sureRemove ? '#9A2B12' : undefined }}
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
            ] as [TrackKind, string][]
          ).map(([k, label]) => (
            <button key={k} className={'chip' + (newKind === k ? ' on' : '')} aria-pressed={newKind === k} onClick={() => setNewKind(k)}>
              {label}
            </button>
          ))}
        </div>
        <label className="field">
          Name
          <input className="input" value={trackName} onChange={(e) => setTrackName(e.target.value)} placeholder={newKind === 'voice' ? `e.g. Guest ${Math.max(1, speakers)}` : newKind === 'music' ? 'Music' : 'Room tone'} />
        </label>
        <button
          className="pill"
          onClick={() => {
            if (!doc) return
            const name = trackName.trim() || (newKind === 'voice' ? `Guest ${Math.max(1, speakers)}` : newKind === 'music' ? 'Music' : 'Room tone')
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
            <button className="pill soft" onClick={() => doExport(false)}>
              Download a WAV file
            </button>
            <button className="pill soft" onClick={() => nav(`/e/${ep.id}/cut`)}>
              Go to Rough cut
            </button>
          </>
        )}
      </Sheet>

      <Sheet open={sheet === 'reset'} onClose={() => setSheet(null)} label="Start over">
        <h2>Start over from v{latest?.number}?</h2>
        <p>This clears your edit and lays v{latest?.number} out again, one track per voice. You can still undo it.</p>
        <button
          className="pill"
          onClick={() => {
            if (!latest || !doc) return
            commit(docFromVersion(ep.id, latest))
            setSel(null)
            setSheet(null)
          }}
        >
          Start over
        </button>
      </Sheet>
      {toast}
    </div>
  )
}

// One clip. Memoised so dragging a clip only redraws that clip.
const ClipView = memo(function ClipView({ c, tr, on, pps, dragging, peaks, onDown }: { c: Clip; tr: Track; on: boolean; pps: number; dragging: boolean; peaks: { peaks: number[]; duration: number } | null; onDown: (ev: React.PointerEvent, c: Clip, mode: 'move' | 'in' | 'out') => void }) {
  const w = Math.max(10, clipLen(c) * pps - 3)
  const bars = Math.max(2, Math.min(160, Math.floor(w / 4)))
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
        <svg className="er-wave" viewBox={`0 0 ${bars} 20`} preserveAspectRatio="none" aria-hidden="true">
          {Array.from({ length: bars }, (_, i) => {
            const at = c.srcIn + ((i + 0.5) / bars) * clipLen(c)
            const k = Math.min(peaks.peaks.length - 1, Math.max(0, Math.floor((at / (peaks.duration || 1)) * peaks.peaks.length)))
            const h = Math.max(1.5, (peaks.peaks[k] ?? 0.3) * 18 * c.gain)
            return <rect key={i} x={i + 0.2} width={0.6} y={10 - h / 2} height={h} rx={0.3} />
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

function Slider({ label, value, min, max, step, show, onChange, onDone, doc }: { label: string; value: number; min: number; max: number; step: number; show: string; onChange: (v: number) => void; onDone: (before: EditDoc) => void; doc: EditDoc }) {
  const before = useRef<EditDoc | null>(null)
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12, fontWeight: 600, color: '#B9B5AC' }}>
      <span className="row between">
        <span>{label}</span>
        <span className="mono" style={{ color: '#FAFAF8' }}>
          {show}
        </span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onPointerDown={() => (before.current = doc)}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={() => {
          if (before.current) onDone(before.current)
          before.current = null
        }}
        onKeyUp={() => onDone(doc)}
        style={{ width: '100%', accentColor: '#F0A27C' }}
      />
    </label>
  )
}
