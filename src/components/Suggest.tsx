// Suggested edits on the rough cut.
//   SuggestMode: a teammate strikes words or moves parts, hears the result, and sends it.
//   SuggestionList: everyone sees what was suggested; the owner and editors play each
//   one, accept or reject it, and save the accepted ones as the next version.

import { useEffect, useMemo, useRef, useState } from 'react'
import { analyse } from '../lib/audio'
import { audioRoom, deleteSuggestion, markNotesSeen, myName, putAudio, saveEpisode, saveSuggestions, saveVersion, useData, useUnseenSuggestions } from '../lib/store'
import {
  cutSpan,
  docFor,
  mixVersion,
  outTime,
  partsOf,
  preview,
  relocate,
  savedBy,
  segLength,
  segmentsFor,
  summaryOf,
  transcriptFor,
  versionWords,
  wordsBetween,
  type Seg,
} from '../lib/suggest'
import type { Episode, Suggestion, Version } from '../lib/types'
import { fmt, haptic, plural, readJSON, saveLocal, uid, when } from '../lib/util'
import { Icon } from './Icon'
import { Sheet } from './Sheet'

type Draft = Omit<Suggestion, 'author' | 'authorId' | 'batch' | 'status' | 'createdAt'>

const draftKey = (epId: string) => `podcut.suggest.${epId}`
const short = (text: string, n = 8) => {
  const w = text.split(/\s+/).filter(Boolean)
  return w.slice(0, n).join(' ') + (w.length > n ? '…' : '')
}

/** A filled play or pause shape. */
function Glyph({ pause, size }: { pause: boolean; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" aria-hidden="true" fill="currentColor">
      {pause ? <path d="M2.5 1.5h2.5v9H2.5zM7 1.5h2.5v9H7z" /> : <path d="M3 1.4l7.5 4.6L3 10.6z" />}
    </svg>
  )
}

// ---- Playing a preview ------------------------------------------------------------

/** Plays an arrangement of a version through the shared preview player. */
function usePreview() {
  const [on, setOn] = useState<string | null>(null) // what's playing
  const [t, setT] = useState(0)
  const stopAt = useRef<number | null>(null)
  useEffect(() => {
    if (!on) return
    const id = setInterval(() => {
      const now = preview.time()
      setT(now)
      if (stopAt.current !== null && now >= stopAt.current) {
        preview.stop()
        setOn(null)
      }
    }, 120)
    return () => clearInterval(id)
  }, [on])
  useEffect(() => () => void preview.stop(), [])
  const play = async (key: string, v: Version, segs: Seg[], from = 0, len?: number) => {
    if (on === key) {
      preview.stop()
      return setOn(null)
    }
    haptic()
    const total = segLength(segs)
    stopAt.current = len ? Math.min(total, from + len) : total
    setOn(key)
    setT(from)
    try {
      await preview.play(docFor(v, segs), Math.max(0, from))
    } catch {
      setOn(null)
    }
  }
  const stop = () => {
    preview.stop()
    setOn(null)
  }
  return { on, t, play, stop }
}

// ---- The teammate's side -------------------------------------------------------------

