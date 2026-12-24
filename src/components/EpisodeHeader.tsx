import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useBack } from '../lib/back'
import { guardProject } from '../lib/plans'
import { createShow, deleteEpisode, moveEpisode, moveEpisodeOut, saveEpisode, useData } from '../lib/store'
import { kindOf, lower, wordsOf } from '../lib/kinds'
import { ownerName, roleWord, useRole } from '../lib/teams'
import type { Episode, Stage } from '../lib/types'
import { Cover } from './Cover'
import { Icon } from './Icon'
import { EditMark, HopMark } from './Marks'
import { Sheet } from './Sheet'
import { ShowSettings } from './ShowSettings'
import { StageNav } from './StageNav'

// Top of every episode screen: back to where you came from, stage switcher, one action.
export function EpisodeTop({ ep, stage, action }: { ep: Episode; stage: Stage; action?: React.ReactNode }) {
  const back = useBack()
  return (
    <div className="row between">
      <button className="icon-btn tap" aria-label="Back" onClick={back}>
        <Icon name="back" />
      </button>
      <StageNav episodeId={ep.id} current={stage} />
      {action}
    </div>
  )
}

export function EpisodeTitle({ ep, sub, size = 22, cover, children }: { ep: Episode; sub: string; size?: number; cover?: boolean; children?: React.ReactNode }) {
  const d = useData()
  const show = d.shows.find((s) => s.id === ep.showId)
  const w = wordsOf(show)
  // What's open: the piece's own sheet (optionally with the move list showing) or the show's settings.
  const [open, setOpen] = useState<null | 'piece' | 'move' | 'show'>(null)
  const grouped = !!show && !show.single
  const role = useRole(ep.showId, ep.id, ep.ownerId, d.me.id)
  if (role !== 'owner')
    // Shared with you: no moving, renaming or deleting someone else's work.
    return (
      <div style={{ display: 'flex', gap: 14, alignItems: 'flex-end' }}>
        {cover && show && <Cover palette={show.palette} art={show.art} size={96} radius={14} label={initialsOf(show.name)} />}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0, flex: 1 }}>
          <span className="where-btn shared">
            <HopMark />
            {grouped && <b>{show?.name}</b>}
            <span>
              {grouped ? '· ' : ''}shared by {ownerName(ep.ownerId)} · you’re {roleWord(role).toLowerCase()}
            </span>
          </span>
          <h1 className="serif" style={{ margin: 0, fontSize: size, lineHeight: 1.15 }}>
            {ep.title}
          </h1>
          {children}
        </div>
      </div>
    )
  return (
    <div style={{ display: 'flex', gap: 14, alignItems: 'flex-end' }}>
      {cover && show && (
        <button
          className="cover-btn"
          onClick={() => setOpen(grouped ? 'show' : 'piece')}
          aria-label={grouped ? `${show.name}: change cover, name and description` : `${ep.title}: rename, move or delete`}
        >
          <Cover palette={show.palette} art={show.art} size={96} radius={14} label={initialsOf(show.name)} />
          <EditMark size={24} onDark />
        </button>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0, flex: 1 }}>
        <button className="where-btn" onClick={() => setOpen('move')} aria-label={`${grouped ? `In ${show?.name}` : 'On its own'}. Move it`}>
          <HopMark />
          {grouped ? <b>{show?.name}</b> : <b>{`A single ${lower(w.item)}`}</b>}
          <span>· {sub}</span>
          <i className="where-move">move</i>
        </button>
        <button className="title-btn" onClick={() => setOpen('piece')} aria-label={`${ep.title}. Rename, move or delete`}>
          <h1 className="serif" style={{ margin: 0, fontSize: size, lineHeight: 1.15 }}>
            {ep.title}
            <EditMark size={Math.round(Math.max(18, size * 0.78))} />
          </h1>
        </button>
        {children}
      </div>
      <EpisodeMenu ep={ep} open={open === 'piece' || open === 'move'} startMoving={open === 'move'} onClose={() => setOpen(null)} />
      <ShowSettings show={show} open={open === 'show'} onClose={() => setOpen(null)} />
    </div>
  )
}

const initialsOf = (s: string) =>
  s
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('')

