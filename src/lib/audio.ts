// Audio helpers: reading length and a waveform from a file, recording from the
// microphone, and the tone older demos were made with.
import { getPrefs } from './prefs'
import { keepTake, releaseTake, type TakeFor } from './takes'

export async function analyse(blob: Blob, bars = 120): Promise<{ duration: number; peaks: number[] }> {
  const duration = await durationOf(blob)
  try {
    // Very large files are slow to decode on a phone; skip the waveform.
    if (blob.size > 150 * 1024 * 1024) throw new Error('too big')
    const ctx = new AudioContext()
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer())
    void ctx.close()
    const ch = buf.getChannelData(0)
    const step = Math.max(1, Math.floor(ch.length / bars))
    const peaks: number[] = []
    for (let i = 0; i < bars; i++) {
      let m = 0
      for (let j = i * step; j < Math.min(ch.length, (i + 1) * step); j += 16) m = Math.max(m, Math.abs(ch[j]!))
      peaks.push(m)
    }
    const top = Math.max(...peaks, 0.01)
    return { duration: duration || buf.duration, peaks: peaks.map((p) => +(p / top).toFixed(3)) }
  } catch {
    return { duration, peaks: fakePeaks(bars, duration) }
  }
}

export function fakePeaks(n: number, seed = 1) {
  return Array.from({ length: n }, (_, i) => +(0.3 + 0.7 * Math.abs(Math.sin(i * 1.7 + seed) * 0.6 + Math.sin(i * 0.37 + seed) * 0.4)).toFixed(3))
}

export function durationOf(blob: Blob): Promise<number> {
  return new Promise((resolve) => {
    const a = document.createElement('audio')
    const url = URL.createObjectURL(blob)
    const done = (d: number) => {
      URL.revokeObjectURL(url)
      resolve(Number.isFinite(d) ? d : 0)
    }
    a.preload = 'metadata'
    a.onloadedmetadata = () => {
      if (a.duration === Infinity) {
        // Some recorders don't write the length; seek to the end to find it.
        a.currentTime = 1e7
        a.ontimeupdate = () => {
          a.ontimeupdate = null
          done(a.duration)
        }
      } else done(a.duration)
    }
    a.onerror = () => done(0)
    a.src = url
  })
}

export const recordingMime = () => {
  const options = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg']
  return options.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(m)) ?? ''
}

export interface Recording {
  stop: () => Promise<{ blob: Blob; mime: string; duration: number; peaks: number[] }>
  takeId: string // its copy on this device, until the take is saved or thrown away (takes.ts)
  cancel: () => void // stop, but leave the copy to be recovered
  discard: () => void // stop and throw it away
  level: () => number // 0..1, current loudness for the live meter
  pause: () => void
  resume: () => void
  elapsed: () => number // seconds recorded so far, not counting pauses
  muted: () => boolean // the phone has taken the microphone away (another app, or its own speech recogniser)
}

export async function startRecording(where: TakeFor): Promise<Recording> {
  const { cleanMic, awake } = getPrefs()
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: cleanMic, noiseSuppression: cleanMic } })
  // Keep the screen on while recording, where the phone allows it.
  let lock: { release: () => Promise<void> } | null = null
  if (awake)
    void (navigator as Navigator & { wakeLock?: { request: (k: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock
      ?.request('screen')
      .then((l) => (lock = l))
      .catch(() => {})
  const mime = recordingMime()
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
  const chunks: Blob[] = []
  const copy = keepTake(where, rec.mimeType || mime || 'audio/webm')
  rec.ondataavailable = (e) => {
    if (!e.data.size) return
    chunks.push(e.data)
    copy.add(e.data, elapsed())
  }
  const ctx = new AudioContext()
  const src = ctx.createMediaStreamSource(stream)
  const an = ctx.createAnalyser()
  an.fftSize = 512
  src.connect(an)
  const buf = new Uint8Array(an.fftSize)
  const levels: number[] = []
  let started = performance.now()
  let banked = 0 // seconds recorded before the last pause
  let paused = false
  const elapsed = () => banked + (paused ? 0 : (performance.now() - started) / 1000)
  const level = () => {
    an.getByteTimeDomainData(buf)
    let m = 0
    for (const v of buf) m = Math.max(m, Math.abs(v - 128) / 128)
    return Math.min(1, m * 1.6)
  }
  const sampler = setInterval(() => !paused && levels.push(level()), 100)
  rec.start(1000)
  const cleanup = () => {
    clearInterval(sampler)
    void lock?.release().catch(() => {})
    lock = null
    stream.getTracks().forEach((t) => t.stop())
    void ctx.close()
  }
  const cancel = () => {
    try {
      rec.stop()
    } catch {
      /* already stopped */
    }
    cleanup()
  }
  return {
    level,
    elapsed,
    takeId: copy.id,
    muted: () => stream.getAudioTracks().some((t) => t.muted || t.readyState === 'ended'),
    pause: () => {
      if (paused || rec.state !== 'recording') return
      rec.pause()
      banked = elapsed()
      paused = true
    },
    resume: () => {
      if (!paused || rec.state !== 'paused') return
      rec.resume()
      started = performance.now()
      paused = false
    },
    cancel: () => {
      cancel()
      releaseTake(copy.id)
    },
    discard: () => {
      cancel()
      void copy.drop()
    },
    stop: () =>
      new Promise((resolve) => {
        const duration = elapsed()
        rec.onstop = () => {
          cleanup()
          const type = rec.mimeType || mime || 'audio/webm'
          const blob = new Blob(chunks, { type })
          resolve({ blob, mime: type, duration, peaks: squash(levels, 60) })
        }
        rec.stop()
      }),
  }
}

function squash(levels: number[], n: number) {
  if (!levels.length) return fakePeaks(n)
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i / n) * levels.length)
    const b = Math.max(a + 1, Math.floor(((i + 1) / n) * levels.length))
    out.push(Math.max(...levels.slice(a, b)))
  }
  const top = Math.max(...out, 0.05)
  return out.map((p) => +(p / top).toFixed(3))
}

// A soft, gently pulsing tone: the sound of the first demos, kept so work made
// from them still opens.
// `quiet` lists moments that get about a second of silence, like a speaker's pauses.
export function exampleAudio(seconds: number, seed: number, quiet: number[] = []) {
  const rate = 8000
  const n = rate * seconds
  const buf = new ArrayBuffer(44 + n * 2)
  const v = new DataView(buf)
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  str(0, 'RIFF')
  v.setUint32(4, 36 + n * 2, true)
  str(8, 'WAVEfmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, rate, true)
  v.setUint32(28, rate * 2, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  str(36, 'data')
  v.setUint32(40, n * 2, true)
  for (let i = 0; i < n; i++) {
    const t = i / rate
    const env = 0.6 + 0.4 * Math.sin(t * 0.9 + seed) * Math.sin(t * 0.23)
    const hush = quiet.some((q) => Math.abs(t - q) < 0.5) ? 0 : 1
    const s = (Math.sin(2 * Math.PI * 196 * t) * 0.5 + Math.sin(2 * Math.PI * 294 * t) * 0.3) * env * 0.12 * hush
    v.setInt16(44 + i * 2, s * 32767, true)
  }
  return new Blob([buf], { type: 'audio/wav' })
}
