import { useMemo, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Cover } from '../components/Cover'
import { Icon, PauseIcon, PlayIcon } from '../components/Icon'
import { NewMenu, type SheetName } from '../components/NewMenu'
import { EditMark } from '../components/Marks'
import { LostTakes } from '../components/LostTakes'
import { MeDot } from '../components/MeDot'
import { ShowSettings } from '../components/ShowSettings'
import { FoundWords, Marked } from '../components/FoundWords'
import { TabBar } from '../components/TabBar'
import { useToast } from '../components/Toast'
import { lower, wordsOf } from '../lib/kinds'
import { clearDemo, demoShowIds, loadExample } from '../lib/sample'
import { ideaMatch, matches, queryWords, searchWords } from '../lib/search'
import { openNotesOn, useData } from '../lib/store'
import { ownerName, useTeams } from '../lib/teams'
import type { Episode, Stage } from '../lib/types'
import { usePlayer } from '../lib/usePlayer'
import { fmt, plural, when } from '../lib/util'

export const STAGE: Record<Stage, { label: string; bg: string; ink: string }> = {
  ideas: { label: 'Ideas', bg: '#FBE6DD', ink: 'var(--accent-ink)' },
  cut: { label: 'Rough cut', bg: '#121211', ink: '#FAFAF8' },
  edit: { label: 'Editing', bg: '#DDE6F0', ink: '#1F3A5A' },
}


