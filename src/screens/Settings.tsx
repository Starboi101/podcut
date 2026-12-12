import { useEffect, useState } from 'react'
import { NewMenu, type SheetName } from '../components/NewMenu'
import { TabBar } from '../components/TabBar'
import { useToast } from '../components/Toast'
import { clearDemo, demoShowIds, loadExample } from '../lib/sample'
import { listenerName, pull, setMyName, useData } from '../lib/store'
import { replayOnboarding } from './Onboarding'
import { sendSignInLink, signOut, useAccount } from '../lib/cloud'

export default function Settings() {
  const d = useData()
  const [toast, flash] = useToast()
  const [sheet, setSheet] = useState<SheetName>(null)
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
    <div className="frame">
      <div className={'page' + (sheet ? ' dimmed' : '')}>
        <header className="top">
          <h1 className="serif" style={{ margin: 0, fontSize: 30 }}>
            Settings
          </h1>
        </header>
        <main className="scroll" style={{ padding: '8px 16px 120px', display: 'flex', flexDirection: 'column', gap: 18 }}>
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

          <Section title="Demo shows">
            <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
              Three made-up shows with ideas, a rough cut with three versions, notes and an edit, so you can try everything. Clearing them never touches your own work.
            </p>
            {hasDemo ? (
              <button
                className="pill soft"
                style={{ color: sure ? '#fff' : '#9A2B12', background: sure ? '#9A2B12' : undefined }}
                onClick={async () => {
                  if (!sure) return setSure(true)
                  await clearDemo()
                  setSure(false)
                  flash('Demo shows cleared')
                }}
              >
                {sure ? 'Tap again to clear the demo' : 'Clear demo shows'}
              </button>
            ) : (
              <button
                className="pill soft"
                disabled={busy}
                onClick={async () => {
                  setBusy(true)
                  await loadExample()
                  setBusy(false)
                  flash('Demo shows added')
                }}
              >
                {busy && <span className="spinner" />}
                {busy ? 'Adding…' : 'Add demo shows'}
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
        <TabBar current="settings" onNew={() => setSheet('new')} />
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
  if (acc.state === 'off') return null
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
      <button className="link muted" style={{ alignSelf: 'flex-start', fontSize: 13 }} onClick={() => void signOut().then(() => flash('Signed out. Your shows stay on this phone.'))}>
        Sign out
      </button>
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
