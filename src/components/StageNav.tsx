import { useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Stage } from '../lib/types'

// Remembered so the pill can slide from the previous stage after navigating.
let lastPill: { left: number; width: number } | null = null

// Ideas / Rough cut / Edit switcher with a pill that slides between them.
export function StageNav({ episodeId, current }: { episodeId: string; current: Stage }) {
  const ref = useRef<HTMLElement>(null)
  const [pill, setPill] = useState<{ left: number; width: number } | null>(lastPill)
  const items: [Stage, string, string][] = [
    ['ideas', 'Ideas', `/e/${episodeId}/ideas`],
    ['cut', 'Rough cut', `/e/${episodeId}/cut`],
    ['edit', 'Edit', `/e/${episodeId}/edit`],
  ]
  useLayoutEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!el) return
    const target = { left: el.offsetLeft, width: el.offsetWidth }
    lastPill = target
    const f = requestAnimationFrame(() => setPill(target))
    return () => cancelAnimationFrame(f)
  }, [current])
  return (
    <nav ref={ref} className="seg" aria-label="Stage" style={{ marginRight: 'auto' }}>
      {pill && <span className="seg-pill" style={pill} aria-hidden="true" />}
      {items.map(([id, label, to]) => (
        <Link key={id} to={to} replace aria-current={current === id ? 'page' : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  )
}
