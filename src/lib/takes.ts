// Recordings that aren't saved yet. Each second of a take is written to this
// device as it is recorded, so if the app closes, crashes or runs out of power
// the take is still here next time and can be kept or deleted.

import { createStore, delMany, entries, get, keys, set } from 'idb-keyval'
import { uid } from './util'

const db = createStore('podcut-takes', 'takes')

export type TakeFor = { kind: 'cut' | 'idea'; episodeId: string }
export interface Take extends TakeFor {
  id: string
  mime: string
  startedAt: number
  seconds: number // recorded so far, not counting pauses
}

const metaKey = (id: string) => `m:${id}`
const partKey = (id: string, n: number) => `c:${id}:${String(n).padStart(7, '0')}`

// Takes someone is recording or deciding on right now, here or in another tab,
// so they aren't offered as lost. The browser lets go of the lock if the page dies.
const busy = new Map<string, () => void>()
const lockName = (id: string) => `podcut.take.${id}`
export function holdTake(id: string) {
  if (busy.has(id)) return
  let letGo = () => {}
  const held = new Promise<void>((r) => (letGo = r))
  busy.set(id, letGo)
  void navigator.locks?.request(lockName(id), () => held).catch(() => {})
}
export function releaseTake(id: string) {
  busy.get(id)?.()
  busy.delete(id)
  changed()
}

const subs = new Set<() => void>()
const changed = () => subs.forEach((f) => f())
export const whenTakesChange = (f: () => void) => {
  subs.add(f)
  return () => void subs.delete(f)
}

export interface TakeWriter {
  id: string
  add: (part: Blob, seconds: number) => void
  drop: () => Promise<void>
}

/** Start keeping a take. A write that fails (no space) never stops the recording. */
export function keepTake(where: TakeFor, mime: string): TakeWriter {
  const meta: Take = { ...where, id: uid(), mime, startedAt: Date.now(), seconds: 0 }
  let n = 0
  let dropped = false
  let last: Promise<unknown> = Promise.resolve()
  holdTake(meta.id)
  return {
    id: meta.id,
    add: (part, seconds) => {
      if (dropped) return
      const k = partKey(meta.id, n++)
      last = last
        .then(async () => {
          if (dropped) return
          await set(k, part, db)
          await set(metaKey(meta.id), { ...meta, seconds }, db)
        })
        .catch(() => {})
    },
    drop: async () => {
      dropped = true
      await last
      await deleteTake(meta.id)
    },
  }
}

/** Takes left behind, newest first. */
export async function leftTakes(): Promise<Take[]> {
  const all = (await entries<string, Take | Blob>(db)).filter(([k]) => k.startsWith('m:')).map(([, v]) => v as Take)
  if (!all.length) return []
  const locks = await navigator.locks?.query().catch(() => null)
  const held = new Set((locks?.held ?? []).map((l) => l.name))
  return all.filter((t) => t.seconds >= 1 && !busy.has(t.id) && !held.has(lockName(t.id))).sort((a, b) => b.startedAt - a.startedAt)
}

export async function openTake(id: string): Promise<{ take: Take; blob: Blob } | null> {
  const take = await get<Take>(metaKey(id), db)
  if (!take) return null
  const parts = (await entries<string, Blob>(db))
    .filter(([k]) => k.startsWith(`c:${id}:`))
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([, v]) => v)
  return parts.length ? { take, blob: new Blob(parts, { type: take.mime }) } : null
}

export async function deleteTake(id: string) {
  const mine = (await keys<string>(db)).filter((k) => k === metaKey(id) || k.startsWith(`c:${id}:`))
  await delMany(mine, db)
  releaseTake(id)
}

/** The piece is gone: so are its unsaved takes. */
export async function deleteTakesOf(episodeId: string) {
  for (const [k, v] of await entries<string, Take>(db)) if (k.startsWith('m:') && v.episodeId === episodeId) await deleteTake(v.id)
}

export async function wipeTakes() {
  await delMany(await keys(db), db)
}

export const takeExt = (mime: string) => (mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm')
