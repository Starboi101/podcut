import { useEffect, useRef, useState } from 'react'
import { Cover } from './Cover'
import { animate, ghostAt, parts, reset, takeOver, useDrag } from '../lib/gestures'
import { lineAt } from '../lib/match'
import { clamp, rubber, styleAll } from '../lib/motion'
import type { Line } from '../lib/types'
import type { Player } from '../lib/usePlayer'
import { fmt } from '../lib/util'
import { Icon, PauseIcon, PlayIcon } from './Icon'
import { useClosing } from './Sheet'

// Orbit: a small planet whose ring turns while the cut plays.
function Planet({ live }: { live: boolean }) {
  return (
    <span className={'orb-mini' + (live ? ' live' : '')} aria-hidden="true">
      <span className="orb-ring">
        <i className="orb-moon" />
      </span>
      <span className="orb-core" />
    </span>
  )
}

export function MiniPlayer({ title, player, onOpen, duration }: { title: string; player: Player; peaks?: number[]; onOpen: () => void; duration: number; lines?: Line[] }) {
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
      <button onClick={onOpen} aria-label="Open the full player" style={{ flex: 1, minWidth: 0, height: 52, display: 'flex', alignItems: 'center', gap: 12, textAlign: 'left' }}>
        <Planet live={player.playing} />
        <span style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0, flex: 1 }}>
          <span className="serif" style={{ fontSize: 15, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}</span>
          <span className="mono" style={{ fontSize: 11, color: '#B9B5C8' }}>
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

// Seek bar as a line of dots: played dots glow, the current one is a planet.
const DOT_COUNT = 30
function DotSeek({ progress, onSeek }: { progress: number; onSeek: (f: number) => void }) {
  const p = Math.max(0, Math.min(1, progress))
  const at = Math.round(p * (DOT_COUNT - 1))
  const seekFrom = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    onSeek(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)))
  }
  return (
    <div
      className="seekbar dotseek"
      role="slider"
      aria-label="Seek in the cut"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(p * 100)}
      tabIndex={0}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        seekFrom(e)
      }}
      onPointerMove={(e) => e.buttons && seekFrom(e)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') onSeek(Math.min(1, p + 0.02))
        if (e.key === 'ArrowLeft') onSeek(Math.max(0, p - 0.02))
      }}
    >
      {Array.from({ length: DOT_COUNT }, (_, i) => (
        <i key={i} className={i === at ? 'head' : i < at ? 'played' : ''} />
      ))}
    </div>
  )
}

const STARS = Array.from({ length: 24 }, (_, i) => ({ x: (i * 37) % 100, y: (i * 53) % 100, d: (i % 6) * 0.5 }))

