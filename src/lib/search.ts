// Finding words inside transcripts, notes and written ideas.

import { threadsOf } from './notes'
import type { Data } from './store'
import type { Episode, Idea, Note, Version } from './types'

// Same letters whatever the case, accents or curly quotes. One character in, one
// out, so a place in the folded text is the same place in the original.
const fold = (s: string) =>
  Array.from({ length: s.length }, (_, i) => {
    const c = s[i]!
    if (c === '’' || c === '‘') return "'"
    if (c === '“' || c === '”') return '"'
    const f = c.normalize('NFD')[0]!.toLowerCase()
    return f.length === 1 ? f : c
  }).join('')

export const queryWords = (q: string) => fold(q).split(/\s+/).filter(Boolean)

/** Every word of the search is somewhere in this text. */
export const matches = (text: string, words: string[]) => {
  const t = fold(text)
  return words.length > 0 && words.every((w) => t.includes(w))
}

/** A short piece of the text around the first match, split so the matches can be marked. */
export function snippet(text: string, words: string[], room = 110): { text: string; hit: boolean }[] {
  const t = fold(text)
  // The whole phrase if it's there, else each word.
  const phrase = words.join(' ')
  const marks = t.includes(phrase) ? [phrase] : words
  const first = Math.min(...marks.map((w) => t.indexOf(w)).filter((i) => i >= 0))
  let from = 0
  if (text.length > room && first > 40) from = text.lastIndexOf(' ', first - 30) + 1
  let to = text.length
  if (to - from > room) {
    const space = text.lastIndexOf(' ', from + room)
    to = space > first ? space : from + room
  }
  const out: { text: string; hit: boolean }[] = from ? [{ text: '…', hit: false }] : []
  let i = from
  while (i < to) {
    const next = marks.map((w) => ({ at: t.indexOf(w, i), len: w.length })).filter((x) => x.at >= 0 && x.at < to).sort((a, b) => a.at - b.at || b.len - a.len)[0]
    if (!next) break
    if (next.at > i) out.push({ text: text.slice(i, next.at), hit: false })
    out.push({ text: text.slice(next.at, next.at + next.len), hit: true })
    i = next.at + next.len
  }
  if (i < to) out.push({ text: text.slice(i, to), hit: false })
  if (to < text.length) out.push({ text: '…', hit: false })
  return out
}

/** The version a piece opens on: the one its link plays, or else the newest. */
export function openVersion(ep: Episode, versions: Version[]) {
  const mine = versions.filter((v) => v.episodeId === ep.id)
  return mine.find((v) => v.id === ep.liveVersionId) ?? mine.sort((a, b) => b.number - a.number)[0]
}

export interface LineHit {
  ep: Episode
  version: Version
  at: number
  speaker: string
  text: string
}
export interface NoteHit {
  ep: Episode
  note: Note // the one with the words, which may be a reply
  top: Note // the note it's under (itself when it isn't a reply)
}

/** Transcript lines (on the version each piece opens on) and notes with these words. */
export function searchWords(d: Data, q: string, keep: (e: Episode) => boolean): { lines: LineHit[]; notes: NoteHit[] } {
  const words = queryWords(q)
  if (words.join('').length < 2) return { lines: [], notes: [] }
  const eps = d.episodes.filter(keep).sort((a, b) => b.updatedAt - a.updatedAt)
  const lines: LineHit[] = []
  for (const ep of eps) {
    const version = openVersion(ep, d.versions)
    for (const l of version?.transcript ?? []) if (matches(l.text, words)) lines.push({ ep, version: version!, at: l.start, speaker: l.speaker, text: l.text })
  }
  const byId = new Map(eps.map((e) => [e.id, e]))
  const { tops, replies } = threadsOf(d.notes)
  const notes: NoteHit[] = []
  for (const top of tops) {
    const ep = byId.get(top.episodeId)
    if (!ep) continue
    for (const note of [top, ...(replies.get(top.id) ?? [])]) if (!note.deleted && matches(note.text, words)) notes.push({ ep, note, top })
  }
  notes.sort((a, b) => b.note.createdAt - a.note.createdAt)
  return { lines, notes }
}

/** The words of an idea that match, when its title alone doesn't show why it was found. */
export function ideaMatch(i: Idea, words: string[]): string | null {
  if (matches(i.body, words)) return i.body
  return i.notes.find((n) => matches(n.text, words))?.text ?? null
}
