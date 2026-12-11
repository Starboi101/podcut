import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { EpisodeTitle, EpisodeTop } from '../components/EpisodeHeader'
import { Ghost } from '../components/Ghost'
import { Icon, PauseIcon, PlayIcon } from '../components/Icon'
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
  type Clip,
  type EditDoc,
  type TrackId,
} from '../lib/edit'
import { animate, ghostAt, parts, reset, takeOver, useDrag, useEdgeBack } from '../lib/gestures'
import { clamp, rubber, styleAll } from '../lib/motion'
import { putAudio, saveEpisode, saveVersion, useData } from '../lib/store'
import { fmt, haptic, uid } from '../lib/util'
import Missing from './Missing'

const LANE = 58
const RULER = 24

type Drag = { id: string; mode: 'move' | 'in' | 'out'; x0: number; orig: Clip; base: EditDoc; moved: boolean }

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
  const [sheet, setSheet] = useState<null | 'add' | 'export' | 'reset'>(null)
  const [addTrack, setAddTrack] = useState<TrackId>('music')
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
      setT(now)
      if (doc && now >= docLength(doc)) {
        engine.current.stop()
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

  if (!d.ready) return null
  if (!ep) return <Missing />

  const selected = doc?.clips.find((c) => c.id === sel)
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
    drag.current = { id: c.id, mode, x0: ev.clientX, orig: c, base: doc, moved: false }
    setDragging(true)
    setSel(c.id)
  }
  const onMove = (ev: React.PointerEvent) => {
    const g = drag.current
    if (!g || !doc) return
    const dx = (ev.clientX - g.x0) / pps
    if (!g.moved && Math.abs(ev.clientX - g.x0) < 4) return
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
      const lane = Math.round((ev.clientY - ev.currentTarget.getBoundingClientRect().top - RULER - LANE / 2) / (LANE + 6))
      const track = doc.tracks[Math.max(0, Math.min(3, lane))]!.id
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

  // ---- Tools ----
  const doSplit = () => {
    if (!doc) return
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
    const c: Clip = { id: uid(), track: addTrack, audioKey, name, srcIn: 0, srcOut: duration, at: t, gain: 1, fadeIn: addTrack === 'music' ? 1 : 0, fadeOut: addTrack === 'music' ? 2 : 0 }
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

  return (
    <div ref={frameRef} className="frame">
      <Ghost kind="library" />
      {latest && <Ghost kind="cut" title={ep.title} />}
      <div className={'page dark' + (sheet ? ' dimmed' : '')}>
        <header className={'top' + (latest ? ' edit-pull' : '')} style={{ paddingBottom: 8 }} {...(latest ? pull : {})}>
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
            <EpisodeTitle ep={ep} sub={latest ? `edit room · started from ${'v' + (versions.find((v) => v.id === doc?.fromVersion)?.number ?? latest.number)}` : 'edit room'} size={20} />
          </div>
        </header>

        {!latest ? (
          <main className="scroll" style={{ padding: '12px 20px 40px', display: 'flex', flexDirection: 'column', gap: 14 }}>
            <p className="rise" style={{ margin: 0, color: '#B9B5AC', fontSize: 14, lineHeight: 1.5 }}>
              The edit room lays your latest cut out on tracks. Upload a rough cut first, then come back here.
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
            <div className="row between" style={{ padding: '0 16px 10px', gap: 8 }}>
              <div className="row" style={{ gap: 10 }}>
                <button className="play-btn" style={{ width: 46, height: 46 }} onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'}>
                  {busy === 'Loading audio' ? <span className="spinner" /> : playing ? <PauseIcon /> : <PlayIcon />}
                </button>
                <span className="mono" style={{ fontSize: 12.5, color: '#D9D5CC' }}>
                  {fmt(t)}
                  <span style={{ color: '#6B6860' }}> / {fmt(length)}</span>
                </span>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <ToolBtn label="Undo" onClick={undo} disabled={!past.length}>
                  <path d="M9 7L4 12l5 5M4 12h11a5 5 0 0 1 0 10h-2" />
                </ToolBtn>
                <ToolBtn label="Redo" onClick={redo} disabled={!future.length}>
                  <path d="M15 7l5 5-5 5M20 12H9a5 5 0 0 0 0 10h2" />
                </ToolBtn>
                <ToolBtn label="Zoom out" onClick={() => setPps(Math.max(1, pps / 1.6))}>
                  <path d="M5 12h14" />
                </ToolBtn>
                <ToolBtn label="Zoom in" onClick={() => setPps(Math.min(120, pps * 1.6))}>
                  <path d="M12 5v14M5 12h14" />
                </ToolBtn>
              </div>
            </div>

            <div style={{ display: 'flex', flexShrink: 0 }}>
              <div style={{ width: 74, flexShrink: 0, paddingTop: RULER, display: 'flex', flexDirection: 'column', gap: 6, paddingLeft: 10 }}>
                {doc.tracks.map((tr) => (
                  <div key={tr.id} style={{ height: LANE, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 5 }}>
                    <span style={{ fontSize: 11.5, fontWeight: 600, color: tr.muted ? '#6B6860' : '#FAFAF8', whiteSpace: 'nowrap' }}>{tr.name}</span>
                    <div className="row" style={{ gap: 4 }}>
                      <button
                        aria-pressed={tr.muted}
                        aria-label={`${tr.muted ? 'Unmute' : 'Mute'} ${tr.name}`}
                        onClick={() => commit(updateTrack(doc, tr.id, { muted: !tr.muted }))}
                        className="mono"
                        style={{ width: 24, height: 22, borderRadius: 6, fontSize: 10, background: tr.muted ? 'var(--accent)' : '#2A2926', color: '#FAFAF8' }}
                      >
                        M
                      </button>
                      <button
                        aria-label={`Add audio to ${tr.name}`}
                        onClick={() => {
                          setAddTrack(tr.id)
                          setSheet('add')
                        }}
                        style={{ width: 24, height: 22, borderRadius: 6, background: '#2A2926', color: '#FAFAF8', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                      >
                        <Icon name="plus" size={12} stroke={2.4} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <div ref={scroller} style={{ flex: 1, overflowX: 'auto', overflowY: 'hidden', paddingRight: 16, overscrollBehavior: 'contain' }}>
                <div
                  style={{ position: 'relative', width, height: RULER + 4 * (LANE + 6) }}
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
                  <div className="mono" aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: RULER, fontSize: 9.5, color: '#6B6860' }}>
                    {Array.from({ length: Math.ceil(width / pps / ticks) + 1 }, (_, i) => i * ticks).map((s) => (
                      <span key={s} style={{ position: 'absolute', left: s * pps, top: 5, borderLeft: '1px solid #3A3935', paddingLeft: 3, height: 14 }}>
                        {fmt(s)}
                      </span>
                    ))}
                  </div>
                  {doc.tracks.map((tr, li) => (
                    <div key={tr.id} style={{ position: 'absolute', left: 0, right: 0, top: RULER + li * (LANE + 6), height: LANE, borderRadius: 10, background: '#1F1E1C', opacity: tr.muted ? 0.4 : 1, transition: 'opacity .3s ease' }}>
                      {doc.clips
                        .filter((c) => c.track === tr.id)
                        .map((c) => {
                          const on = sel === c.id
                          const w = Math.max(8, clipLen(c) * pps - 2)
                          return (
                            <div
                              key={c.id}
                              role="button"
                              tabIndex={0}
                              aria-pressed={on}
                              aria-label={`${tr.name} clip at ${fmt(c.at)}, ${Math.round(clipLen(c))} seconds`}
                              onPointerDown={(ev) => onDown(ev, c, 'move')}
                              onClick={(ev) => ev.stopPropagation()}
                              onKeyDown={(ev) => {
                                if (ev.key === 'Enter' || ev.key === ' ') setSel(c.id)
                              }}
                              style={{
                                position: 'absolute',
                                left: c.at * pps,
                                width: w,
                                top: 3,
                                bottom: 3,
                                borderRadius: 8,
                                background: on ? tr.color : tr.soft,
                                border: `1.5px solid ${tr.color}`,
                                boxShadow: on ? `0 6px 18px ${tr.color}66` : 'none',
                                transform: on ? 'translateY(-1px)' : 'none',
                                transition: dragging ? 'background-color .2s ease' : 'transform .35s var(--bounce), background-color .2s ease, box-shadow .3s ease',
                                overflow: 'hidden',
                                touchAction: 'none',
                                cursor: 'grab',
                                zIndex: on ? 2 : 1,
                              }}
                            >
                              <FadeShape len={clipLen(c)} fadeIn={c.fadeIn} fadeOut={c.fadeOut} />
                              <span style={{ position: 'absolute', left: 8, right: 8, top: 5, fontSize: 10.5, lineHeight: 1.25, color: '#FAFAF8', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', pointerEvents: 'none' }}>{c.name}</span>
                              {c.gain !== 1 && (
                                <span className="mono" style={{ position: 'absolute', right: 6, bottom: 4, fontSize: 9, color: '#FAFAF8', opacity: 0.8 }}>
                                  {Math.round(c.gain * 100)}%
                                </span>
                              )}
                              {on && (
                                <>
                                  <span aria-label="Trim start" role="slider" aria-valuenow={Math.round(c.srcIn)} onPointerDown={(ev) => onDown(ev, c, 'in')} style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 16, background: 'rgba(0,0,0,.25)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'ew-resize', touchAction: 'none' }}>
                                    <span style={{ width: 3, height: 20, borderRadius: 2, background: '#FAFAF8' }} />
                                  </span>
                                  <span aria-label="Trim end" role="slider" aria-valuenow={Math.round(c.srcOut)} onPointerDown={(ev) => onDown(ev, c, 'out')} style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 16, background: 'rgba(0,0,0,.25)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'ew-resize', touchAction: 'none' }}>
                                    <span style={{ width: 3, height: 20, borderRadius: 2, background: '#FAFAF8' }} />
                                  </span>
                                </>
                              )}
                            </div>
                          )
                        })}
                    </div>
                  ))}
                  {snapLine !== null && <span aria-hidden="true" style={{ position: 'absolute', top: RULER - 4, bottom: 0, left: snapLine * pps, width: 1, background: '#F2C14E', pointerEvents: 'none', zIndex: 3 }} />}
                  <span aria-hidden="true" style={{ position: 'absolute', top: 2, bottom: 0, left: t * pps - 1, width: 2, background: 'var(--peach)', borderRadius: 1, pointerEvents: 'none', zIndex: 4 }}>
                    <span style={{ position: 'absolute', top: 0, left: -5, width: 12, height: 10, borderRadius: '3px 3px 6px 6px', background: 'var(--peach)' }} />
                  </span>
                </div>
              </div>
            </div>

            <main className="scroll" style={{ padding: '14px 16px 40px', display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <Tool onClick={doSplit}>Split at playhead</Tool>
                <Tool onClick={() => doDelete(true)} disabled={!selected}>
                  Ripple delete
                </Tool>
                <Tool onClick={() => doDelete(false)} disabled={!selected}>
                  Delete
                </Tool>
                <Tool onClick={doDuplicate} disabled={!selected}>
                  Duplicate
                </Tool>
              </div>
              {selected ? (
                <div key={selected.id} className="rise" style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 14, borderRadius: 16, background: '#2A2926' }}>
                  <div className="row between">
                    <span style={{ fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '70%' }}>{selected.name}</span>
                    <span className="mono" style={{ fontSize: 11, color: '#B9B5AC' }}>
                      {fmt(selected.at)} · {clipLen(selected).toFixed(1)}s
                    </span>
                  </div>
                  <Slider label="Volume" value={selected.gain} min={0} max={2} step={0.05} show={`${Math.round(selected.gain * 100)}%`} onChange={(v) => setDoc(updateClip(doc, selected.id, { gain: v }))} onDone={(before) => commit(doc, before)} doc={doc} />
                  <Slider label="Fade in" value={selected.fadeIn} min={0} max={Math.min(10, clipLen(selected) / 2)} step={0.1} show={`${selected.fadeIn.toFixed(1)}s`} onChange={(v) => setDoc(updateClip(doc, selected.id, { fadeIn: v }))} onDone={(before) => commit(doc, before)} doc={doc} />
                  <Slider label="Fade out" value={selected.fadeOut} min={0} max={Math.min(10, clipLen(selected) / 2)} step={0.1} show={`${selected.fadeOut.toFixed(1)}s`} onChange={(v) => setDoc(updateClip(doc, selected.id, { fadeOut: v }))} onDone={(before) => commit(doc, before)} doc={doc} />
                </div>
              ) : (
                <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5, color: '#8A867D' }}>
                  Tap a clip to select it. Drag it to move it, even onto another track, and drag its edges to trim. Clips snap to each other and to the playhead. Tap + on a track to add music, room tone or a memo. Nothing here changes your original audio.
                </p>
              )}
              <button className="pill light" onClick={() => setSheet('export')}>
                <Icon name="check" />
                Save as v{latest.number + 1}
              </button>
              <button onClick={() => setSheet('reset')} style={{ alignSelf: 'center', fontSize: 12.5, color: '#8A867D', textDecoration: 'underline', minHeight: 36 }}>
                Start over from v{latest.number}
              </button>
            </main>
          </>
        )}
      </div>

      <input ref={fileInput} type="file" accept="audio/*" hidden onChange={(e) => e.target.files?.[0] && addFile(e.target.files[0])} />
      <Sheet open={sheet === 'add'} onClose={() => setSheet(null)} label="Add audio">
        <h2>Add to {doc?.tracks.find((x) => x.id === addTrack)?.name}</h2>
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
        <p>Mixes all four tracks into one file. Saving it as a new version puts it in Rough cut, and your share link plays it, with the transcript and notes following the words.</p>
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
        <p>This clears your edit and lays v{latest?.number} out again. You can still undo it.</p>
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

function ToolBtn({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button aria-label={label} onClick={onClick} disabled={disabled} style={{ width: 36, height: 36, borderRadius: 18, background: '#2A2926', color: '#FAFAF8', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {children}
      </svg>
    </button>
  )
}

function Tool({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button className="chip sm" onClick={onClick} disabled={disabled} style={{ background: '#2A2926', color: '#FAFAF8' }}>
      {children}
    </button>
  )
}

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
