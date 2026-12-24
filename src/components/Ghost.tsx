import { TRACKS } from '../lib/edit'

// A quick sketch of a screen that waits behind the current one, so a swipe can
// pull it forward before the real screen takes over. Hidden until a gesture shows it.
export type GhostKind = 'edit' | 'cut' | 'library'

const LANES: [number, number][][] = [
  [[2, 30], [36, 22], [62, 30]],
  [[14, 18], [40, 16], [70, 22]],
  [[0, 96]],
  [[0, 48], [52, 44]],
]

export function Ghost({ kind, title }: { kind: GhostKind; title?: string }) {
  const dark = kind === 'edit'
  const bar = dark ? '#2A2926' : '#ECEAE5'
  const block = (w: number | string, h: number, r = 10, bg = bar) => <span style={{ display: 'block', width: w, height: h, borderRadius: r, background: bg }} />
  return (
    <div className={'ghost' + (dark ? ' dark' : '')} data-ghost={kind} aria-hidden="true">
      <div style={{ padding: 'calc(14px + var(--sat)) 20px 10px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {kind === 'library' ? (
          <>
            <span className="serif" style={{ fontSize: 36, fontWeight: 600, letterSpacing: -0.5 }}>Library</span>
            {block('100%', 46, 18)}
            <span style={{ display: 'flex', gap: 8 }}>
              {block(54, 34, 17, '#121211')}
              {block(80, 34, 17)}
              {block(130, 34, 17)}
            </span>
          </>
        ) : (
          <>
            <span style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              {block(40, 40, 20)}
              {block(220, 40, 20)}
            </span>
            <span style={{ fontSize: dark ? 20 : 24, fontWeight: 600 }}>{title}</span>
          </>
        )}
      </div>
      <div style={{ padding: '6px 20px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        {kind === 'edit' &&
          TRACKS.map((t, i) => (
            <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="mono" style={{ width: 52, fontSize: 11.5, color: '#8A867D' }}>{t.name}</span>
              <span style={{ position: 'relative', flex: 1, height: 52, borderRadius: 12, background: '#1E1E1C' }}>
                {LANES[i]!.map(([at, w], k) => (
                  <span key={k} style={{ position: 'absolute', top: 4, bottom: 4, left: `${at}%`, width: `${w}%`, borderRadius: 9, background: t.soft, borderLeft: `3px solid ${t.color}` }} />
                ))}
              </span>
            </div>
          ))}
        {kind === 'cut' &&
          [92, 78, 88, 64, 84, 70, 90, 58].map((w, i) => (
            <span key={i} style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 6 }}>
              {i % 3 === 0 && block(60, 10, 5, '#DAD7D0')}
              {block(`${w}%`, 14, 7)}
            </span>
          ))}
        {kind === 'library' &&
          [0, 1, 2, 3].map((i) => (
            <span key={i} style={{ display: 'flex', gap: 14, alignItems: 'center', padding: 12, borderRadius: 20, background: '#F1F0EC' }}>
              {block(70, 70, 14, ['#1F1E1C', '#1C2A3B', '#C2CAA8', '#E8542A'][i])}
              <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
                {block('40%', 10, 5)}
                {block('80%', 16, 8, '#DAD7D0')}
              </span>
            </span>
          ))}
      </div>
      {kind === 'cut' && <span style={{ position: 'absolute', left: 14, right: 14, bottom: 'calc(14px + var(--sab))', height: 64, borderRadius: 32, background: '#0D0C14' }} />}
      {kind === 'library' && <span style={{ position: 'absolute', left: 14, right: 90, bottom: 'calc(14px + var(--sab))', height: 64, borderRadius: 32, background: '#0D0C14' }} />}
      {kind === 'library' && <span style={{ position: 'absolute', right: 14, bottom: 'calc(14px + var(--sab))', width: 64, height: 64, borderRadius: 32, background: '#E8542A' }} />}
    </div>
  )
}
