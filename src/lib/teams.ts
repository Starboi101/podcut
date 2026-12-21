// Real teams. A team is the people on one show, series or collection, or on one
// piece. Members only see what they're invited to; idea notebooks stay private.
// Invites happen inside the app: by the email someone signed up with (it shows up
// on their Teams page), or by a one-time link for people without an account.

import { useSyncExternalStore } from 'react'
import { sb, getAccount, useAccount } from './cloud'
import type { Show } from './types'

export type TeamRole = 'listener' | 'commenter' | 'suggester' | 'editor'
/** All team roles, least to most. */
export const ROLES: TeamRole[] = ['listener', 'commenter', 'suggester', 'editor']

export interface Seat {
  id: string
  owner: string
  show_id: string
  episode_id: string | null
  item_name: string
  item_kind: string | null
  role: TeamRole
  email: string | null
  token: string | null
  user_id: string | null
  name: string | null
  from_name: string | null
  status: 'invited' | 'active'
  created_at: string
}

export const ROLE_SAYS: Record<'owner' | TeamRole, string> = {
  owner: 'Everything, including invites',
  editor: 'Cut, edit and add versions',
  suggester: 'Notes, plus suggest cuts and moves',
  commenter: 'Listen and leave notes',
  listener: 'Listen only',
}
const RANK: Record<'owner' | TeamRole, number> = { listener: 0, commenter: 1, suggester: 2, editor: 3, owner: 4 }
/** What a role lets you do on a piece. */
export const canNote = (r: 'owner' | TeamRole) => RANK[r] >= 1
export const canSuggest = (r: 'owner' | TeamRole) => RANK[r] >= 2
export const canEdit = (r: 'owner' | TeamRole) => RANK[r] >= 3
/** The next role along, for tapping through them. */
export const nextRole = (r: TeamRole): TeamRole => ROLES[(ROLES.indexOf(r) + 1) % ROLES.length]!
export const roleWord = (r: 'owner' | TeamRole) => r.charAt(0).toUpperCase() + r.slice(1)

interface State {
  loaded: boolean
  seats: Seat[]
}
let state: State = { loaded: false, seats: [] }
const subs = new Set<() => void>()
const set = (s: Partial<State>) => {
  state = { ...state, ...s }
  subs.forEach((f) => f())
}
const useState_ = () =>
  useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => state,
  )

// Called when the shared work changed (joined, left, removed): store.ts pulls.
let onAccessChange: () => void = () => {}
export const whenAccessChanges = (f: () => void) => (onAccessChange = f)

// Called when shared work changed online (someone else's note, a new version).
let onRemote: () => void = () => {}
export const whenRemoteChanges = (f: () => void) => (onRemote = f)

let lastActive = ''
export async function refreshTeams() {
  if (!sb || !getAccount().userId) return set({ loaded: true, seats: [] })
  const { data, error } = await sb.from('team_members').select('*').order('created_at')
  if (error) return
  const seats = (data ?? []) as Seat[]
  set({ loaded: true, seats })
  // My active seats changed: fetch (or drop) the shared work.
  const me = getAccount().userId
  const active = seats
    .filter((s) => s.user_id === me && s.status === 'active')
    .map((s) => s.id + s.role)
    .sort()
    .join()
  if (active !== lastActive) {
    const first = lastActive === '' && active === ''
    lastActive = active
    if (!first) onAccessChange()
  }
}

// Live: new invites and changes arrive without a refresh.
let channel: ReturnType<NonNullable<typeof sb>['channel']> | null = null
export function watchTeams(userId: string | null) {
  if (!sb) return
  if (channel) {
    void sb.removeChannel(channel)
    channel = null
  }
  lastActive = ''
  if (!userId) return set({ loaded: true, seats: [] })
  void refreshTeams()
  let t = 0
  let r = 0
  channel = sb
    .channel('teams-' + userId)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'team_members' }, () => {
      clearTimeout(t)
      t = window.setTimeout(() => void refreshTeams(), 300)
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'records' }, (e) => {
      // Only other people's changes matter here; ours are already on screen.
      const row = (e.new ?? e.old) as { owner?: string } | undefined
      if (row?.owner === userId && !(e.new as { data?: { notes?: { authorId?: string }[] } })?.data?.notes?.some((n) => n.authorId && n.authorId !== userId)) return
      clearTimeout(r)
      r = window.setTimeout(() => onRemote(), 1200)
    })
    .subscribe()
}

