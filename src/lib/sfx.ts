// Sound effects for the Edit room. Like the music beds, every effect is made
// right here on the phone from plain synth parts, so they are yours to use
// anywhere with nothing to license. Each is rendered once, saved as audio, and
// then reused like any other clip.

import { toWav } from './edit'
import { getAudio, putAudio } from './store'

export interface Sfx {
  id: string
  name: string
  sub: string
  len: number // seconds
  shape: number[] // a small fixed picture for the list
}

export const SFX: Sfx[] = [
  { id: 'whoosh', name: 'Whoosh', sub: 'Pass-by', len: 1.3, shape: [1, 2, 4, 6, 7, 6, 4, 2, 1] },
  { id: 'riser', name: 'Riser', sub: 'Builds up', len: 3, shape: [1, 1, 2, 2, 3, 4, 5, 6, 7] },
  { id: 'boom', name: 'Boom', sub: 'Low hit', len: 2.4, shape: [7, 6, 5, 4, 3, 2, 2, 1, 1] },
  { id: 'swell', name: 'Swell', sub: 'Reverse', len: 2.6, shape: [1, 1, 2, 3, 4, 5, 7, 7, 1] },
  { id: 'chime', name: 'Chime', sub: 'Soft bells', len: 2.8, shape: [5, 7, 6, 5, 4, 3, 2, 2, 1] },
  { id: 'ding', name: 'Ding', sub: 'One bell', len: 1.6, shape: [7, 5, 4, 3, 2, 2, 1, 1, 1] },
  { id: 'pop', name: 'Pop', sub: 'Bubble', len: 0.3, shape: [1, 7, 3, 1, 1, 1, 1, 1, 1] },
  { id: 'click', name: 'Click', sub: 'Switch', len: 0.2, shape: [1, 6, 1, 1, 4, 1, 1, 1, 1] },
  { id: 'radio', name: 'Tune in', sub: 'Radio dial', len: 1.4, shape: [3, 4, 3, 5, 4, 3, 5, 2, 1] },
  { id: 'tape', name: 'Tape stop', sub: 'Slows down', len: 1, shape: [6, 6, 5, 5, 4, 3, 2, 1, 1] },
]

const RATE = 44100

// Seeded noise, so an effect sounds the same every time it is made.
function noise(ctx: BaseAudioContext, secs: number, seed = 5) {
  const n = Math.max(1, Math.floor(secs * ctx.sampleRate))
  const b = ctx.createBuffer(1, n, ctx.sampleRate)
  const ch = b.getChannelData(0)
  let s = seed
  for (let i = 0; i < n; i++) ch[i] = ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1
  const src = ctx.createBufferSource()
  src.buffer = b
  return src
}

