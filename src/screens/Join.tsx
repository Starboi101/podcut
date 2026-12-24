import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Constellation } from '../components/TabBar'
import { getAccount, signInWithPassword, useAccount } from '../lib/cloud'
import { ForgotPassword } from '../components/ForgotPassword'
import { wordsOf } from '../lib/kinds'
import { myName } from '../lib/store'
import * as T from '../lib/teams'
import type { Show } from '../lib/types'
import { haptic } from '../lib/util'

// Opened from an invite link. Signed in: accept in one tap. No account yet:
// make one right here (email and password), then you're in.
export default function Join() {
  const { token = '' } = useParams()
  const nav = useNavigate()
  const acc = useAccount()
  const [inv, setInv] = useState<T.InvitePreview | null | undefined>(undefined)
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    T.preview(token).then(setInv, () => setInv(null))
  }, [token])

  const join = async () => {
    setBusy(true)
    setErr(null)
    try {
      await T.accept({ token, name: myName() })
      T.pendingJoin.clear()
      localStorage.setItem('podcut.onboarded', '1')
      nav('/teams', { replace: true })
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const signUpAndJoin = async () => {
    haptic()
    setBusy(true)
    setErr(null)
    T.pendingJoin.set(token)
    try {
      const r = await signInWithPassword(email, pw)
      if (r === 'confirm') {
        setErr('Check your email to confirm, then open this link again.')
        setBusy(false)
        return
      }
      // Wait for the app to see the new sign-in before joining.
      for (let i = 0; i < 40 && !getAccount().userId; i++) await new Promise((r) => setTimeout(r, 100))
      if (!getAccount().userId) throw new Error('Signed in, but the app is still catching up. Tap Join again.')
      await join()
    } catch (e) {
      setErr((e as Error).message)
      setBusy(false)
    }
  }

  const what = inv ? (inv.one_piece ? 'one piece' : `a ${wordsOf({ kind: (inv.item_kind as Show['kind']) ?? 'podcast' }).group.toLowerCase()}`) : ''

  return (
    <div className="frame">
      <div className="page">
        <main className="scroll join">
          <span className="tm-invite-dot big rise" aria-hidden="true">
            <Constellation id="teams" on />
          </span>
          {inv === undefined && <span className="spinner" />}
          {inv === null && (
            <>
              <h1 className="serif rise">This invite isn’t here anymore</h1>
              <p className="muted rise">It may have been cancelled. Ask for a new link.</p>
              <button className="pill sm soft" onClick={() => nav('/', { replace: true })}>
                Open Audilio
              </button>
            </>
          )}
          {inv && (
            <>
              <p className="rise" style={{ margin: 0, fontSize: 13, color: 'var(--accent-ink)', fontWeight: 600 }}>
                {inv.from_name || 'Someone'} invited you to {what}
              </p>
              <h1 className="serif rise" style={{ animationDelay: '60ms' }}>
                {inv.item_name || 'Untitled'}
              </h1>
              <p className="muted rise" style={{ animationDelay: '120ms' }}>
                As {T.roleWord(inv.role)}: {T.ROLE_SAYS[inv.role].toLowerCase()}. You’ll see this and nothing else of theirs.
              </p>
              {inv.used ? (
                <p className="join-err">Someone has used this link already. Ask for a new one.</p>
              ) : acc.userId ? (
                <div className="row rise" style={{ gap: 8, animationDelay: '180ms' }}>
                  <button className="pill sm" disabled={busy} onClick={() => void join()}>
                    {busy ? <span className="spinner" /> : 'Accept'}
                  </button>
                  <button className="pill sm soft" disabled={busy} onClick={() => nav('/', { replace: true })}>
                    Not now
                  </button>
                </div>
              ) : (
                <form
                  className="join-form rise"
                  style={{ animationDelay: '180ms' }}
                  onSubmit={(e) => {
                    e.preventDefault()
                    void signUpAndJoin()
                  }}
                >
                  <span className="mono muted" style={{ fontSize: 12 }}>
                    MAKE AN ACCOUNT, OR SIGN IN
                  </span>
                  <input className="input" type="email" inputMode="email" autoCapitalize="none" autoComplete="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
                  <input className="input" type="password" autoComplete="current-password" placeholder="Password (6 or more)" value={pw} onChange={(e) => setPw(e.target.value)} />
                  <button className="pill sm" disabled={busy || !email.includes('@') || pw.length < 6}>
                    {busy ? <span className="spinner" /> : 'Join'}
                  </button>
                  <ForgotPassword email={email} className="forgot-link" noteClass="muted" errClass="join-err" />
                </form>
              )}
              {err && <p className="join-err">{err}</p>}
            </>
          )}
        </main>
      </div>
    </div>
  )
}
