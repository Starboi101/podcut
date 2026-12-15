import { useEffect, useMemo, useState } from 'react'
import { askUpgrade, peopleLeft, refreshPlan, usePlan } from '../lib/plans'
import { Link } from 'react-router-dom'
import { Cover } from '../components/Cover'
import { MeDot } from '../components/MeDot'
import { NewMenu, type SheetName } from '../components/NewMenu'
import { Sheet } from '../components/Sheet'
import { TabBar, Constellation } from '../components/TabBar'
import { useToast } from '../components/Toast'
import { openSignUp } from './Onboarding'
import { kindOf, lower, wordsOf } from '../lib/kinds'
import { authorLabel, isMyNote, myName, syncNow, useData } from '../lib/store'
import * as T from '../lib/teams'
import type { Show } from '../lib/types'
import { haptic, plural, when } from '../lib/util'

// Teams. A team is the people on one show, series or collection, or on one
// piece. They only see what they're invited to. Idea notebooks stay private.
// Invites arrive here, on the Teams page, with a dot on the tab.

const FACE_COLORS = ['#E9C9A8', '#8FB3D9', '#BFC9A8', '#E3A6B4', '#C9B6F2', '#F2D49B']
const colorFor = (k: string) => FACE_COLORS[[...k].reduce((a, c) => a + c.charCodeAt(0), 0) % FACE_COLORS.length]!

