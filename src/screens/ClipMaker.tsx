import { useEffect, useMemo, useRef, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { Icon, PauseIcon, PlayIcon } from '../components/Icon'
import { Sheet } from '../components/Sheet'
import { ClipSend } from '../components/ClipSend'
import { useToast } from '../components/Toast'
import { askUpgrade, clipsLeft, countClip, getPlan, usePlan } from '../lib/plans'
import { clipWords, DEFAULT_LOOK, drawFrame, FONTS, FORMATS, renderVideo, STYLES, THEMES, type CapMode, type Look, type StyleId, type Word } from '../lib/clipArt'
import { audioUrl, useData } from '../lib/store'
import { usePlayer } from '../lib/usePlayer'
import type { Line } from '../lib/types'
import { fmt, haptic, readJSON } from '../lib/util'
import { useBack } from '../lib/back'
import { useWide } from '../lib/wide'
import Missing from './Missing'

const MIN = 5
const MAX = 60
const STYLE_KEY = 'podcut.shareStyles'

interface SavedStyle {
  name: string
  look: Look
}

type Tab = 'format' | 'art' | 'captions' | 'colour' | 'saved'

export default function ClipMaker() {
  const plan = usePlan()
  const mark = plan.plan !== 'creator' // Free clips carry a small Audilio mark
  const { id } = useParams()
  const wide = useWide()
  const d = useData()
  const back = useBack()
  const [toast, flash] = useToast()
  const ep = d.episodes.find((e) => e.id === id)
  const show = d.shows.find((s) => s.id === ep?.showId)
  // The sound comes from a voice memo (?idea=…) or the episode's live cut.
  const [params] = useSearchParams()
  const ideaId = params.get('idea')
  const ver = useMemo((): { audioKey: string; duration: number; peaks: number[]; transcript: Line[]; label: string; memo: boolean } | undefined => {
    if (ideaId) {
      const i = d.ideas.find((x) => x.id === ideaId && x.audioKey)
      return i ? { audioKey: i.audioKey!, duration: i.duration, peaks: i.peaks ?? [], transcript: [], label: i.title || 'Voice memo', memo: true } : undefined
    }
    const vs = d.versions.filter((v) => v.episodeId === id).sort((a, b) => b.number - a.number)
    const v = vs.find((x) => x.id === ep?.liveVersionId) ?? vs[0]
    return v ? { audioKey: v.audioKey, duration: v.duration, peaks: v.peaks, transcript: v.transcript, label: `v${v.number}`, memo: false } : undefined
  }, [d.versions, d.ideas, id, ep?.liveVersionId, ideaId])
  const player = usePlayer(ver?.audioKey, ver?.duration)
  const total = player.duration || ver?.duration || 0

  const [step, setStep] = useState<'pick' | 'look'>('pick')
  const [range, setRange] = useState<[number, number]>([0, 0])
  const [anchor, setAnchor] = useState<{ start: number; end: number } | null>(null)
  const [look, setLook] = useState<Look>(() => {
    const saved: SavedStyle[] = readJSON<SavedStyle[]>(STYLE_KEY, [])
    return saved[0]?.look ?? DEFAULT_LOOK
  })
  const [tab, setTab] = useState<Tab>('format')
  const [saved, setSaved] = useState<SavedStyle[]>(() => readJSON<SavedStyle[]>(STYLE_KEY, []))
  const [sheet, setSheet] = useState(false)
  const [post, setPost] = useState('')
  const [render, setRender] = useState<{ state: 'idle' | 'working' | 'done'; pct: number; blob?: Blob }>({ state: 'idle', pct: 0 })

  // Pick a sensible first range: a 20 second stretch starting on the second line.
  useEffect(() => {
    if (!ver || range[1] > 0) return
    const dur = ver.duration || total
    if (!dur) return
    const s = ver.transcript[1]?.start ?? 0
    setRange([s, Math.min(dur, s + Math.min(20, Math.max(MIN, dur - s)))])
  }, [ver, total]) // eslint-disable-line react-hooks/exhaustive-deps

  const [s, e] = range
  const len = Math.max(0, e - s)
  const words = useMemo(() => (ver ? clipWords(ver.transcript, s, e) : []), [ver, s, e])
  const clipPeaks = useMemo(() => {
    if (!ver?.peaks.length || !total) return []
    const a = Math.floor((s / total) * ver.peaks.length)
    const b = Math.max(a + 1, Math.ceil((e / total) * ver.peaks.length))
    return ver.peaks.slice(a, b)
  }, [ver, s, e, total])

  // Stop at the end of the range while previewing.
  const inClip = player.t >= s - 0.1 && player.t <= e + 0.2
  useEffect(() => {
    if (player.playing && player.t >= e) {
      player.pause()
      player.seek(s)
    }
  }, [player.t]) // eslint-disable-line react-hooks/exhaustive-deps
  const playClip = () => {
    if (player.playing) return player.pause()
    if (!inClip || player.t >= e - 0.1) player.seek(s)
    player.play()
  }
  const clipT = inClip ? Math.max(0, player.t - s) : 0

  // Live preview canvas
  const canvas = useRef<HTMLCanvasElement>(null)
  const fmtDef = FORMATS.find((x) => x.id === look.format)!
  useEffect(() => {
    const c = canvas.current
    if (!c || !ep || !show) return
    const ctx = c.getContext('2d')!
    drawFrame(ctx, c.width, c.height, {
      look,
      t: clipT,
      len,
      words,
      peaks: clipPeaks,
      level: player.playing ? 0.4 + 0.3 * Math.abs(Math.sin(player.t * 7)) : 0,
      showName: show.name,
      epTitle: ep.title,
      palette: show.palette,
      mark,
    })
  })

  if (!d.ready) return null
  if (!ep || !show) return <Missing />
  if (!ver)
    return ideaId ? <Missing text="That voice memo isn't here." detail="It may have been deleted. Pick another memo or a cut." /> : <Missing text="Upload a rough cut first." detail="Clips are made from the latest cut or from a voice memo." />

  const setLookPart = (p: Partial<Look>) => setLook({ ...look, ...p })
  const clamp = (a: number, b: number): [number, number] => {
    a = Math.max(0, Math.min(a, total - MIN))
    b = Math.max(a + MIN, Math.min(b, a + MAX, total))
    return [a, b]
  }

  const tapLine = (start: number, end: number) => {
    haptic()
    if (!anchor) {
      setAnchor({ start, end })
      setRange(clamp(start, Math.max(end, start + MIN)))
      player.seek(start)
      return
    }
    setRange(clamp(Math.min(anchor.start, start), Math.max(anchor.end, end)))
    setAnchor(null)
  }

  const doRender = async () => {
    if (clipsLeft() <= 0) {
      setSheet(false)
      return askUpgrade('clips')
    }
    const url = await audioUrl(ver.audioKey)
    if (!url) return
    player.pause()
    setRender({ state: 'working', pct: 0 })
    try {
      const blob = await renderVideo({
        audioUrl: url,
        start: s,
        len,
        look,
        frame: { len, words, peaks: clipPeaks, showName: show.name, epTitle: ep.title, palette: show.palette, mark },
        onProgress: (p) => setRender((r) => ({ ...r, pct: p })),
      })
      setRender({ state: 'done', pct: 1, blob })
      haptic()
      void countClip().catch(() => {})
    } catch {
      setRender({ state: 'idle', pct: 0 })
      flash('This browser could not make the video. Try Safari or Chrome.')
    }
  }
  const fileName = () => `${show.name} - ${ep.title}`.replace(/[^\w ·-]/g, '').slice(0, 60) + (render.blob?.type.includes('mp4') ? '.mp4' : '.webm')
  const th = THEMES.find((x) => x.id === look.theme)!
  const lookName = [fmtDef.label, STYLES.find((x) => x.id === look.style)!.label, th.label, FONTS.find((x) => x.id === look.font)!.label].join(' · ')
  const previewMax = wide ? { w: 380, h: Math.min(560, Math.round(window.innerHeight * 0.62)) } : { w: 340, h: Math.min(360, Math.round(window.innerHeight * 0.42)) }
  const scale = Math.min(previewMax.w / fmtDef.w, previewMax.h / fmtDef.h)

  return (
    <div className="frame">
      <div className={'page' + (sheet ? ' dimmed' : '')}>
        <header className="top" style={{ gap: 12, paddingBottom: 6 }}>
          <div className="row between">
            <button className="icon-btn" aria-label="Close" onClick={back}>
              <Icon name="close" />
            </button>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
              <h1 className="serif" style={{ margin: 0, fontSize: 20 }}>
                Make a clip
              </h1>
              <span className="mono muted" style={{ fontSize: 12 }}>
                {show.name} · {ver.label}
              </span>
            </div>
            <span style={{ width: 40 }} />
          </div>
          <div className="seg" role="tablist" style={{ alignSelf: 'center' }}>
            <span className="seg-pill" aria-hidden="true" style={{ left: step === 'pick' ? 3 : '50%', width: 'calc(50% - 3px)' }} />
            <button role="tab" aria-selected={step === 'pick'} aria-current={step === 'pick' ? 'page' : undefined} onClick={() => setStep('pick')} style={{ width: 120, justifyContent: 'center' }}>
              1 Moment
            </button>
            <button role="tab" aria-selected={step === 'look'} aria-current={step === 'look' ? 'page' : undefined} onClick={() => setStep('look')} style={{ width: 120, justifyContent: 'center' }}>
              2 Look
            </button>
          </div>
        </header>

        {step === 'pick' && (
          <>
            <div className="rise" style={{ padding: '6px 16px 0', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div className="row between mono" style={{ fontSize: 12 }}>
                <span>
                  {fmt(s)} → {fmt(e)}
                </span>
                <span style={{ color: len > MAX - 0.5 || len < MIN + 0.5 ? 'var(--accent-ink)' : 'var(--muted)' }}>{Math.round(len)}s · 5 to 60s</span>
              </div>
              <RangeWave peaks={ver.peaks} total={total} range={range} t={player.t} onChange={(a, b) => setRange(clamp(a, b))} />
            </div>
            <main className="scroll" style={{ padding: '10px 12px 110px' }}>
              <p className="muted" style={{ margin: '0 8px 8px', fontSize: 12.5, lineHeight: 1.45 }}>
                {ver.memo ? 'Drag the orange handles to pick the moment.' : 'Drag the orange handles, or tap a line to start there and tap another to end.'}
              </p>
              {ver.transcript.length === 0 && !ver.memo && <p className="empty">This cut has no transcript, so use the handles above.</p>}
              {ver.transcript.map((l, i) => {
                const inside = l.start < e && l.end > s
                return (
                  <button
                    key={i}
                    onClick={() => tapLine(l.start, l.end)}
                    className="row"
                    style={{ width: '100%', alignItems: 'flex-start', gap: 10, padding: '9px 10px', borderRadius: 12, textAlign: 'left', background: anchor?.start === l.start ? '#E4E2DC' : inside ? 'var(--accent-soft)' : 'transparent', transition: 'background-color .35s var(--spring)' }}
                  >
                    <span className="mono muted" style={{ fontSize: 12, width: 34, paddingTop: 2 }}>
                      {fmt(l.start)}
                    </span>
                    <span style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1 }}>
                      <span style={{ fontSize: 12, fontWeight: 600, letterSpacing: '0.04em', color: 'var(--accent-ink)' }}>{l.speaker}</span>
                      <span style={{ fontSize: 14.5, lineHeight: 1.4, color: inside ? 'var(--ink)' : '#4A4844' }}>{l.text}</span>
                    </span>
                  </button>
                )
              })}
            </main>
            <div className="row dock">
              <button className="play-btn" style={{ width: 56, height: 56, background: 'var(--ink)', color: '#fff' }} onClick={playClip} aria-label={player.playing ? 'Pause' : 'Play the clip'}>
                {player.playing ? <PauseIcon /> : <PlayIcon />}
              </button>
              <button className="pill" style={{ flex: 1, height: 56, borderRadius: 28 }} onClick={() => setStep('look')} disabled={len < MIN}>
                Style this clip
                <span className="mono" style={{ fontSize: 12, opacity: 0.7 }}>
                  {Math.round(len)}s
                </span>
              </button>
            </div>
          </>
        )}

        {step === 'look' && (
          <>
            <main className="scroll clip-look" style={{ paddingBottom: 110 }}>
            <div className="rise" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, padding: '6px 16px 0' }}>
              <div style={{ height: previewMax.h, display: 'flex', alignItems: 'center' }}>
                <canvas
                  key={look.format}
                  ref={canvas}
                  width={fmtDef.w}
                  height={fmtDef.h}
                  aria-label={`Clip preview, ${lookName}`}
                  role="img"
                  style={{ width: fmtDef.w * scale, height: fmtDef.h * scale, borderRadius: 14, boxShadow: '0 14px 34px rgba(18,18,17,0.25)', animation: 'rc-pop .5s var(--spring)' }}
                />
              </div>
              <div className="row" style={{ gap: 10 }}>
                <button className="play-btn" style={{ width: 40, height: 40, background: 'var(--ink)', color: '#fff' }} onClick={playClip} aria-label={player.playing ? 'Pause' : 'Play the clip'}>
                  {player.playing ? <PauseIcon size={15} /> : <PlayIcon size={15} />}
                </button>
                <span className="mono muted" style={{ fontSize: 12 }}>
                  {fmtDef.label.toUpperCase()} · {fmt(clipT)} / {fmt(len)}
                </span>
              </div>
              {mark && (
                <button className="mono muted" onClick={() => askUpgrade('mark')} style={{ fontSize: 12, letterSpacing: '0.04em' }}>
                  SMALL AUDILIO MARK ON FREE · <span style={{ color: 'var(--accent-ink)' }}>REMOVE</span>
                </button>
              )}
            </div>
            <div className="row" role="tablist" style={{ gap: 6, padding: '10px 16px 6px', overflowX: 'auto', scrollbarWidth: 'none', flexShrink: 0 }}>
              {(
                [
                  ['format', 'Format'],
                  ['art', 'Art'],
                  ['captions', 'Captions'],
                  ['colour', 'Colour'],
                  ['saved', 'Saved'],
                ] as const
              ).map(([k, label]) => (
                <button key={k} role="tab" aria-selected={tab === k} className="chip sm" aria-pressed={tab === k} onClick={() => setTab(k)}>
                  {label}
                </button>
              ))}
            </div>
            <div style={{ padding: '6px 16px 0' }}>
              <div key={tab} className="rise">
                {tab === 'format' && (
                  <div className="row" style={{ gap: 8 }}>
                    {FORMATS.map((f) => (
                      <Choice key={f.id} on={look.format === f.id} onClick={() => setLookPart({ format: f.id })} title={f.label} sub={f.sub}>
                        <span style={{ width: f.w / 40, height: f.h / 40, borderRadius: 3, border: '2px solid currentColor' }} />
                      </Choice>
                    ))}
                  </div>
                )}
                {tab === 'art' && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                    {STYLES.map((st) => (
                      <ArtChoice key={st.id} id={st.id} label={st.label} sub={st.sub} on={look.style === st.id} look={look} words={words} peaks={clipPeaks} len={len} palette={show.palette} onClick={() => setLookPart({ style: st.id })} />
                    ))}
                  </div>
                )}
                {tab === 'captions' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div className="row" style={{ gap: 6 }}>
                      {(
                        [
                          ['off', 'Off'],
                          ['line', 'Line by line'],
                          ['word', 'Word by word'],
                        ] as [CapMode, string][]
                      ).map(([c, label]) => (
                        <button key={c} className="chip" aria-pressed={look.cap === c} onClick={() => setLookPart({ cap: c })}>
                          {label}
                        </button>
                      ))}
                    </div>
                    <button role="switch" aria-checked={look.showTitle} onClick={() => setLookPart({ showTitle: !look.showTitle })} className="row card" style={{ gap: 12, textAlign: 'left' }}>
                      <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
                        <span style={{ fontSize: 14, fontWeight: 600 }}>Show name and cover</span>
                        <span className="muted" style={{ fontSize: 12 }}>
                          At the top of the clip
                        </span>
                      </span>
                      <span className={'switch' + (look.showTitle ? ' on' : '')} aria-hidden="true" />
                    </button>
                    <p className="muted" style={{ margin: 0, fontSize: 12 }}>
                      Captions come from the transcript, so a fix there fixes the clip too.
                    </p>
                  </div>
                )}
                {tab === 'colour' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
                      {THEMES.map((t) => (
                        <button key={t.id} aria-label={t.label} aria-pressed={look.theme === t.id} onClick={() => setLookPart({ theme: t.id, accent: null })} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                          <span style={{ width: 46, height: 46, borderRadius: 23, background: t.bg, position: 'relative', overflow: 'hidden', boxShadow: look.theme === t.id ? '0 0 0 2px #FAFAF8, 0 0 0 4px #121211' : '0 0 0 1px #E0DDD6', transition: 'box-shadow .3s ease' }}>
                            <span style={{ position: 'absolute', width: 26, height: 26, borderRadius: 13, right: -4, bottom: -4, background: t.accent }} />
                          </span>
                          <span style={{ fontSize: 12, fontWeight: 600, color: look.theme === t.id ? 'var(--ink)' : 'var(--muted)' }}>{t.label}</span>
                        </button>
                      ))}
                    </div>
                    <label className="row card" style={{ gap: 12 }}>
                      <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
                        <span style={{ fontSize: 14, fontWeight: 600 }}>Custom highlight colour</span>
                        <span className="mono muted" style={{ fontSize: 12 }}>
                          {look.accent ?? th.accent}
                        </span>
                      </span>
                      <input type="color" value={look.accent ?? th.accent} onChange={(ev) => setLookPart({ accent: ev.target.value })} aria-label="Highlight colour" style={{ width: 44, height: 44, border: 0, background: 'none', padding: 0 }} />
                    </label>
                    <div className="row" style={{ gap: 6 }}>
                      {FONTS.map((f) => (
                        <button key={f.id} className="chip" aria-pressed={look.font === f.id} onClick={() => setLookPart({ font: f.id })} style={{ fontFamily: f.fam }}>
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {tab === 'saved' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {saved.length === 0 && (
                      <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                        No saved styles yet.
                      </p>
                    )}
                    {saved.map((p, i) => (
                      <button key={i} className="option" onClick={() => setLook(p.look)}>
                        <span style={{ width: 36, height: 36, borderRadius: 18, background: THEMES.find((t) => t.id === p.look.theme)!.bg, position: 'relative', overflow: 'hidden', flexShrink: 0 }}>
                          <span style={{ position: 'absolute', width: 20, height: 20, borderRadius: 10, right: -3, bottom: -3, background: p.look.accent ?? THEMES.find((t) => t.id === p.look.theme)!.accent }} />
                        </span>
                        <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
                          <span className="option-title" style={{ fontSize: 14 }}>
                            {p.name}
                          </span>
                          <span className="option-sub">{[FORMATS.find((x) => x.id === p.look.format)!.label, STYLES.find((x) => x.id === p.look.style)!.label].join(' · ')}</span>
                        </span>
                      </button>
                    ))}
                    <button
                      className="pill soft"
                      onClick={() => {
                        const next = [{ name: `${show.name} style ${saved.length + 1}`, look }, ...saved]
                        setSaved(next)
                        localStorage.setItem(STYLE_KEY, JSON.stringify(next))
                        flash('Saved. New clips start with this look.')
                      }}
                    >
                      Save this look as a share style
                    </button>
                    <p className="muted" style={{ margin: 0, fontSize: 12, lineHeight: 1.45 }}>
                      A share style keeps your format, art, colours, font and captions together, so every clip from the show looks like it belongs.
                    </p>
                  </div>
                )}
              </div>
            </div>
            </main>
            <div className="row dock">
              <button className="pill soft" style={{ height: 56, borderRadius: 28 }} onClick={() => setStep('pick')}>
                Moment
              </button>
              <button
                className="pill"
                style={{ flex: 1, height: 56, borderRadius: 28 }}
                onClick={() => {
                  player.pause()
                  setRender({ state: 'idle', pct: 0 })
                  if (!post) {
                    const quote = words.map((w) => w.text).join(' ')
                    setPost(`${quote ? `“${quote.length > 140 ? quote.slice(0, 137) + '…' : quote}”\n\n` : ''}${show.name} · ${ep.title}`)
                  }
                  setSheet(true)
                }}
              >
                <Icon name="share" />
                Share clip
              </button>
            </div>
          </>
        )}
      </div>

      <Sheet open={sheet} onClose={() => render.state !== 'working' && setSheet(false)} label="Share clip">
        {render.state !== 'done' && (
          <div className="row between">
            <h2>Share clip</h2>
            <span className="mono muted" style={{ fontSize: 12 }}>
              {fmtDef.label.toUpperCase()} · {Math.round(len)}S
            </span>
          </div>
        )}
        {render.state === 'working' ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, padding: '20px 0' }}>
            <div style={{ position: 'relative', width: 72, height: 72 }}>
              <svg width="72" height="72" viewBox="0 0 72 72" aria-hidden="true">
                <circle cx="36" cy="36" r="31" fill="none" stroke="#E4E2DC" strokeWidth="6" />
                <circle cx="36" cy="36" r="31" fill="none" stroke="var(--accent)" strokeWidth="6" strokeLinecap="round" strokeDasharray={`${195 * render.pct} 195`} transform="rotate(-90 36 36)" style={{ transition: 'stroke-dasharray .2s linear' }} />
              </svg>
              <span className="mono" style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13 }}>
                {Math.round(render.pct * 100)}%
              </span>
            </div>
            <span style={{ fontSize: 16, fontWeight: 600 }}>Making your video</span>
            <span className="muted" style={{ fontSize: 12.5, textAlign: 'center' }}>
              It plays through once while it records, so this takes as long as the clip. Keep this screen open.
            </span>
          </div>
        ) : render.state === 'done' && render.blob ? (
          <ClipSend
            blob={render.blob}
            fileName={fileName()}
            format={look.format}
            post={post}
            setPost={setPost}
            onFormat={() => {
              setSheet(false)
              setTab('format')
            }}
            onRemake={() => setSheet(false)}
          />
        ) : (
          <>
            <label className="field">
              Post text
              <textarea className="input" rows={4} value={post} onChange={(ev) => setPost(ev.target.value)} />
            </label>
            <button className="pill" onClick={doRender}>
              Make the video
            </button>
            <p>It plays through once while it records. Then you choose where it goes.</p>
            <p className="mono" style={{ fontSize: 12 }}>
              {clipsLeft() === 1 ? '1 CLIP' : `${clipsLeft()} CLIPS`} LEFT THIS MONTH · {getPlan().plan === 'creator' ? 'CREATOR' : 'FREE'}
            </p>
          </>
        )}
      </Sheet>
      {toast}
    </div>
  )
}

