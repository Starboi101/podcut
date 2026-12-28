// The Edit room's model and sound engine. Editing never changes the original
// audio: a clip is a window (srcIn..srcOut) onto a source file, placed on the
// timeline at `at`. Playback and export mix those windows with Web Audio.

import { createStore, del, get, set } from 'idb-keyval'
import { voicedDoc } from './demoVoice'
import { getAudio } from './store'
import type { Line, Version } from './types'
import { uid } from './util'

export type TrackKind = 'voice' | 'music' | 'room' | 'sfx'
export type TrackId = string

export interface Clip {
  id: string
  track: TrackId
  audioKey: string // which audio file it plays
  name: string
  srcIn: number // seconds into the source
  srcOut: number
  at: number // where it starts on the timeline
  gain: number // 0..2 (1 = as recorded)
  fadeIn: number // seconds
  fadeOut: number
  // A looping bed (music or room tone): srcIn..srcOut is the loop, played over
  // and over for `len` seconds, starting `off` seconds into the loop.
  loop?: boolean
  len?: number
  off?: number
}

export interface Track {
  id: TrackId
  name: string
  kind: TrackKind
  color: string
  soft: string
  muted: boolean
  gain: number
  duck?: boolean // music only: dips under the voices (on unless turned off)
  polish?: boolean // voices: low rumble cut, a touch of clarity, levels evened out
}

export interface EditDoc {
  episodeId: string
  fromVersion: string
  tracks: Track[]
  clips: Clip[]
  updatedAt: number
  savedAt?: number // when it was last saved as a version
  // The whole edit fades up at the start and away at the end (seconds).
  fadeIn?: number
  fadeOut?: number
}

// One colour pair per speaker, in order; music and room tone have their own.
const VOICE_COLORS: [string, string][] = [
  ['#B4441A', '#4A2416'],
  ['#5B7FA8', '#22324A'],
  ['#A0679B', '#40283D'],
  ['#C9A24A', '#4A3B1B'],
  ['#4F9A8E', '#1E3B36'],
  ['#C46B6B', '#482727'],
]
const KIND_COLORS: Record<Exclude<TrackKind, 'voice'>, [string, string]> = { music: ['#8F9C6E', '#2F3524'], room: ['#8A867D', '#2B2A27'], sfx: ['#D39B45', '#45331A'] }

export function newTrack(kind: TrackKind, name: string, existing: Track[]): Track {
  const voices = existing.filter((t) => t.kind === 'voice').length
  const [color, soft] = kind === 'voice' ? VOICE_COLORS[voices % VOICE_COLORS.length]! : KIND_COLORS[kind]
  return { id: uid(), name, kind, color, soft, muted: false, gain: kind === 'music' ? 0.7 : kind === 'room' ? 0.5 : kind === 'sfx' ? 0.8 : 1 }
}

// A sample layout (used for sketches): one host, one guest, music, room tone.
export const TRACKS: Track[] = (() => {
  const t: Track[] = []
  for (const [k, n] of [['voice', 'Host'], ['voice', 'Guest'], ['music', 'Music'], ['room', 'Room tone']] as [TrackKind, string][]) t.push(newTrack(k, n, t))
  return t
})()

// "NARRATION" or no speaker is the host; anyone else keeps their name.
export function speakerName(s: string) {
  const k = s.trim().toUpperCase()
  if (!k || k === 'NARRATION' || k === 'HOST' || k === 'NARRATOR') return 'Host'
  return k.charAt(0) + k.slice(1).toLowerCase()
}

// Older saved edits had four fixed tracks without a kind.
export function normalize(d: EditDoc): EditDoc {
  if (d.tracks.every((t) => t.kind)) return d
  return { ...d, tracks: d.tracks.map((t) => ({ ...t, kind: t.kind ?? (t.id === 'music' ? 'music' : t.id === 'room' ? 'room' : 'voice') })) }
}

export const tileLen = (c: Clip) => c.srcOut - c.srcIn
export const clipLen = (c: Clip) => (c.loop ? (c.len ?? tileLen(c)) : c.srcOut - c.srcIn)
// Where in the source a moment `x` seconds into the clip comes from.
export const srcAt = (c: Clip, x: number) => (c.loop ? c.srcIn + (((c.off ?? 0) + x) % tileLen(c)) : c.srcIn + x)
export const clipEnd = (c: Clip) => c.at + clipLen(c)
export const docLength = (d: EditDoc) => Math.max(0, ...d.clips.map(clipEnd))

