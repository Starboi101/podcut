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

// What the emailed link brought back. It arrives after the #, where the app keeps
// its own addresses, so it's taken out before the app (or the sign-in below) reads the address.
export type ResetLink = { access: string; refresh: string } | 'expired'
let resetLink: ResetLink | null = null
export const getResetLink = () => resetLink
export const clearResetLink = () => (resetLink = null)

;(function takeResetLink() {
  const h = window.location.hash
  if (!/^#(access_token|error|error_code|error_description)=/.test(h)) return
  const p = new URLSearchParams(h.slice(1))
  const access = p.get('access_token')
  const refresh = p.get('refresh_token')
  if (access && (p.get('type') !== 'recovery' || !refresh)) return
  resetLink = access ? { access, refresh: refresh! } : 'expired'
  window.history.replaceState(null, '', window.location.pathname + window.location.search + '#/reset')
})()

export const sb = URL && KEY ? createClient(URL, KEY, { auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true } }) : null

// Tester limits, also enforced by Supabase (bucket size limit + upload policy).
export const LIMITS = { total: 50 * 1024 * 1024, file: 20 * 1024 * 1024 }

export type Coll = 'shows' | 'members' | 'episodes' | 'ideas' | 'versions' | 'notes' | 'suggestions'
export interface Row {
  id: string
  coll: Coll
  data: Record<string, unknown>
  owner?: string // whose record it is online (only on rows that were fetched)
}

// ---- Account state, for screens ----------------------------------------------

export type SyncState = 'off' | 'signed-out' | 'syncing' | 'synced' | 'offline'
export interface Account {
  state: SyncState
  email: string | null
  userId: string | null
  pending: number // changes waiting to upload
  lastSync: number | null
  used: number | null // bytes of audio stored online
  held: number // audio files kept on this phone only because they didn't fit
}
let account: Account = { state: sb ? 'signed-out' : 'off', email: null, userId: null, pending: 0, lastSync: null, used: null, held: 0 }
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

// Email and password, no confirmation email (switched off in Supabase while
// Audilio is being tested). Signs in, or makes the account if it's new.
export async function signInWithPassword(email: string, password: string): Promise<'in' | 'confirm'> {
  if (!sb) throw new Error('Online storage is not set up')
  const e = email.trim().toLowerCase()
  const first = await sb.auth.signInWithPassword({ email: e, password })
  if (!first.error) return 'in'
  if (!/invalid login credentials/i.test(first.error.message)) throw friendly(first.error)
  // No account with that email and password: try making one.
  // If confirmation is ever switched on, the email link comes back to this same app.
  const made = await sb.auth.signUp({ email: e, password, options: { emailRedirectTo: window.location.origin + window.location.pathname } })
  if (made.error) throw friendly(made.error)
  // signUp hands back a user with no identities when the email is already taken.
  if (made.data.user && !made.data.user.identities?.length) throw new Error('That email has an account already. Check the password.')
  return made.data.session ? 'in' : 'confirm'
}

function friendly(e: { message: string }) {
  const m = e.message
  if (/password should be at least/i.test(m)) return new Error('Use at least 6 characters for the password.')
  if (/already registered/i.test(m)) return new Error('That email has an account already. Check the password.')
  if (/email not confirmed/i.test(m)) return new Error('This email still needs confirming. Look for the email from Supabase.')
  if (/should be different/i.test(m)) return new Error('That’s the password you already have. Choose a new one, or just sign in with it.')
  if (/not authorized/i.test(m)) return new Error('We can’t send emails to that address yet. Ask the person who gave you Audilio for help.')
  if (/email rate limit/i.test(m)) return new Error('Too many emails have gone out. Try again in an hour.')
  if (/for security purposes/i.test(m)) return new Error('We just sent one. Wait a minute before asking again.')
  if (/rate limit|too many/i.test(m)) return new Error('Too many tries. Wait a minute and try again.')
  if (/fetch|network/i.test(m)) return new Error('No connection. Try again when you’re online.')
  return new Error(m)
}

// ---- Forgotten password ----------------------------------------------------------