function verb(ctx: BaseAudioContext, secs = 2.4) {
  const n = Math.floor(secs * ctx.sampleRate)
  const ir = ctx.createBuffer(2, n, ctx.sampleRate)
  let s = 9
  for (let c = 0; c < 2; c++) {
    const ch = ir.getChannelData(c)
    for (let i = 0; i < n; i++) ch[i] = (((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1) * Math.pow(1 - i / n, 3)
  }
  const conv = ctx.createConvolver()
  conv.buffer = ir
  return conv
}

// A bell: a few sine partials at the bell's uneven ratios, each fading at its own pace.
function bell(ctx: BaseAudioContext, out: AudioNode, f: number, at: number, level: number, decay: number) {
  for (const [ratio, amp, dec] of [
    [1, 1, 1],
    [2.76, 0.45, 0.55],
    [5.4, 0.25, 0.32],
    [8.93, 0.12, 0.2],
  ] as const) {
    const o = ctx.createOscillator()
    o.frequency.value = f * ratio
    const g = ctx.createGain()
    g.gain.setValueAtTime(0, at)
    g.gain.linearRampToValueAtTime(level * amp, at + 0.004)
    g.gain.exponentialRampToValueAtTime(0.0001, at + decay * dec)
    o.connect(g).connect(out)
    o.start(at)
    o.stop(at + decay * dec + 0.05)
  }
}

function env(p: AudioParam, points: [number, number][]) {
  p.setValueAtTime(points[0]![1], points[0]![0])
  for (const [t, v] of points.slice(1)) p.linearRampToValueAtTime(v, t)
}

// Draw one effect onto a context. `out` already has a little room on it.
function play(id: string, ctx: BaseAudioContext, out: AudioNode, dry: AudioNode) {
  if (id === 'whoosh' || id === 'riser') {
    const len = id === 'whoosh' ? 1.3 : 3
    const n = noise(ctx, len)
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.Q.value = id === 'whoosh' ? 1.4 : 2.5
    const g = ctx.createGain()
    const p = ctx.createStereoPanner()
    if (id === 'whoosh') {
      env(bp.frequency, [
        [0, 300],
        [0.65, 2400],
        [1.3, 500],
      ])
      env(g.gain, [
        [0, 0],
        [0.6, 0.9],
        [1.3, 0],
      ])
      env(p.pan, [
        [0, -0.8],
        [1.3, 0.8],
      ])
    } else {
      bp.frequency.setValueAtTime(200, 0)
      bp.frequency.exponentialRampToValueAtTime(6000, 2.9)
      env(g.gain, [
        [0, 0],
        [2.85, 0.8],
        [3, 0],
      ])
      // A rising tone under the noise.
      const o = ctx.createOscillator()
      o.type = 'sawtooth'
      o.frequency.setValueAtTime(110, 0)
      o.frequency.exponentialRampToValueAtTime(880, 2.9)
      const lp = ctx.createBiquadFilter()
      lp.frequency.value = 1800
      const og = ctx.createGain()
      env(og.gain, [
        [0, 0],
        [2.85, 0.12],
        [3, 0],
      ])
      o.connect(lp).connect(og).connect(out)
      o.start(0)
      o.stop(3)
    }
    n.connect(bp).connect(g).connect(p).connect(out)
    n.start(0)
    return
  }
  if (id === 'boom') {
    const o = ctx.createOscillator()
    o.frequency.setValueAtTime(140, 0)
    o.frequency.exponentialRampToValueAtTime(38, 0.6)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0, 0)
    g.gain.linearRampToValueAtTime(1, 0.006)
    g.gain.exponentialRampToValueAtTime(0.0001, 2.2)
    o.connect(g).connect(out)
    o.start(0)
    o.stop(2.3)
    const n = noise(ctx, 0.4)
    const lp = ctx.createBiquadFilter()
    lp.frequency.value = 900
    const ng = ctx.createGain()
    ng.gain.setValueAtTime(0.7, 0)
    ng.gain.exponentialRampToValueAtTime(0.0001, 0.35)
    n.connect(lp).connect(ng).connect(out)
    n.start(0)
    return
  }
  if (id === 'chime') {
    ;[76, 79, 83, 88].forEach((m, i) => bell(ctx, out, 440 * Math.pow(2, (m - 69) / 12), 0.12 * i, 0.22, 2.6))
    return
  }
  if (id === 'ding') {
    bell(ctx, out, 1046.5, 0, 0.45, 1.5)
    return
  }
  if (id === 'pop') {
    const o = ctx.createOscillator()
    o.frequency.setValueAtTime(900, 0)
    o.frequency.exponentialRampToValueAtTime(160, 0.07)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0, 0)
    g.gain.linearRampToValueAtTime(0.9, 0.003)
    g.gain.exponentialRampToValueAtTime(0.0001, 0.12)
    o.connect(g).connect(dry)
    o.start(0)
    o.stop(0.15)
    return
  }
  if (id === 'click') {
    for (const [at, f, lvl] of [
      [0, 3200, 0.9],
      [0.075, 2200, 0.55],
    ] as const) {
      const n = noise(ctx, 0.02, 13 + at * 100)
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = f
      bp.Q.value = 6
      const g = ctx.createGain()
      g.gain.setValueAtTime(lvl * 2.5, at)
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.018)
      n.connect(bp).connect(g).connect(dry)
      n.start(at)
    }
    return
  }
  if (id === 'radio') {
    const n = noise(ctx, 1.4)
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.value = 2000
    bp.Q.value = 0.6
    const g = ctx.createGain()
    env(g.gain, [
      [0, 0],
      [0.05, 0.35],
      [0.9, 0.3],
      [1.4, 0],
    ])
    n.connect(bp).connect(g).connect(dry)
    n.start(0)
    // The whistle of a dial sweeping past stations.
    const o = ctx.createOscillator()
    env(o.frequency, [
      [0, 1800],
      [0.35, 600],
      [0.6, 2600],
      [1, 900],
      [1.4, 1400],
    ])
    const og = ctx.createGain()
    env(og.gain, [
      [0, 0],
      [0.1, 0.08],
      [1.2, 0.06],
      [1.4, 0],
    ])
    o.connect(og).connect(dry)
    o.start(0)
    o.stop(1.4)
    return
  }
  if (id === 'tape') {
    // A short chord whose pitch sinks to nothing, like a tape machine stopping.
    for (const m of [57, 64, 69]) {
      const o = ctx.createOscillator()
      o.type = 'sawtooth'
      const f = 440 * Math.pow(2, (m - 69) / 12)
      o.frequency.setValueAtTime(f, 0)
      o.frequency.setValueAtTime(f, 0.15)
      o.frequency.exponentialRampToValueAtTime(f / 8, 0.95)
      const lp = ctx.createBiquadFilter()
      lp.frequency.setValueAtTime(2000, 0)
      lp.frequency.exponentialRampToValueAtTime(200, 0.95)
      const g = ctx.createGain()
      env(g.gain, [
        [0, 0],
        [0.02, 0.12],
        [0.7, 0.1],
        [1, 0],
      ])
      o.connect(lp).connect(g).connect(dry)
      o.start(0)
      o.stop(1)
    }
    return
  }
  // swell: drawn forwards here, turned round after rendering.
  for (const m of [57, 64, 69, 73]) {
    const o = ctx.createOscillator()
    o.type = 'triangle'
    o.frequency.value = 440 * Math.pow(2, (m - 69) / 12)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0, 0)
    g.gain.linearRampToValueAtTime(0.16, 0.01)
    g.gain.exponentialRampToValueAtTime(0.0001, 1.2)
    o.connect(g).connect(out)
    o.start(0)
    o.stop(1.3)
  }
}