// ---- Pauses --------------------------------------------------------------------

export interface Pause {
  start: number
  end: number
}

// Find the quiet gaps in a recording (at least `min` seconds long). Loudness is
// measured in 20 ms slices and compared with the recording's own quiet floor and
// speaking level, so it works for close mics and noisy rooms alike.
export function findPauses(buf: AudioBuffer, min = 0.7): Pause[] {
  const ch = buf.getChannelData(0)
  const win = Math.max(1, Math.round(buf.sampleRate * 0.02))
  const n = Math.floor(ch.length / win)
  if (n < 10) return []
  const rms = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    let sum = 0
    for (let j = i * win; j < (i + 1) * win; j += 2) sum += ch[j]! * ch[j]!
    rms[i] = Math.sqrt(sum / (win / 2))
  }
  const sorted = [...rms].sort((a, b) => a - b)
  const floor = sorted[Math.floor(n * 0.05)]!
  const speech = sorted[Math.floor(n * 0.9)]!
  if (speech <= 0) return []
  const thr = Math.max(floor * 2, floor + (speech - floor) * 0.1)
  const out: Pause[] = []
  const secs = win / buf.sampleRate
  let from = -1
  for (let i = 0; i <= n; i++) {
    const quiet = i < n && rms[i]! <= thr
    if (quiet && from < 0) from = i
    if (!quiet && from >= 0) {
      const a = from * secs
      const b = i * secs
      if (b - a >= min && a > 0.05 && i < n) out.push({ start: a, end: b }) // ignore lead-in / tail silence
      from = -1
    }
  }
  return out
}

// Where to cut: the middle of each pause, moved onto a sentence end when the
// transcript has one nearby. Very short pieces are not cut off.
export function cutPoints(pauses: Pause[], lines: Line[], duration: number, minClip = 2): number[] {
  const ends = lines.slice(0, -1).map((l) => l.end) // where one line (a sentence or turn) ends
  const cuts: number[] = []
  for (const p of pauses) {
    const mid = (p.start + p.end) / 2
    const near = ends.filter((e) => e >= p.start - 0.4 && e <= p.end + 0.4).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0]
    const at = near ?? mid
    const prev = cuts.length ? cuts[cuts.length - 1]! : 0
    if (at - prev >= minClip && duration - at >= minClip) cuts.push(at)
  }
  return cuts
}

// Start an edit from a rough cut: one track per speaker (a solo show gets one),
// then music and room tone. With `pauses`, each speaker's talk is also split at
// its pauses, so a long solo take arrives as pieces you can move or drop.
export function docFromVersion(episodeId: string, v: Version, pauses: Pause[] = []): EditDoc {
  const clips: Clip[] = []
  const tracks: Track[] = []
  const bySpeaker = new Map<string, Track>()
  const real = v.transcript.length > 0
  const lines: Line[] = real ? v.transcript : [{ start: 0, end: v.duration, speaker: '', text: '' }]
  const cuts = cutPoints(pauses, real ? v.transcript : [], v.duration)
  const cutBetween = (a: number, b: number) => cuts.some((c) => c > a + 0.05 && c < b - 0.05)
  // Pieces of one line: the line split wherever a cut falls inside it.
  const piecesOf = (l: Line) => {
    const inner = cuts.filter((c) => c > l.start + 0.05 && c < l.end - 0.05)
    const edges = [l.start, ...inner, l.end]
    return edges.slice(0, -1).map((s, i) => ({ start: s, end: edges[i + 1]! }))
  }
  for (const l of lines) {
    if (l.overlap) continue // crosstalk: the audio is already on the other voice's track
    const name = speakerName(l.speaker)
    let tr = bySpeaker.get(name)
    if (!tr) {
      tr = newTrack('voice', name, tracks)
      tracks.push(tr)
      bySpeaker.set(name, tr)
    }
    for (const [i, p] of piecesOf(l).entries()) {
      const last = [...clips].reverse().find((c) => c.track === tr!.id)
      if (last && Math.abs(last.srcOut - p.start) < 0.05 && !cutBetween(last.srcIn, p.end)) {
        last.srcOut = p.end
        if (i === 0) last.name += ' ' + l.text
      } else clips.push({ id: uid(), track: tr.id, audioKey: v.audioKey, name: real ? (i === 0 ? l.text : '… ' + l.text) : '', srcIn: p.start, srcOut: p.end, at: p.start, gain: 1, fadeIn: 0, fadeOut: 0 })
    }
  }
  // No transcript: number the pieces.
  if (!real) clips.forEach((c, i) => (c.name = clips.length > 1 ? `Part ${i + 1}` : 'Rough cut'))
  tracks.push(newTrack('music', 'Music', tracks))
  tracks.push(newTrack('room', 'Room tone', tracks))
  return { episodeId, fromVersion: v.id, tracks, clips, updatedAt: Date.now() }
}

