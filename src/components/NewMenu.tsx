import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { createEpisode, createShow, useData } from '../lib/store'
import type { Episode } from '../lib/types'
import { fmt } from '../lib/util'
import { Cover } from './Cover'
import { Icon } from './Icon'
import { Sheet } from './Sheet'

export type SheetName = null | 'new' | 'episode-ideas' | 'episode-upload' | 'show' | 'clip'

// The "New" menu and its follow-up sheets, shared by every main screen.
export function NewMenu({ sheet, setSheet, flash }: { sheet: SheetName | string; setSheet: (s: SheetName) => void; flash: (t: string) => void }) {
  const d = useData()
  const nav = useNavigate()
  return (
    <>
      <Sheet open={sheet === 'new'} onClose={() => setSheet(null)} label="Create something new">
        <h2>Start something</h2>
        <NewOption delay={60} icon={<span style={{ width: 14, height: 14, borderRadius: 7, background: '#fff' }} />} bg="var(--accent)" title="Record an idea" sub="A voice memo or note for a new or existing episode" onClick={() => setSheet('episode-ideas')} />
        <NewOption delay={110} icon={<Icon name="upload" stroke={2.2} />} bg="var(--ink)" ink="var(--bg)" title="Upload a rough cut" sub="Or a new version of one you already shared" onClick={() => setSheet('episode-upload')} />
        <NewOption
          delay={135}
          icon={
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8z" />
            </svg>
          }
          bg="var(--accent-soft)"
          ink="var(--accent)"
          title="Make a social clip"
          sub="A short video from any cut"
          onClick={() => setSheet('clip')}
          square
        />
        <NewOption delay={190} icon={<Icon name="plus" stroke={2.2} />} bg="#E4E2DC" title="New show" sub="Cover art and episodes" onClick={() => setSheet('show')} square />
      </Sheet>

      <Sheet open={sheet === 'clip'} onClose={() => setSheet(null)} label="Make a social clip">
        <h2>Make a social clip</h2>
        <p>Pick a cut or a voice memo to clip from.</p>
        <div className="list">
          {d.episodes
            .filter((e) => d.versions.some((v) => v.episodeId === e.id))
            .sort((a, b) => b.updatedAt - a.updatedAt)
            .map((e, i) => (
              <button key={e.id} className="option rise" style={{ animationDelay: `${40 + i * 40}ms`, padding: '12px 14px' }} onClick={() => nav(`/e/${e.id}/clip`)}>
                <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span className="option-title" style={{ fontSize: 14 }}>
                    {e.title}
                  </span>
                  <span className="option-sub">{d.shows.find((s) => s.id === e.showId)?.name}</span>
                </span>
                <Icon name="chevron" size={16} />
              </button>
            ))}
          {d.ideas.some((i) => i.kind === 'memo' && i.audioKey) && <p style={{ margin: '8px 0 0' }}>Voice memos</p>}
          {d.ideas
            .filter((i) => i.kind === 'memo' && i.audioKey)
            .sort((a, b) => b.createdAt - a.createdAt)
            .slice(0, 12)
            .map((i, k) => (
              <button key={i.id} className="option rise" style={{ animationDelay: `${80 + k * 30}ms`, padding: '12px 14px' }} onClick={() => nav(`/e/${i.episodeId}/clip?idea=${i.id}`)}>
                <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span className="option-title" style={{ fontSize: 14 }}>
                    {i.title || 'Voice memo'}
                  </span>
                  <span className="option-sub">
                    {d.episodes.find((e) => e.id === i.episodeId)?.title} · {fmt(i.duration)}
                  </span>
                </span>
                <Icon name="chevron" size={16} />
              </button>
            ))}
          {!d.versions.length && !d.ideas.some((i) => i.audioKey) && <p>Record a memo or upload a rough cut first.</p>}
        </div>
      </Sheet>

      <EpisodeForm open={sheet === 'episode-ideas'} intent="ideas" onClose={() => setSheet(null)} onDone={(e) => nav(`/e/${e.id}/ideas`)} />
      <EpisodeForm open={sheet === 'episode-upload'} intent="upload" onClose={() => setSheet(null)} onDone={(e) => nav(`/e/${e.id}/upload`)} />

      <ShowForm
        open={sheet === 'show'}
        onClose={() => setSheet(null)}
        onDone={(name) => {
          setSheet(null)
          flash(`${name} is ready. Add an episode with New.`)
        }}
      />
    </>
  )
}

