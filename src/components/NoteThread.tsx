import { useState, type ReactNode } from 'react'
import { fromLink } from '../lib/notes'
import { addedByMe, authorLabel, deleteNote, getData, isMyNote, replyToNote, saveNote, useData } from '../lib/store'
import { canNote, roleOn } from '../lib/teams'
import type { Note } from '../lib/types'
import { haptic, when } from '../lib/util'
import { Icon } from './Icon'
import { Sheet } from './Sheet'

/** What you can do with a note: change your own words; delete what you added, or
 *  what a listener left on your piece. */
export function noteRights(n: Note) {
  const d = getData()
  const ep = d.episodes.find((e) => e.id === n.episodeId)
  const may = !!ep && !n.deleted && canNote(roleOn(ep.showId, ep.id, ep.ownerId, d.me.id))
  return { edit: may && isMyNote(n, d), remove: may && addedByMe(n.id) }
}

/** The "…" on a note or reply. Nothing when you can't change it. */
export function NoteMore({ n, onOpen }: { n: Note; onOpen: (n: Note) => void }) {
  const r = noteRights(n)
  if (!r.edit && !r.remove) return null
  return <MoreButton label={r.edit ? 'Edit or delete this note' : 'Delete this note'} onClick={() => onOpen(n)} />
}

export function MoreButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button className="note-more" aria-label={label} onClick={onClick}>
      <Icon name="more" size={18} stroke={2.6} />
    </button>
  )
}

/** A note's words, the replies under it, and its row of buttons. */
export function NoteThread({ n, replies, fresh, onMore, flash, left, right }: { n: Note; replies: Note[]; fresh: Set<string>; onMore: (n: Note) => void; flash: (m: string) => void; left: ReactNode; right: ReactNode }) {
  const d = useData()
  const [draft, setDraft] = useState<string | null>(null)
  const ep = d.episodes.find((e) => e.id === n.episodeId)
  const canReply = !!ep && !n.done && canNote(roleOn(ep.showId, ep.id, ep.ownerId, d.me.id))
  const send = async () => {
    const text = draft?.trim()
    if (!text) return
    setDraft(null)
    await replyToNote(n, text)
    flash('Reply added')
  }
  return (
    <>
      {n.deleted ? (
        <div className="muted" style={{ fontSize: 13.5, lineHeight: 1.5 }}>
          This note was deleted.
        </div>
      ) : (
        <div className="mono note-text">
          {n.text}
          {n.editedAt && <span className="note-edited"> edited</span>}
        </div>
      )}
      {replies.length > 0 && (
        <div className="note-replies">
          {replies.map((r) => (
            <div key={r.id} className="note-reply">
              <div className="row between">
                <span style={{ fontSize: 12.5, fontWeight: 600, display: 'flex', alignItems: 'center' }}>
                  {authorLabel(r, d)}
                  <span className="muted" style={{ fontWeight: 400, marginLeft: 6 }}>
                    {when(r.createdAt)}
                  </span>
                  {fresh.has(r.id) && <span className="new-note-chip">new</span>}
                </span>
                <NoteMore n={r} onOpen={onMore} />
              </div>
              <div className="mono note-text">
                {r.text}
                {r.editedAt && <span className="note-edited"> edited</span>}
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="row between">
        {left}
        <span className="row" style={{ gap: 6 }}>
          {canReply && draft === null && (
            <button
              className="note-reply-btn"
              onClick={() => {
                haptic()
                setDraft('')
              }}
            >
              Reply
            </button>
          )}
          {right}
        </span>
      </div>
      {draft !== null && canReply && (
        <form
          className="rise"
          style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
          onSubmit={(e) => {
            e.preventDefault()
            void send()
          }}
        >
          <label>
            <span className="sr">Your reply</span>
            <textarea className="input mono" rows={2} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Write a reply…" style={{ background: '#fff' }} />
          </label>
          {fromLink(n) && (
            <span className="muted" style={{ fontSize: 12.5, lineHeight: 1.4 }}>
              {n.author} left this on the share link, so they won’t see your reply. Your team will.
            </span>
          )}
          <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="note-reply-btn" onClick={() => setDraft(null)}>
              Cancel
            </button>
            <button className="pill sm" disabled={!draft.trim()}>
              Post reply
            </button>
          </div>
        </form>
      )}
    </>
  )
}

/** The sheet behind the "…": change the words, or delete. Works for notes on cuts and on ideas. */
export function WordsSheet({ open, title, text, canEdit, warning, onSave, onDelete, onClose }: { open: boolean; title: string; text: string; canEdit: boolean; warning?: string; onSave: (text: string) => void; onDelete?: () => void; onClose: () => void }) {
  const [words, setWords] = useState(text)
  const [sure, setSure] = useState(false)
  const [was, setWas] = useState(open)
  if (open !== was) {
    setWas(open)
    if (open) {
      setWords(text)
      setSure(false)
    }
  }
  return (
    <Sheet open={open} onClose={onClose} label={title}>
      <h2>{title}</h2>
      {canEdit ? (
        <>
          <label className="field">
            Note
            <textarea className="input mono" rows={4} value={words} onChange={(e) => setWords(e.target.value)} />
          </label>
          <button className="pill" disabled={!words.trim()} onClick={() => (words.trim() === text ? onClose() : onSave(words.trim()))}>
            Save
          </button>
        </>
      ) : (
        <p className="mono" style={{ whiteSpace: 'pre-wrap' }}>
          {text}
        </p>
      )}
      {sure && warning && <p>{warning}</p>}
      {onDelete && (
        <button className={'pill ' + (sure ? 'accent' : 'soft')} onClick={() => (sure ? onDelete() : (haptic(), setSure(true)))}>
          {sure ? 'Tap again to delete' : 'Delete note'}
        </button>
      )}
    </Sheet>
  )
}

/** Opens that sheet for a note on a cut. Put `sheet` beside the page, not inside a card. */
export function useNoteEditor(flash: (m: string) => void) {
  const d = useData()
  const [note, setNote] = useState<Note | null>(null)
  const [open, setOpen] = useState(false)
  const rights = note ? noteRights(note) : { edit: false, remove: false }
  const others = note ? d.notes.some((x) => x.replyTo === note.id && !addedByMe(x.id)) : false
  const close = () => setOpen(false)
  return {
    editing: open,
    edit: (n: Note) => {
      setNote(n)
      setOpen(true)
    },
    sheet: (
      <WordsSheet
        open={open}
        title={rights.edit ? 'Your note' : `Note from ${note ? authorLabel(note, d) : ''}`}
        text={note?.text ?? ''}
        canEdit={rights.edit}
        warning={others ? 'The replies from other people stay.' : undefined}
        onClose={close}
        onSave={async (text) => {
          // It may have been resolved, or deleted, since the sheet opened.
          const now = getData().notes.find((x) => x.id === note?.id)
          close()
          if (!now) return flash('That note isn’t there anymore.')
          await saveNote({ ...now, text, editedAt: Date.now() })
          flash('Note changed')
        }}
        onDelete={
          rights.remove
            ? async () => {
                close()
                await deleteNote(note!.id)
                flash('Note deleted')
              }
            : undefined
        }
      />
    ),
  }
}