// Decode the cut, find its pauses, and lay it out. Falls back to no pauses.
export async function startDoc(episodeId: string, v: Version): Promise<EditDoc> {
  let pauses: Pause[] = []
  try {
    pauses = findPauses(await bufferFor(v.audioKey))
  } catch {
    /* keep going without pauses */
  }
  return docFromVersion(episodeId, v, pauses)
}

// ---- Saving --------------------------------------------------------------------

const edits = createStore('podcut-edits', 'edits')
export const loadDoc = async (episodeId: string) => {
  const d = await get<EditDoc>(episodeId, edits)
  return d ? voicedDoc(normalize(d)) : d
}
export const saveDoc = (d: EditDoc) => set(d.episodeId, d, edits)
export const deleteDoc = (episodeId: string) => del(episodeId, edits)

// ---- Edits (each returns a new doc, so undo is just keeping the old one) --------

export function splitAt(d: EditDoc, clipId: string, t: number): EditDoc {
  const c = d.clips.find((x) => x.id === clipId)
  if (!c || t <= c.at + 0.05 || t >= clipEnd(c) - 0.05) return d
  if (c.loop) {
    const x = t - c.at
    const a: Clip = { ...c, len: x, fadeOut: 0 }
    const b: Clip = { ...c, id: uid(), at: t, len: clipLen(c) - x, off: ((c.off ?? 0) + x) % tileLen(c), fadeIn: 0 }
    return { ...d, clips: d.clips.flatMap((y) => (y.id === clipId ? [a, b] : [y])) }
  }
  const cut = c.srcIn + (t - c.at)
  const a: Clip = { ...c, srcOut: cut, fadeOut: 0 }
  const b: Clip = { ...c, id: uid(), srcIn: cut, at: t, fadeIn: 0 }
  return { ...d, clips: d.clips.flatMap((x) => (x.id === clipId ? [a, b] : [x])) }
}

export function remove(d: EditDoc, clipId: string, ripple: boolean): EditDoc {
  const c = d.clips.find((x) => x.id === clipId)
  if (!c) return d
  const len = clipLen(c)
  return {
    ...d,
    // Ripple: everything after the gap, on every track, slides left to close it.
    clips: d.clips.filter((x) => x.id !== clipId).map((x) => (ripple && x.at >= clipEnd(c) - 0.01 ? { ...x, at: x.at - len } : x)),
  }
}

export function duplicate(d: EditDoc, clipId: string): { doc: EditDoc; id: string } {
  const c = d.clips.find((x) => x.id === clipId)
  if (!c) return { doc: d, id: clipId }
  // Place the copy right after the last clip on the same track that ends after it.
  const after = Math.max(clipEnd(c), ...d.clips.filter((x) => x.track === c.track && x.at >= c.at).map(clipEnd))
  const copy = { ...c, id: uid(), at: after }
  return { doc: { ...d, clips: [...d.clips, copy] }, id: copy.id }
}

// Cut the clip at time t and keep only the part after (start) or before (end).
export function trimTo(d: EditDoc, clipId: string, t: number, side: 'start' | 'end'): EditDoc {
  const before = new Set(d.clips.map((c) => c.id))
  const next = splitAt(d, clipId, t)
  if (next === d) return d
  const added = next.clips.find((c) => !before.has(c.id))!
  return { ...next, clips: next.clips.filter((c) => c.id !== (side === 'start' ? clipId : added.id)) }
}

