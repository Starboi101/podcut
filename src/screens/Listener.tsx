import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Cover } from '../components/Cover'
import { Icon } from '../components/Icon'
import { FullPlayer, MiniPlayer } from '../components/Players'
import { Sheet } from '../components/Sheet'
import { useToast } from '../components/Toast'
import { lineAt } from '../lib/match'
import { audioUrl, listenerName, useShared } from '../lib/store'
import { usePlayer } from '../lib/usePlayer'
import { fmt, haptic, uid } from '../lib/util'
import Missing from './Missing'

// What someone sees when they open a share link: the latest cut, its
// transcript, and a way to leave notes after typing their name once.
export default function Listener() {
  const { slug } = useParams()
  const d = useShared(slug)
  const nav = useNavigate()
  const [toast, flash] = useToast()
  const ep = d.episodes.find((e) => e.shareSlug === slug)
  const show = d.shows.find((s) => s.id === ep?.showId)
  const versions = d.versions.filter((v) => v.episodeId === ep?.id).sort((a, b) => b.number - a.number)
  const ver = versions.find((v) => v.id === ep?.liveVersionId) ?? versions[0]
  const player = usePlayer(ver?.audioKey, ver?.duration)
  const [sheet, setSheet] = useState<null | 'changes' | 'name' | 'compose' | 'player'>(null)
  const [name, setName] = useState(listenerName.get())
  const [compose, setCompose] = useState<{ at: number; quote: string } | null>(null)
  const [draft, setDraft] = useState('')
  const heardKey = `podcut.heard.${slug}`
  const [lastHeard, setLastHeard] = useState(() => Number(localStorage.getItem(heardKey) ?? 0))
  const lines = ver?.transcript ?? []
  const active = lineAt(lines, player.t)

  const prevActive = useRef(-1)
  useEffect(() => {
    if (!player.playing || active === prevActive.current) return
    prevActive.current = active
    document.getElementById(`l-${active}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [active, player.playing])

  // First visit: remember which version they heard, so a later upload shows "New cut".
  useEffect(() => {
    if (player.playing && ver && !lastHeard) {
      localStorage.setItem(heardKey, String(ver.number))
      setLastHeard(ver.number)
    }
  }, [player.playing]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!d.ready) return null
  if (!ep || !ver) return (
      <Missing
        text={d.found ? 'There’s no cut on this link yet.' : 'This link can’t be found.'}
        detail={d.found ? 'The creator hasn’t shared a cut here yet, or turned the link off.' : 'Check you have the whole link and are online. If the creator only keeps this show on their phone, ask them to sign in to Audilio so their links work for everyone.'}
      />
    )
  if (ep.shareAccess === 'private') return <Missing text="The creator has turned this link off." />

  const isNew = lastHeard > 0 && lastHeard < ver.number
  const markHeard = () => {
    localStorage.setItem(heardKey, String(ver.number))
    setLastHeard(ver.number)
  }
  const prevVer = versions.find((v) => v.number === ver.number - 1)
  const mine = d.notes.filter((n) => n.versionId === ver.id && !n.replyTo && !n.authorIsOwner && n.author === listenerName.get())

  const startNote = (at: number, quote: string) => {
    haptic()
    setCompose({ at, quote })
    setDraft('')
    setSheet(listenerName.get() ? 'compose' : 'name')
  }
  const send = async () => {
    if (!compose || !draft.trim()) return
    await d.addNote({ id: uid(), episodeId: ep.id, versionId: ver.id, at: compose.at, quote: compose.quote, author: listenerName.get(), authorIsOwner: false, text: draft.trim(), done: false, createdAt: Date.now() })
    if (!lastHeard) markHeard()
    setSheet(null)
    flash('Note sent to the creator')
  }
  const download = async () => {
    const url = await audioUrl(ver.audioKey)
    if (!url) return
    const a = document.createElement('a')
    a.href = url
    a.download = ver.fileName
    a.click()
  }

  return (
    <div className={'frame' + (player.playing ? ' playing' : '')}>
      <div className={'page' + (sheet ? ' dimmed' : '')}>
        <header className="top" style={{ gap: 12 }}>
          <div className="row between">
            <span className="mono muted" style={{ fontSize: 12 }}>
              SHARED WITH YOU · PRIVATE LINK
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
                {show?.name}
              </span>
              <h1 className="serif" style={{ margin: 0, fontSize: 22, lineHeight: 1.15 }}>
                {ep.title}
              </h1>
            </div>
          </div>
          {(isNew || ver.summary) && (
            <div className="row rise" style={{ gap: 10, padding: '8px 8px 8px 12px', borderRadius: 14, background: isNew ? 'var(--accent-soft)' : 'var(--card)', fontSize: 13 }}>
              {isNew && <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 4, background: 'var(--accent)', flexShrink: 0, animation: 'rc-ring 1.6s ease-out infinite' }} />}
              <span style={{ flex: 1 }}>
                {isNew ? 'New cut since you last listened. ' : ''}You’re hearing <span className="mono">v{ver.number}</span>.
              </span>
              <button className="chip sm" onClick={() => setSheet('changes')} style={{ background: '#fff' }}>
                What changed
              </button>
            </div>
          )}
        </header>
        <main className="scroll" style={{ padding: '6px 12px 110px' }}>
          {lines.length === 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '18px 8px' }}>
              <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
                Press play and leave a note whenever something stands out. Your note is pinned to that moment.
              </p>
              <button className="pill" onClick={() => startNote(player.t, '')}>
                <Icon name="note" />
                Note at {fmt(player.t)}
              </button>
            </div>
          )}
          {lines.map((l, i) => {
            const notes = mine.filter((n) => lineAt(lines, n.at) === i)
            const fresh = prevVer && !prevVer.transcript.some((p) => p.text === l.text) && prevVer.transcript.length > 0
            return (
              <div key={i} id={`l-${i}`} className={'tline' + (i === active ? ' active' : '')}>
                <button onClick={() => player.seek(l.start)}>
                  <span className="meta">
                    <span style={{ color: l.speaker === 'GUEST' ? '#3D5A80' : 'var(--accent-ink)' }}>{l.speaker}</span>
                    <span className="mono muted" style={{ fontWeight: 400 }}>
                      {fmt(l.start)}
                    </span>
                    {fresh && <span style={{ color: '#1F5F5B' }}>· NEW IN V{ver.number}</span>}
                  </span>
                  <span className="text">{l.text}</span>
                  {notes.map((n) => (
                    <span key={n.id} className="mono rise" style={{ marginTop: 4, padding: '6px 10px', borderRadius: 10, background: '#fff', fontSize: 12.5, alignSelf: 'flex-start' }}>
                      {n.text} <span className="muted">· your note</span>
                    </span>
                  ))}
                </button>
                <button onClick={() => startNote(l.start, l.text)} aria-label="Leave a note on this line" className="muted" style={{ width: 44, height: 44, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="note" stroke={1.8} />
                </button>
              </div>
            )
          })}
          {ep.allowDownloads && (
            <button className="pill soft" style={{ margin: '16px 8px 0', width: 'calc(100% - 16px)' }} onClick={download}>
              <Icon name="upload" />
              Download v{ver.number}
            </button>
          )}
        </main>
        <MiniPlayer title={`${ep.title} · v${ver.number}`} player={player} peaks={ver.peaks} duration={ver.duration} lines={ver.transcript ?? []} onOpen={() => setSheet('player')} />
      </div>

      <FullPlayer
        open={sheet === 'player'}
        onClose={() => setSheet(null)}
        palette={show?.palette ?? 0}
        art={show?.art}
        show={show?.name}
        title={ep.title}
        badge={`v${ver.number}`}
        lines={lines}
        player={player}
        peaks={ver.peaks}
        duration={ver.duration}
        onNote={() => {
          const l = lines[lineAt(lines, player.t)]
          startNote(l ? l.start : player.t, l?.text ?? '')
        }}
      />

      <Sheet
        open={sheet === 'changes'}
        onClose={() => {
          markHeard()
          setSheet(null)
        }}
        label="What changed"
      >
        <h2>What changed in v{ver.number}</h2>
        {prevVer && (
          <p className="mono" style={{ fontSize: 12 }}>
            v{prevVer.number} {fmt(prevVer.duration)} → v{ver.number} {fmt(ver.duration)}
          </p>
        )}
        <div className="list">
          {(ver.summary || 'No notes on this version.')
            .split('\n')
            .filter(Boolean)
            .map((s, i) => (
              <div key={i} className="card rise" style={{ animationDelay: `${i * 50}ms`, fontSize: 14, lineHeight: 1.4 }}>
                {s}
              </div>
            ))}
        </div>
        <p>The creator wrote this when they uploaded the cut.</p>
        <button
          className="pill"
          onClick={() => {
            markHeard()
            setSheet(null)
            player.play()
          }}
        >
          Listen to v{ver.number}
        </button>
      </Sheet>

      <Sheet open={sheet === 'name'} onClose={() => setSheet(null)} label="Your name">
        <h2>Before your first note</h2>
        <p>Add your name so the creator knows who the note is from. No account or password.</p>
        <label className="field">
          Your name
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Dana, editor" autoFocus />
        </label>
        <button
          className="pill"
          disabled={!name.trim()}
          onClick={() => {
            listenerName.set(name.trim())
            setSheet('compose')
          }}
        >
          Continue
        </button>
      </Sheet>

      <Sheet open={sheet === 'compose'} onClose={() => setSheet(null)} label="Leave a note">
        <span className="mono muted" style={{ fontSize: 12 }}>
          NOTE AT {fmt(compose?.at ?? 0)} · AS {listenerName.get().toUpperCase()}
        </span>
        {compose?.quote && <span className="serif" style={{ fontSize: 18, lineHeight: 1.35 }}>“{compose.quote}”</span>}
        <label className="field">
          Note
          <textarea className="input mono" rows={3} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="cut this / needs room tone / love this line…" />
        </label>
        <div className="row" style={{ gap: 8 }}>
          <button className="pill soft" style={{ flex: 1 }} onClick={() => setSheet(null)}>
            Cancel
          </button>
          <button className="pill" style={{ flex: 2 }} onClick={send} disabled={!draft.trim()}>
            Send note
          </button>
        </div>
      </Sheet>
      {toast}
    </div>
  )
}
