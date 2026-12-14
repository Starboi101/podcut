import { useEffect, useRef, type PointerEvent as RPointerEvent, type MouseEvent as RMouseEvent, type RefObject } from 'react'
import { useBack } from './back'
import { clamp, clearStyles, reduceMotion, setEntry, styleAll } from './motion'
import { haptic } from './util'

type DragOpts = {
  axis: 'x' | 'y'
  // Elements (by selector) where a drag should not begin, e.g. a seek bar.
  ignore?: string
  onStart?: () => void
  onMove: (d: number) => void
  // v is speed in px per ms, signed along the axis.
  onEnd: (d: number, v: number) => void
}

// A one-axis drag that follows the finger (or mouse) and leaves taps alone.
// Works with pointer events, so it behaves the same on a phone and a Mac.
export function useDrag(o: DragOpts) {
  const opts = useRef(o)
  useEffect(() => {
    opts.current = o
  })
  const swallowClick = useRef(false)

  const onPointerDown = (e: RPointerEvent) => {
    if (e.button !== 0) return
    const target = e.target as HTMLElement
    if (o.ignore && target.closest(o.ignore)) return
    if (target.closest('input, textarea, select')) return
    const sx = e.clientX
    const sy = e.clientY
    let active = false
    let last = { d: 0, t: performance.now() }
    let v = 0
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - sx
      const dy = ev.clientY - sy
      const main = opts.current.axis === 'y' ? dy : dx
      const cross = opts.current.axis === 'y' ? dx : dy
      if (!active) {
        if (Math.abs(cross) > 10 && Math.abs(cross) > Math.abs(main)) return stop()
        if (Math.abs(main) < 8) return
        active = true
        opts.current.onStart?.()
      }
      const now = performance.now()
      if (now > last.t) v = v * 0.4 + ((main - last.d) / (now - last.t)) * 0.6
      last = { d: main, t: now }
      opts.current.onMove(main)
    }
    const up = () => {
      if (active) {
        swallowClick.current = true
        setTimeout(() => (swallowClick.current = false), 50)
        opts.current.onEnd(last.d, performance.now() - last.t > 80 ? 0 : v)
      }
      stop()
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  const onClickCapture = (e: RMouseEvent) => {
    if (!swallowClick.current) return
    e.preventDefault()
    e.stopPropagation()
  }
  return { onPointerDown, onClickCapture }
}

// ---- Screens that wait behind -----------------------------------------------

const SPRING = 'cubic-bezier(.16,1,.3,1)'
const KEYS = ['transform', 'opacity', 'filter', 'transition', 'display', 'borderRadius', 'visibility', 'boxShadow']

export function parts(from: HTMLElement | null, ghost: string) {
  const frame = from?.closest<HTMLElement>('.frame') ?? null
  return {
    frame,
    page: frame?.querySelector<HTMLElement>(':scope > .page') ?? null,
    backdrop: frame?.querySelector<HTMLElement>(':scope > .backdrop') ?? null,
    ghost: frame?.querySelector<HTMLElement>(`:scope > .ghost[data-ghost="${ghost}"]`) ?? null,
  }
}

// Where the ghost sits for a progress p from 0 (far back) to 1 (about to take over).
export function ghostAt(g: HTMLElement | null, p: number, shiftX = 0) {
  if (!g) return
  styleAll([g], {
    display: 'block',
    transform: `translateX(${shiftX * (1 - p)}%) scale(${0.86 + 0.105 * p})`,
    filter: `blur(${(1 - p) * 8}px) brightness(${0.45 + 0.55 * p})`,
    opacity: String(0.35 + 0.65 * p),
  })
}

export function animate(els: (HTMLElement | null)[], ms = 420) {
  styleAll(els, { transition: `transform ${ms}ms ${SPRING}, opacity ${ms * 0.8}ms ease, filter ${ms}ms ease, border-radius ${ms}ms ${SPRING}` })
}

export function reset(els: (HTMLElement | null)[], after = 0) {
  const go = () => clearStyles(els, KEYS)
  if (after) setTimeout(go, after)
  else go()
}

// Hand over to the real screen once the ghost has come forward.
export function takeOver(go: () => void, ms = 300) {
  haptic()
  setTimeout(() => {
    setEntry('settle')
    go()
  }, reduceMotion() ? 0 : ms)
}

// ---- Swipe in from the left edge to go back --------------------------------

// Touch only: a mouse has no edge to swipe from. The page follows the finger
// and a light screen waits behind it. It goes back to the screen the person
// came from (the Library if there's none).
export function useEdgeBack(frame: RefObject<HTMLElement | null>, fallback = '/', enabled = true) {
  const back = useBack(fallback)
  useEffect(() => {
    const el = frame.current
    if (!el || !enabled) return
    let s: { x: number; y: number; on: boolean; last: number; t: number; v: number } | null = null
    let p = parts(null, 'library')
    const start = (e: TouchEvent) => {
      const t = e.touches[0]!
      const left = el.getBoundingClientRect().left
      if (e.touches.length > 1 || t.clientX - left > 24) return
      if (el.querySelector(':scope > .backdrop')) return
      s = { x: t.clientX, y: t.clientY, on: false, last: 0, t: performance.now(), v: 0 }
    }
    const move = (e: TouchEvent) => {
      if (!s) return
      const t = e.touches[0]!
      const dx = t.clientX - s.x
      const dy = t.clientY - s.y
      if (!s.on) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) return void (s = null)
        if (dx < 10) return
        s.on = true
        p = parts(el.firstElementChild as HTMLElement, 'library')
        styleAll([p.page, p.ghost], { transition: 'none' })
        styleAll([p.page], { boxShadow: '-12px 0 40px rgba(0,0,0,.35)' })
      }
      e.preventDefault()
      const now = performance.now()
      s.v = (dx - s.last) / Math.max(1, now - s.t)
      s.last = dx
      s.t = now
      const w = el.clientWidth
      const x = clamp(dx, 0, w)
      styleAll([p.page], { transform: `translateX(${x}px)`, borderRadius: `${clamp(x / 6, 0, 28)}px` })
      ghostAt(p.ghost, x / w, -12)
    }
    const end = () => {
      if (!s?.on) return void (s = null)
      const w = el.clientWidth
      const go = s.last > w * 0.35 || s.v > 0.5
      animate([p.page, p.ghost], 380)
      if (go) {
        styleAll([p.page], { transform: `translateX(${w + 40}px)` })
        ghostAt(p.ghost, 1)
        takeOver(back, 260)
      } else {
        styleAll([p.page], { transform: 'translateX(0)', borderRadius: '0px' })
        ghostAt(p.ghost, 0, -12)
        reset([p.page, p.ghost], 400)
      }
      s = null
    }
    el.addEventListener('touchstart', start, { passive: true })
    el.addEventListener('touchmove', move, { passive: false })
    el.addEventListener('touchend', end)
    el.addEventListener('touchcancel', end)
    return () => {
      el.removeEventListener('touchstart', start)
      el.removeEventListener('touchmove', move)
      el.removeEventListener('touchend', end)
      el.removeEventListener('touchcancel', end)
    }
  }, [frame, back, enabled])
}
