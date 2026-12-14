import { useCallback } from 'react'
import { useNavigate } from 'react-router-dom'

// True when there is an earlier screen of ours to go back to. React Router
// numbers each entry it pushes (history.state.idx); 0 means this is the first
// screen opened in this tab, e.g. a link or a fresh launch.
export function canGoBack() {
  const idx = (window.history.state as { idx?: number } | null)?.idx
  return typeof idx === 'number' && idx > 0
}

// Back to wherever the person came from; the Library only when there's nowhere.
export function useBack(fallback = '/') {
  const nav = useNavigate()
  return useCallback(() => {
    if (canGoBack()) nav(-1)
    else nav(fallback, { replace: true })
  }, [nav, fallback])
}
