import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { createEpisode, createShow, useData } from '../lib/store'
import { guardProject } from '../lib/plans'
import { KIND_ORDER, KINDS, lower, wordsOf } from '../lib/kinds'
import type { Episode, Kind } from '../lib/types'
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
        <NewOption delay={60} icon={<span style={{ width: 14, height: 14, borderRadius: 7, background: '#fff' }} />} bg="var(--accent)" title="Record an idea" sub="A voice memo or note, for something new or something you have" onClick={() => setSheet('episode-ideas')} />
        <NewOption delay={110} icon={<Icon name="upload" stroke={2.2} />} bg="var(--ink)" ink="var(--bg)" title="Add a rough cut" sub="Record it here or upload a file, or add a new version" onClick={() => setSheet('episode-upload')} />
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
        <NewOption delay={190} icon={<Icon name="plus" stroke={2.2} />} bg="#E4E2DC" title="New" sub="A podcast, audio essay, interview or idea" onClick={() => setSheet('show')} square />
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
                  <span className="option-sub">{subOf(d.shows.find((s) => s.id === e.showId))}</span>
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

      <MakeForm
        open={sheet === 'show'}
        onClose={() => setSheet(null)}
        onGroup={(name, item) => {
          setSheet(null)
          flash(`${name} is ready. Add ${/^[aeiou]/i.test(item) ? 'an' : 'a'} ${lower(item)} with New.`)
        }}
        onSingle={(e) => nav(`/e/${e.id}/ideas`)}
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

const subOf = (sh?: { name: string; kind?: Kind; single?: boolean }) => (sh ? (sh.single ? wordsOf(sh).label : `${wordsOf(sh).label} · ${sh.name}`) : '')

// Pick an existing piece, or start a new one in a show, series, collection or
// notebook, or on its own.
function EpisodeForm({ open, intent, onClose, onDone }: { open: boolean; intent: 'ideas' | 'upload'; onClose: () => void; onDone: (e: Episode) => void }) {
  const d = useData()
  const [title, setTitle] = useState('')
  const groups = d.shows.filter((s) => !s.single)
  const [showId, setShowId] = useState<string | null>(null)
  const [soloKind, setSoloKind] = useState<Kind>('podcast')
  // 'solo' = on its own; default to the first group, or on its own when there is none.
  const sid = showId ?? groups[0]?.id ?? 'solo'
  const group = groups.find((s) => s.id === sid)
  const w = group ? wordsOf(group) : KINDS[soloKind]
  const existing = [...d.episodes].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 5)
  const create = async () => {
    if (!group) {
      if (soloKind !== 'ideas' && !guardProject()) return
      const name = title.trim() || `Untitled ${lower(w.item)}`
      const s = await createShow(name, undefined, soloKind, true)
      const e = await createEpisode(s.id, name, intent === 'upload' ? 'cut' : 'ideas')
      setTitle('')
      return onDone(e)
    }
    const n = d.episodes.filter((e) => e.showId === group.id).length + 1
    const e = await createEpisode(group.id, title || `${w.item} ${n}`, intent === 'upload' ? 'cut' : 'ideas')
    setTitle('')
    onDone(e)
  }
  return (
    <Sheet open={open} onClose={onClose} label={intent === 'upload' ? 'Add a rough cut' : 'Record an idea'}>
      <h2>{intent === 'upload' ? 'Add a rough cut' : 'Record an idea'}</h2>
      {existing.length > 0 && (
        <>
          <p>Add to something you already have</p>
          <div className="list">
            {existing.map((e, i) => (
              <button key={e.id} className="option rise" style={{ animationDelay: `${40 + i * 40}ms`, padding: '12px 14px' }} onClick={() => onDone(e)}>
                <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span className="option-title" style={{ fontSize: 14 }}>
                    {e.title}
                  </span>
                  <span className="option-sub">{subOf(d.shows.find((s) => s.id === e.showId))}</span>
                </span>
                <Icon name="chevron" size={16} />
              </button>
            ))}
          </div>
          <p style={{ marginTop: 6 }}>Or start something new</p>
        </>
      )}
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        {groups.map((s) => (
          <button key={s.id} className="chip sm" aria-pressed={s.id === sid} onClick={() => setShowId(s.id)}>
            {s.name}
          </button>
        ))}
        <button className="chip sm" aria-pressed={sid === 'solo'} onClick={() => setShowId('solo')}>
          On its own
        </button>
      </div>
      {!group && (
        <div className="row rise" style={{ gap: 6, flexWrap: 'wrap' }}>
          {KIND_ORDER.map((k) => (
            <button key={k} className="kind-pick" aria-pressed={soloKind === k} onClick={() => setSoloKind(k)}>
              {KINDS[k].label}
            </button>
          ))}
        </div>
      )}
      <label className="field">
        {w.item} title
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={group ? `e.g. ${w.item} ${d.episodes.filter((e) => e.showId === group.id).length + 1}` : w.example} onKeyDown={(e) => e.key === 'Enter' && create()} />
      </label>
      <button className="pill" onClick={create}>
        {intent === 'upload' ? 'Next: record or upload' : 'Start the ideas board'}
      </button>
    </Sheet>
  )
}

