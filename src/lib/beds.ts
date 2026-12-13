// Music beds and room tone. Beds are made right here on the phone (simple calm
// synth loops), so they are yours to use anywhere with nothing to license.
// Every bed and room tone is a seamless loop: the Edit room plays it on repeat
// under the whole edit.

import { bufferFor, findPauses, toWav } from './edit'
import { putAudio, getAudio } from './store'

export interface Bed {
  id: string
  name: string
  sub: string
  bars: number[] // a small fixed picture for the list
}

export const BEDS: Bed[] = [
  { id: 'pad', name: 'Soft pad', sub: 'Warm, slow', bars: [3, 5, 6, 6, 5, 4, 5, 6, 6, 5, 3, 4] },
  { id: 'pulse', name: 'Slow pulse', sub: 'Steady', bars: [2, 6, 2, 5, 2, 6, 2, 4, 2, 6, 2, 5] },
  { id: 'drone', name: 'Night drone', sub: 'Low, dark', bars: [4, 4, 5, 5, 5, 4, 4, 4, 5, 5, 4, 4] },
  { id: 'keys', name: 'Felt keys', sub: 'Sparse', bars: [6, 2, 1, 4, 1, 1, 5, 2, 1, 3, 1, 1] },
]

const RATE = 44100
const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12)

// A soft room reverb from decaying noise, generated (same every time).
function reverb(ctx: BaseAudioContext, secs = 3.2) {
  const n = Math.floor(secs * ctx.sampleRate)
  const ir = ctx.createBuffer(2, n, ctx.sampleRate)
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1
  for (let c = 0; c < 2; c++) {
    const ch = ir.getChannelData(c)
    for (let i = 0; i < n; i++) ch[i] = rnd() * Math.pow(1 - i / n, 3.2)
  }
  const conv = ctx.createConvolver()
  conv.buffer = ir
  return conv
}

// Play one soft voice of a chord or a note.
function tone(ctx: BaseAudioContext, out: AudioNode, o: { midi: number; at: number; dur: number; type: OscillatorType; level: number; attack: number; release: number; cutoff?: number; detune?: number; pan?: number }) {
  const g = ctx.createGain()
  const f = ctx.createBiquadFilter()
  f.type = 'lowpass'
  f.frequency.value = o.cutoff ?? 1800
  f.Q.value = 0.3
  const p = ctx.createStereoPanner()
  p.pan.value = o.pan ?? 0
  g.connect(f).connect(p).connect(out)
  for (const det of o.detune ? [-o.detune, o.detune] : [0]) {
    const osc = ctx.createOscillator()
    osc.type = o.type
    osc.frequency.value = mtof(o.midi)
    osc.detune.value = det
    osc.connect(g)
    osc.start(o.at)
    osc.stop(o.at + o.dur + o.release + 0.05)
  }
  g.gain.setValueAtTime(0, o.at)
  g.gain.linearRampToValueAtTime(o.level, o.at + o.attack)
  g.gain.setValueAtTime(o.level, o.at + o.dur)
  g.gain.exponentialRampToValueAtTime(0.0001, o.at + o.dur + o.release)
}

