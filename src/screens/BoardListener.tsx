import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Cover } from '../components/Cover'
import { Icon, PauseIcon, PlayIcon } from '../components/Icon'
import { Sheet } from '../components/Sheet'
import { useToast } from '../components/Toast'
import { Wave } from '../components/Wave'
import { audioUrl, listenerName, useShared } from '../lib/store'
import type { Idea } from '../lib/types'
import { usePlayer } from '../lib/usePlayer'
import { fmt, uid } from '../lib/util'
import Missing from './Missing'

// What a co-host sees when they open an ideas board link: shared memos and
// written ideas, and a way to leave notes after typing their name once.
export default function BoardListener() {
  const { slug } = useParams()
  const [params] = useSearchParams()
  const focus = params.get('idea')
  const d = useShared(slug ?? undefined, focus)
  const nav = useNavigate()
  const [toast, flash] = useToast()
  const ep = d.episodes.find((e) => e.shareSlug === slug)
  const show = d.shows.find((s) => s.id === ep?.showId)
  const ideas = d.ideas
    .filter((i) => i.episodeId === ep?.id && (i.shareAccess ?? 'link') === 'link')
    .filter((i) => (focus ? i.id === focus || ep?.boardAccess === 'link' : true))
    .sort((a, b) => b.createdAt - a.createdAt)
  const [playingId, setPlayingId] = useState<string | null>(null)
  const playing = ideas.find((i) => i.id === playingId)
  const player = usePlayer(playing?.audioKey, playing?.duration)
  const [noteFor, setNoteFor] = useState<Idea | null>(null)
  const [sheet, setSheet] = useState<null | 'name' | 'note'>(null)
  const [name, setName] = useState(listenerName.get())
  const [draft, setDraft] = useState('')

  useEffect(() => {
    if (focus) setTimeout(() => document.getElementById(`idea-${focus}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 300)
  }, [focus])

  if (!d.ready) return null
  const boardOpen = ep?.boardAccess === 'link'
  const focusOpen = !!focus && ideas.some((i) => i.id === focus)
  if (!ep)
    return (
      <Missing
        text="This link can’t be found."
        detail="Check you have the whole link and are online. If the creator only keeps this show on their phone, ask them to sign in to Audilio so their links work for everyone."
      />
    )
  if (!boardOpen && !focusOpen) return <Missing text="This board is private." detail="The creator hasn’t turned on the link for this ideas board." />

  const startNote = (it: Idea) => {
    setNoteFor(it)
    setDraft('')
    setSheet(listenerName.get() ? 'note' : 'name')
  }
  const download = async (it: Idea) => {
    const url = it.audioKey ? await audioUrl(it.audioKey) : null
    if (!url) return
    const a = document.createElement('a')
    a.href = url
    a.download = it.title
    a.click()
  }

  return (
    <div className="frame">
      <div className={'page' + (sheet ? ' dimmed' : '')}>
        <header className="top" style={{ gap: 12 }}>
          <div className="row between">
            <span className="mono muted" style={{ fontSize: 11 }}>
              SHARED IDEAS · PRIVATE LINK
            </span>
            {window.history.length > 1 && (
              <button className="chip sm" onClick={() => nav(-1)}>
                Exit preview
              </button>
            )}
          </div>
          <div className="row" style={{ gap: 14, alignItems: 'flex-end' }}>
            {show && <Cover palette={show.palette} art={show.art} size={72} radius={12} />}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
              <span className="muted" style={{ fontSize: 12, fontWeight: 500 }}>
                {show?.name} · ideas before recording
              </span>
              <h1 className="serif" style={{ margin: 0, fontSize: 24, lineHeight: 1.15 }}>
                {ep.title}
              </h1>
            </div>
          </div>
        </header>
        <main className="scroll" style={{ padding: '8px 16px 40px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {ideas.length === 0 && <p className="empty">Nothing shared on this board yet.</p>}
          {ideas.map((it, k) => {
            const isPlaying = playingId === it.id && player.playing
            return (
              <article key={it.id} id={`idea-${it.id}`} className="card rise" style={{ animationDelay: `${k * 50}ms`, display: 'flex', flexDirection: 'column', gap: 10, padding: 14, boxShadow: focus === it.id ? 'inset 0 0 0 1.5px var(--accent)' : 'none' }}>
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
                      style={{ width: 44, height: 44, flexShrink: 0, borderRadius: 22, background: isPlaying ? 'var(--accent)' : 'var(--ink)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                    >
                      {isPlaying ? <PauseIcon size={16} /> : <PlayIcon size={16} />}
                    </button>
                  ) : (
                    <span style={{ width: 44, height: 44, flexShrink: 0, borderRadius: 12, background: '#E4E2DC', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name="text" size={16} />
                    </span>
                  )}
                  <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <span style={{ fontSize: 15, fontWeight: 600 }}>{it.title || 'Untitled idea'}</span>
                    <span className="mono muted" style={{ fontSize: 10.5 }}>
                      {it.author}
                      {it.kind === 'memo' ? ` · ${fmt(it.duration)}` : ''}
                    </span>
                  </span>
                </div>
                {playingId === it.id && <Wave peaks={it.peaks} progress={player.t / (player.duration || it.duration || 1)} height={28} bars={48} on="#E8542A" off="#D6D3CC" onSeek={(f) => player.seek(f * (player.duration || it.duration))} />}
                {it.body && (
                  <p className="mono" style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>
                    {it.body}
                  </p>
                )}
                {it.notes.map((n) => (
                  <div key={n.id} style={{ padding: '8px 10px', borderRadius: 12, background: '#E9E7E1', fontSize: 13 }}>
                    <b style={{ fontSize: 11.5 }}>{n.author}</b>
                    <div className="mono">{n.text}</div>
                  </div>
                ))}
                <div className="row between">
                  <button className="muted row" onClick={() => startNote(it)} style={{ minHeight: 32, fontSize: 12.5, fontWeight: 600, gap: 6 }}>
                    <Icon name="note" size={15} />
                    Leave a note
                  </button>
                  {it.allowDownloads && it.audioKey && (
                    <button className="chip sm" onClick={() => download(it)}>
                      Download
                    </button>
                  )}
                </div>
              </article>
            )
          })}
        </main>
      </div>

      <Sheet open={sheet === 'name'} onClose={() => setSheet(null)} label="Your name">
        <h2>Before your first note</h2>
        <p>Add your name so the creator knows who the note is from. No account or password.</p>
        <label className="field">
          Your name
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Jo, co-host" autoFocus />
        </label>
        <button
          className="pill"
          disabled={!name.trim()}
          onClick={() => {
            listenerName.set(name.trim())
            setSheet('note')
          }}
        >
          Continue
        </button>
      </Sheet>
      <Sheet open={sheet === 'note'} onClose={() => setSheet(null)} label="Leave a note">
        <span className="mono muted" style={{ fontSize: 11 }}>
          NOTE ON “{(noteFor?.title ?? '').toUpperCase()}” · AS {listenerName.get().toUpperCase()}
        </span>
        <textarea className="input mono" rows={3} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="love this / try it as the cold open…" />
        <button
          className="pill"
          disabled={!draft.trim()}
          onClick={async () => {
            if (!noteFor) return
            await d.addIdeaNote(noteFor, { id: uid(), author: listenerName.get(), text: draft.trim(), createdAt: Date.now() })
            setSheet(null)
            flash('Note sent to the creator')
          }}
        >
          Send note
        </button>
      </Sheet>
      {toast}
    </div>
  )
}
