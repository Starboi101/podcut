import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Ghost } from '../components/Ghost'
import { useEdgeBack } from '../lib/gestures'
import { NewMenu, type SheetName } from '../components/NewMenu'
import { useToast } from '../components/Toast'
import { clearDemo, demoShowIds, loadExample } from '../lib/sample'
import { listenerName, pull, setMyName, useData, wipeDevice } from '../lib/store'
import { openSignUp, replayOnboarding, testDeleteAccount } from './Onboarding'
import { TEST_SIGNIN, useTestAccount } from '../lib/testAccount'
import { deleteMyAccount, sendSignInLink, signOut, useAccount } from '../lib/cloud'

export default function Settings() {
  const d = useData()
  const [toast, flash] = useToast()
  const [sheet, setSheet] = useState<SheetName>(null)
  const nav = useNavigate()
  const frameRef = useRef<HTMLDivElement>(null)
  useEdgeBack(frameRef, '/')
  const [name, setName] = useState(d.me.name === 'You' ? '' : d.me.name)
  const [used, setUsed] = useState<string>('')
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const hasDemo = d.shows.some((s) => demoShowIds().includes(s.id))
  const installed = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone

  useEffect(() => {
    void navigator.storage?.estimate?.().then((e) => setUsed(`${((e.usage ?? 0) / 1048576).toFixed(1)} MB`))
  }, [d.versions.length, d.ideas.length])

  return (
    <div ref={frameRef} className="frame">
      <Ghost kind="library" />
      <div className={'page' + (sheet ? ' dimmed' : '')}>
        <header className="top">
          <div className="row" style={{ gap: 10 }}>
            <button className="back-word tap" onClick={() => (window.history.length > 1 ? nav(-1) : nav('/', { replace: true }))}>
              back
            </button>
          </div>
          <h1 className="serif" style={{ margin: 0, fontSize: 30 }}>
            You
          </h1>
        </header>
        <main className="scroll" style={{ padding: '8px 16px 60px', display: 'flex', flexDirection: 'column', gap: 18 }}>
          <AccountControls flash={flash} />
          <AccountSection flash={flash} />

          <Section title="You">
            <label className="field">
              Your name on notes and ideas
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Mhran" onBlur={() => setMyName(name)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
            </label>
            <span className="muted" style={{ fontSize: 12 }}>
              Saved when you leave the box. Applies to new notes and ideas.
            </span>
          </Section>

          <Section title="Welcome tour">
            <button className="pill soft" style={{ alignSelf: 'flex-start' }} onClick={replayOnboarding}>
              Show the welcome screens again
            </button>
          </Section>

          <Section title="Demo work">
            <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
              Three made-up shows with ideas, a rough cut with three versions, notes and an edit, so you can try everything. Clearing them never touches your own work.
            </p>
            {hasDemo ? (
              <button
                className="pill soft"
                style={{ color: sure ? '#fff' : '#E8542A', background: sure ? '#E8542A' : undefined }}
                onClick={async () => {
                  if (!sure) return setSure(true)
                  await clearDemo()
                  setSure(false)
                  flash('Demo cleared')
                }}
              >
                {sure ? 'Tap again to clear the demo' : 'Clear the demo'}
              </button>
            ) : (
              <button
                className="pill soft"
                disabled={busy}
                onClick={async () => {
                  setBusy(true)
                  await loadExample()
                  setBusy(false)
                  flash('Demo added')
                }}
              >
                {busy && <span className="spinner" />}
                {busy ? 'Adding…' : 'Add the demo'}
              </button>
            )}
          </Section>

          <Section title="Where your work lives">
            <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
              Everything is saved in podcut on this device{used ? ` (${used} so far)` : ''}. There is no account and nothing is uploaded, so share links only open here for now. Deleting the app or clearing your browser data deletes your work.
            </p>
            {listenerName.get() && (
              <span className="muted" style={{ fontSize: 12 }}>
                Name used when you preview as a listener: {listenerName.get()}
              </span>
            )}
          </Section>

          <Section title="Put podcut on your home screen">
            {installed ? (
              <p style={{ margin: 0, fontSize: 13 }}>You’re using the home-screen app.</p>
            ) : (
              <ol className="muted" style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.7 }}>
                <li>Open podcut in Safari (iPhone) or Chrome (Android).</li>
                <li>iPhone: tap Share, then Add to Home Screen. Android: tap the menu, then Install app.</li>
                <li>Open podcut from your home screen. It opens full screen like an app.</li>
              </ol>
            )}
          </Section>

          <p className="mono muted" style={{ textAlign: 'center', fontSize: 11, margin: '6px 0 0' }}>
            PODCUT · PROTOTYPE 0.1
          </p>
        </main>
      </div>
      <NewMenu sheet={sheet} setSheet={setSheet} flash={flash} />
      {toast}
    </div>
  )
}

