import { useEffect, useState } from 'react'
import { TARGETS, type CleanReport, type ExportTarget } from '../lib/exporter'
import type { Line, Show } from '../lib/types'
import { haptic } from '../lib/util'
import { Sheet } from './Sheet'

// Export a finished piece: pick where it's going, and get one clean file.
// `getAudio` makes the mix (or decodes the cut) only when Export is tapped.
export function ExportSheet({ open, onClose, title, show, what, lines, getAudio }: { open: boolean; onClose: () => void; title: string; show?: Show; what: string; lines: Line[]; getAudio: () => Promise<AudioBuffer> }) {
  const [target, setTarget] = useState<ExportTarget>('podcast')
  const [cleanUp, setCleanUp] = useState(true)
  const [progress, setProgress] = useState<{ f: number; stage: string } | null>(null)
  const [done, setDone] = useState<{ url: string; file: File; report: CleanReport | null } | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (open) return
    setProgress(null)
    setError('')
    setDone((d) => {
      if (d) URL.revokeObjectURL(d.url)
      return null
    })
  }, [open])

  const go = async () => {
    haptic()
    setError('')
    setDone(null)
    setProgress({ f: 0, stage: 'Mixing' })
    try {
      const audio = await getAudio()
      const { runExport } = await import('../lib/exporter')
      const r = await runExport({ target, audio, cleanUp, show, title, lines, onProgress: (f, stage) => setProgress({ f, stage }) })
      const file = new File([r.blob], r.name, { type: r.blob.type })
      setDone({ url: URL.createObjectURL(r.blob), file, report: r.report })
      setProgress(null)
      haptic()
    } catch (e) {
      setProgress(null)
      setError(e instanceof Error && e.message.includes('browser') ? e.message : 'The export didn’t finish. Try again, or pick another format.')
    }
  }
  const save = () => {
    if (!done) return
    const a = document.createElement('a')
    a.href = done.url
    a.download = done.file.name
    a.click()
  }
  const send = async () => {
    if (!done) return
    try {
      if (navigator.canShare?.({ files: [done.file] })) await navigator.share({ files: [done.file] })
      else save()
    } catch {
      /* closed */
    }
  }
  const mb = done ? done.file.size / 1048576 : 0
  const busy = Boolean(progress)

  return (
    <Sheet open={open} onClose={() => !busy && onClose()} label="Export">
      <h2>Export {what}</h2>
      <div className="xp-targets" role="radiogroup" aria-label="Where it’s going">
        {(Object.keys(TARGETS) as ExportTarget[]).map((k) => (
          <button
            key={k}
            role="radio"
            aria-checked={target === k}
            className={'xp-target' + (target === k ? ' on' : '')}
            disabled={busy}
            onClick={() => {
              setTarget(k)
              setDone(null)
            }}
          >
            <span className="xp-glyph" aria-hidden="true" data-k={k} />
            <span className="xp-label">{TARGETS[k].label}</span>
          </button>
        ))}
      </div>
      <p className="xp-sub">{TARGETS[target].sub}.</p>
      <button className={'xp-clean' + (cleanUp ? ' on' : '')} aria-pressed={cleanUp} disabled={busy} onClick={() => setCleanUp(!cleanUp)}>
        <span className="xp-switch" aria-hidden="true" />
        <span>
          Clean it up
          <small>Trim the silent ends, even out the level to what {target === 'youtube' ? 'YouTube' : 'podcast apps'} expect, keep peaks from distorting</small>
        </span>
      </button>

      {progress ? (
        <div className="xp-progress" role="progressbar" aria-valuenow={Math.round(progress.f * 100)} aria-label={progress.stage}>
          <span className="xp-bar">
            <i style={{ width: `${Math.max(3, progress.f * 100)}%` }} />
          </span>
          <span className="mono">{progress.stage}…</span>
        </div>
      ) : done ? (
        <div className="xp-done rise">
          <span className="xp-file mono">
            {done.file.name} · {mb < 1 ? `${Math.round(mb * 1024)} KB` : `${mb.toFixed(1)} MB`}
          </span>
          {done.report && (
            <span className="xp-report mono">
              {done.report.before.toFixed(1)} → {done.report.after.toFixed(1)} LUFS{done.report.trimmed >= 0.5 ? ` · ${done.report.trimmed.toFixed(1)}s of silence trimmed` : ''}
            </span>
          )}
          <div className="row" style={{ gap: 8 }}>
            <button className="pill sm" style={{ flex: 1 }} onClick={save}>
              Save file
            </button>
            <button className="pill soft sm" style={{ flex: 1 }} onClick={send}>
              Send
            </button>
          </div>
        </div>
      ) : (
        <button className="pill" onClick={go}>
          Export {TARGETS[target].ext.toUpperCase()}
        </button>
      )}
      {error && <p style={{ color: 'var(--accent-ink)', margin: 0, fontSize: 13 }}>{error}</p>}
    </Sheet>
  )
}
