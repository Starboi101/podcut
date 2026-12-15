// Automatic transcripts. The audio goes to podcut's "transcribe" function on
// Supabase, which holds the Deepgram key and returns words with times and
// speakers. Long or uncompressed files are first shrunk on the phone (16 kHz
// mono is plenty for speech) and, if still big, sent in pieces.

import { useSyncExternalStore } from 'react'
import { currentSession, fnUrl, getAccount, publicKey } from './cloud'
import { askUpgrade, getPlan, hours, noteTranscribed, refreshPlan, transcribeLeft } from './plans'
import { toWav } from './edit'
import { getAudio, getData, saveVersion } from './store'
import type { Line, TWord } from './types'

const SEND_AS_IS = 24 * 1024 * 1024 // compressed files below this go as they are
const PIECE_SECONDS = 30 * 60 // 16 kHz mono WAV: ~58 MB per piece
const RATE = 16000

// ---- Progress, for screens -----------------------------------------------------

export interface Job {
  label: string
  pct: number
}
let jobs: Record<string, Job> = {}
const subs = new Set<() => void>()
function setJob(id: string, job: Job | null) {
  jobs = { ...jobs }
  if (job) jobs[id] = job
  else delete jobs[id]
  subs.forEach((f) => f())
}
export const useTranscribeJob = (versionId: string | undefined) =>
  useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => (versionId ? jobs[versionId] : undefined),
  )

export const canTranscribe = () => Boolean(fnUrl('transcribe'))

// ---- The server's answer --------------------------------------------------------

interface Utterance {
  start: number
  end: number
  speaker: number
  text: string
  words: TWord[]
}
interface Reply {
  duration: number
  language: string | null
  utterances: Utterance[]
  words?: (TWord & { sp: number })[]
}

export class TranscribeError extends Error {
  code: string
  constructor(message: string, code = 'error') {
    super(message)
    this.code = code
  }
}

function deviceId() {
  let id = localStorage.getItem('podcut.device')
  if (!id) {
    id = Math.random().toString(36).slice(2) + Date.now().toString(36)
    localStorage.setItem('podcut.device', id)
  }
  return id
}

