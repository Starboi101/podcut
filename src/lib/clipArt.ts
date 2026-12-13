// Drawing a social clip frame on a canvas. The same function draws the live
// preview and every frame of the exported video, so what you see is what you
// get.

import type { Line } from './types'
import { COVER_PALETTES } from './util'

export const THEMES = [
  { id: 'kitchen', label: 'Kitchen', bg: '#1E1D1B', ink: '#FAFAF8', accent: '#F0A27C', soft: '#E9C9A8', dim: '#55524C' },
  { id: 'paper', label: 'Paper', bg: '#F3EEE4', ink: '#121211', accent: '#B4441A', soft: '#D9CBB4', dim: '#BDB5A6' },
  { id: 'night', label: 'Night', bg: '#14213D', ink: '#F4F1EA', accent: '#F2C14E', soft: '#4A6FA5', dim: '#3B4A6B' },
  { id: 'moss', label: 'Moss', bg: '#2F3B2C', ink: '#F1EFE6', accent: '#D9E3A5', soft: '#7C8F67', dim: '#56634F' },
  { id: 'rose', label: 'Rose', bg: '#F6D9D1', ink: '#3A1F1A', accent: '#C2412D', soft: '#E9A99A', dim: '#D9A79B' },
] as const

export const FORMATS = [
  { id: 'square', label: 'Square', sub: '1:1 · feed posts', w: 720, h: 720 },
  { id: 'story', label: 'Story', sub: '9:16 · Reels, TikTok, Shorts', w: 720, h: 1280 },
  { id: 'wide', label: 'Wide', sub: '16:9 · YouTube, X', w: 1280, h: 720 },
] as const

export const STYLES = [
  { id: 'cover', label: 'Cover', sub: 'Art + wave' },
  { id: 'quote', label: 'Big quote', sub: 'Words first' },
  { id: 'wave', label: 'Waveform', sub: 'Moving bars' },
  { id: 'poster', label: 'Poster', sub: 'Bold shapes' },
] as const

export const FONTS = [
  { id: 'serif', label: 'Serif', fam: 'Fraunces, Georgia, serif', weight: 600 },
  { id: 'sans', label: 'Sans', fam: 'Inter, system-ui, sans-serif', weight: 600 },
  { id: 'mono', label: 'Mono', fam: "'JetBrains Mono', ui-monospace, monospace", weight: 500 },
] as const

export type FormatId = (typeof FORMATS)[number]['id']
export type StyleId = (typeof STYLES)[number]['id']
export type ThemeId = (typeof THEMES)[number]['id']
export type FontId = (typeof FONTS)[number]['id']
export type CapMode = 'off' | 'line' | 'word'

export interface Look {
  format: FormatId
  style: StyleId
  theme: ThemeId
  accent: string | null
  font: FontId
  cap: CapMode
  showTitle: boolean
}

export const DEFAULT_LOOK: Look = { format: 'story', style: 'cover', theme: 'kitchen', accent: null, font: 'serif', cap: 'line', showTitle: true }

export interface Word {
  t: number // seconds from clip start
  end: number
  text: string
  line: number
}

// Spread each transcript line's words across its time, weighted by length.
export function clipWords(lines: Line[], start: number, end: number): Word[] {
  const out: Word[] = []
  lines.forEach((l, li) => {
    if (l.end <= start || l.start >= end) return
    // Automatic transcripts know exactly when each word is spoken.
    if (l.words?.length) {
      for (const w of l.words) if (w.e > start && w.s < end) out.push({ t: w.s - start, end: w.e - start, text: w.w, line: li })
      return
    }
    const ws = l.text.split(/\s+/).filter(Boolean)
    const total = ws.reduce((n, w) => n + w.length + 1, 0)
    let acc = 0
    ws.forEach((w) => {
      const t0 = l.start + ((l.end - l.start) * acc) / total
      acc += w.length + 1
      const t1 = l.start + ((l.end - l.start) * acc) / total
      if (t1 > start && t0 < end) out.push({ t: t0 - start, end: t1 - start, text: w, line: li })
    })
  })
  return out
}

export interface FrameInput {
  look: Look
  t: number // seconds into the clip
  len: number
  words: Word[]
  peaks: number[] // the clip's part of the waveform, 0..1
  level: number // live loudness 0..1 (for moving bars)
  showName: string
  epTitle: string
  palette: number
}

