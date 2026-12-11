import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { EpisodeTitle, EpisodeTop } from '../components/EpisodeHeader'
import { Icon } from '../components/Icon'
import { FullPlayer, MiniPlayer } from '../components/Players'
import { Sheet } from '../components/Sheet'
import { useToast } from '../components/Toast'
import { lineAt, place, type Placement } from '../lib/match'
import { saveEpisode, saveNote, saveVersion, useData } from '../lib/store'
import { parseTranscript } from '../lib/transcript'
import type { Note, Version } from '../lib/types'
import { usePlayer } from '../lib/usePlayer'
import { fmt, haptic, plural, shareUrl, uid, when } from '../lib/util'
import Missing from './Missing'

type SheetName = null | 'versions' | 'share' | 'compose' | 'player' | 'paste'

export default function RoughCut() {
  const { id } = useParams()
  const d = useData()
  const nav = useNavigate()
  const [toast, flash] = useToast()
  const ep = d.episodes.find((e) => e.id === id)
  const versions = useMemo(() => d.versions.filter((v) => v.episodeId === id).sort((a, b) => b.number - a.number), [d.versions, id])
  const latest = versions[0]
  const [verId, setVerId] = useState<string | null>(null)
  const ver = versions.find((v) => v.id === verId) ?? versions.find((v) => v.id === ep?.liveVersionId) ?? latest
  const player = usePlayer(ver?.audioKey, ver?.duration)
  const [tab, setTab] = useState<'transcript' | 'notes'>('transcript')
  const [sheet, setSheet] = useState<SheetName>(null)
  const [noteFilter, setNoteFilter] = useState<'open' | 'resolved'>('open')
  const [leaving, setLeaving] = useState<string | null>(null)
  const [compose, setCompose] = useState<{ at: number; quote: string } | null>(null)
  const [draft, setDraft] = useState('')
  const [copied, setCopied] = useState(false)
  const [paste, setPaste] = useState('')
  const lines = ver?.transcript ?? []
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
    return d.notes
      .filter((n) => n.episodeId === id)
      .map((n) => ({ n, p: place(n, ver, versions)! }))
      .filter((x) => x.p)
      .sort((a, b) => ('at' in a.p ? a.p.at : 1e9) - ('at' in b.p ? b.p.at : 1e9))
  }, [d.notes, ver, versions, id])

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
  const noteHere = () => {
    const k = lineAt(lines, player.t)
    const l = lines[k]
    startNote(l ? l.start : player.t, l?.text ?? '')
  }
  const postNote = async () => {
    if (!ver || !compose || !draft.trim()) return
    await saveNote({ id: uid(), episodeId: ep.id, versionId: ver.id, at: compose.at, quote: compose.quote, author: d.me.name, authorIsOwner: true, text: draft.trim(), done: false, createdAt: Date.now() })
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
  const link = shareUrl(ep.shareSlug)
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link)
    } catch {
      /* clipboard blocked; the link is still shown */
    }
    haptic()
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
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
              No cut yet. Upload your first assembly and it becomes <span className="mono">v1</span>. Every new upload becomes the next version, and the share link always plays the newest one.
            </p>
            <Link to={`/e/${ep.id}/upload`} className="pill tap">
              <Icon name="upload" />
              Upload the first cut
            </Link>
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
        return { text: `From v${x.p.from.number} · carried over`, ink: '#1F5F5B', bg: '#DDEFEC' }
      case 'time':
        return { text: `From v${x.p.from.number} · same time`, ink: '#1F3A5A', bg: '#DDE6F0' }
      case 'lost':
        return { text: `From v${x.p.from.number} · line not in this cut`, ink: '#6E4700', bg: '#F7EBCF' }
    }
  }

  return (
    <div className={'frame' + (player.playing ? ' playing' : '')}>
      <div className={'page' + (sheet ? ' dimmed' : '')}>
        <header className="top" style={{ paddingBottom: 12 }}>
          <EpisodeTop
            ep={ep}
            stage="cut"
            action={
              <button className="icon-btn" aria-label="Share this episode" onClick={() => setSheet('share')}>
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
          </button>
          <span className="tab-bar" style={bar} aria-hidden="true" />
        </nav>

        <main className="scroll" style={{ padding: '8px 12px 110px' }}>
          {tab === 'transcript' && (
            <div key={'t' + ver.id} className="rise" style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              {lines.length === 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '18px 8px' }}>
                  <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
                    No transcript for this cut yet. Automatic transcripts come once a transcription service is chosen. You can paste one now, or leave notes by time while you listen.
                  </p>
                  <button className="pill soft" onClick={() => setSheet('paste')}>
                    <Icon name="text" />
                    Paste a transcript
                  </button>
                  <button className="pill" onClick={noteHere}>
                    <Icon name="note" />
                    Note at {fmt(player.t)}
                  </button>
                </div>
              )}
              {lines.map((l, i) => {
                const n = placed.filter((x) => 'line' in x.p && x.p.line === i && !x.n.done).length
                const who = l.speaker === 'GUEST' ? '#3D5A80' : l.speaker.includes('PICKUP') ? '#8A5A00' : 'var(--accent)'
                return (
                  <div key={i} id={`line-${i}`} className={'tline' + (i === active ? ' active' : '')}>
                    <button onClick={() => player.seek(l.start)}>
                      <span className="meta">
                        <span style={{ color: who }}>{l.speaker}</span>
                        <span className="mono muted" style={{ fontWeight: 400 }}>
                          {fmt(l.start)}
                        </span>
                        {n > 0 && <span style={{ color: 'var(--accent)' }}>· {n === 1 ? '1 note' : `${n} notes`}</span>}
                      </span>
                      <span className="text">{l.text}</span>
                    </button>
                    <button onClick={() => startNote(l.start, l.text)} aria-label="Leave a note on this line" className="muted" style={{ width: 44, height: 44, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name="note" stroke={1.8} />
                    </button>
                  </div>
                )
              })}
            </div>
          )}

          {tab === 'notes' && (
            <div key={'n' + ver.id + noteFilter} className="rise" style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 6 }}>
              <div className="row" style={{ gap: 6 }}>
                <button className="chip sm" aria-pressed={noteFilter === 'open'} onClick={() => setNoteFilter('open')}>
                  Open {openCount}
                </button>
                <button className="chip sm" aria-pressed={noteFilter === 'resolved'} onClick={() => setNoteFilter('resolved')}>
                  Resolved {placed.length - openCount}
                </button>
              </div>
              {shownNotes.length === 0 && <p className="empty">{noteFilter === 'open' ? 'All caught up. Nothing open on this cut.' : 'Nothing resolved yet.'}</p>}
              {shownNotes.map((x, k) => {
                const b = badgeFor(x)
                const at = 'at' in x.p ? x.p.at : null
                return (
                  <article key={x.n.id} style={{ animation: leaving === x.n.id ? 'rc-out .35s cubic-bezier(.4,0,1,1) forwards' : `rc-rise .45s var(--spring) ${k * 60}ms both`, display: 'flex', flexDirection: 'column', gap: 6, padding: '12px 14px', borderRadius: 14, background: 'var(--card)' }}>
                    <div className="row between">
                      <span style={{ fontSize: 13, fontWeight: 600 }}>{x.n.author}</span>
                      <span className="badge" style={{ color: b.ink, background: b.bg }}>
                        {b.text}
                      </span>
                    </div>
                    {x.n.quote && (
                      <div className="muted" style={{ fontSize: 13, lineHeight: 1.4, fontStyle: 'italic' }}>
                        “{x.n.quote}”
                      </div>
                    )}
                    <div className="mono" style={{ fontSize: 13.5, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>
                      {x.n.text}
                    </div>
                    <div className="row between">
                      {at !== null ? (
                        <button
                          onClick={() => {
                            player.seek(at)
                            setTab('transcript')
                            setTimeout(() => document.getElementById(`line-${lineAt(lines, at)}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80)
                          }}
                          style={{ minHeight: 36, color: 'var(--accent)', fontSize: 13, fontWeight: 600 }}
                        >
                          Jump to {fmt(at)}
                        </button>
                      ) : (
                        <span className="muted" style={{ fontSize: 11.5 }}>
                          {when(x.n.createdAt)}
                        </span>
                      )}
                      <button onClick={() => toggleDone(x.n)} className="row" style={{ height: 34, padding: '0 12px', borderRadius: 17, background: x.n.done ? '#E4E2DC' : 'var(--ink)', color: x.n.done ? 'var(--ink)' : 'var(--bg)', fontSize: 12, fontWeight: 600, gap: 6 }}>
                        <Icon name="check" size={13} stroke={2.8} />
                        {x.n.done ? 'Reopen' : 'Resolve'}
                      </button>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </main>

        <MiniPlayer title={`${ep.title} · v${ver.number}`} player={player} peaks={ver.peaks} duration={ver.duration} onOpen={() => setSheet('player')} />
      </div>

      <FullPlayer open={sheet === 'player'} onClose={() => setSheet(null)} title={ep.title} badge={`v${ver.number}`} lines={lines} player={player} peaks={ver.peaks} duration={ver.duration} onNote={noteHere} />

      <Sheet open={sheet === 'versions'} onClose={() => setSheet(null)} label="Versions">
        <h2>Versions</h2>
        <p>The link always plays the latest. Older cuts stay here.</p>
        <div className="list">
          {versions.map((v, k) => (
            <VersionRow
              key={v.id}
              v={v}
              k={k}
              on={v.id === ver.id}
              latest={v.id === latest!.id}
              notes={d.notes.filter((n) => n.versionId === v.id).length}
              onPick={() => {
                setVerId(v.id)
                setSheet(null)
              }}
            />
          ))}
        </div>
        <button className="pill" onClick={() => nav(`/e/${ep.id}/upload`)}>
          <Icon name="upload" />
          Upload v{latest!.number + 1}
        </button>
      </Sheet>

      <Sheet open={sheet === 'share'} onClose={() => setSheet(null)} label={`Share ${ep.title}`}>
        <h2>Share this cut</h2>
        <div style={{ display: 'flex', flexDirection: 'column', borderRadius: 14, background: 'var(--card)', overflow: 'hidden' }}>
          {(
            [
              ['private', 'Private', 'Only you'],
              ['link', 'Anyone with the link', 'No account needed to listen or leave notes'],
            ] as const
          ).map(([a, title, sub]) => (
            <button key={a} role="radio" aria-checked={ep.shareAccess === a} onClick={() => saveEpisode({ ...ep, shareAccess: a })} className="row" style={{ gap: 12, padding: '10px 14px', minHeight: 56, textAlign: 'left', background: ep.shareAccess === a ? '#E8E6E0' : 'transparent' }}>
              <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
                <span style={{ fontSize: 14, fontWeight: 600 }}>{title}</span>
                <span className="muted" style={{ fontSize: 12 }}>
                  {sub}
                </span>
              </span>
              <span className={'radio' + (ep.shareAccess === a ? ' on' : '')} aria-hidden="true" />
            </button>
          ))}
        </div>
        {ep.shareAccess === 'link' && (
          <div className="rise" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div className="mono" style={{ padding: '12px 14px', borderRadius: 12, border: '1px dashed #CFCBC2', fontSize: 12.5, wordBreak: 'break-all' }}>
              {link}
            </div>
            <div className="row between">
              <span className="muted" style={{ fontSize: 12 }}>
                Always plays the latest cut
              </span>
              <Link to={`/l/${ep.shareSlug}`} style={{ fontSize: 12, fontWeight: 600, color: 'var(--accent)', textDecoration: 'underline', whiteSpace: 'nowrap' }}>
                Preview as listener
              </Link>
            </div>
            <p style={{ fontSize: 12, background: '#F7EBCF', color: '#6E4700', padding: '8px 10px', borderRadius: 10 }}>
              While everything is stored on this phone, the link only opens here. Online storage will make it work for anyone.
            </p>
          </div>
        )}
        <button role="switch" aria-checked={ep.allowDownloads} onClick={() => saveEpisode({ ...ep, allowDownloads: !ep.allowDownloads })} className="row" style={{ gap: 12, padding: '10px 14px', minHeight: 56, borderRadius: 14, background: 'var(--card)', textAlign: 'left' }}>
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
            <span style={{ fontSize: 14, fontWeight: 600 }}>Allow downloads</span>
            <span className="muted" style={{ fontSize: 12 }}>
              Listeners can save the audio file
            </span>
          </span>
          <span className={'switch' + (ep.allowDownloads ? ' on' : '')} aria-hidden="true" />
        </button>
        <button className="pill" onClick={copyLink} disabled={ep.shareAccess === 'private'}>
          {copied ? (
            <span className="row" style={{ animation: 'rc-pop .4s var(--spring)' }}>
              <Icon name="check" size={16} stroke={2.6} />
              Copied
            </span>
          ) : (
            'Copy link'
          )}
        </button>
      </Sheet>

      <Sheet open={sheet === 'compose'} onClose={() => setSheet(null)} label="Leave a note">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span className="mono muted" style={{ fontSize: 11 }}>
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

      <Sheet open={sheet === 'paste'} onClose={() => setSheet(null)} label="Paste a transcript">
        <h2>Paste a transcript</h2>
        <p>One line per paragraph. Lines can start with a time like 3:12 and a speaker like GUEST:. Lines without a time are spread across the cut by length.</p>
        <textarea className="input mono" rows={8} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'0:00 HOST: The first time I heard the tape…\n0:42 GUEST: My mother kept that radio on…'} />
        <button
          className="pill"
          disabled={!paste.trim()}
          onClick={async () => {
            await saveVersion({ ...ver, transcript: parseTranscript(paste, player.duration || ver.duration), transcriptStatus: 'done' })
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

function VersionRow({ v, k, on, latest, notes, onPick }: { v: Version; k: number; on: boolean; latest: boolean; notes: number; onPick: () => void }) {
  return (
    <button onClick={onPick} className="rise row between" style={{ animationDelay: `${60 + k * 50}ms`, gap: 10, padding: '12px 14px', borderRadius: 14, background: on ? 'var(--accent-soft)' : 'var(--card)', textAlign: 'left', minHeight: 60 }}>
      <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
        <span className="mono" style={{ fontSize: 13, fontWeight: 500 }}>
          v{v.number}
          {latest ? ' · latest' : ''} · {fmt(v.duration)}
        </span>
        <span className="muted" style={{ fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {(v.summary || v.fileName).split('\n')[0]} · {when(v.createdAt)} · {plural(notes, "note")}
        </span>
      </span>
      <span className={'radio' + (on ? ' on' : '')} aria-hidden="true" />
    </button>
  )
}
