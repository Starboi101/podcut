import { useParams } from 'react-router-dom'
import { EpisodeTitle, EpisodeTop } from '../components/EpisodeHeader'
import { useData } from '../lib/store'
import Missing from './Missing'

// The Edit room is a later phase; this keeps the switcher honest.
export default function EditSoon() {
  const { id } = useParams()
  const d = useData()
  const ep = d.episodes.find((e) => e.id === id)
  if (!d.ready) return null
  if (!ep) return <Missing />
  const rows = ['Cut by deleting words in the transcript', 'Move story blocks around', 'Trim, split and fade on four tracks', 'Export for your desktop editor']
  return (
    <div className="frame">
      <div className="page dark">
        <header className="top">
          <EpisodeTop ep={ep} stage="edit" action={<span style={{ width: 40 }} />} />
        </header>
        <main className="scroll" style={{ padding: '12px 20px 40px', display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div style={{ color: '#FAFAF8' }}>
            <EpisodeTitle ep={ep} sub="edit room" />
          </div>
          <p className="serif rise" style={{ fontSize: 26, lineHeight: 1.25, margin: '12px 0 0' }}>
            The edit room arrives in the next phase.
          </p>
          <p className="rise" style={{ margin: 0, color: '#B9B5AC', fontSize: 14, lineHeight: 1.5, animationDelay: '60ms' }}>
            This prototype covers ideas, rough cuts, notes and the share link. Coming next:
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {rows.map((r, i) => (
              <div key={r} className="rise" style={{ animationDelay: `${120 + i * 60}ms`, padding: '14px 16px', borderRadius: 16, background: '#2A2926', fontSize: 14 }}>
                {r}
              </div>
            ))}
          </div>
        </main>
      </div>
    </div>
  )
}
