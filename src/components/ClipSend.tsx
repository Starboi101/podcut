import { useEffect, useMemo, useState } from 'react'
import { haptic } from '../lib/util'

// podcut's own "send it out" sheet for a finished social clip.
// The web can't post into Instagram or TikTok directly, so each destination
// gets the caption ready on the clipboard, then hands over only the video
// file (no text, so apps like Instagram accept it and iOS offers Save Video).

type DestId = 'instagram' | 'tiktok' | 'shorts' | 'x' | 'else'

interface Dest {
  id: DestId
  name: string
  spec: string
  best: 'story' | 'square' | 'wide' | 'any'
  limit: number
  tint: string
  tag: string
}

const DESTS: Dest[] = [
  {
    id: 'instagram',
    name: 'Instagram',
    spec: 'Reels · Stories · feed',
    best: 'any',
    limit: 2200,
    tint: '#F3E6DE',
    tag: '#podcast',
  },
  {
    id: 'tiktok',
    name: 'TikTok',
    spec: 'Vertical · 9:16',
    best: 'story',
    limit: 4000,
    tint: '#E3ECEA',
    tag: '#podcast #podcastclips',
  },
  {
    id: 'shorts',
    name: 'Shorts',
    spec: 'YouTube · 9:16',
    best: 'story',
    limit: 5000,
    tint: '#EFE6E6',
    tag: '#Shorts #podcast',
  },
  {
    id: 'x',
    name: 'X',
    spec: '280 characters',
    best: 'any',
    limit: 280,
    tint: '#E8E7EE',
    tag: '',
  },
  {
    id: 'else',
    name: 'Somewhere else',
    spec: 'Messages, Mail, AirDrop, any app',
    best: 'any',
    limit: 0,
    tint: 'var(--card)',
    tag: '',
  },
]

const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)

function captionFor(d: Dest, base: string) {
  let c = base.trim()
  if (d.tag && !c.includes(d.tag.split(' ')[0]!)) c = `${c}\n\n${d.tag}`
  if (d.limit && c.length > d.limit) c = c.slice(0, d.limit - 1) + '…'
  return c
}