// Sign in so your shows are kept online, sync across devices, and links open for anyone.
function AccountSection({ flash }: { flash: (t: string) => void }) {
  const acc = useAccount()
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState('')
  const [busy, setBusy] = useState(false)
  if (TEST_SIGNIN || acc.state === 'off' || !acc.userId) return null
  if (!acc.userId)
    return (
      <Section title="Online">
        <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
          Sign in to keep your shows online. They sync to your other devices and your share links open for anyone. Demo shows stay on this phone.
        </p>
        {sent ? (
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
            Check <b>{sent}</b> and tap the link in the email. Open it in this same browser. Nothing there? Check spam, or{' '}
            <button className="link" style={{ color: 'var(--accent)', fontWeight: 600 }} onClick={() => setSent('')}>
              try again
            </button>
            .
          </p>
        ) : (
          <>
            <input className="input" type="email" inputMode="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            <button
              className="pill"
              disabled={busy || !/.+@.+\..+/.test(email)}
              onClick={async () => {
                setBusy(true)
                try {
                  await sendSignInLink(email)
                  setSent(email.trim())
                } catch (e) {
                  flash((e as Error).message || 'Couldn’t send the link')
                } finally {
                  setBusy(false)
                }
              }}
            >
              {busy ? 'Sending…' : 'Email me a sign-in link'}
            </button>
          </>
        )}
      </Section>
    )
  const label = acc.state === 'syncing' ? 'Syncing…' : acc.state === 'offline' ? 'Offline, will retry' : acc.pending ? `${acc.pending} changes waiting` : 'All saved online'
  return (
    <Section title="Online">
      <div className="row between" style={{ gap: 10 }}>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
          <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}>{acc.email}</span>
          <span className="mono muted" style={{ fontSize: 11 }}>
            <span style={{ display: 'inline-block', width: 7, height: 7, borderRadius: 4, marginRight: 6, background: acc.state === 'offline' ? '#C46B6B' : acc.state === 'syncing' || acc.pending ? '#C9A24A' : '#4F9A8E' }} />
            {label}
          </span>
        </span>
        <button className="pill soft" style={{ flexShrink: 0 }} onClick={() => void pull().then(() => flash('Up to date'))}>
          Sync now
        </button>
      </div>
    </Section>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="card rise" style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 16 }}>
      <h2 className="eyebrow">{title}</h2>
      {children}
    </section>
  )
}

// Deletes the online account (shows, audio, sign-in) and wipes this phone, then
// starts again from the welcome screens. Two taps, with a typed confirmation.
function DeleteAccount({ flash }: { flash: (t: string) => void }) {
  const [open, setOpen] = useState(false)
  const [word, setWord] = useState('')
  const [busy, setBusy] = useState(false)
  if (!open)
    return (
      <button className="link" style={{ alignSelf: 'flex-start', fontSize: 13, color: '#E8542A', fontWeight: 600 }} onClick={() => setOpen(true)}>
        Delete account
      </button>
    )
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 14, borderRadius: 16, background: '#F7E6E0' }}>
      <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
        This deletes your account, all your work, ideas and notes saved online, and your uploaded audio. It also wipes podcut on this phone and takes you back to the welcome screens. It can’t be undone.
      </p>
      <label className="field" style={{ fontSize: 13 }}>
        Type DELETE to confirm
        <input className="input" value={word} onChange={(e) => setWord(e.target.value)} autoCapitalize="characters" placeholder="DELETE" />
      </label>
      <div className="row" style={{ gap: 8 }}>
        <button
          className="pill"
          style={{ background: '#E8542A', color: '#fff' }}
          disabled={busy || word.trim().toUpperCase() !== 'DELETE'}
          onClick={async () => {
            setBusy(true)
            try {
              await deleteMyAccount()
              await wipeDevice()
              window.location.replace(window.location.pathname)
            } catch (e) {
              flash((e as Error).message || 'Couldn’t delete the account')
              setBusy(false)
            }
          }}
        >
          {busy ? 'Deleting…' : 'Delete everything'}
        </button>
        <button className="pill soft" onClick={() => (setOpen(false), setWord(''))}>
          Cancel
        </button>
      </div>
    </div>
  )
}

// Always at the top of the You page: who you are, and the ways out.
function AccountControls({ flash }: { flash: (t: string) => void }) {
  if (TEST_SIGNIN) return <TestAccountControls />
  return <RealAccountControls flash={flash} />
}

// Test mode: a pretend account kept on this phone. Delete sends testers back to onboarding.
function TestAccountControls() {
  const email = useTestAccount()
  return (
    <Section title="Account">
      {email ? (
        <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}>{email}</span>
      ) : (
        <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
          You’re not signed in.
        </p>
      )}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {!email && (
          <button className="pill" onClick={openSignUp}>
            Sign in or create account
          </button>
        )}
        <button className="pill soft" style={{ color: '#E8542A' }} onClick={testDeleteAccount}>
          Delete account
        </button>
      </div>
      <span className="muted mono" style={{ fontSize: 11 }}>
        Test mode: sign-in is pretend and Delete account removes nothing. It takes you back to the welcome screens.
      </span>
    </Section>
  )
}

function RealAccountControls({ flash }: { flash: (t: string) => void }) {
  const acc = useAccount()
  const [sure, setSure] = useState(false)
  if (acc.userId)
    return (
      <Section title="Account">
        <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}>{acc.email}</span>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="pill soft" onClick={() => void signOut().then(() => flash('Signed out. Your work stays on this phone.'))}>
            Sign out
          </button>
        </div>
        <DeleteAccount flash={flash} />
      </Section>
    )
  return (
    <Section title="Account">
      <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
        You’re not signed in. Everything is on this phone only.
      </p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {acc.state !== 'off' && (
          <button className="pill" onClick={openSignUp}>
            Sign in or create account
          </button>
        )}
        <button
          className="pill soft"
          style={{ color: sure ? '#fff' : '#E8542A', background: sure ? '#E8542A' : undefined }}
          onClick={async () => {
            if (!sure) return setSure(true)
            await wipeDevice()
            window.location.replace(window.location.pathname)
          }}
        >
          {sure ? 'Tap again: wipe this phone and start over' : 'Reset app'}
        </button>
      </div>
    </Section>
  )
}
