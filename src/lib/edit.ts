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
  for (const c of d.clips) {
    if (c.track !== 'voice' && c.track !== 'guest') continue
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