export function drawFrame(ctx: CanvasRenderingContext2D, W: number, H: number, f: FrameInput) {
  const th = THEMES.find((x) => x.id === f.look.theme)!
  const accent = f.look.accent ?? th.accent
  const font = FONTS.find((x) => x.id === f.look.font)!
  const u = Math.min(W, H) / 100 // one "unit" = 1% of the short side
  const pad = 7 * u
  ctx.save()
  ctx.fillStyle = th.bg
  ctx.fillRect(0, 0, W, H)

  // Poster: big bold shapes behind everything.
  if (f.look.style === 'poster') {
    ctx.fillStyle = accent
    circle(ctx, W * 0.08, H * 1.02, Math.min(W, H) * 0.62)
    ctx.strokeStyle = th.soft
    ctx.lineWidth = 9 * u
    ring(ctx, W * 0.86, H * 0.14, 20 * u)
  }

  let top = pad
  if (f.look.showTitle) {
    const s = 12 * u
    coverArt(ctx, pad, top, s, f.palette)
    ctx.fillStyle = f.look.style === 'poster' ? th.ink : th.ink
    ctx.textBaseline = 'top'
    ctx.font = `600 ${3.6 * u}px Inter, system-ui, sans-serif`
    ctx.globalAlpha = 0.75
    ctx.fillText(f.showName, pad + s + 3 * u, top + 1.5 * u, W - pad * 2 - s - 3 * u)
    ctx.globalAlpha = 1
    ctx.font = `${font.weight} ${4.6 * u}px ${font.fam}`
    ctx.fillText(f.epTitle, pad + s + 3 * u, top + 6.4 * u, W - pad * 2 - s - 3 * u)
    top += s + 5 * u
  }

  const bottomBar = H - pad
  const capH = f.look.cap === 'off' ? 0 : f.look.style === 'quote' ? H * 0.5 : Math.min(H * 0.3, 30 * u)
  const artTop = top
  const artBottom = bottomBar - 6 * u - capH
  const artH = Math.max(0, artBottom - artTop)

  if (f.look.style === 'cover' && artH > 10 * u) {
    const s = Math.min(artH, W - pad * 2) * 0.86
    const x = (W - s) / 2
    const y = artTop + (artH - s) / 2
    ctx.save()
    roundRect(ctx, x, y, s, s, s * 0.06)
    ctx.clip()
    ctx.fillStyle = th.dim
    ctx.fillRect(x, y, s, s)
    ctx.fillStyle = accent
    const pulse = 1 + f.level * 0.05
    circle(ctx, x + s * 0.25, y + s * 0.85, s * 0.62 * pulse)
    ctx.strokeStyle = th.soft
    ctx.lineWidth = s * 0.09
    ring(ctx, x + s * 0.74, y + s * 0.28, s * 0.2)
    ctx.restore()
  }

  if (f.look.style === 'wave' && artH > 10 * u) {
    bars(ctx, pad, artTop + artH * 0.15, W - pad * 2, artH * 0.7, 28, f, accent, th.dim, true)
  }

  // Captions
  if (f.look.cap !== 'off' && f.words.length) {
    const cur = f.words.findIndex((w) => f.t >= w.t && f.t < w.end)
    const idx = cur >= 0 ? cur : f.words.findIndex((w) => w.t > f.t) - 1
    const curWord = f.words[Math.max(0, idx)]!
    const capTop = f.look.style === 'quote' ? artTop : artBottom + 3 * u
    const capBox = { x: pad, y: capTop, w: W - pad * 2, h: f.look.style === 'quote' ? bottomBar - 6 * u - artTop : capH }
    if (f.look.cap === 'word') {
      const size = (f.look.style === 'quote' ? 15 : 11) * u
      ctx.font = `${font.weight} ${size}px ${font.fam}`
      ctx.fillStyle = accent
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      const age = Math.min(1, (f.t - curWord.t) / 0.15)
      const k = 0.85 + 0.15 * easeOut(age)
      ctx.save()
      ctx.translate(W / 2, capBox.y + capBox.h / 2)
      ctx.scale(k, k)
      ctx.fillText(curWord.text, 0, 0, capBox.w)
      ctx.restore()
      ctx.textAlign = 'left'
    } else {
      // Show the words of the current sentence chunk, highlight the spoken one.
      const chunk = chunkAround(f.words, Math.max(0, idx), f.look.style === 'quote' ? 22 : 12)
      let size = (f.look.style === 'quote' ? 7.4 : 5.6) * u
      let lines: Word[][] = []
      for (let tries = 0; tries < 6; tries++) {
        ctx.font = `${font.weight} ${size}px ${font.fam}`
        lines = wrap(ctx, chunk, capBox.w)
        if (lines.length * size * 1.3 <= capBox.h) break
        size *= 0.88
      }
      const lh = size * 1.3
      let y = capBox.y + (f.look.style === 'quote' ? (capBox.h - lines.length * lh) / 2 : 0)
      ctx.textBaseline = 'top'
      for (const ln of lines) {
        const widths = ln.map((w) => ctx.measureText(w.text + ' ').width)
        let x = f.look.style === 'quote' || f.look.format !== 'wide' ? pad + (capBox.w - widths.reduce((a, b) => a + b, 0)) / 2 : pad
        ln.forEach((w, i) => {
          const spoken = w.t <= f.t
          ctx.fillStyle = w === curWord ? accent : spoken ? th.ink : th.dim
          ctx.fillText(w.text, x, y)
          x += widths[i]!
        })
        y += lh
      }
    }
  }

  // Mini wave under the cover art
  if (f.look.style === 'cover') bars(ctx, pad, bottomBar - 11 * u, W - pad * 2, 6 * u, 40, f, accent, th.dim, false)

  // Progress bar
  ctx.fillStyle = th.dim
  roundRect(ctx, pad, bottomBar - 1.2 * u, W - pad * 2, 1.2 * u, 0.6 * u)
  ctx.fill()
  ctx.fillStyle = accent
  roundRect(ctx, pad, bottomBar - 1.2 * u, Math.max(1.2 * u, (W - pad * 2) * Math.min(1, f.t / (f.len || 1))), 1.2 * u, 0.6 * u)
  ctx.fill()
  ctx.restore()
}

