import { useState } from 'react'
import { sendPasswordReset } from '../lib/cloud'

/** "Forgot your password?" under a sign-in form. Uses the email typed there. */
export function ForgotPassword({ email, className, noteClass, errClass, label = 'Forgot your password?' }: { email: string; label?: string; className: string; noteClass: string; errClass: string }) {
  const [busy, setBusy] = useState(false)
  const [sentTo, setSentTo] = useState('')
  const [err, setErr] = useState('')
  const send = async () => {
    setErr('')
    setSentTo('')
    if (!/.+@.+\..+/.test(email)) return setErr('Type your email above first, then tap this again.')
    setBusy(true)
    try {
      await sendPasswordReset(email)
      setSentTo(email.trim())
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <button type="button" className={className} disabled={busy} onClick={() => void send()}>
        {busy ? 'Sending…' : label}
      </button>
      <div role="status">
        {sentTo && <p className={noteClass}>If {sentTo} has an account, an email is on its way with a link to choose a new password.</p>}
        {err && <p className={errClass}>{err}</p>}
      </div>
    </>
  )
}
