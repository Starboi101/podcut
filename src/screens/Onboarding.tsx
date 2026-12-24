// First-run onboarding, in the light "Paper" look: welcome with words that
// light up while the orange record dot follows them, what you make, sign-up
// (email and password, no confirmation email; Apple and Google are coming soon), a test-only
// Studio paywall, and a short "You're rolling" ending. Shown once per device.

import { useEffect, useState, useSyncExternalStore } from 'react'
import { PRICES, setTestPlan } from '../lib/plans'
import { useLocation, useNavigate } from 'react-router-dom'
import { signInWithPassword, useAccount } from '../lib/cloud'
import { ForgotPassword } from '../components/ForgotPassword'
import { readJSON } from '../lib/util'
import '../onboarding.css'

const DONE_KEY = 'podcut.onboarded'
const STEP_KEY = 'podcut.onboardingStep'
const EMAIL_KEY = 'podcut.onboardingEmail'
const MAKING_KEY = 'podcut.making'
const PLAN_KEY = 'podcut.plan' // 'free' | 'creator-test'. Test only: nothing is charged.

// ---- Show / hide ------------------------------------------------------------

const subs = new Set<() => void>()
let open = (() => {
  try {
    return !localStorage.getItem(DONE_KEY)
  } catch {
    return false
  }
})()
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

/** Opens the onboarding straight at the sign-up step. */
export function openSignUp() {
  localStorage.removeItem(DONE_KEY)
  localStorage.setItem(STEP_KEY, String(SIGNUP))
  localStorage.removeItem(EMAIL_KEY)
  setOpen(true)
}

function finish() {
  localStorage.setItem(DONE_KEY, '1')
  localStorage.removeItem(STEP_KEY)
  setOpen(false)
}

/** For people who arrived by a link that already signed them in. */
export const skipOnboarding = finish

/** Mounted once in App. Stays out of the way on share links. */
export function FirstRun() {
  const isOpen = useOpen()
  const { pathname } = useLocation()
  if (!isOpen || /^\/((l|i|join)\/|reset$)/.test(pathname)) return null
  return <Onboarding />
}

// ---- The flow ---------------------------------------------------------------

type Step = number
// Welcome, what you make, three "what you can do" pages, sign-up, paywall, done.
const FEATURES = [2, 3, 4, 5]
const LAST_FEATURE = 5
const SIGNUP = 6
const PAYWALL = 7
const DONE = 8
const KINDS: [string, string, string][] = [
  ['podcast', 'Podcast', 'talk, guests'],
  ['essay', 'Audio essay', 'narration, music'],
  ['interviews', 'Interviews', 'many voices'],
  ['notes', 'Voice notes', 'ideas first'],
]
const WORDS = ['Idea.', 'Rough cut.', 'Edit.', 'Share.']
const PERKS = ['Unlimited projects', '10 hours of transcripts a month', '20 social clips a month', '2 GB online, 3-hour recordings', 'Work with up to 3 people']