export async function renderSfx(id: string): Promise<AudioBuffer> {
  const fx = SFX.find((x) => x.id === id)
  const len = fx?.len ?? 1
  const ctx = new OfflineAudioContext(2, Math.ceil(len * RATE), RATE)
  const out = ctx.createGain()
  const wet = ctx.createGain()
  wet.gain.value = id === 'swell' ? 0.9 : 0.22
  out.connect(ctx.destination)
  out.connect(verb(ctx, id === 'swell' ? 2.6 : 1.6)).connect(wet).connect(ctx.destination)
  play(id, ctx, out, ctx.destination)
  const buf = await ctx.startRendering()
  if (id === 'swell') for (let c = 0; c < 2; c++) buf.getChannelData(c).reverse()
  // Peak at a modest, even level, with a tiny fade at each end so it never clicks.
  let peak = 0
  for (let c = 0; c < 2; c++) for (const x of buf.getChannelData(c)) peak = Math.max(peak, Math.abs(x))
  const k = peak > 0 ? 0.7 / peak : 1
  const edge = Math.floor(RATE * 0.004)
  for (let c = 0; c < 2; c++) {
    const ch = buf.getChannelData(c)
    for (let i = 0; i < ch.length; i++) ch[i] = ch[i]! * k * Math.min(1, i / edge, (ch.length - 1 - i) / edge)
  }
  return buf
}

// A steady 1 kHz bleep, one second long. A whole number of cycles fits, so it
// loops for as long as the words it covers.
function renderBleep(): AudioBuffer {
  const b = new AudioBuffer({ length: RATE, numberOfChannels: 1, sampleRate: RATE })
  const ch = b.getChannelData(0)
  for (let i = 0; i < RATE; i++) ch[i] = 0.32 * Math.sin((2 * Math.PI * 1000 * i) / RATE)
  return b
}

// An effect saved as audio once, then reused.
export async function sfxAudio(id: string): Promise<{ key: string; duration: number }> {
  const memo = localStorage.getItem('podcut.sfx.' + id)
  if (memo) {
    const [key, dur] = memo.split('|')
    if (key && (await getAudio(key))) return { key, duration: Number(dur) }
  }
  const buf = id === 'bleep' ? renderBleep() : await renderSfx(id)
  const key = await putAudio(toWav(buf))
  localStorage.setItem('podcut.sfx.' + id, `${key}|${buf.duration}`)
  return { key, duration: buf.duration }
}
