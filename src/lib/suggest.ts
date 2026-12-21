// Suggested edits: the sums behind them. A suggestion is a stretch of a version
// to take out (cut) or to put somewhere else (move). Any set of them turns into a
// list of pieces of the original audio, in order; from that we can play it, mix
// it into a new version, and re-time its transcript. Nothing is rendered until
// the owner saves.

import { Engine, mixDown, newTrack, toWav, type Clip, type EditDoc } from './edit'
import type { Line, Suggestion, Version } from './types'
import { uid } from './util'

// ---- Words of a version ------------------------------------------------------------

/** One word of a version. `guess` = timed by spreading its line evenly (a pasted transcript). */
export interface VWord {
  w: string
  s: number
  e: number
  line: number
  guess?: boolean
}

export function versionWords(v: Version): VWord[] {
  const out: VWord[] = []
  v.transcript.forEach((l, li) => {
    if (l.overlap) return
    if (l.words?.length) for (const w of l.words) out.push({ w: w.w, s: w.s, e: w.e, line: li })
    else {
      const parts = l.text.split(/\s+/).filter(Boolean)
      const step = (l.end - l.start) / Math.max(1, parts.length)
      parts.forEach((w, i) => out.push({ w, s: l.start + i * step, e: l.start + (i + 1) * step, line: li, guess: true }))
    }
  })
  return out
}

/** The stretch to take out for words i..j: up to the next word, so no double gap is left. */
export function cutSpan(words: VWord[], i: number, j: number): [number, number] {
  const first = words[i]!
  const last = words[j]!
  const prev = words[i - 1]
  const next = words[j + 1]
  const a = Math.max(prev ? prev.e : 0, first.s - 0.03)
  const b = next && next.s - last.e < 1.5 ? next.s - 0.03 : last.e + 0.08
  return [a, Math.max(a, b)]
}

export const wordsBetween = (words: VWord[], a: number, b: number) => words.filter((w) => w.s >= a - 0.05 && w.e <= b + 0.05)

// ---- Parts (what can be moved) ----------------------------------------------------

export interface Part {
  start: number
  end: number
  line: number // its transcript line
  speaker: string
  text: string
}

/** The pieces of a version you can move: one per transcript line. */
export function partsOf(v: Version): Part[] {
  const lines = v.transcript.filter((l) => !l.overlap)
  return lines.map((l, i) => ({
    start: i === 0 ? 0 : l.start,
    end: lines[i + 1] ? lines[i + 1]!.start : Math.max(l.end, v.duration),
    line: v.transcript.indexOf(l),
    speaker: l.speaker,
    text: l.text,
  }))
}

// ---- Pieces of audio ------------------------------------------------------------------

export type Seg = [number, number] // seconds of the original

function take(segs: Seg[], a: number, b: number): { kept: Seg[]; taken: Seg[] } {
  const kept: Seg[] = []
  const taken: Seg[] = []
  for (const [s, e] of segs) {
    if (e <= a || s >= b) {
      kept.push([s, e])
      continue
    }
    if (s < a) kept.push([s, a])
    taken.push([Math.max(s, a), Math.min(e, b)])
    if (e > b) kept.push([b, e])
  }
  return { kept, taken }
}

/** The order the original audio plays in once these suggestions are applied. */
export function segmentsFor(duration: number, sugs: Suggestion[]): Seg[] {
  let segs: Seg[] = [[0, duration]]
  for (const m of sugs.filter((x) => x.kind === 'move')) {
    if (m.to === undefined) continue
    const to = m.to
    if (to > m.start - 0.01 && to < m.end + 0.01) continue // lands inside itself: nothing moves
    const { kept, taken } = take(segs, m.start, m.end)
    if (!taken.length) continue
    // Split the piece where it lands, then put the part in front of it.
    const split: Seg[] = []
    let at = -1
    for (const [s, e] of kept) {
      if (at < 0 && to > s + 0.01 && to < e - 0.01) {
        split.push([s, to])
        at = split.length
        split.push([to, e])
      } else {
        if (at < 0 && Math.abs(s - to) <= 0.01) at = split.length
        split.push([s, e])
      }
    }
    if (at < 0) at = split.length // the very end
    segs = [...split.slice(0, at), ...taken, ...split.slice(at)]
  }
  for (const c of sugs.filter((x) => x.kind === 'cut')) segs = take(segs, c.start, c.end).kept
  return segs.filter(([s, e]) => e - s > 0.02)
}

export const segLength = (segs: Seg[]) => segs.reduce((n, [s, e]) => n + (e - s), 0)

/** Where a moment of the original ends up (null if it was cut). */
export function outTime(segs: Seg[], src: number): number | null {
  let t = 0
  for (const [s, e] of segs) {
    if (src >= s - 0.001 && src < e) return t + (src - s)
    t += e - s
  }
  return null
}

const SEAM = 0.012 // tiny fade at every join so nothing clicks

