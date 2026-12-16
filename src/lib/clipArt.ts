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
  { id: 'dot', label: 'Record dot', sub: 'Breathes with the voice' },
  { id: 'ripple', label: 'Ripple', sub: 'Rings roll out' },
  { id: 'playhead', label: 'Playhead', sub: 'The wave runs past' },
  { id: 'blocks', label: 'Story blocks', sub: 'Fill as it plays' },
  { id: 'grid', label: 'Dot grid', sub: 'Lights up with sound' },
  { id: 'split', label: 'Split', sub: 'Half in colour' },
  { id: 'drift', label: 'Drift', sub: 'Slow floating shapes' },
  { id: 'notebook', label: 'Notebook', sub: 'Words on a lined page' },
] as const

// Styles where the words are the picture, so captions get most of the frame.
const WORDS_FIRST = new Set<string>(['quote', 'notebook'])

// The small Audilio mark on clips made on the Free plan.
export const MARK_STYLES = ['dot', 'pill', 'made'] as const
export type MarkStyle = (typeof MARK_STYLES)[number]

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
  mark?: boolean // Free plan: small Audilio mark in the corner
  markStyle?: MarkStyle
}

export function drawFrame(ctx: CanvasRenderingContext2D, W: number, H: number, f: FrameInput) {
  const th = THEMES.find((x) => x.id === f.look.theme)!
  const accent = f.look.accent ?? th.accent
  const font = FONTS.find((x) => x.id === f.look.font)!
  const style = f.look.style
  const u = Math.min(W, H) / 100 // one "unit" = 1% of the short side
  const pad = 7 * u
  const wide = W > H * 1.2
  const bottomBar = H - pad
  ctx.save()
  ctx.fillStyle = th.bg
  ctx.fillRect(0, 0, W, H)

  // Poster: big bold shapes behind everything.
  if (style === 'poster') {
    ctx.fillStyle = accent
    circle(ctx, W * 0.08, H * 1.02, Math.min(W, H) * 0.62)
    ctx.strokeStyle = th.soft
    ctx.lineWidth = 9 * u
    ring(ctx, W * 0.86, H * 0.14, 20 * u)
  }

  // Split: one half of the frame in the highlight colour.
  const splitAt = wide ? W * 0.46 : H * 0.5
  if (style === 'split') {
    ctx.fillStyle = accent
    if (wide) ctx.fillRect(0, 0, splitAt, H)
    else ctx.fillRect(0, 0, W, splitAt)
  }

  // Notebook: a red margin line down the side of a lined page.
  if (style === 'notebook') {
    ctx.fillStyle = accent
    ctx.globalAlpha = 0.75
    ctx.fillRect(pad * 0.55, 0, 0.35 * u, H)
    ctx.globalAlpha = 1
  }

  const headW = (style === 'split' && wide ? splitAt : W) - pad * 2
  let top = pad
  if (f.look.showTitle) {
    const s = 12 * u
    coverArt(ctx, pad, top, s, f.palette)
    ctx.fillStyle = style === 'split' ? th.bg : th.ink
    ctx.textBaseline = 'top'
    ctx.font = `600 ${3.6 * u}px Inter, system-ui, sans-serif`
    ctx.globalAlpha = 0.75
    ctx.fillText(f.showName, pad + s + 3 * u, top + 1.5 * u, headW - s - 3 * u)
    ctx.globalAlpha = 1
    ctx.font = `${font.weight} ${4.6 * u}px ${font.fam}`
    ctx.fillText(f.epTitle, pad + s + 3 * u, top + 6.4 * u, headW - s - 3 * u)
    top += s + 5 * u
  }

  // Where the art goes and where the captions go.
  const capOff = f.look.cap === 'off'
  let art: Box
  let cap: Box
  if (style === 'split') {
    if (wide) {
      art = { x: pad, y: top, w: splitAt - pad * 2, h: bottomBar - top }
      cap = { x: splitAt + pad, y: pad, w: W - splitAt - pad * 2, h: bottomBar - 6 * u - pad }
    } else {
      art = { x: pad, y: top, w: W - pad * 2, h: splitAt - top - pad * 0.6 }
      cap = { x: pad, y: splitAt + 5 * u, w: W - pad * 2, h: bottomBar - 6 * u - splitAt - 5 * u }
    }
  } else if (WORDS_FIRST.has(style)) {
    art = { x: pad, y: top, w: W - pad * 2, h: 0 }
    cap = { x: pad, y: top, w: W - pad * 2, h: bottomBar - 6 * u - top }
  } else {
    const capH = capOff ? 0 : Math.min(H * 0.3, 30 * u)
    const artBottom = bottomBar - 6 * u - capH
    art = { x: pad, y: top, w: W - pad * 2, h: Math.max(0, artBottom - top) }
    cap = { x: pad, y: artBottom + 3 * u, w: W - pad * 2, h: capH }
  }
  const progress = Math.min(1, f.t / (f.len || 1))
  const big = art.h > 10 * u

  if (style === 'cover' && big) {
    const s = Math.min(art.h, art.w) * 0.86
    const x = (W - s) / 2
    const y = art.y + (art.h - s) / 2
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

  if (style === 'wave' && big) bars(ctx, art.x, art.y + art.h * 0.15, art.w, art.h * 0.7, 28, f, accent, th.dim, true)

  // Record dot: the onboarding dot, breathing with the voice.
  if (style === 'dot' && big) {
    const r = Math.min(art.w, art.h) * 0.34
    const cx = art.x + art.w / 2
    const cy = art.y + art.h / 2
    ctx.strokeStyle = th.dim
    ctx.lineWidth = 0.7 * u
    ring(ctx, cx, cy, r * (1.2 + f.level * 0.06))
    ctx.fillStyle = accent
    circle(ctx, cx, cy, r * (1 + f.level * 0.06))
    ctx.fillStyle = th.bg
    ctx.font = `500 ${r * 0.26}px 'JetBrains Mono', ui-monospace, monospace`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(clock(f.t), cx, cy)
    ctx.textAlign = 'left'
  }

  // Ripple: rings roll out from a small dot, steady like breathing.
  if (style === 'ripple' && big) {
    const R = Math.min(art.w, art.h) / 2
    const cx = art.x + art.w / 2
    const cy = art.y + art.h / 2
    ctx.strokeStyle = th.soft
    for (let k = 0; k < 4; k++) {
      const p = (f.t * 0.32 + k / 4) % 1
      ctx.globalAlpha = (1 - p) * 0.9
      ctx.lineWidth = u * (0.6 + f.level * 1.4) * (1 - p * 0.5)
      ring(ctx, cx, cy, R * (0.24 + 0.76 * p))
    }
    ctx.globalAlpha = 1
    ctx.fillStyle = accent
    circle(ctx, cx, cy, R * 0.18 * (1 + f.level * 0.12))
  }

  // Playhead: like the app's player, the wave runs past a fixed red line.
  if (style === 'playhead' && big) {
    const cx = art.x + art.w / 2
    const cy = art.y + art.h / 2
    const pps = art.w / 9 // nine seconds across
    const step = 1 / 12
    ctx.lineCap = 'round'
    ctx.lineWidth = 0.5 * u
    for (let tt = 0; tt <= f.len; tt += step) {
      const x = cx + (tt - f.t) * pps
      if (x < art.x || x > art.x + art.w) continue
      const amp = Math.max(0.04, peakAt(f.peaks, tt / (f.len || 1), tt)) * art.h * 0.4
      const edge = Math.min(1, Math.min(x - art.x, art.x + art.w - x) / (art.w * 0.12))
      ctx.globalAlpha = edge
      ctx.strokeStyle = tt <= f.t ? th.ink : th.dim
      ctx.beginPath()
      ctx.moveTo(x, cy - amp)
      ctx.lineTo(x, cy + amp)
      ctx.stroke()
    }
    ctx.globalAlpha = 1
    ctx.lineCap = 'butt'
    ctx.fillStyle = accent
    ctx.fillRect(cx - 0.4 * u, art.y, 0.8 * u, art.h)
    circle(ctx, cx, art.y, 1.8 * u)
  }

  // Story blocks: the clip as five blocks that fill in turn.
  if (style === 'blocks' && big) {
    const n = 5
    const h = Math.min((art.h / n) * 0.64, 10 * u)
    const gap = Math.min((art.h - h * n) / (n - 1), h * 0.6)
    const y0 = art.y + (art.h - (h * n + gap * (n - 1))) / 2
    for (let k = 0; k < n; k++) {
      let avg = 0
      for (let j = 0; j < 6; j++) avg += peakAt(f.peaks, (k + j / 6) / n, k * 3 + j) / 6
      const w = art.w * (0.42 + 0.58 * Math.min(1, avg * 1.3))
      const y = y0 + k * (h + gap)
      const fill = Math.max(0, Math.min(1, (progress - k / n) * n))
      const now = fill > 0 && fill < 1
      const hh = h * (now ? 1 + f.level * 0.12 : 1)
      ctx.fillStyle = th.dim
      roundRect(ctx, art.x, y + (h - hh) / 2, w, hh, hh / 2)
      ctx.fill()
      if (fill > 0) {
        ctx.save()
        ctx.clip()
        ctx.fillStyle = accent
        ctx.fillRect(art.x, y - h, w * fill, h * 3)
        ctx.restore()
      }
    }
  }

  // Dot grid: columns of dots light up with the sound.
  if (style === 'grid' && big) {
    const cols = Math.max(8, Math.round(art.w / (6.4 * u)))
    const rows = Math.max(3, Math.min(11, Math.round(art.h / (6.4 * u))))
    const sp = Math.min(art.w / cols, art.h / rows)
    const x0 = art.x + (art.w - sp * cols) / 2 + sp / 2
    const y0 = art.y + (art.h - sp * rows) / 2 + sp / 2
    for (let c = 0; c < cols; c++) {
      const pos = (c + 0.5) / cols
      const done = pos <= progress
      const here = Math.abs(pos - progress) < 1 / cols
      let amp = peakAt(f.peaks, pos, c)
      if (here) amp = Math.min(1, amp + f.level * 0.4)
      const lit = Math.max(1, Math.round(amp * rows))
      for (let r = 0; r < rows; r++) {
        const on = Math.abs(r - (rows - 1) / 2) < lit / 2
        ctx.fillStyle = on ? (done ? accent : th.soft) : th.dim
        ctx.globalAlpha = on && !done ? 0.45 : 1
        circle(ctx, x0 + c * sp, y0 + r * sp, sp * (on ? 0.3 : 0.16))
        ctx.globalAlpha = 1
      }
    }
  }

  // Split: a big circle in the background colour sits in the coloured half.
  if (style === 'split') {
    const box = wide ? { x: 0, y: 0, w: splitAt, h: H } : { x: 0, y: 0, w: W, h: splitAt }
    ctx.save()
    ctx.beginPath()
    ctx.rect(box.x, box.y, box.w, box.h)
    ctx.clip()
    const r = Math.min(box.w, box.h) * 0.42
    ctx.fillStyle = th.bg
    circle(ctx, box.x + box.w * 0.78, box.y + box.h - r * 0.55, r * (1 + f.level * 0.04))
    ctx.strokeStyle = th.bg
    ctx.lineWidth = 2.2 * u
    ring(ctx, box.x + box.w * (wide ? 0.28 : 0.2), box.y + box.h * (wide ? 0.72 : 0.78), r * 0.28)
    ctx.restore()
  }

  // Drift: three soft shapes float slowly.
  if (style === 'drift' && big) {
    const m = Math.min(art.w, art.h)
    const wob = (a: number, b: number) => Math.sin(f.t * a + b) * 2.4 * u
    ctx.fillStyle = th.dim
    circle(ctx, art.x + art.w * 0.3 + wob(0.5, 1), art.y + art.h * 0.62 + wob(0.4, 2), m * 0.3)
    ctx.save()
    ctx.translate(art.x + art.w * 0.62 + wob(0.35, 3), art.y + art.h * 0.36 + wob(0.45, 4))
    ctx.rotate(-0.5 + Math.sin(f.t * 0.25) * 0.12)
    ctx.fillStyle = th.soft
    roundRect(ctx, -m * 0.3, -m * 0.09, m * 0.6, m * 0.18, m * 0.09)
    ctx.fill()
    ctx.restore()
    ctx.fillStyle = accent
    circle(ctx, art.x + art.w * 0.68 + wob(0.6, 5), art.y + art.h * 0.7 + wob(0.5, 6), m * 0.16 * (1 + f.level * 0.08))
  }

  // Captions
  const rule = (y: number) => {
    ctx.fillStyle = th.dim
    ctx.globalAlpha = 0.7
    ctx.fillRect(0, y, W, Math.max(1, 0.22 * u))
    ctx.globalAlpha = 1
  }
  if (style === 'notebook' && (capOff || f.look.cap === 'word' || !f.words.length)) {
    for (let y = top + 9 * u; y < bottomBar - 6 * u; y += 9.6 * u) rule(y)
  }
  if (!capOff && f.words.length) {
    const cur = f.words.findIndex((w) => f.t >= w.t && f.t < w.end)
    const idx = cur >= 0 ? cur : f.words.findIndex((w) => w.t > f.t) - 1
    const curWord = f.words[Math.max(0, idx)]!
    const wordsFirst = WORDS_FIRST.has(style)
    if (f.look.cap === 'word') {
      const size = (wordsFirst || style === 'split' ? 15 : 11) * u
      ctx.font = `${font.weight} ${size}px ${font.fam}`
      ctx.fillStyle = accent
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      const age = Math.min(1, (f.t - curWord.t) / 0.15)
      const k = 0.85 + 0.15 * easeOut(age)
      ctx.save()
      ctx.translate(cap.x + cap.w / 2, cap.y + cap.h / 2)
      ctx.scale(k, k)
      ctx.fillText(curWord.text, 0, 0, cap.w)
      ctx.restore()
      ctx.textAlign = 'left'
    } else {
      // Show the words of the current sentence chunk, highlight the spoken one.
      const chunk = chunkAround(f.words, Math.max(0, idx), wordsFirst ? 22 : style === 'split' ? 16 : 12)
      let size = (wordsFirst ? 7.4 : style === 'split' ? 6.4 : 5.6) * u
      let lines: Word[][] = []
      for (let tries = 0; tries < 6; tries++) {
        ctx.font = `${font.weight} ${size}px ${font.fam}`
        lines = wrap(ctx, chunk, cap.w - (style === 'notebook' ? 2 * u : 0))
        if (lines.length * size * 1.3 <= cap.h) break
        size *= 0.88
      }
      const lh = size * (style === 'notebook' ? 1.45 : 1.3)
      const left = style === 'notebook' || (style === 'split' && wide)
      let y = cap.y + (style === 'quote' || style === 'split' ? (cap.h - lines.length * lh) / 2 : style === 'notebook' ? 2 * u : 0)
      if (style === 'notebook') for (let ry = y + size * 1.15; ry < bottomBar - 6 * u; ry += lh) rule(ry)
      ctx.textBaseline = 'top'
      for (const ln of lines) {
        const widths = ln.map((w) => ctx.measureText(w.text + ' ').width)
        let x = left ? cap.x + (style === 'notebook' ? 1 * u : 0) : style === 'quote' || f.look.format !== 'wide' ? cap.x + (cap.w - widths.reduce((a, b) => a + b, 0)) / 2 : cap.x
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
  if (style === 'cover') bars(ctx, pad, bottomBar - 11 * u, W - pad * 2, 6 * u, 40, f, accent, th.dim, false)

  // Progress bar
  const barX = style === 'split' && wide ? splitAt + pad : pad
  const barW = W - pad - barX
  ctx.fillStyle = th.dim
  roundRect(ctx, barX, bottomBar - 1.2 * u, barW, 1.2 * u, 0.6 * u)
  ctx.fill()
  ctx.fillStyle = accent
  roundRect(ctx, barX, bottomBar - 1.2 * u, Math.max(1.2 * u, barW * progress), 1.2 * u, 0.6 * u)
  ctx.fill()

  if (f.mark) drawMark(ctx, W - pad, bottomBar + 3.4 * u, u, th.ink, accent, th.dim, f.markStyle ?? 'dot')
  ctx.restore()
}

// "● Audilio", small, under the progress bar on the right.
function drawMark(ctx: CanvasRenderingContext2D, right: number, cy: number, u: number, ink: string, accent: string, dim: string, kind: MarkStyle) {
  ctx.save()
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'right'
  const size = 2.6 * u
  ctx.font = `600 ${size}px Inter, system-ui, sans-serif`
  const label = kind === 'made' ? 'Made with Audilio' : 'Audilio'
  const tw = ctx.measureText(label).width
  if (kind === 'pill') {
    const h = size * 1.9
    const w = tw + size * 2.6
    ctx.fillStyle = dim
    ctx.globalAlpha = 0.55
    roundRect(ctx, right - w, cy - h / 2, w, h, h / 2)
    ctx.fill()
    ctx.globalAlpha = 1
    ctx.fillStyle = accent
    circle(ctx, right - w + size * 0.95, cy, size * 0.3)
    ctx.fillStyle = ink
    ctx.fillText(label, right - size * 0.75, cy)
  } else {
    ctx.globalAlpha = 0.7
    ctx.fillStyle = ink
    ctx.fillText(label, right, cy)
    ctx.globalAlpha = 1
    if (kind === 'dot') {
      ctx.fillStyle = accent
      circle(ctx, right - tw - size * 0.55, cy, size * 0.3)
    }
  }
  ctx.restore()
}

interface Box {
  x: number
  y: number
  w: number
  h: number
}

// Loudness at a point of the clip (0..1); a gentle made-up shape when there's no waveform.
function peakAt(peaks: number[], pos: number, seed: number) {
  if (peaks.length) return peaks[Math.min(peaks.length - 1, Math.max(0, Math.floor(pos * peaks.length)))]!
  return 0.35 + 0.3 * Math.abs(Math.sin(seed * 1.7)) * Math.abs(Math.cos(seed * 0.6))
}

const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`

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
