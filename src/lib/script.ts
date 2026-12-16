// Reading from a script while recording: turning the text into words the
// screen can light up, finding where the reader is from what was heard, and
// turning the read-through into a free transcript for the take.

import type { Line } from './types'

export interface ScriptWord {
  w: string // as written, with its punctuation
  k: string // normalised, for matching what was heard ('' = nothing to say)
  para: number
  label?: string // a speaker label ("HOST:") shown before this word, not read out
  stop: number // pause after it when reading at a steady pace: 0, 1 (comma) or 2 (end of sentence)
  syl: number // rough number of syllables, for following the sound of the voice
}

export interface Script {
  words: ScriptWord[]
  keys: string[] // words[i].k, kept apart for quick matching
}

const LABEL = /^([A-Z][A-Z0-9 .'-]{0,24}):\s+/

export const normWord = (w: string) =>
  w
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '')

// Markdown and other marks that are there to be seen, not read out.
export function cleanScript(text: string) {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|\W)[*_](\S.*?\S|\S)[*_](?=\W|$)/g, '$1$2')
    .replace(/^\s*(---|\*\*\*|___)\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function parseScript(text: string): Script {
  const words: ScriptWord[] = []
  const paras = text
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean)
  paras.forEach((p, para) => {
    let label: string | undefined
    const m = p.match(LABEL)
    if (m) {
      label = m[1]!.trim()
      p = p.slice(m[0].length)
    }
    for (const w of p.split(/\s+/).filter(Boolean)) {
      const stop = /[.!?…]["”’)\]]*$/.test(w) ? 2 : /[,;:—–-]["”’)\]]*$/.test(w) ? 1 : 0
      words.push({ w, k: normWord(w), para, stop, syl: syllables(w), ...(label ? { label } : {}) })
      label = undefined
    }
    if (words.length) words[words.length - 1]!.stop = 2
  })
  return { words, keys: words.map((w) => w.k) }
}

// About how many syllables a written word takes to say. Good enough to pace
// the script by the beats of the voice; numbers count a beat per digit.
export function syllables(word: string) {
  const w = normWord(word)
  if (!w) return 0
  if (/^\d+$/.test(w)) return Math.min(6, w.length + 1)
  if (!/[a-z]/.test(w)) return Math.max(1, Math.round(w.length / 2)) // other alphabets: a rough guess
  let n = (w.match(/[aeiouy]+/g) ?? []).length
  if (/[^aeiouy]e$/.test(w) && !/[^aeiouy]le$/.test(w) && n > 1) n-- // silent e: "made", but not "table"
  if (/[^aeiouy]e[sd]$/.test(w) && !/[td]ed$/.test(w) && !/[sxzh]es$/.test(w) && n > 1) n-- // "moves", "lived"
  return Math.max(1, n)
}

// ---- Following the voice ------------------------------------------------------

function close(a: string, b: string) {
  if (!a || !b) return false
  if (a === b) return true
  const n = Math.min(a.length, b.length)
  if (n < 4) return false
  // Plurals and endings the recogniser hears differently ("colour" / "colours").
  if (n >= 5 && (a.startsWith(b) || b.startsWith(a)) && Math.abs(a.length - b.length) <= 2) return true
  return edits(a, b, n >= 7 ? 2 : 1)
}

// True when a and b are at most `max` single-letter edits apart.
function edits(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return false
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    let best = i
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
      best = Math.min(best, cur[j]!)
    }
    if (best > max) return false
    prev = cur
  }
  return prev[b.length]! <= max
}

const TAIL = 5 // how many of the latest heard words are lined up with the script
const SPAN = 9 // how far back in the script those words may be spread

