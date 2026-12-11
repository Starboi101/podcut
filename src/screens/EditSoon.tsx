import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { EpisodeTitle, EpisodeTop } from '../components/EpisodeHeader'
import { Icon, PauseIcon, PlayIcon } from '../components/Icon'
import { useToast } from '../components/Toast'
import { useData } from '../lib/store'
import type { Line } from '../lib/types'
import { usePlayer } from '../lib/usePlayer'
import { fmt } from '../lib/util'
import Missing from './Missing'

// A preview of the Edit room: the latest cut laid out on four tracks with a
// moving playhead. Playing and selecting work; the editing tools arrive next.

interface Clip {
  id: string
  start: number
  end: number
  label: string
}

const TRACKS = [
  { id: 'voice', name: 'Voice', color: '#B4441A', soft: '#5A2A17' },
  { id: 'guest', name: 'Guest', color: '#5B7FA8', soft: '#24344A' },
  { id: 'music', name: 'Music', color: '#8F9C6E', soft: '#323826' },
  { id: 'room', name: 'Room tone', color: '#7A766D', soft: '#2E2D2A' },
]
const TOOLS = ['Split', 'Trim', 'Fade', 'Ripple delete', 'Duplicate', 'Undo']

function clipsFor(lines: Line[], duration: number): Record<string, Clip[]> {
  const voice: Clip[] = []
  const guest: Clip[] = []
  lines.forEach((l, i) => {
    const target = l.speaker === 'GUEST' ? guest : voice
    const last = target[target.length - 1]
    // Join neighbouring lines from the same speaker into one clip.
    if (last && Math.abs(last.end - l.start) < 0.5) {
      last.end = l.end
      last.label += ' ' + l.text
    } else target.push({ id: `${target === guest ? 'g' : 'v'}${i}`, start: l.start, end: l.end, label: l.text })
  })
  if (!lines.length) voice.push({ id: 'v0', start: 0, end: duration, label: 'Rough cut' })
  return {
    voice,
    guest,
    music: [
      { id: 'm1', start: 0, end: Math.min(duration, duration * 0.22), label: 'Theme (temp)' },
      { id: 'm2', start: duration * 0.78, end: duration, label: 'Outro bed' },
    ],
    room: [{ id: 'r1', start: 0, end: duration, label: 'Kitchen room tone' }],
  }
}

