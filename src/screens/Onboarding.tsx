// First-run onboarding, in the light "Paper" look: welcome with words that
// light up while the orange record dot follows them, what you make, sign-up
// (real email magic link; Apple and Google are coming soon), a test-only
// Studio paywall, and a short "You're rolling" ending. Shown once per device.

import { useEffect, useState, useSyncExternalStore } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { sendSignInLink, useAccount } from '../lib/cloud'
import { TEST_SIGNIN, setTestAccount } from '../lib/testAccount'
import '../onboarding.css'

const DONE_KEY = 'podcut.onboarded'
const STEP_KEY = 'podcut.onboardingStep'
const EMAIL_KEY = 'podcut.onboardingEmail'
const MAKING_KEY = 'podcut.making'
const PLAN_KEY = 'podcut.plan' // 'free' | 'studio-test'. Test only: nothing is charged.

// ---- Show / hide ------------------------------------------------------------

const subs = new Set<() => void>()
let open = !localStorage.getItem(DONE_KEY)
const setOpen = (v: boolean) => {
  open = v
  subs.forEach((f) => f())
}
const useOpen = () =>
  useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => open,
  )

/** Settings uses this to show onboarding again. */
export function replayOnboarding() {
  localStorage.removeItem(DONE_KEY)
  localStorage.removeItem(STEP_KEY)
  setOpen(true)
}

/** Test "Delete account": deletes nothing, just forgets the pretend account and starts onboarding again. */
export function testDeleteAccount() {
  setTestAccount(null)
  localStorage.removeItem(EMAIL_KEY)
  localStorage.removeItem(MAKING_KEY)
  localStorage.removeItem(PLAN_KEY)
  replayOnboarding()
}

/** Opens the onboarding straight at the sign-up step. */
export function openSignUp() {
  localStorage.removeItem(DONE_KEY)
  localStorage.setItem(STEP_KEY, '2')
  localStorage.removeItem(EMAIL_KEY)
  setOpen(true)
}

function finish() {
  localStorage.setItem(DONE_KEY, '1')
  localStorage.removeItem(STEP_KEY)
  setOpen(false)
}

