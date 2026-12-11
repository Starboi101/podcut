import type { Line } from './types'

// A transcript line split into words with estimated times (by length) and a
// loudness from the waveform at that moment, so louder words can land bigger.
export type Spoken = { text: string; start: number; end: number; loud: number }

export function wordsOf(line: Line | undefined, peaks: number[], total: number): Spoken[] {
  if (!line) return []
  const parts = line.text.split(/\s+/).filter(Boolean)
  const chars = parts.reduce((n, w) => n + w.length + 1, 0) || 1
  const span = Math.max(0.1, line.end - line.start)
  let acc = 0
  return parts.map((text) => {
    const start = line.start + (span * acc) / chars
    acc += text.length + 1
    const end = line.start + (span * acc) / chars
    const mid = (start + end) / 2
    const loud = peaks.length && total > 0 ? (peaks[Math.min(peaks.length - 1, Math.max(0, Math.floor((mid / total) * peaks.length)))] ?? 0.5) : 0.5
    return { text, start, end, loud }
  })
}

// Font size for a word: louder and longer words come out bigger; long lines shrink overall.
export function sizeOf(w: Spoken, count: number) {
  const fit = count > 22 ? 0.62 : count > 16 ? 0.74 : count > 11 ? 0.86 : 1
  const base = 22 + Math.min(1, Math.max(0, w.loud)) * 24 + Math.min(6, Math.max(0, w.text.length - 5))
  return Math.round(base * fit)
}
