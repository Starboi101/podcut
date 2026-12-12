import { Link } from 'react-router-dom'
import { useData } from '../lib/store'
import { haptic } from '../lib/util'

export type TabId = 'library' | 'ideas' | 'notes' | 'settings'

// Orbit: each tab is a little constellation of dots. The tab you're on lights up
// and slowly turns; New is the orange one in the middle of the island.
type Dot = [x: number, y: number, size: number]
const DOTS: Record<TabId | 'new', Dot[]> = {
  library: [[2, 2, 8], [14, 2, 8], [2, 14, 8], [14, 14, 8]],
  ideas: [[8, 1, 8], [1, 15, 7], [16, 15, 7]],
  notes: [[0, 9, 6], [9, 9, 6], [18, 9, 6]],
  new: [[8, 0, 8], [0, 8, 8], [16, 8, 8], [8, 16, 8]],
  settings: [[7, 7, 10], [0, 0, 4], [20, 20, 4]],
}

const TABS: { id: TabId; label: string; to: string }[] = [
  { id: 'library', label: 'library', to: '/' },
  { id: 'ideas', label: 'ideas', to: '/ideas' },
  { id: 'notes', label: 'notes', to: '/notes' },
  { id: 'settings', label: 'you', to: '/settings' },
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

export function TabBar({ current, onNew }: { current: TabId; onNew: () => void }) {
  const d = useData()
  const openNotes = d.notes.filter((n) => !n.done && !n.authorIsOwner).length
  const tab = (t: (typeof TABS)[number]) => (
    <Link key={t.id} to={t.to} replace className="orb-tab tap" aria-current={current === t.id ? 'page' : undefined} aria-label={t.id === 'settings' ? 'Settings' : undefined} onClick={() => haptic()}>
      <Constellation id={t.id} on={current === t.id} />
      <span className="orb-label">
        {t.label}
        {t.id === 'notes' && openNotes > 0 && (
          <sup className="mono" aria-label={`${openNotes} open notes from others`}>
            {openNotes}
          </sup>
        )}
      </span>
    </Link>
  )
  return (
    <nav className="island rise" aria-label="Main">
      {TABS.slice(0, 2).map(tab)}
      <button
        className="orb-tab tap"
        aria-label="New: record an idea, upload a cut, make a clip or a show"
        onClick={() => {
          haptic()
          onNew()
        }}
      >
        <Constellation id="new" on={false} />
        <span className="orb-label">new</span>
      </button>
      {TABS.slice(2).map(tab)}
    </nav>
  )
}