/** A one-track edit that plays the pieces in order. */
export function docFor(v: Version, segs: Seg[]): EditDoc {
  const track = newTrack('voice', 'Voice', [])
  let at = 0
  const clips: Clip[] = segs.map(([s, e], i) => {
    const c: Clip = { id: uid(), track: track.id, audioKey: v.audioKey, name: '', srcIn: s, srcOut: e, at, gain: 1, fadeIn: i > 0 ? SEAM : 0, fadeOut: i < segs.length - 1 ? SEAM : 0 }
    at += e - s
    return c
  })
  return { episodeId: v.episodeId, fromVersion: v.id, tracks: [track], clips, updatedAt: Date.now() }
}

/** The transcript once the pieces are rearranged. Lines cut in half keep their remaining words. */
export function transcriptFor(v: Version, segs: Seg[]): Line[] {
  const out: (Line & { from: number })[] = []
  let t = 0
  for (const [s, e] of segs) {
    const shift = t - s
    v.transcript.forEach((l, li) => {
      const a = Math.max(l.start, s)
      const b = Math.min(l.end, e)
      if (b - a <= 0.01) return
      let piece: Line | null = null
      if (l.words?.length) {
        const words = l.words.filter((w) => w.s >= s - 0.05 && w.e <= e + 0.05).map((w) => ({ ...w, s: w.s + shift, e: w.e + shift }))
        if (words.length) piece = { ...l, start: a + shift, end: b + shift, text: words.map((w) => w.w).join(' '), words }
      } else if (b - a >= (l.end - l.start) * 0.5) piece = { ...l, start: a + shift, end: b + shift }
      if (!piece) return
      const last = out[out.length - 1]
      // The same line on both sides of a cut: join it back up.
      if (last && last.from === li && piece.start - last.end < 0.3 && last.words && piece.words) {
        last.words = [...last.words, ...piece.words]
        last.text = last.words.map((w) => w.w).join(' ')
        last.end = piece.end
      } else out.push({ ...piece, from: li })
    })
    t += e - s
  }
  return out.sort((x, y) => x.start - y.start).map(({ from: _from, ...l }) => l)
}

// ---- Finding a suggestion again in a newer version ------------------------------------

const norm = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '')

/** Indexes in `words` where the run `quote` starts, nearest `near` seconds first. */
function findRun(words: VWord[], quote: string, near: number): number[] {
  const q = quote.split(/\s+/).map(norm).filter(Boolean)
  if (!q.length) return []
  const hits: number[] = []
  for (let i = 0; i + q.length <= words.length; i++) {
    let ok = true
    for (let k = 0; k < q.length && ok; k++) if (norm(words[i + k]!.w) !== q[k]) ok = false
    if (ok) hits.push(i)
  }
  return hits.sort((a, b) => Math.abs(words[a]!.s - near) - Math.abs(words[b]!.s - near))
}

/** The suggestion with its times on `to` (or null when its words aren't there any more). */
export function relocate(sug: Suggestion, from: Version | undefined, to: Version): Suggestion | null {
  if (sug.versionId === to.id) return sug
  if (!sug.quote.trim()) return null
  const words = versionWords(to)
  const scale = from && from.duration ? to.duration / from.duration : 1
  const n = sug.quote.split(/\s+/).filter((w) => norm(w)).length
  const at = findRun(words, sug.quote, sug.start * scale)[0]
  if (at === undefined) return null
  if (sug.kind === 'cut') {
    const [a, b] = cutSpan(words, at, at + n - 1)
    return { ...sug, versionId: to.id, start: a, end: b }
  }
  const start = at === 0 ? 0 : words[at]!.s - 0.03
  const next = words[at + n]
  const end = next ? next.s - 0.03 : to.duration
  let dest = to.duration
  if (sug.toQuote) {
    const k = findRun(words, sug.toQuote, (sug.to ?? 0) * scale)[0]
    if (k === undefined) return null
    dest = k === 0 ? 0 : words[k]!.s - 0.03
  }
  return { ...sug, versionId: to.id, start, end, to: dest }
}

// ---- Words for people -----------------------------------------------------------------

/** "Cut 2 bits and moved 1 part, suggested by Sam" */
export function summaryOf(sugs: Suggestion[]) {
  const cuts = sugs.filter((s) => s.kind === 'cut').length
  const moves = sugs.length - cuts
  const what = [cuts ? `cut ${cuts === 1 ? '1 bit' : `${cuts} bits`}` : '', moves ? `moved ${moves === 1 ? '1 part' : `${moves} parts`}` : ''].filter(Boolean).join(' and ')
  const who = [...new Set(sugs.map((s) => s.author))]
  const by = who.length > 2 ? `${who.slice(0, -1).join(', ')} and ${who.at(-1)}` : who.join(' and ')
  return `${what.charAt(0).toUpperCase() + what.slice(1)}, suggested by ${by}.`
}

/** Seconds a set of suggestions saves. */
export const savedBy = (sugs: Suggestion[]) => sugs.filter((s) => s.kind === 'cut').reduce((n, s) => n + (s.end - s.start), 0)

// ---- Playing and mixing ---------------------------------------------------------------

/** One shared player for previews, so only one ever plays. */
export const preview = new Engine()

export async function mixVersion(v: Version, segs: Seg[]): Promise<{ blob: Blob; duration: number }> {
  const doc = docFor(v, segs)
  const buf = await mixDown(doc)
  return { blob: toWav(buf), duration: segLength(segs) }
}