// The full player's centre: the show's art inside a ring of bars that moves with
// the sound. Bars are mirrored left and right, bass at the top, and glow warmer
// the louder they are. Without live audio data it follows the waveform instead.
const BARS = 64 // per half
function Spectrum({ player, peaks, total, palette }: { player: Player; peaks: number[]; total: number; palette: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const [side, setSide] = useState(0)
  const live = useRef({ player, peaks, total })
  live.current = { player, peaks, total }
  useEffect(() => {
    const w = wrap.current
    if (!w) return
    const ro = new ResizeObserver(() => setSide(Math.floor(Math.min(w.clientWidth, w.clientHeight))))
    ro.observe(w)
    return () => ro.disconnect()
  }, [])
  useEffect(() => {
    const c = canvas.current
    if (!c || !side) return
    const dpr = window.devicePixelRatio || 1
    c.width = side * dpr
    c.height = side * dpr
    const g = c.getContext('2d')!
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    const bins = new Uint8Array(256)
    const level = new Float32Array(BARS) // smoothed bar heights 0..1
    let raf = 0
    let spin = 0
    const draw = (now: number) => {
      const { player: pl, peaks: pk, total: tot } = live.current
      const an = pl.playing ? pl.analyser() : null
      let avg = 0
      if (an) {
        an.getByteFrequencyData(bins)
        for (let k = 1; k < 96; k++) avg = Math.max(avg, bins[k]!)
        avg /= 255 // the loudest band: how loud the voice is right now
      }
      const t = pl.t
      for (let i = 0; i < BARS; i++) {
        let v: number
        if (an) {
          // Log-spaced bins over the voice range (~80 Hz to ~7 kHz), with the
          // quieter highs lifted, and a share of the overall level so the whole
          // ring moves with the voice.
          const k = Math.min(bins.length - 1, Math.round(1 + Math.pow(80, i / (BARS - 1))))
          const f = (bins[k]! / 255) * (1 + (i / BARS) * 1.4)
          v = Math.min(1, Math.max(f, avg * (0.3 + 0.55 * Math.abs(Math.sin(i * 0.47 + now / 260) * Math.sin(i * 0.19 - now / 470)))))
        } else if (pl.playing) {
          const loud = pk.length && tot ? (pk[Math.min(pk.length - 1, Math.floor((t / tot) * pk.length))] ?? 0.5) : 0.5
          v = loud * (0.35 + 0.65 * Math.abs(Math.sin(i * 0.55 + now / 260) * Math.sin(i * 0.21 - now / 410))) * (1 - i / BARS / 2)
        } else v = 0.04 + 0.03 * Math.sin(i * 0.5 + now / 900)
        level[i] = level[i]! + (v - level[i]!) * (v > level[i]! ? 0.5 : 0.12)
      }
      const bass = (level[0]! + level[1]! + level[2]! + level[3]!) / 4
      if (artRef.current) artRef.current.style.transform = `scale(${1 + bass * 0.07})`
      spin += pl.playing ? 0.0016 : 0.0004
      const cx = side / 2
      const r0 = side * 0.3
      const span = side * 0.17
      g.clearRect(0, 0, side, side)
      // Soft halo that breathes with the bass.
      const halo = g.createRadialGradient(cx, cx, r0 * 0.9, cx, cx, Math.min(cx, r0 + span * (0.6 + bass)))
      halo.addColorStop(0, `rgba(180,68,26,${0.18 + bass * 0.35})`)
      halo.addColorStop(1, 'rgba(180,68,26,0)')
      g.fillStyle = halo
      g.beginPath()
      g.arc(cx, cx, cx, 0, Math.PI * 2)
      g.fill()
      g.lineCap = 'round'
      const step = Math.PI / BARS
      const bw = Math.max(2, ((2 * Math.PI * r0) / (BARS * 2)) * 0.5)
      for (let i = 0; i < BARS; i++) {
        const v = level[i]!
        const len = 3 + v * span
        for (const dir of [1, -1]) {
          const ang = -Math.PI / 2 + dir * (i + 0.5) * step + spin
          const x0 = cx + Math.cos(ang) * r0
          const y0 = cx + Math.sin(ang) * r0
          const x1 = cx + Math.cos(ang) * (r0 + len)
          const y1 = cx + Math.sin(ang) * (r0 + len)
          g.strokeStyle = `hsl(${22 - v * 10}, ${70 + v * 25}%, ${48 + v * 22}%)`
          g.lineWidth = bw
          g.beginPath()
          g.moveTo(x0, y0)
          g.lineTo(x1, y1)
          g.stroke()
          // A small dot riding the tip.
          if (v > 0.25) {
            g.fillStyle = `rgba(255,236,220,${Math.min(1, v)})`
            g.beginPath()
            g.arc(cx + Math.cos(ang) * (r0 + len + bw * 1.6), cx + Math.sin(ang) * (r0 + len + bw * 1.6), bw * 0.45, 0, Math.PI * 2)
            g.fill()
          }
        }
      }
      // Thin inner ring.
      g.strokeStyle = 'rgba(255,255,255,.14)'
      g.lineWidth = 1
      g.beginPath()
      g.arc(cx, cx, r0 - 6, 0, Math.PI * 2)
      g.stroke()
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [side])
  const artRef = useRef<HTMLSpanElement>(null)
  const art = Math.round(side * 0.5)
  return (
    <div ref={wrap} className="spectrum" aria-hidden="true">
      <div className="spectrum-sys" style={{ width: side, height: side }}>
        <canvas ref={canvas} style={{ width: side, height: side }} />
        {side > 0 && (
          <span ref={artRef} className="spectrum-art" style={{ width: art, height: art, marginLeft: -art / 2, marginTop: -art / 2 }}>
            <Cover palette={palette} size={art} radius={art / 2} />
          </span>
        )}
      </div>
    </div>
  )
}

const SPEEDS = [0.8, 1, 1.25, 1.5, 2]

export function FullPlayer({
  open,
  onClose,
  palette = 0,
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
        <span className="orb-stars" aria-hidden="true">
          {STARS.map((st, i) => (
            <i key={i} style={{ left: `${st.x}%`, top: `${st.y}%`, animationDelay: `${st.d}s` }} />
          ))}
        </span>
        <Spectrum player={player} peaks={peaks} total={total} palette={palette} />
        <p key={k} className="orb-line" aria-live="polite">
          {cur ? cur.text : lines.length ? '…' : 'No transcript for this cut yet.'}
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <DotSeek progress={player.t / (total || 1)} onSeek={(f) => player.seek(f * total)} />
          <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#B9B5C8' }}>
            <span>{fmt(player.t)}</span>
            <span>-{fmt(total - player.t)}</span>
          </div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <button className="word-btn" onClick={() => go(-1)} aria-label={lines.length ? 'Previous line' : 'Back 15 seconds'}>
            ← {lines.length ? 'line' : '15s'}
          </button>
          <button className="say-btn" onClick={player.toggle} aria-label={player.playing ? 'Pause' : 'Play'}>
            {player.playing ? <PauseIcon /> : <PlayIcon />}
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
