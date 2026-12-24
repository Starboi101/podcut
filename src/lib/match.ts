// Carrying notes across versions: a note remembers the words it was left on.
// On a newer cut we look for the transcript line that best matches those
// words. If nothing matches well enough, the note is shown as "line not in
// this cut" so it is never silently lost.

import type { Line, Note, Version } from './types'

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9À-ɏ\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)

// How much of the quote's words appear, in order, in the line (0..1).
export function similarity(quote: string, line: string) {
  const q = words(quote)
  const l = words(line)
  if (!q.length || !l.length) return 0
  // longest common subsequence of words, scaled by the quote length
  const dp = new Array(l.length + 1).fill(0)
  for (let i = 1; i <= q.length; i++) {
    let prev = 0
    for (let j = 1; j <= l.length; j++) {
      const tmp = dp[j]
      dp[j] = q[i - 1] === l[j - 1] ? prev + 1 : Math.max(dp[j], dp[j - 1])
      prev = tmp
    }
  }
  const lcs = dp[l.length]
  return lcs / Math.max(q.length, Math.min(l.length, q.length * 1.5))
}

export const lineAt = (lines: Line[], t: number) => {
  let k = -1
  for (let i = 0; i < lines.length; i++) if (lines[i]!.start <= t + 0.05 && !(lines[i]!.overlap && t > lines[i]!.end)) k = i
  return k
}

// The version a note was written on. Once that version is deleted only its number
// is left (or nothing, if the note arrived afterwards).
type Origin = { id: string; number: number | null }

export type Placement =
  | { kind: 'here'; line: number; at: number } // written on this version
  | { kind: 'carried'; line: number; at: number; from: Origin } // matched in this version
  | { kind: 'time'; at: number; from: Origin } // older version had no transcript: kept at same time
  | { kind: 'lost'; from: Origin } // words not found in this cut

export function place(note: Note, target: Version, versions: Version[]): Placement | null {
  const origin: Origin = versions.find((v) => v.id === note.versionId) ?? { id: note.versionId, number: note.fromVersion ?? null }
  if (origin.number !== null && origin.number > target.number) return null // newer notes don't show on older cuts
  if (origin.id === target.id) return { kind: 'here', line: lineAt(target.transcript, note.at), at: note.at }
  if (!note.quote || !target.transcript.length) {
    return note.at <= target.duration ? { kind: 'time', at: note.at, from: origin } : { kind: 'lost', from: origin }
  }
  let best = -1
  let score = 0
  target.transcript.forEach((l, i) => {
    const s = similarity(note.quote, l.text)
    if (s > score) {
      score = s
      best = i
    }
  })
  if (best >= 0 && score >= 0.6) return { kind: 'carried', line: best, at: target.transcript[best]!.start, from: origin }
  return { kind: 'lost', from: origin }
}
