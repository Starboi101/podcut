import { useAccount } from '../lib/cloud'
import { hours, projectCount, size, usePlan } from '../lib/plans'
import { useData } from '../lib/store'

export interface UsageRow {
  key: 'projects' | 'transcribe' | 'clips' | 'storage' | 'people'
  label: string
  now: number
  max: number | null // null = unlimited
  say: string // "2 of 3"
  left: string // "1 left"
  monthly: boolean
}

// How much of the plan is used: projects, transcripts, clips, online audio, people.
export function useUsage(): UsageRow[] {
  useData()
  const p = usePlan()
  const acc = useAccount()
  const l = p.limits
  const used = acc.used ?? p.storage
  const tMonthly = l.transcribePer === 'month'
  return [
    { key: 'projects', label: 'Projects', now: projectCount(), max: l.projects, say: l.projects == null ? `${projectCount()} · unlimited` : `${projectCount()} of ${l.projects}`, left: l.projects == null ? 'Unlimited' : `${Math.max(0, l.projects - projectCount())} left`, monthly: false },
    {
      key: 'transcribe',
      label: tMonthly ? 'Transcripts this month' : 'Transcripts',
      now: p.transcribed,
      max: l.transcribeSeconds,
      say: `${hours(p.transcribed)} of ${hours(l.transcribeSeconds)}`,
      left: `${hours(Math.max(0, l.transcribeSeconds - p.transcribed))} left`,
      monthly: tMonthly,
    },
    { key: 'clips', label: 'Social clips this month', now: p.clipsMonth, max: l.clipsMonth, say: `${p.clipsMonth} of ${l.clipsMonth}`, left: `${Math.max(0, l.clipsMonth - p.clipsMonth)} left`, monthly: true },
    ...(acc.userId
      ? ([
          { key: 'storage', label: 'Online audio', now: used, max: l.storage, say: `${size(used)} of ${size(l.storage)}`, left: `${size(Math.max(0, l.storage - used))} free`, monthly: false },
          { key: 'people', label: 'People invited', now: p.people, max: l.people, say: `${p.people} of ${l.people}`, left: `${Math.max(0, l.people - p.people)} left`, monthly: false },
        ] as UsageRow[])
      : []),
  ]
}

export const shareOf = (r: UsageRow) => (r.max == null ? 0.06 : Math.min(1, r.now / Math.max(1, r.max)))

export function PlanMeters({ compact }: { compact?: boolean }) {
  const rows = useUsage()
  return (
    <div className="plan-meters" style={{ gap: compact ? 10 : 12 }}>
      {rows.map((r) => {
        const share = shareOf(r)
        const full = r.max != null && r.now >= r.max
        return (
          <div key={r.label} className="plan-meter">
            <div className="row between" style={{ fontSize: 12.5 }}>
              <span style={{ fontWeight: 600 }}>{r.label}</span>
              <span className="mono muted" style={{ fontSize: 12, color: full ? 'var(--accent-ink)' : undefined }}>
                {r.say}
              </span>
            </div>
            <div className="space-meter" role="meter" aria-label={r.label} aria-valuemin={0} aria-valuemax={r.max ?? undefined} aria-valuenow={r.now}>
              <span style={{ width: `${share * 100}%`, background: full ? 'var(--accent)' : undefined }} />
            </div>
          </div>
        )
      })}
    </div>
  )
}