function bars(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, n: number, f: FrameInput, on: string, off: string, live: boolean) {
  const gap = w / n
  const bw = gap * 0.6
  for (let i = 0; i < n; i++) {
    const base = f.peaks.length ? f.peaks[Math.floor((i / n) * f.peaks.length)]! : 0.5
    const wobble = live ? 0.55 + 0.45 * Math.abs(Math.sin(f.t * 5 + i * 0.9)) * (0.4 + f.level) : 1
    const bh = Math.max(bw, h * Math.max(0.12, base) * wobble)
    ctx.fillStyle = (i + 0.5) / n <= f.t / (f.len || 1) ? on : off
    roundRect(ctx, x + i * gap, y + (h - bh) / 2, bw, bh, bw / 2)
    ctx.fill()
  }
}

function coverArt(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, palette: number) {
  const p = COVER_PALETTES[palette % COVER_PALETTES.length]!
  ctx.save()
  roundRect(ctx, x, y, s, s, s * 0.16)
  ctx.clip()
  ctx.fillStyle = p.bg
  ctx.fillRect(x, y, s, s)
  ctx.fillStyle = p.a
  circle(ctx, x + s * 0.3, y + s * 0.95, s * 0.62)
  ctx.strokeStyle = p.b
  ctx.lineWidth = s * 0.09
  ring(ctx, x + s * 0.77, y + s * 0.19, s * 0.22)
  ctx.restore()
}

function chunkAround(words: Word[], i: number, size: number) {
  const start = Math.floor(i / size) * size
  return words.slice(start, start + size)
}

function wrap(ctx: CanvasRenderingContext2D, words: Word[], maxW: number) {
  const lines: Word[][] = [[]]
  let w = 0
  for (const word of words) {
    const ww = ctx.measureText(word.text + ' ').width
    if (w + ww > maxW && lines[lines.length - 1]!.length) {
      lines.push([])
      w = 0
    }
    lines[lines.length - 1]!.push(word)
    w += ww
  }
  return lines
}

const easeOut = (x: number) => 1 - Math.pow(1 - x, 3)

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
}
function ring(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.stroke()
}
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

// ---- Video export -------------------------------------------------------------

export const videoMime = () =>
  ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find(
    (m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m),
  ) ?? ''

// Plays the clip once in real time while recording the canvas and the audio.
export async function renderVideo(opts: {
  audioUrl: string
  start: number
  len: number
  look: Look
  frame: Omit<FrameInput, 't' | 'level' | 'look'>
  onProgress: (p: number) => void
}): Promise<Blob> {
  const fmt = FORMATS.find((x) => x.id === opts.look.format)!
  const canvas = document.createElement('canvas')
  canvas.width = fmt.w
  canvas.height = fmt.h
  const ctx = canvas.getContext('2d')!
  const audio = new Audio()
  audio.src = opts.audioUrl
  audio.preload = 'auto'
  await new Promise<void>((res, rej) => {
    audio.oncanplaythrough = () => res()
    audio.onerror = () => rej(new Error('audio'))
    audio.load()
  })
  const ac = new AudioContext()
  const src = ac.createMediaElementSource(audio)
  const dest = ac.createMediaStreamDestination()
  const an = ac.createAnalyser()
  an.fftSize = 512
  src.connect(an)
  src.connect(dest)
  const buf = new Uint8Array(an.fftSize)
  const level = () => {
    an.getByteTimeDomainData(buf)
    let m = 0
    for (const v of buf) m = Math.max(m, Math.abs(v - 128) / 128)
    return Math.min(1, m * 1.6)
  }
  const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()])
  const mime = videoMime()
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 4_000_000 } : undefined)
  const chunks: Blob[] = []
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
  audio.currentTime = opts.start
  await new Promise((r) => (audio.onseeked = r))
  drawFrame(ctx, fmt.w, fmt.h, { ...opts.frame, look: opts.look, t: 0, level: 0 })
  rec.start(500)
  await audio.play()
  await new Promise<void>((resolve) => {
    const tick = () => {
      const t = audio.currentTime - opts.start
      drawFrame(ctx, fmt.w, fmt.h, { ...opts.frame, look: opts.look, t, level: level() })
      opts.onProgress(Math.min(1, t / opts.len))
      if (t >= opts.len || audio.ended) return resolve()
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  audio.pause()
  const done = new Promise<void>((r) => (rec.onstop = () => r()))
  rec.stop()
  await done
  void ac.close()
  return new Blob(chunks, { type: rec.mimeType || mime || 'video/webm' })
}
