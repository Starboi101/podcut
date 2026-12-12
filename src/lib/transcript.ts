// Turning pasted text into timed transcript lines. Until a transcription
// service is chosen, a transcript can be pasted in. Lines may start with a
// timestamp ("3:12") and/or a speaker ("GUEST:"). Lines without a timestamp
// get times spread out by their length across the audio.

import type { Line, TWord } from './types'

const TS = /^\[?(\d{1,2}):(\d{2})(?::(\d{2}))?\]?\s*/
const SPK = /^([A-Z][A-Za-z .'-]{0,24}):\s+/

export function parseTranscript(text: string, duration: number): Line[] {
  const raw = text
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean)
  const parsed = raw.map((s) => {
    let start: number | null = null
    const m = s.match(TS)
    if (m) {
      start = m[3] ? +m[1]! * 3600 + +m[2]! * 60 + +m[3] : +m[1]! * 60 + +m[2]!
      s = s.slice(m[0].length)
    }
    let speaker = ''
    const sp = s.match(SPK)
    if (sp) {
      speaker = sp[1]!.toUpperCase()
      s = s.slice(sp[0].length)
    }
    return { start, speaker, text: s }
  })
  const total = parsed.reduce((n, p) => n + p.text.length, 0) || 1
  let acc = 0
  let lastSpeaker = 'SPEAKER'
  const lines: Line[] = parsed.map((p) => {
    const est = (acc / total) * duration
    acc += p.text.length
    if (p.speaker) lastSpeaker = p.speaker
    return { start: p.start ?? est, end: 0, speaker: p.speaker || lastSpeaker, text: p.text }
  })
  lines.sort((a, b) => a.start - b.start)
  lines.forEach((l, i) => (l.end = lines[i + 1]?.start ?? duration))
  return lines
}

// ---- Fixing an automatic transcript ------------------------------------------

const norm = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '')

// After a line's text is corrected, keep the exact timings of every word that
// is still there, and spread new words over the time between the words around
// them (by length), so captions and cuts stay in step with the voice.
export function retimeWords(old: TWord[], text: string, start: number, end: number): TWord[] {
  const toks = text.split(/\s+/).filter(Boolean)
  if (!toks.length) return []
  const a = old.map((w) => norm(w.w))
  const b = toks.map(norm)
  // Longest common subsequence of the two word lists.
  const L = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i]![j] = a[i] === b[j] && a[i] ? L[i + 1]![j + 1]! + 1 : Math.max(L[i + 1]![j]!, L[i]![j + 1]!)
  const match: (number | null)[] = new Array(b.length).fill(null)
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j] && a[i]) {
      match[j] = i
      i++
      j++
    } else if (L[i + 1]![j]! >= L[i]![j + 1]!) i++
    else j++
  }
  const out: TWord[] = toks.map((w, j) => {
    const m = match[j]
    return m !== null ? { ...old[m]!, w } : { w, s: NaN, e: NaN }
  })
  // Fill each run of new words. If it replaces old words, it takes their
  // time; if it's an addition, it goes in the gap between its neighbours.
  for (let j = 0; j < out.length; ) {
    if (!Number.isNaN(out[j]!.s)) {
      j++
      continue
    }
    let k = j
    while (k < out.length && Number.isNaN(out[k]!.s)) k++
    const prevOld = j > 0 ? (match[j - 1] ?? -1) : -1
    const nextOld = k < out.length ? (match[k] ?? old.length) : old.length
    const replaced = old.slice(prevOld + 1, nextOld)
    const run = out.slice(j, k)
    let from: number
    let to: number
    if (replaced.length) {
      from = replaced[0]!.s
      to = replaced.at(-1)!.e
    } else {
      from = j > 0 ? out[j - 1]!.e : start
      to = k < out.length ? out[k]!.s : Math.min(end, from + 0.35 * run.length)
      if (to - from < 0.05 * run.length) {
        // No room: share the neighbour's time instead of squeezing to zero.
        from = Math.max(start, from - 0.2 * run.length)
      }
    }
    const total = run.reduce((n, w) => n + w.w.length + 1, 0)
    let t = from
    for (const w of run) {
      const d = (Math.max(0, to - from) * (w.w.length + 1)) / total
      w.s = +t.toFixed(3)
      w.e = +(t + d).toFixed(3)
      t += d
    }
    j = k
  }
  return out
}

// Words for a line, estimated by length when the transcript was pasted.
export function wordsOf(l: Line): TWord[] {
  if (l.words?.length) return l.words
  const ws = l.text.split(/\s+/).filter(Boolean)
  const total = ws.reduce((n, w) => n + w.length + 1, 0) || 1
  let acc = 0
  return ws.map((w) => {
    const s = l.start + ((l.end - l.start) * acc) / total
    acc += w.length + 1
    return { w, s: +s.toFixed(3), e: +(l.start + ((l.end - l.start) * acc) / total).toFixed(3) }
  })
}

// Give words from..to (inclusive) of line `i` to another speaker. The line is
// split into up to three lines. With `both`, the words were said over the
// line (crosstalk): the line stays whole and the other voice gets an extra
// line on top of it.
export function splitLine(lines: Line[], i: number, from: number, to: number, speaker: string, both: boolean): { lines: Line[]; moved: Line | null } {
  const l = lines[i]
  if (!l) return { lines, moved: null }
  const ws = wordsOf(l)
  const make = (part: TWord[], spk: string): Line => ({ start: part[0]!.s, end: part.at(-1)!.e, speaker: spk, text: part.map((w) => w.w).join(' '), words: part })
  const picked = ws.slice(from, to + 1)
  if (!picked.length) return { lines, moved: null }
  const mid = make(picked, speaker)
  const rest = [...ws.slice(0, from), ...ws.slice(to + 1)]
  if (both) {
    // Their words come out of this line's text, but the line keeps its time:
    // the two voices share that stretch of audio.
    const out = [...lines]
    const kept = rest.length ? { ...l, text: rest.map((w) => w.w).join(' '), words: rest } : l
    out.splice(i, 1, kept, { ...mid, overlap: true })
    return { lines: out, moved: null }
  }
  const parts = [ws.slice(0, from), picked, ws.slice(to + 1)].filter((p) => p.length).map((p) => make(p, p === picked ? speaker : l.speaker))
  // Parts butt up against each other and cover the original line's time.
  parts.forEach((p, k) => {
    if (k === 0) p.start = l.start
    p.end = parts[k + 1]?.start ?? l.end
  })
  const out = [...lines]
  out.splice(i, 1, ...parts)
  return { lines: out, moved: parts.find((p) => p.words === picked) ?? null }
}