function Onboarding() {
  const nav = useNavigate()
  const acc = useAccount()
  const [step, setStepRaw] = useState<Step>(() => (Number(localStorage.getItem(STEP_KEY)) || 0) as Step)
  const [dir, setDir] = useState<'fwd' | 'back'>('fwd')
  const [signin, setSignin] = useState(false)
  const [picks, setPicks] = useState<string[]>(() => readJSON<string[]>(MAKING_KEY, []))
  const [email, setEmail] = useState(() => localStorage.getItem(EMAIL_KEY) ?? '')
  const [password, setPassword] = useState('')
  const [sent, setSent] = useState(false)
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
    if (acc.userId && step === SIGNUP) go(PAYWALL)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acc.userId, step])

  useEffect(() => {
    localStorage.setItem(MAKING_KEY, JSON.stringify(picks))
  }, [picks])

  const online = acc.state !== 'off'
  const social = (name: string) => setSoon(name)
  const okEmail = /.+@.+\..+/.test(email)
  const ok = okEmail && password.length >= 6

  async function send() {
    if (!ok || busy) return
    setBusy(true)
    setError('')
    try {
      const r = await signInWithPassword(email, password)
      localStorage.setItem(EMAIL_KEY, email.trim())
      if (r === 'confirm') setSent(true)
      else go(PAYWALL)
    } catch (e) {
      setError((e as Error).message || 'Couldn’t sign in. Try again.')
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
    <div className="ob" role="dialog" aria-modal="true" aria-label="Welcome to Audilio">
      {step >= 1 && step <= PAYWALL && (
        <div className="ob-top">
          <button className="ob-icon ob-tap" aria-label="Back" onClick={() => go((step - 1) as Step, 'back')}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" />
            </svg>
          </button>
          <span className="ob-mono ob-muted">{step} of {PAYWALL}</span>
          <span className="ob-dot ob-dot-small" aria-hidden="true" />
        </div>
      )}

      {step === 0 && (
        <div key="s0" className={scr}>
          <div className="ob-brand ob-rise">AUDILIO</div>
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
            <button className="ob-btn ob-ghost ob-tap ob-rise d4" onClick={() => (setSignin(true), go(SIGNUP))}>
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
          <button className={'ob-btn ob-tap ' + (picks.length ? 'ob-black' : 'ob-outline')} onClick={() => go(2)}>
            {picks.length ? 'Continue' : 'Skip for now'}
          </button>
        </div>
      )}

      {FEATURES.includes(step) && (
        <div key={'f' + step} className={scr}>
          <div className="ob-art ob-rise">{step === 2 ? <ArtIdeas /> : step === 3 ? <ArtLink /> : step === 4 ? <ArtWords /> : <ArtTeam />}</div>
          {step === 2 && (
            <>
              <h1 className="ob-h1 ob-rise d1">
                Catch ideas <i>anywhere.</i>
              </h1>
              <p className="ob-lead ob-rise d2">Record a voice memo or jot a note, and keep it with the episode it belongs to.</p>
            </>
          )}
          {step === 3 && (
            <>
              <h1 className="ob-h1 ob-rise d1">
                Share a <i>rough cut.</i>
              </h1>
              <p className="ob-lead ob-rise d2">One link that always plays the latest version. Listeners leave notes right on the moment.</p>
            </>
          )}
          {step === 4 && (
            <>
              <h1 className="ob-h1 ob-rise d1">
                Edit by the <i>words.</i>
              </h1>
              <p className="ob-lead ob-rise d2">Cut and reorder from the transcript, then turn the best line into a clip.</p>
            </>
          )}
          {step === 5 && (
            <>
              <h1 className="ob-h1 ob-rise d1">
                Notes from your <i>team.</i>
              </h1>
              <p className="ob-lead ob-rise d2">Invite people to one show or episode. They only see that, and leave notes where they matter.</p>
            </>
          )}
          <div className="ob-grow" />
          <div className="ob-pager" aria-hidden="true">
            {FEATURES.map((f) => (
              <span key={f} className={f === step ? 'on' : ''} />
            ))}
          </div>
          <button className="ob-btn ob-black ob-tap" onClick={() => go(step + 1)}>
            {step === LAST_FEATURE ? 'Make my room' : 'Next'}
          </button>
          <button className="ob-link ob-tap" style={{ visibility: step === LAST_FEATURE ? 'hidden' : undefined }} onClick={() => go(SIGNUP)}>
            Skip
          </button>
        </div>
      )}

      {step === SIGNUP && (
        <div key={'s2' + sent} className={scr}>
          <h1 className="ob-h1 ob-rise">{signin ? <>Welcome <i>back.</i></> : <>Make your <i>room.</i></>}</h1>
          <p className="ob-lead ob-rise d1">Your work syncs to every device. Listeners never need an account.</p>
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
                    onKeyDown={(e) => e.key === 'Enter' && document.getElementById('ob-pass')?.focus()}
                  />
                  <input
                    id="ob-pass"
                    className="ob-input ob-rise d3"
                    type="password"
                    autoComplete={signin ? 'current-password' : 'new-password'}
                    placeholder="Password, 6 or more characters"
                    aria-label="Password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && void send()}
                  />
                  {error && <p className="ob-note err">{error}</p>}
                  <button className={'ob-btn ob-tap ob-rise d4 ' + (ok ? 'ob-orange' : 'ob-off')} disabled={!ok || busy} onClick={() => void send()}>
                    {busy ? 'One moment…' : signin ? 'Sign in' : 'Continue'}
                  </button>
                  <ForgotPassword email={email} className="ob-link ob-tap" noteClass="ob-note" errClass="ob-note err" />
                  <p className="ob-fine ob-mono">New here? This makes your account. 50 MB of online space while Audilio is in testing.</p>
                </>
              ) : (
                <p className="ob-note">Online accounts aren’t set up on this copy of the app.</p>
              )}
              <button className="ob-link ob-tap" onClick={() => go(PAYWALL)}>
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
                Your account is made, but <b>{email}</b> needs confirming first. Open the email we sent, then sign in here.
              </p>
              <button className="ob-btn ob-ghost ob-tap" onClick={() => setSent(false)}>
                Back to sign in
              </button>
              <button className="ob-link ob-tap" onClick={() => go(PAYWALL)}>
                Carry on without signing in
              </button>
            </div>
          )}
        </div>
      )}

      {step === PAYWALL && (
        <div key="s3" className={scr}>
          <div className="ob-chip ob-mono ob-rise">TEST MODE · NO REAL PAYMENT</div>
          <div className="ob-pre ob-rise d1">Audilio</div>
          <h1 className="ob-studio ob-rise d1">Creator</h1>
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
                ['year', `Yearly · save ${PRICES.save}`, PRICES.year],
                ['month', 'Monthly', PRICES.month],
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
            disabled={busy}
            onClick={async () => {
              setError('')
              if (acc.userId) {
                setBusy(true)
                try {
                  await setTestPlan('creator', plan)
                } catch (e) {
                  setError((e as Error).message)
                  return
                } finally {
                  setBusy(false)
                }
              }
              localStorage.setItem(PLAN_KEY, 'creator-test')
              setStudio(true)
              go(DONE)
            }}
          >
            {busy ? 'Starting…' : 'Start Creator'}
          </button>
          <button
            className="ob-link ob-tap ob-strong"
            onClick={() => {
              localStorage.setItem(PLAN_KEY, 'free')
              setStudio(false)
              go(DONE)
            }}
          >
            Continue free
          </button>
          {error && step === PAYWALL && <p className="ob-fine">{error}</p>}
          <p className="ob-fine ob-mono">Test only. Nothing is charged. Free: 1 project, 1 hour of transcripts.</p>
        </div>
      )}

      {step === DONE && (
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
          <p className="ob-lead ob-rise d3">{studio ? 'Creator is on (test). Your first room is ready.' : 'You’re on Free. Creator waits under You whenever you want it.'}</p>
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

// ---- Little flat pictures for the three feature pages ------------------------

function ArtIdeas() {
  const rows: [string, string][] = [
    ['Cold open idea', '0:42'],
    ['Ask about the kitchen radio', '1:05'],
    ['Note: cut the shoebox bit', 'note'],
  ]
  return (
    <div className="ob-stack">
      <div className="ob-card ob-rec ob-rise d2">
        <span className="ob-dot" />
        <span className="ob-card-t">Recording…</span>
        <span className="ob-mono ob-card-m">0:12</span>
      </div>
      {rows.map(([t, m], i) => (
        <div key={t} className={'ob-card ob-rise d' + (i + 3)}>
          <span className={'ob-pin' + (m === 'note' ? ' note' : '')} />
          <span className="ob-card-t">{t}</span>
          <span className="ob-mono ob-card-m">{m}</span>
        </div>
      ))}
    </div>
  )
}

function ArtLink() {
  return (
    <div className="ob-stack">
      <div className="ob-card ob-col ob-rise d2">
        <div className="ob-row">
          <span className="ob-card-t">Ep 01 · Kitchen radio</span>
          <span className="ob-mono ob-card-m">v3</span>
        </div>
        <div className="ob-track">
          <span className="ob-track-fill" />
          <span className="ob-mark-at" style={{ left: '28%', animationDelay: '.9s' }} />
          <span className="ob-mark-at" style={{ left: '63%', animationDelay: '1.4s' }} />
        </div>
        <div className="ob-row ob-notes">
          <span className="ob-bubble" style={{ animationDelay: '1.1s' }}>
            <b className="ob-mono">2:14</b> Love this bit
          </span>
          <span className="ob-bubble" style={{ animationDelay: '1.6s' }}>
            <b className="ob-mono">5:40</b> Too long?
          </span>
        </div>
      </div>
      <div className="ob-linkpill ob-rise d4">
        <span className="ob-mono">audilio.app/l/ep-01</span>
        <span className="ob-copy">Copy link</span>
      </div>
    </div>
  )
}

function ArtWords() {
  return (
    <div className="ob-stack">
      <div className="ob-card ob-col ob-rise d2">
        <p className="ob-line">
          <b className="ob-mono">HOST</b> I almost deleted the tape.
        </p>
        <p className="ob-line ob-cut">
          <b className="ob-mono">HOST</b> <span className="ob-strike">But first, a quick detour.</span>
        </p>
        <p className="ob-line ob-pick">
          <b className="ob-mono">GUEST</b> Silence made the house feel rented.
        </p>
      </div>
      <div className="ob-row ob-chips ob-rise d4">
        <span className="ob-chip-s">1 cut</span>
        <span className="ob-chip-s on">Clip · 0:09</span>
      </div>
    </div>
  )
}

function ArtTeam() {
  const people: [string, string, string][] = [
    ['S', 'Sam', 'Editor'],
    ['A', 'Ana', 'Producer'],
  ]
  return (
    <div className="ob-stack">
      <div className="ob-card ob-col ob-rise d2">
        <div className="ob-row">
          <span className="ob-card-t">Kitchen Radio</span>
          <span className="ob-soon ob-mono">COMING SOON</span>
        </div>
        <div className="ob-row ob-people">
          {people.map(([i, n, r], k) => (
            <span key={n} className="ob-person" style={{ animationDelay: `${0.5 + k * 0.2}s` }}>
              <span className="ob-avatar">{i}</span>
              {n} <span className="ob-mono ob-card-m">{r}</span>
            </span>
          ))}
        </div>
        <div className="ob-thread">
          <p className="ob-tnote" style={{ animationDelay: '1s' }}>
            <span className="ob-avatar sm">S</span>
            <span>
              <b className="ob-mono">3:12</b> Tighten this pause
            </span>
          </p>
          <p className="ob-tnote reply" style={{ animationDelay: '1.5s' }}>
            <span className="ob-avatar sm me">Y</span>
            <span>Done, check v4</span>
          </p>
        </div>
      </div>
      <div className="ob-linkpill ob-rise d4">
        <span>Invite to this show</span>
        <span className="ob-copy">Invite</span>
      </div>
    </div>
  )
}
