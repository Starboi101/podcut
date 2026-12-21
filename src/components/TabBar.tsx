import { Link } from 'react-router-dom'
import { useUnseenIdeaNotes, useUnseenNotes, useUnseenSuggestions } from '../lib/store'
import { useTeams } from '../lib/teams'
import { haptic } from '../lib/util'

export type TabId = 'library' | 'ideas' | 'notes' | 'teams'

// Orbit: each tab is a little constellation of dots. The tab you're on lights up
// and slowly turns. New sits beside the glass island as a glass button with red dots.
type Dot = [x: number, y: number, size: number]
const DOTS: Record<TabId | 'new', Dot[]> = {
  library: [[2, 2, 8], [14, 2, 8], [2, 14, 8], [14, 14, 8]],
  ideas: [[8, 1, 8], [1, 15, 7], [16, 15, 7]],
  notes: [[0, 9, 6], [9, 9, 6], [18, 9, 6]],
  new: [[8, 0, 8], [0, 8, 8], [16, 8, 8], [8, 16, 8]],
  // An arch of four: people around a table.
  teams: [[0, 15, 6], [5, 5, 6], [13, 5, 6], [18, 15, 6]],
}

const TABS: { id: TabId; label: string; to: string }[] = [
  { id: 'library', label: 'library', to: '/' },
  { id: 'ideas', label: 'ideas', to: '/ideas' },
  { id: 'notes', label: 'notes', to: '/notes' },
  { id: 'teams', label: 'teams', to: '/teams' },
]

export function Constellation({ id, on }: { id: TabId | 'new'; on: boolean }) {
  return (
    <span className={'orb-icon' + (on ? ' on' : '') + (id === 'new' ? ' new' : '')} aria-hidden="true">
      {DOTS[id].map(([x, y, s], i) => (
        <i key={i} style={{ left: x, top: y, width: s, height: s }} />
      ))}
    </span>
  )
}

export function TabBar({ current, onNew }: { current: TabId | null; onNew: () => void }) {
  const openNotes = useUnseenNotes().length + useUnseenSuggestions().length
  const invites = useTeams().invites.length
  const ideaNotes = useUnseenIdeaNotes().length
  const tab = (t: (typeof TABS)[number]) => (
    <Link key={t.id} to={t.to} replace className="orb-tab tap" aria-current={current === t.id ? 'page' : undefined} onClick={() => haptic()}>
      <Constellation id={t.id} on={current === t.id} />
      <span className="orb-label">
        {t.label}
        {t.id === 'notes' && openNotes > 0 && (
          <sup className="mono" aria-label={`${openNotes} new ${openNotes === 1 ? 'note' : 'notes'}`}>
            {openNotes}
          </sup>
        )}
        {t.id === 'ideas' && ideaNotes > 0 && (
          <sup className="mono" aria-label={`${ideaNotes} new ${ideaNotes === 1 ? 'note' : 'notes'} on ideas`}>
            {ideaNotes}
          </sup>
        )}
        {t.id === 'teams' && invites > 0 && <i className="orb-dot" aria-label={`${invites} new ${invites === 1 ? 'invite' : 'invites'}`} />}
      </span>
    </Link>
  )
  return (
    <>
      <nav className="island rise" aria-label="Main">
        {TABS.map(tab)}
      </nav>
      <button
        className="island-new rise"
        aria-label="New: record an idea, upload a cut, make a clip or start something"
        onClick={() => {
          haptic()
          onNew()
        }}
      >
        <Constellation id="new" on={false} />
      </button>
    </>
  )
}