// The notes of one loop, `period` seconds long, starting at `t0`.
function score(id: string, ctx: BaseAudioContext, out: AudioNode, t0: number) {
  if (id === 'pad') {
    const chords = [
      [48, 55, 59, 64],
      [45, 52, 57, 60],
      [41, 48, 52, 57],
      [43, 50, 55, 59],
    ]
    chords.forEach((ch, i) => ch.forEach((m, k) => tone(ctx, out, { midi: m, at: t0 + i * 8, dur: 7, type: 'sawtooth', level: 0.035, attack: 2.2, release: 3, cutoff: 900, detune: 7, pan: (k - 1.5) * 0.3 })))
    return 32
  }
  if (id === 'pulse') {
    const beat = 60 / 84
    const notes = [60, 67, 64, 67, 57, 64, 60, 64, 53, 60, 57, 60, 55, 62, 59, 62]
    for (let bar = 0; bar < 4; bar++) {
      for (let i = 0; i < 8; i++) {
        const m = notes[(bar * 4 + (i % 4)) % notes.length]!
        tone(ctx, out, { midi: m + 12, at: t0 + (bar * 8 + i) * beat, dur: 0.05, type: 'triangle', level: 0.06, attack: 0.01, release: 0.9, cutoff: 2600, pan: i % 2 ? 0.25 : -0.25 })
      }
      tone(ctx, out, { midi: [36, 33, 29, 31][bar]!, at: t0 + bar * 8 * beat, dur: 8 * beat - 0.4, type: 'sine', level: 0.09, attack: 0.6, release: 0.4 })
    }
    return 32 * beat
  }
  if (id === 'drone') {
    for (const [m, lvl] of [
      [36, 0.08],
      [43, 0.05],
      [48, 0.03],
    ] as const) {
      tone(ctx, out, { midi: m, at: t0, dur: 15, type: 'sawtooth', level: lvl, attack: 4, release: 4, cutoff: 380, detune: 5 })
      tone(ctx, out, { midi: m, at: t0 + 12, dur: 11, type: 'sawtooth', level: lvl, attack: 4, release: 4, cutoff: 300, detune: 9 })
    }
    return 24
  }
  // keys: a fixed sparse melody in a pentatonic scale
  const seq: [number, number][] = [
    [0, 72],
    [1.5, 67],
    [3, 69],
    [6, 64],
    [8, 72],
    [9, 74],
    [12, 67],
    [14.5, 69],
    [16, 60],
    [18, 64],
    [21, 62],
    [24, 72],
    [26, 76],
    [27.5, 74],
    [30, 67],
  ]
  for (const [at, m] of seq) {
    tone(ctx, out, { midi: m, at: t0 + at, dur: 0.08, type: 'sine', level: 0.12, attack: 0.008, release: 2.6, cutoff: 3000, pan: (m - 68) / 14 })
    tone(ctx, out, { midi: m + 12, at: t0 + at, dur: 0.04, type: 'sine', level: 0.025, attack: 0.005, release: 1.2, cutoff: 3000 })
  }
  for (const [at, m] of [
    [0, 48],
    [8, 45],
    [16, 41],
    [24, 43],
  ] as const)
    tone(ctx, out, { midi: m, at: t0 + at, dur: 6, type: 'sine', level: 0.05, attack: 1.5, release: 2 })
  return 32
}

// Render two loops and keep the second: it already carries the first loop's
// tails, exactly as it will when played on repeat, so the seam is invisible.
export async function renderBed(id: string): Promise<AudioBuffer> {
  const probe = new OfflineAudioContext(2, RATE, RATE)
  const period = score(id, probe, probe.destination, 0)
  const n = Math.ceil(period * RATE)
  const ctx = new OfflineAudioContext(2, n * 2, RATE)
  const bus = ctx.createGain()
  const wet = ctx.createGain()
  wet.gain.value = 0.45
  const rv = reverb(ctx)
  bus.connect(ctx.destination)
  bus.connect(rv).connect(wet).connect(ctx.destination)
  score(id, ctx, bus, 0)
  score(id, ctx, bus, period)
  const full = await ctx.startRendering()
  const out = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: RATE })
  for (let c = 0; c < 2; c++) out.copyToChannel(full.getChannelData(c).subarray(n, 2 * n), c)
  // Bring it to a steady, modest level.
  let peak = 0
  for (let c = 0; c < 2; c++) for (const x of out.getChannelData(c)) peak = Math.max(peak, Math.abs(x))
  if (peak > 0) for (let c = 0; c < 2; c++) {
    const ch = out.getChannelData(c)
    for (let i = 0; i < n; i++) ch[i] = ch[i]! * (0.5 / peak)
  }
  return out
}

