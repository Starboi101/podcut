import { useSyncExternalStore } from 'react'

// Laptops, desktops and tablets on their side: room for panels next to each
// other. Keep in step with the 900px rules in wide.css.
const query = window.matchMedia('(min-width: 900px) and (min-height: 500px)')

const subscribe = (f: () => void) => {
  query.addEventListener('change', f)
  return () => query.removeEventListener('change', f)
}

export const isWide = () => query.matches
export const useWide = () => useSyncExternalStore(subscribe, isWide)
