// The online side: Supabase for sign-in, records and audio files. Only store.ts
// uses this. If no project is configured the app stays phone-only.

import { createClient, type Session } from '@supabase/supabase-js'
import { useSyncExternalStore } from 'react'

// Public values (safe to ship in the app). Vercel can override them with
// VITE_SUPABASE_URL and VITE_SUPABASE_KEY.
const URL = import.meta.env.VITE_SUPABASE_URL || 'https://sepqcdvbeszcytiitutn.supabase.co'
const KEY = import.meta.env.VITE_SUPABASE_KEY || 'sb_publishable_oorothVfs_A1UEXVO0Z9GA_GomD41pT'

// Address of one of the project's Edge Functions, plus the public key to call it.
export const fnUrl = (name: string) => (URL ? `${URL}/functions/v1/${name}` : '')
export const publicKey = KEY

export const sb = URL && KEY ? createClient(URL, KEY, { auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true } }) : null

export type Coll = 'shows' | 'members' | 'episodes' | 'ideas' | 'versions' | 'notes'
export interface Row {
  id: string
  coll: Coll
  data: Record<string, unknown>
}

// ---- Account state, for screens ----------------------------------------------

export type SyncState = 'off' | 'signed-out' | 'syncing' | 'synced' | 'offline'
export interface Account {
  state: SyncState
  email: string | null
  userId: string | null
  pending: number // changes waiting to upload
  lastSync: number | null
}
let account: Account = { state: sb ? 'signed-out' : 'off', email: null, userId: null, pending: 0, lastSync: null }
const subs = new Set<() => void>()
export function setAccount(patch: Partial<Account>) {
  account = { ...account, ...patch }
  subs.forEach((f) => f())
}
export const getAccount = () => account
export const useAccount = () =>
  useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => account,
  )

export async function currentSession(): Promise<Session | null> {
  if (!sb) return null
  const { data } = await sb.auth.getSession()
  return data.session
}

// The app's own address, so the sign-in link comes back here (GitHub Pages or Vercel).
const home = () => window.location.origin + window.location.pathname

export async function sendSignInLink(email: string) {
  if (!sb) throw new Error('Online storage is not set up')
  const { error } = await sb.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: home(), shouldCreateUser: true } })
  if (error) throw error
}

export async function signOut() {
  await sb?.auth.signOut()
}

// ---- Records -------------------------------------------------------------------

const episodeOf = (coll: Coll, d: Record<string, unknown>) => (coll === 'episodes' ? (d.id as string) : ((d.episodeId as string | undefined) ?? null))

export async function pushRows(rows: Row[]) {
  if (!sb || !rows.length) return
  const body = rows.map((r) => ({
    id: r.id,
    coll: r.coll,
    data: r.data,
    episode_id: episodeOf(r.coll, r.data),
    slug: r.coll === 'episodes' ? ((r.data.shareSlug as string) ?? null) : null,
    updated_at: new Date().toISOString(),
  }))
  for (let i = 0; i < body.length; i += 200) {
    const { error } = await sb.from('records').upsert(body.slice(i, i + 200))
    if (error) throw error
  }
}

export async function deleteRows(ids: string[]) {
  if (!sb || !ids.length) return
  const { error } = await sb.from('records').delete().in('id', ids)
  if (error) throw error
}

export async function pullRows(): Promise<Row[]> {
  if (!sb) return []
  const out: Row[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from('records').select('id, coll, data').range(from, from + 999)
    if (error) throw error
    out.push(...(data as Row[]))
    if (!data || data.length < 1000) break
  }
  return out
}

// ---- Share links (no account needed) ---------------------------------------------

export interface Shared {
  episode: Record<string, unknown>
  show: Record<string, unknown> | null
  versions: Record<string, unknown>[]
  notes: Record<string, unknown>[]
  ideas: Record<string, unknown>[]
}

export async function fetchShared(slug: string): Promise<Shared | null> {
  if (!sb) return null
  const { data, error } = await sb.rpc('shared', { p_slug: slug })
  if (error) throw error
  return (data as Shared | null) ?? null
}

export async function addListenerNote(slug: string, note: Record<string, unknown>) {
  if (!sb) throw new Error('offline')
  const { error } = await sb.rpc('add_listener_note', { p_slug: slug, p_note: note })
  if (error) throw error
}

export async function addIdeaNote(slug: string, ideaId: string, note: Record<string, unknown>) {
  if (!sb) throw new Error('offline')
  const { error } = await sb.rpc('add_idea_note', { p_slug: slug, p_idea: ideaId, p_note: note })
  if (error) throw error
}

// ---- Audio files ---------------------------------------------------------------------

const path = (key: string) => `a/${key}`

export async function uploadAudio(key: string, blob: Blob) {
  if (!sb) return
  const { error } = await sb.storage.from('audio').upload(path(key), blob, { upsert: true, contentType: blob.type || 'audio/mpeg' })
  if (error && !/exists/i.test(error.message)) throw error
}

export async function removeAudio(key: string) {
  if (!sb) return
  await sb.storage.from('audio').remove([path(key)])
}

export const audioPublicUrl = (key: string) => (sb ? sb.storage.from('audio').getPublicUrl(path(key)).data.publicUrl : null)

// ---- Delete account ------------------------------------------------------------------

// Removes this person's audio files, online records and sign-in. The database
// functions only ever act on the signed-in user (auth.uid()).
export async function deleteMyAccount() {
  if (!sb) throw new Error('Online storage is not set up')
  const { data: paths, error: e1 } = await sb.rpc('my_audio_paths')
  if (e1) throw e1
  const list = (paths as string[] | null) ?? []
  for (let i = 0; i < list.length; i += 100) {
    const { error } = await sb.storage.from('audio').remove(list.slice(i, i + 100))
    if (error) throw error
  }
  const { error: e2 } = await sb.rpc('delete_my_account')
  if (e2) throw e2
  await sb.auth.signOut({ scope: 'local' })
}
