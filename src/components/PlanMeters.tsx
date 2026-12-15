import { useAccount } from '../lib/cloud'
import { hours, projectCount, size, usePlan } from '../lib/plans'
import { useData } from '../lib/store'

// How much of the plan is used: projects, transcripts, clips, online audio, people.
export function PlanMeters({ compact }: { compact?: boolean }) {
  useData()
  const p = usePlan()
  const acc = useAccount()
  const l = p.limits
  const used = acc.used ?? p.storage
  const rows: { label: string; now: number; max: number | null; say: string }[] = [
    { label: 'Projects', now: projectCount(), max: l.projects, say: l.projects == null ? `${projectCount()} · unlimited` : `${projectCount()} of ${l.projects}` },
    {
      label: l.transcribePer === 'month' ? 'Transcripts this month' : 'Transcripts',
      now: p.transcribed,
      max: l.transcribeSeconds,
      say: `${hours(p.transcribed)} of ${hours(l.transcribeSeconds)}`,
    },
    { label: 'Social clips this month', now: p.clipsMonth, max: l.clipsMonth, say: `${p.clipsMonth} of ${l.clipsMonth}` },
    ...(acc.userId
      ? [
          { label: 'Online audio', now: used, max: l.storage, say: `${size(used)} of ${size(l.storage)}` },
          { label: 'People invited', now: p.people, max: l.people, say: `${p.people} of ${l.people}` },
        ]
      : []),
  ]
  return (
    <div className="plan-meters" style={{ gap: compact ? 10 : 12 }}>
      {rows.map((r) => {
        const share = r.max == null ? 0.06 : Math.min(1, r.now / Math.max(1, r.max))
        const full = r.max != null && r.now >= r.max
        return (
          <div key={r.label} className="plan-meter">
            <div className="row between" style={{ fontSize: 12.5 }}>
              <span style={{ fontWeight: 600 }}>{r.label}</span>
              <span className="mono muted" style={{ fontSize: 11, color: full ? 'var(--accent)' : undefined }}>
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