export function SuggestMode({ ep, ver, onDone, onPreview, flash }: { ep: Episode; ver: Version; onDone: () => void; onPreview: () => void; flash: (m: string) => void }) {
  const d = useData()
  const words = useMemo(() => versionWords(ver), [ver])
  const parts = useMemo(() => partsOf(ver), [ver])
  const [view, setView] = useState<'words' | 'parts'>('words')
  const [drafts, setDraftsState] = useState<Draft[]>(() => readJSON<Draft[]>(draftKey(ep.id), []).filter((x) => x.versionId === ver.id))
  const setDrafts = (next: Draft[]) => {
    setDraftsState(next)
    saveLocal(draftKey(ep.id), JSON.stringify(next))
  }
  const [sel, setSel] = useState<{ a: number; b: number } | null>(null)
  const [moving, setMoving] = useState<number | null>(null) // index into parts
  const [sending, setSending] = useState(false)
  const [busy, setBusy] = useState(false)
  const pv = usePreview()

  const cuts = drafts.filter((x) => x.kind === 'cut')
  const moves = drafts.filter((x) => x.kind === 'move')
  const segs = useMemo(() => segmentsFor(ver.duration, drafts as Suggestion[]), [drafts, ver.duration])
  const cutAt = (w: { s: number; e: number }) => cuts.find((c) => w.s >= c.start - 0.05 && w.e <= c.end + 0.05)

  // Parts in the order they'll play.
  const order = useMemo(() => {
    const moveSegs = segmentsFor(ver.duration, moves as Suggestion[])
    return parts.map((p, i) => ({ p, i, at: outTime(moveSegs, p.start + 0.01) ?? p.start })).sort((x, y) => x.at - y.at)
  }, [parts, moves, ver.duration])

  const tapWord = (i: number) => {
    const w = words[i]!
    const c = cutAt(w)
    if (c) {
      haptic()
      setDrafts(drafts.filter((x) => x !== c))
      return
    }
    haptic()
    // A pasted transcript has no word times: pick the whole line.
    if (w.guess) {
      const lineWords = words.map((x, k) => (x.line === w.line ? k : -1)).filter((k) => k >= 0)
      const a = lineWords[0]!
      const b = lineWords.at(-1)!
      if (!sel) return setSel({ a, b })
      return setSel({ a: Math.min(sel.a, a), b: Math.max(sel.b, b) })
    }
    if (!sel) return setSel({ a: i, b: i })
    if (sel.a === sel.b && sel.a === i) return setSel(null)
    setSel({ a: Math.min(sel.a, i), b: Math.max(sel.b, i) })
  }
  const cut = () => {
    if (!sel) return
    const [start, end] = cutSpan(words, sel.a, sel.b)
    const quote = words
      .slice(sel.a, sel.b + 1)
      .map((w) => w.w)
      .join(' ')
    // Merge with any cut it touches.
    const touching = cuts.filter((c) => c.start <= end + 0.05 && c.end >= start - 0.05)
    const s = Math.min(start, ...touching.map((c) => c.start))
    const e = Math.max(end, ...touching.map((c) => c.end))
    const q = touching.length ? wordsBetween(words, s, e).map((w) => w.w).join(' ') : quote
    setDrafts([...drafts.filter((x) => !touching.includes(x)), { id: uid(), episodeId: ep.id, versionId: ver.id, kind: 'cut', start: s, end: e, quote: q, reason: '' }])
    setSel(null)
  }
  const moveTo = (slot: number) => {
    if (moving === null) return
    const p = parts[moving]!
    const after = order[slot]
    const to = after ? after.p.start : ver.duration
    const toQuote = after ? short(after.p.text, 6).replace(/…$/, '') : ''
    haptic()
    setDrafts([
      ...drafts.filter((x) => !(x.kind === 'move' && Math.abs(x.start - p.start) < 0.01)),
      { id: uid(), episodeId: ep.id, versionId: ver.id, kind: 'move', start: p.start, end: p.end, to, quote: p.text, toQuote, reason: '' },
    ])
    setMoving(null)
  }
  const hear = () => {
    onPreview()
    void pv.play('all', ver, segs)
  }
  const send = async () => {
    if (!drafts.length) return
    setBusy(true)
    const batch = uid()
    const now = Date.now()
    try {
      await saveSuggestions(drafts.map((x, k) => ({ ...x, author: myName(), authorId: d.me.id, batch, status: 'open' as const, createdAt: now + k })))
      setDrafts([])
      setSending(false)
      pv.stop()
      flash(`Sent ${plural(drafts.length, 'suggestion')}. The cut stays as it is until they decide.`)
      onDone()
    } finally {
      setBusy(false)
    }
  }

  const shorter = savedBy(drafts as Suggestion[])
  const lines = ver.transcript
  return (
    <>
      <main className="scroll" style={{ padding: '8px 12px 190px' }}>
        <div className="row between tbar sg-tbar">
          <span className="mono" style={{ fontSize: 12, color: 'var(--accent-ink)' }}>
            SUGGESTING · CUT UNCHANGED
          </span>
          <span className="row" style={{ gap: 6 }}>
            <button className="chip sm" aria-pressed={view === 'parts'} onClick={() => (setView(view === 'parts' ? 'words' : 'parts'), setSel(null), setMoving(null))}>
              Parts
            </button>
            <button
              className="chip sm"
              aria-pressed
              onClick={() => {
                pv.stop()
                onDone()
              }}
            >
              Done
            </button>
          </span>
        </div>

        {view === 'words' && (
          <div className="rise" style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: '10px 8px 0' }}>
            <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
              Tap the first word and the last word, then Cut. Tap a struck word to bring it back.
            </p>
            {lines.map((l, li) => {
              if (l.overlap) return null
              const mine = words.map((w, k) => ({ w, k })).filter((x) => x.w.line === li)
              return (
                <div key={li}>
                  <div className="mono muted" style={{ fontSize: 12, fontWeight: 600, letterSpacing: '0.04em' }}>
                    {l.speaker} <span style={{ fontWeight: 400 }}>{fmt(l.start)}</span>
                  </div>
                  <div className="sg-words">
                    {mine.map(({ w, k }) => {
                      const struck = !!cutAt(w)
                      const on = !!sel && k >= sel.a && k <= sel.b
                      return (
                        <button key={k} className={'sg-w' + (struck ? ' cut' : '') + (on ? ' sel' : '')} aria-pressed={on} onClick={() => tapWord(k)}>
                          {w.w}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {view === 'parts' && (
          <div className="rise" style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '10px 4px 0' }}>
            <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
              {moving === null ? 'Tap a part to move it.' : 'Now tap where it should go.'}
            </p>
            {order.map((o, slot) => {
              const moved = moves.some((m) => Math.abs(m.start - o.p.start) < 0.01)
              const showSlot = moving !== null && moving !== o.i && order[slot - 1]?.i !== moving
              return (
                <div key={o.i} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {showSlot && (
                    <button className="sg-slot" onClick={() => moveTo(slot)}>
                      Move here
                    </button>
                  )}
                  <button className={'sg-part' + (moving === o.i ? ' on' : '')} onClick={() => (haptic(), setMoving(moving === o.i ? null : o.i))}>
                    <span className="mono muted" style={{ fontSize: 12, width: 36, flexShrink: 0 }}>
                      {fmt(o.p.start)}
                    </span>
                    <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, textAlign: 'left' }}>
                      <span style={{ fontSize: 12, fontWeight: 600 }}>
                        {o.p.speaker || 'Voice'}
                        {moved && <span style={{ color: 'var(--accent-ink)' }}> · moved</span>}
                      </span>
                      <span className="muted" style={{ fontSize: 13, lineHeight: 1.35 }}>
                        {short(o.p.text, 12)}
                      </span>
                    </span>
                  </button>
                </div>
              )
            })}
            {moving !== null && order.at(-1)?.i !== moving && (
              <button className="sg-slot" onClick={() => moveTo(order.length)}>
                Move to the end
              </button>
            )}
          </div>
        )}
      </main>

      <div className="sg-bar rise">
        {sel ? (
          <>
            <span className="mono muted" style={{ flex: 1, fontSize: 12, paddingLeft: 6 }}>
              {plural(sel.b - sel.a + 1, 'word')} · {fmt(cutSpan(words, sel.a, sel.b)[1] - cutSpan(words, sel.a, sel.b)[0])}
            </span>
            <button className="chip sm" onClick={() => setSel(null)}>
              Clear
            </button>
            <button className="chip sm sg-red" onClick={cut}>
              Cut
            </button>
          </>
        ) : drafts.length ? (
          <>
            <button className="sg-play" aria-label={pv.on === 'all' ? 'Stop' : 'Hear your suggestion'} onClick={hear}>
              <Glyph pause={pv.on === 'all'} size={14} />
            </button>
            <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontSize: 13, fontWeight: 600 }}>{[cuts.length ? plural(cuts.length, 'cut') : '', moves.length ? plural(moves.length, 'move') : ''].filter(Boolean).join(' · ')}</span>
              <span className="mono muted" style={{ fontSize: 12 }}>
                {pv.on === 'all' ? `${fmt(pv.t)} / ${fmt(segLength(segs))}` : shorter > 0.5 ? `${fmt(shorter)} shorter` : 'same length'}
              </span>
            </span>
            <button className="chip sm sg-red" onClick={() => (pv.stop(), setSending(true))}>
              Send
            </button>
          </>
        ) : (
          <span className="muted" style={{ fontSize: 12.5, padding: '0 8px' }}>
            Nothing suggested yet.
          </span>
        )}
      </div>

      <Sheet open={sending} onClose={() => setSending(false)} label="Send suggestions">
        <h2>Send suggestions</h2>
        <p className="mono" style={{ fontSize: 12 }}>
          {plural(drafts.length, 'change')}
          {shorter > 0.5 ? ` · ${fmt(shorter)} shorter` : ''}
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {drafts.map((x) => (
            <div key={x.id} className="sg-card">
              <div className="row between mono" style={{ fontSize: 12 }}>
                <span style={{ color: 'var(--accent-ink)' }}>{x.kind === 'cut' ? `CUT · ${fmt(x.start)}` : `MOVE · ${fmt(x.start)} TO ${x.to !== undefined && x.to >= ver.duration - 0.05 ? 'THE END' : fmt(x.to ?? 0)}`}</span>
                <button className="muted" aria-label="Remove this change" onClick={() => setDrafts(drafts.filter((y) => y.id !== x.id))} style={{ minHeight: 28, minWidth: 28 }}>
                  <Icon name="close" size={13} />
                </button>
              </div>
              <div className={x.kind === 'cut' ? 'sg-struck' : ''} style={{ fontSize: 14, lineHeight: 1.4 }}>
                {x.kind === 'cut' ? short(x.quote, 14) : `“${short(x.quote, 10)}” moves ${x.toQuote ? `before “${x.toQuote}”` : 'to the end'}`}
              </div>
              <label className="row" style={{ gap: 8, fontSize: 13 }}>
                <span className="muted">Why</span>
                <input className="input" value={x.reason} placeholder="optional" maxLength={200} onChange={(e) => setDrafts(drafts.map((y) => (y.id === x.id ? { ...y, reason: e.target.value } : y)))} style={{ minHeight: 36, padding: '6px 10px', background: '#fff' }} />
              </label>
            </div>
          ))}
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button className="pill soft" style={{ flex: 1 }} onClick={() => setSending(false)}>
            Keep working
          </button>
          <button className="pill accent" style={{ flex: 1.4 }} onClick={() => void send()} disabled={busy || !drafts.length}>
            {busy ? 'Sending' : 'Send suggestions'}
          </button>
        </div>
        <p className="muted" style={{ textAlign: 'center', fontSize: 12 }}>
          They hear each one and decide. Nothing changes until then.
        </p>
      </Sheet>
    </>
  )
}

// ---- Everyone's view, and the owner's decisions -------------------------------------------

interface Shown {
  s: Suggestion // as saved
  here: Suggestion | null // its times on the version being viewed (null = its words are gone)
}

function useSuggestions(epId: string, ver: Version | undefined, versions: Version[]) {
  const d = useData()
  return useMemo<Shown[]>(() => {
    if (!ver) return []
    return d.suggestions
      .filter((s) => s.episodeId === epId)
      .map((s) => ({ s, here: s.status === 'applied' || s.status === 'rejected' ? s : relocate(s, versions.find((v) => v.id === s.versionId), ver) }))
      .sort((a, b) => (a.here?.start ?? 1e9) - (b.here?.start ?? 1e9) || a.s.createdAt - b.s.createdAt)
  }, [d.suggestions, epId, ver, versions])
}

export function SuggestionList({ ep, ver, latest, versions, canDecide, flash }: { ep: Episode; ver: Version; latest: Version; versions: Version[]; canDecide: boolean; flash: (m: string) => void }) {
  const d = useData()
  const all = useSuggestions(ep.id, ver, versions)
  const [showDone, setShowDone] = useState(false)
  const [before, setBefore] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)
  const pv = usePreview()
  const unseen = useUnseenSuggestions().filter((s) => s.episodeId === ep.id)
  const [fresh] = useState(() => new Set(unseen.map((s) => s.id)))
  useEffect(() => {
    if (!unseen.length) return
    const t = setTimeout(() => markNotesSeen(unseen.map((s) => s.id)), 1500)
    return () => clearTimeout(t)
  }, [unseen.length]) // eslint-disable-line react-hooks/exhaustive-deps

  const live = all.filter((x) => x.s.status === 'open' || x.s.status === 'accepted')
  const done = all.filter((x) => x.s.status === 'applied' || x.s.status === 'rejected')
  const accepted = live.filter((x) => x.s.status === 'accepted' && x.here)
  const isLatest = ver.id === latest.id
  const openBy = new Map<string, Shown[]>()
  for (const x of live) if (x.s.status === 'open' && x.here) openBy.set(x.s.author, [...(openBy.get(x.s.author) ?? []), x])

  const decide = async (list: Suggestion[], status: Suggestion['status']) => {
    haptic()
    await saveSuggestions(list.map((s) => ({ ...s, status, decidedBy: myName() })))
  }

  const play = (x: Shown) => {
    if (!x.here) return
    const h = x.here
    const orig = before.has(x.s.id)
    if (orig) {
      const segs: Seg[] = [[0, ver.duration]]
      const from = Math.max(0, h.start - 3)
      return void pv.play(x.s.id, ver, segs, from, (h.kind === 'cut' ? h.end - h.start : h.end - h.start) + 6)
    }
    const segs = segmentsFor(ver.duration, [h])
    const at = h.kind === 'cut' ? (outTime(segs, Math.max(0, h.start - 0.06)) ?? 0) : (outTime(segs, h.start + 0.01) ?? 0)
    void pv.play(x.s.id, ver, segs, Math.max(0, at - 3), h.kind === 'cut' ? 7 : h.end - h.start + 6)
  }

  const save = async () => {
    if (!accepted.length || !isLatest) return
    const list = accepted.map((x) => x.here!)
    const segs = segmentsFor(latest.duration, list)
    const full = audioRoom(segLength(segs))
    if (full) return flash(full)
    pv.stop()
    setSaving(true)
    try {
      const { blob, duration } = await mixVersion(latest, segs)
      const audioKey = await putAudio(blob)
      const { peaks } = await analyse(blob)
      const n = latest.number + 1
      const v: Version = {
        id: uid(),
        episodeId: ep.id,
        number: n,
        summary: summaryOf(list),
        fileName: `${ep.title.replace(/[^\w -]/g, '').slice(0, 40)}_v${n}.wav`,
        audioKey,
        mime: 'audio/wav',
        duration,
        peaks,
        transcript: transcriptFor(latest, segs),
        transcriptStatus: latest.transcript.length ? 'done' : 'none',
        ...(latest.transcriptSource ? { transcriptSource: latest.transcriptSource } : {}),
        createdAt: Date.now(),
      }
      await saveVersion(v)
      await saveEpisode({ ...ep, liveVersionId: v.id })
      await saveSuggestions(accepted.map((x) => ({ ...x.s, status: 'applied' as const, savedIn: v.id })))
      flash(`Saved as v${n}.`)
    } catch {
      flash('That didn’t save. Try again.')
    } finally {
      setSaving(false)
    }
  }

  const card = (x: Shown, k: number) => {
    const s = x.here ?? x.s
    const mine = x.s.authorId === d.me.id
    const label = s.kind === 'cut' ? `CUT · ${fmt(s.start)}` : `MOVE · ${fmt(s.start)} TO ${s.to !== undefined && s.to >= ver.duration - 0.05 ? 'THE END' : fmt(s.to ?? 0)}`
    const status = x.s.status
    const gone = !x.here && (status === 'open' || status === 'accepted')
    const savedV = x.s.savedIn ? versions.find((v) => v.id === x.s.savedIn) : undefined
    return (
      <article key={x.s.id} className={'sg-card' + (fresh.has(x.s.id) && status === 'open' ? ' fresh' : '')} style={{ animation: `rc-rise .45s var(--spring) ${k * 50}ms both` }}>
        <div className="row between mono" style={{ fontSize: 12 }}>
          <span style={{ color: 'var(--accent-ink)' }}>
            {label}
            {fresh.has(x.s.id) && status === 'open' ? ' · NEW' : ''}
          </span>
          <span style={{ color: status === 'accepted' || status === 'applied' ? '#2F7A52' : 'var(--muted)' }}>
            {status === 'open' ? (s.kind === 'cut' ? `−${fmt(s.end - s.start)}` : '') : status === 'accepted' ? 'ACCEPTED' : status === 'applied' ? `IN V${savedV?.number ?? ''}` : 'REJECTED'}
          </span>
        </div>
        <div style={{ fontSize: 12.5, fontWeight: 600 }}>
          {mine ? 'You' : x.s.author} <span className="muted" style={{ fontWeight: 400 }}>· {when(x.s.createdAt)}</span>
        </div>
        <div className={s.kind === 'cut' ? 'sg-struck' : ''} style={{ fontSize: 14, lineHeight: 1.4 }}>
          {s.kind === 'cut' ? short(s.quote, 18) : `“${short(s.quote, 10)}” moves ${s.toQuote ? `before “${s.toQuote}”` : 'to the end'}`}
        </div>
        {x.s.reason && (
          <div className="muted" style={{ fontSize: 13, fontStyle: 'italic' }}>
            “{x.s.reason}”
          </div>
        )}
        {gone && (
          <div style={{ fontSize: 12, padding: '4px 8px', borderRadius: 8, background: '#F7EBCF', color: '#6E4700', alignSelf: 'flex-start' }}>
            These words changed in v{ver.number}, so it can’t be heard here.
          </div>
        )}
        {(status === 'open' || status === 'accepted') && (
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            {x.here && (
              <>
                <button className="sg-play sm" aria-label={pv.on === x.s.id ? 'Stop' : 'Play this change'} onClick={() => play(x)}>
                  <Glyph pause={pv.on === x.s.id} size={12} />
                </button>
                <span className="sg-seg" role="group" aria-label="Hear it">
                  <button aria-pressed={!before.has(x.s.id)} onClick={() => setBefore((b) => new Set([...b].filter((i) => i !== x.s.id)))}>
                    After
                  </button>
                  <button aria-pressed={before.has(x.s.id)} onClick={() => setBefore((b) => new Set([...b, x.s.id]))}>
                    Before
                  </button>
                </span>
              </>
            )}
            <span style={{ flex: 1 }} />
            {canDecide && status === 'open' && (
              <>
                <button className="chip sm" onClick={() => void decide([x.s], 'rejected')}>
                  Reject
                </button>
                {x.here && (
                  <button className="chip sm" aria-pressed onClick={() => void decide([x.s], 'accepted')}>
                    Accept
                  </button>
                )}
              </>
            )}
            {canDecide && status === 'accepted' && (
              <button className="chip sm" onClick={() => void decide([x.s], 'open')}>
                Undo
              </button>
            )}
            {!canDecide && mine && status === 'open' && (
              <button className="chip sm" onClick={() => void deleteSuggestion(x.s.id)}>
                Take back
              </button>
            )}
          </div>
        )}
      </article>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {live.length === 0 && <p className="empty">{canDecide ? 'No suggestions waiting. When a teammate suggests a cut, it shows up here.' : 'Nothing suggested yet. Tap Suggest on the transcript to strike words or move parts.'}</p>}
      {canDecide &&
        [...openBy].map(([who, list]) =>
          list.length > 1 ? (
            <div key={who} className="row between" style={{ fontSize: 13 }}>
              <span>
                <b>{who}</b> · {plural(list.length, 'change')}
              </span>
              <button style={{ color: 'var(--accent-ink)', fontWeight: 600, minHeight: 32 }} onClick={() => void decide(list.map((x) => x.s), 'accepted')}>
                Accept all
              </button>
            </div>
          ) : null,
        )}
      {live.map(card)}
      {done.length > 0 && (
        <button className="chip sm" style={{ alignSelf: 'flex-start' }} aria-pressed={showDone} onClick={() => setShowDone(!showDone)}>
          {showDone ? 'Hide' : 'Show'} decided {done.length}
        </button>
      )}
      {showDone && done.map(card)}
      {canDecide && accepted.length > 0 && (
        <div className="sg-bar dark rise">
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column', paddingLeft: 10 }}>
            <span style={{ fontSize: 14, fontWeight: 600 }}>{accepted.length} accepted</span>
            <span className="mono" style={{ fontSize: 12, opacity: 0.7 }}>
              {isLatest ? `${savedBy(accepted.map((x) => x.here!)) > 0.5 ? `${fmt(savedBy(accepted.map((x) => x.here!)))} shorter` : 'same length'}` : `Open v${latest.number} to save`}
            </span>
          </span>
          <button className="chip sm sg-red" disabled={saving || !isLatest} onClick={() => void save()}>
            {saving ? 'Saving' : `Save as v${latest.number + 1}`}
          </button>
        </div>
      )}
    </div>
  )
}
