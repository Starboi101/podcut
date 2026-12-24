import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { EpisodeTitle, EpisodeTop } from '../components/EpisodeHeader'
import { ExportSheet } from '../components/ExportSheet'
import { Ghost } from '../components/Ghost'
import { Icon } from '../components/Icon'
import { FullPlayer, MiniPlayer } from '../components/Players'
import { ShareSheet } from '../components/ShareSheet'
import { Sheet } from '../components/Sheet'
import { NoteMore, NoteThread, useNoteEditor } from '../components/NoteThread'
import { useToast } from '../components/Toast'
import { useEdgeBack } from '../lib/gestures'
import { lineAt, place, type Placement } from '../lib/match'
import { canEdit as roleCanEdit, canNote as roleCanNote, canSuggest as roleCanSuggest, useRole } from '../lib/teams'
import { threadsOf } from '../lib/notes'
import { smallSize } from '../lib/compress'
import { addedByMe, markNotesSeen, useUnseenNotes, useUnseenSuggestions, audioUrl, authorLabel, getAudio, myName, saveEpisode, saveNote, saveVersion, useData } from '../lib/store'
import { bufferFor, moveLineSpeaker, renameSpeakerTracks } from '../lib/edit'
import { parseTranscript, retimeWords, splitLine, wordsOf } from '../lib/transcript'
import { canTranscribe, isTranscribing, transcribeVersion, useTranscribeJob } from '../lib/transcribe'
import type { Note, Version } from '../lib/types'
import { getAccount } from '../lib/cloud'
import { usePlayer } from '../lib/usePlayer'
import { fmt, haptic, plural, shareUrl, uid, when } from '../lib/util'
import { useWide } from '../lib/wide'
import Missing from './Missing'
import { SuggestionList, SuggestMode } from '../components/Suggest'
import { deleteOldVersion, editUse, RoomError, saveEditAsVersion, usePendingEdit } from '../lib/editSave'

type SheetName = null | 'versions' | 'delete' | 'share' | 'compose' | 'player' | 'paste' | 'line'