export function ClipSend({
  blob,
  fileName,
  format,
  post,
  setPost,
  onFormat,
  onRemake,
}: {
  blob: Blob
  fileName: string
  format: string
  post: string
  setPost: (s: string) => void
  onFormat: () => void
  onRemake: () => void
}) {
  // A plain type (no codecs) so Safari's share check accepts the file.
  const file = useMemo(() => {
    const type = blob.type.includes('mp4') ? 'video/mp4' : 'video/webm'
    return new File([blob], fileName, { type })
  }, [blob, fileName])
  const url = useMemo(() => URL.createObjectURL(blob), [blob])
  useEffect(() => () => URL.revokeObjectURL(url), [url])
  const canShare = useMemo(() => {
    try {
      return !!navigator.canShare?.({ files: [file] })
    } catch {
      return false
    }
  }, [file])
  const ios = useMemo(isIOS, [])

  const [dest, setDest] = useState<DestId>('instagram')
  const [sent, setSent] = useState<{
    d: DestId
    how: 'shared' | 'saved' | 'photos'
  } | null>(null)
  const [note, setNote] = useState('')
  const [sound, setSound] = useState(false)
  const d = DESTS.find((x) => x.id === dest)!
  const caption = captionFor(d, post)
  const misfit = d.best !== 'any' && d.best !== format

  const download = () => {
    const a = document.createElement('a')
    a.href = url
    a.download = file.name
    document.body.appendChild(a)
    a.click()
    a.remove()
  }

  // Everything runs in the tap itself: Safari only allows share() and
  // clipboard writes straight from a user gesture, so nothing is awaited first.
  const handOver = (withCaption: boolean, after: 'shared' | 'photos') => {
    haptic()
    setNote('')
    if (withCaption && caption) navigator.clipboard?.writeText(caption).catch(() => {})
    if (canShare) {
      navigator
        .share({ files: [file] })
        .then(() => setSent({ d: dest, how: after }))
        .catch((err: DOMException) => {
          if (err?.name === 'AbortError') return
          download()
          setSent({ d: dest, how: 'saved' })
        })
    } else {
      download()
      setSent({ d: dest, how: 'saved' })
    }
  }

  const copyCaption = () => {
    haptic()
    navigator.clipboard
      ?.writeText(caption)
      .then(() => setNote('Caption copied'))
      .catch(() => setNote('Copy blocked. Select the text above instead.'))
  }

  if (sent) {
    const where = DESTS.find((x) => x.id === sent.d)!
    return (
      <div className="send-done">
        <span className="send-dot" aria-hidden="true" />
        <h2 style={{ textAlign: 'center' }}>{sent.how === 'shared' ? 'Off it goes' : 'Saved'}</h2>
        <p className="muted" style={{ textAlign: 'center', margin: 0, fontSize: 13.5 }}>
          {sent.how === 'photos'
            ? 'It’s in Photos. Post it from any app; the caption is on your clipboard.'
            : sent.how === 'saved'
              ? ios
                ? 'Find it in Files › Downloads, then post it from there. The caption is on your clipboard.'
                : 'It’s in your Downloads. The caption is on your clipboard, ready to paste.'
              : where.id === 'else'
                ? 'Sent. The caption is on your clipboard if you need it.'
                : `In ${where.name}, paste the caption. It’s on your clipboard.`}
        </p>
        <div className="row" style={{ gap: 8 }}>
          <button className="pill soft" style={{ flex: 1 }} onClick={() => setSent(null)}>
            Send again
          </button>
          <button className="pill soft" style={{ flex: 1 }} onClick={onRemake}>
            Make another
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="send rise">
      <div className="send-top">
        <div className={'send-film ' + format}>
          <video src={url} autoPlay loop playsInline muted={!sound} />
          <button className="send-sound mono" onClick={() => setSound(!sound)} aria-pressed={sound}>
            {sound ? 'sound on' : 'sound off'}
          </button>
        </div>
        <div className="send-side">
          <span className="mono send-kicker">READY · {((blob.size || 0) / 1048576).toFixed(1)} MB</span>
          <h2 style={{ margin: 0 }}>
            Where’s it
            <br />
            <em>going?</em>
          </h2>
        </div>
      </div>

      <div className="send-grid" role="radiogroup" aria-label="Where to send it">
        {DESTS.map((x) => (
          <button
            key={x.id}
            role="radio"
            aria-checked={dest === x.id}
            className={'send-tile' + (dest === x.id ? ' on' : '') + (x.id === 'else' ? ' wide' : '')}
            style={{ ['--tint' as string]: x.tint }}
            onClick={() => {
              haptic()
              setDest(x.id)
            }}
          >
            <span className="send-name">{x.name}</span>
            <span className="send-spec mono">{x.spec}</span>
            <span className="send-pip" aria-hidden="true" />
          </button>
        ))}
      </div>

      {misfit && (
        <button className="send-hint rise" onClick={onFormat}>
          <span>
            {d.name} looks best tall (Story, 9:16). <u>Change format</u>
          </span>
        </button>
      )}

      <label className="field send-caption">
        <span className="row between">
          <span>Caption</span>
          {d.limit > 0 && (
            <span className={'mono' + (caption.length >= d.limit ? ' over' : '')} style={{ fontSize: 10.5 }}>
              {caption.length}/{d.limit}
            </span>
          )}
        </span>
        <textarea className="input" rows={3} value={post} onChange={(ev) => setPost(ev.target.value)} />
        {d.tag && (
          <span className="mono muted" style={{ fontSize: 10.5 }}>
            + {d.tag}
          </span>
        )}
      </label>

      <button className="pill accent send-go" onClick={() => handOver(true, 'shared')}>
        {d.id === 'else' ? 'Send it' : `Send to ${d.name}`}
        <span className="send-arrow" aria-hidden="true" />
      </button>
      <div className="row" style={{ gap: 8 }}>
        <button className="pill soft" style={{ flex: 1 }} onClick={() => (ios && canShare ? handOver(true, 'photos') : (download(), setSent({ d: dest, how: 'saved' })))}>
          {ios ? 'Save to Photos' : 'Save the video'}
        </button>
        <button className="pill soft" style={{ flex: 1 }} onClick={copyCaption}>
          Copy caption
        </button>
      </div>
      <p className="send-foot">
        {note ||
          (canShare
            ? d.id === 'else'
              ? 'Your phone’s app list opens with just the video.'
              : `Your caption is copied, then pick ${d.name} from your apps. Nothing posts until you tap Post there.`
            : 'This browser can’t hand videos to apps, so the video downloads and the caption is copied.')}
        {ios && canShare && !note && ' To save, pick Save Video.'}
      </p>
    </div>
  )
}
