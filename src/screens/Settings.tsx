import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUsage, shareOf } from '../components/PlanMeters'
import { UsageRings, UsageSheet } from '../components/UsageSheet'
import { Sheet } from '../components/Sheet'
import { usePlan, hours, transcribeLeft } from '../lib/plans'
import { usePrefs, setPref, type Prefs } from '../lib/prefs'
import { canTranscribe } from '../lib/transcribe'
import { Ghost } from '../components/Ghost'
import { useBack } from '../lib/back'
import { useEdgeBack } from '../lib/gestures'
import { NewMenu, type SheetName } from '../components/NewMenu'
import { useToast } from '../components/Toast'
import { clearDemo, demoShowIds, loadExample } from '../lib/sample'
import { pull, refreshUsage, retryHeld, setMyName, useData, wipeDevice } from '../lib/store'
import { openSignUp, replayOnboarding } from './Onboarding'
import { deleteMyAccount, signOut, useAccount } from '../lib/cloud'
import { haptic } from '../lib/util'

type Pane = 'usage' | 'install' | 'delete' | null

export default function Settings() {
  const d = useData()
  const acc = useAccount()
  const [toast, flash] = useToast()
  const [sheet, setSheet] = useState<SheetName>(null)
  const [pane, setPane] = useState<Pane>(null)
  const back = useBack()
  const frameRef = useRef<HTMLDivElement>(null)
  useEdgeBack(frameRef, '/')
  const [used, setUsed] = useState<string>('')
  const close = () => setPane(null)

  useEffect(() => {
    void navigator.storage?.estimate?.().then((e) => setUsed(`${((e.usage ?? 0) / 1048576).toFixed(1)} MB`))
  }, [d.versions.length, d.ideas.length])
  useEffect(() => {
    void refreshUsage()
  }, [acc.userId])

  return (
    <div ref={frameRef} className="frame">
      <Ghost kind="library" />
      <div className={'page' + (sheet || pane ? ' dimmed' : '')}>
        <header className="top" style={{ paddingBottom: 0 }}>
          <div className="row between">
            <button className="back-word tap" onClick={back}>
              back
            </button>
            <span className="mono muted" style={{ fontSize: 10.5, letterSpacing: '0.08em' }}>
              YOU
            </span>
          </div>
        </header>
        <main className="scroll you-page">
          <Profile />
          <UsageCard onOpen={() => (haptic(), setPane('usage'))} />
          <Options used={used} flash={flash} onInstall={() => setPane('install')} />
          <AccountGroup flash={flash} onDelete={() => setPane('delete')} />
          <p className="mono muted" style={{ textAlign: 'center', fontSize: 10.5, margin: '4px 0 0', letterSpacing: '0.08em' }}>
            AUDILIO · PROTOTYPE 0.1
          </p>
        </main>
      </div>
      <UsageSheet open={pane === 'usage'} onClose={close} />
      <InstallSheet open={pane === 'install'} onClose={close} />
      <DeleteSheet open={pane === 'delete'} onClose={close} flash={flash} />
      <NewMenu sheet={sheet} setSheet={setSheet} flash={flash} />
      {toast}
    </div>
  )
}

// ---- Who you are --------------------------------------------------------------

