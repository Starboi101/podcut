import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ForgotPassword } from '../components/ForgotPassword'
import { clearResetLink, getResetLink, LinkExpired, openResetLink, signInWithPassword } from '../lib/cloud'
import { skipOnboarding } from './Onboarding'

type Opened = Awaited<ReturnType<typeof openResetLink>>

// Opened from the link in the "forgot your password" email: choose a new one, and
// you're signed in with it.
export default function ResetPassword() {
  const nav = useNavigate()
  const [link] = useState(getResetLink)
  const [state, setState] = useState<'checking' | 'expired' | 'offline' | Opened>(link && link !== 'expired' ? 'checking' : 'expired')
  const [tries, setTries] = useState(0)
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    if (!link || link === 'expired') return
    let live = true
    openResetLink(link).then(
      (o) => live && setState(o),
      (e) => live && setState(e instanceof LinkExpired ? 'expired' : 'offline'),
    )
    return () => {
      live = false
    }
  }, [link, tries])

  const leave = () => {
    clearResetLink()
    nav('/', { replace: true })
  }
  const save = async (o: Opened) => {
    setBusy(true)
    setErr('')
    try {
      await o.change(pw)
      await signInWithPassword(o.email, pw)
      skipOnboarding()
      leave()
    } catch (e) {
      setErr((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <div className="frame">
      <div className="page">
        <main className="scroll join">
          {state === 'checking' && <span className="spinner" />}
          {state === 'offline' && (
            <>
              <h1 className="serif rise">No connection</h1>
              <p className="muted rise">Your link is fine. Try again when you’re online.</p>
              <button
                className="pill"
                onClick={() => {
                  setState('checking')
                  setTries(tries + 1)
                }}
              >
                Try again
              </button>
            </>
          )}
          {state === 'expired' && (
            <>
              <h1 className="serif rise">This link has expired</h1>
              <p className="muted rise">Each link works once, for a short while. Type your email to get a new one.</p>
              <div className="join-form rise">
                <input className="input" type="email" inputMode="email" autoCapitalize="none" autoComplete="email" placeholder="Email" aria-label="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
                <ForgotPassword email={email} label="Email me a new link" className="pill" noteClass="muted" errClass="join-err" />
              </div>
              <button className="pill soft" onClick={leave}>
                Open Audilio
              </button>
            </>
          )}
          {typeof state === 'object' && (
            <>
              <h1 className="serif rise">Choose a new password</h1>
              <p className="muted rise">For {state.email}</p>
              <form
                className="join-form rise"
                onSubmit={(e) => {
                  e.preventDefault()
                  void save(state)
                }}
              >
                <input type="email" autoComplete="username" value={state.email} readOnly hidden />
                <input className="input" type="password" autoComplete="new-password" placeholder="New password, 6 or more characters" aria-label="New password" value={pw} onChange={(e) => setPw(e.target.value)} />
                <button className="pill" disabled={busy || pw.length < 6}>
                  {busy ? <span className="spinner" /> : 'Save and sign in'}
                </button>
              </form>
              {err && <p className="join-err">{err}</p>}
            </>
          )}
        </main>
      </div>
    </div>
  )
}
