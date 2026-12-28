// The app's data. Everything is kept on this device in IndexedDB (records plus
// audio files) so it works offline and feels instant. When you're signed in,
// every change is also sent to Supabase (cloud.ts) and pulled back on your
// other devices; share links read from there so they open for anyone.
// The rest of the app only talks to the functions exported here.

import { createStore, get, set, del } from 'idb-keyval'
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import * as cloud from './cloud'
import * as teams from './teams'
import { exampleAudio } from './audio'
import { compressVoice, smallSize } from './compress'
import { deleteTakesOf, wipeTakes } from './takes'
import type { Episode, Idea, IdeaNote, Kind, Member, Note, Show, Suggestion, Version } from './types'
import { threadsOf } from './notes'
import { readJSON, saveLocal, stampOnce, uid } from './util'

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
  suggestions: Suggestion[]
}

type Coll = cloud.Coll
const COLLS: Coll[] = ['shows', 'members', 'episodes', 'ideas', 'versions', 'notes', 'suggestions']

let data: Data = {
  ready: false,
  me: { id: '', name: 'You' },
  shows: [],
  members: [],
  episodes: [],
  ideas: [],
  versions: [],
  notes: [],
  suggestions: [],
}
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

// Records other people put online. Only the person who added a record can delete it
// there, so the app doesn't offer to delete these.
let notMine = new Set<string>()
export const addedByMe = (id: string) => !notMine.has(id)

