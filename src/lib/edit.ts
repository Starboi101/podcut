// The Edit room's model and sound engine. Editing never changes the original
// audio: a clip is a window (srcIn..srcOut) onto a source file, placed on the
// timeline at `at`. Playback and export mix those windows with Web Audio.

import { get, set } from 'idb-keyval'
import { createStore } from 'idb-keyval'
import { getAudio } from './store'
import type { Line, Version } from './types'
import { uid } from './util'

export type TrackKind = 'voice' | 'music' | 'room'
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
}

export interface Track {
  id: TrackId
  name: string
  kind: TrackKind
  color: string
  soft: string
  muted: boolean
  gain: number
}

export interface EditDoc {
  episodeId: string
  fromVersion: string
  tracks: Track[]
  clips: Clip[]
  updatedAt: number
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
const KIND_COLORS: Record<Exclude<TrackKind, 'voice'>, [string, string]> = { music: ['#8F9C6E', '#2F3524'], room: ['#8A867D', '#2B2A27'] }

export function newTrack(kind: TrackKind, name: string, existing: Track[]): Track {
  const voices = existing.filter((t) => t.kind === 'voice').length
  const [color, soft] = kind === 'voice' ? VOICE_COLORS[voices % VOICE_COLORS.length]! : KIND_COLORS[kind]
  return { id: uid(), name, kind, color, soft, muted: false, gain: kind === 'music' ? 0.7 : kind === 'room' ? 0.5 : 1 }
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

export const clipLen = (c: Clip) => c.srcOut - c.srcIn
export const clipEnd = (c: Clip) => c.at + clipLen(c)
export const docLength = (d: EditDoc) => Math.max(0, ...d.clips.map(clipEnd))

// Start an edit from a rough cut: one track per speaker (a solo show gets one),
// then music and room tone.
export function docFromVersion(episodeId: string, v: Version): EditDoc {
  const clips: Clip[] = []
  const tracks: Track[] = []
  const bySpeaker = new Map<string, Track>()
  const lines: Line[] = v.transcript.length ? v.transcript : [{ start: 0, end: v.duration, speaker: '', text: 'Rough cut' }]
  for (const l of lines) {
    const name = speakerName(l.speaker)
    let tr = bySpeaker.get(name)
    if (!tr) {
      tr = newTrack('voice', name, tracks)
      tracks.push(tr)
      bySpeaker.set(name, tr)
    }
    const last = [...clips].reverse().find((c) => c.track === tr!.id)
    if (last && Math.abs(last.srcOut - l.start) < 0.05) {
      last.srcOut = l.end
      last.name += ' ' + l.text
    } else clips.push({ id: uid(), track: tr.id, audioKey: v.audioKey, name: l.text, srcIn: l.start, srcOut: l.end, at: l.start, gain: 1, fadeIn: 0, fadeOut: 0 })
  }
  tracks.push(newTrack('music', 'Music', tracks))
  tracks.push(newTrack('room', 'Room tone', tracks))
  return { episodeId, fromVersion: v.id, tracks, clips, updatedAt: Date.now() }
}

// ---- Saving --------------------------------------------------------------------

const edits = createStore('podcut-edits', 'edits')
export const loadDoc = async (episodeId: string) => {
  const d = await get<EditDoc>(episodeId, edits)
  return d ? normalize(d) : d
}
export const saveDoc = (d: EditDoc) => set(d.episodeId, d, edits)

// ---- Edits (each returns a new doc, so undo is just keeping the old one) --------

export function splitAt(d: EditDoc, clipId: string, t: number): EditDoc {
  const c = d.clips.find((x) => x.id === clipId)
  if (!c || t <= c.at + 0.05 || t >= clipEnd(c) - 0.05) return d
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
    src.connect(g).connect(out)
    src.start(when, c.srcIn + skip, dur)
    sources.push(src)
  }
  return sources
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

// Mix the whole edit into a WAV file.
export async function exportWav(d: EditDoc): Promise<{ blob: Blob; duration: number }> {
  const bufs = await loadAll(d)
  const duration = docLength(d)
  const rate = 44100
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil(duration * rate)), rate)
  schedule(ctx, d, bufs, 0, 0, ctx.destination)
  const out = await ctx.startRendering()
  return { blob: toWav(out), duration }
}

function toWav(b: AudioBuffer) {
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
  for (const c of d.clips) {
    if (c.track !== 'voice' && c.track !== 'guest') continue
    const v = sources.find((x) => x.audioKey === c.audioKey)
    if (!v) continue
    for (const l of v.transcript) {
      const s = Math.max(l.start, c.srcIn)
      const e = Math.min(l.end, c.srcOut)
      if (e - s < (l.end - l.start) * 0.5) continue
      lines.push({ start: c.at + (s - c.srcIn), end: c.at + (e - c.srcIn), speaker: l.speaker, text: l.text })
    }
  }
  return lines.sort((a, b) => a.start - b.start)
}