// Silence the voices between a and b (for a bleep laid over the top). Clips are
// split at both edges and the middle pieces turned all the way down.
export function muteRange(d: EditDoc, a: number, b: number): EditDoc {
  const voice = new Set(d.tracks.filter((t) => t.kind === 'voice').map((t) => t.id))
  let next = d
  for (const at of [a, b]) {
    for (const c of next.clips.filter((x) => voice.has(x.track) && at > x.at + 0.02 && at < clipEnd(x) - 0.02)) next = splitAt(next, c.id, at)
  }
  return {
    ...next,
    clips: next.clips.map((c) => (voice.has(c.track) && c.at >= a - 0.02 && clipEnd(c) <= b + 0.02 ? { ...c, gain: 0, name: 'Bleeped' } : c)),
  }
}

export const updateClip = (d: EditDoc, id: string, p: Partial<Clip>): EditDoc => ({ ...d, clips: d.clips.map((c) => (c.id === id ? { ...c, ...p } : c)) })

export const updateTrack = (d: EditDoc, id: TrackId, p: Partial<Track>): EditDoc => ({ ...d, tracks: d.tracks.map((t) => (t.id === id ? { ...t, ...p } : t)) })

export const addTrack = (d: EditDoc, kind: TrackKind, name: string): EditDoc => {
  const t = newTrack(kind, name, d.tracks)
  // Speakers sit together above music and room tone.
  const at = kind === 'voice' ? d.tracks.filter((x) => x.kind === 'voice').length : d.tracks.length
  return { ...d, tracks: [...d.tracks.slice(0, at), t, ...d.tracks.slice(at)] }
}

export const removeTrack = (d: EditDoc, id: TrackId): EditDoc => ({ ...d, tracks: d.tracks.filter((t) => t.id !== id), clips: d.clips.filter((c) => c.track !== id) })

// Snap a time to nearby clip edges and the playhead.
export function snap(d: EditDoc, t: number, exceptId: string, playhead: number, tolerance: number) {
  const points = [0, playhead, ...d.clips.filter((c) => c.id !== exceptId).flatMap((c) => [c.at, clipEnd(c)])]
  let best = t
  let dist = tolerance
  for (const p of points) {
    if (Math.abs(p - t) < dist) {
      dist = Math.abs(p - t)
      best = p
    }
  }
  return { t: best, snapped: best !== t }
}

// ---- Sound -------------------------------------------------------------------------

const buffers = new Map<string, Promise<AudioBuffer>>()
let decodeCtx: AudioContext | null = null
export function bufferFor(key: string): Promise<AudioBuffer> {
  let p = buffers.get(key)
  if (!p) {
    p = (async () => {
      const blob = await getAudio(key)
      if (!blob) throw new Error('missing audio')
      decodeCtx ??= new AudioContext()
      return decodeCtx.decodeAudioData(await blob.arrayBuffer())
    })()
    buffers.set(key, p)
  }
  return p
}

