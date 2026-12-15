import { useEffect, useMemo, useRef, useState } from 'react'
import { getPrefs } from '../lib/prefs'
import { Cover } from './Cover'
import { animate, ghostAt, parts, reset, takeOver, useDrag } from '../lib/gestures'
import { lineAt } from '../lib/match'
import { clamp, rubber, styleAll } from '../lib/motion'
import type { Line } from '../lib/types'
import type { Player } from '../lib/usePlayer'
import { fmt } from '../lib/util'
import { Icon, PauseIcon, PlayIcon } from './Icon'
import { useClosing } from './Sheet'

// Sound waves beside the title: thin red bars that follow the cut's loudness
// around the playhead and bob while it plays, then settle into dots on pause.
const WAVES = 9
function LiveWaves({ peaks, frac, live }: { peaks: number[]; frac: number; live: boolean }) {
  const at = Math.floor(frac * peaks.length)
  return (
    <span className={'mini-waves' + (live ? ' live' : '')} aria-hidden="true">
      {Array.from({ length: WAVES }, (_, i) => {
        const v = peaks.length ? (peaks[Math.min(peaks.length - 1, Math.max(0, at + i - 4))] ?? 0.4) : 0.5
        const hi = 0.35 + Math.min(1, v * 1.4) * 0.65
        return <i key={i} style={{ ['--hi' as string]: hi.toFixed(2), animationDelay: `${-((i * 137) % 900)}ms`, animationDuration: `${700 + ((i * 211) % 500)}ms` }} />
      })}
    </span>
  )
}

export function MiniPlayer({ title, player, peaks = [], onOpen, duration }: { title: string; player: Player; peaks?: number[]; onOpen: () => void; duration: number; lines?: Line[] }) {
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
    <div ref={ref} className={'mini rise' + (player.playing ? ' live' : '')} {...drag}>
      <button onClick={onOpen} aria-label="Open the full player" style={{ flex: 1, minWidth: 0, height: 52, display: 'flex', alignItems: 'center', gap: 12, paddingLeft: 12, textAlign: 'left' }}>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0, flex: 1 }}>
          <span className="serif" style={{ fontSize: 15, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}</span>
          <span className="mono" style={{ fontSize: 11, color: '#B9B5C8' }}>
            {fmt(player.t)} / {fmt(total)}
          </span>
        </span>
        <LiveWaves peaks={peaks} frac={total ? player.t / total : 0} live={player.playing} />
      </button>
      <button className="mini-dot" onClick={player.toggle} aria-label={player.playing ? 'Pause' : 'Play'}>
        <span className="mini-dot-core" />
        <span className="mini-dot-glyph">{player.playing ? <PauseIcon /> : <PlayIcon />}</span>
      </button>
    </div>
  )
}

// The show's art as a disc that takes whatever room the card has left.
function Art({ palette, live, art }: { palette: number; live: boolean; art?: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState(0)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize(Math.floor(Math.min(el.clientWidth, el.clientHeight, 280))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return (
    <div ref={box} className="calm-artbox">
      {size > 40 && (
        <span className={'calm-art' + (live ? ' live' : '')} style={{ width: size, height: size }}>
          <Cover palette={palette} art={art} size={size} radius={size / 2} />
        </span>
      )}
    </div>
  )
}

// A thin line waveform that slides under a fixed playhead: what you've heard
// on the left, what's coming dimmer on the right. Drag it to scrub.
const BAR = 4 // px per bar
function LineWave({ peaks, progress, onScrub }: { peaks: number[]; progress: number; onScrub: (f: number) => void }) {
  const bars = useMemo(() => {
    const n = Math.max(90, Math.min(360, peaks.length * 3))
    return Array.from({ length: n }, (_, i) => {
      const f = (i / n) * (peaks.length || 1)
      const a = peaks[Math.floor(f)] ?? 0.4
      const b = peaks[Math.min(peaks.length - 1, Math.floor(f) + 1)] ?? a
      const v = a + (b - a) * (f % 1)
      return Math.max(0.06, v * (0.75 + 0.25 * Math.sin(i * 2.3)))
    })
  }, [peaks])
  const W = bars.length * BAR
  const p = Math.max(0, Math.min(1, progress))
  const drag = useRef<{ x: number; p: number } | null>(null)
  const at = Math.round(p * bars.length)
  return (
    <div
      className="linewave seekbar"
      role="slider"
      aria-label="Scrub through the cut"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(p * 100)}
      tabIndex={0}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { x: e.clientX, p }
      }}
      onPointerMove={(e) => {
        if (!drag.current) return
        onScrub(Math.max(0, Math.min(1, drag.current.p - (e.clientX - drag.current.x) / W)))
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') onScrub(Math.min(1, p + 0.02))
        if (e.key === 'ArrowLeft') onScrub(Math.max(0, p - 0.02))
      }}
    >
      <svg width={W} height="56" viewBox={`0 0 ${W} 56`} style={{ transform: `translateX(${-p * W}px)` }} aria-hidden="true">
        {bars.map((v, i) => {
          const h = Math.max(1.5, v * 46)
          return <rect key={i} x={i * BAR + 1} y={28 - h / 2} width="1.5" height={h} rx="0.75" className={i < at ? 'heard' : ''} />
        })}
      </svg>
      <span className="linewave-base" />
      <span className="linewave-head" />
    </div>
  )
}