/** Mounted once in App. Stays out of the way on share links. */
export function FirstRun() {
  const isOpen = useOpen()
  const { pathname } = useLocation()
  if (!isOpen || /^\/(l|i)\//.test(pathname)) return null
  return <Onboarding />
}

// ---- The flow ---------------------------------------------------------------

type Step = 0 | 1 | 2 | 3 | 4
const KINDS: [string, string, string][] = [
  ['podcast', 'Podcast', 'talk, guests'],
  ['essay', 'Audio essay', 'narration, music'],
  ['interviews', 'Interviews', 'many voices'],
  ['notes', 'Voice notes', 'ideas first'],
]
const WORDS = ['Idea.', 'Rough cut.', 'Edit.', 'Share.']
const PERKS = ['Unlimited versions on every link', 'Transcripts for every upload', 'Clips without the podcut mark', 'Links anyone can open']

function Onboarding() {
  const nav = useNavigate()
  const acc = useAccount()
  const [step, setStepRaw] = useState<Step>(() => (Number(localStorage.getItem(STEP_KEY)) || 0) as Step)
  const [dir, setDir] = useState<'fwd' | 'back'>('fwd')
  const [signin, setSignin] = useState(false)
  const [picks, setPicks] = useState<string[]>(() => JSON.parse(localStorage.getItem(MAKING_KEY) ?? '[]'))
  const [email, setEmail] = useState(() => localStorage.getItem(EMAIL_KEY) ?? '')
  const [sent, setSent] = useState(() => !!localStorage.getItem(EMAIL_KEY) && Number(localStorage.getItem(STEP_KEY)) === 2)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [soon, setSoon] = useState('')
  const [plan, setPlan] = useState<'year' | 'month'>('year')
  const [studio, setStudio] = useState(false)

  const go = (s: Step, d: 'fwd' | 'back' = 'fwd') => {
    setDir(d)
    setStepRaw(s)
    localStorage.setItem(STEP_KEY, String(s))
  }

  // Coming back from the magic link (or already signed in): skip past sign-up.
  useEffect(() => {
    if (acc.userId && step === 2) go(3)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acc.userId, step])

  useEffect(() => {
    localStorage.setItem(MAKING_KEY, JSON.stringify(picks))
  }, [picks])

  const online = TEST_SIGNIN || acc.state !== 'off'
  const social = (name: string) => {
    if (!TEST_SIGNIN) return setSoon(name)
    setTestAccount(`${name} test account`)
    go(3)
  }
  const okEmail = /.+@.+\..+/.test(email)

  async function send() {
    if (!okEmail || busy) return
    if (TEST_SIGNIN) {
      setTestAccount(email.trim())
      go(3)
      return
    }
    setBusy(true)
    setError('')
    try {
      await sendSignInLink(email)
      localStorage.setItem(EMAIL_KEY, email.trim())
      setSent(true)
    } catch (e) {
      setError((e as Error).message || 'Couldn’t send the link. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const tryDemo = () => {
    finish()
    nav('/')
  }

  const scr = 'ob-screen' + (dir === 'back' ? ' back' : '')

  return (
    <div className="ob" role="dialog" aria-modal="true" aria-label="Welcome to podcut">
      {step >= 1 && step <= 3 && (
        <div className="ob-top">
          <button className="ob-icon ob-tap" aria-label="Back" onClick={() => go((step - 1) as Step, 'back')}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" />
            </svg>
          </button>
          <span className="ob-mono ob-muted">{step} of 3</span>
          <span className="ob-dot ob-dot-small" aria-hidden="true" />
        </div>
      )}

      {step === 0 && (
        <div key="s0" className={scr}>
          <div className="ob-brand ob-rise">PODCUT</div>
          <div className="ob-words ob-rise d1" aria-label={WORDS.join(' ')}>
            <span className="ob-dot ob-follow" aria-hidden="true" />
            {WORDS.map((w, i) => (
              <div key={w} className="ob-word" style={{ animationDelay: `${i * 1.5}s` }} aria-hidden="true">
                {w}
              </div>
            ))}
          </div>
          <p className="ob-lead ob-rise d2">A quiet room for podcasters and audio essayists, from the first voice memo to the final cut.</p>
          <div className="ob-grow" />
          <div className="ob-actions">
            <button className="ob-btn ob-black ob-tap ob-rise d3" onClick={() => go(1)}>
              Get started
            </button>
            <button className="ob-btn ob-ghost ob-tap ob-rise d4" onClick={() => (setSignin(true), go(2))}>
              I already have an account
            </button>
            <button className="ob-link ob-tap ob-rise d5" onClick={tryDemo}>
              Skip, try the demo
            </button>
          </div>
        </div>
      )}

      {step === 1 && (
        <div key="s1" className={scr}>
          <h1 className="ob-h1 ob-rise">
            What are you <i>making?</i>
          </h1>
          <p className="ob-lead ob-rise d1">Pick any that fit. We’ll set up your room around them.</p>
          <div className="ob-list ob-rise d2">
            {KINDS.map(([id, t, h]) => {
              const on = picks.includes(id)
              return (
                <button key={id} className={'ob-choice ob-tap' + (on ? ' on' : '')} aria-pressed={on} onClick={() => setPicks((p) => (on ? p.filter((x) => x !== id) : [...p, id]))}>
                  <span className="ob-mark" />
                  <span className="ob-choice-t">{t}</span>
                  <span className="ob-mono ob-choice-h">{h}</span>
                </button>
              )
            })}
          </div>
          <div className="ob-grow" />
          <button className={'ob-btn ob-tap ' + (picks.length ? 'ob-black' : 'ob-outline')} onClick={() => go(acc.userId ? 3 : 2)}>
            {picks.length ? 'Continue' : 'Skip for now'}
          </button>
        </div>
      )}

      {step === 2 && (
        <div key={'s2' + sent} className={scr}>
          <h1 className="ob-h1 ob-rise">{signin ? <>Welcome <i>back.</i></> : <>Make your <i>room.</i></>}</h1>
          <p className="ob-lead ob-rise d1">Your shows sync to every device. Listeners never need an account.</p>
          {!sent ? (
            <div className="ob-form">
              <div className="ob-two ob-rise d2">
                <button className="ob-btn ob-black ob-tap ob-small" onClick={() => social('Apple')}>
                  <svg width="15" height="18" viewBox="0 0 17 20" fill="currentColor" aria-hidden="true">
                    <path d="M14 10.6c0-2.3 1.9-3.4 2-3.5-1.1-1.6-2.8-1.8-3.4-1.8-1.4-.1-2.8.9-3.5.9-.7 0-1.9-.8-3.1-.8C4.4 5.4 2.9 6.4 2 7.8c-1.7 3-.4 7.4 1.2 9.8.8 1.2 1.8 2.5 3 2.4 1.2 0 1.7-.8 3.1-.8s1.9.8 3.1.8c1.3 0 2.1-1.2 2.9-2.4.9-1.3 1.3-2.7 1.3-2.7S14 14 14 10.6zM11.8 3.6c.6-.8 1.1-1.9 1-3-.9 0-2.1.6-2.7 1.4-.6.7-1.1 1.8-1 2.9 1 .1 2.1-.5 2.7-1.3z" />
                  </svg>
                  Apple
                </button>
                <button className="ob-btn ob-white ob-tap ob-small" onClick={() => social('Google')}>
                  <span className="ob-g" aria-hidden="true">G</span>Google
                </button>
              </div>
              {soon && <p className="ob-note ob-rise">{soon} sign-in is coming soon. Use your email for now.</p>}
              {online ? (
                <>
                  <label className="ob-label ob-mono ob-rise d3" htmlFor="ob-email">
                    OR WITH EMAIL
                  </label>
                  <input
                    id="ob-email"
                    className="ob-input ob-rise d3"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    placeholder="you@yourshow.fm"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && void send()}
                  />
                  {error && <p className="ob-note err">{error}</p>}
                  <button className={'ob-btn ob-tap ob-rise d4 ' + (okEmail ? 'ob-orange' : 'ob-off')} disabled={!okEmail || busy} onClick={() => void send()}>
                    {busy ? 'Sending…' : TEST_SIGNIN ? 'Continue' : 'Send magic link'}
                  </button>
                  <p className="ob-fine ob-mono">{TEST_SIGNIN ? 'Test sign-in: any email works, nothing is sent.' : 'No password. We email you a link to sign in.'}</p>
                </>
              ) : (
                <p className="ob-note">Online accounts aren’t set up on this copy of the app.</p>
              )}
              <button className="ob-link ob-tap" onClick={() => go(3)}>
                Not now, stay on this phone
              </button>
            </div>
          ) : (
            <div className="ob-form">
              <div className="ob-inbox">
                <span className="ob-dot" aria-hidden="true" />
                Check your inbox.
              </div>
              <p className="ob-lead">
                We sent a sign-in link to <b>{email}</b>. Open it in this same browser and you’ll come straight back here.
              </p>
              <button className="ob-btn ob-ghost ob-tap" onClick={() => (setSent(false), localStorage.removeItem(EMAIL_KEY))}>
                Use a different email
              </button>
              <button className="ob-link ob-tap" onClick={() => go(3)}>
                Carry on without signing in
              </button>
            </div>
          )}
        </div>
      )}

      {step === 3 && (
        <div key="s3" className={scr}>
          <div className="ob-chip ob-mono ob-rise">TEST MODE · NO REAL PAYMENT</div>
          <div className="ob-pre ob-rise d1">podcut</div>
          <h1 className="ob-studio ob-rise d1">Studio</h1>
          <div className="ob-perks">
            {PERKS.map((t, i) => (
              <div key={t} className="ob-perk">
                <span className="ob-inkdot" style={{ animationDelay: `${0.5 + i * 0.4}s` }} />
                <span className="ob-ink" style={{ animationDelay: `${0.5 + i * 0.4}s` }}>
                  {t}
                </span>
              </div>
            ))}
          </div>
          <div className="ob-grow" />
          <div className="ob-two ob-plans">
            {(
              [
                ['year', 'Yearly · save 33%', '$39.99'],
                ['month', 'Monthly', '$4.99'],
              ] as const
            ).map(([id, t, p]) => (
              <button key={id} className={'ob-plan ob-tap' + (plan === id ? ' on' : '')} aria-pressed={plan === id} onClick={() => setPlan(id)}>
                <span className="ob-plan-t">{t}</span>
                <span className="ob-mono ob-plan-p">{p}</span>
              </button>
            ))}
          </div>
          <button
            className="ob-btn ob-orange ob-tap"
            onClick={() => {
              localStorage.setItem(PLAN_KEY, 'studio-test')
              setStudio(true)
              go(4)
            }}
          >
            Start 7-day free trial
          </button>
          <button
            className="ob-link ob-tap ob-strong"
            onClick={() => {
              localStorage.setItem(PLAN_KEY, 'free')
              setStudio(false)
              go(4)
            }}
          >
            Continue free
          </button>
          <p className="ob-fine ob-mono">Test only. Example prices. Nothing is charged.</p>
        </div>
      )}

      {step === 4 && (
        <div key="s4" className={scr + ' ob-center'}>
          <div className="ob-grow" />
          <span className="ob-dot ob-big" aria-hidden="true" />
          <h1 className="ob-done">
            <span className="ob-ink" style={{ animationDelay: '.4s' }}>
              You’re{' '}
            </span>
            <i className="ob-ink" style={{ animationDelay: '.9s' }}>
              rolling.
            </i>
          </h1>
          <p className="ob-lead ob-rise d3">{studio ? 'Studio trial is on (test). Your first room is ready.' : 'You’re on Free. Studio waits in Settings whenever you want it.'}</p>
          <div className="ob-grow" />
          <button
            className="ob-btn ob-black ob-tap ob-rise d4"
            onClick={() => {
              finish()
              nav('/ideas')
            }}
          >
            Record your first idea
          </button>
          <button
            className="ob-link ob-tap ob-rise d5"
            onClick={() => {
              finish()
              nav('/')
            }}
          >
            Go to my library
          </button>
        </div>
      )}
    </div>
  )
}
