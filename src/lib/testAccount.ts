// Test sign-in. While podcut is being tried out, signing up only saves a pretend
// account on this phone: nothing is sent to Supabase. Set TEST_SIGNIN to false
// to switch the real email magic link (cloud.ts) back on in onboarding and Settings.

import { useSyncExternalStore } from 'react'

export const TEST_SIGNIN = true

const KEY = 'podcut.testAccount'
const subs = new Set<() => void>()
const read = () => localStorage.getItem(KEY)

export function setTestAccount(email: string | null) {
  if (email) localStorage.setItem(KEY, email)
  else localStorage.removeItem(KEY)
  subs.forEach((f) => f())
}

export const useTestAccount = () =>
  useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    read,
  )
