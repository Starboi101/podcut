import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Cover } from '../components/Cover'
import { MeDot } from '../components/MeDot'
import { NewMenu, type SheetName } from '../components/NewMenu'
import { Sheet } from '../components/Sheet'
import { TabBar } from '../components/TabBar'
import { useToast } from '../components/Toast'
import { kindOf, wordsOf } from '../lib/kinds'
import { useData } from '../lib/store'
import { ACTIVITY, INVITE, PEOPLE, ROLE_SAYS, TEAMS, type Role, type Team } from '../lib/teamsDemo'
import { haptic, plural } from '../lib/util'

// Teams preview. A team is the people on one show, series or collection, or on
// a single piece. They only see what they're invited to. Notebooks stay private.
// Everything on this page is made up until real sign-in is switched on.

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((w) => w.charAt(0))
    .join('')
    .slice(0, 2)
    .toUpperCase()

function Face({ person, me, size = 28 }: { person?: string; me?: string; size?: number }) {
  const p = person ? PEOPLE[person] : undefined
  const name = p?.name ?? me ?? 'You'
  return (
    <span className={'tm-face' + (p ? '' : ' me')} style={{ width: size, height: size, fontSize: size * 0.44, background: p?.color }} title={name} aria-hidden="true">
      {initials(name).charAt(0)}
    </span>
  )
}

