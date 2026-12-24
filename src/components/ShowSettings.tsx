import { useEffect, useRef, useState } from 'react'
import { lower, wordsOf } from '../lib/kinds'
import { saveShow, useData } from '../lib/store'
import type { Show } from '../lib/types'
import { haptic } from '../lib/util'
import { Cover } from './Cover'
import { Sheet } from './Sheet'

// Shrink a picked photo to a square 800px JPEG (centre crop), small enough to
// keep with the show and to write into exported files.
async function squareJpeg(file: File, size = 800): Promise<string> {
  const bmp = await createImageBitmap(file)
  const s = Math.min(bmp.width, bmp.height)
  const c = document.createElement('canvas')
  c.width = c.height = size
  c.getContext('2d')!.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, size, size)
  bmp.close()
  return c.toDataURL('image/jpeg', 0.85)
}

// A show's (or series', collection's, notebook's) cover, name and description.
export function ShowSettings({ show, open, onClose }: { show: Show | undefined; open: boolean; onClose: () => void }) {
  const d = useData()
  const [name, setName] = useState('')
  const [about, setAbout] = useState('')
  const [art, setArt] = useState<string | undefined>()
  const [palette, setPalette] = useState(0)
  const [reading, setReading] = useState(false)
  const pick = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!open || !show) return
    setName(show.name)
    setAbout(show.description ?? '')
    setArt(show.art)
    setPalette(show.palette)
  }, [open, show])
  if (!show) return null
  const w = wordsOf(show)
  const n = d.episodes.filter((e) => e.showId === show.id).length
  const save = async () => {
    haptic()
    const { art: _old, description: _d, ...rest } = show
    await saveShow({ ...rest, name: name.trim() || show.name, palette, ...(about.trim() ? { description: about.trim() } : {}), ...(art ? { art } : {}) })
    onClose()
  }
  return (
    <Sheet open={open} onClose={onClose} label={`${w.group} settings`}>
      <h2>{w.group} settings</h2>
      <div className="ss-cover">
        <button className="ss-art" onClick={() => pick.current?.click()} aria-label="Choose a cover picture">
          <Cover palette={palette} art={art} size={112} radius={18} />
          <span className="ss-art-tag mono">{reading ? '…' : art ? 'CHANGE' : 'ADD PHOTO'}</span>
        </button>
        <div className="ss-cover-side">
          <span className="muted" style={{ fontSize: 12 }}>
            {art ? 'Your picture. Or go back to a pattern:' : 'A pattern, or tap the cover for your own picture.'}
          </span>
          <div className="ss-pals">
            {[0, 1, 2, 3, 4, 5].map((p) => (
              <button
                key={p}
                aria-label={`Pattern ${p + 1}`}
                aria-pressed={!art && palette === p}
                className={'ss-pal' + (!art && palette === p ? ' on' : '')}
                onClick={() => {
                  setArt(undefined)
                  setPalette(p)
                }}
              >
                <Cover palette={p} size={30} radius={8} />
              </button>
            ))}
          </div>
        </div>
      </div>
      <input
        ref={pick}
        type="file"
        accept="image/*"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          setReading(true)
          try {
            setArt(await squareJpeg(f))
          } catch {
            /* not a picture the browser can read */
          }
          setReading(false)
        }}
      />
      <label className="field">
        Name
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field">
        Description
        <textarea className="input ss-about" rows={3} value={about} onChange={(e) => setAbout(e.target.value)} placeholder={`What this ${lower(w.group)} is about, in a line or two`} />
      </label>
      <p className="mono" style={{ fontSize: 12 }}>
        {w.label.toUpperCase()} · {n} {lower(n === 1 ? w.item : w.items)} · THE COVER AND DESCRIPTION GO INTO EXPORTED FILES
      </p>
      <button className="pill" onClick={save}>
        Save
      </button>
    </Sheet>
  )
}
