import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAccount } from '../lib/cloud'
import { closeUpgrade, hours, refreshPlan, PLAN_LIMITS, PRICES, size, transcribeLeft, useAsking, usePlan, type Why } from '../lib/plans'
import { Sheet } from './Sheet'

// Shown wherever a Free limit is reached. One line on why, one on what
// Creator gives, then the plans page.
export function UpgradeSheet() {
  const { userId } = useAccount()
  useEffect(() => {
    void refreshPlan()
  }, [userId])
  const why = useAsking()
  const p = usePlan()
  const nav = useNavigate()
  const c = PLAN_LIMITS.creator
  const onCreator = p.plan === 'creator'
  const say: Record<Why, [string, string]> = {
    projects: ['Free has room for one project', 'Creator has unlimited projects. Ideas and notes stay unlimited on Free.'],
    transcribe: [
      transcribeLeft() < 60 ? 'Your transcript time is used up' : `${hours(transcribeLeft())} of transcript time left`,
      onCreator ? `Creator gets ${hours(c.transcribeSeconds)} a month. It fills up again on the 1st.` : `Creator gets ${hours(c.transcribeSeconds)} of transcripts every month.`,
    ],
    clips: [
      `That’s your ${p.limits.clipsMonth} clips this month`,
      onCreator ? 'More clips on the 1st of next month.' : `Creator makes ${c.clipsMonth} social clips a month.`,
    ],
    mark: ['Free clips carry a small Audilio mark', 'Clips made on Creator are clean, with no mark.'],
    storage: ['Your online space is full', `Creator keeps ${size(c.storage)} of audio online, with recordings up to 3 hours.`],
    people: [
      `Free lets you invite ${p.limits.people} person`,
      onCreator ? `Creator works with up to ${c.people} people. Bigger teams come later.` : `Creator lets you invite up to ${c.people} people.`,
    ],
  }
  const [title, line] = why ? say[why] : ['', '']
  return (
    <div className="upgrade-layer">
    <Sheet open={why !== null} onClose={closeUpgrade} label="Upgrade">
      <span className="plan-test mono" style={{ alignSelf: 'flex-start' }}>
        TEST MODE
      </span>
      <h2 style={{ marginTop: 10 }}>{title}</h2>
      <p>{line}</p>
      {!onCreator && (
        <div className="row" style={{ gap: 8, alignItems: 'baseline', margin: '4px 0 14px' }}>
          <span className="plan-price">{PRICES.month}</span>
          <span className="muted" style={{ fontSize: 12.5 }}>
            a month, or {PRICES.year} a year
          </span>
        </div>
      )}
      <div className="row" style={{ gap: 8 }}>
        {!onCreator && (
          <button
            className="pill accent"
            style={{ flex: 1, height: 44 }}
            onClick={() => {
              closeUpgrade()
              nav('/plans')
            }}
          >
            See Creator
          </button>
        )}
        <button className="pill soft" style={{ flex: onCreator ? 1 : undefined, height: 44 }} onClick={closeUpgrade}>
          {onCreator ? 'OK' : 'Not now'}
        </button>
      </div>
    </Sheet>
    </div>
  )
}