function Profile() {
  const d = useData()
  const acc = useAccount()
  const [editing, setEditing] = useState(false)
  const saved = d.me.name === 'You' ? '' : d.me.name
  const [name, setName] = useState(saved)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (editing) input.current?.focus()
  }, [editing])
  const shown = (editing ? name : saved).trim() || acc.email?.split('@')[0] || ''
  const letter = shown.charAt(0).toUpperCase()
  const save = () => {
    setEditing(false)
    void setMyName(name.trim())
  }
  const status = !acc.userId
    ? { tone: '#B9B2A5', say: 'On this device only' }
    : acc.state === 'offline'
      ? { tone: '#C46B6B', say: 'Offline, will retry' }
      : acc.state === 'syncing' || acc.pending
        ? { tone: '#C9A24A', say: acc.pending ? `${acc.pending} changes waiting` : 'Syncing…' }
        : { tone: '#4F9A8E', say: 'All saved online' }
  return (
    <section className="you-head rise">
      <div className="you-face" aria-hidden="true">
        {letter ? <span className="me-letter">{letter}</span> : <span className="me-word">you</span>}
      </div>
      <div className="you-id">
        {editing ? (
          <input
            ref={input}
            className="you-name-input serif"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            placeholder="Your name"
            aria-label="Your name on notes and ideas"
            maxLength={40}
          />
        ) : (
          <button className="you-name serif" onClick={() => (setName(saved), setEditing(true))} aria-label="Change your name">
            {shown || 'Add your name'}
            <span className="you-edit mono">edit</span>
          </button>
        )}
        <span className="you-sub mono">
          <span className="you-dot" style={{ background: status.tone }} />
          {acc.email ? <span className="you-email">{acc.email}</span> : status.say}
        </span>
      </div>
    </section>
  )
}

// ---- Usage (opens the half sheet) ------------------------------------------------

function UsageCard({ onOpen }: { onOpen: () => void }) {
  const rows = useUsage()
  const p = usePlan()
  const nav = useNavigate()
  const busiest = rows.filter((r) => r.max != null).sort((a, b) => shareOf(b) - shareOf(a))[0]
  return (
    <section className="you-usage rise">
      <button className="you-usage-main" onClick={onOpen} aria-label="Your usage, tap for details">
        <UsageRings rows={rows} size={52} stroke={4} gap={2} />
        <span className="you-usage-text">
          <span className="row" style={{ gap: 6, alignItems: 'baseline' }}>
            <span className="serif" style={{ fontSize: 19, fontWeight: 600 }}>
              {p.plan === 'creator' ? 'Creator' : 'Free'}
            </span>
            <span className="mono muted" style={{ fontSize: 9.5, letterSpacing: '0.08em' }}>
              TEST
            </span>
          </span>
          <span className="muted" style={{ fontSize: 12 }}>
            {busiest ? `${busiest.label}: ${busiest.say}` : 'See what you’ve used'}
          </span>
        </span>
        <span className="you-chev" aria-hidden="true">
          ›
        </span>
      </button>
      {p.plan === 'free' && (
        <button className="chip sm plan-up" onClick={() => nav('/plans')}>
          Upgrade
        </button>
      )}
    </section>
  )
}

// ---- Settings --------------------------------------------------------------------

function Group({ title, children, foot }: { title: string; children: ReactNode; foot?: ReactNode }) {
  return (
    <section className="you-group rise">
      <h2 className="eyebrow">{title}</h2>
      <div className="you-rows">{children}</div>
      {foot && <p className="you-foot">{foot}</p>}
    </section>
  )
}

function Row({ label, sub, children, onClick, danger }: { label: ReactNode; sub?: ReactNode; children?: ReactNode; onClick?: () => void; danger?: boolean }) {
  const body = (
    <>
      <span className="you-row-text">
        <span className="you-row-label" style={danger ? { color: 'var(--accent)' } : undefined}>
          {label}
        </span>
        {sub && <span className="you-row-sub">{sub}</span>}
      </span>
      {children}
    </>
  )
  return onClick ? (
    <button className="you-row tap-row" onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className="you-row">{body}</div>
  )
}

function Toggle({ k, label, sub }: { k: { [K in keyof Prefs]: Prefs[K] extends boolean ? K : never }[keyof Prefs]; label: string; sub?: ReactNode }) {
  const p = usePrefs()
  const on = p[k]
  return (
    <button className="you-row tap-row" role="switch" aria-checked={on} onClick={() => (setPref(k, !on), haptic())}>
      <span className="you-row-text">
        <span className="you-row-label">{label}</span>
        {sub && <span className="you-row-sub">{sub}</span>}
      </span>
      <span className={'switch sm' + (on ? ' on' : '')} aria-hidden="true" />
    </button>
  )
}

