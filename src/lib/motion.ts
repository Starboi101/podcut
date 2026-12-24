import { useLayoutEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'

// How the next screen should arrive. Set by a gesture just before it navigates,
// otherwise worked out from where we came from and where we are going.
export type Entry = 'first' | 'push' | 'pop' | 'left' | 'right' | 'settle'

let intent: Entry | null = null
let intentAt = 0
export function setEntry(e: Entry) {
  intent = e
  intentAt = performance.now()
}

const TABS = ['/', '/ideas', '/notes', '/teams']
const STAGES = ['ideas', 'cut', 'edit']

function rank(path: string): { depth: number; side: number } {
  const tab = TABS.indexOf(path)
  if (tab >= 0) return { depth: 0, side: tab }
  const m = path.match(/^\/e\/[^/]+\/(\w+)/)
  if (m) {
    const s = STAGES.indexOf(m[1]!)
    return s >= 0 ? { depth: 1, side: s } : { depth: 2, side: 0 }
  }
  return { depth: 1, side: 0 }
}

function entryFor(from: string | null, to: string): Entry {
  if (intent && performance.now() - intentAt < 1500) {
    const e = intent
    intent = null
    return e
  }
  if (from === null) return 'first'
  const a = rank(from)
  const b = rank(to)
  if (b.depth > a.depth) return 'push'
  if (b.depth < a.depth) return 'pop'
  return b.side >= a.side ? 'right' : 'left'
}

// A short name for each screen, for layout rules that differ by screen:
// library, ideas, notes, teams, settings, plans, e-ideas, e-cut, e-edit…
const screenOf = (path: string) => {
  const m = path.match(/^\/e\/[^/]+\/(\w+)/)
  return m ? `e-${m[1]}` : path.split('/')[1] || 'library'
}

// Sits once inside the router. Marks <html data-enter="…"> before the new
// screen paints, and the CSS picks the matching entrance. <html data-screen>
// names the screen that's showing.
export function MotionDirector() {
  const { pathname } = useLocation()
  const prev = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (prev.current === pathname) return
    document.documentElement.dataset.enter = entryFor(prev.current, pathname)
    document.documentElement.dataset.screen = screenOf(pathname)
    prev.current = pathname
  }, [pathname])
  return null
}

// ---- Drag helpers shared by the gestures -----------------------------------

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

// Rubber-band past a limit, like iOS.
export const rubber = (v: number, limit: number) => (Math.abs(v) <= limit ? v : Math.sign(v) * (limit + (Math.abs(v) - limit) * 0.25))

export function styleAll(els: (HTMLElement | null | undefined)[], css: Partial<CSSStyleDeclaration>) {
  for (const el of els) if (el) Object.assign(el.style, css)
}

export function clearStyles(els: (HTMLElement | null | undefined)[], keys: string[]) {
  for (const el of els) if (el) for (const k of keys) el.style.removeProperty(k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()))
}

export const reduceMotion = () => document.documentElement.classList.contains('still') || (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false)
