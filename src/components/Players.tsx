import { useRef } from 'react'
import { animate, ghostAt, parts, reset, takeOver, useDrag } from '../lib/gestures'
import { lineAt } from '../lib/match'
import { clamp, rubber, styleAll } from '../lib/motion'
import type { Line } from '../lib/types'
import type { Player } from '../lib/usePlayer'
import { fmt } from '../lib/util'
import { Icon, PauseIcon, PlayIcon } from './Icon'
import { useClosing } from './Sheet'
import { Wave } from './Wave'

export function MiniPlayer({ title, player, peaks, onOpen, duration }: { title: string; player: Player; peaks: number[]; onOpen: () => void; duration: number }) {
  const total = player.duration || duration
  const ref = useRef<HTMLDivElement>(null)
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
      <button onClick={onOpen} aria-label="Open the full player" style={{ flex: 1, minWidth: 0, height: 52, display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left' }}>
        <span aria-hidden="true" style={{ width: 42, height: 42, flexShrink: 0, borderRadius: 10, background: '#2A2926', position: 'relative', overflow: 'hidden' }}>
          <span style={{ position: 'absolute', width: 52, height: 52, left: -14, top: 14, borderRadius: 26, background: '#B4441A', transform: player.playing ? 'rotate(-8deg) scale(1.08)' : 'none', transition: 'transform .6s var(--spring)' }} />
          <span style={{ position: 'absolute', width: 26, height: 26, left: 20, top: -6, borderRadius: 13, border: '5px solid #E9C9A8', boxSizing: 'border-box' }} />
        </span>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1 }}>
          <span style={{ fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}</span>
          <span className="mono" style={{ fontSize: 11, color: '#B9B5AC' }}>
            {fmt(player.t)} / {fmt(total)}
          </span>
        </span>
        <span style={{ width: 72, flexShrink: 0 }}>
          <Wave peaks={peaks} bars={16} height={26} progress={player.t / (total || 1)} off="#4A4844" live={player.playing} />
        </span>
      </button>
      <button className="play-btn" style={{ width: 44, height: 44 }} onClick={player.toggle} aria-label={player.playing ? 'Pause' : 'Play'}>
        {player.playing ? <PauseIcon /> : <PlayIcon />}
      </button>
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
    ignore: '.wave',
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
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 6px', minHeight: 0, overflow: 'hidden' }}>
          <p key={k} className="serif" style={{ margin: 0, fontSize: 22, lineHeight: 1.35, textAlign: 'center', animation: 'rc-rise .5s var(--spring)' }}>
            {cur ? cur.text : lines.length ? '…' : <span style={{ color: '#6B6860' }}>No transcript for this cut yet.</span>}
          </p>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <Wave peaks={peaks} bars={56} height={64} progress={player.t / (total || 1)} live={player.playing} head onSeek={(f) => player.seek(f * total)} label="Seek in the cut" />
          <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#B9B5AC' }}>
            <span>{fmt(player.t)}</span>
            <span>-{fmt(total - player.t)}</span>
          </div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 36 }}>
          <button onClick={() => go(-1)} aria-label={lines.length ? 'Previous line' : 'Back 15 seconds'} style={{ width: 48, height: 48, borderRadius: 24, background: '#2A2926', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M11 6v12L3 12zM20 6v12l-8-6z" />
            </svg>
          </button>
          <button className="play-btn" style={{ width: 72, height: 72 }} onClick={player.toggle} aria-label={player.playing ? 'Pause' : 'Play'}>
            {player.playing ? <PauseIcon size={26} /> : <PlayIcon size={26} />}
          </button>
          <button onClick={() => go(1)} aria-label={lines.length ? 'Next line' : 'Forward 15 seconds'} style={{ width: 48, height: 48, borderRadius: 24, background: '#2A2926', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M13 6v12l8-6zM4 6v12l8-6z" />
            </svg>
          </button>
        </div>
        <div className="row" style={{ justifyContent: 'center', gap: 6 }}>
          {SPEEDS.map((s) => (
            <button key={s} onClick={() => player.setRate(s)} aria-pressed={player.rate === s} className="mono" style={{ height: 32, padding: '0 10px', borderRadius: 16, fontSize: 12, background: player.rate === s ? 'var(--peach)' : '#2A2926', color: player.rate === s ? 'var(--dark)' : '#FAFAF8' }}>
              {s}×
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