export default function RoughCut() {
  const { id } = useParams()
  const d = useData()
  const nav = useNavigate()
  const [toast, flash] = useToast()
  const ep = d.episodes.find((e) => e.id === id)
  // Shared with you as a commenter: listen and leave notes, nothing else.
  const role = useRole(ep?.showId, ep?.id ?? null, ep?.ownerId, d.me.id)
  const canEdit = roleCanEdit(role)
  const canNote = roleCanNote(role)
  const canSuggest = roleCanSuggest(role)
  const versions = useMemo(() => d.versions.filter((v) => v.episodeId === id).sort((a, b) => b.number - a.number), [d.versions, id])
  const latest = versions[0]
  const [verId, setVerId] = useState<string | null>(null)
  const ver = versions.find((v) => v.id === verId) ?? versions.find((v) => v.id === ep?.liveVersionId) ?? latest
  const player = usePlayer(ver?.audioKey, ver?.duration)
  const frameRef = useRef<HTMLDivElement>(null)
  useEdgeBack(frameRef, '/', Boolean(ep && ver))
  // Came from a note in the inbox: start on the notes.
  const [params] = useSearchParams()
  // On a laptop the transcript and notes show side by side, so there are no tabs.
  const wide = useWide()
  const [tab, setTab] = useState<'transcript' | 'notes'>(() => (params.get('note') || params.get('suggestions') ? 'notes' : 'transcript'))
  // New notes from others on this piece: marked "new" while you look, then counted as read.
  const unseenHere = useUnseenNotes().filter((n) => n.episodeId === id)
  const [freshNotes, setFreshNotes] = useState<Set<string>>(() => new Set(unseenHere.map((n) => n.id)))
  useEffect(() => {
    if ((tab !== 'notes' && !wide) || !unseenHere.length) return
    const ids = unseenHere.map((n) => n.id)
    setFreshNotes((f) => new Set([...f, ...ids]))
    const t = setTimeout(() => markNotesSeen(ids), 1500)
    return () => clearTimeout(t)
  }, [tab, wide, unseenHere.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const [sheet, setSheet] = useState<SheetName>(() => (params.get('share') ? 'share' : null))
  // Edit room work not saved as a version yet: sharing uses it unless they choose the plain version.
  const pendingEdit = usePendingEdit(canEdit ? ep?.id : undefined, d.versions)
  const [skipEdit, setSkipEdit] = useState(false)
  const [savingEdit, setSavingEdit] = useState(false)
  const savingRef = useRef(false)
  const noteId = params.get('note')
  const [noteFilter, setNoteFilter] = useState<'open' | 'resolved' | 'suggestions'>(() => (params.get('suggestions') ? 'suggestions' : d.notes.find((n) => n.id === noteId)?.done ? 'resolved' : 'open'))
  const noteEditor = useNoteEditor(flash)
  const threads = useMemo(() => threadsOf(d.notes.filter((n) => n.episodeId === id)), [d.notes, id])
  // Came for one note, or one moment (from the inbox or a search): go to it, once.
  const [aim, setAim] = useState<number | null>(() => (params.get('at') ? Number(params.get('at')) || 0 : null))
  useEffect(() => {
    if (!noteId || !d.ready) return
    const t = setTimeout(() => document.getElementById(`note-${noteId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 250)
    return () => clearTimeout(t)
  }, [noteId, d.ready])
  useEffect(() => {
    if (aim === null || !d.ready) return
    const t = setTimeout(() => document.getElementById(`line-${lineAt(ver?.transcript ?? [], aim)}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 250)
    return () => clearTimeout(t)
  }, [d.ready]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (aim === null || !player.ready) return
    player.seek(aim)
    setAim(null)
  }, [aim, player.ready]) // eslint-disable-line react-hooks/exhaustive-deps
  const [suggesting, setSuggesting] = useState(false)
  const unseenSugs = useUnseenSuggestions().filter((s) => s.episodeId === id)
  const openSugs = d.suggestions.filter((s) => s.episodeId === id && (s.status === 'open' || s.status === 'accepted')).length
  const [leaving, setLeaving] = useState<string | null>(null)
  const [compose, setCompose] = useState<{ at: number; quote: string } | null>(null)
  const [draft, setDraft] = useState('')
  const [paste, setPaste] = useState('')
  const [exporting, setExporting] = useState(false)
  const [goner, setGoner] = useState<{ v: Version; block: 'other' | 'edit' | null; resets: boolean } | null>(null)
  const lines = ver?.transcript ?? []
  const job = useTranscribeJob(ver?.id)
  const speakers = useMemo(() => [...new Set((ver?.transcript ?? []).map((l) => l.speaker))], [ver?.transcript])
  const [naming, setNaming] = useState<{ from: string; to: string } | null>(null)
  const [fixing, setFixing] = useState(false)
  const [fix, setFix] = useState<{ i: number; text: string; speaker: string; adding: boolean } | null>(null)
  const [pick, setPick] = useState<{ a: number; b: number; to: string; adding: boolean; both: boolean } | null>(null)
  const active = lineAt(lines, player.t)

  // Follow the playing line.
  const lastActive = useRef(-1)
  useEffect(() => {
    if (!player.playing || tab !== 'transcript' || active === lastActive.current) return
    lastActive.current = active
    document.getElementById(`line-${active}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [active, player.playing, tab])

  const placed = useMemo(() => {
    if (!ver) return [] as { n: Note; p: Placement }[]
    return threads.tops
      .map((n) => ({ n, p: place(n, ver, versions)! }))
      .filter((x) => x.p)
      .sort((a, b) => ('at' in a.p ? a.p.at : 1e9) - ('at' in b.p ? b.p.at : 1e9))
  }, [threads, ver, versions])

  // Underline under the active tab.
  const tabsRef = useRef<HTMLElement>(null)
  const [bar, setBar] = useState({ left: 20, width: 72 })
  useLayoutEffect(() => {
    const el = tabsRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (el) setBar({ left: el.offsetLeft, width: el.offsetWidth })
  }, [tab, placed.length, d.ready])

  if (!d.ready) return null
  if (!ep) return <Missing />

  const openCount = placed.filter((x) => !x.n.done).length
  const shownNotes = placed.filter((x) => (noteFilter === 'resolved' ? x.n.done : !x.n.done))
  const isLatest = ver?.id === latest?.id

  const startNote = (at: number, quote: string) => {
    haptic()
    setCompose({ at, quote })
    setDraft('')
    setSheet('compose')
  }
  const transcribe = () => {
    if (!ver) return
    haptic()
    transcribeVersion(ver.id).then(
      () => flash('Transcript ready'),
      () => {},
    )
  }
  const saveFix = async () => {
    if (!ver || !ep || !fix) return
    const l = ver.transcript[fix.i]
    if (!l) return
    const text = fix.text.trim().replace(/\s+/g, ' ')
    const speaker = fix.speaker.trim().toUpperCase() || l.speaker
    const words = l.words && text !== l.text ? retimeWords(l.words, text, l.start, l.end) : l.words
    const transcript = ver.transcript.map((x, k) => (k === fix.i ? { ...x, text, speaker, ...(words ? { words } : {}) } : x))
    await saveVersion({ ...ver, transcript })
    if (speaker !== l.speaker) await moveLineSpeaker(ep.id, ver.audioKey, l.start, l.end, l.speaker, speaker)
    setSheet(null)
    flash('Line fixed')
  }
  const saveSplit = async () => {
    if (!ver || !ep || !fix || !pick) return
    const l = ver.transcript[fix.i]
    const speaker = pick.to.trim().toUpperCase()
    if (!l || !speaker) return
    const { lines: transcript, moved } = splitLine(ver.transcript, fix.i, Math.min(pick.a, pick.b), Math.max(pick.a, pick.b), speaker, pick.both)
    await saveVersion({ ...ver, transcript })
    if (moved) await moveLineSpeaker(ep.id, ver.audioKey, moved.start, moved.end, l.speaker, speaker)
    setPick(null)
    setSheet(null)
    flash(pick.both ? 'Marked as talking over' : 'Line split')
  }
  const noteHere = () => {
    const k = lineAt(lines, player.t)
    const l = lines[k]
    startNote(l ? l.start : player.t, l?.text ?? '')
  }
  const postNote = async () => {
    if (!ver || !compose || !draft.trim()) return
    await saveNote({ id: uid(), episodeId: ep.id, versionId: ver.id, at: compose.at, quote: compose.quote, author: myName(), authorId: d.me.id, authorIsOwner: ep.ownerId === d.me.id, text: draft.trim(), done: false, createdAt: Date.now() })
    setSheet(null)
    setNoteFilter('open')
    flash('Note added')
  }
  const toggleDone = (n: Note) => {
    haptic()
    setLeaving(n.id)
    setTimeout(() => {
      void saveNote({ ...n, done: !n.done })
      setLeaving(null)
    }, 330)
  }
  // Before deleting a version: is it ours to delete, and does the edit room need it?
  const askDelete = async (v: Version) => {
    haptic()
    const use = await editUse(v, d.versions)
    setGoner({ v, block: !addedByMe(v.id) ? 'other' : use === 'unsaved' ? 'edit' : null, resets: use === 'saved' })
    setSheet('delete')
  }
  const addedOnline = !!getAccount().userId && !d.shows.find((s) => s.id === ep.showId)?.demo
  const link = shareUrl(ep.shareSlug)
  const useEdit = Boolean(pendingEdit && !skipEdit)
  // The version to share: the edit, saved as the next version first, when there is one.
  const shareVersion = async (): Promise<Version | null> => {
    if (!useEdit || !pendingEdit) return ver ?? null
    if (savingRef.current) return null
    savingRef.current = true
    setSavingEdit(true)
    try {
      const v = await saveEditAsVersion(ep, pendingEdit, d.versions)
      setVerId(v.id)
      flash(`Your edit is saved as v${v.number}`)
      return v
    } catch (e) {
      flash(e instanceof RoomError ? e.message : 'The edit could not be mixed. Try Save in the edit room.')
      return null
    } finally {
      savingRef.current = false
      setSavingEdit(false)
    }
  }


  if (!ver) {
    return (
      <div className="frame">
        <div className="page">
          <header className="top">
            <EpisodeTop ep={ep} stage="cut" action={<span style={{ width: 40 }} />} />
            <EpisodeTitle ep={ep} sub="private" cover />
          </header>
          <main className="scroll" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <p className="empty" style={{ margin: '30px 0 8px' }}>
              No cut yet. Record or upload your first assembly and it becomes <span className="mono">v1</span>. Every new cut becomes the next version, and the share link always plays the newest one.
            </p>
            <div className="row" style={{ gap: 8 }}>
              <Link to={`/e/${ep.id}/upload?record=1`} className="pill accent tap" style={{ flex: 1 }}>
                <span aria-hidden="true" style={{ width: 12, height: 12, borderRadius: 6, background: '#fff' }} />
                Record it
              </Link>
              <Link to={`/e/${ep.id}/upload`} className="pill tap" style={{ flex: 1 }}>
                <Icon name="upload" />
                Upload a file
              </Link>
            </div>
          </main>
        </div>
      </div>
    )
  }

  const badgeFor = (x: { n: Note; p: Placement }) => {
    switch (x.p.kind) {
      case 'here':
        return { text: `v${ver.number}`, ink: '#121211', bg: '#E4E2DC' }
      case 'carried':
        return { text: `${fromCut(x.p.from.number)} · carried over`, ink: '#1F5F5B', bg: '#DDEFEC' }
      case 'time':
        return { text: `${fromCut(x.p.from.number)} · same time`, ink: '#1F3A5A', bg: '#DDE6F0' }
      case 'lost':
        return { text: `${fromCut(x.p.from.number)} · line not in this cut`, ink: '#6E4700', bg: '#F7EBCF' }
    }
  }

  return (
    <div ref={frameRef} className={'frame' + (player.playing ? ' playing' : '')}>
      <Ghost kind="library" />
      <Ghost kind="edit" title={ep.title} />
      <div className={'page' + (sheet || naming || noteEditor.editing ? ' dimmed' : '')}>
        <header className="top" style={{ paddingBottom: 12 }}>
          <EpisodeTop
            ep={ep}
            stage="cut"
            action={
              <button className="icon-btn" aria-label="Share this cut" onClick={() => setSheet('share')}>
                <Icon name="link" />
              </button>
            }
          />
          <EpisodeTitle ep={ep} sub={ep.shareAccess === 'private' ? 'private' : 'link on'} cover>
            <button onClick={() => setSheet('versions')} className="row" style={{ alignSelf: 'flex-start', gap: 6, height: 30, padding: '0 10px', borderRadius: 15, background: 'var(--soft)', fontSize: 12, fontWeight: 600 }}>
              <span className="mono">
                v{ver.number}
                {isLatest ? ' · latest' : ''}
              </span>
              <Icon name="down" size={12} stroke={2.4} />
            </button>
          </EpisodeTitle>
          {!isLatest && (
            <div className="row between rise" style={{ padding: '4px 6px 4px 12px', borderRadius: 12, background: '#F7EBCF', color: '#6E4700', fontSize: 12 }}>
              <span>You are hearing an older cut.</span>
              <button onClick={() => setVerId(latest!.id)} style={{ fontSize: 12, fontWeight: 600, textDecoration: 'underline', minHeight: 36 }}>
                Back to latest
              </button>
            </div>
          )}
        </header>

        <nav className="tabs" ref={tabsRef} role="tablist">
          <button role="tab" aria-selected={tab === 'transcript'} onClick={() => setTab('transcript')}>
            Transcript
          </button>
          <button role="tab" aria-selected={tab === 'notes'} onClick={() => setTab('notes')}>
            Notes {openCount}
            {tab !== 'notes' && unseenHere.length + unseenSugs.length > 0 && <span className="new-note-chip">{unseenHere.length + unseenSugs.length} new</span>}
          </button>
          <span className="tab-bar" style={bar} aria-hidden="true" />
        </nav>

        {suggesting && (wide || tab === 'transcript') && lines.length > 0 ? (
          <SuggestMode key={ver.id} ep={ep} ver={ver} flash={flash} onPreview={() => player.pause()} onDone={() => setSuggesting(false)} />
        ) : (
        <main className={'scroll' + (wide ? ' cut-both' : '')} style={{ padding: '8px 12px 110px' }}>
          {(wide || tab === 'transcript') && (
            <div key={'t' + ver.id} className="rise" style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              {lines.length === 0 && (job || (ver.transcriptStatus === 'working' && isTranscribing(ver.id))) && (
                <div className="rise" style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '18px 8px' }}>
                  <div className="row" style={{ gap: 12 }}>
                    <span className="spinner" />
                    <span style={{ fontSize: 15, fontWeight: 600 }}>{job?.label ?? 'Writing the transcript'}</span>
                  </div>
                  <div style={{ height: 4, borderRadius: 2, background: 'rgba(127,127,127,.2)', overflow: 'hidden' }}>
                    <div style={{ height: 4, background: 'var(--accent)', width: `${job?.pct ?? 10}%`, transition: 'width .8s var(--spring)' }} />
                  </div>
                  <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
                    Usually well under a minute. You can keep listening and leave notes by time meanwhile.
                  </p>
                </div>
              )}
              {lines.length === 0 && !job && !(ver.transcriptStatus === 'working' && isTranscribing(ver.id)) && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '18px 8px' }}>
                  <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
                    {ver.transcriptError ? `The transcript didn’t work: ${ver.transcriptError}` : 'No transcript for this cut yet.'}
                  </p>
                  {canTranscribe() && (
                    <button className="pill" onClick={transcribe}>
                      <Icon name="text" />
                      {ver.transcriptError ? 'Try again' : 'Write the transcript for me'}
                    </button>
                  )}
                  <button className="pill soft" onClick={() => setSheet('paste')}>
                    <Icon name="text" />
                    Paste a transcript
                  </button>
                  {canNote && <button className="pill soft" onClick={noteHere}>
                    <Icon name="note" />
                    Note at {fmt(player.t)}
                  </button>}
                </div>
              )}
              {speakers.length > 0 && (canEdit || canSuggest) && (
                <div className="row between tbar">
                  <span className="mono muted" style={{ fontSize: 12 }}>
                    {fixing ? 'TAP A LINE TO EDIT IT' : canEdit ? 'TAP A NAME TO RENAME IT' : 'SUGGEST CUTS AND MOVES'}
                  </span>
                  <span className="row" style={{ gap: 6 }}>
                    {canSuggest && !fixing && (
                      <button
                        className="chip sm"
                        onClick={() => {
                          haptic()
                          player.pause()
                          setSuggesting(true)
                        }}
                      >
                        Suggest
                      </button>
                    )}
                    {canEdit && <button
                      className="chip sm"
                      aria-pressed={fixing}
                      onClick={() => {
                        haptic()
                        setFixing(!fixing)
                      }}
                    >
                      {fixing ? 'Done' : 'Edit'}
                    </button>}
                  </span>
                </div>
              )}
              {lines.map((l, i) => {
                const n = placed.filter((x) => 'line' in x.p && x.p.line === i && !x.n.done).length
                const who = l.speaker.includes('PICKUP') ? '#8A5A00' : speakers.indexOf(l.speaker) > 0 ? GUEST_INK[(speakers.indexOf(l.speaker) - 1) % GUEST_INK.length] : 'var(--accent-ink)'
                return (
                  <div key={i} id={`line-${i}`} className={'tline' + (i === active ? ' active' : '') + (fixing ? ' fixing' : '') + (l.overlap ? ' over' : '')}>
                    <button
                      onClick={() => {
                        if (!fixing) return player.seek(l.start)
                        haptic()
                        setFix({ i, text: l.text, speaker: l.speaker, adding: false })
                        setPick(null)
                        setSheet('line')
                      }}
                    >
                      <span className="meta">
                        {fixing ? (
                          <span style={{ color: who }}>{l.speaker}</span>
                        ) : (
                          <span
                            role="button"
                            tabIndex={0}
                            aria-label={`Rename ${l.speaker}`}
                            className="voice-name"
                            style={{ color: who }}
                            onClick={(e) => {
                              e.stopPropagation()
                              haptic()
                              if (canEdit) setNaming({ from: l.speaker, to: l.speaker })
                            }}
                            onKeyDown={(e) => {
                              if (e.key !== 'Enter' && e.key !== ' ') return
                              e.preventDefault()
                              e.stopPropagation()
                              if (canEdit) setNaming({ from: l.speaker, to: l.speaker })
                            }}
                          >
                            {l.speaker}
                          </span>
                        )}
                        {l.overlap && <span className="muted">· over</span>}
                        <span className="mono muted" style={{ fontWeight: 400 }}>
                          {fmt(l.start)}
                        </span>
                        {n > 0 && <span style={{ color: 'var(--accent-ink)' }}>· {n === 1 ? '1 note' : `${n} notes`}</span>}
                      </span>
                      <span className="text">{l.text}</span>
                    </button>
                    {!fixing && canNote && (
                      <button onClick={() => startNote(l.start, l.text)} aria-label="Leave a note on this line" className="muted" style={{ width: 44, height: 44, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <Icon name="note" stroke={1.8} />
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          {(wide || tab === 'notes') && (
            <div key={'n' + ver.id + noteFilter} className="rise cut-notes" style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 6 }}>
              <div className="row" style={{ gap: 6 }}>
                <button className="chip sm" aria-pressed={noteFilter === 'open'} onClick={() => setNoteFilter('open')}>
                  Open {openCount}
                </button>
                <button className="chip sm" aria-pressed={noteFilter === 'resolved'} onClick={() => setNoteFilter('resolved')}>
                  Resolved {placed.length - openCount}
                </button>
                <button className="chip sm" aria-pressed={noteFilter === 'suggestions'} onClick={() => setNoteFilter('suggestions')}>
                  Suggestions {openSugs}
                  {noteFilter !== 'suggestions' && unseenSugs.length > 0 && <span className="new-note-chip">{unseenSugs.length} new</span>}
                </button>
              </div>
              {noteFilter === 'suggestions' && <SuggestionList ep={ep} ver={ver} latest={latest!} versions={versions} canDecide={canEdit} flash={flash} />}
              {noteFilter !== 'suggestions' && shownNotes.length === 0 && <p className="empty">{noteFilter === 'open' ? 'All caught up. Nothing open on this cut.' : 'Nothing resolved yet.'}</p>}
              {noteFilter !== 'suggestions' && shownNotes.map((x, k) => {
                const b = badgeFor(x)
                const at = 'at' in x.p ? x.p.at : null
                return (
                  <article key={x.n.id} id={`note-${x.n.id}`} style={{ animation: leaving === x.n.id ? 'rc-out .35s cubic-bezier(.4,0,1,1) forwards' : `rc-rise .45s var(--spring) ${k * 60}ms both`, display: 'flex', flexDirection: 'column', gap: 6, padding: '12px 14px', borderRadius: 14, background: 'var(--card)' }}>
                    <div className="row between">
                      <span style={{ fontSize: 13, fontWeight: 600, display: 'flex', alignItems: 'center' }}>
                        {authorLabel(x.n, d)}
                        {freshNotes.has(x.n.id) && <span className="new-note-chip">new</span>}
                      </span>
                      <span className="row" style={{ gap: 2 }}>
                        <span className="badge" style={{ color: b.ink, background: b.bg }}>
                          {b.text}
                        </span>
                        <NoteMore n={x.n} onOpen={noteEditor.edit} />
                      </span>
                    </div>
                    {x.n.quote && (
                      <div className="muted" style={{ fontSize: 13, lineHeight: 1.4, fontStyle: 'italic' }}>
                        “{x.n.quote}”
                      </div>
                    )}
                    <NoteThread
                      n={x.n}
                      replies={threads.replies.get(x.n.id) ?? []}
                      fresh={freshNotes}
                      onMore={noteEditor.edit}
                      flash={flash}
                      left={at !== null ? (
                        <button
                          onClick={() => {
                            player.seek(at)
                            setTab('transcript')
                            setTimeout(() => document.getElementById(`line-${lineAt(lines, at)}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80)
                          }}
                          style={{ minHeight: 36, color: 'var(--accent-ink)', fontSize: 13, fontWeight: 600 }}
                        >
                          Jump to {fmt(at)}
                        </button>
                      ) : (
                        <span className="muted" style={{ fontSize: 12 }}>
                          {when(x.n.createdAt)}
                        </span>
                      )}
                      right={<button onClick={() => toggleDone(x.n)} className="row" style={{ height: 34, padding: '0 12px', borderRadius: 17, background: x.n.done ? '#E4E2DC' : 'var(--ink)', color: x.n.done ? 'var(--ink)' : 'var(--bg)', fontSize: 12, fontWeight: 600, gap: 6 }}>
                        <Icon name="check" size={13} stroke={2.8} />
                        {x.n.done ? 'Reopen' : 'Resolve'}
                      </button>}
                    />
                  </article>
                )
              })}
            </div>
          )}
        </main>
        )}

        <MiniPlayer title={`${ep.title} · v${ver.number}`} player={player} peaks={ver.peaks} duration={ver.duration} lines={ver.transcript ?? []} onOpen={() => setSheet('player')} />
      </div>

      <FullPlayer open={sheet === 'player'} onClose={() => setSheet(null)} palette={d.shows.find((s) => s.id === ep.showId)?.palette ?? 0} art={d.shows.find((s) => s.id === ep.showId)?.art} show={d.shows.find((s) => s.id === ep.showId)?.name} title={ep.title} badge={`v${ver.number}`} lines={lines} player={player} peaks={ver.peaks} duration={ver.duration} onNote={canNote ? noteHere : undefined} up={canEdit ? { label: 'Swipe up for the edit room', ghost: 'edit', go: () => nav(`/e/${ep.id}/edit`, { replace: true }) } : undefined} />

      <Sheet open={sheet === 'versions'} onClose={() => setSheet(null)} label="Versions">
        <h2>Versions</h2>
        <p>The link always plays the latest. Older cuts stay here until you delete them.</p>
        <div className="list">
          {versions.map((v, k) => (
            <VersionRow
              key={v.id}
              v={v}
              k={k}
              on={v.id === ver.id}
              latest={v.id === latest!.id}
              notes={threads.tops.filter((n) => n.versionId === v.id).length}
              onDelete={canEdit && v.id !== latest!.id && v.id !== ep.liveVersionId ? () => void askDelete(v) : undefined}
              onPick={() => {
                setVerId(v.id)
                setSheet(null)
              }}
            />
          ))}
        </div>
        {canEdit && (
          <div className="row" style={{ gap: 8 }}>
            <button className="pill soft" style={{ flex: 1 }} onClick={() => nav(`/e/${ep.id}/upload?record=1`)}>
              <span aria-hidden="true" style={{ width: 11, height: 11, borderRadius: 6, background: 'var(--accent)' }} />
              Record v{latest!.number + 1}
            </button>
            <button className="pill" style={{ flex: 1 }} onClick={() => nav(`/e/${ep.id}/upload`)}>
              <Icon name="upload" />
              Upload v{latest!.number + 1}
            </button>
          </div>
        )}
      </Sheet>

      <Sheet open={!!goner && sheet === 'delete'} onClose={() => setSheet('versions')} label="Delete a version">
        {goner && (
          <>
            <h2>
              {goner.block ? `v${goner.v.number} can’t be deleted ${goner.block === 'edit' ? 'yet' : 'here'}` : `Delete v${goner.v.number}?`}
            </h2>
            {goner.block === 'other' && <p>Someone else added this version, so only they can delete it.</p>}
            {goner.block === 'edit' && <p>Your edit room work uses this recording and isn’t saved as a version yet. Save it first, then you can delete v{goner.v.number}.</p>}
            {!goner.block && (
              <p>
                Its recording and transcript go for good{addedOnline ? `, which frees about ${Math.max(1, Math.round(smallSize(goner.v.duration) / 1048576))} MB online` : ''}. Its notes stay with the piece.
                {goner.resets ? ` Your edit in the edit room was cut from this recording, so the edit room will start again from v${latest!.number}.` : ''}
              </p>
            )}
            <div className="row" style={{ gap: 8 }}>
              <button className={'pill' + (goner.block ? '' : ' soft')} style={{ flex: 1 }} onClick={() => setSheet('versions')}>
                {goner.block ? 'OK' : 'Keep it'}
              </button>
              {!goner.block && (
                <button
                  className="pill accent"
                  style={{ flex: 1 }}
                  onClick={async () => {
                    try {
                      await deleteOldVersion(goner.v, d.versions)
                      if (verId === goner.v.id) setVerId(null)
                      flash(`v${goner.v.number} deleted`)
                    } catch {
                      flash('That didn’t delete. Try again.')
                    }
                    setSheet('versions')
                  }}
                >
                  Delete v{goner.v.number}
                </button>
              )}
            </div>
          </>
        )}
      </Sheet>
      {noteEditor.sheet}

      <ShareSheet
        open={sheet === 'share'}
        onClose={() => setSheet(null)}
        title="Share this cut"
        access={ep.shareAccess}
        onAccess={(a) => saveEpisode({ ...ep, shareAccess: a })}
        link={link}
        previewTo={`/l/${ep.shareSlug}`}
        edit={pendingEdit && !skipEdit ? { next: latest!.number + 1, from: ver.number, saving: savingEdit, onSkip: () => setSkipEdit(true) } : undefined}
        onCopy={async () => void (await shareVersion())}
        onClip={async () => {
          if (await shareVersion()) nav(`/e/${ep.id}/clip`)
        }}
        onExport={async () => {
          if (!(await shareVersion())) return
          setSheet(null)
          setTimeout(() => setExporting(true), 280)
        }}
        downloads={ep.allowDownloads}
        onDownloads={(on) => saveEpisode({ ...ep, allowDownloads: on })}
        onSend={async () => {
          const saved = useEdit
          const v = await shareVersion()
          if (!v) return
          const blob = await getAudio(v.audioKey)
          try {
            const file = blob ? new File([blob], v.fileName, { type: blob.type }) : null
            if (file && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: `${ep.title} · v${v.number}` })
            else if (navigator.share) await navigator.share({ title: ep.title, url: link })
            else flash('Your browser has no share menu. Use Copy link.')
          } catch (e) {
            // Mixing took a moment, and some browsers only open the share menu straight after a tap.
            if (saved && e instanceof DOMException && e.name === 'NotAllowedError') flash(`Your edit is saved as v${v.number}. Tap Send a copy again.`)
          }
        }}
        onDownload={async () => {
          const v = await shareVersion()
          if (!v) return
          const url = await audioUrl(v.audioKey)
          if (!url) return
          const a = document.createElement('a')
          a.href = url
          a.download = v.fileName
          a.click()
        }}
      />

      <ExportSheet open={exporting} onClose={() => setExporting(false)} title={ep.title} show={d.shows.find((s) => s.id === ep.showId)} what={`v${ver.number}`} lines={ver.transcript ?? []} getAudio={() => bufferFor(ver.audioKey)} />

      <Sheet open={sheet === 'compose'} onClose={() => setSheet(null)} label="Leave a note">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span className="mono muted" style={{ fontSize: 12 }}>
            NOTE AT {fmt(compose?.at ?? 0)} · v{ver.number}
          </span>
          {compose?.quote && <span className="serif" style={{ fontSize: 18, lineHeight: 1.35 }}>“{compose.quote}”</span>}
        </div>
        <label className="field">
          Note
          <textarea className="input mono" rows={3} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="cut this tangent / needs room tone…" />
        </label>
        <div className="row" style={{ gap: 8 }}>
          <button className="pill soft" style={{ flex: 1 }} onClick={() => setSheet(null)}>
            Cancel
          </button>
          <button className="pill" style={{ flex: 2 }} onClick={postNote} disabled={!draft.trim()}>
            Post note
          </button>
        </div>
      </Sheet>

      <Sheet open={!!naming} onClose={() => setNaming(null)} label="Rename this voice">
        {naming &&
          (() => {
            const first = lines.find((l) => l.speaker === naming.from)
            const count = lines.filter((l) => l.speaker === naming.from).length
            return (
              <>
                <div className="row between">
                  <h2 style={{ margin: 0 }}>Who is this?</h2>
                  {first && (
                    <button type="button" className="chip sm" onClick={() => player.seek(first.start)}>
                      Hear {fmt(first.start)}
                    </button>
                  )}
                </div>
                {first && (
                  <span className="muted" style={{ fontSize: 13, fontStyle: 'italic' }}>
                    “{first.text.slice(0, 90)}
                    {first.text.length > 90 ? '…' : ''}”
                  </span>
                )}
                <input className="input" autoFocus value={naming.to} onChange={(e) => setNaming({ ...naming, to: e.target.value })} onFocus={(e) => e.target.select()} />
                <span className="muted" style={{ fontSize: 12 }}>
                  Changes {count === 1 ? '1 line' : `all ${count} lines`} and its track in the edit.
                </span>
                <button
                  className="pill"
                  disabled={!naming.to.trim()}
                  onClick={async () => {
                    const name = naming.to.trim().toUpperCase()
                    if (!name || name === naming.from) return setNaming(null)
                    const to = new Map([[naming.from, name]])
                    const v = { ...ver, transcript: ver.transcript.map((l) => ({ ...l, speaker: to.get(l.speaker) ?? l.speaker })) }
                    await renameSpeakerTracks(ep.id, to)
                    await saveVersion(v)
                    setNaming(null)
                    flash('Voice renamed')
                  }}
                >
                  Save name
                </button>
              </>
            )
          })()}
      </Sheet>

      <Sheet open={sheet === 'line'} onClose={() => setSheet(null)} label="Fix this line">
        {fix && ver.transcript[fix.i] && (
          <>
            <div className="row between">
              <h2 style={{ margin: 0 }}>Fix this line</h2>
              <button className="chip sm" onClick={() => player.seek(ver.transcript[fix.i]!.start)}>
                Hear {fmt(ver.transcript[fix.i]!.start)}
              </button>
            </div>
            <div className="field">
              Who’s speaking
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                {speakers.map((k) => (
                  <button key={k} className="chip sm" aria-pressed={!fix.adding && fix.speaker === k} onClick={() => setFix({ ...fix, speaker: k, adding: false })}>
                    {k}
                  </button>
                ))}
                <button className="chip sm" aria-pressed={fix.adding} onClick={() => setFix({ ...fix, speaker: '', adding: true })}>
                  + Someone else
                </button>
              </div>
              {fix.adding && <input className="input rise" autoFocus placeholder="Their name" value={fix.speaker} onChange={(e) => setFix({ ...fix, speaker: e.target.value })} />}
            </div>
            <label className="field">
              What they said
              <textarea className="input" rows={3} value={fix.text} onChange={(e) => setFix({ ...fix, text: e.target.value })} />
            </label>
            <div className="field">
              Someone else in this line? Tap their first and last word.
              <div className="split-words">
                {wordsOf(ver.transcript[fix.i]!).map((w, k) => {
                  const on = pick && k >= Math.min(pick.a, pick.b) && k <= Math.max(pick.a, pick.b)
                  return (
                    <button
                      key={k}
                      type="button"
                      className={on ? 'on' : ''}
                      onClick={() => {
                        haptic()
                        const others = speakers.filter((x) => x !== ver.transcript[fix.i]!.speaker)
                        if (!pick || pick.a !== pick.b) setPick({ a: k, b: k, to: pick?.to || others[0] || '', adding: pick?.adding ?? !others.length, both: pick?.both ?? false })
                        else setPick({ ...pick, b: k })
                      }}
                    >
                      {w.w}
                    </button>
                  )
                })}
              </div>
              {pick && (
                <div className="rise" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    {speakers
                      .filter((x) => x !== ver.transcript[fix.i]!.speaker)
                      .map((k) => (
                        <button key={k} type="button" className="chip sm" aria-pressed={!pick.adding && pick.to === k} onClick={() => setPick({ ...pick, to: k, adding: false })}>
                          {k}
                        </button>
                      ))}
                    <button type="button" className="chip sm" aria-pressed={pick.adding} onClick={() => setPick({ ...pick, to: '', adding: true })}>
                      + Someone else
                    </button>
                  </div>
                  {pick.adding && <input className="input" placeholder="Their name" value={pick.to} onChange={(e) => setPick({ ...pick, to: e.target.value })} />}
                  <button type="button" className="chip sm" aria-pressed={pick.both} onClick={() => setPick({ ...pick, both: !pick.both })} style={{ alignSelf: 'flex-start' }}>
                    They talk over each other here
                  </button>
                  <button className="pill soft" disabled={!pick.to.trim()} onClick={saveSplit}>
                    Give {Math.abs(pick.b - pick.a) + 1 === 1 ? 'this word' : `these ${Math.abs(pick.b - pick.a) + 1} words`} to {pick.to.trim().toUpperCase() || '…'}
                  </button>
                </div>
              )}
            </div>
            <div className="row" style={{ gap: 8 }}>
              <button className="pill soft" style={{ flex: 1 }} onClick={() => setSheet(null)}>
                Cancel
              </button>
              <button className="pill" style={{ flex: 2 }} disabled={!fix.text.trim() || !fix.speaker.trim()} onClick={saveFix}>
                Save
              </button>
            </div>
          </>
        )}
      </Sheet>

      <Sheet open={sheet === 'paste'} onClose={() => setSheet(null)} label="Paste a transcript">
        <h2>Paste a transcript</h2>
        <p>One line per paragraph. Lines can start with a time like 3:12 and a speaker like GUEST:. Lines without a time are spread across the cut by length.</p>
        <textarea className="input mono" rows={8} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'0:00 HOST: The first time I heard the tape…\n0:42 GUEST: My mother kept that radio on…'} />
        <button
          className="pill"
          disabled={!paste.trim()}
          onClick={async () => {
            await saveVersion({ ...ver, transcript: parseTranscript(paste, player.duration || ver.duration), transcriptStatus: 'done', transcriptSource: 'pasted', transcriptError: undefined })
            setPaste('')
            setSheet(null)
            flash('Transcript added')
          }}
        >
          Add transcript
        </button>
      </Sheet>
      {toast}
    </div>
  )
}

