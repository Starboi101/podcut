import { useEffect, useRef, useState } from 'react'
import { Ghost } from '../components/Ghost'
import { useEdgeBack } from '../lib/gestures'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { EpisodeTitle, EpisodeTop } from '../components/EpisodeHeader'
import { Icon, PauseIcon, PlayIcon } from '../components/Icon'
import { LostTakes } from '../components/LostTakes'
import { ShareSheet } from '../components/ShareSheet'
import { Sheet } from '../components/Sheet'
import { useToast } from '../components/Toast'
import { MoreButton, WordsSheet } from '../components/NoteThread'
import { Wave } from '../components/Wave'
import { startRecording, type Recording } from '../lib/audio'
import { deleteTake } from '../lib/takes'
import { wordsOf } from '../lib/kinds'
import { changeIdeaNote, ideaNoteRights, addNoteToIdea, markIdeaNotesSeen, useUnseenIdeaNotes, audioRoom, audioUrl, deleteIdea, getAudio, ideaAuthor, myName, putAudio, saveEpisode, saveIdea, useData } from '../lib/store'
import { canEdit as roleCanEdit, canNote as roleCanNote, useRole } from '../lib/teams'
import type { Idea, IdeaNote } from '../lib/types'
import { usePlayer } from '../lib/usePlayer'
import { boardUrl, fmt, haptic, initials, plural, uid, when } from '../lib/util'
import Missing from './Missing'

