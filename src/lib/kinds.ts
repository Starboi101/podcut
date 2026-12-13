import type { Kind, Show } from './types'

// What someone is making sets the words the app uses. Everything underneath
// (rough cut, transcript, Edit room, clips) works the same for every kind.
export interface KindWords {
  label: string // "Podcast"
  group: string // "Show": holds many pieces
  item: string // "Episode": one piece
  items: string
  blurb: string
  example: string
}

export const KINDS: Record<Kind, KindWords> = {
  podcast: { label: 'Podcast', group: 'Show', item: 'Episode', items: 'Episodes', blurb: 'A show with episodes', example: 'e.g. Kitchen Radio' },
  essay: { label: 'Audio essay', group: 'Series', item: 'Essay', items: 'Essays', blurb: 'A series of essays, or just one', example: 'e.g. Night Bus Essays' },
  interview: { label: 'Interview', group: 'Collection', item: 'Interview', items: 'Interviews', blurb: 'Conversations, one or many', example: 'e.g. Small Hours' },
  ideas: { label: 'Idea', group: 'Notebook', item: 'Idea', items: 'Ideas', blurb: 'Voice notes and thoughts to keep', example: 'e.g. Things to make' },
}

export const KIND_ORDER: Kind[] = ['podcast', 'essay', 'interview', 'ideas']

// Shows made before kinds existed are podcasts.
export const kindOf = (s?: Pick<Show, 'kind'> | null): Kind => s?.kind ?? 'podcast'
export const wordsOf = (s?: Pick<Show, 'kind'> | null) => KINDS[kindOf(s)]
export const lower = (w: string) => w.toLowerCase()