export default function Teams() {
  const d = useData()
  const [toast, flash] = useToast()
  const [sheet, setSheet] = useState<SheetName>(null)
  const [teams, setTeams] = useState<Team[]>(TEAMS)
  const [invite, setInvite] = useState<'open' | 'leaving' | 'gone'>('open')
  const [open, setOpen] = useState<string | null>(null)
  const [inviting, setInviting] = useState<string | null>(null)
  const me = d.me.name && d.me.name !== 'You' ? d.me.name : 'You'
  const meLabel = me === 'You' ? 'You' : `${me} (you)`

  const showFor = (t: Team) => d.shows.find((s) => s.name === t.showName)
  const kindLine = (t: Team) => {
    const w = wordsOf(showFor(t) ?? { kind: t.id === 't4' ? 'essay' : 'podcast' })
    return t.pieceTitle ? `One ${w.item.toLowerCase()} only` : `Whole ${w.group.toLowerCase()}`
  }
  const pieceLink = (t: Team) => {
    const e = t.pieceTitle ? d.episodes.find((x) => x.title === t.pieceTitle) : undefined
    return e ? `/e/${e.id}/${e.stage}` : null
  }

  const join = () => {
    haptic()
    setInvite('leaving')
    setTimeout(() => {
      setInvite('gone')
      setTeams((ts) => [INVITE, ...ts])
      setOpen(INVITE.id)
      flash('Joined Field Notes. Preview only, nothing was sent.')
    }, 420)
  }

  const setRole = (teamId: string, person: string) => {
    haptic()
    setTeams((ts) =>
      ts.map((t) =>
        t.id !== teamId
          ? t
          : { ...t, members: t.members.map((m) => (m.person === person && m.role !== 'Owner' ? { ...m, role: (m.role === 'Editor' ? 'Commenter' : 'Editor') as Role } : m)) },
      ),
    )
  }

  const people = new Set(teams.flatMap((t) => t.members.map((m) => m.person))).size

  return (
    <div className="frame">
      <div className={'page' + (sheet || inviting ? ' dimmed' : '')}>
        <header className="top">
          <div className="row between">
            <h1 className="serif" style={{ margin: 0, fontSize: 30 }}>
              Teams
            </h1>
            <div className="row" style={{ gap: 8 }}>
              <button
                className="tm-mini"
                onClick={() => {
                  haptic()
                  setInviting(teams[0]?.id ?? '')
                }}
              >
                Invite
              </button>
              <MeDot />
            </div>
          </div>
          <span className="mono muted" style={{ fontSize: 11 }}>
            {plural(teams.length, 'team').toUpperCase()} · {plural(people, 'person', 'people').toUpperCase()} · PREVIEW
          </span>
        </header>

        <main className="scroll" style={{ padding: '8px 16px 120px', display: 'flex', flexDirection: 'column', gap: 18 }}>
          {invite !== 'gone' && (
            <section className={'tm-invite rise' + (invite === 'leaving' ? ' leaving' : '')}>
              <div className="row" style={{ gap: 12 }}>
                <Cover palette={INVITE.palette} size={44} radius={10} />
                <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1 }}>
                  <span style={{ fontSize: 12, color: 'var(--accent)', fontWeight: 600 }}>{PEOPLE[INVITE.from]!.name} invited you</span>
                  <span className="serif" style={{ fontSize: 19, lineHeight: 1.15 }}>
                    {INVITE.name}
                  </span>
                  <span className="muted" style={{ fontSize: 12 }}>
                    Series · as Commenter · {ROLE_SAYS.Commenter.toLowerCase()}
                  </span>
                </span>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <button className="tm-mini" onClick={join}>
                  Join
                </button>
                <button
                  className="tm-mini soft"
                  onClick={() => {
                    haptic()
                    setInvite('leaving')
                    setTimeout(() => setInvite('gone'), 420)
                  }}
                >
                  Not now
                </button>
              </div>
            </section>
          )}

          <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <p className="eyebrow" style={{ padding: '0 4px' }}>
              Shared with people
            </p>
            {teams.map((t, k) => {
              const isOpen = open === t.id
              const owner = t.you === 'Owner'
              const link = pieceLink(t)
              return (
                <article key={t.id} className={'tm-card rise' + (isOpen ? ' open' : '')} style={{ animationDelay: `${k * 60}ms` }}>
                  <button
                    className="tm-head tap"
                    aria-expanded={isOpen}
                    onClick={() => {
                      haptic()
                      setOpen(isOpen ? null : t.id)
                    }}
                  >
                    <Cover palette={showFor(t)?.palette ?? t.palette} art={showFor(t)?.art} size={44} radius={10} />
                    <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1 }}>
                      <span style={{ fontSize: 15, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.name}</span>
                      <span className="muted" style={{ fontSize: 12 }}>
                        {kindLine(t)} · {owner ? 'you own it' : `you’re ${t.you.toLowerCase()}`}
                      </span>
                    </span>
                    <span className="tm-faces">
                      {owner && <Face me={me} />}
                      {t.members.slice(0, 3).map((m) => (
                        <Face key={m.person} person={m.person} />
                      ))}
                    </span>
                    <span className="tm-chev" aria-hidden="true" />
                  </button>
                  <div className="tm-more">
                    <div>
                      <div className="tm-inner">
                        {owner && <MemberRow name={meLabel} role="Owner" face={<Face me={me} />} />}
                        {t.members.map((m) => (
                          <MemberRow
                            key={m.person}
                            name={PEOPLE[m.person]!.name}
                            role={m.role}
                            face={<Face person={m.person} />}
                            onRole={owner && m.role !== 'Owner' ? () => setRole(t.id, m.person) : undefined}
                          />
                        ))}
                        {!owner && <MemberRow name={meLabel} role={t.you} face={<Face me={me} />} />}
                        <span className="muted" style={{ fontSize: 12 }}>
                          {owner ? 'They see' : 'Everyone here sees'} {t.pieceTitle ? `“${t.pieceTitle}” only` : `${t.name} only`}. {owner ? 'Nothing else in your library.' : 'Nothing else in anyone’s library.'}
                          {owner && ' Tap a role to change it.'}
                        </span>
                        <div className="row" style={{ gap: 6 }}>
                          {owner && (
                            <button
                              className="tm-mini"
                              onClick={() => {
                                haptic()
                                setInviting(t.id)
                              }}
                            >
                              Invite to this
                            </button>
                          )}
                          {link && (
                            <Link to={link} className="tm-mini soft" style={{ display: 'flex', alignItems: 'center' }}>
                              Open
                            </Link>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </article>
              )
            })}
          </section>

          <section style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <div className="row between" style={{ padding: '0 4px 4px' }}>
              <p className="eyebrow">Lately</p>
              <Link to="/notes" className="mono" style={{ fontSize: 11, color: 'var(--accent)' }}>
                ALL NOTES
              </Link>
            </div>
            <div style={{ padding: '2px 12px', borderRadius: 16, background: 'var(--card)' }}>
              {ACTIVITY.map((a, k) => (
                <div key={a.id} className="tm-act rise" style={{ animationDelay: `${120 + k * 60}ms` }}>
                  <Face person={a.person} size={26} />
                  <span style={{ display: 'flex', flexDirection: 'column', gap: 3, flex: 1, minWidth: 0 }}>
                    <span style={{ fontSize: 13, lineHeight: 1.35 }}>
                      <b style={{ fontWeight: 600 }}>{PEOPLE[a.person]!.name.split(' ')[0]}</b> {a.text}
                      <span className="muted"> · {a.where}</span>
                    </span>
                    {a.quote && (
                      <span className="muted" style={{ fontSize: 13, lineHeight: 1.4, fontFamily: 'var(--serif)', fontStyle: 'italic' }}>
                        “{a.quote}”
                      </span>
                    )}
                  </span>
                  <span className="mono muted" style={{ fontSize: 10.5, paddingTop: 2 }}>
                    {a.ago}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <p className="tm-private">Idea notebooks stay private. Nobody on a team sees your ideas unless you move one into a shared piece.</p>
        </main>
        <TabBar current="teams" onNew={() => setSheet('new')} />
      </div>
      <InviteSheet
        target={inviting}
        teams={teams}
        onClose={() => setInviting(null)}
        onSend={(what) => {
          setInviting(null)
          flash(`Invite to ${what} is ready. Invites switch on with real sign-in.`)
        }}
      />
      <NewMenu sheet={sheet} setSheet={setSheet} flash={flash} />
      {toast}
    </div>
  )
}

function MemberRow({ name, role, face, onRole }: { name: string; role: Role; face: React.ReactNode; onRole?: () => void }) {
  return (
    <div className="row" style={{ gap: 10 }}>
      {face}
      <span style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
        <span style={{ fontSize: 13.5, fontWeight: 600 }}>{name}</span>
        <span className="muted" style={{ fontSize: 11.5 }}>
          {ROLE_SAYS[role]}
        </span>
      </span>
      {onRole ? (
        <button className="tm-role tap" onClick={onRole} aria-label={`${name} is ${role}. Tap to change.`}>
          {role}
        </button>
      ) : (
        <span className={'tm-role' + (role === 'Owner' ? ' owner' : '')} style={{ display: 'flex', alignItems: 'center' }}>
          {role}
        </span>
      )}
    </div>
  )
}

function InviteSheet({ target, teams, onClose, onSend }: { target: string | null; teams: Team[]; onClose: () => void; onSend: (what: string) => void }) {
  const d = useData()
  const [pick, setPick] = useState<string | null>(null)
  const [role, setRoleState] = useState<Role>('Commenter')
  const [email, setEmail] = useState('')
  const [last, setLast] = useState<string | null>(null)
  if (target !== last) {
    setLast(target)
    if (target !== null) setPick(teams.find((t) => t.id === target)?.name ?? null)
  }
  // Anything you own can get a team: shared ones first, then the rest of your shows.
  const owned = teams.filter((t) => t.you === 'Owner').map((t) => t.name)
  const rest = d.shows.filter((s) => !s.single && kindOf(s) !== 'ideas' && !owned.includes(s.name)).map((s) => s.name)
  const notebooks = d.shows.filter((s) => kindOf(s) === 'ideas')
  return (
    <Sheet open={target !== null} onClose={onClose} label="Invite someone">
      <h2 className="serif" style={{ margin: 0 }}>
        Invite someone
      </h2>
      <span className="field">
        To
        <span className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {[...owned, ...rest].map((n) => (
            <button key={n} className="chip sm" aria-pressed={pick === n} onClick={() => setPick(n)}>
              {n}
            </button>
          ))}
          {notebooks.map((s) => (
            <button key={s.id} className="chip sm" disabled style={{ opacity: 0.45 }} aria-label={`${s.name} is a private notebook`}>
              {s.name} · private
            </button>
          ))}
        </span>
      </span>
      <label className="field">
        Their email
        <input className="input" type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
      </label>
      <span className="field">
        As
        <span className="row" style={{ gap: 6 }}>
          {(['Editor', 'Commenter'] as Role[]).map((r) => (
            <button key={r} className="chip sm" aria-pressed={role === r} onClick={() => setRoleState(r)}>
              {r}
            </button>
          ))}
          <span className="muted" style={{ fontSize: 12, fontWeight: 500 }}>
            {ROLE_SAYS[role].toLowerCase()}
          </span>
        </span>
      </span>
      <span className="muted" style={{ fontSize: 12 }}>
        They’ll only see {pick ?? 'what you pick'}. Your other work and idea notebooks stay private.
      </span>
      <button
        className="pill"
        disabled={!pick}
        onClick={() => {
          haptic()
          setEmail('')
          onSend(pick ?? '')
        }}
      >
        Send invite
      </button>
    </Sheet>
  )
}
