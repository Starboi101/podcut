import { getPrefs } from './prefs'
export const uid = (n = 12) => {
  const a = new Uint8Array(n)
  crypto.getRandomValues(a)
  return Array.from(a, (b) => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('')
}

export const fmt = (s: number) => {
  s = Math.max(0, Math.floor(s || 0))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

export const when = (t: number) => {
  const d = new Date(t)
  const now = new Date()
  const day = 86400000
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  if (t >= startToday) return 'today'
  if (t >= startToday - day) return 'yesterday'
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?'

export const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

// Cover art palettes taken from the mock-up: background, big circle, ring.
export const COVER_PALETTES = [
  { bg: '#1E1D1B', a: '#B4441A', b: '#E9C9A8' },
  { bg: '#1D2A3A', a: '#8FB3D9', b: '#F2E6C9' },
  { bg: '#2E3A2A', a: '#BFC9A8', b: '#F0A27C' },
  { bg: '#3A2430', a: '#E3A6B4', b: '#F5E3C4' },
  { bg: '#2B2B3F', a: '#C9B6F2', b: '#F0A27C' },
  { bg: '#3A3224', a: '#E9C46A', b: '#DDEFEC' },
]

export const haptic = () => {
  if (!getPrefs().buzz) return
  try {
    navigator.vibrate?.(8)
  } catch {
    /* not supported */
  }
}

// The share link for an episode. It points at this same app, so it opens the
// listener view. (Until online storage exists it only works on this device.)
export const shareUrl = (slug: string) => `${location.origin}${location.pathname}#/l/${slug}`

export const boardUrl = (slug: string) => `${location.origin}${location.pathname}#/i/${slug}`

// Saved settings that can't break the app: a full or blocked localStorage
// (Safari does both) or an odd value left by an older version falls back
// instead of throwing while the app starts.
export function readJSON<T>(key: string, fallback: T, ok: (v: unknown) => boolean = (v) => typeof v === typeof fallback && Array.isArray(v) === Array.isArray(fallback)): T {
  try {
    const raw = localStorage.getItem(key)
    if (raw == null) return fallback
    const v: unknown = JSON.parse(raw)
    return v !== null && ok(v) ? (v as T) : fallback
  } catch {
    return fallback
  }
}

export function saveLocal(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Full or blocked: keep going, it's only remembered for this visit.
  }
}

// A first-seen time, stored once.
export function stampOnce(key: string) {
  const now = Date.now()
  let v = NaN
  try {
    v = Number(localStorage.getItem(key) ?? NaN)
  } catch {
    /* blocked */
  }
  if (Number.isFinite(v) && v > 0) return v
  saveLocal(key, String(now))
  return now
}