// New: first what you're making, then whether it's one piece or a group of them.
function MakeForm({ open, onClose, onGroup, onSingle }: { open: boolean; onClose: () => void; onGroup: (name: string, item: string) => void; onSingle: (e: Episode) => void }) {
  const [kind, setKind] = useState<Kind | null>(null)
  const [shape, setShape] = useState<'group' | 'single'>('group')
  const [name, setName] = useState('')
  const [palette, setPalette] = useState(0)
  const close = () => {
    onClose()
    setTimeout(() => setKind(null), 320)
  }
  const w = kind ? KINDS[kind] : null
  const save = async () => {
    if (!kind || !w) return
    if (kind !== 'ideas' && !guardProject()) return
    if (shape === 'single') {
      const title = name.trim() || `Untitled ${lower(w.item)}`
      const s = await createShow(title, palette, kind, true)
      const e = await createEpisode(s.id, title, 'ideas')
      setName('')
      setKind(null)
      onClose()
      return onSingle(e)
    }
    const s = await createShow(name || `Untitled ${lower(w.group)}`, palette, kind)
    setName('')
    setKind(null)
    onGroup(s.name, w.item)
  }
  return (
    <Sheet open={open} onClose={close} label="Make something new">
      {!w ? (
        <div key="kind" className="make">
          <h2>What are you making?</h2>
          {KIND_ORDER.map((k, i) => (
            <button
              key={k}
              className="make-kind rise"
              style={{ animationDelay: `${40 + i * 50}ms` }}
              onClick={() => {
                setKind(k)
                setShape(k === 'ideas' ? 'single' : 'group')
              }}
            >
              <span className="make-dot" aria-hidden="true" />
              <span style={{ display: 'flex', flexDirection: 'column', gap: 1, flex: 1 }}>
                <span className="make-name">{KINDS[k].label}</span>
                <span className="muted" style={{ fontSize: 12.5 }}>
                  {KINDS[k].blurb}
                </span>
              </span>
              <Icon name="chevron" size={16} />
            </button>
          ))}
        </div>
      ) : (
        <div key="shape" className="make rise">
          <div className="row between">
            <h2 style={{ margin: 0 }}>
              New <em className="make-em">{lower(w.label)}</em>
            </h2>
            <button className="chip sm" onClick={() => setKind(null)}>
              Change
            </button>
          </div>
          <div className="make-seg" role="radiogroup" aria-label="One piece or many">
            {(
              [
                ['group', `A ${lower(w.group)}`, `Holds many ${lower(w.items)}`],
                ['single', `Just one ${lower(w.item)}`, 'On its own. Group it later'],
              ] as const
            ).map(([id, t, sub]) => (
              <button key={id} role="radio" aria-checked={shape === id} className={'make-opt' + (shape === id ? ' on' : '')} onClick={() => setShape(id)}>
                <span style={{ fontSize: 14, fontWeight: 600 }}>{t}</span>
                <span style={{ fontSize: 11.5, opacity: 0.65 }}>{sub}</span>
              </button>
            ))}
          </div>
          <div className="row" style={{ gap: 10, overflowX: 'auto', paddingBottom: 4 }}>
            {[0, 1, 2, 3, 4, 5].map((p) => (
              <button key={p} aria-label={`Cover style ${p + 1}`} aria-pressed={palette === p} onClick={() => setPalette(p)} style={{ borderRadius: 14, padding: 3, border: palette === p ? '2px solid var(--ink)' : '2px solid transparent' }}>
                <Cover palette={p} size={48} radius={10} />
              </button>
            ))}
          </div>
          <label className="field">
            {shape === 'group' ? `${w.group} name` : `${w.item} title`}
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={w.example} onKeyDown={(e) => e.key === 'Enter' && save()} />
          </label>
          <button className="pill" onClick={save}>
            {shape === 'group' ? `Create ${lower(w.group)}` : `Start this ${lower(w.item)}`}
          </button>
        </div>
      )}
    </Sheet>
  )
}