// Schedule every audible clip on a context, starting from timeline time `from`.
function schedule(ctx: BaseAudioContext, d: EditDoc, bufs: Map<string, AudioBuffer>, from: number, startAt: number, out: AudioNode) {
  const sources: AudioBufferSourceNode[] = []
  // The whole edit's fade in and fade out sit on one gain everything goes through.
  const master = ctx.createGain()
  master.connect(out)
  masterFades(master.gain, d, from, startAt)
  out = master
  // Polished voices share one chain per track.
  const buses = new Map<string, AudioNode>()
  for (const tr of d.tracks) if (tr.polish && !tr.muted) buses.set(tr.id, polishChain(ctx, out))
  // Music that ducks goes through one gain per track that dips while anyone talks.
  const duckers = new Map<string, GainNode>()
  const talk = speechSpans(d)
  for (const tr of d.tracks) {
    if (tr.kind !== 'music' || tr.duck === false || tr.muted) continue
    const g = ctx.createGain()
    g.connect(out)
    duckDuring(g.gain, talk, from, startAt)
    duckers.set(tr.id, g)
  }
  for (const c of d.clips) {
    const track = d.tracks.find((t) => t.id === c.track)
    if (!track || track.muted) continue
    const buf = bufs.get(c.audioKey)
    if (!buf || clipEnd(c) <= from) continue
    const skip = Math.max(0, from - c.at)
    const when = startAt + Math.max(0, c.at - from)
    const dur = clipLen(c) - skip
    if (dur <= 0) continue
    const src = ctx.createBufferSource()
    src.buffer = buf
    const g = ctx.createGain()
    const level = c.gain * track.gain
    // Fade envelope, worked out for the part we actually play.
    const len = clipLen(c)
    const valueAt = (x: number) => {
      let v = level
      if (c.fadeIn > 0 && x < c.fadeIn) v *= x / c.fadeIn
      if (c.fadeOut > 0 && x > len - c.fadeOut) v *= Math.max(0, (len - x) / c.fadeOut)
      return v
    }
    g.gain.setValueAtTime(valueAt(skip), when)
    if (c.fadeIn > 0 && skip < c.fadeIn) g.gain.linearRampToValueAtTime(level, when + (c.fadeIn - skip))
    if (c.fadeOut > 0) {
      const fs = Math.max(skip, len - c.fadeOut)
      g.gain.setValueAtTime(valueAt(fs), when + (fs - skip))
      g.gain.linearRampToValueAtTime(0, when + (len - skip))
    }
    src.connect(g).connect(duckers.get(track.id) ?? buses.get(track.id) ?? out)
    if (c.loop) {
      src.loop = true
      src.loopStart = c.srcIn
      src.loopEnd = c.srcOut
      src.start(when, srcAt(c, skip), dur)
    } else src.start(when, c.srcIn + skip, dur)
    sources.push(src)
  }
  return sources
}

// Level of the whole edit (0..1) at timeline time x, from its fade in and out.
export function masterAt(d: EditDoc, x: number) {
  const total = docLength(d)
  let v = 1
  if (d.fadeIn && x < d.fadeIn) v = Math.min(v, Math.max(0, x / d.fadeIn))
  if (d.fadeOut && x > total - d.fadeOut) v = Math.min(v, Math.max(0, (total - x) / d.fadeOut))
  return v
}

function masterFades(p: AudioParam, d: EditDoc, from: number, startAt: number) {
  const total = docLength(d)
  const ctxT = (x: number) => startAt + (x - from)
  p.setValueAtTime(masterAt(d, from), startAt)
  if (d.fadeIn && from < d.fadeIn) p.linearRampToValueAtTime(masterAt(d, d.fadeIn), ctxT(d.fadeIn))
  if (d.fadeOut && total > from) {
    const fs = Math.max(from, total - d.fadeOut, d.fadeIn ?? 0)
    p.setValueAtTime(masterAt(d, fs), ctxT(fs))
    p.linearRampToValueAtTime(0, ctxT(total))
  }
}

// Voice polish: cut low rumble, take a little mud out, lift clarity, and even
// out loud and quiet moments, the way a radio voice is treated.
function polishChain(ctx: BaseAudioContext, out: AudioNode): AudioNode {
  const hp = ctx.createBiquadFilter()
  hp.type = 'highpass'
  hp.frequency.value = 85
  hp.Q.value = 0.7
  const mud = ctx.createBiquadFilter()
  mud.type = 'peaking'
  mud.frequency.value = 320
  mud.Q.value = 1
  mud.gain.value = -2.5
  const air = ctx.createBiquadFilter()
  air.type = 'peaking'
  air.frequency.value = 3200
  air.Q.value = 0.9
  air.gain.value = 2.5
  const comp = ctx.createDynamicsCompressor()
  comp.threshold.value = -24
  comp.knee.value = 8
  comp.ratio.value = 3
  comp.attack.value = 0.005
  comp.release.value = 0.2
  const makeup = ctx.createGain()
  makeup.gain.value = 1.35
  hp.connect(mud).connect(air).connect(comp).connect(makeup).connect(out)
  return hp
}

// Stretches of the timeline where a voice is talking (voice clips, with short
// gaps between them bridged so the music doesn't pump between sentences).
export function speechSpans(d: EditDoc, bridge = 1.2): [number, number][] {
  const voice = new Set(d.tracks.filter((t) => t.kind === 'voice' && !t.muted).map((t) => t.id))
  const spans = d.clips
    .filter((c) => voice.has(c.track))
    .map((c) => [c.at, clipEnd(c)] as [number, number])
    .sort((a, b) => a[0] - b[0])
  const out: [number, number][] = []
  for (const s of spans) {
    const last = out[out.length - 1]
    if (last && s[0] - last[1] <= bridge) last[1] = Math.max(last[1], s[1])
    else out.push([...s])
  }
  return out
}