const SPEEDS = [0.8, 1, 1.25, 1.5, 2]

export function FullPlayer({
  open,
  onClose,
  palette = 0,
  art,
  show,
  title,
  peaks = [],
  badge,
  lines,
  player,
  duration,
  onNote,
  up,
}: {
  open: boolean
  onClose: () => void
  palette?: number
  art?: string
  show?: string
  title: string
  badge: string
  lines: Line[]
  player: Player
  peaks?: number[]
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
  const go = (dir: -1 | 1) => {
    if (lines.length) {
      const target = dir < 0 ? (cur && player.t - cur.start > 2 ? k : k - 1) : k + 1
      const l = lines[Math.max(0, Math.min(lines.length - 1, target))]
      if (l) player.seek(l.start)
    } else player.seek(player.t + dir * getPrefs().skip)
  }
  const goEdit = () => {
    if (!up) return
    els.current = parts(ref.current, up.ghost)
    styleAll([els.current.ghost], { transition: 'none' })
    ghostAt(els.current.ghost, 0)
    requestAnimationFrame(() => requestAnimationFrame(goUp))
  }
  const nextSpeed = () => player.setRate(SPEEDS[(SPEEDS.indexOf(player.rate) + 1) % SPEEDS.length]!)
  return (
    <>
      <button className={'backdrop' + (closing ? ' closing' : '')} aria-label="Close the player" onClick={onClose} />
      <div ref={ref} className={'player calm' + (closing ? ' closing' : '')} role="dialog" aria-label="Player" {...drag}>
        <button onClick={onClose} aria-label="Close the player" className="calm-grip">
          <span />
        </button>
        <div className="calm-card">
          <div className="calm-title">
            <span className="serif">{title}</span>
            <span className="mono">
              {show ? `${show} · ` : ''}
              {badge}
            </span>
          </div>
          <Art palette={palette} art={art} live={player.playing} />
          <LineWave peaks={peaks} progress={player.t / (total || 1)} onScrub={(f) => player.seek(f * total)} />
          <span className="mono calm-time">
            {fmt(player.t)} / {fmt(total)}
          </span>
          <div className="calm-keys">
            <button className="calm-small mono" onClick={nextSpeed} aria-label={`Speed ${player.rate}×, tap to change`}>
              {player.rate}×
            </button>
            <button className="calm-skip" onClick={() => go(-1)} aria-label={lines.length ? 'Previous line' : `Back ${getPrefs().skip} seconds`}>
              <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M11 6v12L2.5 12zM21 6v12l-8.5-6z" />
              </svg>
            </button>
            <button className={'calm-play' + (player.playing ? ' on' : '')} onClick={player.toggle} aria-label={player.playing ? 'Pause' : 'Play'}>
              {player.playing ? <PauseIcon size={26} /> : <PlayIcon size={28} />}
            </button>
            <button className="calm-skip" onClick={() => go(1)} aria-label={lines.length ? 'Next line' : `Forward ${getPrefs().skip} seconds`}>
              <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M13 6v12l8.5-6zM3 6v12l8.5-6z" />
              </svg>
            </button>
            <button className={'calm-small' + (player.loop ? ' on' : '')} onClick={() => player.setLoop(!player.loop)} aria-label="Repeat" aria-pressed={player.loop}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M17 2l4 4-4 4" />
                <path d="M3 11v-1a4 4 0 0 1 4-4h14" />
                <path d="M7 22l-4-4 4-4" />
                <path d="M21 13v1a4 4 0 0 1-4 4H3" />
              </svg>
            </button>
          </div>
        </div>
        {(onNote || up) && (
          <div className="calm-actions">
            {onNote && (
              <button onClick={onNote}>
                <Icon name="note" />
                <span>leave a note</span>
                <em className="mono">at {fmt(player.t)}</em>
              </button>
            )}
            {onNote && up && <i aria-hidden="true" />}
            {up && (
              <button onClick={goEdit}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                  <path d="M4 7h10M18 7h2M4 12h4M12 12h8M4 17h12M20 17h0" />
                  <circle cx="16" cy="7" r="2" />
                  <circle cx="10" cy="12" r="2" />
                  <circle cx="18" cy="17" r="2" />
                </svg>
                <span>edit</span>
                <em className="mono">or swipe up</em>
              </button>
            )}
          </div>
        )}
      </div>
    </>
  )
}