async function send(blob: Blob, seconds: number): Promise<Reply> {
  let r: Response
  const token = (await currentSession())?.access_token
  try {
    r = await fetch(fnUrl('transcribe'), {
      method: 'POST',
      headers: {
        apikey: publicKey,
        'Content-Type': blob.type || 'application/octet-stream',
        'x-podcut-device': deviceId(),
        'x-audio-seconds': String(Math.ceil(seconds)),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: blob,
    })
  } catch {
    throw new TranscribeError('Couldn’t reach the transcriber. Check your connection and try again.', 'offline')
  }
  const body = await r.json().catch(() => ({}))
  if (!r.ok) {
    const code: string = body.code ?? 'error'
    const nice: Record<string, string> = {
      'no-key': 'Transcripts aren’t switched on yet. The Deepgram key still needs adding in Supabase.',
      'bad-key': 'Deepgram didn’t accept the key. It may need replacing in Supabase.',
      'no-credit': 'The Deepgram account is out of credit.',
      rate: 'That’s a lot of transcripts this hour. Try again in a little while.',
      daily: 'Today’s transcription allowance is used up. Try again tomorrow.',
      'too-big': 'This file is too big to send.',
      allowance: 'There isn’t enough transcription time left on your plan for this.',
      'sign-in': 'Sign in to get transcripts. Your hours are kept on your account.',
    }
    if (code === 'allowance') {
      void refreshPlan()
      askUpgrade('transcribe')
    }
    throw new TranscribeError(nice[code] ?? body.error ?? `The transcriber failed (${r.status}).`, code)
  }
  return body as Reply
}

// ---- Getting the audio ready ----------------------------------------------------

const isUncompressed = (b: Blob) => /wav|aiff|x-aiff|pcm/i.test(b.type)

async function prepare(blob: Blob, duration: number, onStep: (label: string) => void): Promise<{ blob: Blob; offset: number; secs: number }[]> {
  if (blob.size <= SEND_AS_IS && !isUncompressed(blob)) return [{ blob, offset: 0, secs: duration }]
  onStep('Shrinking the audio for sending')
  const ac = new AudioContext()
  const decoded = await ac.decodeAudioData(await blob.arrayBuffer()).finally(() => ac.close())
  const pieces: { blob: Blob; offset: number; secs: number }[] = []
  for (let from = 0; from < decoded.duration; from += PIECE_SECONDS) {
    const len = Math.min(PIECE_SECONDS, decoded.duration - from)
    const ctx = new OfflineAudioContext(1, Math.max(1, Math.ceil(len * RATE)), RATE)
    const src = ctx.createBufferSource()
    src.buffer = decoded
    src.connect(ctx.destination)
    src.start(0, from, len)
    pieces.push({ blob: toWav(await ctx.startRendering()), offset: from, secs: len })
  }
  return pieces
}

// ---- Turning the answer into transcript lines --------------------------------

// Speakers are numbered by Deepgram in order of who talks first. The first
// voice is called HOST, the rest GUEST, GUEST 2... and can be renamed later.
export const defaultSpeaker = (n: number) => (n === 0 ? 'HOST' : n === 1 ? 'GUEST' : `GUEST ${n}`)

const MAX_LINE = 28 // seconds: longer stretches of one voice are split at a sentence end

function linesFrom(reply: Reply, offset: number, names: (n: number) => string): Line[] {
  const utts: Utterance[] = reply.utterances.length
    ? reply.utterances
    : reply.words?.length
      ? [{ start: reply.words[0]!.s, end: reply.words.at(-1)!.e, speaker: reply.words[0]!.sp, text: '', words: reply.words }]
      : []
  const out: Line[] = []
  for (const u of utts) {
    let chunk: TWord[] = []
    const flush = () => {
      if (!chunk.length) return
      const words = chunk.map((w) => ({ ...w, s: +(w.s + offset).toFixed(3), e: +(w.e + offset).toFixed(3) }))
      out.push({ start: words[0]!.s, end: words.at(-1)!.e, speaker: names(u.speaker), text: words.map((w) => w.w).join(' '), words })
      chunk = []
    }
    for (const w of u.words) {
      chunk.push(w)
      const long = w.e - chunk[0]!.s >= MAX_LINE
      if (long && /[.?!]["”’)]?$/.test(w.w)) flush()
    }
    flush()
  }
  return out
}

// Lines butt up against each other so every moment belongs to a line (the
// player, notes and cuts look up "the line at this time").
function closeGaps(lines: Line[], duration: number) {
  lines.sort((a, b) => a.start - b.start)
  lines.forEach((l, i) => (l.end = Math.max(l.end, lines[i + 1]?.start ?? duration)))
  if (lines[0]) lines[0].start = Math.min(lines[0].start, 0)
  return lines
}

// ---- The whole job ------------------------------------------------------------

export async function transcribeBlob(blob: Blob, duration: number, onStep: (label: string, pct: number) => void = () => {}): Promise<Line[]> {
  // Transcript hours belong to an account.
  if (!getAccount().userId) throw new TranscribeError('Sign in to get transcripts. Free comes with 1 hour.', 'sign-in')
  // Check the plan's allowance first (the server checks again).
  const left = transcribeLeft()
  if (getPlan().loaded && duration > left + 30) {
    askUpgrade('transcribe')
    throw new TranscribeError(
      left < 60 ? 'Your transcription time is used up.' : `This is ${hours(duration)} long and you have ${hours(left)} of transcription left.`,
      'allowance',
    )
  }
  const pieces = await prepare(blob, duration, (l) => onStep(l, 8))
  // Each piece numbers its speakers from 0; map them in order of first appearance.
  const lines: Line[] = []
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i]!
    onStep(pieces.length > 1 ? `Transcribing part ${i + 1} of ${pieces.length}` : 'Listening and writing it down', 15 + (75 * i) / pieces.length)
    const reply = await send(p.blob, p.secs)
    noteTranscribed(reply.duration || p.secs)
    const seen = new Map<number, number>()
    lines.push(
      ...linesFrom(reply, p.offset, (n) => {
        if (!seen.has(n)) seen.set(n, seen.size)
        return defaultSpeaker(seen.get(n)!)
      }),
    )
  }
  onStep('Lining up the words', 95)
  return closeGaps(lines, duration)
}

const running = new Map<string, Promise<void>>()

// Transcribe a saved cut and store the result on it. Safe to call twice.
export function transcribeVersion(versionId: string): Promise<void> {
  const busy = running.get(versionId)
  if (busy) return busy
  const job = (async () => {
    const latest = () => getData().versions.find((v) => v.id === versionId)
    const v0 = latest()
    if (!v0) return
    setJob(versionId, { label: 'Getting the audio', pct: 3 })
    await saveVersion({ ...v0, transcriptStatus: 'working', transcriptError: undefined })
    try {
      const blob = await getAudio(v0.audioKey)
      if (!blob) throw new TranscribeError('The audio for this cut isn’t on this device.', 'no-audio')
      const lines = await transcribeBlob(blob, v0.duration, (label, pct) => setJob(versionId, { label, pct }))
      const v = latest()
      if (v) await saveVersion({ ...v, transcript: lines, transcriptStatus: 'done', transcriptSource: 'auto', transcriptError: undefined })
      void refreshPlan()
    } catch (e) {
      const v = latest()
      if (v) await saveVersion({ ...v, transcriptStatus: v.transcript.length ? 'done' : 'failed', transcriptError: e instanceof Error ? e.message : String(e) })
      throw e
    } finally {
      setJob(versionId, null)
      running.delete(versionId)
    }
  })()
  running.set(versionId, job)
  return job
}

export const isTranscribing = (id: string) => running.has(id)
