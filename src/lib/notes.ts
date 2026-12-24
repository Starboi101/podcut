// Notes and their replies. A reply is a note of its own that points at the note
// it answers, so anyone who can leave notes can reply, and it syncs like one.

import type { Note } from './types'

export interface Threads {
  tops: Note[] // notes that aren't replies, in the order given
  replies: Map<string, Note[]> // by the note they answer, oldest first
}

export function threadsOf(notes: Note[]): Threads {
  const ids = new Set(notes.map((n) => n.id))
  const tops: Note[] = []
  const replies = new Map<string, Note[]>()
  for (const n of notes) {
    // A reply whose note is gone still shows, as a note on the same moment.
    if (n.replyTo && ids.has(n.replyTo)) replies.set(n.replyTo, [...(replies.get(n.replyTo) ?? []), n])
    else tops.push(n)
  }
  for (const list of replies.values()) list.sort((a, b) => a.createdAt - b.createdAt)
  // A deleted note stays only to hold up the replies under it.
  return { tops: tops.filter((n) => !n.deleted || replies.has(n.id)), replies }
}

/** Left by someone on the share link, who has no way to see replies. */
export const fromLink = (n: Note) => !n.authorId && !n.authorIsOwner
