import { useSyncExternalStore } from 'react'

// Small app settings chosen on the You page. Kept on this device only.
export interface Prefs {
  speed: number // speed every player starts at
  skip: 10 | 15 | 30 // seconds the skip buttons jump when a cut has no transcript
  cleanMic: boolean // let the phone take out hum, hiss and echo while recording
  awake: boolean // keep the screen on while recording
  autoTranscript: boolean // new cuts get a transcript without asking
  still: boolean // calmer motion: no slides, springs or fades
  buzz: boolean // tiny vibrations on taps (Android)
  scriptSize: number // script text size when reading while recording (px)
  scriptFollow: 'voice' | 'pace' // the script follows the voice, or moves at a steady pace
  scriptWpm: number // the steady pace, in words a minute
}

const KEY = 'podcut.prefs'
const DEFAULTS: Prefs = { speed: 1, skip: 15, cleanMic: false, awake: true, autoTranscript: true, still: false, buzz: true, scriptSize: 26, scriptFollow: 'voice', scriptWpm: 150 }

function saved(): Partial<Prefs> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Partial<Prefs>) : {}
  } catch {
    return {}
  }
}

let prefs: Prefs = { ...DEFAULTS, ...saved() }
const subs = new Set<() => void>()

const applyStill = () => document.documentElement.classList.toggle('still', prefs.still)
if (typeof document !== 'undefined') applyStill()

export const getPrefs = () => prefs
export function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]) {
  prefs = { ...prefs, [key]: value }
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs))
  } catch {
    /* private mode: keep it for this visit */
  }
  applyStill()
  subs.forEach((f) => f())
}
export const usePrefs = () =>
  useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => prefs,
  )