function Choice<T extends string | number>({ value, options, onPick, show, label }: { value: T; options: readonly T[]; onPick: (v: T) => void; show: (v: T) => string; label: string }) {
  return (
    <div className="you-seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={String(o)} role="radio" aria-checked={o === value} className={o === value ? 'on' : ''} onClick={() => (onPick(o), haptic())}>
          {show(o)}
        </button>
      ))}
    </div>
  )
}

const Chev = () => (
  <span className="you-chev" aria-hidden="true">
    ›
  </span>
)

function Options({ used, flash, onInstall }: { used: string; flash: (t: string) => void; onInstall: () => void }) {
  const p = usePrefs()
  const d = useData()
  const acc = useAccount()
  const nav = useNavigate()
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  const hasDemo = d.shows.some((s) => demoShowIds().includes(s.id))
  const installed = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone
  const txOk = canTranscribe()
  return (
    <>
      <Group title="Listening">
        <Row label="Start playing at">
          <Choice label="Start speed" value={p.speed} options={[0.8, 1, 1.25, 1.5, 2] as const} show={(v) => `${v}×`} onPick={(v) => setPref('speed', v)} />
        </Row>
        <Row label="Skip buttons jump" sub="With a transcript they jump line by line.">
          <Choice label="Skip length" value={p.skip} options={[10, 15, 30] as const} show={(v) => `${v}s`} onPick={(v) => setPref('skip', v)} />
        </Row>
      </Group>

      <Group title="Recording">
        <Toggle k="cleanMic" label="Clean up background noise" sub="Takes out hum and echo. Off sounds most natural." />
        <Toggle k="awake" label="Keep the screen on" sub="So the screen doesn’t dim mid-take." />
      </Group>

      <Group title="Transcripts">
        <Toggle
          k="autoTranscript"
          label="Transcribe new cuts"
          sub={txOk ? `Every upload gets one. ${hours(transcribeLeft())} left.` : 'Transcripts aren’t set up on this copy of the app.'}
        />
      </Group>

      <Group title="Feel">
        <Toggle k="still" label="Calmer motion" sub="Fewer slides and springs between screens." />
        <Toggle k="buzz" label="Tap vibrations" sub="On phones that support them." />
      </Group>

      <Group title="Your work">
        <Row
          label={acc.userId ? 'Online' : 'Saved on this device'}
          sub={
            acc.userId
              ? `Audio goes up smaller (about half a MB a minute). Full quality stays here${used ? `, ${used} so far` : ''}.`
              : `Not signed in, so nothing leaves this device${used ? ` (${used} so far)` : ''}. Clearing browser data deletes it.`
          }
        >
          {acc.userId && (
            <button className="chip sm" onClick={() => void pull().then(() => flash('Up to date'))}>
              Sync now
            </button>
          )}
        </Row>
        {acc.held > 0 && (
          <Row
            label={acc.held === 1 ? '1 recording waiting' : `${acc.held} recordings waiting`}
            sub="Couldn’t go online. If your space is full, delete old versions or memos first."
          >
            <button className="chip sm" onClick={() => (retryHeld(), flash('Trying again'))}>
              Retry
            </button>
          </Row>
        )}
        <Row label="Demo work" sub={hasDemo ? 'Made-up shows to try things on.' : 'Add three made-up shows to explore.'}>
          {hasDemo ? (
            <button
              className={'chip sm' + (sure ? ' danger-on' : ' danger')}
              onClick={async () => {
                if (!sure) return setSure(true)
                await clearDemo()
                setSure(false)
                flash('Demo cleared')
              }}
            >
              {sure ? 'Tap to confirm' : 'Clear'}
            </button>
          ) : (
            <button
              className="chip sm"
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                await loadExample()
                setBusy(false)
                flash('Demo added')
              }}
            >
              {busy ? 'Adding…' : 'Add'}
            </button>
          )}
        </Row>
      </Group>

      <Group title="App">
        <Row label="Plans and prices" onClick={() => nav('/plans')}>
          <Chev />
        </Row>
        <Row label="Welcome tour" onClick={replayOnboarding}>
          <Chev />
        </Row>
        {installed ? (
          <Row label="On your home screen">
            <span className="mono muted" style={{ fontSize: 11 }}>
              ✓
            </span>
          </Row>
        ) : (
          <Row label="Add to home screen" sub="Opens full screen, like an app." onClick={onInstall}>
            <Chev />
          </Row>
        )}
      </Group>
    </>
  )
}