export default function Ideas() {
  const { id } = useParams()
  const d = useData()
  const ep = d.episodes.find((e) => e.id === id)
  const kindShow = d.shows.find((x) => x.id === ep?.showId)
  const useLabel = kindShow?.kind === 'ideas' ? 'Keeping' : `In ${wordsOf(kindShow).item.toLowerCase()}`
  const nav = useNavigate()
  const [toast, flash] = useToast()
  // Shared with you as a commenter: listen and leave notes, nothing else.
  const role = useRole(ep?.showId, ep?.id ?? null, ep?.ownerId, d.me.id)
  const canEdit = roleCanEdit(role)
  const canNote = roleCanNote(role)
  const frameRef = useRef<HTMLDivElement>(null)
  useEdgeBack(frameRef, '/', Boolean(ep))
  const ideas = d.ideas.filter((i) => i.episodeId === id).sort((a, b) => b.createdAt - a.createdAt)
  const [playingId, setPlayingId] = useState<string | null>(null)
  const playing = d.ideas.find((i) => i.id === playingId)
  const player = usePlayer(playing?.audioKey, playing?.duration)
  // Came from a "new note" marker: open that idea's notes and count them as read.
  const [params] = useSearchParams()
  const [openNotes, setOpenNotes] = useState<string | null>(() => params.get('notes'))
  const unseenNotes = useUnseenIdeaNotes()
  const unseen = new Set(unseenNotes.map((x) => x.idea.id))
  const newIds = new Set(unseenNotes.map((x) => x.note.id))
  const [justNew] = useState(() => newIds)
  useEffect(() => {
    if (!openNotes || !unseen.has(openNotes)) return
    const t = setTimeout(() => markIdeaNotesSeen([openNotes]), 600)
    return () => clearTimeout(t)
  }, [openNotes, unseen.size]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const k = params.get('notes') ?? params.get('idea')
    if (k) setTimeout(() => document.getElementById(`idea-${k}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 200)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const [draft, setDraft] = useState('')
  // The note being changed. It stays set while the sheet slides away.
  const [noteEdit, setNoteEdit] = useState<{ idea: Idea; note: IdeaNote; open: boolean } | null>(null)
  const changeNote = (text: string | null) => {
    if (!noteEdit) return
    setNoteEdit({ ...noteEdit, open: false })
    changeIdeaNote(noteEdit.idea.id, noteEdit.note.id, text).then(
      () => flash(text === null ? 'Note deleted' : 'Note changed'),
      () => flash('That didn’t save. Check your connection and try again.'),
    )
  }
  const [editing, setEditing] = useState<Idea | null>(null)
  const [share, setShare] = useState<null | 'board' | string>(null)

  // Recording
  const rec = useRef<Recording | null>(null)
  const [recording, setRecording] = useState(false)
  const [recStart, setRecStart] = useState(0)
  const [now, setNow] = useState(0)
  const [levels, setLevels] = useState<number[]>(Array(28).fill(0.1))
  useEffect(() => {
    if (!recording) return
    const t = setInterval(() => {
      setNow(Date.now())
      const l = rec.current?.level() ?? 0
      setLevels((ls) => [...ls.slice(1), Math.max(0.08, l)])
    }, 90)
    return () => clearInterval(t)
  }, [recording])
  useEffect(() => () => rec.current?.cancel(), [])

  if (!d.ready) return null
  if (!ep) return <Missing />

  const toggleRec = async () => {
    haptic()
    if (!canEdit) return flash('Only the owner and editors can add ideas here.')
    if (!recording) {
      const full = audioRoom(60)
      if (full) return flash(full)
      try {
        player.pause()
        rec.current = await startRecording({ kind: 'idea', episodeId: ep.id })
        setRecStart(Date.now())
        setNow(Date.now())
        setRecording(true)
      } catch {
        flash('The microphone is blocked. Allow it for this site in your phone settings.')
      }
      return
    }
    const r = rec.current!
    rec.current = null
    setRecording(false)
    const out = await r.stop()
    if (out.duration < 0.8) {
      void deleteTake(r.takeId)
      return flash('Too short to keep. Hold on a little longer.')
    }
    const n = ideas.filter((i) => i.kind === 'memo').length + 1
    const idea: Idea = {
      id: uid(),
      showId: ep.showId,
      episodeId: ep.id,
      ownerId: d.me.id,
      author: myName(),
      kind: 'memo',
      title: `Voice memo ${n}`,
      body: '',
      audioKey: await putAudio(out.blob),
      mime: out.mime,
      duration: out.duration,
      peaks: out.peaks,
      useInEpisode: false,
      notes: [],
      createdAt: Date.now(),
    }
    await saveIdea(idea)
    void deleteTake(r.takeId)
    setEditing(idea)
  }

  const addText = () => {
    if (!canEdit) return flash('Only the owner and editors can add ideas here.')
    const idea: Idea = {
      id: uid(),
      showId: ep.showId,
      episodeId: ep.id,
      ownerId: d.me.id,
      author: myName(),
      kind: 'text',
      title: '',
      body: '',
      audioKey: null,
      mime: null,
      duration: 0,
      peaks: [],
      useInEpisode: false,
      notes: [],
      createdAt: Date.now(),
    }
    setEditing(idea)
  }

  const shareMemo = async (it: Idea) => {
    const blob = it.audioKey ? await getAudio(it.audioKey) : null
    const text = [it.title, it.body].filter(Boolean).join('\n\n')
    try {
      if (blob) {
        const ext = (it.mime ?? blob.type).includes('mp4') ? 'm4a' : (it.mime ?? blob.type).includes('wav') ? 'wav' : (it.mime ?? blob.type).includes('mpeg') ? 'mp3' : 'webm'
        const file = new File([blob], `${it.title.replace(/[^\w -]/g, '') || 'memo'}.${ext}`, { type: blob.type })
        if (navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file], title: it.title, text })
      }
      if (navigator.share) return await navigator.share({ title: it.title, text })
      await navigator.clipboard.writeText(text)
      flash('Copied the idea text.')
    } catch {
      /* person closed the share screen */
    }
  }

  const downloadIdea = async (it: Idea) => {
    const url = it.audioKey ? await audioUrl(it.audioKey) : null
    if (!url) return
    const a = document.createElement('a')
    a.href = url
    a.download = `${it.title.replace(/[^\w -]/g, '') || 'memo'}.${(it.mime ?? '').includes('mp4') ? 'm4a' : (it.mime ?? '').includes('wav') ? 'wav' : (it.mime ?? '').includes('mpeg') ? 'mp3' : 'webm'}`
    a.click()
  }
  const shareIdea = ideas.find((i) => i.id === share)

  const recSecs = recording ? (now - recStart) / 1000 : 0
  const memoCount = ideas.filter((i) => i.kind === 'memo').length
  const textCount = ideas.length - memoCount

  return (
    <div ref={frameRef} className="frame">
      <Ghost kind="library" />
      <div className={'page' + (editing || share || noteEdit?.open ? ' dimmed' : '')}>
        <header className="top">
          <EpisodeTop
            ep={ep}
            stage="ideas"
            action={
              <button className="icon-btn" aria-label="Share the ideas board" onClick={() => setShare('board')}>
                <Icon name="share" />
              </button>
            }
          />
          <EpisodeTitle ep={ep} sub="planning, not recorded yet" size={26}>
            <span className="mono muted" style={{ fontSize: 12 }}>
              {plural(memoCount, 'memo').toUpperCase()} · {plural(textCount, 'written idea').toUpperCase()} · {ideas.filter((i) => i.useInEpisode).length} {kindShow?.kind === 'ideas' ? 'KEEPING' : `IN THE ${wordsOf(kindShow).item.toUpperCase()}`}
            </span>
          </EpisodeTitle>
        </header>

        <main className="scroll" style={{ padding: '8px 16px 150px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <LostTakes episodeId={ep.id} flash={flash} />
          {ideas.length === 0 && (
            <p className="empty">
              Nothing here yet. Tap <b>Record</b> to talk an idea through, or <b>Write</b> to jot one down.
            </p>
          )}
          {ideas.map((it, k) => {
            const isPlaying = playingId === it.id && player.playing
            const open = openNotes === it.id
            return (
              <article key={it.id} id={`idea-${it.id}`} className="card rise" style={{ animationDelay: `${k * 50}ms`, display: 'flex', flexDirection: 'column', gap: 10, padding: 14, boxShadow: it.useInEpisode ? 'inset 0 0 0 1.5px var(--accent)' : 'none', transition: 'box-shadow .35s ease' }}>
                <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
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
                  <button onClick={() => (canEdit ? setEditing(it) : undefined)} style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4, textAlign: 'left' }}>
                    <span style={{ fontSize: 15, fontWeight: 600, lineHeight: 1.3 }}>{it.title || 'Untitled idea'}</span>
                    <span className="row" style={{ gap: 6 }}>
                      <span aria-hidden="true" style={{ width: 18, height: 18, borderRadius: 9, background: 'var(--ink)', color: '#fff', fontSize: 10, fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        {initials(ideaAuthor(it))}
                      </span>
                      <span className="mono muted" style={{ fontSize: 12 }}>
                        {it.kind === 'memo' ? fmt(it.duration) + ' · ' : ''}
                        {when(it.createdAt)}
                      </span>
                    </span>
                  </button>
                  <button
                    aria-pressed={it.useInEpisode}
                    onClick={() => {
                      haptic()
                      if (!canEdit) return
                      void saveIdea({ ...it, useInEpisode: !it.useInEpisode })
                    }}
                    className="chip sm"
                    style={{ background: it.useInEpisode ? 'var(--accent)' : 'var(--soft)', color: it.useInEpisode ? '#fff' : 'var(--ink)' }}
                  >
                    <span key={String(it.useInEpisode)} style={{ display: 'inline-block', animation: 'rc-pop .4s var(--spring)' }}>
                      {it.useInEpisode ? useLabel : 'Use'}
                    </span>
                  </button>
                </div>
                {it.kind === 'memo' && playingId === it.id && (
                  <Wave peaks={it.peaks} progress={player.t / (player.duration || it.duration || 1)} height={28} bars={48} on="#E8542A" off="#D6D3CC" onSeek={(f) => player.seek(f * (player.duration || it.duration))} label={`Seek in ${it.title}`} />
                )}
                {it.body && (
                  <p className="mono" style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>
                    {it.body}
                  </p>
                )}
                <div className="row between">
                  <button
                    className="muted"
                    onClick={() => setOpenNotes(open ? null : it.id)} style={{ minHeight: 32, fontSize: 12.5, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }} aria-expanded={open}>
                    <Icon name="note" size={15} />
                    {it.notes.length ? plural(it.notes.length, 'note') : 'Add a note'}
                    {unseen.has(it.id) && <span className="new-note-chip">{unseenNotes.filter((x) => x.idea.id === it.id).length} new</span>}
                  </button>
                  <button className="muted" onClick={() => setShare(it.id)} aria-label={`Share ${it.title}`} style={{ width: 36, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name="share" size={16} />
                  </button>
                </div>
                {open && (
                  <div className="rise" style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 2 }}>
                    {it.notes.map((n) => (
                      <div key={n.id} style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '8px 10px', borderRadius: 12, background: justNew.has(n.id) ? 'var(--accent-soft)' : '#E9E7E1' }}>
                        <span className="row between">
                          <span style={{ fontSize: 12, fontWeight: 600 }}>
                            {ideaAuthor(it, n)}
                            {justNew.has(n.id) && <span style={{ color: 'var(--accent-ink)', marginLeft: 6 }}>new</span>}
                          </span>
                          {canNote && ideaNoteRights(it, n).remove && <MoreButton label={ideaNoteRights(it, n).edit ? 'Edit or delete this note' : 'Delete this note'} onClick={() => setNoteEdit({ idea: it, note: n, open: true })} />}
                        </span>
                        <span className="mono" style={{ fontSize: 13 }}>
                          {n.text}
                          {n.editedAt && <span className="note-edited"> edited</span>}
                        </span>
                      </div>
                    ))}
                    {canNote && <form
                      className="row"
                      onSubmit={(e) => {
                        e.preventDefault()
                        if (!draft.trim()) return
                        addNoteToIdea(it, draft.trim()).catch(() => flash('That note didn’t save. Check your connection and try again.'))
                        setDraft('')
                      }}
                    >
                      <label style={{ flex: 1 }}>
                        <span className="sr">Add a note</span>
                        <input className="input mono" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add a note…" style={{ background: '#fff' }} />
                      </label>
                      <button className="pill" style={{ height: 44, padding: '0 16px', fontSize: 14 }}>
                        Post
                      </button>
                    </form>}
                  </div>
                )}
              </article>
            )
          })}
        </main>

        <div className="ideas-dock" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: '14px 16px calc(18px + var(--sab))', background: 'linear-gradient(to top, var(--bg) 70%, rgba(250,250,248,0))', display: 'flex', flexDirection: 'column', gap: 10, zIndex: 2 }}>
          {recording && (
            <div className="row rise" style={{ gap: 12, padding: '10px 14px', borderRadius: 18, background: 'var(--dark)', color: '#fff' }}>
              <span className="mono" style={{ fontSize: 13, width: 44 }}>
                {fmt(recSecs)}
              </span>
              <div aria-hidden="true" style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 3, height: 28 }}>
                {levels.map((l, i) => (
                  <i key={i} style={{ flex: 1, height: `${Math.round(l * 100)}%`, minHeight: 3, borderRadius: 2, background: 'var(--peach)', transition: 'height .09s linear' }} />
                ))}
              </div>
              <button aria-label="Discard recording" onClick={() => { rec.current?.discard(); rec.current = null; setRecording(false) }} style={{ color: '#B9B5AC', width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="trash" size={16} />
              </button>
            </div>
          )}
          <div className="row" style={{ gap: 10 }}>
            <button className="pill soft" onClick={addText} disabled={recording} style={{ height: 56, borderRadius: 28 }}>
              <Icon name="text" />
              Write
            </button>
            <button className="pill" onClick={toggleRec} style={{ flex: 1, height: 56, borderRadius: 28, background: recording ? 'var(--accent)' : 'var(--ink)', color: '#fff' }} aria-label={recording ? 'Stop and save the memo' : 'Record a voice memo'}>
              <span aria-hidden="true" style={{ width: recording ? 14 : 16, height: recording ? 14 : 16, borderRadius: recording ? 3 : 8, background: recording ? '#fff' : 'var(--accent)', animation: recording ? 'none' : undefined, transition: 'all .35s var(--bounce)', boxShadow: recording ? undefined : '0 0 0 3px rgba(255,255,255,.15)' }} />
              {recording ? 'Stop and save' : 'Record'}
            </button>
          </div>
        </div>
      </div>

      <IdeaEditor
        idea={editing}
        onClose={() => setEditing(null)}
        onDelete={async (it) => {
          if (playingId === it.id) player.pause()
          await deleteIdea(it)
          setEditing(null)
        }}
      />

      <WordsSheet
        open={!!noteEdit?.open}
        title={noteEdit && !ideaNoteRights(noteEdit.idea, noteEdit.note).edit ? `Note from ${ideaAuthor(noteEdit.idea, noteEdit.note)}` : 'Your note'}
        text={noteEdit?.note.text ?? ''}
        canEdit={!!noteEdit && ideaNoteRights(noteEdit.idea, noteEdit.note).edit}
        onClose={() => noteEdit && setNoteEdit({ ...noteEdit, open: false })}
        onSave={(text) => changeNote(text)}
        onDelete={() => changeNote(null)}
      />

      <ShareSheet
        open={share === 'board'}
        onClose={() => setShare(null)}
        title="Share the ideas board"
        privateSub="Only you"
        access={ep.boardAccess ?? 'private'}
        onAccess={(a) => saveEpisode({ ...ep, boardAccess: a })}
        link={boardUrl(ep.shareSlug)}
        previewTo={`/i/${ep.shareSlug}`}
        onSend={async () => {
          const text = [ep.title, ...ideas.map((i) => `• ${i.title}${i.body ? `: ${i.body.replace(/\n/g, ' ')}` : ''}`)].join('\n')
          try {
            if (navigator.share) await navigator.share({ title: ep.title, text })
            else {
              await navigator.clipboard.writeText(text)
              flash('Copied the board as text.')
            }
          } catch {
            /* closed */
          }
        }}
      />
      {shareIdea && (
        <ShareSheet
          open={share === shareIdea.id}
          onClose={() => setShare(null)}
          title={`Share “${shareIdea.title || 'idea'}”`}
          privateSub="Hidden from the board link"
          access={shareIdea.shareAccess ?? 'link'}
          onAccess={(a) => saveIdea({ ...shareIdea, shareAccess: a })}
          link={`${boardUrl(ep.shareSlug)}?idea=${shareIdea.id}`}
          previewTo={`/i/${ep.shareSlug}?idea=${shareIdea.id}`}
          downloads={shareIdea.kind === 'memo' ? !!shareIdea.allowDownloads : undefined}
          onDownloads={shareIdea.kind === 'memo' ? (on) => saveIdea({ ...shareIdea, allowDownloads: on }) : undefined}
          onSend={() => shareMemo(shareIdea)}
          onClip={shareIdea.kind === 'memo' && shareIdea.audioKey ? () => nav(`/e/${ep.id}/clip?idea=${shareIdea.id}`) : undefined}
          onDownload={shareIdea.audioKey ? () => downloadIdea(shareIdea) : undefined}
        />
      )}
      {toast}
    </div>
  )
}

function IdeaEditor({ idea, onClose, onDelete }: { idea: Idea | null; onClose: () => void; onDelete: (i: Idea) => void }) {
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [sure, setSure] = useState(false)
  const [last, setLast] = useState<Idea | null>(null)
  if (idea && idea !== last) {
    setLast(idea)
    setTitle(idea.title)
    setBody(idea.body)
    setSure(false)
  }
  const it = idea ?? last
  const save = async () => {
    if (!it) return
    if (it.kind === 'text' && !title.trim() && !body.trim()) return onClose()
    await saveIdea({ ...it, title: title.trim() || (it.kind === 'memo' ? it.title : body.trim().split('\n')[0]!.slice(0, 48)), body: body.trim() })
    onClose()
  }
  return (
    <Sheet open={!!idea} onClose={save} label="Idea">
      <h2>{it?.kind === 'memo' ? 'Name this memo' : 'Write an idea'}</h2>
      <label className="field">
        Title
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={it?.kind === 'memo' ? 'e.g. Cold open: the kettle' : 'e.g. Questions for the guest'} />
      </label>
      <label className="field">
        {it?.kind === 'memo' ? 'Notes to self (optional)' : 'Idea'}
        <textarea className="input mono" rows={5} value={body} onChange={(e) => setBody(e.target.value)} placeholder="What is this for? Where might it go?" />
      </label>
      <button className="pill" onClick={save}>
        Save
      </button>
      {it && it.createdAt && idea && (it.kind === 'memo' || it.title) && (
        <button className="pill soft" style={{ color: sure ? '#fff' : 'var(--accent-ink)', background: sure ? '#E8542A' : undefined }} onClick={() => (sure ? onDelete(it) : setSure(true))}>
          {sure ? 'Tap again to delete' : 'Delete idea'}
        </button>
      )}
    </Sheet>
  )
}
