// Small hand-drawn marks that say "you can change this" without a stock icon.

// A red nib with a short ink stroke trailing off it. Sits after an editable title.
export function EditMark({ size = 20, onDark }: { size?: number; onDark?: boolean }) {
  return (
    <span className={'edit-mark' + (onDark ? ' dark' : '')} style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 20 20" width={size * 0.72} height={size * 0.72}>
        <path className="em-ink" d="M3 16.5c2-1.6 3.2-.2 4.6-1.2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M8.4 13.6l1.1-3.9 5.6-5.6a1.6 1.6 0 0 1 2.3 2.3l-5.6 5.6z" fill="currentColor" />
        <circle cx="12.4" cy="9.6" r="0.9" fill="var(--edit-mark-bg, #fbe6dd)" />
      </svg>
    </span>
  )
}

// A dot hopping over into a box: "move this somewhere else".
export function HopMark({ size = 14 }: { size?: number }) {
  return (
    <svg className="hop-mark" viewBox="0 0 20 20" width={size} height={size} aria-hidden="true">
      <path d="M3.5 12.5C4.5 6 10 4 13.6 8.2" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeDasharray="0.1 3.2" />
      <path d="M10.5 11.5h7v5.5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <circle className="hop-dot" cx="14" cy="9" r="2" fill="#e8542a" />
    </svg>
  )
}
