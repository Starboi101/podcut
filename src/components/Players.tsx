import { useRef } from 'react'
import { animate, ghostAt, parts, reset, takeOver, useDrag } from '../lib/gestures'
import { lineAt } from '../lib/match'
import { clamp, rubber, styleAll } from '../lib/motion'
import type { Line } from '../lib/types'
import type { Player } from '../lib/usePlayer'
import { fmt } from '../lib/util'
import { Icon, PauseIcon, PlayIcon } from './Icon'
import { useClosing } from './Sheet'
import { sizeOf, wordsOf } from '../lib/words'

export function MiniPlayer({ title, player, peaks, onOpen, duration, lines = [] }: { title: string; player: Player; peaks: number[]; onOpen: () => void; duration: number; lines?: Line[] }) {
  const total = player.duration || duration
  const ref = useRef<HTMLDivElement>(null)
  const words = wordsOf(lines[lineAt(lines, player.t)], peaks, total)
  const word = words.find((w) => player.t >= w.start && player.t < w.end) ?? words[0]
  // Swipe the mini player up to open the full one.
  const drag = useDrag({
    axis: 'y',
    onStart: () => styleAll([ref.current], { transition: 'none', animation: 'none' }),
    onMove: (dy) => styleAll([ref.current], { transform: `translateY(${rubber(Math.min(0, dy), 40)}px) scale(${1 + clamp(-dy / 900, 0, 0.05)})` }),
    onEnd: (dy, v) => {
      styleAll([ref.current], { transition: 'transform .45s var(--spring)', transform: '' })
      if (dy < -36 || v < -0.4) onOpen()
    },
  })
  return (
    <div ref={ref} className="mini rise" {...drag}>
      <button onClick={onOpen} aria-label="Open the full player" style={{ flex: 1, minWidth: 0, height: 52, display: 'flex', alignItems: 'center', gap: 12, textAlign: 'left' }}>
        <span className={'mini-word' + (player.playing ? ' live' : '')} aria-hidden="true">
          <span key={word ? word.text + word.start : 'none'}>{word ? word.text.replace(/[.,!?;:"“”]/g, '') : '♪'}</span>
        </span>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0, flex: 1 }}>
          <span className="serif" style={{ fontSize: 15, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}</span>
          <span className="mono" style={{ fontSize: 11, color: '#B9B5AC' }}>
            {fmt(player.t)} / {fmt(total)}
          </span>
        </span>
      </button>
      <button className="play-btn" style={{ width: 48, height: 48 }} onClick={player.toggle} aria-label={player.playing ? 'Pause' : 'Play'}>
        {player.playing ? <PauseIcon /> : <PlayIcon />}
      </button>
    </div>
  )
}

// Seek bar drawn as a squiggle: the played part wiggles while it plays.
function SquiggleSeek({ progress, live, onSeek }: { progress: number; live: boolean; onSeek: (f: number) => void }) {
  const pct = `${Math.max(0, Math.min(1, progress)) * 100}%`
  const seekFrom = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    onSeek(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)))
  }
  return (
    <div
      className="seekbar"
      role="slider"
      aria-label="Seek in the cut"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
      tabIndex={0}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        seekFrom(e)
      }}
      onPointerMove={(e) => e.buttons && seekFrom(e)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') onSeek(Math.min(1, progress + 0.02))
        if (e.key === 'ArrowLeft') onSeek(Math.max(0, progress - 0.02))
      }}
    >
      <span className="seek-rest" style={{ left: pct }} />
      <span className="seek-played" style={{ width: pct }}>
        <svg className={live ? 'live' : ''} width="1200" height="16" viewBox="0 0 1200 16" aria-hidden="true">
          <path d={'M0 8' + ' q6 -7 12 0 t12 0'.repeat(50)} />
        </svg>
      </span>
      <span className="seek-head" style={{ left: pct }} />
    </div>
  )
}

const SPEEDS = [0.8, 1, 1.25, 1.5, 2]

