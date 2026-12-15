import { useNavigate } from 'react-router-dom'
import { PRICES, usePlan } from '../lib/plans'
import { shareOf, useUsage, type UsageRow } from './PlanMeters'
import { Sheet } from './Sheet'

// One colour per thing counted. The app's one red goes to transcripts, the
// thing that costs the most; the rest are ink and paper tones.
export const RING_TONES: Record<UsageRow['key'], string> = {
  transcribe: 'var(--accent)',
  clips: 'var(--ink)',
  projects: '#8C8577',
  storage: '#BDB6A8',
  people: '#D9D3C7',
}

// Concentric rings, outermost first: one ring per row of usage.
export function UsageRings({ rows, size = 132, stroke = 8, gap = 3, live = true }: { rows: UsageRow[]; size?: number; stroke?: number; gap?: number; live?: boolean }) {
  const c = size / 2
  return (
    <svg className={'use-rings' + (live ? ' live' : '')} width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      {rows.map((r, i) => {
        const rad = c - stroke / 2 - i * (stroke + gap)
        if (rad < stroke) return null
        const len = 2 * Math.PI * rad
        const share = shareOf(r)
        return (
          <g key={r.key} transform={`rotate(-90 ${c} ${c})`}>
            <circle cx={c} cy={c} r={rad} fill="none" stroke="var(--ring-track, var(--soft))" strokeWidth={stroke} />
            <circle
              cx={c}
              cy={c}
              r={rad}
              fill="none"
              stroke={RING_TONES[r.key]}
              strokeWidth={stroke}
              strokeLinecap="round"
              strokeDasharray={`${Math.max(0.001, share * len)} ${len}`}
              style={{ ['--len' as string]: `${len}`, animationDelay: `${i * 70}ms` }}
            />
          </g>
        )
      })}
    </svg>
  )
}

const nextMonth = () => {
  const d = new Date()
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

// Tapping the usage card on the You page opens this half sheet.
export function UsageSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const rows = useUsage()
  const p = usePlan()
  const nav = useNavigate()
  const free = p.plan === 'free'
  const busiest = rows.filter((r) => r.max != null).sort((a, b) => shareOf(b) - shareOf(a))[0]
  const go = () => {
    onClose()
    setTimeout(() => nav('/plans'), 160)
  }
  return (
    <Sheet open={open} onClose={onClose} label="Your usage">
      <div className="row between" style={{ marginTop: 4 }}>
        <span className="eyebrow">Your usage</span>
        <span className="plan-test mono" style={{ alignSelf: 'auto', padding: '3px 8px', fontSize: 9.5 }}>
          TEST
        </span>
      </div>
      <div className="use-hero">
        <div className="use-ring-wrap">
          <UsageRings rows={rows} />
          {busiest && (
            <span className="use-ring-mid">
              <span className="serif">{Math.round(shareOf(busiest) * 100)}%</span>
              <span className="mono">{busiest.key === 'transcribe' ? 'TRANSCRIPTS' : busiest.key === 'clips' ? 'CLIPS' : busiest.key === 'storage' ? 'AUDIO' : busiest.key.toUpperCase()}</span>
            </span>
          )}
        </div>
        <div className="use-hero-text">
          <span className="use-plan serif">{free ? 'Free' : 'Creator'}</span>
          <span className="muted" style={{ fontSize: 12.5, lineHeight: 1.4 }}>
            {free ? 'Ideas and notes are always unlimited.' : p.period === 'year' ? 'Paid yearly.' : 'Paid monthly.'}
          </span>
          <span className="mono muted" style={{ fontSize: 10.5, marginTop: 4 }}>
            MONTHLY COUNTS RESET {nextMonth().toUpperCase()}
          </span>
        </div>
      </div>
      <ul className="use-list">
        {rows.map((r) => {
          const full = r.max != null && r.now >= r.max
          return (
            <li key={r.key}>
              <span className="use-dot" style={{ background: RING_TONES[r.key] }} />
              <span className="use-label">
                {r.label}
                <span className="mono muted">{r.say}</span>
              </span>
              <span className={'use-left mono' + (full ? ' full' : '')}>{full ? 'Used up' : r.left}</span>
            </li>
          )
        })}
      </ul>
      {free ? (
        <div className="row" style={{ gap: 8, marginTop: 4 }}>
          <button className="pill accent" style={{ flex: 1, height: 44, fontSize: 14 }} onClick={go}>
            Upgrade · {PRICES.month}/mo
          </button>
          <button className="pill soft" style={{ height: 44, fontSize: 14 }} onClick={go}>
            Compare
          </button>
        </div>
      ) : (
        <button className="pill soft" style={{ height: 44, fontSize: 14, marginTop: 4 }} onClick={go}>
          See plans
        </button>
      )}
    </Sheet>
  )
}