export default function Library() {
  const d = useData()
  const [toast, flash] = useToast()
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<'all' | 'ideas' | 'cuts' | 'shared'>('all')
  useTeams() // re-render when team names arrive
  const [showId, setShowId] = useState<string | null>(null)
  const [grid, setGrid] = useState(false)
  const [sheet, setSheet] = useState<SheetName>(null)
  const [nonce, setNonce] = useState(0)
  const [playingId, setPlayingId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)

  const showById = (id: string) => d.shows.find((s) => s.id === id)
  const query = q.trim().toLowerCase()
  const words = useMemo(() => queryWords(query), [query])
  const match = (title: string, sid: string) => (!showId || showId === sid) && (!query || matches(title, words) || matches(showById(sid)?.name ?? '', words))
  const inFilter = (e: Episode) => filter === 'all' || (filter === 'shared' ? e.ownerId !== d.me.id : filter === 'ideas' ? e.stage === 'ideas' : e.stage !== 'ideas')

  const episodes = useMemo(
    () =>
      d.episodes
        .filter(
          (e) => match(e.title, e.showId) && inFilter(e),
        )
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [d.episodes, d.shows, query, showId, filter], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const ideas = useMemo(
    () =>
      filter === 'cuts' || filter === 'shared'
        ? []
        : d.ideas
            .filter((i) => match(i.title, i.showId) || (query && (!showId || showId === i.showId) && ideaMatch(i, words) !== null))
            .sort((a, b) => b.createdAt - a.createdAt)
            .slice(0, query ? 30 : 6),
    [d.ideas, d.shows, query, showId, filter], // eslint-disable-line react-hooks/exhaustive-deps
  )
  // Words said in a cut or written in a note.
  const found = useMemo(
    () => searchWords(d, query, (e) => (!showId || e.showId === showId) && inFilter(e)),
    [d, query, showId, filter], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const playingIdea = d.ideas.find((i) => i.id === playingId)
  const player = usePlayer(playingIdea?.audioKey, playingIdea?.duration)

  const sharedCount = d.episodes.filter((e) => e.ownerId !== d.me.id).length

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
    const open = openNotesOn(e.id, d).length
    return `v${Math.max(...vs.map((v) => v.number))} · ${plural(open, 'note')} · ${when(e.updatedAt)}`
  }
  const epHref = (e: Episode) => `/e/${e.id}/${e.stage}`
  // A small type label on every piece: "Podcast", "Audio essay", "Interview", "Idea".
  const tagOf = (e: Episode) => wordsOf(showById(e.showId)).label

  const tryExample = async () => {
    setBusy(true)
    await loadExample()
    setBusy(false)
    flash('Demo work added. Tap anything to try it.')
  }

  return (
    <div className="frame">
      <div className={'page' + (sheet || settingsOpen ? ' dimmed' : '')}>
        <header className="top">
          <div className="row between">
            <h1 className="serif" style={{ margin: 0, fontSize: 30 }}>
              Library
            </h1>
<div className="row" style={{ gap: 8 }}>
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
              <MeDot />
            </div>
          </div>
          {!firstRun && (
            <>
              <label className="row" style={{ height: 44, padding: '0 14px', borderRadius: 14, background: 'var(--soft)', color: 'var(--muted)' }}>
                <Icon name="search" size={16} />
                <span className="sr">Search the library</span>
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search everything"
                  style={{ flex: 1, border: 0, background: 'transparent', fontSize: 16, color: 'var(--ink)', outline: 'none', minWidth: 0 }}
                />
              </label>
              <div className="row" style={{ gap: 6 }}>
                {(
                  [
                    ['all', 'All'],
                    ['ideas', 'Ideas'],
                    ['cuts', 'Cuts and edits'],
                    ...(sharedCount ? ([['shared', 'Shared with me']] as const) : []),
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
          <div className="lost-takes">
            <LostTakes flash={flash} />
          </div>
          {firstRun && (
            <section style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '8px 20px' }}>
              <h2 className="serif rise" style={{ margin: 0, fontSize: 24, lineHeight: 1.2 }}>
                Your private place for work in progress
              </h2>
              <p className="muted rise" style={{ margin: '0 0 6px', fontSize: 14, lineHeight: 1.5, animationDelay: '80ms' }}>
                Nothing here is public until you share it. Start anywhere:
              </p>
              {(
                [
                  ['1', 'var(--accent)', '#fff', 'Record an idea', 'Talk through a segment before you have tape', () => openEpisodeForm('ideas')],
                  ['2', 'var(--ink)', '#fff', 'Add a rough cut', 'Record it here or upload it, then play it with notes', () => openEpisodeForm('upload')],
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
                Load the demo
              </button>
            </section>
          )}

          {hasDemo && (
            <div className="row rise" style={{ margin: '0 16px', gap: 10, padding: '10px 10px 10px 14px', borderRadius: 16, background: 'var(--accent-soft)' }}>
              <span style={{ flex: 1, fontSize: 13, lineHeight: 1.4, color: 'var(--accent-ink)' }}>
                {sureClear ? 'Remove the demo work? Your own stays.' : 'This is demo work to explore. Tap anything to try it.'}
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
                Shows, series and more · tap to filter
              </h2>
              <div style={{ display: 'flex', gap: 12, overflowX: 'auto', padding: '4px 20px 8px', scrollbarWidth: 'none' }}>
                {d.shows.filter((x) => !x.single).map((sh) => {
                  const w = wordsOf(sh)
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
                      <Cover palette={sh.palette} art={sh.art} size={120} radius={18} lift={on} />
                      <span style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                        <span style={{ fontSize: 13, fontWeight: 600 }}>{sh.name}</span>
                        <span className="muted" style={{ fontSize: 12 }}>
                          {sh.ownerId !== d.me.id ? 'SHARED' : w.group.toUpperCase()} · {plural(n, lower(w.item))}
                          {sh.kind !== 'ideas' && m ? ` · ${plural(m, 'idea')}` : ''}
                        </span>
                      </span>
                    </button>
                  )
                })}
                <button onClick={() => setSheet('show')} style={{ flexShrink: 0, width: 120, display: 'flex', flexDirection: 'column', gap: 8, textAlign: 'left' }}>
                  <span style={{ width: 120, height: 120, borderRadius: 18, border: '1.5px dashed #CFCBC2', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--muted)' }}>
                    <Icon name="plus" size={22} />
                  </span>
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)' }}>New</span>
                </button>
              </div>
            </section>
          )}

          {(() => {
            const sh = showId ? showById(showId) : undefined
            if (!sh) return null
            const w = wordsOf(sh)
            // Only the owner can change a show's cover, name and description,
            // so only the owner sees the edit marks and gets a tappable card.
            const mine = sh.ownerId === d.me.id
            const Main = mine ? 'button' : 'div'
            return (
              <div className="show-card rise" key={'s' + sh.id}>
                <Main
                  className="show-card-main"
                  {...(mine ? { onClick: () => setSettingsOpen(true), 'aria-label': `${sh.name}: change cover, name and description` } : {})}
                >
                  <span className="em-cover">
                    <Cover palette={sh.palette} art={sh.art} size={48} radius={11} />
                    {mine && <EditMark size={18} onDark />}
                  </span>
                  <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <span className="mono muted" style={{ fontSize: 11.5 }}>
                      {mine ? w.group.toUpperCase() : `SHARED ${w.group.toUpperCase()}`}
                    </span>
                    <span style={{ fontSize: 15, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
                      {sh.name}
                      {mine && <EditMark size={18} />}
                    </span>
                    <span className="muted" style={{ fontSize: 12.5, lineHeight: 1.4, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
                      {sh.description || (mine ? 'No description yet. Tap to add one, and a cover.' : (ownerName(sh.ownerId) === 'The owner' ? 'Shared with you.' : `Shared with you by ${ownerName(sh.ownerId).split(' ')[0]}.`))}
                    </span>
                  </span>
                </Main>
              </div>
            )
          })()}

          {episodes.length > 0 && (
            <section className="section" key={'e' + nonce}>
              <h2 className="eyebrow" style={{ padding: '0 4px' }}>
                Everything · {episodes.length}
              </h2>
              {grid ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
                  {episodes.map((e, i) => {
                    const sh = showById(e.showId)
                    const st = STAGE[e.stage]
                    return (
                      <Link key={e.id} to={epHref(e)} className="tap rise" style={{ animationDelay: `${i * 55}ms`, display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <span style={{ position: 'relative', display: 'block', aspectRatio: '1 / 1' }}>
                          <CoverFill palette={sh?.palette ?? 0} art={sh?.art} />
                          <span className="badge" style={{ position: 'absolute', left: 10, top: 10, background: st.bg, color: st.ink }}>
                            {st.label}
                          </span>
                        </span>
                        <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <span className="row" style={{ gap: 6 }}>
                            <span className="kind-tag">{tagOf(e)}</span>
                            {e.ownerId !== d.me.id && <span className="shared-tag">{fromLabel(e.ownerId)}</span>}
                          </span>
                          <span style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.3 }}>{e.title}</span>
                          <span className="mono muted" style={{ fontSize: 12 }}>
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
                        <Cover palette={sh?.palette ?? 0} art={sh?.art} size={56} radius={12} />
                        <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <span className="row" style={{ gap: 6, minWidth: 0 }}>
                            <span className="kind-tag">{tagOf(e)}</span>
                            {e.ownerId !== d.me.id && <span className="shared-tag">{fromLabel(e.ownerId)}</span>}
                            {!sh?.single && (
                              <span className="muted" style={{ fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {sh?.name}
                              </span>
                            )}
                          </span>
                          <span style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.3 }}>{e.title}</span>
                          <span className="row" style={{ gap: 6 }}>
                            <span className="badge" style={{ background: st.bg, color: st.ink }}>
                              {st.label}
                            </span>
                            <span className="mono muted" style={{ fontSize: 12 }}>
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
                {query ? 'Ideas' : 'Recent ideas'} · {ideas.length}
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
                      <Link to={`/e/${it.episodeId}/ideas${query ? `?idea=${it.id}` : ''}`} style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <span style={{ fontSize: 14, fontWeight: 600 }}>{it.title}</span>
                        <span className="mono muted" style={{ fontSize: 12 }}>
                          {it.kind === 'memo' ? `VOICE MEMO · ${fmt(it.duration)}` : 'NOTE'} · {ep?.title ?? ''} · {when(it.createdAt)}
                        </span>
                        {query && ideaMatch(it, words) !== null && <Marked text={ideaMatch(it, words)!} words={words} />}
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

          <FoundWords key={'f' + query + showId + filter} found={found} words={words} />

          {!firstRun && d.ready && episodes.length === 0 && ideas.length === 0 && !found.lines.length && !found.notes.length && <p className="empty">Nothing matches that yet.</p>}
          {!firstRun && !hasDemo && (
            <button className="pill soft" style={{ margin: '8px 16px 0' }} onClick={tryExample} disabled={busy}>
              {busy ? <span className="spinner" /> : null}
              {busy ? 'Adding the demo…' : 'Add demo work to explore'}
            </button>
          )}
        </main>

        <TabBar current="library" onNew={() => setSheet('new')} />
      </div>

      <NewMenu sheet={sheet} setSheet={setSheet} flash={flash} />
      <ShowSettings show={showId ? showById(showId) : undefined} open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      {toast}
    </div>
  )

  function openEpisodeForm(i: 'ideas' | 'upload') {
    setSheet(i === 'ideas' ? 'episode-ideas' : 'episode-upload')
  }
}

const fromLabel = (ownerId: string) => {
  const n = ownerName(ownerId)
  return n === 'The owner' ? 'shared' : `from ${n.split(' ')[0]}`
}

// Cover art drawn at whatever size its tile has.
function CoverFill({ palette, art }: { palette: number; art?: string }) {
  const box = useRef<HTMLSpanElement>(null)
  const [size, setSize] = useState(0)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => setSize(el.clientWidth)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return (
    <span ref={box} style={{ position: 'absolute', inset: 0, borderRadius: 18, overflow: 'hidden', display: 'block' }}>
      {size > 0 && <Cover palette={palette} art={art} size={size} radius={0} />}
    </span>
  )
}
