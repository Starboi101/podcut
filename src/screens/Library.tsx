import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Cover } from '../components/Cover'
import { Icon, PauseIcon, PlayIcon } from '../components/Icon'
import { Sheet } from '../components/Sheet'
import { useToast } from '../components/Toast'
import { clearDemo, demoShowIds, loadExample } from '../lib/sample'
import { createEpisode, createShow, useData } from '../lib/store'
import type { Episode, Stage } from '../lib/types'
import { usePlayer } from '../lib/usePlayer'
import { fmt, plural, when } from '../lib/util'

export const STAGE: Record<Stage, { label: string; bg: string; ink: string }> = {
  ideas: { label: 'Ideas', bg: '#F3E6DE', ink: '#8C3312' },
  cut: { label: 'Rough cut', bg: '#121211', ink: '#FAFAF8' },
  edit: { label: 'Editing', bg: '#DDE6F0', ink: '#1F3A5A' },
}

type SheetName = null | 'new' | 'episode' | 'show' | 'upload' | 'clip'

export default function Library() {
  const d = useData()
  const nav = useNavigate()
  const [toast, flash] = useToast()
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<'all' | 'ideas' | 'cuts'>('all')
  const [showId, setShowId] = useState<string | null>(null)
  const [grid, setGrid] = useState(false)
  const [sheet, setSheet] = useState<SheetName>(null)
  const [intent, setIntent] = useState<'ideas' | 'upload'>('ideas')
  const [nonce, setNonce] = useState(0)
  const [playingId, setPlayingId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const showById = (id: string) => d.shows.find((s) => s.id === id)
  const query = q.trim().toLowerCase()
  const match = (title: string, sid: string) =>
    (!showId || showId === sid) && (!query || title.toLowerCase().includes(query) || (showById(sid)?.name ?? '').toLowerCase().includes(query))

  const episodes = useMemo(
    () =>
      d.episodes
        .filter((e) => match(e.title, e.showId) && (filter === 'all' || (filter === 'ideas' ? e.stage === 'ideas' : e.stage !== 'ideas')))
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [d.episodes, d.shows, query, showId, filter], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const ideas = useMemo(
    () =>
      filter === 'cuts'
        ? []
        : d.ideas
            .filter((i) => match(i.title, i.showId))
            .sort((a, b) => b.createdAt - a.createdAt)
            .slice(0, 6),
    [d.ideas, d.shows, query, showId, filter], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const playingIdea = d.ideas.find((i) => i.id === playingId)
  const player = usePlayer(playingIdea?.audioKey, playingIdea?.duration)

  const demoIds = demoShowIds()
  const hasDemo = d.shows.some((s) => demoIds.includes(s.id))
  const [sureClear, setSureClear] = useState(false)
  const firstRun = d.ready && d.episodes.length === 0 && d.shows.length === 0
  const bump = () => setNonce((n) => n + 1)

  const epMeta = (e: Episode) => {
    const vs = d.versions.filter((v) => v.episodeId === e.id)
    if (e.stage === 'ideas' || !vs.length) {
      const n = d.ideas.filter((i) => i.episodeId === e.id).length
      return `${plural(n, 'idea')} · ${when(e.updatedAt)}`
    }
    const open = d.notes.filter((n) => n.episodeId === e.id && !n.done).length
    return `v${Math.max(...vs.map((v) => v.number))} · ${plural(open, 'note')} · ${when(e.updatedAt)}`
  }
  const epHref = (e: Episode) => `/e/${e.id}/${e.stage === 'ideas' ? 'ideas' : 'cut'}`

  const tryExample = async () => {
    setBusy(true)
    await loadExample()
    setBusy(false)
    flash('Demo shows added. Tap an episode to try it.')
  }

  return (
    <div className="frame">
      <div className={'page' + (sheet ? ' dimmed' : '')}>
        <header className="top">
          <div className="row between">
            <h1 className="serif" style={{ margin: 0, fontSize: 30 }}>
              Library
            </h1>
            {!firstRun && (
              <button
                className="icon-btn"
                aria-label={grid ? 'Show as a list' : 'Show as a grid'}
                onClick={() => {
                  setGrid(!grid)
                  bump()
                }}
              >
                <Icon name={grid ? 'list' : 'grid'} />
              </button>
            )}
          </div>
          {!firstRun && (
            <>
              <label className="row" style={{ height: 44, padding: '0 14px', borderRadius: 14, background: 'var(--soft)', color: 'var(--muted)' }}>
                <Icon name="search" size={16} />
                <span className="sr">Search the library</span>
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search shows, episodes, ideas"
                  style={{ flex: 1, border: 0, background: 'transparent', fontSize: 16, color: 'var(--ink)', outline: 'none', minWidth: 0 }}
                />
              </label>
              <div className="row" style={{ gap: 6 }}>
                {(
                  [
                    ['all', 'All'],
                    ['ideas', 'Ideas'],
                    ['cuts', 'Cuts and edits'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    className="chip"
                    aria-pressed={filter === id}
                    onClick={() => {
                      setFilter(id)
                      bump()
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </>
          )}
        </header>

        <main className="scroll" style={{ padding: '8px 0 120px', display: 'flex', flexDirection: 'column', gap: 20 }}>
          {firstRun && (
            <section style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '8px 20px' }}>
              <h2 className="serif rise" style={{ margin: 0, fontSize: 24, lineHeight: 1.2 }}>
                Your private place for episodes in progress
              </h2>
              <p className="muted rise" style={{ margin: '0 0 6px', fontSize: 14, lineHeight: 1.5, animationDelay: '80ms' }}>
                Nothing here is public. Everything stays on this phone. Start anywhere:
              </p>
              {(
                [
                  ['1', 'var(--accent)', '#fff', 'Record an idea', 'Talk through a segment before you have tape', () => openEpisodeForm('ideas')],
                  ['2', 'var(--ink)', '#fff', 'Upload a rough cut', 'Play it with a transcript and notes', () => openEpisodeForm('upload')],
                  ['3', '#E4E2DC', 'var(--ink)', 'Share one link', 'It always plays your latest version', () => flash('Upload a cut first, then tap the link button on it.')],
                ] as const
              ).map(([n, bg, ink, title, sub, go], i) => (
                <button key={n} className="option rise" style={{ animationDelay: `${160 + i * 80}ms`, padding: 16, borderRadius: 18 }} onClick={go}>
                  <span className="mono" style={{ width: 32, height: 32, flexShrink: 0, borderRadius: 16, background: bg, color: ink, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13 }}>
                    {n}
                  </span>
                  <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <span className="option-title">{title}</span>
                    <span className="option-sub">{sub}</span>
                  </span>
                </button>
              ))}
              <button className="pill soft rise" style={{ marginTop: 8, animationDelay: '420ms' }} onClick={tryExample} disabled={busy}>
                {busy ? <span className="spinner" /> : null}
                Load the demo shows
              </button>
            </section>
          )}

          {hasDemo && (
            <div className="row rise" style={{ margin: '0 16px', gap: 10, padding: '10px 10px 10px 14px', borderRadius: 16, background: 'var(--accent-soft)' }}>
              <span style={{ flex: 1, fontSize: 13, lineHeight: 1.4, color: 'var(--accent-ink)' }}>
                {sureClear ? 'Remove the demo shows? Your own work stays.' : 'These are demo shows to explore. Tap an episode to try it.'}
              </span>
              <button
                className="chip sm"
                style={{ background: sureClear ? 'var(--accent)' : '#fff', color: sureClear ? '#fff' : 'var(--ink)' }}
                onClick={async () => {
                  if (!sureClear) return setSureClear(true)
                  await clearDemo()
                  setSureClear(false)
                  setShowId(null)
                  flash('Demo cleared. Tap New to start your own.')
                }}
              >
                {sureClear ? 'Yes, clear' : 'Clear demo'}
              </button>
            </div>
          )}

          {!firstRun && (
            <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <h2 className="eyebrow" style={{ padding: '0 20px' }}>
                Shows · tap to filter
              </h2>
              <div style={{ display: 'flex', gap: 12, overflowX: 'auto', padding: '4px 20px 8px', scrollbarWidth: 'none' }}>
                {d.shows.map((sh) => {
                  const on = showId === sh.id
                  const n = d.episodes.filter((e) => e.showId === sh.id).length
                  const m = d.ideas.filter((i) => i.showId === sh.id).length
                  return (
                    <button
                      key={sh.id}
                      aria-pressed={on}
                      onClick={() => {
                        setShowId(on ? null : sh.id)
                        bump()
                      }}
                      style={{ flexShrink: 0, width: 120, display: 'flex', flexDirection: 'column', gap: 8, textAlign: 'left', opacity: !showId || on ? 1 : 0.45 }}
                    >
                      <Cover palette={sh.palette} size={120} radius={18} lift={on} />
                      <span style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                        <span style={{ fontSize: 13, fontWeight: 600 }}>{sh.name}</span>
                        <span className="mono muted" style={{ fontSize: 10.5 }}>
                          {plural(n, 'episode')} · {plural(m, 'idea')}
                        </span>
                      </span>
                    </button>
                  )
                })}
                <button onClick={() => setSheet('show')} style={{ flexShrink: 0, width: 120, display: 'flex', flexDirection: 'column', gap: 8, textAlign: 'left' }}>
                  <span style={{ width: 120, height: 120, borderRadius: 18, border: '1.5px dashed #CFCBC2', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--muted)' }}>
                    <Icon name="plus" size={22} />
                  </span>
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)' }}>New show</span>
                </button>
              </div>
            </section>
          )}

          {episodes.length > 0 && (
            <section className="section" key={'e' + nonce}>
              <h2 className="eyebrow" style={{ padding: '0 4px' }}>
                Episodes · {episodes.length}
              </h2>
              {grid ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
                  {episodes.map((e, i) => {
                    const sh = showById(e.showId)
                    const st = STAGE[e.stage]
                    return (
                      <Link key={e.id} to={epHref(e)} className="tap rise" style={{ animationDelay: `${i * 55}ms`, display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <span style={{ position: 'relative', display: 'block', aspectRatio: '1 / 1' }}>
                          <CoverFill palette={sh?.palette ?? 0} />
                          <span className="badge" style={{ position: 'absolute', left: 10, top: 10, background: st.bg, color: st.ink }}>
                            {st.label}
                          </span>
                        </span>
                        <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <span style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.3 }}>{e.title}</span>
                          <span className="mono muted" style={{ fontSize: 10.5 }}>
                            {epMeta(e)}
                          </span>
                        </span>
                      </Link>
                    )
                  })}
                </div>
              ) : (
                <div className="list">
                  {episodes.map((e, i) => {
                    const sh = showById(e.showId)
                    const st = STAGE[e.stage]
                    return (
                      <Link key={e.id} to={epHref(e)} className="tap rise card" style={{ animationDelay: `${i * 55}ms`, display: 'flex', alignItems: 'center', gap: 12, padding: 10 }}>
                        <Cover palette={sh?.palette ?? 0} size={56} radius={12} />
                        <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <span className="muted" style={{ fontSize: 11.5 }}>
                            {sh?.name}
                          </span>
                          <span style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.3 }}>{e.title}</span>
                          <span className="row" style={{ gap: 6 }}>
                            <span className="badge" style={{ background: st.bg, color: st.ink }}>
                              {st.label}
                            </span>
                            <span className="mono muted" style={{ fontSize: 10.5 }}>
                              {epMeta(e)}
                            </span>
                          </span>
                        </span>
                        <span className="muted">
                          <Icon name="chevron" size={16} />
                        </span>
                      </Link>
                    )
                  })}
                </div>
              )}
            </section>
          )}

          {ideas.length > 0 && (
            <section className="section" key={'i' + nonce}>
              <h2 className="eyebrow" style={{ padding: '0 4px' }}>
                Recent ideas · {ideas.length}
              </h2>
              {ideas.map((it, i) => {
                const isPlaying = playingId === it.id && player.playing
                const ep = d.episodes.find((e) => e.id === it.episodeId)
                return (
                  <div key={it.id} className="card rise" style={{ animationDelay: `${i * 55 + 80}ms`, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div className="row" style={{ gap: 12 }}>
                      {it.kind === 'memo' ? (
                        <button
                          aria-label={(isPlaying ? 'Pause ' : 'Play ') + it.title}
                          onClick={() => {
                            if (playingId === it.id) player.toggle()
                            else {
                              setPlayingId(it.id)
                              setTimeout(() => player.play(), 120)
                            }
                          }}
                          style={{ width: 42, height: 42, flexShrink: 0, borderRadius: 21, background: isPlaying ? 'var(--accent)' : 'var(--ink)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                        >
                          {isPlaying ? <PauseIcon size={15} /> : <PlayIcon size={15} />}
                        </button>
                      ) : (
                        <span style={{ width: 42, height: 42, flexShrink: 0, borderRadius: 12, background: '#E4E2DC', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <Icon name="text" size={16} />
                        </span>
                      )}
                      <Link to={`/e/${it.episodeId}/ideas`} style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <span style={{ fontSize: 14, fontWeight: 600 }}>{it.title}</span>
                        <span className="mono muted" style={{ fontSize: 10.5 }}>
                          {it.kind === 'memo' ? `VOICE MEMO · ${fmt(it.duration)}` : 'NOTE'} · {ep?.title ?? ''} · {when(it.createdAt)}
                        </span>
                      </Link>
                    </div>
                    {playingId === it.id && (
                      <div aria-hidden="true" style={{ height: 3, borderRadius: 2, background: '#E0DDD6', overflow: 'hidden' }}>
                        <div style={{ height: 3, background: 'var(--accent)', width: `${(player.t / (player.duration || 1)) * 100}%` }} />
                      </div>
                    )}
                  </div>
                )
              })}
            </section>
          )}

          {!firstRun && d.ready && episodes.length === 0 && ideas.length === 0 && <p className="empty">Nothing matches that yet.</p>}
          {!firstRun && !hasDemo && (
            <button className="pill soft" style={{ margin: '8px 16px 0' }} onClick={tryExample} disabled={busy}>
              {busy ? <span className="spinner" /> : null}
              {busy ? 'Adding demo shows…' : 'Add demo shows to explore'}
            </button>
          )}
        </main>

        <button className="pill fab" onClick={() => setSheet('new')}>
          <Icon name="plus" stroke={2.4} />
          New
        </button>
      </div>

      <Sheet open={sheet === 'new'} onClose={() => setSheet(null)} label="Create something new">
        <h2>Start something</h2>
        <NewOption delay={60} icon={<span style={{ width: 14, height: 14, borderRadius: 7, background: '#fff' }} />} bg="var(--accent)" title="Record an idea" sub="A voice memo or note for a new or existing episode" onClick={() => openEpisodeForm('ideas')} />
        <NewOption delay={110} icon={<Icon name="upload" stroke={2.2} />} bg="var(--ink)" ink="var(--bg)" title="Upload a rough cut" sub="Or a new version of one you already shared" onClick={() => openEpisodeForm('upload')} />
        <NewOption
          delay={135}
          icon={
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8z" />
            </svg>
          }
          bg="var(--accent-soft)"
          ink="var(--accent)"
          title="Make a social clip"
          sub="A short video from any cut"
          onClick={() => setSheet('clip')}
          square
        />
        <NewOption delay={190} icon={<Icon name="plus" stroke={2.2} />} bg="#E4E2DC" title="New show" sub="Cover art and episodes" onClick={() => setSheet('show')} square />
      </Sheet>

      <Sheet open={sheet === 'clip'} onClose={() => setSheet(null)} label="Make a social clip">
        <h2>Make a social clip</h2>
        <p>Pick the episode. The clip comes from its latest cut.</p>
        <div className="list">
          {d.episodes
            .filter((e) => d.versions.some((v) => v.episodeId === e.id))
            .sort((a, b) => b.updatedAt - a.updatedAt)
            .map((e, i) => (
              <button key={e.id} className="option rise" style={{ animationDelay: `${40 + i * 40}ms`, padding: '12px 14px' }} onClick={() => nav(`/e/${e.id}/clip`)}>
                <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span className="option-title" style={{ fontSize: 14 }}>
                    {e.title}
                  </span>
                  <span className="option-sub">{d.shows.find((s) => s.id === e.showId)?.name}</span>
                </span>
                <Icon name="chevron" size={16} />
              </button>
            ))}
          {!d.versions.length && <p>Upload a rough cut first.</p>}
        </div>
      </Sheet>

      <EpisodeForm open={sheet === 'episode'} intent={intent} onClose={() => setSheet(null)} onDone={(e) => nav(intent === 'upload' ? `/e/${e.id}/upload` : `/e/${e.id}/ideas`)} />

      <ShowForm
        open={sheet === 'show'}
        onClose={() => setSheet(null)}
        onDone={(name) => {
          setSheet(null)
          flash(`${name} is ready. Add an episode with New.`)
        }}
      />
      {toast}
    </div>
  )

  function openEpisodeForm(i: 'ideas' | 'upload') {
    setIntent(i)
    setSheet('episode')
  }
}

function CoverFill({ palette }: { palette: number }) {
  return (
    <span style={{ position: 'absolute', inset: 0, borderRadius: 18, overflow: 'hidden', display: 'block' }}>
      <span style={{ position: 'absolute', inset: 0, display: 'block' }}>
        <Cover palette={palette} size={400} radius={0} />
      </span>
    </span>
  )
}

function NewOption({ delay, icon, bg, ink = '#121211', title, sub, onClick, square }: { delay: number; icon: React.ReactNode; bg: string; ink?: string; title: string; sub: string; onClick: () => void; square?: boolean }) {
  return (
    <button className="option rise" style={{ animationDelay: `${delay}ms` }} onClick={onClick}>
      <span aria-hidden="true" style={{ width: 44, height: 44, flexShrink: 0, borderRadius: square ? 12 : 22, background: bg, color: ink, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {icon}
      </span>
      <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span className="option-title">{title}</span>
        <span className="option-sub">{sub}</span>
      </span>
    </button>
  )
}

// Pick an existing episode, or name a new one (and its show, the first time).
function EpisodeForm({ open, intent, onClose, onDone }: { open: boolean; intent: 'ideas' | 'upload'; onClose: () => void; onDone: (e: Episode) => void }) {
  const d = useData()
  const [title, setTitle] = useState('')
  const [showName, setShowName] = useState('')
  const [showId, setShowId] = useState<string | null>(null)
  const sid = showId ?? d.shows[0]?.id ?? null
  const existing = [...d.episodes].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 5)
  const create = async () => {
    let s = sid
    if (!s) s = (await createShow(showName || 'My show')).id
    const n = d.episodes.filter((e) => e.showId === s).length + 1
    const e = await createEpisode(s, title || `Episode ${n}`, intent === 'upload' ? 'cut' : 'ideas')
    setTitle('')
    onDone(e)
  }
  return (
    <Sheet open={open} onClose={onClose} label={intent === 'upload' ? 'Upload a rough cut' : 'Record an idea'}>
      <h2>{intent === 'upload' ? 'Upload a rough cut' : 'Record an idea'}</h2>
      {existing.length > 0 && (
        <>
          <p>Add to an episode you already have</p>
          <div className="list">
            {existing.map((e, i) => (
              <button key={e.id} className="option rise" style={{ animationDelay: `${40 + i * 40}ms`, padding: '12px 14px' }} onClick={() => onDone(e)}>
                <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span className="option-title" style={{ fontSize: 14 }}>
                    {e.title}
                  </span>
                  <span className="option-sub">{d.shows.find((s) => s.id === e.showId)?.name}</span>
                </span>
                <Icon name="chevron" size={16} />
              </button>
            ))}
          </div>
          <p style={{ marginTop: 6 }}>Or start a new episode</p>
        </>
      )}
      {d.shows.length === 0 ? (
        <label className="field">
          Show name
          <input className="input" value={showName} onChange={(e) => setShowName(e.target.value)} placeholder="e.g. Kitchen Radio" />
        </label>
      ) : (
        d.shows.length > 1 && (
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            {d.shows.map((s) => (
              <button key={s.id} className="chip sm" aria-pressed={s.id === sid} onClick={() => setShowId(s.id)}>
                {s.name}
              </button>
            ))}
          </div>
        )
      )}
      <label className="field">
        Episode title
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Ep 02 · The storm episode" onKeyDown={(e) => e.key === 'Enter' && create()} />
      </label>
      <button className="pill" onClick={create}>
        {intent === 'upload' ? 'Next: choose the audio' : 'Start the ideas board'}
      </button>
    </Sheet>
  )
}

function ShowForm({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (name: string) => void }) {
  const [name, setName] = useState('')
  const [palette, setPalette] = useState(0)
  const save = async () => {
    const s = await createShow(name, palette)
    setName('')
    onDone(s.name)
  }
  return (
    <Sheet open={open} onClose={onClose} label="New show">
      <h2>New show</h2>
      <div className="row" style={{ gap: 10, overflowX: 'auto', paddingBottom: 4 }}>
        {[0, 1, 2, 3, 4, 5].map((p) => (
          <button key={p} aria-label={`Cover style ${p + 1}`} aria-pressed={palette === p} onClick={() => setPalette(p)} style={{ borderRadius: 14, padding: 3, border: palette === p ? '2px solid var(--ink)' : '2px solid transparent' }}>
            <Cover palette={p} size={56} radius={11} />
          </button>
        ))}
      </div>
      <label className="field">
        Show name
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Night Bus Essays" onKeyDown={(e) => e.key === 'Enter' && save()} />
      </label>
      <button className="pill" onClick={save}>
        Create show
      </button>
    </Sheet>
  )
}
