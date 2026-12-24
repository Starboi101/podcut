import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { analyse } from '../lib/audio'
import { audioRoom, myName, putAudio, saveIdea, useData } from '../lib/store'
import { deleteTake, leftTakes, openTake, whenTakesChange, type Take } from '../lib/takes'
import { fmt, haptic, uid, when } from '../lib/util'

// Recordings that were cut short (the app closed before they were saved), with
// a choice to keep or delete each. `episodeId` shows only that piece's.
export function LostTakes({ episodeId, flash }: { episodeId?: string; flash: (t: string) => void }) {
  const d = useData()
  const nav = useNavigate()
  const [takes, setTakes] = useState<Take[]>([])
  const [sure, setSure] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let live = true
    const look = () =>
      void leftTakes().then(
        (t) => live && setTakes(t),
        () => {},
      )
    look()
    const off = whenTakesChange(look)
    return () => {
      live = false
      off()
    }
  }, [])

  const keep = async (t: Take) => {
    haptic()
    if (t.kind === 'cut') return nav(`/e/${t.episodeId}/upload?take=${t.id}`)
    const ep = d.episodes.find((e) => e.id === t.episodeId)
    if (!ep) return
    const full = audioRoom(t.seconds)
    if (full) return flash(full)
    setBusy(true)
    try {
      const got = await openTake(t.id)
      if (!got) throw new Error('gone')
      const read = await analyse(got.blob, 60)
      await saveIdea({
        id: uid(),
        showId: ep.showId,
        episodeId: ep.id,
        ownerId: d.me.id,
        author: myName(),
        kind: 'memo',
        title: 'Recovered voice memo',
        body: '',
        audioKey: await putAudio(got.blob),
        mime: t.mime,
        duration: read.duration || t.seconds,
        peaks: read.peaks,
        useInEpisode: false,
        notes: [],
        createdAt: Date.now(),
      })
      await deleteTake(t.id)
      flash('Saved with this piece’s ideas')
      if (!episodeId) nav(`/e/${ep.id}/ideas`)
    } catch {
      flash('That recording could not be saved. It’s still here, so try again.')
    } finally {
      setBusy(false)
    }
  }

  return takes.map((t) => {
    const ep = d.episodes.find((e) => e.id === t.episodeId)
    if (!ep || (episodeId && episodeId !== t.episodeId)) return null
    return (
      <section key={t.id} className="card rise" aria-label="Unsaved recording" style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 14, background: 'var(--accent-soft)' }}>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: 14, fontWeight: 600 }}>{sure === t.id ? 'Delete this recording for good?' : 'You have an unsaved recording'}</span>
          <span style={{ fontSize: 12.5, lineHeight: 1.4 }}>
            {ep.title} · {fmt(t.seconds)} · {when(t.startedAt)}
          </span>
        </span>
        <span className="row" style={{ gap: 8 }}>
          {sure === t.id ? (
            <>
              <button className="pill sm soft" style={{ flex: 1 }} onClick={() => setSure(null)}>
                Go back
              </button>
              <button className="pill sm accent" style={{ flex: 1 }} onClick={() => void deleteTake(t.id)}>
                Delete it
              </button>
            </>
          ) : (
            <>
              <button className="pill sm soft" style={{ flex: 1 }} disabled={busy} onClick={() => setSure(t.id)}>
                Delete
              </button>
              <button className="pill sm" style={{ flex: 1 }} disabled={busy} onClick={() => void keep(t)}>
                {t.kind === 'cut' ? 'Use it' : 'Save it'}
              </button>
            </>
          )}
        </span>
      </section>
    )
  })
}
