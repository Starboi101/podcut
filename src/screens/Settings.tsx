import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { PlanMeters } from '../components/PlanMeters'
import { usePlan } from '../lib/plans'
import { Ghost } from '../components/Ghost'
import { useBack } from '../lib/back'
import { useEdgeBack } from '../lib/gestures'
import { NewMenu, type SheetName } from '../components/NewMenu'
import { useToast } from '../components/Toast'
import { clearDemo, demoShowIds, loadExample } from '../lib/sample'
import { listenerName, pull, refreshUsage, retryHeld, setMyName, useData, wipeDevice } from '../lib/store'
import { openSignUp, replayOnboarding } from './Onboarding'
import { deleteMyAccount, signOut, useAccount } from '../lib/cloud'

export default function Settings() {
  const d = useData()
  const [toast, flash] = useToast()
  const [sheet, setSheet] = useState<SheetName>(null)
  const back = useBack()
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
            <button className="back-word tap" onClick={back}>
              back
            </button>
          </div>
          <h1 className="serif" style={{ margin: 0, fontSize: 30 }}>
            You
          </h1>
        </header>
        <main className="scroll" style={{ padding: '8px 16px 60px', display: 'flex', flexDirection: 'column', gap: 18 }}>
          <AccountControls flash={flash} />
          <PlanSection />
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
              Everything is saved in Audilio on this device{used ? ` (${used} so far)` : ''}. There is no account and nothing is uploaded, so share links only open here for now. Deleting the app or clearing your browser data deletes your work.
            </p>
            {listenerName.get() && (
              <span className="muted" style={{ fontSize: 12 }}>
                Name used when you preview as a listener: {listenerName.get()}
              </span>
            )}
          </Section>

          <Section title="Put Audilio on your home screen">
            {installed ? (
              <p style={{ margin: 0, fontSize: 13 }}>You’re using the home-screen app.</p>
            ) : (
              <ol className="muted" style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.7 }}>
                <li>Open Audilio in Safari (iPhone) or Chrome (Android).</li>
                <li>iPhone: tap Share, then Add to Home Screen. Android: tap the menu, then Install app.</li>
                <li>Open Audilio from your home screen. It opens full screen like an app.</li>
              </ol>
            )}
          </Section>

          <p className="mono muted" style={{ textAlign: 'center', fontSize: 11, margin: '6px 0 0' }}>
            AUDILIO · PROTOTYPE 0.1
          </p>
        </main>
      </div>
      <NewMenu sheet={sheet} setSheet={setSheet} flash={flash} />
      {toast}
    </div>
  )
}

// Signed in: sync state, and how much of the 50 MB of online space is used.
function AccountSection({ flash }: { flash: (t: string) => void }) {
  const acc = useAccount()
  useEffect(() => {
    void refreshUsage()
  }, [acc.userId])
  if (acc.state === 'off' || !acc.userId) return null
  const label = acc.state === 'syncing' ? 'Syncing…' : acc.state === 'offline' ? 'Offline, will retry' : acc.pending ? `${acc.pending} changes waiting` : 'All saved online'
  return (
    <Section title="Online">
      <div className="row between" style={{ gap: 10 }}>
        <span className="mono muted" style={{ fontSize: 11 }}>
          <span style={{ display: 'inline-block', width: 7, height: 7, borderRadius: 4, marginRight: 6, background: acc.state === 'offline' ? '#C46B6B' : acc.state === 'syncing' || acc.pending ? '#C9A24A' : '#4F9A8E' }} />
          {label}
        </span>
        <button className="chip" onClick={() => void pull().then(() => flash('Up to date'))}>
          Sync now
        </button>
      </div>
      {acc.held > 0 && (
        <div className="row between" style={{ gap: 10 }}>
          <span style={{ fontSize: 13, lineHeight: 1.45 }}>
            {acc.held === 1 ? '1 recording is' : `${acc.held} recordings are`} only on this phone because {acc.held === 1 ? 'it' : 'they'} couldn’t go online. If your space is full, delete old versions or memos to make room, then try again.
          </span>
          <button className="chip" style={{ flexShrink: 0 }} onClick={() => (retryHeld(), flash('Trying again'))}>
            Try again
          </button>
        </div>
      )}
      <span className="muted" style={{ fontSize: 12, lineHeight: 1.45 }}>
        Audio is made smaller before it goes online (about half a MB a minute). The full-quality file stays on this phone.
      </span>
    </Section>
  )
}

// Your plan and how much of it you've used, with the way to Plans.
function PlanSection() {
  const p = usePlan()
  const nav = useNavigate()
  return (
    <Section title="Plan">
      <div className="row between" style={{ gap: 10 }}>
        <span className="row" style={{ gap: 8, alignItems: 'baseline' }}>
          <span className="serif" style={{ fontSize: 22, fontWeight: 600 }}>
            {p.plan === 'creator' ? 'Creator' : 'Free'}
          </span>
          <span className="mono muted" style={{ fontSize: 10.5 }}>
            TEST
          </span>
        </span>
        <button className={'chip sm' + (p.plan === 'free' ? ' plan-up' : '')} onClick={() => nav('/plans')}>
          {p.plan === 'free' ? 'Upgrade' : 'See plans'}
        </button>
      </div>
      <PlanMeters compact />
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
        This deletes your account, all your work, ideas and notes saved online, and your uploaded audio. It also wipes Audilio on this phone and takes you back to the welcome screens. It can’t be undone.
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
  return <RealAccountControls flash={flash} />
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