// A bed saved as audio once, then reused.
export async function bedAudio(id: string): Promise<{ key: string; duration: number }> {
  const memo = localStorage.getItem('podcut.bed.' + id)
  if (memo) {
    const [key, dur] = memo.split('|')
    if (key && (await getAudio(key))) return { key, duration: Number(dur) }
  }
  const buf = await renderBed(id)
  const key = await putAudio(toWav(buf))
  localStorage.setItem('podcut.bed.' + id, `${key}|${buf.duration}`)
  return { key, duration: buf.duration }
}

// ---- Room tone --------------------------------------------------------------------

// Build a loop of a room's own quiet. Short grains of a real pause are laid
// over each other with soft windows, wrapping round at the end, so it loops
// without a seam and doesn't repeat in an obvious way.
function grainLoop(src: Float32Array[], rate: number, secs = 8): AudioBuffer {
  const n = Math.floor(secs * rate)
  const len = src[0]!.length
  const G = Math.max(256, Math.min(len, Math.floor(rate * 0.8)) & ~1)
  const hop = G / 2
  const out = new AudioBuffer({ length: n, numberOfChannels: src.length, sampleRate: rate })
  let seed = 11
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const win = new Float32Array(G)
  for (let i = 0; i < G; i++) win[i] = Math.sin((Math.PI * i) / G) ** 2 // Hann: halves overlap to a steady level
  for (let at = 0; at < n; at += hop) {
    const from = Math.floor(rnd() * Math.max(1, len - G))
    for (let c = 0; c < src.length; c++) {
      const s = src[c]!
      const o = out.getChannelData(c)
      for (let i = 0; i < G; i++) o[(at + i) % n] = o[(at + i) % n]! + s[from + i]! * win[i]!
    }
  }
  return out
}

// Soft brown noise, for when there's no quiet moment to learn the room from.
function quietRoom(rate: number, secs = 8): AudioBuffer {
  const n = Math.floor(secs * rate)
  const src = new Float32Array(n + rate)
  let last = 0
  let seed = 3
  for (let i = 0; i < src.length; i++) {
    seed = (seed * 16807) % 2147483647
    last = (last + 0.02 * ((seed / 2147483647) * 2 - 1)) / 1.02
    src[i] = last * 0.012
  }
  return grainLoop([src], rate, secs)
}

// Room tone from the recording itself: find its longest quiet moment and loop
// it. Returns how it was made, for the message on screen.
export async function roomToneFrom(audioKey: string | null): Promise<{ key: string; duration: number; real: boolean }> {
  if (audioKey) {
    try {
      const buf = await bufferFor(audioKey)
      const p = findPauses(buf, 0.5).sort((a, b) => b.end - b.start - (a.end - a.start))[0]
      if (p) {
        const a = Math.floor((p.start + 0.08) * buf.sampleRate)
        const b = Math.floor((p.end - 0.08) * buf.sampleRate)
        if (b - a > buf.sampleRate * 0.3) {
          const chans = Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, c) => buf.getChannelData(c).slice(a, b))
          const loop = grainLoop(chans, buf.sampleRate)
          return { key: await putAudio(toWav(loop)), duration: loop.duration, real: true }
        }
      }
    } catch {
      /* fall through to a quiet room */
    }
  }
  const loop = quietRoom(RATE)
  return { key: await putAudio(toWav(loop)), duration: loop.duration, real: false }
}

// Peaks for drawing any audio the app has (beds, room tone, added files).
export async function peaksOf(key: string, bars = 200): Promise<{ peaks: number[]; duration: number }> {
  const buf = await bufferFor(key)
  const ch = buf.getChannelData(0)
  const step = Math.max(1, Math.floor(ch.length / bars))
  const peaks: number[] = []
  for (let i = 0; i < bars; i++) {
    let m = 0
    for (let j = i * step; j < Math.min(ch.length, (i + 1) * step); j += 8) m = Math.max(m, Math.abs(ch[j]!))
    peaks.push(m)
  }
  const top = Math.max(...peaks, 0.01)
  return { peaks: peaks.map((x) => x / top), duration: buf.duration }
}