export async function load() {
  let me = await get<Data['me']>('me', records)
  if (!me) {
    me = { id: uid(), name: 'You' }
    await set('me', me, records)
  }
  const next: Data = { ...data, me, ready: true }
  for (const c of COLLS) (next[c] as unknown[]) = (await get(c, records)) ?? []
  notMine = new Set((await get<string[]>('notMine', records)) ?? [])
  data = next
  emit()
  void startCloud()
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

async function write<C extends Coll>(c: C, list: Data[C], changed: { id: string }[] = []) {
  const before = data[c] as { id: string }[]
  data = { ...data, [c]: list }
  emit()
  // Tell the cloud: removed items are deleted, changed ones uploaded. This comes
  // before the save here, so a sync landing meanwhile can't undo the change.
  const keep = new Set((list as { id: string }[]).map((x) => x.id))
  for (const x of before) if (!keep.has(x.id)) queue({ del: x.id })
  for (const x of changed) queue({ up: x.id, coll: c })
  await set(c, list, records)
}

async function upsert<C extends Coll>(c: C, item: Data[C][number]) {
  const list = data[c] as { id: string }[]
  const i = list.findIndex((x) => x.id === item.id)
  const next = i < 0 ? [...list, item] : list.map((x, k) => (k === i ? item : x))
  await write(c, next as Data[C], [item as { id: string }])
}

async function remove<C extends Coll>(c: C, id: string) {
  await write(c, (data[c] as { id: string }[]).filter((x) => x.id !== id) as Data[C])
}

// ---- Shows -----------------------------------------------------------------

export async function createShow(name: string, palette?: number, kind: Kind = 'podcast', single = false) {
  const now = Date.now()
  const show: Show = {
    id: uid(),
    ownerId: data.me.id,
    name: name.trim() || 'Untitled',
    palette: palette ?? data.shows.length % 6,
    kind,
    ...(single ? { single: true } : {}),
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
    title: title.trim() || 'Untitled',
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
  await write('suggestions', data.suggestions.filter((n) => n.episodeId !== id))
  await remove('episodes', id)
  await deleteTakesOf(id).catch(() => {})
}

// Move a piece (and its ideas) into another show. A one-piece container left
// empty behind it is removed.
export async function moveEpisode(id: string, toShowId: string) {
  const ep = data.episodes.find((e) => e.id === id)
  if (!ep || ep.showId === toShowId) return
  const from = data.shows.find((s) => s.id === ep.showId)
  await saveEpisode({ ...ep, showId: toShowId })
  const moved = data.ideas.filter((i) => i.episodeId === id).map((i) => ({ ...i, showId: toShowId }))
  if (moved.length) await write('ideas', data.ideas.map((i) => moved.find((m) => m.id === i.id) ?? i), moved)
  if (from?.single && !data.episodes.some((e) => e.showId === from.id)) {
    await write('members', data.members.filter((m) => m.showId !== from.id))
    await remove('shows', from.id)
  }
}

// Take a piece out of its show so it stands on its own.
export async function moveEpisodeOut(id: string) {
  const ep = data.episodes.find((e) => e.id === id)
  const from = data.shows.find((s) => s.id === ep?.showId)
  if (!ep || !from || from.single) return
  const s = await createShow(ep.title, from.palette, from.kind ?? 'podcast', true)
  await moveEpisode(id, s.id)
}

// ---- Ideas -----------------------------------------------------------------

export async function saveIdea(i: Idea) {
  await upsert('ideas', i)
  await touchEpisode(i.episodeId)
}

/** Add a note to an idea. On someone else's idea (shared with you) the note is
 *  appended online, since the idea itself isn't yours to rewrite. */
export async function addNoteToIdea(i: Idea, text: string) {
  const note: IdeaNote = { id: uid(), author: myName(), authorId: data.me.id, text, createdAt: Date.now() }
  await changeIdeaNotes(i, [...i.notes, note], () => cloud.addTeamIdeaNote(i.id, note as unknown as Record<string, unknown>))
}

/** Change the words of a note on an idea, or delete it (no text). */
export async function changeIdeaNote(ideaId: string, noteId: string, text: string | null) {
  const i = data.ideas.find((x) => x.id === ideaId)
  if (!i) return
  const notes = text === null ? i.notes.filter((n) => n.id !== noteId) : i.notes.map((n) => (n.id === noteId ? { ...n, text, editedAt: Date.now() } : n))
  await changeIdeaNotes(i, notes, () => cloud.changeTeamIdeaNote(ideaId, noteId, text))
}

/** What you can do with a note on an idea: change your own, delete any on your own idea. */
export function ideaNoteRights(i: Idea, n: IdeaNote) {
  const mine = ideaAuthor(i, n) === 'You'
  return { edit: mine, remove: mine || i.ownerId === data.me.id }
}

async function changeIdeaNotes(i: Idea, notes: IdeaNote[], online: () => Promise<void>) {
  const next = { ...i, notes }
  if (i.ownerId === data.me.id || !signedIn()) return saveIdea(next)
  // Show it right away without queuing an upload of the whole idea.
  data = { ...data, ideas: data.ideas.map((x) => (x.id === i.id ? next : x)) }
  emit()
  await set('ideas', data.ideas, records)
  try {
    await online()
  } catch (e) {
    data = { ...data, ideas: data.ideas.map((x) => (x.id === i.id ? { ...x, notes: i.notes } : x)) }
    emit()
    await set('ideas', data.ideas, records)
    throw e
  }
}

// ---- New notes from teammates on ideas (the dot on the ideas tab) ------------

const SEEN = 'podcut.ideaNotesSeen'
let seen: Record<string, number> = readJSON(SEEN, {})
// The first time this runs, everything already here counts as seen.
const seenSince = stampOnce(SEEN + 'Since')
const seenSubs = new Set<() => void>()
const useSeen = () =>
  useSyncExternalStore(
    (f) => {
      seenSubs.add(f)
      return () => seenSubs.delete(f)
    },
    () => seen,
  )

/** Notes teammates left on ideas that you haven't looked at yet. */
export function unseenIdeaNotes(d: Data = data, s = seen) {
  const out: { idea: Idea; note: IdeaNote }[] = []
  for (const i of d.ideas)
    for (const n of i.notes)
      if (n.authorId && n.authorId !== d.me.id && n.createdAt > Math.max(seenSince, s[i.id] ?? 0)) out.push({ idea: i, note: n })
  return out
}
export function useUnseenIdeaNotes() {
  const d = useData()
  const s = useSeen()
  return unseenIdeaNotes(d, s)
}

/** Mark these ideas' notes as read (all ideas when none are given). */
export function markIdeaNotesSeen(ideaIds?: string[]) {
  const now = Date.now()
  const ids = ideaIds ?? data.ideas.map((i) => i.id)
  if (!ids.some((id) => unseenIdeaNotes().some((x) => x.idea.id === id))) return
  seen = { ...seen }
  for (const id of ids) seen[id] = now
  saveLocal(SEEN, JSON.stringify(seen))
  seenSubs.forEach((f) => f())
}

// ---- New notes on cuts (the count on the notes tab) ----------------------------

const NSEEN = 'podcut.notesSeen'
let notesSeen = new Set<string>(readJSON<string[]>(NSEEN, []))
// Notes already here the first time this runs count as seen.
const notesSince = stampOnce(NSEEN + 'Since')
const nseenSubs = new Set<() => void>()
const useNotesSeen = () =>
  useSyncExternalStore(
    (f) => {
      nseenSubs.add(f)
      return () => nseenSubs.delete(f)
    },
    () => notesSeen,
  )

/** Open notes from other people (teammates or listeners) you haven't looked at. */
export function unseenNotes(d: Data = data, s = notesSeen) {
  // Replies count while the note they're under is open.
  const closed = new Set(d.notes.filter((n) => n.done).map((n) => n.id))
  return d.notes.filter((n) => !n.done && !n.deleted && !(n.replyTo && closed.has(n.replyTo)) && !isMyNote(n, d) && n.createdAt > notesSince && !s.has(n.id))
}
export function useUnseenNotes() {
  const d = useData()
  const s = useNotesSeen()
  return unseenNotes(d, s)
}
export function markNotesSeen(ids: string[]) {
  const fresh = ids.filter((id) => !notesSeen.has(id))
  if (!fresh.length) return
  // Keep the list to notes that still exist.
  const live = new Set([...data.notes.map((n) => n.id), ...data.suggestions.map((n) => n.id)])
  notesSeen = new Set([...notesSeen, ...fresh].filter((id) => live.has(id)))
  saveLocal(NSEEN, JSON.stringify([...notesSeen]))
  nseenSubs.forEach((f) => f())
}

/** The name to show on an idea or one of its notes: "You" for yours. */
export function ideaAuthor(i: Idea, n?: IdeaNote) {
  const who = n ?? i
  if ('authorId' in who && who.authorId) return who.authorId === data.me.id ? 'You' : who.author
  // Older notes: written by the idea's owner unless a listener left them by name.
  if (who.author && who.author !== 'You') return who.author
  return i.ownerId === data.me.id ? 'You' : teams.ownerName(i.ownerId)
}

export async function deleteIdea(i: Idea) {
  if (i.audioKey) await deleteAudio(i.audioKey)
  await remove('ideas', i.id)
}

// ---- Versions and notes -----------------------------------------------------

export const saveVersion = (v: Version) => upsert('versions', v)

export const saveNote = (n: Note) => upsert('notes', n)

/** Answer a note. The reply sits on the same moment, so it can stand on its own. */
export async function replyToNote(n: Note, text: string) {
  const ep = data.episodes.find((e) => e.id === n.episodeId)
  await saveNote({
    id: uid(),
    episodeId: n.episodeId,
    versionId: n.versionId,
    ...(n.fromVersion ? { fromVersion: n.fromVersion } : {}),
    at: n.at,
    quote: n.quote,
    author: myName(),
    authorId: data.me.id,
    authorIsOwner: ep?.ownerId === data.me.id,
    text,
    done: false,
    replyTo: n.id,
    createdAt: Date.now(),
  })
}

/** Delete a note and your replies under it. If other people replied, only its words
 *  go, so their replies keep their place. */
export async function deleteNote(id: string) {
  const n = data.notes.find((x) => x.id === id)
  if (!n) return
  if (data.notes.some((x) => x.replyTo === id && !addedByMe(x.id))) return saveNote({ ...n, text: '', deleted: true })
  const gone = new Set([id, ...data.notes.filter((x) => x.replyTo === id).map((x) => x.id)])
  // The last reply under a deleted note takes what's left of that note with it.
  const parent = data.notes.find((x) => x.id === n.replyTo)
  if (parent?.deleted && addedByMe(parent.id) && !data.notes.some((x) => x.replyTo === parent.id && x.id !== id)) gone.add(parent.id)
  await write('notes', data.notes.filter((x) => !gone.has(x.id)))
}

/** Delete a version and its recording. Its notes stay, and follow their words onto
 *  the newer versions. */
export async function deleteVersion(v: Version) {
  const kept = data.notes.filter((n) => n.versionId === v.id).map((n) => ({ ...n, fromVersion: v.number }))
  if (kept.length) await write('notes', data.notes.map((n) => kept.find((k) => k.id === n.id) ?? n), kept)
  await remove('versions', v.id)
  if (!data.versions.some((x) => x.audioKey === v.audioKey)) await deleteAudio(v.audioKey)
}

/** Notes on a piece still to deal with, not counting replies. */
export const openNotesOn = (episodeId: string, d: Data = data) => threadsOf(d.notes.filter((n) => n.episodeId === episodeId)).tops.filter((n) => !n.done)

export const saveSuggestion = (s: Suggestion) => upsert('suggestions', s)
export async function saveSuggestions(list: Suggestion[]) {
  const byId = new Map(list.map((s) => [s.id, s]))
  const next = [...data.suggestions.filter((s) => !byId.has(s.id)), ...list]
  await write('suggestions', next, list)
}
export const deleteSuggestion = (id: string) => remove('suggestions', id)

/** Open suggestions from others that you can decide on and haven't looked at
 *  (they share the "seen" list with notes). */
export function unseenSuggestions(d: Data = data, s = notesSeen) {
  return d.suggestions.filter((x) => {
    if (x.status !== 'open' || x.authorId === d.me.id || x.createdAt <= notesSince || s.has(x.id)) return false
    const ep = d.episodes.find((e) => e.id === x.episodeId)
    if (!ep) return false
    const r = teams.roleOn(ep.showId, ep.id, ep.ownerId, d.me.id)
    return r === 'owner' || r === 'editor'
  })
}
export function useUnseenSuggestions() {
  const d = useData()
  const s = useNotesSeen()
  return unseenSuggestions(d, s)
}

/** The name to show on a note: "You" for yours. */
export function authorLabel(n: Note, d: Data = data) {
  if (isMyNote(n, d)) return 'You'
  if (n.author && n.author !== 'You') return n.author
  const ep = d.episodes.find((e) => e.id === n.episodeId)
  return ep ? teams.ownerName(ep.ownerId) : 'Someone'
}

/** Did I write this note? (Older notes only know whether the piece's owner did.) */
export function isMyNote(n: Note, d: Data = data) {
  if (n.authorId) return n.authorId === d.me.id
  if (!n.authorIsOwner) return false
  const ep = d.episodes.find((e) => e.id === n.episodeId)
  return !ep || ep.ownerId === d.me.id
}

// ---- Audio files -------------------------------------------------------------

/** Keep an audio file. `local` files (the demo) never go online. */
export async function putAudio(blob: Blob, opts: { local?: boolean } = {}) {
  const key = uid(16)
  await set(key, blob, audio)
  if (signedIn() && !opts.local) {
    outbox.audio.push(key)
    saveOutbox()
  }
  return key
}

// Demo audio ships with the app (public/demo), so its key is just its name: any
// phone (yours, or a teammate's) plays the same recording. It is never uploaded
// and doesn't count against anyone's storage. The first demos played a generated
// tone whose key is its recipe; work made from those can still be opened.
const DEMO = 'demo~'
const READING = 'demo~take~'
const isDemoAudio = (key: string) => key.startsWith(DEMO)
export const isReading = (key: string) => key.startsWith(READING)
export const isToneAudio = (key: string) => isDemoAudio(key) && !isReading(key)
export const demoAudioKey = (name: string) => READING + name
const readingUrl = (key: string) => `${import.meta.env.BASE_URL}demo/${key.slice(READING.length)}.mp3`
function makeTone(key: string) {
  const [secs, seed, quiet] = key.slice(DEMO.length).split('~')
  return exampleAudio(Number(secs), Number(seed), quiet ? quiet.split('_').map(Number) : [])
}

// From this device, or downloaded once from the cloud and kept.
export async function getAudio(key: string) {
  const local = await get<Blob>(key, audio)
  if (local) return local
  if (isToneAudio(key)) {
    const blob = makeTone(key)
    await set(key, blob, audio)
    return blob
  }
  const url = isDemoAudio(key) ? readingUrl(key) : cloud.audioPublicUrl(key)
  if (!url) return undefined
  try {
    const r = await fetch(url)
    if (!r.ok) return undefined
    const blob = await r.blob()
    await set(key, blob, audio)
    return blob
  } catch {
    return undefined
  }
}

export async function deleteAudio(key: string) {
  if (isDemoAudio(key)) return // shared by every demo copy, and never online
  await del(key, audio)
  if (outbox.held.includes(key)) {
    outbox.held = outbox.held.filter((k) => k !== key)
    saveOutbox()
  }
  if (signedIn()) {
    outbox.audioDel.push(key)
    saveOutbox()
  }
}

// A playable address: the file on this device, or else streamed from the cloud.
const urlCache = new Map<string, string>()
export async function audioUrl(key: string) {
  const hit = urlCache.get(key)
  if (hit) return hit
  const blob = (await get<Blob>(key, audio)) ?? (isToneAudio(key) ? await getAudio(key) : undefined)
  if (!blob) return isDemoAudio(key) ? readingUrl(key) : cloud.audioPublicUrl(key)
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
  void teams.setTeamName(myName()).catch(() => {})
}

/** The name other people see on your notes and on teams. */
export function myName() {
  const n = data.me.name.trim()
  return n && n !== 'You' ? n : teams.nameFromEmail(cloud.getAccount().email)
}

// ---- Sync with the cloud ---------------------------------------------------------

// Changes waiting to go up. Kept in localStorage so nothing is lost offline.
interface Outbox {
  ups: Record<string, Coll>
  dels: string[]
  audio: string[]
  audioDel: string[]
  held: string[] // audio that didn't fit online: stays on this phone until there's room
}
const OUTBOX = 'podcut.outbox'
const outbox: Outbox = { ups: {}, dels: [], audio: [], audioDel: [], held: [], ...readJSON<Partial<Outbox>>(OUTBOX, {}) }
const counts = () => ({ pending: Object.keys(outbox.ups).length + outbox.dels.length + outbox.audio.length, held: outbox.held.length })
const saveOutbox = () => {
  saveLocal(OUTBOX, JSON.stringify(outbox))
  cloud.setAccount(counts())
  scheduleFlush()
}

// ---- Online storage room (tester limits) -----------------------------------------

/** Why new audio of about this many seconds can't go online, or null if it fits.
 *  Signed-out: always fits (it stays on the phone). */
export function audioRoom(secs = 0): string | null {
  if (!signedIn()) return null
  const { used } = cloud.getAccount()
  const size = smallSize(secs)
  if (size > cloud.LIMITS.file) return `That’s too long to keep online. Each file can be up to ${Math.floor(cloud.LIMITS.file / smallSize(60))} minutes.`
  if (used != null && used + size > cloud.LIMITS.total) return `Your ${Math.round(cloud.LIMITS.total / 1048576) >= 1024 ? Math.round(cloud.LIMITS.total / 1073741824) + ' GB' : Math.round(cloud.LIMITS.total / 1048576) + ' MB'} of online space is full. Delete an old version or memo to make room, or upgrade to Creator.`
  return null
}

export async function refreshUsage() {
  if (!signedIn()) return
  const used = await cloud.storageUsed()
  if (used != null) cloud.setAccount({ used })
}

/** Try the files kept on this phone again (after making room). */
export function retryHeld() {
  for (const k of outbox.held) if (!outbox.audio.includes(k)) outbox.audio.push(k)
  outbox.held = []
  saveOutbox()
}
const signedIn = () => !!cloud.getAccount().userId

// When each record last changed here, so a sync that started earlier can't undo it.
let changeNo = 0
const changedAt = new Map<string, number>()

function queue(op: { up: string; coll: Coll } | { del: string }) {
  if (!signedIn()) return
  changedAt.set('up' in op ? op.up : op.del, ++changeNo)
  if ('up' in op) {
    outbox.ups[op.up] = op.coll
    outbox.dels = outbox.dels.filter((id) => id !== op.up)
  } else {
    delete outbox.ups[op.del]
    if (!outbox.dels.includes(op.del)) outbox.dels.push(op.del)
  }
  saveOutbox()
}

let flushTimer = 0
function scheduleFlush() {
  clearTimeout(flushTimer)
  flushTimer = window.setTimeout(() => void flush(), 800)
}

/** Send anything waiting now (before something that needs it online). */
export const syncNow = () => flush()

let flushing: Promise<void> | null = null
let flushAgain = false
async function flush() {
  if (!signedIn()) return
  if (flushing) {
    flushAgain = true // something may have changed since it started
    return flushing
  }
  flushing = (async () => {
    try {
      cloud.setAccount({ state: 'syncing' })
      let audioFailed = false
      // Deletes first, so they free room for what's waiting to go up.
      for (const key of [...outbox.audioDel]) {
        await cloud.removeAudio(key)
        outbox.audioDel = outbox.audioDel.filter((k) => k !== key)
        saveOutboxQuiet()
      }
      for (const key of [...outbox.audio]) {
        const blob = await get<Blob>(key, audio)
        if (blob) {
          let small = blob
          try {
            small = await compressVoice(blob)
          } catch {
            // This browser couldn't make it smaller: send it as it is if it fits.
          }
          try {
            await cloud.uploadAudio(key, small)
          } catch (e) {
            if (!(e instanceof cloud.TooBig || e instanceof cloud.Refused)) {
              // Offline or a hiccup: keep it waiting, but still send the rest
              // (pieces, versions, notes), so one stuck file never hides your
              // work from your team.
              audioFailed = true
              continue
            }
            if (!outbox.held.includes(key)) outbox.held.push(key)
          }
        }
        outbox.audio = outbox.audio.filter((k) => k !== key)
        saveOutboxQuiet()
      }
      await refreshUsage()
      const ups = Object.entries(outbox.ups)
      const sentAt = changeNo
      const rows: cloud.Row[] = []
      for (const [id, c] of ups) {
        const item = (data[c] as { id: string }[]).find((x) => x.id === id)
        if (item) rows.push({ id, coll: c, data: item as unknown as Record<string, unknown> })
      }
      const refused = new Set(await cloud.pushRows(rows))
      // Changed again while it was going up, or refused: it stays in line.
      for (const [id] of ups) if (!refused.has(id) && (changedAt.get(id) ?? 0) <= sentAt) delete outbox.ups[id]
      const dels = [...outbox.dels]
      await cloud.deleteRows(dels)
      outbox.dels = outbox.dels.filter((id) => !dels.includes(id))
      saveOutboxQuiet()
      cloud.setAccount(audioFailed ? { state: 'offline' } : { state: 'synced', lastSync: Date.now() })
    } catch {
      cloud.setAccount({ state: 'offline' })
    } finally {
      flushing = null
      if (flushAgain) scheduleFlush()
      flushAgain = false
    }
  })()
  return flushing
}
const saveOutboxQuiet = () => {
  saveLocal(OUTBOX, JSON.stringify(outbox))
  cloud.setAccount(counts())
}

const pulled = new Set<() => void>()
/** Runs after each time the online work arrives. */
export const whenPulled = (f: () => void) => void pulled.add(f)

// Bring this phone up to date: the cloud wins, except for changes not yet sent.
export async function pull() {
  if (!signedIn()) return
  await flush()
  try {
    cloud.setAccount({ state: 'syncing' })
    // Anything waiting now, or changed while the answer is on its way, stays as it is here.
    const askedAt = changeNo
    const waiting = new Set([...Object.keys(outbox.ups), ...outbox.dels])
    const rows = await cloud.pullRows()
    const ours = (id: string) => waiting.has(id) || id in outbox.ups || outbox.dels.includes(id) || (changedAt.get(id) ?? 0) > askedAt
    const next = { ...data }
    for (const c of COLLS) {
      const fromCloud = rows.filter((r) => r.coll === c).map((r) => r.data as unknown as { id: string })
      const local = (data[c] as { id: string }[]).filter((x) => ours(x.id))
      ;(next[c] as unknown[]) = [...fromCloud.filter((x) => !ours(x.id)), ...local]
    }
    notMine = new Set(rows.filter((r) => r.owner && r.owner !== cloud.getAccount().userId).map((r) => r.id))
    data = next
    emit()
    for (const c of COLLS) await set(c, data[c], records)
    await set('notMine', [...notMine], records)
    cloud.setAccount({ state: 'synced', lastSync: Date.now() })
    pulled.forEach((f) => f())
  } catch {
    cloud.setAccount({ state: 'offline' })
  }
}

// First sign-in on this phone: your shows become yours online, then upload them.
async function adopt(userId: string) {
  const prev = localStorage.getItem('podcut.cloudUser')
  if (prev && prev !== userId) {
    // A different account was used here before: its shows live in its own
    // cloud, so start this one from its cloud.
    const next = { ...data }
    for (const c of COLLS) (next[c] as unknown[]) = []
    data = next
    Object.assign(outbox, { ups: {}, dels: [], audio: [], audioDel: [], held: [] })
  }
  const old = data.me.id
  const swap = <T extends object>(x: T): T => {
    const r = x as Record<string, unknown>
    const own = r.ownerId === old ? { ...r, ownerId: userId } : r.userId === old ? { ...r, userId } : r
    // Notes you wrote before signing in are still yours to change afterwards.
    const wrote = own.authorId === old ? { ...own, authorId: userId } : own
    return (Array.isArray(wrote.notes) ? { ...wrote, notes: (wrote.notes as IdeaNote[]).map((n) => (n.authorId === old ? { ...n, authorId: userId } : n)) } : wrote) as T
  }
  const next = { ...data, me: { ...data.me, id: userId } }
  for (const c of COLLS) (next[c] as unknown[]) = (data[c] as object[]).map(swap)
  data = next
  emit()
  await set('me', data.me, records)
  for (const c of COLLS) await set(c, data[c], records)
  // The demo is sent by syncDemo, which first checks for a copy already online.
  const isDemo = inShows(data.shows.filter((s) => s.demo).map((s) => s.id))
  for (const c of COLLS)
    for (const x of data[c] as { id: string }[]) {
      if (isDemo(c, x)) continue
      outbox.ups[x.id] = c
      const key = (x as { audioKey?: string | null }).audioKey
      if (key && !isDemoAudio(key) && !outbox.audio.includes(key)) outbox.audio.push(key)
    }
  localStorage.setItem('podcut.cloudUser', userId)
  saveOutbox()
}

/** Is this record part of these shows (the show, its pieces, or anything on them)? */
function inShows(ids: string[]) {
  const showIds = new Set(ids)
  const epIds = new Set(data.episodes.filter((e) => showIds.has(e.showId)).map((e) => e.id))
  return (c: Coll, x: { id: string }) => {
    const r = x as unknown as Record<string, string>
    return c === 'shows' ? showIds.has(x.id) : c === 'episodes' ? epIds.has(x.id) : showIds.has(r.showId) || epIds.has(r.episodeId)
  }
}

// The demo goes online with your account, so you can invite people to it. One
// copy per account: a phone that made its own demo before you signed in drops
// it in favour of the one already online. A demo made while the app was still
// signing in gets sent up here too.
async function syncDemo() {
  const mine = data.shows.filter((s) => s.demo)
  const stamp = mine.map((s) => s.id).sort().join()
  if (!mine.length || localStorage.getItem('podcut.demoSynced') === stamp) return
  const rows = await cloud.pullRows()
  const online = new Set(rows.map((r) => r.id))
  const onlineDemo = rows.some((r) => r.coll === 'shows' && (r.data as { demo?: boolean }).demo)
  const fresh = mine.filter((s) => !online.has(s.id))
  if (!fresh.length) return localStorage.setItem('podcut.demoSynced', stamp)
  const isFresh = inShows(fresh.map((s) => s.id))
  if (onlineDemo) {
    // Already have a demo online: forget this phone's extra copy.
    const next = { ...data }
    for (const c of COLLS) {
      ;(next[c] as unknown[]) = (data[c] as { id: string }[]).filter((x) => !isFresh(c, x))
      for (const x of data[c] as { id: string }[]) if (isFresh(c, x)) delete outbox.ups[x.id]
    }
    data = next
    emit()
    for (const c of COLLS) await set(c, data[c], records)
    localStorage.removeItem('podcut.demoShows')
  } else {
    for (const c of COLLS) for (const x of data[c] as { id: string }[]) if (isFresh(c, x)) outbox.ups[x.id] = c
  }
  saveOutbox()
}

// Settles once the app knows who's signed in on open (and has taken over this
// phone's work for them), so the demo is made under the right account.
let settle: () => void = () => {}
const settled = new Promise<void>((r) => (settle = r))
export const accountSettled = () => Promise.race([settled, new Promise<void>((r) => setTimeout(r, 5000))])

async function signedInAs(session: { user: { id: string; email?: string } }) {
  const id = session.user.id
  cloud.setAccount({ userId: id, email: session.user.email ?? null })
  if (localStorage.getItem('podcut.cloudUser') !== id || data.me.id !== id) await adopt(id)
  settle()
  await syncDemo().catch(() => {})
  void refreshUsage()
  teams.watchTeams(id)
  await pull()
}

// Joined, left or was removed from a team: fetch (or drop) the shared work.
teams.whenAccessChanges(() => void pull())
teams.whenRemoteChanges(() => void pull())

let started = false
async function startCloud() {
  if (!cloud.sb) settle()
  if (started || !cloud.sb) return
  started = true
  cloud.sb.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_IN' && session && cloud.getAccount().userId !== session.user.id) void signedInAs(session)
    if (event === 'SIGNED_OUT') {
      cloud.setAccount({ state: 'signed-out', userId: null, email: null, used: null })
      teams.watchTeams(null)
    }
  })
  const session = await cloud.currentSession()
  if (session) await signedInAs(session)
  else settle()
  // Catch up when the app comes back to the front, and now and then.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return
    void pull()
    void teams.refreshTeams()
  })
  window.setInterval(() => document.visibilityState === 'visible' && void pull(), 60_000)
}