export const DUCK_LEVEL = 0.22 // about 13 dB down while someone talks
const DUCK_DOWN = 0.35
const DUCK_UP = 0.7

// Music level (0..1 of its own level) at timeline time x.
function duckAt(talk: [number, number][], x: number) {
  let v = 1
  for (const [a, b] of talk) {
    if (x >= a - DUCK_DOWN && x < a) v = Math.min(v, 1 - (1 - DUCK_LEVEL) * ((x - (a - DUCK_DOWN)) / DUCK_DOWN))
    else if (x >= a && x <= b) v = DUCK_LEVEL
    else if (x > b && x < b + DUCK_UP) v = Math.min(v, DUCK_LEVEL + (1 - DUCK_LEVEL) * ((x - b) / DUCK_UP))
  }
  return v
}

function duckDuring(p: AudioParam, talk: [number, number][], from: number, startAt: number) {
  const ctxT = (x: number) => startAt + (x - from)
  p.setValueAtTime(duckAt(talk, from), startAt)
  for (const [a, b] of talk) {
    if (b + DUCK_UP <= from) continue
    if (a - DUCK_DOWN > from) {
      p.setValueAtTime(1, ctxT(a - DUCK_DOWN))
      p.linearRampToValueAtTime(DUCK_LEVEL, ctxT(a))
    } else if (a > from) p.linearRampToValueAtTime(DUCK_LEVEL, ctxT(a))
    if (b > from) {
      p.setValueAtTime(DUCK_LEVEL, ctxT(b))
      p.linearRampToValueAtTime(1, ctxT(b + DUCK_UP))
    } else p.linearRampToValueAtTime(1, ctxT(b + DUCK_UP))
  }
}

async function loadAll(d: EditDoc) {
  const bufs = new Map<string, AudioBuffer>()
  for (const key of new Set(d.clips.map((c) => c.audioKey))) bufs.set(key, await bufferFor(key))
  return bufs
}

export class Engine {
  ctx: AudioContext | null = null
  sources: AudioBufferSourceNode[] = []
  started = 0 // ctx time when timeline position `from` began
  from = 0
  playing = false

  async play(d: EditDoc, from: number) {
    this.stop()
    this.ctx ??= new AudioContext()
    await this.ctx.resume()
    const bufs = await loadAll(d)
    this.from = from
    this.started = this.ctx.currentTime + 0.05
    this.sources = schedule(this.ctx, d, bufs, from, this.started, this.ctx.destination)
    this.playing = true
  }
  time() {
    if (!this.playing || !this.ctx) return this.from
    return this.from + Math.max(0, this.ctx.currentTime - this.started)
  }
  stop() {
    const t = this.time()
    for (const s of this.sources) {
      try {
        s.stop()
      } catch {
        /* not started */
      }
    }
    this.sources = []
    this.playing = false
    this.from = t
    return t
  }
}

// Mix the whole edit down to one stereo recording.
export async function mixDown(d: EditDoc, rate = 44100): Promise<AudioBuffer> {
  const bufs = await loadAll(d)
  const duration = docLength(d)
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil(duration * rate)), rate)
  schedule(ctx, d, bufs, 0, 0, ctx.destination)
  return ctx.startRendering()
}

// Mix the whole edit into a WAV file.
export async function exportWav(d: EditDoc): Promise<{ blob: Blob; duration: number }> {
  const out = await mixDown(d)
  return { blob: toWav(out), duration: docLength(d) }
}

export function toWav(b: AudioBuffer) {
  const ch = b.numberOfChannels
  const n = b.length
  const buf = new ArrayBuffer(44 + n * ch * 2)
  const v = new DataView(buf)
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  str(0, 'RIFF')
  v.setUint32(4, 36 + n * ch * 2, true)
  str(8, 'WAVEfmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, ch, true)
  v.setUint32(24, b.sampleRate, true)
  v.setUint32(28, b.sampleRate * ch * 2, true)
  v.setUint16(32, ch * 2, true)
  v.setUint16(34, 16, true)
  str(36, 'data')
  v.setUint32(40, n * ch * 2, true)
  const data = Array.from({ length: ch }, (_, i) => b.getChannelData(i))
  let o = 44
  for (let i = 0; i < n; i++)
    for (let c = 0; c < ch; c++) {
      const s = Math.max(-1, Math.min(1, data[c]![i]!))
      v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true)
      o += 2
    }
  return new Blob([buf], { type: 'audio/wav' })
}