function Choice({ on, onClick, title, sub, children }: { on: boolean; onClick: () => void; title: string; sub: string; children: React.ReactNode }) {
  return (
    <button aria-pressed={on} onClick={onClick} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '14px 8px', borderRadius: 16, background: 'var(--card)', boxShadow: on ? 'inset 0 0 0 2px var(--ink)' : 'none', transition: 'box-shadow .3s ease' }}>
      <span style={{ height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{children}</span>
      <span style={{ fontSize: 13, fontWeight: 600 }}>{title}</span>
      <span className="muted" style={{ fontSize: 12, textAlign: 'center' }}>
        {sub}
      </span>
    </button>
  )
}

const SAMPLE = 'Every good story starts with one small voice in a quiet room'.split(' ').map((text, i) => ({ t: i * 0.4, end: i * 0.4 + 0.4, text, line: 0 }))

// A small live drawing of each art style in the clip's own colours.
function ArtChoice({ id, label, sub, on, look, words, peaks, len, palette, onClick }: { id: StyleId; label: string; sub: string; on: boolean; look: Look; words: Word[]; peaks: number[]; len: number; palette: number; onClick: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const ws = words.length ? words : SAMPLE
    const l = words.length ? len : 5
    drawFrame(c.getContext('2d')!, c.width, c.height, {
      look: { ...look, style: id, format: 'square', showTitle: false },
      t: l * 0.45,
      len: l,
      words: ws,
      peaks,
      level: 0.5,
      showName: '',
      epTitle: '',
      palette,
    })
  }, [id, look, words, peaks, len, palette])
  return (
    <button aria-pressed={on} onClick={onClick} title={sub} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, padding: '8px 6px 9px', borderRadius: 14, background: 'var(--card)', boxShadow: on ? 'inset 0 0 0 2px var(--ink)' : 'none', transition: 'box-shadow .3s ease' }}>
      <canvas ref={ref} width={144} height={144} aria-hidden="true" style={{ width: 64, height: 64, borderRadius: 10 }} />
      <span style={{ fontSize: 12, fontWeight: 600 }}>{label}</span>
    </button>
  )
}

