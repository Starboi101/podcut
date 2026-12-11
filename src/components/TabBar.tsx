import { Link } from 'react-router-dom'
import { useData } from '../lib/store'
import { haptic } from '../lib/util'

export type TabId = 'library' | 'ideas' | 'notes' | 'settings'

// Words instead of icons: the tab you're on stands upright with a hand-drawn squiggle.
const TABS: { id: TabId; label: string; to: string }[] = [
  { id: 'library', label: 'library', to: '/' },
  { id: 'ideas', label: 'ideas', to: '/ideas' },
  { id: 'notes', label: 'notes', to: '/notes' },
  { id: 'settings', label: 'you', to: '/settings' },
]

export function Squiggle({ width = 40 }: { width?: number }) {
  return (
    <svg className="squiggle" width={width} height="8" viewBox="0 0 40 8" preserveAspectRatio="none" aria-hidden="true">
      <path d="M2 5c4-4 7 2 11-1s7-3 11 0 8 2 14-2" />
    </svg>
  )
}

// The island: one dark capsule for the menu, with New floating beside it.
export function TabBar({ current, onNew }: { current: TabId; onNew: () => void }) {
  const d = useData()
  const openNotes = d.notes.filter((n) => !n.done && !n.authorIsOwner).length
  return (
    <>
      <nav className="island rise" aria-label="Main">
        {TABS.map((t) => (
          <Link key={t.id} to={t.to} replace className="word-tab tap" aria-current={current === t.id ? 'page' : undefined} aria-label={t.id === 'settings' ? 'Settings' : undefined} onClick={() => haptic()}>
            <span className="word-tab-label">
              {t.label}
              {t.id === 'notes' && openNotes > 0 && (
                <sup className="mono" aria-label={`${openNotes} open notes from others`}>
                  {openNotes}
                </sup>
              )}
            </span>
            {current === t.id && <Squiggle />}
          </Link>
        ))}
      </nav>
      <button
        className="island-new rise"
        aria-label="New: record an idea, upload a cut, make a clip or a show"
        onClick={() => {
          haptic()
          onNew()
        }}
      >
        +
      </button>
    </>
  )
}