// Uses a client of its own, for two reasons. The link in the email has to work in
// whichever browser it opens in, which the app's own sign-in (tied to the browser
// that asked) doesn't allow. And opening a link must never sign this device in to
// another account, because that swaps out the work kept on it.
const resetClient = () =>
  createClient(URL, KEY, { auth: { flowType: 'implicit', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'podcut-reset' } })

/** Emails a link for choosing a new password. Says nothing about whether the account exists. */
export async function sendPasswordReset(email: string) {
  if (!sb) throw new Error('Online storage is not set up')
  const { error } = await resetClient().auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: window.location.origin + window.location.pathname })
  if (error) throw friendly(error)
}

/** Checks the link and returns whose password it changes, and the way to change it. */
export async function openResetLink(link: { access: string; refresh: string }) {
  const c = resetClient()
  const { data, error } = await c.auth.setSession({ access_token: link.access, refresh_token: link.refresh })
  if (error) throw /fetch|network/i.test(error.message) ? friendly(error) : new LinkExpired()
  return {
    email: data.user?.email ?? '',
    change: async (password: string) => {
      const r = await c.auth.updateUser({ password })
      if (r.error) throw friendly(r.error)
    },
  }
}
export class LinkExpired extends Error {}

export async function signOut() {
  await sb?.auth.signOut()
}

// ---- Records -------------------------------------------------------------------

const episodeOf = (coll: Coll, d: Record<string, unknown>) => (coll === 'episodes' ? (d.id as string) : ((d.episodeId as string | undefined) ?? null))

/** Sends these up. Returns the ids the database refused, so one bad record never
 *  holds back the rest; anything else that goes wrong (offline) throws. */
export async function pushRows(rows: Row[]): Promise<string[]> {
  const refused: string[] = []
  if (!sb || !rows.length) return refused
  const body = rows.map((r) => ({
    id: r.id,
    coll: r.coll,
    data: r.data,
    episode_id: episodeOf(r.coll, r.data),
    slug: r.coll === 'episodes' ? ((r.data.shareSlug as string) ?? null) : null,
    updated_at: new Date().toISOString(),
  }))
  // Shows and pieces go first: team rules check a version or note against its piece.
  const rank = (c: string) => (c === 'shows' ? 0 : c === 'episodes' ? 1 : 2)
  body.sort((a, b) => rank(a.coll) - rank(b.coll))
  const parents = body.filter((b) => rank(b.coll) < 2)
  const rest = body.filter((b) => rank(b.coll) === 2)
  for (const part of [parents, rest])
    for (let i = 0; i < part.length; i += 200) {
      const chunk = part.slice(i, i + 200)
      const { error } = await sb.from('records').upsert(chunk)
      if (!error) continue
      if (!denied(error) && !invalid(error)) throw error
      // Something in here isn't ours to change (a shared piece you can only
      // comment on), or the database won't take it: send the rest one by one.
      for (const one of chunk) {
        const r = await sb.from('records').upsert(one)
        if (!r.error || denied(r.error)) continue
        if (!invalid(r.error)) throw r.error
        refused.push(one.id)
      }
    }
  return refused
}

const denied = (e: { code?: string; message: string }) => e.code === '42501' || /row-level security/i.test(e.message)

// Postgres refusing the record itself (a rule it breaks, a bad value), rather than a hiccup.
const invalid = (e: { code?: string }) => /^(22|23)\w{3}$/.test(e.code ?? '')

export async function deleteRows(ids: string[]) {
  if (!sb || !ids.length) return
  const { error } = await sb.from('records').delete().in('id', ids)
  if (error) throw error
}