const friendly = (e: { message: string }) => {
  const m = e.message
  if (/thats_you/.test(m)) return new Error('That’s your own email.')
  if (/already_in/.test(m)) return new Error('They’re on this team already.')
  if (/not_yours/.test(m)) return new Error('Only the owner can invite people to this. If it’s yours, wait for it to finish syncing.')
  if (/too_many/.test(m)) return new Error('Too many open invites. Cancel a few first.')
  if (/no_invite/.test(m)) return new Error('That invite was cancelled.')
  if (/used/.test(m)) return new Error('Someone has used this invite link already. Ask for a new one.')
  if (/sign_in_first/.test(m)) return new Error('Sign in first.')
  if (/fetch|network/i.test(m)) return new Error('No connection. Try again when you’re online.')
  return new Error(m)
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  if (!sb) throw new Error('Online storage is not set up')
  const { data, error } = await sb.rpc(fn, args)
  if (error) throw friendly(error)
  return data as T
}

export const inviteLink = (token: string) => `${window.location.origin}${window.location.pathname}#/join/${token}`

export async function invite(o: { show: Show; episodeId?: string | null; itemName: string; email: string | null; role: TeamRole; fromName: string }) {
  const seat = await rpc<Seat>('invite_member', {
    p_show: o.show.id,
    p_episode: o.episodeId ?? null,
    p_item_name: o.itemName,
    p_kind: o.show.kind ?? 'podcast',
    p_email: o.email,
    p_role: o.role,
    p_from_name: o.fromName,
  })
  await refreshTeams()
  return seat
}

export async function accept(o: { id?: string; token?: string; name: string }) {
  const seat = await rpc<Seat>('accept_invite', { p_id: o.id ?? null, p_token: o.token ?? null, p_name: o.name })
  await refreshTeams()
  onAccessChange()
  return seat
}

export async function decline(id: string) {
  await rpc('decline_invite', { p_id: id })
  await refreshTeams()
}

export async function setRole(id: string, role: TeamRole) {
  await rpc('set_member_role', { p_id: id, p_role: role })
  await refreshTeams()
}

export async function removeSeat(id: string) {
  await rpc('remove_member', { p_id: id })
  await refreshTeams()
}

export async function setTeamName(name: string) {
  if (!sb || !getAccount().userId) return
  await sb.rpc('set_my_team_name', { p_name: name })
}

export interface InvitePreview {
  item_name: string
  item_kind: string | null
  from_name: string | null
  role: TeamRole
  one_piece: boolean
  used: boolean
}
export async function preview(token: string) {
  return rpc<InvitePreview | null>('invite_preview', { p_token: token })
}

// ---- For screens --------------------------------------------------------------

export function useTeams() {
  const s = useState_()
  const { userId, email } = useAccount()
  const mine = (x: Seat) => x.owner === userId
  const forMe = s.seats.filter((x) => x.status === 'invited' && !!email && x.email === email.toLowerCase() && !mine(x))
  const joined = s.seats.filter((x) => x.user_id === userId && x.status === 'active')
  return { loaded: s.loaded, seats: s.seats, invites: forMe, joined, signedIn: !!userId, userId, email }
}

/** Your role on a show or piece: owner, or your best team role there. */
export function roleOn(showId: string, episodeId: string | null, ownerId: string | undefined, myId: string): 'owner' | TeamRole {
  if (!ownerId || ownerId === myId) return 'owner'
  const seats = state.seats.filter((x) => x.user_id === myId && x.status === 'active' && x.show_id === showId && (!x.episode_id || x.episode_id === episodeId))
  if (!seats.length) return 'commenter'
  return seats.reduce<TeamRole>((best, x) => (RANK[x.role] > RANK[best] ? x.role : best), 'listener')
}

export function useRole(showId: string | undefined, episodeId: string | null, ownerId: string | undefined, myId: string) {
  useState_()
  return showId ? roleOn(showId, episodeId, ownerId, myId) : 'owner'
}

/** The owner's name for something shared with me. */
export function ownerName(ownerId: string) {
  return state.seats.find((x) => x.owner === ownerId && x.from_name)?.from_name ?? 'The owner'
}

export const nameFromEmail = (e: string | null | undefined) => {
  const base = (e ?? '').split('@')[0] ?? ''
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : 'Someone'
}

// A link invite opened before signing in waits here until there's an account.
export const pendingJoin = {
  get: () => localStorage.getItem('podcut.join'),
  set: (t: string) => localStorage.setItem('podcut.join', t),
  clear: () => localStorage.removeItem('podcut.join'),
}
