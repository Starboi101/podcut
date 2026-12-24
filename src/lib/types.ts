// The app's data model. Owner and members are stored from day one so that
// teams (a later phase) can be added without reshaping data.

export type Role = 'owner' | 'editor' | 'commenter'

export interface Member {
  id: string
  showId: string
  userId: string
  role: Role
  createdAt: number
}

// What the work is. Missing on older data means a podcast.
export type Kind = 'podcast' | 'essay' | 'interview' | 'ideas'

export interface Show {
  id: string
  ownerId: string
  name: string
  palette: number // index into COVER_PALETTES
  kind?: Kind
  // A single piece with no show around it: the app keeps a hidden one-piece
  // container so every screen works the same. Can be grouped later.
  single?: boolean
  description?: string // a line or two about it, shown on its page and written into exported files
  demo?: boolean // demo work: each tester gets their own copy; its audio is made on the device
  art?: string // cover picture as a small JPEG data URL; without it the generated cover is used
  createdAt: number
}

export type Stage = 'ideas' | 'cut' | 'edit'
export type ShareAccess = 'private' | 'link'

export interface Episode {
  id: string
  showId: string
  ownerId: string
  title: string
  stage: Stage
  shareSlug: string
  shareAccess: ShareAccess
  allowDownloads: boolean
  liveVersionId: string | null // the version the share link plays
  boardAccess?: ShareAccess // the ideas board link (default: private)
  createdAt: number
  updatedAt: number
}

export interface IdeaNote {
  id: string
  author: string
  authorId?: string // who wrote it, when signed in (team notes)
  text: string
  editedAt?: number
  createdAt: number
}

export interface Idea {
  id: string
  showId: string
  episodeId: string
  ownerId: string
  author: string
  kind: 'memo' | 'text'
  title: string
  body: string
  audioKey: string | null
  mime: string | null
  duration: number // seconds
  peaks: number[]
  useInEpisode: boolean
  shareAccess?: ShareAccess // who can hear this idea on the board link (default: link)
  allowDownloads?: boolean
  notes: IdeaNote[]
  createdAt: number
}

// One spoken word from an automatic transcript: w = text, s/e = seconds,
// c = how sure the transcriber was (0..1).
export interface TWord {
  w: string
  s: number
  e: number
  c?: number
}

export interface Line {
  start: number // seconds
  end: number
  speaker: string
  text: string
  words?: TWord[] // exact word timings, when the transcript was automatic
  overlap?: boolean // said over another line (crosstalk): its audio stays on that line's track
}

export type TranscriptStatus = 'none' | 'working' | 'done' | 'failed'

export interface Version {
  id: string
  episodeId: string
  number: number
  summary: string // "what changed", shown to listeners
  fileName: string
  audioKey: string
  mime: string
  duration: number
  peaks: number[]
  transcript: Line[]
  transcriptStatus: TranscriptStatus
  transcriptSource?: 'auto' | 'pasted'
  transcriptError?: string // why the last automatic transcript failed
  createdAt: number
}

// A note is written on one version. When a newer version is viewed, the note
// is carried over by finding the same words (quote) in the new transcript.
export interface Note {
  id: string
  episodeId: string
  versionId: string // version the note was written on
  at: number // seconds, on that version
  quote: string // transcript words the note was attached to ('' if none)
  author: string
  authorId?: string // who wrote it, when they're signed in (team notes)
  authorIsOwner: boolean
  text: string
  done: boolean
  replyTo?: string // a reply: the note it answers (same moment and version as that note)
  editedAt?: number
  deleted?: boolean // words removed, kept only because other people replied to it
  fromVersion?: number // its version's number, once that version has been deleted
  createdAt: number
}

// A teammate's suggested change to a cut: take some words out, or move a part
// somewhere else. It changes nothing until the owner (or an editor) accepts it;
// accepted ones are saved together as the next version.
export type SuggestionStatus = 'open' | 'accepted' | 'rejected' | 'applied'

export interface Suggestion {
  id: string
  episodeId: string
  versionId: string // the version it was made on; times are on that version
  kind: 'cut' | 'move'
  start: number // seconds: the stretch cut out, or the part that moves
  end: number
  to?: number // move only: the part goes just before this moment
  quote: string // the words cut, or the part's words (finds them again in a newer version)
  toQuote?: string // move only: the first words where it lands ('' = the very end)
  reason: string
  author: string
  authorId?: string
  batch: string // sent together
  status: SuggestionStatus
  decidedBy?: string
  savedIn?: string // the version it went into
  createdAt: number
}
