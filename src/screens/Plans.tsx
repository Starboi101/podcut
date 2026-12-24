import { useEffect, useRef, useState } from 'react'
import { Ghost } from '../components/Ghost'
import { useToast } from '../components/Toast'
import { useBack } from '../lib/back'
import { useAccount } from '../lib/cloud'
import { useEdgeBack } from '../lib/gestures'
import { haptic } from '../lib/util'
import { hours, PLAN_LIMITS, PRICES, refreshPlan, setTestPlan, size, usePlan, type Period, type PlanId } from '../lib/plans'
import { useData } from '../lib/store'
import { openSignUp } from './Onboarding'
import { PlanMeters } from '../components/PlanMeters'

// The two plans side by side, the yearly / monthly switch and what you've used.
// Test mode: switching plan charges nothing.
export default function Plans() {
  useData() // re-render when projects change (the projects meter)
  const p = usePlan()
  const acc = useAccount()
  const [toast, flash] = useToast()
  const back = useBack()
  const frameRef = useRef<HTMLDivElement>(null)
  useEdgeBack(frameRef, '/settings')
  const [period, setPeriod] = useState<Period>('year')
  const [busy, setBusy] = useState<PlanId | null>(null)

  useEffect(() => {
    void refreshPlan()
  }, [acc.userId])

  const switchTo = async (plan: PlanId) => {
    if (!acc.userId) return openSignUp()
    haptic()
    setBusy(plan)
    try {
      await setTestPlan(plan, period)
      flash(plan === 'creator' ? 'You’re on Creator (test). Nothing was charged.' : 'You’re back on Free.')
    } catch (e) {
      flash((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const renews = p.renewsAt ? new Date(p.renewsAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : null

  return (
    <div ref={frameRef} className="frame">
      <Ghost kind="library" />
      <div className="page">
        <header className="top">
          <div className="row" style={{ gap: 10 }}>
            <button className="back-word tap" onClick={back}>
              back
            </button>
          </div>
          <h1 className="serif" style={{ margin: 0, fontSize: 30 }}>
            Plans
          </h1>
        </header>
        <main className="scroll" style={{ padding: '8px 16px 60px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="plan-test mono rise">TEST MODE · NOTHING IS CHARGED</div>

          <div className="seg plan-seg rise" role="group" aria-label="Billing">
            {(['year', 'month'] as const).map((id) => (
              <button key={id} aria-current={period === id ? 'page' : undefined} onClick={() => setPeriod(id)}>
                {id === 'year' ? `Yearly · save ${PRICES.save}` : 'Monthly'}
              </button>
            ))}
          </div>

          <PlanCard
            id="creator"
            current={p.plan === 'creator'}
            title="Creator"
            price={period === 'year' ? PRICES.year : PRICES.month}
            per={period === 'year' ? `a year · ${PRICES.yearAsMonth} a month` : 'a month'}
            lines={[
              'Unlimited projects',
              `${hours(PLAN_LIMITS.creator.transcribeSeconds)} of transcripts a month`,
              `${PLAN_LIMITS.creator.clipsMonth} social clips a month, no Audilio mark`,
              `${size(PLAN_LIMITS.creator.storage)} of online audio, ${Math.floor(PLAN_LIMITS.creator.file / 1048576 / 0.48 / 60)} hr recordings`,
              `Invite up to ${PLAN_LIMITS.creator.people} people`,
              'Everything in Free',
            ]}
            action={
              p.plan === 'creator' ? (
                <span className="mono muted" style={{ fontSize: 12 }}>
                  {renews ? `${p.period === 'year' ? 'YEARLY' : 'MONTHLY'} · RENEWS ${renews.toUpperCase()}` : 'ON'}
                </span>
              ) : (
                <button className="pill accent plan-go" disabled={busy !== null} onClick={() => void switchTo('creator')}>
                  {busy === 'creator' ? 'Starting…' : acc.userId ? `Start Creator · ${period === 'year' ? PRICES.year + '/yr' : PRICES.month + '/mo'}` : 'Sign in to upgrade'}
                </button>
              )
            }
          />

          <PlanCard
            id="free"
            current={p.plan === 'free'}
            title="Free"
            price="£0"
            per="to try it and finish a first project"
            lines={[
              '1 project',
              `${hours(PLAN_LIMITS.free.transcribeSeconds)} of transcripts to start`,
              `${PLAN_LIMITS.free.clipsMonth} social clips a month`,
              `Unlimited ideas and notes`,
              `Voice memos within ${size(PLAN_LIMITS.free.storage)} online`,
              `Invite ${PLAN_LIMITS.free.people} person, share links to anyone`,
            ]}
            action={
              p.plan === 'free' ? null : (
                <button className="chip sm" disabled={busy !== null} onClick={() => void switchTo('free')}>
                  {busy === 'free' ? 'Switching…' : 'Go back to Free'}
                </button>
              )
            }
          />

          <section className="card rise" style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 16 }}>
            <h2 className="eyebrow">{p.plan === 'creator' ? 'This month' : 'What you’ve used'}</h2>
            <PlanMeters />
          </section>

          <p className="muted" style={{ fontSize: 12, lineHeight: 1.5, margin: '0 4px' }}>
            Prices include VAT. Cancel any time. Real payments aren’t switched on yet, so this is a test and nothing is charged.
          </p>
        </main>
      </div>
      {toast}
    </div>
  )
}

function PlanCard(p: { id: PlanId; current: boolean; title: string; price: string; per: string; lines: string[]; action: React.ReactNode }) {
  return (
    <section className={'card plan-card rise' + (p.id === 'creator' ? ' creator' : '') + (p.current ? ' current' : '')}>
      <div className="row between" style={{ alignItems: 'baseline' }}>
        <h2 className="serif plan-name">{p.title}</h2>
        {p.current && <span className="plan-now mono">YOUR PLAN</span>}
      </div>
      <div className="row" style={{ alignItems: 'baseline', gap: 8 }}>
        <span className="plan-price">{p.price}</span>
        <span className="muted" style={{ fontSize: 12.5 }}>
          {p.per}
        </span>
      </div>
      <ul className="plan-lines">
        {p.lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      {p.action}
    </section>
  )
}