// The transcript of the edit: each clip keeps the words it covers, re-timed.
export function editTranscript(d: EditDoc, sources: Version[]): Line[] {
  const lines: Line[] = []
  const voice = new Set(d.tracks.filter((t) => t.kind === 'voice').map((t) => t.id))
  for (const c of d.clips) {
    if (!voice.has(c.track) || c.loop) continue
    const v = sources.find((x) => x.audioKey === c.audioKey)
    if (!v) continue
    for (const l of v.transcript) {
      const s = Math.max(l.start, c.srcIn)
      const e = Math.min(l.end, c.srcOut)
      if (e - s < (l.end - l.start) * 0.5) continue
      const shift = c.at - c.srcIn
      const words = l.words?.filter((w) => w.s >= c.srcIn - 0.05 && w.e <= c.srcOut + 0.05).map((w) => ({ ...w, s: w.s + shift, e: w.e + shift }))
      lines.push({ start: s + shift, end: e + shift, speaker: l.speaker, text: words?.length ? words.map((w) => w.w).join(' ') : l.text, ...(words?.length ? { words } : {}) })
    }
  }
  return lines.sort((a, b) => a.start - b.start)
}

// ---- Keeping a saved edit in step with transcript fixes ------------------------

function voiceTrack(d: EditDoc, name: string): { doc: EditDoc; id: string } {
  const hit = d.tracks.find((t) => t.kind === 'voice' && t.name === name)
  if (hit) return { doc: d, id: hit.id }
  const t = newTrack('voice', name, d.tracks)
  const firstOther = d.tracks.findIndex((x) => x.kind !== 'voice')
  const tracks = [...d.tracks]
  tracks.splice(firstOther < 0 ? tracks.length : firstOther, 0, t)
  return { doc: { ...d, tracks }, id: t.id }
}

// A line (start..end of the cut with `audioKey`) was given to another speaker:
// move the edit's clips for that stretch onto the new speaker's track.
export async function moveLineSpeaker(episodeId: string, audioKey: string, start: number, end: number, from: string, to: string) {
  let d = await loadDoc(episodeId)
  if (!d) return
  const fromName = speakerName(from)
  const toName = speakerName(to)
  if (fromName === toName) return
  const fromIds = new Set(d.tracks.filter((t) => t.kind === 'voice' && t.name === fromName).map((t) => t.id))
  const overlaps = (c: Clip) => c.audioKey === audioKey && fromIds.has(c.track) && Math.min(c.srcOut, end) - Math.max(c.srcIn, start) > 0.05
  // Cut clips that run past the line, so only the line's own stretch moves.
  for (const c of d.clips.filter(overlaps)) {
    for (const src of [start, end]) {
      const piece = d.clips.find((x) => x.audioKey === audioKey && x.track === c.track && src > x.srcIn + 0.05 && src < x.srcOut - 0.05)
      if (piece) d = splitAt(d, piece.id, piece.at + (src - piece.srcIn))
    }
  }
  const hits = d.clips.filter((c) => overlaps(c) && c.srcIn >= start - 0.06 && c.srcOut <= end + 0.06)
  if (!hits.length) return
  const { doc, id } = voiceTrack(d, toName)
  const moved = new Set(hits.map((c) => c.id))
  await saveDoc({ ...doc, clips: doc.clips.map((c) => (moved.has(c.id) ? { ...c, track: id } : c)), updatedAt: Date.now() })
}

// Voices were renamed: rename their tracks in the saved edit too.
export async function renameSpeakerTracks(episodeId: string, names: Map<string, string>) {
  const d = await loadDoc(episodeId)
  if (!d) return
  const by = new Map([...names].map(([a, b]) => [speakerName(a), speakerName(b)]))
  if (![...by].some(([a, b]) => a !== b)) return
  const taken = new Set(d.tracks.map((t) => t.name))
  await saveDoc({
    ...d,
    tracks: d.tracks.map((t) => (t.kind === 'voice' && by.has(t.name) && (by.get(t.name) === t.name || !taken.has(by.get(t.name)!) || by.has(by.get(t.name)!)) ? { ...t, name: by.get(t.name)! } : t)),
    updatedAt: Date.now(),
  })
}