export default function EditSoon() {
  const { id } = useParams()
  const d = useData()
  const [toast, flash] = useToast()
  const ep = d.episodes.find((e) => e.id === id)
  const ver = useMemo(() => {
    const vs = d.versions.filter((v) => v.episodeId === id).sort((a, b) => b.number - a.number)
    return vs.find((v) => v.id === ep?.liveVersionId) ?? vs[0]
  }, [d.versions, id, ep?.liveVersionId])
  const player = usePlayer(ver?.audioKey, ver?.duration)
  const [zoom, setZoom] = useState(1)
  const [sel, setSel] = useState<string | null>(null)
  const [muted, setMuted] = useState<Record<string, boolean>>({})

  if (!d.ready) return null
  if (!ep) return <Missing />

  const total = player.duration || ver?.duration || 1
  const pxPerSec = (zoom === 1 ? 300 : zoom === 2 ? 700 : 1500) / total
  const width = Math.max(300, total * pxPerSec)
  const clips = ver ? clipsFor(ver.transcript, total) : {}
  const selected = Object.values(clips)
    .flat()
    .find((c) => c.id === sel)

  return (
    <div className="frame">
      <div className="page dark">
        <header className="top">
          <EpisodeTop ep={ep} stage="edit" action={<span style={{ width: 40 }} />} />
          <EpisodeTitle ep={ep} sub={ver ? `edit room · from v${ver.number}` : 'edit room'} />
        </header>

        {!ver ? (
          <main className="scroll" style={{ padding: '12px 20px 40px', display: 'flex', flexDirection: 'column', gap: 14 }}>
            <p className="rise" style={{ margin: 0, color: '#B9B5AC', fontSize: 14, lineHeight: 1.5 }}>
              The edit room lays your latest cut out on tracks. Upload a rough cut first, then come back here.
            </p>
            <Link to={`/e/${ep.id}/upload`} className="pill light tap">
              <Icon name="upload" />
              Upload a rough cut
            </Link>
          </main>
        ) : (
          <main className="scroll" style={{ padding: '4px 0 40px', display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="rise" style={{ margin: '0 16px', padding: '10px 14px', borderRadius: 14, background: '#2A2926', fontSize: 12.5, lineHeight: 1.45, color: '#D9D5CC' }}>
              Preview. You can play the cut, tap clips and zoom. Cutting, moving and fading clips come in the next build.
            </div>

            <div className="row between" style={{ padding: '0 16px' }}>
              <div className="row" style={{ gap: 10 }}>
                <button className="play-btn" style={{ width: 48, height: 48 }} onClick={player.toggle} aria-label={player.playing ? 'Pause' : 'Play'}>
                  {player.playing ? <PauseIcon /> : <PlayIcon />}
                </button>
                <span className="mono" style={{ fontSize: 13, color: '#D9D5CC' }}>
                  {fmt(player.t)} / {fmt(total)}
                </span>
              </div>
              <div className="row" style={{ gap: 4, padding: 3, borderRadius: 18, background: '#2A2926' }} role="group" aria-label="Zoom">
                {[1, 2, 3].map((z) => (
                  <button key={z} aria-pressed={zoom === z} onClick={() => setZoom(z)} className="mono" style={{ height: 30, minWidth: 34, borderRadius: 15, fontSize: 12, background: zoom === z ? '#FAFAF8' : 'transparent', color: zoom === z ? '#161615' : '#B9B5AC' }}>
                    {z}×
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex' }}>
              <div style={{ width: 84, flexShrink: 0, paddingTop: 22, display: 'flex', flexDirection: 'column', gap: 8, paddingLeft: 12 }}>
                {TRACKS.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setMuted({ ...muted, [t.id]: !muted[t.id] })}
                    aria-pressed={!!muted[t.id]}
                    aria-label={`${muted[t.id] ? 'Unmute' : 'Mute'} ${t.name}`}
                    style={{ height: 56, display: 'flex', flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'center', gap: 4, textAlign: 'left' }}
                  >
                    <span style={{ fontSize: 12, fontWeight: 600, color: muted[t.id] ? '#6B6860' : '#FAFAF8' }}>{t.name}</span>
                    <span className="mono" style={{ fontSize: 9.5, padding: '1px 6px', borderRadius: 5, background: muted[t.id] ? '#B4441A' : '#2A2926', color: '#FAFAF8' }}>
                      {muted[t.id] ? 'MUTED' : 'M'}
                    </span>
                  </button>
                ))}
              </div>
              <div style={{ flex: 1, overflowX: 'auto', paddingRight: 16 }}>
                <div
                  style={{ position: 'relative', width, transition: 'width .5s var(--spring)' }}
                  onClick={(e) => {
                    if ((e.target as HTMLElement).dataset.clip) return
                    const r = e.currentTarget.getBoundingClientRect()
                    player.seek(((e.clientX - r.left) / r.width) * total)
                    setSel(null)
                  }}
                >
                  <div className="mono" style={{ height: 22, position: 'relative', fontSize: 9.5, color: '#6B6860' }} aria-hidden="true">
                    {Array.from({ length: Math.floor(total / (zoom === 1 ? 15 : 5)) + 1 }, (_, i) => i * (zoom === 1 ? 15 : 5)).map((s) => (
                      <span key={s} style={{ position: 'absolute', left: s * pxPerSec, top: 4, borderLeft: '1px solid #3A3935', paddingLeft: 3 }}>
                        {fmt(s)}
                      </span>
                    ))}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {TRACKS.map((t) => (
                      <div key={t.id} style={{ position: 'relative', height: 56, borderRadius: 10, background: '#1F1E1C', opacity: muted[t.id] ? 0.35 : 1, transition: 'opacity .3s ease' }}>
                        {(clips[t.id] ?? []).map((c) => {
                          const on = sel === c.id
                          return (
                            <button
                              key={c.id}
                              data-clip="1"
                              onClick={() => {
                                setSel(on ? null : c.id)
                                player.seek(c.start)
                              }}
                              aria-pressed={on}
                              style={{
                                position: 'absolute',
                                left: c.start * pxPerSec,
                                width: Math.max(6, (c.end - c.start) * pxPerSec - 2),
                                top: 3,
                                bottom: 3,
                                borderRadius: 8,
                                background: on ? t.color : t.soft,
                                border: `1.5px solid ${t.color}`,
                                boxShadow: on ? `0 6px 18px ${t.color}55` : 'none',
                                transform: on ? 'translateY(-2px)' : 'none',
                                transition: 'transform .35s var(--bounce), background-color .25s ease, left .5s var(--spring), width .5s var(--spring)',
                                overflow: 'hidden',
                                padding: '4px 6px',
                                textAlign: 'left',
                                fontSize: 10.5,
                                lineHeight: 1.25,
                                color: '#FAFAF8',
                              }}
                            >
                              <span data-clip="1" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                                {c.label}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    ))}
                  </div>
                  <span aria-hidden="true" style={{ position: 'absolute', top: 18, bottom: -4, left: (player.t / total) * width, width: 2, background: 'var(--peach)', borderRadius: 1, pointerEvents: 'none' }} />
                </div>
              </div>
            </div>

            <div style={{ padding: '0 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <span className="eyebrow" style={{ color: '#8A867D' }}>
                {selected ? `Selected · ${fmt(selected.start)} to ${fmt(selected.end)}` : 'Tools · tap a clip first'}
              </span>
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                {TOOLS.map((tool) => (
                  <button key={tool} className="chip sm" onClick={() => flash(`${tool} arrives in the next build.`)} style={{ background: '#2A2926', color: selected || tool === 'Undo' ? '#FAFAF8' : '#6B6860' }}>
                    {tool}
                  </button>
                ))}
              </div>
            </div>
          </main>
        )}
      </div>
      {toast}
    </div>
  )
}