// The whole cut's waveform with draggable start and end handles.
function RangeWave({ peaks, total, range, t, onChange }: { peaks: number[]; total: number; range: [number, number]; t: number; onChange: (a: number, b: number) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<null | { which: 's' | 'e' | 'm'; x0: number; r0: [number, number] }>(null)
  const n = 64
  const bars = Array.from({ length: n }, (_, i) => (peaks.length ? peaks[Math.floor((i / n) * peaks.length)]! : 0.5))
  const pct = (x: number) => `${((x / (total || 1)) * 100).toFixed(2)}%`
  const secAt = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect()
    return Math.max(0, Math.min(total, ((clientX - r.left) / r.width) * total))
  }
  const down = (ev: React.PointerEvent) => {
    const sec = secAt(ev.clientX)
    const [a, b] = range
    const tol = total * 0.04
    const which = Math.abs(sec - a) < tol ? 's' : Math.abs(sec - b) < tol ? 'e' : sec > a && sec < b ? 'm' : sec < a ? 's' : 'e'
    drag.current = { which, x0: sec, r0: range }
    ;(ev.currentTarget as Element).setPointerCapture(ev.pointerId)
    if (which === 's') onChange(sec, b)
    if (which === 'e') onChange(a, sec)
  }
  const move = (ev: React.PointerEvent) => {
    const g = drag.current
    if (!g) return
    const sec = secAt(ev.clientX)
    const [a, b] = g.r0
    if (g.which === 's') onChange(sec, b)
    else if (g.which === 'e') onChange(a, sec)
    else {
      const dx = sec - g.x0
      const len = b - a
      const na = Math.max(0, Math.min(total - len, a + dx))
      onChange(na, na + len)
    }
  }
  const nudge = (which: 's' | 'e', by: number) => (which === 's' ? onChange(range[0] + by, range[1]) : onChange(range[0], range[1] + by))
  return (
    <div
      ref={ref}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      style={{ position: 'relative', height: 64, borderRadius: 14, background: 'var(--card)', touchAction: 'none', userSelect: 'none' }}
    >
      <div aria-hidden="true" style={{ position: 'absolute', inset: '0 6px', display: 'flex', alignItems: 'center', gap: 2 }}>
        {bars.map((p, i) => {
          const sec = ((i + 0.5) / n) * total
          const inside = sec >= range[0] && sec <= range[1]
          return <span key={i} style={{ flex: 1, height: `${Math.max(10, p * 80)}%`, borderRadius: 1, background: inside ? 'var(--accent)' : '#CFCBC2', transition: 'background-color .2s ease' }} />
        })}
      </div>
      <div aria-hidden="true" style={{ position: 'absolute', top: 0, bottom: 0, left: pct(range[0]), width: `calc(${pct(range[1] - range[0])})`, border: '2.5px solid var(--accent)', borderRadius: 10, background: 'rgba(232,84,42,0.08)', pointerEvents: 'none' }} />
      {(['s', 'e'] as const).map((w) => (
        <div
          key={w}
          role="slider"
          tabIndex={0}
          aria-label={w === 's' ? 'Clip start' : 'Clip end'}
          aria-valuemin={0}
          aria-valuemax={Math.round(total)}
          aria-valuenow={Math.round(w === 's' ? range[0] : range[1])}
          onKeyDown={(ev) => {
            if (ev.key === 'ArrowLeft') nudge(w, -1)
            if (ev.key === 'ArrowRight') nudge(w, 1)
          }}
          style={{ position: 'absolute', top: -4, bottom: -4, left: pct(w === 's' ? range[0] : range[1]), width: 22, marginLeft: -11, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}
        >
          <span style={{ width: 12, height: 36, borderRadius: 6, background: 'var(--accent)', boxShadow: '0 2px 8px rgba(232,84,42,.4)' }} />
        </div>
      ))}
      <span aria-hidden="true" style={{ position: 'absolute', top: 4, bottom: 4, left: pct(t), width: 2, background: 'var(--ink)', borderRadius: 1, pointerEvents: 'none' }} />
    </div>
  )
}