function Face({ name, me, size = 28, k }: { name: string; me?: boolean; size?: number; k?: string }) {
  return (
    <span
      className={'tm-face' + (me ? ' me' : '')}
      style={{ width: size, height: size, fontSize: size * 0.44, background: me ? undefined : colorFor(k ?? name) }}
      title={name}
      aria-hidden="true"
    >
      {name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  )
}

const seatName = (s: T.Seat) => s.name || T.nameFromEmail(s.email)
const keyOf = (s: T.Seat) => s.show_id + '|' + (s.episode_id ?? '')

interface Team {
  key: string
  showId: string
  episodeId: string | null
  name: string
  kind: string | null
  owner: string
  ownerName: string
  mine: boolean
  myRole: 'owner' | T.TeamRole
  active: T.Seat[]
  waiting: T.Seat[]
  mySeat?: T.Seat
}

export default function Teams() {
  const d = useData()
  const t = T.useTeams()
  const [toast, flash] = useToast()
  const [sheet, setSheet] = useState<SheetName>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [inviting, setInviting] = useState<{ show?: string; episode?: string | null } | null>(null)
  const [leaving, setLeaving] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    void T.refreshTeams()
  }, [])

  const teams = useMemo(() => {
    const by = new Map<string, Team>()
    for (const s of t.seats) {
      if (s.status === 'invited' && s.owner !== t.userId) continue // invites for me show above
      const k = keyOf(s)
      const mine = s.owner === t.userId
      let team = by.get(k)
      if (!team) {
        team = {
          key: k,
          showId: s.show_id,
          episodeId: s.episode_id,
          name: s.item_name,
          kind: s.item_kind,
          owner: s.owner,
          ownerName: mine ? myName() : s.from_name || 'The owner',
          mine,
          myRole: 'owner',
          active: [],
          waiting: [],
        }
        by.set(k, team)
      }
      if (s.status === 'active') team.active.push(s)
      else team.waiting.push(s)
      if (s.user_id === t.userId) {
        team.mySeat = s
        team.myRole = s.role
      }
    }
    // A piece-only team also shows people on the whole group, but you only
    // belong where you have a seat.
    return [...by.values()].filter((x) => x.mine || x.mySeat)
  }, [t.seats, t.userId]) // eslint-disable-line react-hooks/exhaustive-deps
  const owned = teams.filter((x) => x.mine)
  const joined = teams.filter((x) => !x.mine)
  const people = new Set(teams.flatMap((x) => x.active.map((s) => s.user_id)).filter((u) => u && u !== t.userId)).size

  const showOf = (id: string) => d.shows.find((s) => s.id === id)
  const linkFor = (x: Team) => {
    const e = x.episodeId ? d.episodes.find((e) => e.id === x.episodeId) : d.episodes.filter((e) => e.showId === x.showId).sort((a, b) => b.updatedAt - a.updatedAt)[0]
    return e ? `/e/${e.id}/${e.stage}` : null
  }
  const kindLine = (x: Team) => {
    const w = wordsOf(showOf(x.showId) ?? { kind: (x.kind as Show['kind']) ?? 'podcast' })
    if (x.episodeId || showOf(x.showId)?.single) return `One ${lower(w.item)}`
    return `Whole ${lower(w.group)}`
  }

  // Notes from other people on shared work, newest first.
  const sharedShows = new Set(teams.map((x) => x.showId))
  const lately = d.notes
    .filter((n) => !isMyNote(n, d))
    .filter((n) => {
      const e = d.episodes.find((e) => e.id === n.episodeId)
      return !!e && sharedShows.has(e.showId)
    })
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 5)

  const act = async (id: string, f: () => Promise<unknown>, ok?: string) => {
    haptic()
    setBusy(id)
    try {
      await f()
      void refreshPlan()
      if (ok) flash(ok)
    } catch (e) {
      flash((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const acceptInvite = (s: T.Seat) => {
    setLeaving(s.id)
    void act(s.id, async () => {
      await T.accept({ id: s.id, name: myName() })
      setOpen(keyOf(s))
    }, `You’re in ${s.item_name}. It’s in your library now.`).finally(() => setLeaving(null))
  }

  if (!t.signedIn)
    return (
      <Frame sheet={sheet} setSheet={setSheet} flash={flash} toast={toast} sub="SIGN IN TO SHARE">
        <Empty
          title="Make work with other people"
          text="Sign in, then invite someone to a show, a series or one piece. They’ll only see what you share."
          action={
            <button className="tm-mini" onClick={openSignUp}>
              Sign in
            </button>
          }
        />
        <p className="tm-private">Idea notebooks stay private. Nobody on a team sees your ideas unless you move one into a shared piece.</p>
      </Frame>
    )

  return (
    <Frame
      sheet={sheet}
      setSheet={setSheet}
      flash={flash}
      toast={toast}
      dim={!!inviting}
      sub={`${plural(teams.length, 'team').toUpperCase()} · ${plural(people, 'person', 'people').toUpperCase()}`}
      onInvite={() => {
        haptic()
        setInviting({})
      }}
      after={
        <InviteSheet
          target={inviting}
          onClose={() => setInviting(null)}
          flash={flash}
          onDone={(key) => {
            setInviting(null)
            setOpen(key)
          }}
        />
      }
    >
      {t.invites.map((s) => (
        <section key={s.id} className={'tm-invite rise' + (leaving === s.id ? ' leaving' : '')}>
          <div className="row" style={{ gap: 12 }}>
            <span className="tm-invite-dot" aria-hidden="true">
              <Constellation id="teams" on />
            </span>
            <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1 }}>
              <span style={{ fontSize: 12, color: 'var(--accent)', fontWeight: 600 }}>{s.from_name || 'Someone'} invited you</span>
              <span className="serif" style={{ fontSize: 19, lineHeight: 1.15 }}>
                {s.item_name || 'Untitled'}
              </span>
              <span className="muted" style={{ fontSize: 12 }}>
                {s.episode_id ? 'One piece' : wordsOf({ kind: (s.item_kind as Show['kind']) ?? 'podcast' }).group} · as {T.roleWord(s.role)} · {T.ROLE_SAYS[s.role].toLowerCase()}
              </span>
            </span>
          </div>
          <div className="row" style={{ gap: 6 }}>
            <button className="tm-mini" disabled={busy === s.id} onClick={() => acceptInvite(s)}>
              {busy === s.id ? <span className="spinner" /> : 'Accept'}
            </button>
            <button className="tm-mini soft" disabled={busy === s.id} onClick={() => void act(s.id, () => T.decline(s.id), 'Invite declined.')}>
              Decline
            </button>
          </div>
        </section>
      ))}

      {!t.loaded && <span className="spinner" style={{ alignSelf: 'center', margin: 24 }} />}

      {t.loaded && teams.length === 0 && t.invites.length === 0 && (
        <Empty
          title="Nobody here yet"
          text="Invite someone to a show, a series or one piece. They’ll see it in their library and nothing else of yours."
          action={
            <button
              className="tm-mini"
              onClick={() => {
                haptic()
                setInviting({})
              }}
            >
              Invite someone
            </button>
          }
        />
      )}

      {[
        ['Shared by you', owned],
        ['Shared with you', joined],
      ].map(([title, list]) =>
        (list as Team[]).length ? (
          <section key={title as string} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <p className="eyebrow" style={{ padding: '0 4px' }}>
              {title as string}
            </p>
            {(list as Team[]).map((x, k) => {
              const isOpen = open === x.key
              const sh = showOf(x.showId)
              const link = linkFor(x)
              const others = x.active.filter((s) => s.user_id !== t.userId)
              return (
                <article key={x.key} className={'tm-card rise' + (isOpen ? ' open' : '')} style={{ animationDelay: `${k * 60}ms` }}>
                  <button
                    className="tm-head tap"
                    aria-expanded={isOpen}
                    onClick={() => {
                      haptic()
                      setOpen(isOpen ? null : x.key)
                    }}
                  >
                    <Cover palette={sh?.palette ?? 0} art={sh?.art} size={44} radius={10} />
                    <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1 }}>
                      <span style={{ fontSize: 15, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{x.name || sh?.name || 'Untitled'}</span>
                      <span className="muted" style={{ fontSize: 12 }}>
                        {kindLine(x)} · {x.mine ? (x.waiting.length ? `${x.waiting.length} waiting` : 'you own it') : `from ${x.ownerName} · ${x.myRole}`}
                      </span>
                    </span>
                    <span className="tm-faces">
                      {x.mine ? <Face name={myName()} me /> : <Face name={x.ownerName} k={x.owner} />}
                      {others.slice(0, 3).map((s) => (
                        <Face key={s.id} name={seatName(s)} k={s.user_id ?? s.id} />
                      ))}
                    </span>
                    <span className="tm-chev" aria-hidden="true" />
                  </button>
                  <div className="tm-more">
                    <div>
                      <div className="tm-inner">
                        <MemberRow name={x.mine ? `${myName()} (you)` : x.ownerName} role="owner" face={x.mine ? <Face name={myName()} me /> : <Face name={x.ownerName} k={x.owner} />} />
                        {x.active.map((s) => {
                          const me = s.user_id === t.userId
                          return (
                            <MemberRow
                              key={s.id}
                              name={me ? `${myName()} (you)` : seatName(s)}
                              role={s.role}
                              face={<Face name={me ? myName() : seatName(s)} me={me} k={s.user_id ?? s.id} />}
                              onRole={x.mine ? () => void act(s.id, () => T.setRole(s.id, s.role === 'editor' ? 'commenter' : 'editor')) : undefined}
                              onRemove={x.mine ? () => void act(s.id, () => T.removeSeat(s.id), `${seatName(s)} was removed.`) : undefined}
                            />
                          )
                        })}
                        {x.waiting.map((s) => (
                          <div key={s.id} className="row" style={{ gap: 10 }}>
                            <span className="tm-face wait" style={{ width: 28, height: 28 }} aria-hidden="true" />
                            <span style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
                              <span style={{ fontSize: 13.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.email ?? 'Invite link'}</span>
                              <span className="muted" style={{ fontSize: 11.5 }}>
                                Waiting · as {s.role} · {when(Date.parse(s.created_at))}
                              </span>
                            </span>
                            {s.token && (
                              <button
                                className="tm-role tap"
                                onClick={() => {
                                  haptic()
                                  void navigator.clipboard?.writeText(T.inviteLink(s.token!)).then(
                                    () => flash('Invite link copied.'),
                                    () => flash(T.inviteLink(s.token!)),
                                  )
                                }}
                              >
                                Copy
                              </button>
                            )}
                            <button className="tm-role tap" onClick={() => void act(s.id, () => T.removeSeat(s.id), 'Invite cancelled.')}>
                              Cancel
                            </button>
                          </div>
                        ))}
                        <span className="muted" style={{ fontSize: 12 }}>
                          {x.mine ? 'They see' : 'Everyone here sees'} {x.name ? `“${x.name}”` : 'this'} only. {x.mine ? 'Nothing else in your library.' : 'Nothing else in anyone’s library.'}
                          {x.mine && x.active.length > 0 && ' Tap a role to change it.'}
                        </span>
                        <div className="row" style={{ gap: 6 }}>
                          {x.mine && (
                            <button
                              className="tm-mini"
                              onClick={() => {
                                haptic()
                                setInviting({ show: x.showId, episode: x.episodeId })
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
                          {!x.mine && x.mySeat && (
                            <button className="tm-mini soft" style={{ marginLeft: 'auto', color: 'var(--muted)' }} onClick={() => void act(x.mySeat!.id, () => T.removeSeat(x.mySeat!.id), `You left ${x.name}.`)}>
                              Leave
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </article>
              )
            })}
          </section>
        ) : null,
      )}

      {lately.length > 0 && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <div className="row between" style={{ padding: '0 4px 4px' }}>
            <p className="eyebrow">Lately</p>
            <Link to="/notes" className="mono" style={{ fontSize: 11, color: 'var(--accent)' }}>
              ALL NOTES
            </Link>
          </div>
          <div style={{ padding: '2px 12px', borderRadius: 16, background: 'var(--card)' }}>
            {lately.map((n, k) => {
              const e = d.episodes.find((e) => e.id === n.episodeId)
              const who = authorLabel(n, d)
              return (
                <Link key={n.id} to={e ? `/e/${e.id}/cut` : '/notes'} className="tm-act rise" style={{ animationDelay: `${120 + k * 60}ms` }}>
                  <Face name={who} size={26} k={n.authorId ?? who} />
                  <span style={{ display: 'flex', flexDirection: 'column', gap: 3, flex: 1, minWidth: 0 }}>
                    <span style={{ fontSize: 13, lineHeight: 1.35 }}>
                      <b style={{ fontWeight: 600 }}>{who.split(' ')[0]}</b> left a note
                      <span className="muted"> · {e?.title}</span>
                    </span>
                    <span className="muted" style={{ fontSize: 13, lineHeight: 1.4, fontFamily: 'var(--serif)', fontStyle: 'italic' }}>
                      “{n.text}”
                    </span>
                  </span>
                  <span className="mono muted" style={{ fontSize: 10.5, paddingTop: 2 }}>
                    {when(n.createdAt)}
                  </span>
                </Link>
              )
            })}
          </div>
        </section>
      )}

      <p className="tm-private">Idea notebooks stay private. Nobody on a team sees your ideas unless you move one into a shared piece.</p>
    </Frame>
  )
}

function Frame(p: {
  sheet: SheetName
  setSheet: (s: SheetName) => void
  flash: (t: string) => void
  toast: React.ReactNode
  sub: string
  dim?: boolean
  onInvite?: () => void
  after?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div className="frame">
      <div className={'page' + (p.sheet || p.dim ? ' dimmed' : '')}>
        <header className="top">
          <div className="row between">
            <h1 className="serif" style={{ margin: 0, fontSize: 30 }}>
              Teams
            </h1>
            <div className="row" style={{ gap: 8 }}>
              {p.onInvite && (
                <button className="tm-mini" onClick={p.onInvite}>
                  Invite
                </button>
              )}
              <MeDot />
            </div>
          </div>
          <span className="mono muted" style={{ fontSize: 11 }}>
            {p.sub}
          </span>
        </header>
        <main className="scroll" style={{ padding: '8px 16px 120px', display: 'flex', flexDirection: 'column', gap: 18 }}>
          {p.children}
        </main>
        <TabBar current="teams" onNew={() => p.setSheet('new')} />
      </div>
      {p.after}
      <NewMenu sheet={p.sheet} setSheet={p.setSheet} flash={p.flash} />
      {p.toast}
    </div>
  )
}

function Empty({ title, text, action }: { title: string; text: string; action: React.ReactNode }) {
  return (
    <section className="tm-empty rise">
      <span className="tm-empty-arch" aria-hidden="true">
        <i />
        <i />
        <i />
        <i className="on" />
      </span>
      <h2 className="serif" style={{ margin: 0, fontSize: 22 }}>
        {title}
      </h2>
      <p className="muted" style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5, maxWidth: 290 }}>
        {text}
      </p>
      {action}
    </section>
  )
}

function MemberRow({ name, role, face, onRole, onRemove }: { name: string; role: 'owner' | T.TeamRole; face: React.ReactNode; onRole?: () => void; onRemove?: () => void }) {
  const [sure, setSure] = useState(false)
  return (
    <div className="row" style={{ gap: 10 }}>
      {face}
      <span style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
        <span style={{ fontSize: 13.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
        <span className="muted" style={{ fontSize: 11.5 }}>
          {T.ROLE_SAYS[role]}
        </span>
      </span>
      {onRole ? (
        <button className="tm-role tap" onClick={onRole} aria-label={`${name} is ${role}. Tap to change.`}>
          {T.roleWord(role)}
        </button>
      ) : (
        <span className={'tm-role' + (role === 'owner' ? ' owner' : '')} style={{ display: 'flex', alignItems: 'center' }}>
          {T.roleWord(role)}
        </span>
      )}
      {onRemove && (
        <button
          className={'tm-role tap' + (sure ? ' warn' : '')}
          aria-label={sure ? `Yes, remove ${name}` : `Remove ${name}`}
          onClick={() => {
            if (!sure) {
              haptic()
              setSure(true)
              setTimeout(() => setSure(false), 3000)
            } else onRemove()
          }}
        >
          {sure ? 'Remove?' : '×'}
        </button>
      )}
    </div>
  )
}

// ---- Invite someone -----------------------------------------------------------------

function InviteSheet({ target, onClose, flash, onDone }: { target: { show?: string; episode?: string | null } | null; onClose: () => void; flash: (t: string) => void; onDone: (key: string) => void }) {
  const d = useData()
  const teams = T.useTeams()
  usePlan()
  const [pick, setPick] = useState<string | null>(null)
  const [piece, setPiece] = useState<string | null>(null)
  const [role, setRole] = useState<T.TeamRole>('commenter')
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState<'send' | 'link' | null>(null)
  const [link, setLink] = useState<string | null>(null)
  const [last, setLast] = useState<typeof target>(null)
  if (target !== last) {
    setLast(target)
    if (target) {
      setPick(target.show ?? null)
      setPiece(target.episode ?? null)
      setLink(null)
      setEmail('')
    }
  }
  // Anything you own can get a team, the demo included. Notebooks stay private.
  const mineOnline = d.shows.filter((s) => s.ownerId === d.me.id)
  const groups = mineOnline.filter((s) => !s.single && kindOf(s) !== 'ideas')
  const singles = mineOnline.filter((s) => s.single && kindOf(s) !== 'ideas')
  const notebooks = mineOnline.filter((s) => kindOf(s) === 'ideas')
  const show = d.shows.find((s) => s.id === pick)
  const pieces = show && !show.single ? d.episodes.filter((e) => e.showId === show.id) : []
  const singleEp = show?.single ? d.episodes.find((e) => e.showId === show.id) : undefined
  const itemName = piece ? (d.episodes.find((e) => e.id === piece)?.title ?? '') : singleEp ? singleEp.title : (show?.name ?? '')
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())

  const go = async (withEmail: boolean) => {
    if (!show) return
    // Someone already invited to anything of yours doesn't take another place.
    const known = withEmail && teams.seats.some((x) => x.owner === teams.userId && x.email === email.trim().toLowerCase())
    if (!known && peopleLeft() <= 0) return askUpgrade('people')
    haptic()
    setBusy(withEmail ? 'send' : 'link')
    try {
      await syncNow() // the owner check needs your show online first
      const seat = await T.invite({ show, episodeId: piece, itemName, email: withEmail ? email.trim() : null, role, fromName: myName() })
      void refreshPlan()
      if (withEmail) {
        flash(`Invite sent. ${email.trim()} will see it on their Teams page.`)
        setEmail('')
        onDone(keyOf(seat))
      } else {
        const url = T.inviteLink(seat.token!)
        setLink(url)
        try {
          await navigator.clipboard.writeText(url)
          flash('Invite link copied. It works once, for one person.')
        } catch {
          flash('Here’s the invite link. Copy it below.')
        }
      }
    } catch (e) {
      flash((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Sheet open={target !== null} onClose={onClose} label="Invite someone">
      <h2 className="serif" style={{ margin: 0 }}>
        Invite someone
      </h2>
      {groups.length + singles.length === 0 ? (
        <p className="muted" style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5 }}>
          Make a show, series or piece first, or add the demo from the Library, then invite people to it.
        </p>
      ) : (
        <>
          <span className="field">
            To
            <span className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              {[...groups, ...singles].map((s) => (
                <button
                  key={s.id}
                  className="chip sm"
                  aria-pressed={pick === s.id}
                  onClick={() => {
                    setPick(s.id)
                    setPiece(null)
                    setLink(null)
                  }}
                >
                  {s.single ? (d.episodes.find((e) => e.showId === s.id)?.title ?? s.name) : s.name}
                </button>
              ))}
              {notebooks.map((s) => (
                <button key={s.id} className="chip sm" disabled style={{ opacity: 0.45 }} aria-label={`${s.name} is a private notebook`}>
                  {s.name} · private
                </button>
              ))}
            </span>
          </span>
          {pieces.length > 0 && (
            <span className="field">
              Which part
              <span className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <button className="chip sm" aria-pressed={!piece} onClick={() => setPiece(null)}>
                  All of {show!.name}
                </button>
                {pieces.map((e) => (
                  <button key={e.id} className="chip sm" aria-pressed={piece === e.id} onClick={() => setPiece(e.id)}>
                    {e.title}
                  </button>
                ))}
              </span>
            </span>
          )}
          <span className="field">
            As
            <span className="row" style={{ gap: 6 }}>
              {(['editor', 'commenter'] as T.TeamRole[]).map((r) => (
                <button key={r} className="chip sm" aria-pressed={role === r} onClick={() => setRole(r)}>
                  {T.roleWord(r)}
                </button>
              ))}
              <span className="muted" style={{ fontSize: 12, fontWeight: 500 }}>
                {T.ROLE_SAYS[role].toLowerCase()}
              </span>
            </span>
          </span>
          <label className="field">
            The email they signed up with
            <input className="input" type="email" inputMode="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
          </label>
          <span className="muted" style={{ fontSize: 12 }}>
            {show ? `They’ll only see ${itemName ? `“${itemName}”` : 'this'}.` : 'Pick what to share.'} The invite shows up on their Teams page. No email is sent.
          </span>
          <div className="row" style={{ gap: 8 }}>
            <button className="pill sm" style={{ flex: 1 }} disabled={!show || !validEmail || !!busy} onClick={() => void go(true)}>
              {busy === 'send' ? <span className="spinner" /> : 'Send invite'}
            </button>
            <button className="pill sm soft" style={{ flex: 1 }} disabled={!show || !!busy} onClick={() => void go(false)}>
              {busy === 'link' ? <span className="spinner" /> : 'Copy invite link'}
            </button>
          </div>
          {link && (
            <input className="input mono" readOnly value={link} onFocus={(e) => e.target.select()} style={{ fontSize: 12 }} aria-label="Invite link" />
          )}
          <span className="muted" style={{ fontSize: 11.5 }}>
            No account yet? Send them the link. It opens sign-up, then they’re in.
          </span>
        </>
      )}
    </Sheet>
  )
}