function EpisodeMenu({ ep, open, startMoving, onClose }: { ep: Episode; open: boolean; startMoving?: boolean; onClose: () => void }) {
  const nav = useNavigate()
  const d = useData()
  const show = d.shows.find((s) => s.id === ep.showId)
  const w = wordsOf(show)
  const [title, setTitle] = useState(ep.title)
  const [sure, setSure] = useState(false)
  const [moving, setMoving] = useState(false)
  const [newGroup, setNewGroup] = useState<string | null>(null)
  const [settings, setSettings] = useState(false)
  // Each time the sheet opens, show the move list if it was opened for moving.
  useEffect(() => {
    if (!open) return
    setMoving(!!startMoving)
    setTitle(ep.title)
    setSure(false)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  // Groups it can go into: same kind first, then the rest.
  const groups = d.shows.filter((s) => !s.single && s.id !== ep.showId).sort((a, b) => Number(kindOf(b) === kindOf(show)) - Number(kindOf(a) === kindOf(show)))
  const into = async (showId: string, name: string) => {
    await moveEpisode(ep.id, showId)
    setMoving(false)
    onClose()
    flashMove(name)
  }
  return (
    <>
      <Sheet open={open && !settings} onClose={onClose} label={w.item}>
        <h2>{w.item}</h2>
        <label className="field">
          Title
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <button
          className="pill"
          onClick={async () => {
            await saveEpisode({ ...ep, title: title.trim() || ep.title })
            onClose()
          }}
        >
          Save
        </button>

        <h3 className="eyebrow em-head">WHERE IT LIVES</h3>
        <div className="em-group">
          <span className="em-where">
            {show && !show.single ? (
              <button className="em-cover" onClick={() => setSettings(true)} aria-label={`${show.name}: change cover, name and description`}>
                <Cover palette={show.palette} art={show.art} size={34} radius={9} />
                <EditMark size={16} onDark />
              </button>
            ) : (
              <Cover palette={show?.palette ?? 0} art={show?.art} size={34} radius={9} />
            )}
            <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
              <span className="mono muted" style={{ fontSize: 11.5 }}>
                {show?.single ? 'ON ITS OWN' : `IN ${w.group.toUpperCase()}`}
              </span>
              <span style={{ fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{show?.single ? `A single ${lower(w.item)}` : show?.name}</span>
            </span>
          </span>
          <span className="row" style={{ gap: 6 }}>
            {show && !show.single && (
              <button className="chip sm with-mark" onClick={() => setSettings(true)} aria-label={`${w.group} settings: cover, name, description`}>
                <EditMark size={16} />
                Cover
              </button>
            )}
            <button className="chip sm with-mark" aria-expanded={moving} aria-pressed={moving} onClick={() => setMoving(!moving)}>
              <HopMark />
              {show?.single ? 'Move into…' : 'Move'}
            </button>
          </span>
        </div>
        {moving && (
          <div className="em-move rise">
            <span className="mono muted" style={{ fontSize: 11.5, padding: '4px 8px 2px' }}>
              MOVE THIS {w.item.toUpperCase()} INTO
            </span>
            {groups.map((g) => (
              <button key={g.id} className="em-dest" onClick={() => into(g.id, g.name)}>
                <Cover palette={g.palette} art={g.art} size={30} radius={8} />
                <span style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                  <span style={{ display: 'block', fontSize: 13.5, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{g.name}</span>
                  <span className="mono muted" style={{ fontSize: 11.5 }}>
                    {wordsOf(g).group.toUpperCase()}
                  </span>
                </span>
                <Icon name="chevron" size={14} />
              </button>
            ))}
            {newGroup === null ? (
              <button className="em-dest" onClick={() => setNewGroup('')}>
                <span className="em-plus" aria-hidden="true">
                  +
                </span>
                <span style={{ flex: 1, textAlign: 'left', fontSize: 13.5, fontWeight: 600 }}>New {lower(w.group)}</span>
              </button>
            ) : (
              <div className="row" style={{ gap: 6 }}>
                <input className="input" style={{ flex: 1, height: 40 }} autoFocus value={newGroup} onChange={(e) => setNewGroup(e.target.value)} placeholder={`${w.group} name`} />
                <button
                  className="pill sm"
                  onClick={async () => {
                    if (!show?.single && kindOf(show) !== 'ideas' && !guardProject()) return
                    const name = newGroup.trim() || `Untitled ${lower(w.group)}`
                    const s = await createShow(name, show?.palette, kindOf(show))
                    await into(s.id, name)
                    setNewGroup(null)
                  }}
                >
                  Move
                </button>
              </div>
            )}
            {show && !show.single && (
              <button
                className="em-dest"
                onClick={async () => {
                  if (kindOf(show) !== 'ideas' && !guardProject()) return
                  await moveEpisodeOut(ep.id)
                  setMoving(false)
                  onClose()
                  flashMove('')
                }}
              >
                <span className="em-plus" aria-hidden="true">
                  ↗
                </span>
                <span style={{ flex: 1, textAlign: 'left', fontSize: 13.5, fontWeight: 600 }}>Take it out on its own</span>
              </button>
            )}
          </div>
        )}

        <button
          className="pill soft"
          style={{ color: sure ? '#fff' : 'var(--accent-ink)', background: sure ? '#E8542A' : undefined }}
          onClick={async () => {
            if (!sure) return setSure(true)
            await deleteEpisode(ep.id)
            nav('/', { replace: true })
          }}
        >
          <Icon name="trash" size={16} />
          {sure ? 'Tap again to delete everything in it' : `Delete ${lower(w.item)}`}
        </button>
      </Sheet>
      <ShowSettings show={show} open={open && settings} onClose={() => setSettings(false)} />
    </>
  )
}

// A short note after a move, shown on whatever screen is open.
function flashMove(name: string) {
  const el = document.createElement('div')
  el.className = 'toast'
  el.setAttribute('role', 'status')
  el.textContent = name ? `Moved into ${name}.` : 'It’s on its own now.'
  document.querySelector('.frame')?.appendChild(el)
  setTimeout(() => el.remove(), 2600)
}

