import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { snippet, type LineHit, type NoteHit } from '../lib/search'
import { authorLabel } from '../lib/store'
import { fmt } from '../lib/util'

const FIRST = 5

/** Search results from inside transcripts and notes. Tapping one opens that moment or that note. */
export function FoundWords({ found, words }: { found: { lines: LineHit[]; notes: NoteHit[] }; words: string[] }) {
  return (
    <>
      <Group title="Said in a cut" count={found.lines.length}>
        {found.lines.map((h) => (
          <Hit key={h.version.id + h.at + h.text} to={`/e/${h.ep.id}/cut?at=${h.at}`} text={h.text} words={words} from={`${h.ep.title} · ${h.speaker}`} at={h.at} />
        ))}
      </Group>
      <Group title="In notes" count={found.notes.length}>
        {found.notes.map((h) => (
          <Hit key={h.note.id} to={`/e/${h.ep.id}/cut?note=${h.top.id}`} text={h.note.text} words={words} from={`${h.ep.title} · ${authorLabel(h.note)}${h.top.done ? ' · resolved' : ''}`} at={h.top.at} />
        ))}
      </Group>
    </>
  )
}

function Group({ title, count, children }: { title: string; count: number; children: ReactNode[] }) {
  const [all, setAll] = useState(false)
  if (!count) return null
  return (
    <section className="section found">
      <h2 className="eyebrow" style={{ padding: '0 4px' }}>
        {title} · {count}
      </h2>
      <div className="list">{all ? children : children.slice(0, FIRST)}</div>
      {!all && count > FIRST && (
        <button className="chip" style={{ alignSelf: 'flex-start' }} onClick={() => setAll(true)}>
          Show all {count}
        </button>
      )}
    </section>
  )
}

function Hit({ to, text, words, from, at }: { to: string; text: string; words: string[]; from: string; at: number }) {
  return (
    <Link to={to} className="tap card found-hit">
      <Marked text={text} words={words} />
      <span className="row between muted" style={{ gap: 10, fontSize: 12 }}>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{from}</span>
        <span className="mono" style={{ flexShrink: 0 }}>
          {fmt(at)}
        </span>
      </span>
    </Link>
  )
}

/** A piece of text with the searched words marked. */
export function Marked({ text, words }: { text: string; words: string[] }) {
  return (
    <span className="found-text">
      {snippet(text, words).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : p.text))}
    </span>
  )
}
