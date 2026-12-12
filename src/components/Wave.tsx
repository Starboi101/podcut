import { useRef } from 'react'

// A bar waveform. Bars before the playhead are lit. Drag or tap to seek.
export function Wave({
  peaks,
  progress,
  height,
  bars,
  on = '#F0A27C',
  off = '#3A3935',
  live = false,
  head = false,
  onSeek,
  label = 'Seek',
}: {
  peaks: number[]
  progress: number
  height: number
  bars: number
  on?: string
  off?: string
  live?: boolean
  head?: boolean
  onSeek?: (frac: number) => void
  label?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const pts = resample(peaks, bars)
  const seek = (x: number) => {
    const r = ref.current!.getBoundingClientRect()
    onSeek?.(Math.min(1, Math.max(0, (x - r.left) / r.width)))
  }
  return (
    <div
      ref={ref}
      className={'wave' + (live ? ' live' : '')}
      style={{ height }}
      role={onSeek ? 'slider' : undefined}
      aria-label={onSeek ? label : undefined}
      aria-valuemin={onSeek ? 0 : undefined}
      aria-valuemax={onSeek ? 100 : undefined}
      aria-valuenow={onSeek ? Math.round(progress * 100) : undefined}
      tabIndex={onSeek ? 0 : undefined}
      aria-hidden={onSeek ? undefined : true}
      onKeyDown={(e) => {
        if (!onSeek) return
        if (e.key === 'ArrowRight') onSeek(Math.min(1, progress + 0.02))
        if (e.key === 'ArrowLeft') onSeek(Math.max(0, progress - 0.02))
      }}
      onPointerDown={(e) => {
        if (!onSeek) return
        ;(e.target as Element).setPointerCapture?.(e.pointerId)
        seek(e.clientX)
      }}
      onPointerMove={(e) => onSeek && e.buttons && seek(e.clientX)}
    >
      {pts.map((p, i) => (
        <i
          key={i}
          style={{
            height: Math.max(3, Math.round(p * height)),
            background: (i + 0.5) / bars <= progress ? on : off,
            animationDelay: live ? `${(i * 37) % 400}ms` : undefined,
            animationDuration: live ? `${0.6 + (i % 5) * 0.12}s` : undefined,
          }}
        />
      ))}
      {head && <span className="head" style={{ left: `${(progress * 100).toFixed(2)}%` }} />}
    </div>
  )
}

function resample(peaks: number[], n: number) {
  if (!peaks.length) return Array(n).fill(0.3)
  return Array.from({ length: n }, (_, i) => {
    const a = Math.floor((i / n) * peaks.length)
    const b = Math.max(a + 1, Math.floor(((i + 1) / n) * peaks.length))
    return Math.max(0.12, ...peaks.slice(a, b))
  })
}
