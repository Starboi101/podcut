import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { startRecording, type Recording } from '../lib/audio'
import { audioRoom } from '../lib/store'
import { fmt, haptic } from '../lib/util'
import { Icon, PauseIcon, PlayIcon } from './Icon'
import { Wave } from './Wave'
import { Prompter, ScriptEditor, type Phase, type ReadThrough } from './Prompter'
import { loadDraft, saveDraft, scriptTranscript } from '../lib/script'
import { deleteTake, releaseTake, takeExt } from '../lib/takes'
import type { Line } from '../lib/types'

type Take = { blob: Blob; mime: string; duration: number; peaks: number[]; read?: ReadThrough; takeId: string }

const BARS = 48

// Record a whole rough cut (an essay, a read-through) right in the app. The
// take is heard back first, then handed to the upload flow as if it were a file.
export function RecordCut({ scriptId, onTake, onCancel }: { scriptId: string; onTake: (file: File, duration: number, takeId: string, script?: Line[]) => void; onCancel: () => void }) {
  const [phase, setPhase] = useState<Phase>('ready')
  const [err, setErr] = useState('')
  const [secs, setSecs] = useState(0)
  const [levels, setLevels] = useState<number[]>(Array(BARS).fill(0.06))
  const [take, setTake] = useState<Take | null>(null)
  const rec = useRef<Recording | null>(null)
  // The finished take's copy on this device, while it's being decided on here.
  const takeId = useRef<string | null>(null)
  const gone = useRef(false)

  // Reading from a script: the text (a draft kept on this phone per piece),
  // and whether it is being written or read from.
  const [script, setScript] = useState(() => loadDraft(scriptId))
  const [view, setView] = useState<'off' | 'edit' | 'read'>('off')
  const read = useRef<ReadThrough | null>(null)
  const editScript = (t: string) => {
    setScript(t)
    saveDraft(scriptId, t)
  }

  // Hearing the take back.
  const [url, setUrl] = useState('')
  const el = useRef<HTMLAudioElement | null>(null)
  const [playing, setPlaying] = useState(false)
  const [t, setT] = useState(0)

  const start = async () => {
    haptic()
    setErr('')
    const full = audioRoom(60)
    if (full) return setErr(full)
    try {
      rec.current = await startRecording({ kind: 'cut', episodeId: scriptId })
    } catch {
      return setErr('The microphone is blocked. Allow it for this site in your browser or phone settings, then try again.')
    }
    setSecs(0)
    setLevels(Array(BARS).fill(0.06))
    setPhase('live')
  }

  const stop = async (why = '') => {
    const r = rec.current
    if (!r) return
    rec.current = null
    haptic()
    setPhase('saving')
    const out = await r.stop()
    if (out.duration < 1) {
      void deleteTake(r.takeId)
      setErr('That was too short to keep. Try again.')
      return setPhase('ready')
    }
    const rt = view === 'read' ? read.current : null
    if (gone.current) return releaseTake(r.takeId)
    takeId.current = r.takeId
    setTake({ ...out, takeId: r.takeId, ...(rt ? { read: { script: rt.script, stamps: [...rt.stamps] } } : {}) })
    setUrl(URL.createObjectURL(out.blob))
    setT(0)
    setErr(why)
    setPhase('review')
  }

  // Live clock and meter. Stops on its own if the take would be too big to keep online.
  useEffect(() => {
    if (phase !== 'live') return
    const id = setInterval(() => {
      const r = rec.current
      if (!r) return
      const s = r.elapsed()
      setSecs(s)
      setLevels((ls) => [...ls.slice(1), Math.max(0.06, r.level())])
      if (Math.floor(s) % 5 === 0) {
        const full = audioRoom(s + 10)
        if (full) void stop(`Recording stopped: ${full}`)
      }
    }, 90)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase])

  useEffect(
    () => {
      gone.current = false
      return () => {
        gone.current = true
        rec.current?.cancel()
        // Left without choosing: it can be recovered.
        if (takeId.current) releaseTake(takeId.current)
      }
    },
    [],
  )
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url])

  const pause = () => {
    haptic()
    rec.current?.pause()
    setPhase('paused')
  }
  const resume = () => {
    haptic()
    rec.current?.resume()
    setPhase('live')
  }

  const again = () => {
    el.current?.pause()
    setPlaying(false)
    if (takeId.current) void deleteTake(takeId.current)
    takeId.current = null
    setTake(null)
    setUrl('')
    setErr('')
    setPhase('ready')
  }

  const use = () => {
    if (!take) return
    el.current?.pause()
    const d = new Date()
    const name = `Recording ${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} ${d.toTimeString().slice(0, 5).replace(':', '.')}.${takeExt(take.mime)}`
    const lines = take.read ? scriptTranscript(take.read.script, take.read.stamps, take.duration) : undefined
    takeId.current = null // the upload screen looks after it from here
    onTake(new File([take.blob], name, { type: take.mime }), take.duration, take.takeId, lines?.length ? lines : undefined)
  }

  const dur = take?.duration ?? 0
  const recording = phase === 'live' || phase === 'paused' || phase === 'saving'

  return (
    <div className="rec-cut rise">
      {view === 'edit' && phase === 'ready' && createPortal(<ScriptEditor text={script} onChange={editScript} onDone={() => setView('read')} onClose={() => setView('off')} />, document.body)}
      {view === 'read' && phase !== 'review' && createPortal(
        <Prompter
          text={script}
          phase={phase}
          secs={secs}
          rec={rec}
          out={read}
          onStart={start}
          onPause={pause}
          onResume={resume}
          onFinish={() => void stop()}
          onEdit={() => setView('edit')}
          onClose={() => setView('off')}
          err={err}
        />,
        document.body,
      )}
      {phase === 'ready' && (
        <>
          <button className="rec-cut-big" onClick={start} aria-label="Start recording">
            <span className="rec-cut-dot" aria-hidden="true" />
          </button>
          <span style={{ fontSize: 16, fontWeight: 600 }}>Tap to start recording</span>
          <span className="muted" style={{ fontSize: 12.5, lineHeight: 1.5, textAlign: 'center', maxWidth: 280 }}>
            Read your essay or talk it through. Pause whenever you like, then hear it back before you keep it.
          </span>
          <span className="row" style={{ gap: 6, marginTop: 4, flexWrap: 'wrap', justifyContent: 'center' }}>
            <button className="chip sm rec-script-chip" onClick={() => setView(script.trim() ? 'read' : 'edit')}>
              <Icon name="text" size={13} />
              {script.trim() ? 'Read from my script' : 'Read from a script'}
            </button>
            <button className="chip sm" onClick={onCancel}>
              Choose a file instead
            </button>
          </span>
        </>
      )}

      {recording && (
        <>
          <span className="row" style={{ gap: 8 }}>
            <span className={'rec-cut-led' + (phase === 'live' ? ' on' : '')} aria-hidden="true" />
            <span className="mono" style={{ fontSize: 12, letterSpacing: '.08em', color: phase === 'live' ? 'var(--accent-ink)' : 'var(--muted)' }}>
              {phase === 'live' ? 'RECORDING' : phase === 'paused' ? 'PAUSED' : 'SAVING'}
            </span>
          </span>
          <span className="mono rec-cut-clock" aria-live="off">
            {fmt(secs)}
          </span>
          <div className={'rec-cut-meter' + (phase === 'live' ? '' : ' still')} aria-hidden="true">
            {levels.map((l, i) => (
              <i key={i} style={{ height: `${Math.round(l * 100)}%` }} />
            ))}
          </div>
          <div className="row" style={{ gap: 8, width: '100%' }}>
            {phase === 'live' ? (
              <button className="pill soft sm" style={{ flex: 1 }} onClick={pause}>
                <PauseIcon size={14} />
                Pause
              </button>
            ) : (
              <button className="pill soft sm" style={{ flex: 1 }} onClick={resume} disabled={phase === 'saving'}>
                <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 5, background: 'var(--accent)' }} />
                Resume
              </button>
            )}
            <button className="pill sm" style={{ flex: 1 }} onClick={() => void stop()} disabled={phase === 'saving'}>
              <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 2, background: '#fff' }} />
              Finish
            </button>
          </div>
        </>
      )}

      {phase === 'review' && take && (
        <>
          <audio
            ref={el}
            src={url}
            preload="auto"
            onTimeUpdate={(e) => setT(e.currentTarget.currentTime)}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
          />
          <span style={{ fontSize: 16, fontWeight: 600 }}>Hear it back</span>
          {take.read && (
            <span className="muted" style={{ fontSize: 12, marginTop: -6 }}>
              Your script becomes its transcript, free.
            </span>
          )}
          <div className="row" style={{ gap: 12, width: '100%' }}>
            <button
              className="rec-cut-play"
              aria-label={playing ? 'Pause' : 'Play the take'}
              onClick={() => {
                const a = el.current
                if (!a) return
                if (a.paused) void a.play()
                else a.pause()
              }}
            >
              {playing ? <PauseIcon size={16} /> : <PlayIcon size={16} />}
            </button>
            <div style={{ flex: 1, minWidth: 0 }}>
              <Wave
                peaks={take.peaks}
                progress={dur ? t / dur : 0}
                height={34}
                bars={56}
                off="#D6D3CC"
                onSeek={(f) => {
                  if (el.current) el.current.currentTime = f * dur
                  setT(f * dur)
                }}
                label="Seek in the take"
              />
            </div>
          </div>
          <span className="mono muted" style={{ fontSize: 12, alignSelf: 'flex-end' }}>
            {fmt(t)} / {fmt(dur)}
          </span>
          <div className="row" style={{ gap: 8, width: '100%' }}>
            <button className="pill soft sm" style={{ flex: 1 }} onClick={again}>
              Record again
            </button>
            <button className="pill sm" style={{ flex: 1 }} onClick={use}>
              <Icon name="check" size={14} />
              Keep this take
            </button>
          </div>
        </>
      )}

      {err && (
        <p role="alert" style={{ margin: 0, fontSize: 13, lineHeight: 1.45, color: 'var(--accent-ink)', textAlign: 'center' }}>
          {err}
        </p>
      )}
    </div>
  )
}
