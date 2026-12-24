import { useEffect, useMemo, useRef, useState } from 'react'
import { getPrefs } from '../lib/prefs'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { LostTakes } from '../components/LostTakes'
import { RecordCut } from '../components/RecordCut'
import { analyse } from '../lib/audio'
import { place } from '../lib/match'
import { audioRoom, openNotesOn, putAudio, saveEpisode, saveNote, saveVersion, useData } from '../lib/store'
import { parseTranscript } from '../lib/transcript'
import { canTranscribe, transcribeVersion, useTranscribeJob } from '../lib/transcribe'
import type { Line, Version } from '../lib/types'
import { fmt, haptic, shareUrl, uid } from '../lib/util'
import { deleteTake, holdTake, openTake, releaseTake, takeExt } from '../lib/takes'
import { useToast } from '../components/Toast'
import { useBack } from '../lib/back'
import Missing from './Missing'

type Step = 'pick' | 'work' | 'match' | 'done'
const STEPS: [Step, string][] = [
  ['pick', 'FILE'],
  ['work', 'SAVE'],
  ['match', 'NOTES'],
  ['done', 'LIVE'],
]

export default function Upload() {
  const { id } = useParams()
  const d = useData()
  const back = useBack()
  const ep = d.episodes.find((e) => e.id === id)
  const versions = d.versions.filter((v) => v.episodeId === id).sort((a, b) => b.number - a.number)
  const prev = versions[0]
  const nextNum = (prev?.number ?? 0) + 1
  const [step, setStep] = useState<Step>('pick')
  const [file, setFile] = useState<File | null>(null)
  // A take recorded here rather than a file: how long it is, as the recorder measured it.
  const [recDur, setRecDur] = useState<number | null>(null)
  const [params, setParams] = useSearchParams()
  const [toast, flash] = useToast()
  // That take's copy on this device, deleted once the version is saved.
  const takeId = useRef<string | null>(null)
  const [recordMode, setRecordMode] = useState(params.get('record') === '1')
  // A take read from a script brings its own transcript, made from the script.
  const [scriptLines, setScriptLines] = useState<Line[] | null>(null)
  const [useScript, setUseScript] = useState(false)
  const [summary, setSummary] = useState('')
  const [pasteOpen, setPasteOpen] = useState(false)
  const [paste, setPaste] = useState('')
  const [progress, setProgress] = useState({ label: '', pct: 0 })
  const [madeId, setMadeId] = useState<string | null>(null)
  const [auto, setAuto] = useState(canTranscribe() && getPrefs().autoTranscript)
  const [txId, setTxId] = useState<string | undefined>()
  const [txErr, setTxErr] = useState('')
  const [roomErr, setRoomErr] = useState('')
  const job = useTranscribeJob(txId)
  const skip = useRef<() => void>(() => {})
  const made: Version | null = d.versions.find((v) => v.id === madeId) ?? null
  const [kept, setKept] = useState<Record<string, 'resolve' | 'keep'>>({})
  const input = useRef<HTMLInputElement>(null)

  const openNotes = useMemo(() => (made && id ? openNotesOn(id, d).filter((n) => !n.deleted && n.versionId !== made.id) : []), [d, made, id])

  // Picking up a recording that was never saved.
  const lost = params.get('take')
  useEffect(() => {
    if (!lost) return
    let live = true
    void openTake(lost).then((got) => {
      if (!live) return
      setParams({}, { replace: true })
      if (!got || got.take.episodeId !== id) return flash('That recording isn’t on this device anymore.')
      holdTake(lost)
      takeId.current = lost
      setFile(new File([got.blob], `Recovered recording.${takeExt(got.take.mime)}`, { type: got.take.mime }))
      setRecDur(got.take.seconds)
      setRecordMode(false)
    })
    return () => {
      live = false
    }
  }, [lost]) // eslint-disable-line react-hooks/exhaustive-deps
  // Left without saving: it can be recovered.
  useEffect(() => () => void (takeId.current && releaseTake(takeId.current)), [])

  if (!d.ready) return null
  if (!ep) return <Missing />

  const start = async () => {
    if (!file) return
    haptic()
    setStep('work')
    setRoomErr('')
    setProgress({ label: 'Reading the waveform', pct: 20 })
    const read = await analyse(file)
    const { peaks } = read
    // Phone recordings don't always say how long they are; trust the recorder then.
    const duration = recDur && (!read.duration || Math.abs(read.duration - recDur) > 2) ? recDur : read.duration
    // Signed in with the online space full (or a file too long): stop here.
    const full = audioRoom(duration)
    if (full) {
      setRoomErr(full)
      setStep('pick')
      return
    }
    setProgress({ label: 'Saving the audio', pct: 55 })
    const audioKey = await putAudio(file)
    const pasted = pasteOpen && paste.trim()
    const fromScript = useScript && scriptLines?.length ? scriptLines.map((l) => ({ ...l, end: Math.min(l.end, duration), start: Math.min(l.start, duration) })) : null
    const given = pasted || !!fromScript
    setProgress({ label: given ? 'Lining up the transcript' : 'Finishing up', pct: 85 })
    const v: Version = {
      id: uid(),
      episodeId: ep.id,
      number: nextNum,
      summary: summary.trim(),
      fileName: file.name,
      audioKey,
      mime: file.type || 'audio/mpeg',
      duration,
      peaks,
      transcript: fromScript ?? (pasted ? parseTranscript(paste, duration) : []),
      transcriptStatus: given ? 'done' : 'none',
      ...(given ? { transcriptSource: 'pasted' as const } : {}),
      createdAt: Date.now(),
    }
    await saveVersion(v)
    if (takeId.current) void deleteTake(takeId.current)
    takeId.current = null
    setMadeId(v.id)
    if (auto && !given) {
      // Wait for the transcript (so notes can follow the words), unless the
      // user chooses to carry on and let it finish in the background.
      setTxId(v.id)
      const done = transcribeVersion(v.id).catch((e: Error) => setTxErr(e.message))
      await Promise.race([done, new Promise<void>((r) => (skip.current = r))])
      setTxId(undefined)
    }
    setProgress({ label: 'Done', pct: 100 })
    const hasOpen = openNotesOn(ep.id, d).some((n) => !n.deleted)
    setTimeout(() => setStep(hasOpen ? 'match' : 'done'), 450)
    if (!hasOpen) await goLive(v)
  }

  const goLive = async (v: Version) => {
    await saveEpisode({ ...ep, stage: ep.stage === 'ideas' ? 'cut' : ep.stage, liveVersionId: v.id })
  }

  const finish = async () => {
    if (!made) return
    for (const n of openNotes) if (kept[n.id] === 'resolve') await saveNote({ ...n, done: true })
    await goLive(made)
    haptic()
    setStep('done')
  }

  const k = STEPS.findIndex((s) => s[0] === step)
  return (
    <div className="frame">
      <div className="page">
        <header className="top" style={{ paddingBottom: 6 }}>
          <div className="row between">
            <button className="icon-btn" aria-label="Close" onClick={back}>
              <Icon name="close" />
            </button>
            <span style={{ fontSize: 14, fontWeight: 600 }}>{versions.length ? 'Add a new version' : 'Add the first cut'}</span>
            <span style={{ width: 40 }} />
          </div>
          <div className="row" style={{ gap: 6 }} aria-hidden="true">
            {STEPS.map(([s, label], i) => (
              <div key={s} style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ height: 4, borderRadius: 2, background: '#E4E2DC', overflow: 'hidden' }}>
                  <div style={{ height: 4, borderRadius: 2, background: i <= k ? 'var(--ink)' : 'transparent', width: i <= k ? '100%' : '0%', transition: 'width .6s var(--spring)' }} />
                </div>
                <span className="mono" style={{ fontSize: 11.5, color: i <= k ? 'var(--ink)' : 'var(--muted)' }}>
                  {label}
                </span>
              </div>
            ))}
          </div>
        </header>

        <main className="scroll" style={{ padding: '18px 20px 40px', display: 'flex', flexDirection: 'column', gap: 16 }}>
          {step === 'pick' && (
            <div className="rise" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <h1 className="serif" style={{ margin: 0, fontSize: 26, lineHeight: 1.2 }}>
                {ep.title}
              </h1>
              <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
                This cut becomes <span className="mono" style={{ color: 'var(--ink)' }}>v{nextNum}</span>.{' '}
                {prev ? `Your share link plays it as soon as it’s ready. v${prev.number} stays in the version history.` : 'Every new cut you add becomes the next version.'}
              </p>
              <input ref={input} type="file" accept="audio/*,.m4a,.wav,.mp3,.aif,.aiff" hidden
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null)
                  setRecDur(null)
                }}
              />
              {!file && <LostTakes episodeId={ep.id} flash={flash} />}
              {!file && recordMode ? (
                <RecordCut
                  onCancel={() => setRecordMode(false)}
                  scriptId={ep.id}
                  onTake={(f, secs, take, lines) => {
                    takeId.current = take
                    setFile(f)
                    setRecDur(secs)
                    setRecordMode(false)
                    setScriptLines(lines ?? null)
                    setUseScript(!!lines?.length)
                  }}
                />
              ) : !file ? (
                <div className="add-cut-choices">
                  <button className="add-cut-choice rise" onClick={() => setRecordMode(true)}>
                    <span className="ic" style={{ background: 'var(--bg)', boxShadow: 'inset 0 0 0 1.5px var(--line)' }}>
                      <span style={{ width: 14, height: 14, borderRadius: 7, background: 'var(--accent)' }} />
                    </span>
                    <span style={{ fontSize: 15, fontWeight: 600 }}>Record it here</span>
                    <span className="muted" style={{ fontSize: 12, lineHeight: 1.4 }}>
                      Read your essay or talk it through
                    </span>
                  </button>
                  <button className="add-cut-choice rise" style={{ animationDelay: '60ms' }} onClick={() => input.current?.click()}>
                    <span className="ic" style={{ background: 'var(--ink)', color: '#fff' }}>
                      <Icon name="upload" size={18} stroke={2.2} />
                    </span>
                    <span style={{ fontSize: 15, fontWeight: 600 }}>Choose a file</span>
                    <span className="muted" style={{ fontSize: 12, lineHeight: 1.4 }}>
                      WAV, MP3, M4A or AIFF, from Files or Voice Memos
                    </span>
                  </button>
                </div>
              ) : (
                <div className="card rise row between" style={{ padding: '12px 14px' }}>
                  <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                    <span className="mono" style={{ fontSize: 13, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {file.name}
                    </span>
                    <span className="mono muted" style={{ fontSize: 12 }}>
                      {recDur != null ? `Recorded here · ${fmt(recDur)} · ` : ''}
                      {(file.size / 1048576).toFixed(1)} MB
                    </span>
                  </span>
                  <button
                    className="chip sm"
                    onClick={() => {
                      if (recDur == null) return input.current?.click()
                      if (takeId.current) void deleteTake(takeId.current)
                      takeId.current = null
                      setFile(null)
                      setRecDur(null)
                      setScriptLines(null)
                      setUseScript(false)
                      setRecordMode(true)
                    }}
                  >
                    {recDur != null ? 'Record again' : 'Change'}
                  </button>
                </div>
              )}
              {file && (
                <>
                  <label className="field rise">
                    {prev ? 'What changed? Listeners see this on the link.' : 'A note for listeners (optional)'}
                    <textarea className="input mono" rows={4} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder={prev ? 'Cut the shoebox tangent\nNew pickup at 16:20\nTightened the cold open' : 'First assembly. Be honest!'} />
                  </label>
                  <div className="card rise" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <span style={{ fontSize: 14, fontWeight: 600 }}>Transcript</span>
                      <span className="muted" style={{ fontSize: 12 }}>
                        Synced lines, notes that follow the words, and a track per speaker
                      </span>
                    </span>
                    <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                      {!!scriptLines?.length && (
                        <button
                          className="chip sm"
                          aria-pressed={useScript}
                          onClick={() => {
                            setUseScript(true)
                            setAuto(false)
                            setPasteOpen(false)
                          }}
                        >
                          From my script
                        </button>
                      )}
                      {canTranscribe() && (
                        <button
                          className="chip sm"
                          aria-pressed={auto && !pasteOpen && !useScript}
                          onClick={() => {
                            setUseScript(false)
                            setAuto(true)
                            setPasteOpen(false)
                          }}
                        >
                          Write it for me
                        </button>
                      )}
                      <button
                        className="chip sm"
                        aria-pressed={pasteOpen}
                        onClick={() => {
                          setUseScript(false)
                          setAuto(false)
                          setPasteOpen(true)
                        }}
                      >
                        Paste my own
                      </button>
                      <button
                        className="chip sm"
                        aria-pressed={!auto && !pasteOpen && !useScript}
                        onClick={() => {
                          setUseScript(false)
                          setAuto(false)
                          setPasteOpen(false)
                        }}
                      >
                        Later
                      </button>
                    </div>
                    {pasteOpen && <textarea className="input mono rise" rows={6} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'0:00 HOST: The first time I heard the tape…\n0:42 GUEST: My mother kept that radio on…'} style={{ background: '#fff' }} />}
                  </div>
                  {roomErr && (
                    <p className="rise" role="alert" style={{ margin: 0, fontSize: 13, lineHeight: 1.45, color: 'var(--accent-ink)' }}>
                      {roomErr}
                    </p>
                  )}
                  <button className="pill rise" onClick={start}>
                    {recDur != null ? 'Save' : 'Upload'} v{nextNum}
                  </button>
                </>
              )}
            </div>
          )}

          {step === 'work' && (
            <div className="rise" style={{ display: 'flex', flexDirection: 'column', gap: 16, paddingTop: 30 }}>
              <div className="row" style={{ gap: 12 }}>
                <span className="spinner" />
                <span style={{ fontSize: 17, fontWeight: 600 }}>{job ? job.label : progress.label}</span>
              </div>
              <div style={{ height: 6, borderRadius: 3, background: '#E4E2DC', overflow: 'hidden' }}>
                <div style={{ height: 6, background: 'var(--accent)', width: `${job ? 60 + job.pct * 0.38 : progress.pct}%`, transition: 'width .8s var(--spring)' }} />
              </div>
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                {txId ? 'Writing the transcript usually takes well under a minute.' : 'Big files can take a moment on a phone. Keep this screen open.'}
              </p>
              {txId && (
                <button className="pill soft rise" onClick={() => skip.current()}>
                  Carry on, finish it in the background
                </button>
              )}
            </div>
          )}

          {step === 'match' && made && (
            <div className="rise" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h2 className="serif" style={{ margin: 0, fontSize: 24 }}>
                Your notes in v{made.number}
              </h2>
              <p className="muted" style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5 }}>
                {made.transcript.length ? 'We matched each open note to the same words in the new cut.' : 'This cut has no transcript yet, so open notes stay at the same time. Once it has one, notes can follow the words.'}
              </p>
              {openNotes.map((n, i) => {
                const p = place(n, made, [...versions, made])
                const status = !p ? '' : p.kind === 'carried' ? `Found at ${fmt(p.at)}` : p.kind === 'time' ? `Kept at ${fmt(p.at)}` : 'Line not in this cut'
                const lost = p?.kind === 'lost'
                const choice = kept[n.id]
                return (
                  <div key={n.id} className="card rise" style={{ animationDelay: `${i * 60}ms`, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div className="row between">
                      <span style={{ fontSize: 13, fontWeight: 600 }}>{n.author}</span>
                      <span className="badge" style={{ background: lost ? '#F7EBCF' : '#DDEFEC', color: lost ? '#6E4700' : '#1F5F5B' }}>
                        {status}
                      </span>
                    </div>
                    <span className="mono" style={{ fontSize: 13 }}>
                      {n.text}
                    </span>
                    {lost && (
                      <div className="row" style={{ gap: 6, marginTop: 4 }}>
                        <button className="chip sm" aria-pressed={choice === 'resolve'} onClick={() => setKept({ ...kept, [n.id]: 'resolve' })}>
                          Mark resolved
                        </button>
                        <button className="chip sm" aria-pressed={choice !== 'resolve'} onClick={() => setKept({ ...kept, [n.id]: 'keep' })}>
                          Keep open
                        </button>
                      </div>
                    )}
                  </div>
                )
              })}
              <button className="pill" onClick={finish} style={{ marginTop: 6 }}>
                Make v{made.number} live
              </button>
            </div>
          )}

          {step === 'done' && made && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, paddingTop: 40, textAlign: 'center' }}>
              <span style={{ width: 72, height: 72, borderRadius: 36, background: 'var(--accent)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', animation: 'rc-pop .6s var(--bounce)' }}>
                <Icon name="check" size={30} stroke={2.6} />
              </span>
              <h2 className="serif rise" style={{ margin: 0, fontSize: 26 }}>
                v{made.number} is live
              </h2>
              <p className="muted rise" style={{ margin: 0, fontSize: 14, lineHeight: 1.5, animationDelay: '60ms' }}>
                The share link now plays v{made.number}
                {made.summary ? ', with your note on what changed' : ''}.
              </p>
              {txErr && (
                <p className="rise" style={{ margin: 0, fontSize: 13, lineHeight: 1.5, color: '#8A5A00' }}>
                  No transcript this time: {txErr} You can try again from the cut.
                </p>
              )}
              <div className="mono rise" style={{ animationDelay: '120ms', padding: '12px 14px', borderRadius: 12, border: '1px dashed #CFCBC2', fontSize: 12, wordBreak: 'break-all', width: '100%' }}>
                {shareUrl(ep.shareSlug)}
              </div>
              <Link to={`/e/${ep.id}/cut`} replace className="pill tap rise" style={{ width: '100%', animationDelay: '180ms' }}>
                Open the cut
              </Link>
            </div>
          )}
        </main>
      </div>
      {toast}
    </div>
  )
}
