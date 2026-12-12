// Turning pasted text into timed transcript lines. Until a transcription
// service is chosen, a transcript can be pasted in. Lines may start with a
// timestamp ("3:12") and/or a speaker ("GUEST:"). Lines without a timestamp
// get times spread out by their length across the audio.

import type { Line } from './types'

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
