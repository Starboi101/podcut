import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import type { Recording } from '../lib/audio'
import { Beats, canFollowVoice, canHearWords, listen, type Ears } from '../lib/follow'
import { getPrefs, setPref, usePrefs } from '../lib/prefs'
import { advance, cleanScript, parseScript, type Script } from '../lib/script'
import { fmt, haptic } from '../lib/util'
import { Icon, PauseIcon } from './Icon'
import { Sheet } from './Sheet'

export type Phase = 'ready' | 'live' | 'paused' | 'saving' | 'review'

// What the recorder needs after the take: the script and when each word was reached.
export type ReadThrough = { script: Script; stamps: (number | undefined)[] }

const SIZES = [20, 26, 32, 40]
const PACES: [number, string][] = [
  [120, 'Slow'],
  [150, 'Easy'],
  [180, 'Quick'],
]

// The script on screen while recording, lighting up word by word as it is
// read. It follows the voice where the browser can listen, and otherwise moves
// at a steady pace. Tap any word to carry on from there.
export function Prompter({
  text,
  phase,
  secs,
  rec,
  out,
  onStart,
  onPause,
  onResume,
  onFinish,
  onEdit,
  onClose,
  err,
}: {
  text: string
  phase: Phase
  secs: number
  rec: MutableRefObject<Recording | null>
  out: MutableRefObject<ReadThrough | null>
  onStart: () => void
  onPause: () => void
  onResume: () => void
  onFinish: () => void
  onEdit: () => void
  onClose: () => void
  err: string
}) {
  const prefs = usePrefs()
  const script = useMemo(() => parseScript(text), [text])
  const [pos, setPos] = useState(0)
  const posRef = useRef(0)
  const stamps = useRef<(number | undefined)[]>([])
  const [lost, setLost] = useState(false)
  const [aa, setAa] = useState(false)
  const voice = prefs.scriptFollow === 'voice' && canFollowVoice()
  const live = phase === 'live'

  // A new script starts from the top.
  useEffect(() => {
    posRef.current = 0
    setPos(0)
    stamps.current = new Array(script.words.length).fill(undefined)
    out.current = { script, stamps: stamps.current }
  }, [script, out])

  const moveTo = (np: number, stamp: boolean, lag = 0) => {
    np = Math.max(0, Math.min(script.words.length, np))
    const from = posRef.current
    if (np === from) return
    const r = rec.current
    if (stamp && r && np > from) {
      const at = Math.max(0, r.elapsed() - lag)
      // Small steps stamp every word; a jump only stamps where it landed, and
      // the words in between get times spread between their neighbours later.
      if (np - from <= 4) for (let i = from; i < np; i++) stamps.current[i] ??= at
      else stamps.current[np - 1] ??= at
    }
    posRef.current = np
    setPos(np)
  }

  // Following the reader while the take is live.
  useEffect(() => {
    if (!live || !script.words.length) return
    let ears: Ears | null = null
    let lastHeard = 0
    let lastMove = performance.now()
    let loudUnheard = 0 // ticks of a loud voice with nothing heard
    let credit = 0
    let lastTick = performance.now()
    // Following by sound: beats of the voice move the words on, a syllable at a time.
    let bySound = false
    let beats = 0
    let soundId = 0
    const followSound = () => {
      if (bySound) return
      bySound = true
      const b = new Beats()
      soundId = window.setInterval(() => {
        const r = rec.current
        if (!r) return
        beats += b.feed(r.level(), performance.now())
        let w = script.words[posRef.current]
        while (w && beats >= w.syl) {
          beats -= w.syl
          moveTo(posRef.current + 1, true, 0.15)
          w = script.words[posRef.current]
        }
      }, 25)
    }
    // Words couldn't be heard: follow the sound of the voice instead, quietly.
    const fallBack = () => {
      ears?.stop()
      ears = null
      setLost(false)
      followSound()
    }
    if (voice && !canHearWords()) followSound()
    else if (voice) {
      ears = listen({
        heard: (words) => {
          lastHeard = performance.now()
          loudUnheard = 0
          const np = advance(script.keys, posRef.current, words)
          if (np !== posRef.current) {
            lastMove = performance.now()
            setLost(false)
            moveTo(np, true, 0.35)
          }
        },
        failed: () => fallBack(),
      })
      if (!ears) fallBack()
    }
    const id = setInterval(() => {
      const now = performance.now()
      const dt = (now - lastTick) / 1000
      lastTick = now
      const r = rec.current
      if (!r) return
      if (ears) {
        // The phone gave the mic to the listener: stop listening so the take keeps its sound.
        if (r.muted()) return fallBack()
        if (r.level() > 0.18 && now - lastHeard > 3000) loudUnheard++
        if (loudUnheard > 50) return fallBack()
        // Words are coming in but none of them are in the script nearby.
        setLost(now - lastHeard < 2000 && now - lastMove > 9000)
        return
      }
      if (bySound) return
      const p = getPrefs()
      credit += (dt * p.scriptWpm) / 60
      const w = script.words[posRef.current]
      if (!w) return
      const cost = 1 + (w.stop === 2 ? 1.4 : w.stop === 1 ? 0.5 : 0)
      if (credit >= cost) {
        credit -= cost
        moveTo(posRef.current + 1, true)
      }
    }, 100)
    return () => {
      clearInterval(id)
      clearInterval(soundId)
      ears?.stop()
      setLost(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, voice, script])

  const place = (i: number) => {
    if (phase === 'saving') return
    haptic()
    setLost(false)
    moveTo(i, false)
  }

  const recording = phase === 'live' || phase === 'paused' || phase === 'saving'
  const mode = voice ? 'FOLLOWS YOUR VOICE' : 'STEADY PACE'
  const done = script.words.length > 0 && pos >= script.words.length

  return (
    <div className="prompter" role="dialog" aria-label="Read from your script">
      <header className="pr-top">
        <button className="icon-btn" aria-label="Close the script" onClick={onClose} style={{ visibility: recording ? 'hidden' : 'visible' }}>
          <Icon name="close" />
        </button>
        <span className="pr-status mono" aria-live="off">
          {recording ? (
            <>
              <span className={'rec-cut-led' + (live ? ' on' : '')} aria-hidden="true" />
              <span style={{ color: live ? 'var(--accent-ink)' : 'var(--muted)' }}>{fmt(secs)}</span>
              <span className="pr-dim">· {live ? (voice ? 'VOICE' : 'PACE') : phase === 'paused' ? 'PAUSED' : 'SAVING'}</span>
            </>
          ) : (
            <span className="pr-dim">{mode}</span>
          )}
        </span>
        <span className="row" style={{ gap: 6 }}>
          {!recording && (
            <button className="chip sm" onClick={onEdit}>
              Edit
            </button>
          )}
          <button className="chip sm pr-aa" onClick={() => setAa(true)} aria-label="Text size and pace">
            <span style={{ fontSize: 12 }}>A</span>
            <span style={{ fontSize: 15 }}>a</span>
          </button>
        </span>
      </header>

      <ScriptText script={script} pos={pos} size={prefs.scriptSize} onPlace={place} />

      <div className="pr-note" aria-live="polite">
        {err ? (
          <span style={{ color: 'var(--accent-ink)' }}>{err}</span>
        ) : lost ? (
          'Lost your place? Tap the word you’re on.'
        ) : done && live ? (
          'That’s the end of the script. Finish when you’re ready.'
        ) : phase === 'ready' ? (
          pos > 0 ? 'You’ll start from the lit word. Tap another to change it.' : 'Tap any word to start from there.'
        ) : (
          ''
        )}
      </div>

      <footer className="pr-bottom">
        <span className="pr-side">
          {recording &&
            (live ? (
              <button className="pr-round" onClick={onPause} aria-label="Pause">
                <PauseIcon size={16} />
              </button>
            ) : (
              <button className="pr-round" onClick={onResume} disabled={phase === 'saving'} aria-label="Resume">
                <span aria-hidden="true" style={{ width: 12, height: 12, borderRadius: 6, background: 'var(--accent)' }} />
              </button>
            ))}
        </span>
        {phase === 'ready' ? (
          <button className="pr-rec" onClick={onStart} aria-label="Start recording">
            <span className="pr-rec-dot" aria-hidden="true" />
          </button>
        ) : (
          <button className={'pr-rec on' + (live ? ' live' : '')} onClick={onFinish} disabled={phase === 'saving'} aria-label="Finish the take">
            <span className="pr-rec-stop" aria-hidden="true" />
          </button>
        )}
        <span className="pr-side" />
      </footer>

      <Sheet open={aa} onClose={() => setAa(false)} label="Text size and pace">
        <span className="eyebrow" style={{ marginTop: 4 }}>
          Reading
        </span>
        <div className="pr-set">
          <span className="pr-set-label">Text size</span>
          <div className="row" style={{ gap: 6 }}>
            {SIZES.map((s, i) => (
              <button key={s} className="chip sm" aria-pressed={prefs.scriptSize === s} onClick={() => setPref('scriptSize', s)} aria-label={['Small', 'Medium', 'Large', 'Extra large'][i]} style={{ minWidth: 40 }}>
                <span style={{ fontSize: 12 + i * 2.5, fontFamily: 'var(--serif)' }}>A</span>
              </button>
            ))}
          </div>
        </div>
        <div className="pr-set">
          <span className="pr-set-label">Words move</span>
          <div className="row" style={{ gap: 6 }}>
            <button className="chip sm" aria-pressed={voice} disabled={!canFollowVoice()} onClick={() => setPref('scriptFollow', 'voice')}>
              With my voice
            </button>
            <button className="chip sm" aria-pressed={prefs.scriptFollow === 'pace'} onClick={() => setPref('scriptFollow', 'pace')}>
              Steady pace
            </button>
          </div>
        </div>
        <div className="pr-set">
          <span className="pr-set-label">Pace</span>
          <div className="row" style={{ gap: 6 }}>
            {PACES.map(([w, label]) => (
              <button key={w} className="chip sm" aria-pressed={prefs.scriptWpm === w} onClick={() => setPref('scriptWpm', w)}>
                {label} <span className="mono" style={{ opacity: 0.6, fontSize: 12, marginLeft: 4 }}>{w}</span>
              </button>
            ))}
          </div>
        </div>
        <p className="muted" style={{ margin: 0, fontSize: 12, lineHeight: 1.5 }}>
          {canFollowVoice()
            ? canHearWords()
              ? 'The words follow what you say. If the words can’t be heard, they follow the sound of your voice instead and wait when you pause. All free.'
              : 'The words follow the sound of your voice, a syllable at a time, and wait when you pause. If they drift, tap the word you’re on. All free, and nothing leaves your phone.'
            : 'This browser can’t follow your voice, so the words move at your pace. Pause whenever you like.'}
        </p>
      </Sheet>
    </div>
  )
}

// The words themselves. Drawn once per script; reading only flips classes,
// so a long essay stays smooth on a phone.
function ScriptText({ script, pos, size, onPlace }: { script: Script; pos: number; size: number; onPlace: (i: number) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const shown = useRef(0)
  const touched = useRef(0)
  const lineTop = useRef(-1)

  const paras = useMemo(() => {
    const out: { label?: string; words: number[] }[] = []
    script.words.forEach((w, i) => {
      if (!out.length || w.para !== script.words[i - 1]!.para) out.push({ words: [] })
      const p = out[out.length - 1]!
      if (w.label && !p.words.length) p.label = w.label
      p.words.push(i)
    })
    return out
  }, [script])

  useEffect(() => {
    shown.current = 0
    lineTop.current = -1
  }, [script])

  useEffect(() => {
    const el = box.current
    if (!el) return
    const spans = el.querySelectorAll<HTMLElement>('[data-i]')
    const prev = shown.current
    for (let i = Math.min(prev, pos); i < Math.max(prev, pos); i++) spans[i]?.classList.toggle('read', i < pos)
    spans[prev]?.classList.remove('now')
    const cur = spans[Math.min(pos, spans.length - 1)]
    if (pos < spans.length) cur?.classList.add('now')
    shown.current = pos
    // Keep the line being read about a third of the way down, unless the reader is scrolling.
    if (!cur || performance.now() - touched.current < 2500) return
    if (cur.offsetTop === lineTop.current) return
    lineTop.current = cur.offsetTop
    const top = Math.max(0, cur.offsetTop - el.clientHeight * 0.3)
    el.scrollTo({ top, behavior: getPrefs().still ? 'auto' : 'smooth' })
  }, [pos, paras])

  // Text size changes move every line, so look again.
  useEffect(() => {
    lineTop.current = -1
  }, [size])

  return (
    <div
      ref={box}
      className="pr-text serif"
      style={{ fontSize: size }}
      onTouchMove={() => (touched.current = performance.now())}
      onWheel={() => (touched.current = performance.now())}
      onClick={(e) => {
        const i = (e.target as HTMLElement).dataset?.i
        if (i != null) onPlace(+i)
      }}
    >
      {paras.map((p, n) => (
        <p key={n}>
          {p.label && <span className="pr-label mono">{p.label}</span>}
          {p.words.map((i) => (
            <span key={i} data-i={i} className="pr-w">
              {script.words[i]!.w}{' '}
            </span>
          ))}
        </p>
      ))}
      {!script.words.length && <p className="muted">Your script is empty.</p>}
    </div>
  )
}

// Typing, pasting or opening the script.
export function ScriptEditor({ text, onChange, onDone, onClose }: { text: string; onChange: (t: string) => void; onDone: () => void; onClose: () => void }) {
  const file = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState('')
  const words = text.split(/\s+/).filter(Boolean).length
  const pace = getPrefs().scriptWpm
  return (
    <div className="prompter" role="dialog" aria-label="Your script">
      <header className="pr-top">
        <button className="icon-btn" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
        <span style={{ fontSize: 14, fontWeight: 600 }}>Your script</span>
        <button className="chip sm" onClick={() => file.current?.click()}>
          Open a file
        </button>
      </header>
      <input
        ref={file}
        type="file"
        accept=".txt,.md,.markdown,.text,text/plain,text/markdown"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          if (f.size > 2 * 1024 * 1024) return setMsg('That file is too big for a script. Try a plain text file under 2 MB.')
          const raw = await f.text()
          const t = /\.(md|markdown)$/i.test(f.name) || f.type.includes('markdown') ? cleanScript(raw) : raw.replace(/\r\n?/g, '\n').trim()
          setMsg('')
          onChange(t)
        }}
      />
      <textarea
        className="pr-edit serif"
        value={text}
        autoFocus={!text}
        onChange={(e) => onChange(e.target.value)}
        placeholder={'Type or paste what you’ll read.\n\nStart a paragraph with a name and a colon, like HOST:, to mark who reads it.'}
        aria-label="Script text"
      />
      <div className="pr-note">{msg ? <span style={{ color: 'var(--accent-ink)' }}>{msg}</span> : words ? `${words} words · about ${fmt((words / pace) * 60)} to read` : 'Plain text or Markdown files work.'}</div>
      <footer className="pr-bottom" style={{ paddingTop: 4 }}>
        <button className="pill" style={{ flex: 1 }} disabled={!words} onClick={onDone}>
          Read it
        </button>
      </footer>
    </div>
  )
}