// ---- Account --------------------------------------------------------------------

function AccountGroup({ flash, onDelete }: { flash: (t: string) => void; onDelete: () => void }) {
  const acc = useAccount()
  const [sure, setSure] = useState(false)
  if (acc.userId)
    return (
      <Group title="Account">
        <Row label="Sign out" sub="Your work stays on this device." onClick={() => void signOut().then(() => flash('Signed out. Your work stays on this device.'))}>
          <Chev />
        </Row>
        <Row label="Delete account" danger onClick={onDelete}>
          <Chev />
        </Row>
      </Group>
    )
  return (
    <Group title="Account">
      {acc.state !== 'off' && (
        <Row label="Sign in or create account" sub="Keep work online and share links with anyone." onClick={openSignUp}>
          <Chev />
        </Row>
      )}
      <Row
        label={sure ? 'Tap again to wipe this device' : 'Reset app'}
        sub="Deletes everything here and starts over."
        danger
        onClick={async () => {
          if (!sure) return setSure(true)
          await wipeDevice()
          window.location.replace(window.location.pathname)
        }}
      >
        <Chev />
      </Row>
    </Group>
  )
}

// ---- Half sheets ------------------------------------------------------------------

function InstallSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent)
  const steps = ios
    ? ['Open Audilio in Safari.', 'Tap Share, the square with an arrow.', 'Tap Add to Home Screen, then Add.']
    : ['Open Audilio in Chrome.', 'Tap the menu, the three dots.', 'Tap Install app, then Install.']
  return (
    <Sheet open={open} onClose={onClose} label="Add to home screen">
      <span className="eyebrow" style={{ marginTop: 4 }}>
        {ios ? 'iPhone' : 'Android'}
      </span>
      <h2 style={{ marginTop: 0 }}>Put Audilio on your home screen</h2>
      <ol className="you-steps">
        {steps.map((s, i) => (
          <li key={s}>
            <span className="you-step-n mono">{i + 1}</span>
            {s}
          </li>
        ))}
      </ol>
      <p>It opens full screen, without the browser bars.</p>
      <button className="pill soft" style={{ height: 44, fontSize: 14 }} onClick={onClose}>
        Done
      </button>
    </Sheet>
  )
}

// Deletes the online account (shows, audio, sign-in) and wipes this device, then
// starts again from the welcome screens. Needs DELETE typed to go ahead.
function DeleteSheet({ open, onClose, flash }: { open: boolean; onClose: () => void; flash: (t: string) => void }) {
  const [word, setWord] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) setWord('')
  }, [open])
  return (
    <Sheet open={open} onClose={onClose} label="Delete account">
      <h2 style={{ marginTop: 6 }}>Delete your account?</h2>
      <p>This deletes your account, all your work, ideas and notes saved online, and your uploaded audio. It also wipes Audilio on this device. It can’t be undone.</p>
      <label className="field" style={{ fontSize: 13 }}>
        Type DELETE to confirm
        <input className="input" value={word} onChange={(e) => setWord(e.target.value)} autoCapitalize="characters" placeholder="DELETE" />
      </label>
      <div className="row" style={{ gap: 8 }}>
        <button
          className="pill accent"
          style={{ flex: 1, height: 44, fontSize: 14 }}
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
        <button className="pill soft" style={{ height: 44, fontSize: 14 }} onClick={onClose}>
          Cancel
        </button>
      </div>
    </Sheet>
  )
}
