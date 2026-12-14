import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { NewMenu, type SheetName } from '../components/NewMenu'
import { MeDot } from '../components/MeDot'
import { TabBar } from '../components/TabBar'
import { useToast } from '../components/Toast'
import { authorLabel, isMyNote, markNotesSeen, saveNote, useData, useUnseenNotes } from '../lib/store'
import { fmt, haptic, when } from '../lib/util'

type Filter = 'others' | 'mine' | 'resolved'

// Every note on every cut in one place, newest first.
export default function NotesInbox() {
  const d = useData()
  const [toast, flash] = useToast()
  const [sheet, setSheet] = useState<SheetName>(null)
  const [filter, setFilter] = useState<Filter>('others')
  const [leaving, setLeaving] = useState<string | null>(null)
  // New ones stay marked until you open them.
  const fresh = new Set(useUnseenNotes().map((n) => n.id))
  const notes = useMemo(
    () =>
      d.notes
        .filter((n) => (filter === 'resolved' ? n.done : !n.done && (filter === 'mine' ? isMyNote(n, d) : !isMyNote(n, d))))
        .sort((a, b) => b.createdAt - a.createdAt),
    [d, filter],
  )
  const count = (f: Filter) => d.notes.filter((n) => (f === 'resolved' ? n.done : !n.done && (f === 'mine' ? isMyNote(n, d) : !isMyNote(n, d)))).length

  return (
    <div className="frame">
      <div className={'page' + (sheet ? ' dimmed' : '')}>
        <header className="top">
          <div className="row between">
            <h1 className="serif" style={{ margin: 0, fontSize: 30 }}>
              Notes
            </h1>
            <MeDot />
          </div>
          <div className="row" style={{ gap: 6 }}>
            {(
              [
                ['others', 'From others'],
                ['mine', 'Mine'],
                ['resolved', 'Resolved'],
              ] as [Filter, string][]
            ).map(([id, label]) => (
              <button key={id} className="chip" aria-pressed={filter === id} onClick={() => setFilter(id)}>
                {label} {count(id)}
              </button>
            ))}
          </div>
        </header>
        <main key={filter} className="scroll" style={{ padding: '8px 16px 120px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {d.ready && notes.length === 0 && <p className="empty">{filter === 'others' ? 'All caught up. When someone leaves a note on a shared cut, it shows up here.' : 'Nothing here yet.'}</p>}
          {notes.map((n, k) => {
            const ep = d.episodes.find((e) => e.id === n.episodeId)
            const v = d.versions.find((x) => x.id === n.versionId)
            return (
              <article key={n.id} style={{ animation: leaving === n.id ? 'rc-out .35s cubic-bezier(.4,0,1,1) forwards' : `rc-rise .45s var(--spring) ${Math.min(k, 8) * 50}ms both`, display: 'flex', flexDirection: 'column', gap: 6, padding: '12px 14px', borderRadius: 14, background: 'var(--card)' }}>
                <div className="row between">
                  <span style={{ fontSize: 13, fontWeight: 600, display: 'flex', alignItems: 'center' }}>
                    {authorLabel(n, d)}
                    {fresh.has(n.id) && <span className="new-note-chip">new</span>}
                  </span>
                  <span className="mono muted" style={{ fontSize: 10.5 }}>
                    v{v?.number} · {when(n.createdAt)}
                  </span>
                </div>
                <span className="muted" style={{ fontSize: 11.5 }}>
                  {ep?.title}
                </span>
                {n.quote && (
                  <div className="muted" style={{ fontSize: 13, lineHeight: 1.4, fontStyle: 'italic' }}>
                    “{n.quote}”
                  </div>
                )}
                <div className="mono" style={{ fontSize: 13.5, lineHeight: 1.5 }}>
                  {n.text}
                </div>
                <div className="row between">
                  <Link to={`/e/${n.episodeId}/cut?note=${n.id}`} onClick={() => markNotesSeen([n.id])} style={{ minHeight: 36, display: 'flex', alignItems: 'center', color: 'var(--accent)', fontSize: 13, fontWeight: 600 }}>
                    Open the cut at {fmt(n.at)}
                  </Link>
                  <button
                    onClick={() => {
                      haptic()
                      setLeaving(n.id)
                      setTimeout(() => {
                        markNotesSeen([n.id])
                        void saveNote({ ...n, done: !n.done })
                        setLeaving(null)
                      }, 330)
                    }}
                    style={{ height: 34, padding: '0 12px', borderRadius: 17, background: n.done ? '#E4E2DC' : 'var(--ink)', color: n.done ? 'var(--ink)' : 'var(--bg)', fontSize: 12, fontWeight: 600 }}
                  >
                    {n.done ? 'Reopen' : 'Resolve'}
                  </button>
                </div>
              </article>
            )
          })}
        </main>
        <TabBar current="notes" onNew={() => setSheet('new')} />
      </div>
      <NewMenu sheet={sheet} setSheet={setSheet} flash={flash} />
      {toast}
    </div>
  )
}
