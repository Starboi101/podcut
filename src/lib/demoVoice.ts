// The demo's readings, and moving work made on the first demos (which played a
// hum) onto them. A hum's key lists when each line started, so any moment in it
// can be matched to the same words in the reading.

import script from './demoScript.json'
import takes from './demoTakes.json'
import type { Clip, EditDoc } from './edit'
import { demoAudioKey, isToneAudio } from './store'
import type { Line, Note, Suggestion, TWord, Version } from './types'

export type CutTake = keyof typeof script.cuts
export type MemoTake = keyof typeof script.memos
interface Take {
  duration: number
  peaks: number[]
  words?: [number, number][][] // for each line, each word's start and end
}
const takeOf = (id: CutTake | MemoTake) => (takes as unknown as Record<string, Take>)[id]!

export const sound = (id: CutTake | MemoTake) => ({ audioKey: demoAudioKey(id), mime: 'audio/mpeg', duration: takeOf(id).duration, peaks: takeOf(id).peaks })

export function transcriptOf(id: CutTake): Line[] {
  const { words } = takeOf(id)
  return script.cuts[id].rows.map(([speaker, text], i) => {
    const w: TWord[] = text!.split(' ').map((word, k) => ({ w: word, s: words![i]![k]![0], e: words![i]![k]![1] }))
    return { start: w[0]!.s, end: w.at(-1)!.e, speaker: speaker!, text: text!, words: w }
  })
}

// ---- From the hum to the reading ------------------------------------------------

// The hums, by the length and pitch in their keys.
const HUMS: Record<string, CutTake | MemoTake> = {
  '75~1': 'kitchen-1',
  '80~2': 'kitchen-2',
  '78~3': 'kitchen-3',
  '40~7': 'trailer-1',
  '62~8': 'salt-ch1-1',
  '66~13': 'salt-ch1-2',
  '44~14': 'salt-ch2-1',
  '70~10': 'keeper-1',
  '14~4': 'memo-kettle',
  '22~5': 'memo-storm',
  '9~6': 'memo-backwards',
  '15~15': 'memo-test-read',
  '16~11': 'memo-proving-room',
  '8~12': 'memo-tram',
}

interface Move {
  take: CutTake | MemoTake
  start: (t: number) => number // where something that starts at t in the hum starts in the reading
  end: (t: number) => number // and where something that ends at t ends
  clipEnd: (t: number) => number // the same for a clip, which keeps the pause after a line it plays to the end
}

/** How to move work from this hum onto its reading; null for any other audio. */
export function moveOf(audioKey: string): Move | null {
  if (!isToneAudio(audioKey)) return null
  const [, secs, seed, quiet] = audioKey.split('~')
  const take = HUMS[`${secs}~${seed}`]
  if (!take) return null
  const total = Number(secs)
  const { duration } = takeOf(take)
  if (!(take in script.cuts)) {
    const scale = (t: number) => +((t / total) * duration).toFixed(2)
    return { take, start: scale, end: scale, clipEnd: scale }
  }
  const lines = transcriptOf(take as CutTake)
  const starts = [0, ...(quiet ? quiet.split('_').map(Number) : [])]
  const at = (t: number, i: number) => {
    const from = starts[i]!
    const part = Math.min(1, Math.max(0, (t - from) / ((starts[i + 1] ?? total) - from)))
    return +(lines[i]!.start + part * (lines[i]!.end - lines[i]!.start)).toFixed(2)
  }
  const end = (t: number) => at(t, Math.max(0, starts.findLastIndex((s) => s < t - 0.03)))
  return {
    take,
    // Lines met edge to edge in the hum, so a moment on the edge belongs to the
    // next line when something starts there, and to the last one when it ends.
    start: (t) => at(t, Math.max(0, starts.findLastIndex((s) => s <= t + 0.03))),
    end,
    clipEnd: (t) => {
      if (t >= total - 0.03) return duration
      const next = starts.findIndex((s) => Math.abs(s - t) <= 0.03)
      return next > 0 ? lines[next]!.start : end(t)
    },
  }
}

/** A demo cut with its reading. Words and names the person changed stay changed. */
export function voicedVersion(v: Version, move: Move): Version {
  const own = transcriptOf(move.take as CutTake)
  const transcript = v.transcript.map((l, i): Line => {
    const same = v.transcript.length === own.length && own[i]!.text === l.text
    if (same) return { ...own[i]!, speaker: l.speaker, ...(l.overlap ? { overlap: true } : {}) }
    const start = move.start(l.start)
    const end = Math.max(start, move.end(l.end))
    return { ...l, start, end, ...(l.words ? { words: l.words.map((w) => ({ ...w, s: move.start(w.s), e: Math.max(move.start(w.s), move.end(w.e)) })) } : {}) }
  })
  return { ...v, ...sound(move.take), fileName: v.fileName.replace(/\.wav$/, '.mp3'), transcript }
}

export const voicedNote = (n: Note, move: Move): Note => ({ ...n, at: move.start(n.at) })

export const voicedSuggestion = (s: Suggestion, move: Move): Suggestion => ({
  ...s,
  start: move.start(s.start),
  end: move.end(s.end),
  ...(s.to === undefined ? {} : { to: move.start(s.to) }),
})

/** An edit whose clips play the hum, playing the reading instead. The clips keep
 *  their order and the gaps between them; music and effects stay by the words
 *  they were next to. */
export function voicedDoc(d: EditDoc): EditDoc {
  if (!d.clips.some((c) => moveOf(c.audioKey))) return d
  const length = (c: Clip) => (c.loop ? (c.len ?? c.srcOut - c.srcIn) : c.srcOut - c.srcIn)
  const moved = d.clips.map((c) => {
    const move = moveOf(c.audioKey)
    if (!move) return c
    const srcIn = move.start(c.srcIn)
    return { ...c, audioKey: demoAudioKey(move.take), srcIn, srcOut: Math.max(srcIn + 0.05, move.clipEnd(c.srcOut)) }
  })
  const voices = new Set(d.tracks.filter((t) => t.kind === 'voice').map((t) => t.id))
  // Each voice clip that got shorter or longer shifts what comes after it.
  const shifts = d.clips.flatMap((c, i) => (voices.has(c.track) && !c.loop ? [{ at: c.at, len: length(c), by: length(moved[i]!) - length(c) }] : []))
  const when = (t: number) => t + shifts.reduce((sum, s) => sum + s.by * Math.min(1, Math.max(0, (t - s.at) / s.len)), 0)
  return {
    ...d,
    clips: moved.map((c, i) => {
      const old = d.clips[i]!
      const at = Math.max(0, when(old.at))
      return old.loop ? { ...c, at, len: Math.max(0.05, when(old.at + length(old)) - at) } : { ...c, at }
    }),
  }
}
