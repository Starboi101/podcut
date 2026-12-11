import { useEffect, useRef, useState, type ReactNode } from 'react'

// Keeps a sheet mounted for a moment after closing so it can slide away.
export function useClosing(open: boolean, ms = 300) {
  const [shown, setShown] = useState(open)
  const [closing, setClosing] = useState(false)
  useEffect(() => {
    if (open) {
      setShown(true)
      setClosing(false)
      return
    }
    if (!shown) return
    setClosing(true)
    const t = setTimeout(() => {
      setShown(false)
      setClosing(false)
    }, ms)
    return () => clearTimeout(t)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  return { shown, closing }
}

export function Sheet({ open, onClose, label, children }: { open: boolean; onClose: () => void; label: string; children: ReactNode }) {
  const { shown, closing } = useClosing(open)
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<{ y: number; dy: number } | null>(null)
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open, onClose])
  if (!shown) return null
  // Pull the sheet down by its top to dismiss it.
  const start = (y: number) => {
    if ((ref.current?.scrollTop ?? 0) > 0) return
    drag.current = { y, dy: 0 }
  }
  const move = (y: number) => {
    if (!drag.current || !ref.current) return
    drag.current.dy = Math.max(0, y - drag.current.y)
    ref.current.style.transition = 'none'
    ref.current.style.transform = `translateY(${drag.current.dy}px)`
  }
  const end = () => {
    if (!drag.current || !ref.current) return
    const far = drag.current.dy > 110
    ref.current.style.transition = 'transform .4s var(--spring)'
    ref.current.style.transform = far ? 'translateY(100%)' : ''
    drag.current = null
    if (far) setTimeout(onClose, 200)
  }
  return (
    <>
      <button className={'backdrop' + (closing ? ' closing' : '')} aria-label="Close" onClick={onClose} />
      <div
        ref={ref}
        className={'sheet' + (closing ? ' closing' : '')}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onTouchStart={(e) => start(e.touches[0]!.clientY)}
        onTouchMove={(e) => move(e.touches[0]!.clientY)}
        onTouchEnd={end}
      >
        <div className="grabber" aria-hidden="true" />
        {children}
      </div>
    </>
  )
}
