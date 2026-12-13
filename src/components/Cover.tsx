import { COVER_PALETTES } from '../lib/util'

// Generated cover art: a big circle and a ring on a dark ground, like the mock-up.
const LAYOUTS = [
  { ax: -0.33, ay: 0.33, bx: 0.48, by: -0.1 },
  { ax: 0.25, ay: -0.58, bx: 0.08, by: 0.5 },
  { ax: -0.5, ay: -0.42, bx: 0.47, by: 0.42 },
]

export function Cover({ palette, size, radius, label, lift, art }: { palette: number; size: number; radius?: number; label?: string; lift?: boolean; art?: string }) {
  const p = COVER_PALETTES[palette % COVER_PALETTES.length]!
  const l = LAYOUTS[palette % LAYOUTS.length]!
  const big = size * 1.25
  const ring = size * 0.58
  return (
    <span
      className="cover"
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        borderRadius: radius ?? size * 0.15,
        background: p.bg,
        display: 'block',
        transform: lift ? 'translateY(-4px) scale(1.03)' : 'none',
        boxShadow: lift ? '0 14px 28px rgba(18,18,17,0.28)' : size > 80 ? '0 6px 14px rgba(18,18,17,0.12)' : 'none',
        transition: 'transform .45s var(--bounce), box-shadow .3s ease',
      }}
    >
      {art ? (
        <img src={art} alt="" draggable={false} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', borderRadius: 0 }} />
      ) : (
        <>
          <span style={{ width: big, height: big, left: l.ax * size, top: l.ay * size + size * 0.2, background: p.a }} />
          <span style={{ width: ring, height: ring, left: l.bx * size, top: l.by * size, border: `${Math.max(3, size * 0.09)}px solid ${p.b}`, boxSizing: 'border-box' }} />
        </>
      )}
      {label && !art && (
        <span style={{ position: 'absolute', left: size * 0.1, top: size * 0.1, borderRadius: 0, fontFamily: 'var(--serif)', fontSize: size * 0.16, color: '#FAFAF8' }}>{label}</span>
      )}
    </span>
  )
}
