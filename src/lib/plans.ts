// Plans: Free and Creator. Test mode for now: switching plan charges nothing.
// Supabase is the source of truth when signed in (public.my_plan, enforced
// there for transcripts, clips and online audio). Signed out, everything is
// Free and counted on this phone.

import { useSyncExternalStore } from 'react'
import { getAccount, LIMITS, sb } from './cloud'
import { getData } from './store'
import { kindOf } from './kinds'
import { readJSON, saveLocal } from './util'

export type PlanId = 'free' | 'creator'
export type Period = 'month' | 'year'

export interface Limits {
  projects: number | null // null = unlimited
  transcribeSeconds: number
  transcribePer: 'total' | 'month'
  clipsMonth: number
  storage: number // bytes of online audio
  file: number // bytes a file
  people: number // collaborators you can invite
}

const MB = 1024 * 1024
export const PLAN_LIMITS: Record<PlanId, Limits> = {
  free: { projects: 1, transcribeSeconds: 3600, transcribePer: 'total', clipsMonth: 3, storage: 50 * MB, file: 20 * MB, people: 1 },
  creator: { projects: null, transcribeSeconds: 36000, transcribePer: 'month', clipsMonth: 20, storage: 2048 * MB, file: 100 * MB, people: 3 },
}

export const PRICES = { month: '£7.99', year: '£59.99', yearAsMonth: '£5.00', save: '37%' }

export interface PlanState {
  loaded: boolean
  plan: PlanId
  period: Period | null
  test: boolean
  renewsAt: string | null
  limits: Limits
  transcribed: number // seconds, against the allowance (all time on Free, this month on Creator)
  clipsMonth: number
  storage: number
  people: number
}

const LOCAL_CLIPS = 'podcut.clipsUsed' // signed out: { 'YYYY-MM': n }
const month = () => new Date().toISOString().slice(0, 7)

let state: PlanState = {
  loaded: false,
  plan: 'free',
  period: null,
  test: true,
  renewsAt: null,
  limits: PLAN_LIMITS.free,
  transcribed: 0,
  clipsMonth: readJSON<Record<string, number>>(LOCAL_CLIPS, {})[month()] ?? 0,
  storage: 0,
  people: 0,
}
const subs = new Set<() => void>()
function set(patch: Partial<PlanState>) {
  state = { ...state, ...patch }
  LIMITS.total = state.limits.storage
  LIMITS.file = state.limits.file
  subs.forEach((f) => f())
}
export const getPlan = () => state
export const usePlan = () =>
  useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => state,
  )

interface Row {
  plan: PlanId
  period: Period | null
  test: boolean
  renews_at: string | null
  transcribed: number
  clips_month: number
  storage: number
  people: number
}
function apply(r: Row) {
  const plan: PlanId = r.plan === 'creator' ? 'creator' : 'free'
  set({
    loaded: true,
    plan,
    period: r.period,
    test: r.test,
    renewsAt: r.renews_at,
    limits: PLAN_LIMITS[plan],
    transcribed: Number(r.transcribed ?? 0),
    clipsMonth: Number(r.clips_month ?? 0),
    storage: Number(r.storage ?? 0),
    people: Number(r.people ?? 0),
  })
}

export async function refreshPlan() {
  if (!sb || !getAccount().userId) {
    set({ loaded: true, plan: 'free', period: null, limits: PLAN_LIMITS.free, transcribed: 0, storage: 0, people: 0, clipsMonth: readJSON<Record<string, number>>(LOCAL_CLIPS, {})[month()] ?? 0 })
    return
  }
  const { data, error } = await sb.rpc('my_plan')
  if (!error && data) apply(data as Row)
}

/** TEST ONLY: switch plan with no payment. */
export async function setTestPlan(plan: PlanId, period: Period = 'month') {
  if (!sb || !getAccount().userId) throw new Error('Sign in first, so the plan is kept on your account.')
  const { data, error } = await sb.rpc('set_test_plan', { p_plan: plan, p_period: period })
  if (error) throw new Error(error.message)
  apply(data as Row)
}

// ---- What's left --------------------------------------------------------------------

/** Projects you own that count: groups and single pieces, not the demo or idea notebooks. */
export function projectCount() {
  const d = getData()
  return d.shows.filter((s) => s.ownerId === d.me.id && !s.demo && kindOf(s) !== 'ideas').length
}
export const canStartProject = () => state.limits.projects == null || projectCount() < state.limits.projects
export const transcribeLeft = () => Math.max(0, state.limits.transcribeSeconds - state.transcribed)
export const clipsLeft = () => Math.max(0, state.limits.clipsMonth - state.clipsMonth)
export const peopleLeft = () => Math.max(0, state.limits.people - state.people)

/** Count a finished clip. Throws if the month's clips are used. */
export async function countClip() {
  if (sb && getAccount().userId) {
    const { data, error } = await sb.rpc('use_clip')
    if (error) {
      if (/clip_limit/.test(error.message)) throw new Error('clip_limit')
      return // offline or not set up: don't block the clip
    }
    set({ clipsMonth: Number(data) })
    return
  }
  if (clipsLeft() <= 0) throw new Error('clip_limit')
  const used = readJSON<Record<string, number>>(LOCAL_CLIPS, {})
  const n = (used[month()] ?? 0) + 1
  saveLocal(LOCAL_CLIPS, JSON.stringify({ [month()]: n }))
  set({ clipsMonth: n })
}

export function noteTranscribed(seconds: number) {
  set({ transcribed: state.transcribed + seconds })
}

// ---- Asking to upgrade -------------------------------------------------------------

export type Why = 'projects' | 'transcribe' | 'clips' | 'mark' | 'storage' | 'people'
let asking: Why | null = null
const askSubs = new Set<() => void>()
export function askUpgrade(why: Why) {
  asking = why
  askSubs.forEach((f) => f())
}
export function closeUpgrade() {
  asking = null
  askSubs.forEach((f) => f())
}
export const useAsking = () =>
  useSyncExternalStore(
    (f) => {
      askSubs.add(f)
      return () => askSubs.delete(f)
    },
    () => asking,
  )

/** For buttons that start a project: true if it's fine, else shows the upgrade sheet. */
export function guardProject() {
  if (canStartProject()) return true
  askUpgrade('projects')
  return false
}

// ---- Words ---------------------------------------------------------------------------

export const hours = (secs: number) => {
  if (secs < 3600) return `${Math.round(secs / 60)} min`
  const h = secs / 3600
  return `${Number.isInteger(h) ? h : h.toFixed(1)} hr`
}
export const size = (b: number) => (b >= 1024 * MB ? `${+(b / 1024 / MB).toFixed(1)} GB` : `${+(b / MB).toFixed(b < 10 * MB ? 1 : 0)} MB`)
