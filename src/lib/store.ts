// Local storage for the prototype. Everything is kept on this device in
// IndexedDB (records plus audio files). The rest of the app only talks to the
// functions exported here, so they can later be pointed at an online backend
// (Supabase) without changing the screens.

import { createStore, get, set, del } from 'idb-keyval'
import { useSyncExternalStore } from 'react'
import type { Episode, Idea, Member, Note, Show, Version } from './types'
import { uid } from './util'

const records = createStore('podcut', 'records')
const audio = createStore('podcut-audio', 'audio')

export interface Data {
  ready: boolean
  me: { id: string; name: string }
  shows: Show[]
  members: Member[]
  episodes: Episode[]
  ideas: Idea[]
  versions: Version[]
  notes: Note[]
}

type Coll = 'shows' | 'members' | 'episodes' | 'ideas' | 'versions' | 'notes'
const COLLS: Coll[] = ['shows', 'members', 'episodes', 'ideas', 'versions', 'notes']

let data: Data = {
  ready: false,
  me: { id: '', name: 'You' },
  shows: [],
  members: [],
  episodes: [],
  ideas: [],
  versions: [],
  notes: [],
}
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export async function load() {
  let me = await get<Data['me']>('me', records)
  if (!me) {
    me = { id: uid(), name: 'You' }
    await set('me', me, records)
  }
  const next: Data = { ...data, me, ready: true }
  for (const c of COLLS) (next[c] as unknown[]) = (await get(c, records)) ?? []
  data = next
  emit()
}

export const useData = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => data,
  )

export const getData = () => data

async function write<C extends Coll>(c: C, list: Data[C]) {
  data = { ...data, [c]: list }
  emit()
  await set(c, list, records)
}

async function upsert<C extends Coll>(c: C, item: Data[C][number]) {
  const list = data[c] as { id: string }[]
  const i = list.findIndex((x) => x.id === item.id)
  const next = i < 0 ? [...list, item] : list.map((x, k) => (k === i ? item : x))
  await write(c, next as Data[C])
}

async function remove<C extends Coll>(c: C, id: string) {
  await write(c, (data[c] as { id: string }[]).filter((x) => x.id !== id) as Data[C])
}

// ---- Shows -----------------------------------------------------------------

export async function createShow(name: string, palette?: number) {
  const now = Date.now()
  const show: Show = {
    id: uid(),
    ownerId: data.me.id,
    name: name.trim() || 'Untitled show',
    palette: palette ?? data.shows.length % 6,
    createdAt: now,
  }
  await upsert('shows', show)
  const member: Member = { id: uid(), showId: show.id, userId: data.me.id, role: 'owner', createdAt: now }
  await upsert('members', member)
  return show
}

export const saveShow = (s: Show) => upsert('shows', s)

export async function deleteShow(id: string) {
  for (const e of data.episodes.filter((e) => e.showId === id)) await deleteEpisode(e.id)
  for (const i of data.ideas.filter((i) => i.showId === id)) await deleteIdea(i)
  await write('members', data.members.filter((m) => m.showId !== id))
  await remove('shows', id)
}

// ---- Episodes --------------------------------------------------------------

export async function createEpisode(showId: string, title: string, stage: Episode['stage'] = 'ideas') {
  const now = Date.now()
  const ep: Episode = {
    id: uid(),
    showId,
    ownerId: data.me.id,
    title: title.trim() || 'Untitled episode',
    stage,
    shareSlug: uid(8),
    shareAccess: 'link',
    allowDownloads: false,
    liveVersionId: null,
    createdAt: now,
    updatedAt: now,
  }
  await upsert('episodes', ep)
  return ep
}

export const saveEpisode = (e: Episode) => upsert('episodes', { ...e, updatedAt: Date.now() })

export async function touchEpisode(id: string) {
  const e = data.episodes.find((x) => x.id === id)
  if (e) await saveEpisode(e)
}

export async function deleteEpisode(id: string) {
  for (const v of data.versions.filter((v) => v.episodeId === id)) await deleteAudio(v.audioKey)
  for (const i of data.ideas.filter((i) => i.episodeId === id)) if (i.audioKey) await deleteAudio(i.audioKey)
  await write('versions', data.versions.filter((v) => v.episodeId !== id))
  await write('ideas', data.ideas.filter((i) => i.episodeId !== id))
  await write('notes', data.notes.filter((n) => n.episodeId !== id))
  await remove('episodes', id)
}

// ---- Ideas -----------------------------------------------------------------

export async function saveIdea(i: Idea) {
  await upsert('ideas', i)
  await touchEpisode(i.episodeId)
}

export async function deleteIdea(i: Idea) {
  if (i.audioKey) await deleteAudio(i.audioKey)
  await remove('ideas', i.id)
}

// ---- Versions and notes -----------------------------------------------------

export const saveVersion = (v: Version) => upsert('versions', v)

export const saveNote = (n: Note) => upsert('notes', n)

export const deleteNote = (id: string) => remove('notes', id)

// ---- Audio files -------------------------------------------------------------

export async function putAudio(blob: Blob) {
  const key = uid(16)
  await set(key, blob, audio)
  return key
}

export const getAudio = (key: string) => get<Blob>(key, audio)

export const deleteAudio = (key: string) => del(key, audio)

const urlCache = new Map<string, string>()
export async function audioUrl(key: string) {
  const hit = urlCache.get(key)
  if (hit) return hit
  const blob = await getAudio(key)
  if (!blob) return null
  const url = URL.createObjectURL(blob)
  urlCache.set(key, url)
  return url
}

// ---- Listener name (people opening a share link) ------------------------------

export const listenerName = {
  get: () => localStorage.getItem('podcut.listenerName') ?? '',
  set: (n: string) => localStorage.setItem('podcut.listenerName', n),
}

export async function setMyName(name: string) {
  const me = { ...data.me, name: name.trim() || 'You' }
  data = { ...data, me }
  emit()
  await set('me', me, records)
}