function NewOption({ delay, icon, bg, ink = '#121211', title, sub, onClick, square }: { delay: number; icon: React.ReactNode; bg: string; ink?: string; title: string; sub: string; onClick: () => void; square?: boolean }) {
  return (
    <button className="option rise" style={{ animationDelay: `${delay}ms` }} onClick={onClick}>
      <span aria-hidden="true" style={{ width: 44, height: 44, flexShrink: 0, borderRadius: square ? 12 : 22, background: bg, color: ink, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {icon}
      </span>
      <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span className="option-title">{title}</span>
        <span className="option-sub">{sub}</span>
      </span>
    </button>
  )
}

// Pick an existing episode, or name a new one (and its show, the first time).
function EpisodeForm({ open, intent, onClose, onDone }: { open: boolean; intent: 'ideas' | 'upload'; onClose: () => void; onDone: (e: Episode) => void }) {
  const d = useData()
  const [title, setTitle] = useState('')
  const [showName, setShowName] = useState('')
  const [showId, setShowId] = useState<string | null>(null)
  const sid = showId ?? d.shows[0]?.id ?? null
  const existing = [...d.episodes].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 5)
  const create = async () => {
    let s = sid
    if (!s) s = (await createShow(showName || 'My show')).id
    const n = d.episodes.filter((e) => e.showId === s).length + 1
    const e = await createEpisode(s, title || `Episode ${n}`, intent === 'upload' ? 'cut' : 'ideas')
    setTitle('')
    onDone(e)
  }
  return (
    <Sheet open={open} onClose={onClose} label={intent === 'upload' ? 'Upload a rough cut' : 'Record an idea'}>
      <h2>{intent === 'upload' ? 'Upload a rough cut' : 'Record an idea'}</h2>
      {existing.length > 0 && (
        <>
          <p>Add to an episode you already have</p>
          <div className="list">
            {existing.map((e, i) => (
              <button key={e.id} className="option rise" style={{ animationDelay: `${40 + i * 40}ms`, padding: '12px 14px' }} onClick={() => onDone(e)}>
                <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span className="option-title" style={{ fontSize: 14 }}>
                    {e.title}
                  </span>
                  <span className="option-sub">{d.shows.find((s) => s.id === e.showId)?.name}</span>
                </span>
                <Icon name="chevron" size={16} />
              </button>
            ))}
          </div>
          <p style={{ marginTop: 6 }}>Or start a new episode</p>
        </>
      )}
      {d.shows.length === 0 ? (
        <label className="field">
          Show name
          <input className="input" value={showName} onChange={(e) => setShowName(e.target.value)} placeholder="e.g. Kitchen Radio" />
        </label>
      ) : (
        d.shows.length > 1 && (
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            {d.shows.map((s) => (
              <button key={s.id} className="chip sm" aria-pressed={s.id === sid} onClick={() => setShowId(s.id)}>
                {s.name}
              </button>
            ))}
          </div>
        )
      )}
      <label className="field">
        Episode title
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Ep 02 · The storm episode" onKeyDown={(e) => e.key === 'Enter' && create()} />
      </label>
      <button className="pill" onClick={create}>
        {intent === 'upload' ? 'Next: choose the audio' : 'Start the ideas board'}
      </button>
    </Sheet>
  )
}

function ShowForm({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (name: string) => void }) {
  const [name, setName] = useState('')
  const [palette, setPalette] = useState(0)
  const save = async () => {
    const s = await createShow(name, palette)
    setName('')
    onDone(s.name)
  }
  return (
    <Sheet open={open} onClose={onClose} label="New show">
      <h2>New show</h2>
      <div className="row" style={{ gap: 10, overflowX: 'auto', paddingBottom: 4 }}>
        {[0, 1, 2, 3, 4, 5].map((p) => (
          <button key={p} aria-label={`Cover style ${p + 1}`} aria-pressed={palette === p} onClick={() => setPalette(p)} style={{ borderRadius: 14, padding: 3, border: palette === p ? '2px solid var(--ink)' : '2px solid transparent' }}>
            <Cover palette={p} size={56} radius={11} />
          </button>
        ))}
      </div>
      <label className="field">
        Show name
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Night Bus Essays" onKeyDown={(e) => e.key === 'Enter' && save()} />
      </label>
      <button className="pill" onClick={save}>
        Create show
      </button>
    </Sheet>
  )
}