export function FullPlayer({
  open,
  onClose,
  title,
  badge,
  lines,
  player,
  peaks,
  duration,
  onNote,
  up,
}: {
  open: boolean
  onClose: () => void
  title: string
  badge: string
  lines: Line[]
  player: Player
  peaks: number[]
  duration: number
  onNote?: () => void
  // Swipe up to bring another screen forward from behind (the Edit room).
  up?: { label: string; ghost: string; go: () => void }
}) {
  const { shown, closing } = useClosing(open)
  const ref = useRef<HTMLDivElement>(null)
  const els = useRef<ReturnType<typeof parts> | null>(null)
  const H = () => ref.current?.closest('.frame')?.clientHeight ?? 800
  const lift = (p: number) => {
    const e = els.current!
    styleAll([ref.current], { transform: `translateY(${-p * H() * 0.6}px) scale(${1 - 0.06 * p})`, opacity: String(clamp(1 - 1.5 * p, 0, 1)) })
    styleAll([e.page], { transform: `translateY(${14 - 160 * p}px) scale(${0.93 - 0.03 * p})`, opacity: String(clamp(1 - 2.6 * p, 0, 1)) })
    styleAll([e.backdrop], { opacity: String(clamp(1 - 2.6 * p, 0, 1)) })
    ghostAt(e.ghost, p)
  }
  const goUp = () => {
    const e = els.current!
    animate([ref.current, e.page, e.backdrop, e.ghost], 420)
    lift(1)
    styleAll([ref.current], { transform: `translateY(-110%) scale(.9)`, opacity: '0' })
    takeOver(up!.go, 280)
  }
  const drag = useDrag({
    axis: 'y',
    ignore: '.seekbar',
    onStart: () => {
      els.current = parts(ref.current, up?.ghost ?? '')
      const e = els.current
      styleAll([ref.current, e.page, e.backdrop, e.ghost], { transition: 'none', animation: 'none' })
    },
    onMove: (dy) => {
      const e = els.current!
      if (dy >= 0) {
        // Pull down to close.
        styleAll([ref.current], { transform: `translateY(${dy}px)`, opacity: '1' })
        styleAll([e.backdrop], { opacity: String(1 - clamp(dy / 500, 0, 0.8)) })
        styleAll([e.page], { transform: '', opacity: '' })
        ghostAt(e.ghost, 0)
        if (e.ghost) e.ghost.style.display = 'none'
      } else if (e.ghost && up) lift(clamp(-dy / 280, 0, 1))
      else styleAll([ref.current], { transform: `translateY(${rubber(dy, 0) * 0.5}px)` })
    },
    onEnd: (dy, v) => {
      const e = els.current!
      if (dy > 0 && (dy > 130 || v > 0.5)) {
        animate([ref.current], 300)
        styleAll([ref.current], { transform: 'translateY(105%)' })
        setTimeout(() => {
          styleAll([ref.current], { visibility: 'hidden' })
          onClose()
          reset([e.backdrop, e.page])
        }, 220)
        return
      }
      if (dy < 0 && up && e.ghost && (-dy > 280 * 0.4 || v < -0.5)) return goUp()
      const all = [ref.current, e.page, e.backdrop, e.ghost]
      animate(all, 450)
      styleAll([ref.current], { transform: 'none', opacity: '1' })
      styleAll([e.page, e.backdrop], { transform: '', opacity: '' })
      ghostAt(e.ghost, 0)
      reset(all, 460)
    },
  })
  if (!shown) return null
  const total = player.duration || duration
  const k = lineAt(lines, player.t)
  const cur = lines[k]
  const words = wordsOf(cur, peaks, total)
  const go = (dir: -1 | 1) => {
    if (lines.length) {
      const target = dir < 0 ? (cur && player.t - cur.start > 2 ? k : k - 1) : k + 1
      const l = lines[Math.max(0, Math.min(lines.length - 1, target))]
      if (l) player.seek(l.start)
    } else player.seek(player.t + dir * 15)
  }
  return (
    <>
      <button className={'backdrop' + (closing ? ' closing' : '')} aria-label="Close the player" onClick={onClose} />
      <div ref={ref} className={'player' + (closing ? ' closing' : '')} role="dialog" aria-label="Player" {...drag}>
        <button onClick={onClose} aria-label="Close the player" style={{ alignSelf: 'center', width: 64, height: 24, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <span style={{ width: 40, height: 5, borderRadius: 3, background: '#4A4844' }} />
        </button>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, textAlign: 'center' }}>
          <span style={{ fontSize: 15, fontWeight: 600 }}>{title}</span>
          <span className="mono" style={{ fontSize: 11, padding: '3px 8px', borderRadius: 6, background: '#2A2926', color: 'var(--peach)' }}>
            {badge} · {player.rate}×
          </span>
        </div>
        <p key={k} className="spoken" aria-live="polite">
          {words.length ? (
            words.map((w, i) => {
              const size = sizeOf(w, words.length)
              const state = player.t >= w.end ? ' said' : player.t >= w.start ? ' now' : ''
              return (
                <span key={i} className={'sw' + state} style={{ fontSize: size, fontWeight: size > 38 ? 800 : 400, fontStyle: size > 38 ? 'italic' : 'normal', animationDelay: `${i * 35}ms` }}>
                  {w.text}
                </span>
              )
            })
          ) : (
            <span className="sw said" style={{ fontSize: 24, fontStyle: 'italic', color: '#8A867D' }}>
              {lines.length ? '…' : 'No transcript for this cut yet. Paste one and the words will play here.'}
            </span>
          )}
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <SquiggleSeek progress={player.t / (total || 1)} live={player.playing} onSeek={(f) => player.seek(f * total)} />
          <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#B9B5AC' }}>
            <span>{fmt(player.t)}</span>
            <span>-{fmt(total - player.t)}</span>
          </div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <button className="word-btn" onClick={() => go(-1)} aria-label={lines.length ? 'Previous line' : 'Back 15 seconds'}>
            ← {lines.length ? 'line' : '15s'}
          </button>
          <button className="say-btn" onClick={player.toggle}>
            {player.playing ? 'pause' : 'play'}
          </button>
          <button className="word-btn" onClick={() => go(1)} aria-label={lines.length ? 'Next line' : 'Forward 15 seconds'}>
            {lines.length ? 'line' : '15s'} →
          </button>
        </div>
        <div className="row" style={{ justifyContent: 'center', gap: 4 }}>
          {SPEEDS.map((sp) => (
            <button key={sp} onClick={() => player.setRate(sp)} aria-pressed={player.rate === sp} className={'speed' + (player.rate === sp ? ' on' : '')}>
              {sp}×
            </button>
          ))}
        </div>
        {onNote && (
          <button className="pill light" onClick={onNote}>
            <Icon name="note" />
            Leave a note at {fmt(player.t)}
          </button>
        )}
        {up && (
          <button
            className="swipe-hint"
            onClick={() => {
              els.current = parts(ref.current, up.ghost)
              styleAll([els.current.ghost], { transition: 'none' })
              ghostAt(els.current.ghost, 0)
              requestAnimationFrame(() => requestAnimationFrame(goUp))
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 15l6-6 6 6" />
            </svg>
            {up.label}
          </button>
        )}
      </div>
    </>
  )
}
