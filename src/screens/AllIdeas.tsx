import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon, PauseIcon, PlayIcon } from '../components/Icon'
import { NewMenu, type SheetName } from '../components/NewMenu'
import { MeDot } from '../components/MeDot'
import { TabBar } from '../components/TabBar'
import { useToast } from '../components/Toast'
import { ideaAuthor, markIdeaNotesSeen, useData, useUnseenIdeaNotes } from '../lib/store'
import { usePlayer } from '../lib/usePlayer'
import { fmt, plural, when } from '../lib/util'

type Filter = 'all' | 'memo' | 'text' | 'use'

// Every idea from every episode, grouped by episode.
export default function AllIdeas() {
  const d = useData()
  const [toast, flash] = useToast()
  const [sheet, setSheet] = useState<SheetName>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const [playingId, setPlayingId] = useState<string | null>(null)
  const playing = d.ideas.find((i) => i.id === playingId)
  const player = usePlayer(playing?.audioKey, playing?.duration)
  // New notes from teammates: shown with a dot here, then counted as read.
  const unseen = useUnseenIdeaNotes()
  const [fresh] = useState(() => new Set(unseen.map((x) => x.idea.id)))
  useEffect(() => {
    const t = setTimeout(() => markIdeaNotesSeen(), 1200)
    return () => clearTimeout(t)
  }, [unseen.length])

  const groups = useMemo(() => {
    const keep = d.ideas.filter((i) => (filter === 'all' ? true : filter === 'use' ? i.useInEpisode : i.kind === filter))
    return d.episodes
      .map((e) => ({ e, ideas: keep.filter((i) => i.episodeId === e.id).sort((a, b) => b.createdAt - a.createdAt) }))
      .filter((g) => g.ideas.length)
      .sort((a, b) => b.ideas[0]!.createdAt - a.ideas[0]!.createdAt)
  }, [d.ideas, d.episodes, filter])

  return (
    <div className="frame">
      <div className={'page' + (sheet ? ' dimmed' : '')}>
        <header className="top">
          <div className="row between">
            <h1 className="serif" style={{ margin: 0, fontSize: 30 }}>
              Ideas
            </h1>
            <MeDot />
          </div>
          <div className="row" style={{ gap: 6, overflowX: 'auto', scrollbarWidth: 'none' }}>
            {(
              [
                ['all', 'All'],
                ['memo', 'Voice memos'],
                ['text', 'Written'],
                ['use', 'Being used'],
              ] as [Filter, string][]
            ).map(([id, label]) => (
              <button key={id} className="chip" aria-pressed={filter === id} onClick={() => setFilter(id)}>
                {label}
              </button>
            ))}
          </div>
        </header>
        <main className="scroll" style={{ padding: '8px 16px 120px', display: 'flex', flexDirection: 'column', gap: 18 }}>
          {d.ready && groups.length === 0 && <p className="empty">No ideas here yet. Tap the orange + to record one.</p>}
          {groups.map((g, gi) => (
            <section key={g.e.id + filter} className="rise" style={{ animationDelay: `${gi * 60}ms`, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <Link to={`/e/${g.e.id}/ideas`} className="row between tap" style={{ padding: '0 4px' }}>
                <span style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                  <span className="eyebrow">{d.shows.find((s) => s.id === g.e.showId)?.name}</span>
                  <span style={{ fontSize: 15, fontWeight: 600 }}>{g.e.title}</span>
                </span>
                <span className="muted row" style={{ gap: 4, fontSize: 12 }}>
                  {plural(g.ideas.length, 'idea')}
                  <Icon name="chevron" size={14} />
                </span>
              </Link>
              {g.ideas.map((it) => {
                const isPlaying = playingId === it.id && player.playing
                return (
                  <div key={it.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8, boxShadow: it.useInEpisode ? 'inset 0 0 0 1.5px var(--accent)' : 'none' }}>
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
                        <span style={{ fontSize: 14, fontWeight: 600 }}>{it.title || 'Untitled idea'}</span>
                        <span className="mono muted" style={{ fontSize: 10.5 }}>
                          {it.kind === 'memo' ? `${fmt(it.duration)} · ` : ''}
                          {ideaAuthor(it)} · {when(it.createdAt)}
                          {it.notes.length ? ` · ${plural(it.notes.length, 'note')}` : ''}
                          {fresh.has(it.id) && <i className="orb-dot" aria-label="new notes" />}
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
          ))}
        </main>
        <TabBar current="ideas" onNew={() => setSheet('new')} />
      </div>
      <NewMenu sheet={sheet} setSheet={setSheet} flash={flash} />
      {toast}
    </div>
  )
}