// ---- Editing by the words ------------------------------------------------------

// One word of the edit, placed on the edit's timeline. `guess` marks words whose
// times were spread evenly over their line (a pasted transcript has no word times).
export interface EditWord {
  w: string
  s: number
  e: number
  speaker: string
  line: number // index of its line, to lay the words out in paragraphs
  guess?: boolean
}

export function editWords(d: EditDoc, sources: Version[]): EditWord[] {
  const out: EditWord[] = []
  editTranscript(d, sources).forEach((l, li) => {
    if (l.words?.length) for (const w of l.words) out.push({ w: w.w, s: w.s, e: w.e, speaker: l.speaker, line: li })
    else {
      const parts = l.text.split(/\s+/).filter(Boolean)
      const step = (l.end - l.start) / Math.max(1, parts.length)
      parts.forEach((w, i) => out.push({ w, s: l.start + i * step, e: l.start + (i + 1) * step, speaker: l.speaker, line: li, guess: true }))
    }
  })
  return out.sort((a, b) => a.s - b.s)
}

const SEAM = 0.012 // a tiny fade at every word cut, so it never clicks

// Take the stretch a..b out of the whole edit and close the gap. Voices are cut
// out; music and room tone just get shorter, so a bed keeps playing smoothly
// across the cut instead of jumping.
export function cutRange(d: EditDoc, a: number, b: number): EditDoc {
  const len = b - a
  if (len <= 0.01) return d
  const kind = new Map(d.tracks.map((t) => [t.id, t.kind]))
  const clips: Clip[] = []
  for (const c of d.clips) {
    const end = clipEnd(c)
    if (end <= a) clips.push(c)
    else if (c.at >= b) clips.push({ ...c, at: c.at - len })
    else if (kind.get(c.track) === 'music' || kind.get(c.track) === 'room') {
      const overlap = Math.min(end, b) - Math.max(c.at, a)
      const left = clipLen(c) - overlap
      if (left < 0.1) continue
      const at = Math.min(c.at, a)
      clips.push(c.loop ? { ...c, at, len: left } : { ...c, at, srcOut: c.srcOut - overlap, fadeOut: Math.min(c.fadeOut, left / 2) })
    } else {
      if (a - c.at > 0.02) clips.push({ ...c, srcOut: c.srcIn + (a - c.at), fadeOut: SEAM })
      if (end - b > 0.02) clips.push({ ...c, id: a - c.at > 0.02 ? uid() : c.id, srcIn: c.srcIn + (b - c.at), at: a, fadeIn: SEAM })
    }
  }
  return { ...d, clips }
}

// The stretch to remove for words i..j: from the first word's start up to the
// next word's start, so the pause before the cut stays and no double gap is left.
export function wordSpan(words: EditWord[], i: number, j: number): [number, number] {
  const first = words[i]!
  const last = words[j]!
  const prev = words[i - 1]
  const next = words[j + 1]
  const a = Math.max(prev ? prev.e : 0, first.s - 0.03)
  const b = next && next.s - last.e < 1.5 ? next.s - 0.03 : last.e + 0.08
  return [a, Math.max(a, b)]
}

// Shorten every silence between words longer than `over` seconds down to `to`.
export function tightenPauses(d: EditDoc, words: EditWord[], over = 1.2, to = 0.6): { doc: EditDoc; count: number; saved: number } {
  const gaps: [number, number][] = []
  for (let i = 1; i < words.length; i++) {
    const g = words[i]!.s - words[i - 1]!.e
    if (g > over) {
      const mid = (words[i - 1]!.e + words[i]!.s) / 2
      gaps.push([mid - (g - to) / 2, mid + (g - to) / 2])
    }
  }
  let doc = d
  for (const [a, b] of gaps.reverse()) doc = cutRange(doc, a, b) // from the end, so earlier times stay put
  return { doc, count: gaps.length, saved: gaps.reduce((n, [a, b]) => n + (b - a), 0) }
}
