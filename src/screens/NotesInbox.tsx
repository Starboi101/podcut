import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { NewMenu, type SheetName } from '../components/NewMenu'
import { MeDot } from '../components/MeDot'
import { NoteMore, NoteThread, useNoteEditor } from '../components/NoteThread'
import { TabBar } from '../components/TabBar'
import { useToast } from '../components/Toast'
import { authorLabel, isMyNote, markNotesSeen, saveNote, useData, useUnseenNotes, useUnseenSuggestions } from '../lib/store'
import { threadsOf } from '../lib/notes'
import { canEdit, roleOn } from '../lib/teams'
import type { Note } from '../lib/types'
import { fmt, haptic, plural, when } from '../lib/util'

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
  const threads = useMemo(() => threadsOf(d.notes), [d.notes])
  const last = (n: Note) => threads.replies.get(n.id)?.at(-1) ?? n
  // Your own note is also "from others" while someone else has the last word on it.
  const within = (n: Note, f: Filter) => (f === 'resolved' ? n.done : !n.done && (f === 'mine' ? isMyNote(n, d) : !isMyNote(n, d) || !isMyNote(last(n), d)))
  const notes = useMemo(
    () => threads.tops.filter((n) => within(n, filter)).sort((a, b) => last(b).createdAt - last(a).createdAt),
    [d, threads, filter], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const editor = useNoteEditor(flash)
  // Suggested changes waiting on you, one row per piece.
  const freshSugs = new Set(useUnseenSuggestions().map((s) => s.id))
  const waiting = useMemo(() => {
    const by = new Map<string, { title: string; who: Set<string>; n: number; fresh: number }>()
    for (const s of d.suggestions) {
      if (s.status !== 'open' || s.authorId === d.me.id) continue
      const ep = d.episodes.find((e) => e.id === s.episodeId)
      if (!ep || !canEdit(roleOn(ep.showId, ep.id, ep.ownerId, d.me.id))) continue
      const row = by.get(ep.id) ?? { title: ep.title, who: new Set<string>(), n: 0, fresh: 0 }
      row.who.add(s.author)
      row.n++
      if (freshSugs.has(s.id)) row.fresh++
      by.set(ep.id, row)
    }
    return [...by]
  }, [d, freshSugs.size]) // eslint-disable-line react-hooks/exhaustive-deps
  const count = (f: Filter) => threads.tops.filter((n) => within(n, f)).length

  return (
    <div className="frame">
      <div className={'page' + (sheet || editor.editing ? ' dimmed' : '')}>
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
          {d.ready && notes.length === 0 && !(filter === 'others' && waiting.length) && <p className="empty">{filter === 'others' ? 'All caught up. When someone leaves a note on a shared cut, it shows up here.' : 'Nothing here yet.'}</p>}
          {filter === 'others' &&
            waiting.map(([epId, w]) => (
              <Link key={epId} to={`/e/${epId}/cut?suggestions=1`} className="sg-inbox tap">
                <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                  <span style={{ fontSize: 13, fontWeight: 600, display: 'flex', alignItems: 'center' }}>
                    {[...w.who].join(', ')} suggested {plural(w.n, 'change')}
                    {w.fresh > 0 && <span className="new-note-chip">new</span>}
                  </span>
                  <span className="muted" style={{ fontSize: 11.5 }}>
                    {w.title}
                  </span>
                </span>
                <span style={{ color: 'var(--accent)', fontSize: 13, fontWeight: 600, flexShrink: 0 }}>Hear them</span>
              </Link>
            ))}
          {notes.map((n, k) => {
            const ep = d.episodes.find((e) => e.id === n.episodeId)
            const vNum = d.versions.find((x) => x.id === n.versionId)?.number ?? n.fromVersion
            const thread = [n, ...(threads.replies.get(n.id) ?? [])].map((x) => x.id)
            return (
              <article key={n.id} style={{ animation: leaving === n.id ? 'rc-out .35s cubic-bezier(.4,0,1,1) forwards' : `rc-rise .45s var(--spring) ${Math.min(k, 8) * 50}ms both`, display: 'flex', flexDirection: 'column', gap: 6, padding: '12px 14px', borderRadius: 14, background: 'var(--card)' }}>
                <div className="row between">
                  <span style={{ fontSize: 13, fontWeight: 600, display: 'flex', alignItems: 'center' }}>
                    {authorLabel(n, d)}
                    {fresh.has(n.id) && <span className="new-note-chip">new</span>}
                  </span>
                  <span className="row" style={{ gap: 2 }}>
                    <span className="mono muted" style={{ fontSize: 10.5 }}>
                      {vNum ? `v${vNum} · ` : ''}
                      {when(n.createdAt)}
                    </span>
                    <NoteMore n={n} onOpen={editor.edit} />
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
                <NoteThread
                  n={n}
                  replies={threads.replies.get(n.id) ?? []}
                  fresh={fresh}
                  onMore={editor.edit}
                  flash={flash}
                  left={<Link to={`/e/${n.episodeId}/cut?note=${n.id}`} onClick={() => markNotesSeen(thread)} style={{ minHeight: 36, display: 'flex', alignItems: 'center', color: 'var(--accent-ink)', fontSize: 13, fontWeight: 600 }}>
                    Open at {fmt(n.at)}
                  </Link>}
                  right={<button
                    onClick={() => {
                      haptic()
                      setLeaving(n.id)
                      setTimeout(() => {
                        markNotesSeen(thread)
                        void saveNote({ ...n, done: !n.done })
                        setLeaving(null)
                      }, 330)
                    }}
                    style={{ height: 34, padding: '0 12px', borderRadius: 17, background: n.done ? '#E4E2DC' : 'var(--ink)', color: n.done ? 'var(--ink)' : 'var(--bg)', fontSize: 12, fontWeight: 600 }}
                  >
                    {n.done ? 'Reopen' : 'Resolve'}
                  </button>}
                />
              </article>
            )
          })}
        </main>
        <TabBar current="notes" onNew={() => setSheet('new')} />
      </div>
      {editor.sheet}
      <NewMenu sheet={sheet} setSheet={setSheet} flash={flash} />
      {toast}
    </div>
  )
}