export async function pullRows(): Promise<Row[]> {
  if (!sb) return []
  const out: Row[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from('records').select('id, coll, data, owner').range(from, from + 999)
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

export async function fetchShared(slug: string, ideaId?: string | null): Promise<Shared | null> {
  if (!sb) return null
  const { data, error } = await sb.rpc('shared', { p_slug: slug, ...(ideaId ? { p_idea: ideaId } : {}) })
  if (error) throw error
  return (data as Shared | null) ?? null
}

export async function addListenerNote(slug: string, note: Record<string, unknown>) {
  if (!sb) throw new Error('offline')
  const { error } = await sb.rpc('add_listener_note', { p_slug: slug, p_note: note })
  if (error) throw error
}

/** A team member's note on someone else's idea. */
export async function addTeamIdeaNote(ideaId: string, note: Record<string, unknown>) {
  if (!sb) throw new Error('offline')
  const { error } = await sb.rpc('add_team_idea_note', { p_idea: ideaId, p_note: note })
  if (error) throw error
}

/** Change (or, with no text, delete) your own note on someone else's idea. */
export async function changeTeamIdeaNote(ideaId: string, noteId: string, text: string | null) {
  if (!sb) throw new Error('offline')
  const { error } = await sb.rpc('change_team_idea_note', { p_idea: ideaId, p_note: noteId, p_text: text })
  if (error) throw error
}

export async function addIdeaNote(slug: string, ideaId: string, note: Record<string, unknown>) {
  if (!sb) throw new Error('offline')
  const { error } = await sb.rpc('add_idea_note', { p_slug: slug, p_idea: ideaId, p_note: note })
  if (error) throw error
}

// ---- Audio files ---------------------------------------------------------------------

const path = (key: string) => `a/${key}`

// Why an upload didn't go: it's over the limits (keep it on the phone), or
// something else (try again later).
export class TooBig extends Error {}

export async function uploadAudio(key: string, blob: Blob) {
  if (!sb) return
  if (blob.size > LIMITS.file) throw new TooBig('file')
  // The file goes up as a form part, which carries the file's own type, not the
  // contentType option. Phones often label audio as video/quicktime, video/mp4
  // or nothing at all, and the bucket only takes audio/*: relabel it first.
  const type = await audioType(blob)
  const body = blob.type === type ? blob : new Blob([blob], { type })
  const { error } = await sb.storage.from('audio').upload(path(key), body, { upsert: false, contentType: type })
  if (!error || /exists|duplicate/i.test(error.message)) return
  const status = Number((error as { status?: number }).status ?? (error as { statusCode?: string | number }).statusCode ?? 0)
  if (/storage_full|row-level security|exceeded the maximum|too large|payload/i.test(error.message) || status === 413) throw new TooBig(error.message)
  // Refused for good (a file the bucket won't take): retrying won't help.
  if (/mime|invalid/i.test(error.message) || (status >= 400 && status < 500 && status !== 401 && status !== 408 && status !== 429)) throw new Refused(error.message)
  throw error
}

/** Upload refused for a reason that trying again won't fix. */
export class Refused extends Error {}

/** An audio/* type for this file: its own if it has one, else from its first bytes. */
export async function audioType(blob: Blob): Promise<string> {
  const own = (blob.type || '').split(';')[0]!.trim().toLowerCase()
  if (own.startsWith('audio/')) return own
  let b = new Uint8Array(0)
  try {
    b = new Uint8Array(await blob.slice(0, 12).arrayBuffer())
  } catch {
    // Can't read it: fall back on the label.
  }
  const at = (i: number, s: string) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0))
  if (at(4, 'ftyp')) return 'audio/mp4' // .m4a, .mp4, .mov
  if (at(0, 'RIFF') && at(8, 'WAVE')) return 'audio/wav'
  if (at(0, 'ID3') || (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0)) return 'audio/mpeg'
  if (at(0, 'OggS')) return 'audio/ogg'
  if (at(0, 'fLaC')) return 'audio/flac'
  if (at(0, 'FORM')) return 'audio/aiff'
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'audio/webm'
  if (/mp4|quicktime|m4a/.test(own)) return 'audio/mp4'
  if (/webm/.test(own)) return 'audio/webm'
  if (/ogg/.test(own)) return 'audio/ogg'
  return 'audio/mpeg'
}

export async function storageUsed(): Promise<number | null> {
  if (!sb) return null
  const { data, error } = await sb.rpc('my_storage_used')
  if (error) return null
  return Number(data ?? 0)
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
