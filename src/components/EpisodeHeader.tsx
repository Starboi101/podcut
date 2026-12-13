import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { deleteEpisode, saveEpisode, useData } from '../lib/store'
import { lower, wordsOf } from '../lib/kinds'
import type { Episode, Stage } from '../lib/types'
import { Cover } from './Cover'
import { Icon } from './Icon'
import { Sheet } from './Sheet'
import { StageNav } from './StageNav'

// Top of every episode screen: back to Library, stage switcher, one action.
export function EpisodeTop({ ep, stage, action }: { ep: Episode; stage: Stage; action?: React.ReactNode }) {
  return (
    <div className="row between">
      <Link to="/" className="icon-btn tap" aria-label="Back to library">
        <Icon name="back" />
      </Link>
      <StageNav episodeId={ep.id} current={stage} />
      {action}
    </div>
  )
}

export function EpisodeTitle({ ep, sub, size = 22, cover, children }: { ep: Episode; sub: string; size?: number; cover?: boolean; children?: React.ReactNode }) {
  const d = useData()
  const show = d.shows.find((s) => s.id === ep.showId)
  const [open, setOpen] = useState(false)
  return (
    <div style={{ display: 'flex', gap: 14, alignItems: 'flex-end' }}>
      {cover && show && <Cover palette={show.palette} size={96} radius={14} label={initialsOf(show.name)} />}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0, flex: 1 }}>
        <div className="muted" style={{ fontSize: 12, fontWeight: 500 }}>
          {show?.single ? wordsOf(show).label : show?.name} · {sub}
        </div>
        <button onClick={() => setOpen(true)} style={{ textAlign: 'left' }} aria-label={`${ep.title}. Rename or delete`}>
          <h1 className="serif" style={{ margin: 0, fontSize: size, lineHeight: 1.15 }}>
            {ep.title}
          </h1>
        </button>
        {children}
      </div>
      <EpisodeMenu ep={ep} open={open} onClose={() => setOpen(false)} />
    </div>
  )
}

const initialsOf = (s: string) =>
  s
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('')

function EpisodeMenu({ ep, open, onClose }: { ep: Episode; open: boolean; onClose: () => void }) {
  const nav = useNavigate()
  const w = wordsOf(useData().shows.find((s) => s.id === ep.showId))
  const [title, setTitle] = useState(ep.title)
  const [sure, setSure] = useState(false)
  return (
    <Sheet open={open} onClose={onClose} label={w.item}>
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
      <button
        className="pill soft"
        style={{ color: sure ? '#fff' : '#E8542A', background: sure ? '#E8542A' : undefined }}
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
  )
}