// ---- Share links: from this phone, or from the cloud for anyone --------------------

export interface SharedView {
  ready: boolean
  found: boolean
  mine: boolean
  episodes: Episode[]
  shows: Show[]
  versions: Version[]
  notes: Note[]
  ideas: Idea[]
  addNote: (n: Note) => Promise<void>
  addIdeaNote: (idea: Idea, n: IdeaNote) => Promise<void>
}

// Notes a listener sent from this device. A share link never gives out notes, so
// their own are kept here to show them.
const sentKey = (slug: string) => `podcut.sentNotes.${slug}`
const sentNotes = (slug?: string) => (slug ? readJSON<Note[]>(sentKey(slug), []) : [])

export function useShared(slug: string | undefined, ideaId?: string | null): SharedView {
  const d = useData()
  const localEp = d.episodes.find((e) => e.shareSlug === slug)
  const [remote, setRemote] = useState<{ loaded: boolean; data: cloud.Shared | null }>({ loaded: false, data: null })
  const refresh = useCallback(async () => {
    if (!slug) return
    try {
      setRemote({ loaded: true, data: await cloud.fetchShared(slug, ideaId) })
    } catch {
      setRemote({ loaded: true, data: null })
    }
  }, [slug, ideaId])
  const needRemote = d.ready && !localEp && !!slug
  useEffect(() => {
    if (needRemote) void refresh()
  }, [needRemote, refresh])
  if (localEp)
    return {
      ready: true,
      found: true,
      mine: true,
      episodes: d.episodes,
      shows: d.shows,
      versions: d.versions,
      notes: d.notes,
      ideas: d.ideas,
      addNote: (n) => saveNote(n),
      addIdeaNote: (idea, n) => saveIdea({ ...idea, notes: [...idea.notes, n] }),
    }
  const r = remote.data
  return {
    ready: d.ready && (remote.loaded || !cloud.sb),
    found: !!r,
    mine: false,
    episodes: r ? [r.episode as unknown as Episode] : [],
    shows: r?.show ? [r.show as unknown as Show] : [],
    versions: (r?.versions ?? []) as unknown as Version[],
    notes: r ? sentNotes(slug) : [],
    ideas: (r?.ideas ?? []) as unknown as Idea[],
    addNote: async (n) => {
      await cloud.addListenerNote(slug!, n as unknown as Record<string, unknown>)
      saveLocal(sentKey(slug!), JSON.stringify([...sentNotes(slug), n]))
      await refresh()
    },
    addIdeaNote: async (idea, n) => {
      await cloud.addIdeaNote(slug!, idea.id, n as unknown as Record<string, unknown>)
      await refresh()
    },
  }
}

// ---- Start over ----------------------------------------------------------------------

/** Wipes everything Audilio keeps on this device (records, audio, settings), so the
 *  next open is a first open: onboarding and the demo shows come back. */
export async function wipeDevice() {
  const { clear } = await import('idb-keyval')
  await clear(records)
  await clear(audio)
  await wipeTakes()
  for (const k of Object.keys(localStorage)) if (k.startsWith('podcut') || k.startsWith('sb-')) localStorage.removeItem(k)
}
