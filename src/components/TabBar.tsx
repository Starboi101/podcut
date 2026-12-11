import { useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useData } from '../lib/store'
import { haptic } from '../lib/util'

export type TabId = 'library' | 'ideas' | 'notes' | 'settings'

const TABS: { id: TabId; label: string; to: string; icon: string }[] = [
  { id: 'library', label: 'Library', to: '/', icon: 'M4 5h4v14H4zM10 5h4v14h-4zM16.5 5.5l3.5 1-3.5 13-3.5-1z' },
  { id: 'ideas', label: 'Ideas', to: '/ideas', icon: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3' },
  { id: 'notes', label: 'Notes', to: '/notes', icon: 'M4 5h16v11H9l-5 4z' },
  { id: 'settings', label: 'Settings', to: '/settings', icon: 'M4 7h10M18 7h2M4 17h4M12 17h8M14 5v4M8 15v4' },
]

// Remembered so the highlight can glide from the previous tab after navigating.
let lastX: number | null = null

// A floating bar at the bottom of the main screens, with New in the middle.
export function TabBar({ current, onNew }: { current: TabId; onNew: () => void }) {
  const d = useData()
  const ref = useRef<HTMLElement>(null)
  const [x, setX] = useState<number | null>(lastX)
  const openNotes = d.notes.filter((n) => !n.done && !n.authorIsOwner).length
  useLayoutEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!el) return
    const target = el.offsetLeft + el.offsetWidth / 2
    lastX = target
    const f = requestAnimationFrame(() => setX(target))
    return () => cancelAnimationFrame(f)
  }, [current])
  const tab = (t: (typeof TABS)[number]) => (
    <Link key={t.id} to={t.to} replace className="tab tap" aria-current={current === t.id ? 'page' : undefined} onClick={() => haptic()}>
      <span style={{ position: 'relative' }}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={t.icon} />
        </svg>
        {t.id === 'notes' && openNotes > 0 && (
          <span className="mono" aria-label={`${openNotes} open notes from others`} style={{ position: 'absolute', top: -5, right: -9, minWidth: 16, height: 16, padding: '0 4px', borderRadius: 8, background: 'var(--accent)', color: '#fff', fontSize: 9.5, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {openNotes}
          </span>
        )}
      </span>
      <span>{t.label}</span>
    </Link>
  )
  return (
    <nav ref={ref} className="tabbar rise" aria-label="Main">
      {x !== null && <span className="tab-glow" style={{ left: x }} aria-hidden="true" />}
      {tab(TABS[0]!)}
      {tab(TABS[1]!)}
      <button
        className="tab-new"
        aria-label="New: record an idea, upload a cut, make a clip or a show"
        onClick={() => {
          haptic()
          onNew()
        }}
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
          <path d="M12 5v14M5 12h14" />
        </svg>
      </button>
      {tab(TABS[2]!)}
      {tab(TABS[3]!)}
    </nav>
  )
}