// Where the reader is now: the index of the next word to read, given the
// latest words heard. Small steps forward need little proof; jumps further
// ahead, or back to re-read a passage, need several words in a row to agree.
export function advance(keys: string[], pos: number, heard: string[]): number {
  const tail = heard.map(normWord).filter(Boolean).slice(-TAIL)
  if (!tail.length || !keys.length) return pos
  const last = tail[tail.length - 1]!
  let best = -1
  let bestScore = 0
  let bestDist = Infinity
  const from = Math.max(0, pos - 40)
  const to = Math.min(keys.length - 1, pos + 30)
  for (let j = from; j <= to; j++) {
    if (!close(last, keys[j]!)) continue
    // Line up the heard words, backwards, with the script ending at j.
    let score = 1
    let k = j - 1
    for (let i = tail.length - 2; i >= 0 && k >= Math.max(0, j - SPAN); i--) {
      for (let kk = k; kk >= Math.max(0, j - SPAN, k - 2); kk--) {
        if (close(tail[i]!, keys[kk]!)) {
          score++
          k = kk - 1
          break
        }
      }
    }
    const step = j - pos // 0 = the word they were due to say
    const need = step >= -1 && step <= 2 ? 1 : step > 2 && step <= 8 ? 2 : step > 8 ? 3 : 3
    // A lone short word ("a", "the") is only trusted right where the reader is.
    if (score === 1 && last.length < 3 && (step < 0 || step > 1)) continue
    if (score < need) continue
    const dist = step >= 0 ? step : 100 - step
    if (score > bestScore || (score === bestScore && dist < bestDist)) {
      best = j
      bestScore = score
      bestDist = dist
    }
  }
  return best < 0 ? pos : best + 1
}

// ---- A free transcript from the read-through ----------------------------------

// `stamps[i]` is the second (into the take) the reader reached word i, when known.
export function scriptTranscript(script: Script, stamps: (number | undefined)[], duration: number): Line[] {
  const { words } = script
  if (!words.length || duration <= 0) return []
  const known = stamps.map((s, i) => (s == null ? -1 : i)).filter((i) => i >= 0)
  let lastRead = words.length - 1
  const t: number[] = new Array(words.length).fill(0)
  if (!known.length) {
    // Nothing was followed: spread the words over the take by their length.
    const total = words.reduce((n, w) => n + w.w.length + 1, 0)
    let acc = 0
    words.forEach((w, i) => {
      t[i] = (acc / total) * duration
      acc += w.w.length + 1
    })
  } else {
    const lastKnown = known[known.length - 1]!
    // They stopped well before the end: leave out what wasn't read.
    if (lastKnown < words.length - 8) lastRead = lastKnown
    const at = (i: number) => Math.min(duration, Math.max(0, stamps[i]!))
    // Words the follower skipped get times between the known words around them.
    let p = -1
    for (let i = 0; i <= lastRead; i++) {
      if (stamps[i] != null) {
        t[i] = at(i)
        p = i
        continue
      }
      const q = known.find((k) => k > i && k <= lastRead)
      const [ia, ta] = p < 0 ? [0, 0] : [p, at(p)]
      const [ib, tb] = q == null ? [lastRead + 1, duration] : [q, at(q)]
      t[i] = ta + ((tb - ta) * (i - ia)) / Math.max(1, ib - ia)
    }
  }
  // One transcript line per sentence, so notes can sit on a sentence.
  const lines: Line[] = []
  let speaker = 'HOST'
  let cur: { start: number; text: string[]; speaker: string } | null = null
  const flush = () => {
    if (cur && cur.text.length) lines.push({ start: cur.start, end: 0, speaker: cur.speaker, text: cur.text.join(' ') })
    cur = null
  }
  for (let i = 0; i <= lastRead; i++) {
    const w = words[i]!
    if (w.label) {
      flush()
      speaker = w.label.toUpperCase()
    }
    if (i > 0 && w.para !== words[i - 1]!.para) flush()
    if (!cur) cur = { start: t[i]!, text: [], speaker }
    cur.text.push(w.w)
    if (w.stop === 2) flush()
  }
  flush()
  for (let i = 0; i < lines.length; i++) {
    lines[i]!.start = Math.max(i ? lines[i - 1]!.start : 0, Math.min(lines[i]!.start, duration))
  }
  lines.forEach((l, i) => (l.end = lines[i + 1]?.start ?? duration))
  return lines
}

// ---- The draft, kept on this device per piece ---------------------------------

const draftKey = (id: string) => `podcut.script.${id}`

export function loadDraft(id: string) {
  try {
    return localStorage.getItem(draftKey(id)) ?? ''
  } catch {
    return ''
  }
}

export function saveDraft(id: string, text: string) {
  try {
    if (text.trim()) localStorage.setItem(draftKey(id), text)
    else localStorage.removeItem(draftKey(id))
  } catch {
    /* private mode: keep it for this visit */
  }
}