const GUEST_INK = ['#3D5A80', '#2F7A6B', '#7A4E9C', '#9C4E5E']

const fromCut = (n: number | null) => (n === null ? 'From an earlier cut' : `From v${n}`)

function VersionRow({ v, k, on, latest, notes, onPick, onDelete }: { v: Version; k: number; on: boolean; latest: boolean; notes: number; onPick: () => void; onDelete?: () => void }) {
  return (
    <div className="rise row" style={{ animationDelay: `${60 + k * 50}ms`, borderRadius: 14, background: on ? 'var(--accent-soft)' : 'var(--card)' }}>
      <button onClick={onPick} className="row between" style={{ flex: 1, minWidth: 0, gap: 10, padding: onDelete ? '12px 4px 12px 14px' : '12px 14px', textAlign: 'left', minHeight: 60 }}>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
          <span className="mono" style={{ fontSize: 13, fontWeight: 500 }}>
            v{v.number}
            {latest ? ' · latest' : ''} · {fmt(v.duration)}
          </span>
          <span className="muted" style={{ fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {(v.summary || v.fileName).split('\n')[0]} · {when(v.createdAt)} · {plural(notes, 'note')}
          </span>
        </span>
        <span className={'radio' + (on ? ' on' : '')} aria-hidden="true" />
      </button>
      {onDelete && (
        <button className="muted" onClick={onDelete} aria-label={`Delete v${v.number}`} style={{ width: 48, height: 60, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="trash" size={17} />
        </button>
      )}
    </div>
  )
}
