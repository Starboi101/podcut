// Export a finished piece as a clean file for podcast apps or YouTube.
// "Clean" means: silence trimmed off both ends, the level set to what each
// platform expects (loudness, measured the way they measure it), and peaks kept
// safely under the top so nothing distorts after their own encoding.
// The encoders (MP3, AAC, H.264) are only loaded when someone exports.

import { toWav } from './edit'
import { COVER_PALETTES } from './util'
import type { Line, Show } from './types'

export type ExportTarget = 'podcast' | 'youtube' | 'master'

export const TARGETS: Record<ExportTarget, { label: string; sub: string; lufs: number; ext: string }> = {
  podcast: { label: 'Podcast apps', sub: 'MP3 for Spotify, Apple Podcasts and any host', lufs: -16, ext: 'mp3' },
  youtube: { label: 'YouTube', sub: 'A video with your cover and the words as they’re said', lufs: -14, ext: 'mp4' },
  master: { label: 'Master WAV', sub: 'Full quality, for a desktop editor or archive', lufs: -16, ext: 'wav' },
}

// ---- Loudness ------------------------------------------------------------------

// Integrated loudness (LUFS) as in ITU-R BS.1770: K-weighting, 400 ms blocks,
// absolute and relative gates.
export async function loudness(buf: AudioBuffer): Promise<number> {
  const ctx = new OfflineAudioContext(buf.numberOfChannels, buf.length, buf.sampleRate)
  const src = ctx.createBufferSource()
  src.buffer = buf
  // The two K-weighting filters, with the standard's own constants, worked out
  // for this sample rate.
  const fs = buf.sampleRate
  const shelfK = (() => {
    const A = Math.pow(10, 3.99984385397 / 40)
    const w = (2 * Math.PI * 1681.9744509555319) / fs
    const al = Math.sin(w) / (2 * 0.7071752369554193)
    const c = Math.cos(w)
    const r = 2 * Math.sqrt(A) * al
    return ctx.createIIRFilter([A * (A + 1 + (A - 1) * c + r), -2 * A * (A - 1 + (A + 1) * c), A * (A + 1 + (A - 1) * c - r)], [A + 1 - (A - 1) * c + r, 2 * (A - 1 - (A + 1) * c), A + 1 - (A - 1) * c - r])
  })()
  const highK = (() => {
    const w = (2 * Math.PI * 38.13547087613982) / fs
    const al = Math.sin(w) / (2 * 0.5003270373253953)
    const c = Math.cos(w)
    return ctx.createIIRFilter([(1 + c) / 2, -(1 + c), (1 + c) / 2], [1 + al, -2 * c, 1 - al])
  })()
  src.connect(shelfK).connect(highK).connect(ctx.destination)
  src.start()
  const k = await ctx.startRendering()
  const block = Math.floor(0.4 * k.sampleRate)
  const step = Math.floor(block / 4)
  const chans = Array.from({ length: k.numberOfChannels }, (_, c) => k.getChannelData(c))
  const powers: number[] = []
  for (let at = 0; at + block <= k.length; at += step) {
    let z = 0
    for (const ch of chans) {
      let s = 0
      for (let i = at; i < at + block; i += 2) s += ch[i]! * ch[i]!
      z += s / (block / 2)
    }
    powers.push(z)
  }
  const lufsOf = (p: number) => -0.691 + 10 * Math.log10(p)
  const abs = powers.filter((p) => lufsOf(p) > -70)
  if (!abs.length) return -70
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
  const rel = lufsOf(mean(abs)) - 10
  const gated = abs.filter((p) => lufsOf(p) > rel)
  return lufsOf(mean(gated.length ? gated : abs))
}

// Where sound starts and stops (ignoring the hiss of an empty room).
function soundEdges(buf: AudioBuffer): [number, number] {
  const ch = buf.getChannelData(0)
  const win = Math.floor(buf.sampleRate * 0.02)
  const n = Math.floor(ch.length / win)
  const level = new Float32Array(n)
  let top = 0
  for (let i = 0; i < n; i++) {
    let m = 0
    for (let j = i * win; j < (i + 1) * win; j += 4) m = Math.max(m, Math.abs(ch[j]!))
    level[i] = m
    top = Math.max(top, m)
  }
  const thr = top * 0.03
  let a = 0
  while (a < n && level[a]! < thr) a++
  let b = n - 1
  while (b > a && level[b]! < thr) b--
  return [Math.max(0, a * win - buf.sampleRate * 0.25), Math.min(ch.length, (b + 1) * win + buf.sampleRate * 0.5)]
}

export interface CleanReport {
  before: number // LUFS
  after: number
  trimmed: number // seconds taken off the ends
  start: number // seconds taken off the start
}

// Trim, level and limit. Returns a new buffer (stereo at 44.1 kHz in, same out).
export async function clean(buf: AudioBuffer, lufs: number): Promise<{ buf: AudioBuffer; report: CleanReport }> {
  const [a, b] = soundEdges(buf)
  const n = Math.max(1, Math.floor(b - a))
  const chans = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c).slice(Math.floor(a), Math.floor(a) + n))
  const trimmed = new AudioBuffer({ length: n, numberOfChannels: chans.length, sampleRate: buf.sampleRate })
  chans.forEach((ch, c) => trimmed.copyToChannel(ch, c))
  const before = await loudness(trimmed)
  const gain = Math.pow(10, (lufs - before) / 20)
  limit(chans, gain, buf.sampleRate, Math.pow(10, -1.5 / 20))
  // Soft edges so the file doesn't start or end on a click.
  const edge = Math.min(n / 2, Math.floor(buf.sampleRate * 0.015))
  for (const ch of chans)
    for (let i = 0; i < edge; i++) {
      ch[i] = ch[i]! * (i / edge)
      ch[n - 1 - i] = ch[n - 1 - i]! * (i / edge)
    }
  const out = new AudioBuffer({ length: n, numberOfChannels: chans.length, sampleRate: buf.sampleRate })
  chans.forEach((ch, c) => out.copyToChannel(ch, c))
  return { buf: out, report: { before, after: await loudness(out), trimmed: (buf.length - n) / buf.sampleRate, start: Math.floor(a) / buf.sampleRate } }
}

// Apply `gain`, then a look-ahead peak limiter that keeps every sample under
// `ceiling`: it sees a peak coming 5 ms early and eases down to meet it.
function limit(chans: Float32Array[], gain: number, rate: number, ceiling: number) {
  const n = chans[0]!.length
  const look = Math.floor(rate * 0.005)
  const release = Math.exp(-1 / (rate * 0.08))
  // Gain each sample needs on its own...
  const need = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    let m = 0
    for (const ch of chans) m = Math.max(m, Math.abs(ch[i]! * gain))
    need[i] = m > ceiling ? ceiling / m : 1
  }
  // ...the lowest within the look-ahead window (a simple sliding minimum)...
  const win = new Float32Array(n)
  const dq: number[] = []
  for (let i = 0; i < n + look; i++) {
    if (i < n) {
      while (dq.length && need[dq[dq.length - 1]!]! >= need[i]!) dq.pop()
      dq.push(i)
    }
    const j = i - look
    if (j >= 0) {
      while (dq.length && dq[0]! < j - look) dq.shift()
      win[j] = need[dq[0]!]!
    }
  }
  // ...then a smooth envelope: instant down, slow back up.
  let g = 1
  for (let i = 0; i < n; i++) {
    g = win[i]! < g ? win[i]! : win[i]! + (g - win[i]!) * release
    const k = gain * g
    for (const ch of chans) ch[i] = Math.max(-ceiling, Math.min(ceiling, ch[i]! * k))
  }
}

// Make sure a buffer is stereo at 44.1 kHz (what every target wants).
export async function standard(buf: AudioBuffer): Promise<AudioBuffer> {
  if (buf.sampleRate === 44100 && buf.numberOfChannels === 2) return buf
  const ctx = new OfflineAudioContext(2, Math.ceil(buf.duration * 44100), 44100)
  const src = ctx.createBufferSource()
  src.buffer = buf
  src.connect(ctx.destination)
  src.start()
  return ctx.startRendering()
}

// ---- Cover picture -------------------------------------------------------------------

// The show's cover as a square picture (its own art, or the generated one).
export async function coverCanvas(show: Show | undefined, size: number): Promise<HTMLCanvasElement> {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')!
  if (show?.art) {
    const img = new Image()
    img.src = show.art
    await img.decode().catch(() => {})
    g.drawImage(img, 0, 0, size, size)
    return c
  }
  const p = COVER_PALETTES[(show?.palette ?? 0) % COVER_PALETTES.length]!
  const L = [
    { ax: -0.33, ay: 0.33, bx: 0.48, by: -0.1 },
    { ax: 0.25, ay: -0.58, bx: 0.08, by: 0.5 },
    { ax: -0.5, ay: -0.42, bx: 0.47, by: 0.42 },
  ][(show?.palette ?? 0) % 3]!
  g.fillStyle = p.bg
  g.fillRect(0, 0, size, size)
  const big = size * 1.25
  g.fillStyle = p.a
  g.beginPath()
  g.arc(L.ax * size + big / 2, L.ay * size + size * 0.2 + big / 2, big / 2, 0, Math.PI * 2)
  g.fill()
  const ring = size * 0.58
  const w = Math.max(3, size * 0.09)
  g.strokeStyle = p.b
  g.lineWidth = w
  g.beginPath()
  g.arc(L.bx * size + ring / 2, L.by * size + ring / 2, ring / 2 - w / 2, 0, Math.PI * 2)
  g.stroke()
  return c
}

const jpegBytes = async (c: HTMLCanvasElement) => new Uint8Array(await (await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.88))).arrayBuffer())

// ---- Encoding -------------------------------------------------------------------------

export interface ExportJob {
  target: ExportTarget
  audio: AudioBuffer // the mix, any rate
  cleanUp: boolean
  show?: Show
  title: string
  lines: Line[] // transcript of what is exported, for the YouTube captions
  onProgress?: (f: number, stage: string) => void
}

export async function runExport(job: ExportJob): Promise<{ blob: Blob; name: string; report: CleanReport | null }> {
  const t = TARGETS[job.target]
  const say = job.onProgress ?? (() => {})
  say(0.02, 'Getting the mix ready')
  let buf = await standard(job.audio)
  let report: CleanReport | null = null
  let shift = 0
  if (job.cleanUp) {
    say(0.08, 'Setting the level')
    const r = await clean(buf, t.lufs)
    buf = r.buf
    report = r.report
    shift = r.report.start
  }
  const safe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 80) || 'Audilio'
  const name = `${job.show && !job.show.single ? safe(job.show.name) + ' - ' : ''}${safe(job.title)}.${t.ext}`
  if (job.target === 'master') {
    say(0.9, 'Writing the file')
    return { blob: toWav(buf), name, report }
  }
  const mb = await import('mediabunny')
  const chunk = (from: number, secs: number) => {
    const a = Math.floor(from * buf.sampleRate)
    const n = Math.min(buf.length - a, Math.floor(secs * buf.sampleRate))
    const out = new AudioBuffer({ length: Math.max(1, n), numberOfChannels: 2, sampleRate: buf.sampleRate })
    for (let c = 0; c < 2; c++) out.copyToChannel(buf.getChannelData(c).subarray(a, a + n), c)
    return out
  }
  const tags = {
    title: job.title,
    ...(job.show && !job.show.single ? { album: job.show.name, artist: job.show.name } : {}),
    ...(job.show?.description ? { comment: job.show.description, description: job.show.description } : {}),
    images: [{ data: await jpegBytes(await coverCanvas(job.show, 1400)), mimeType: 'image/jpeg', kind: 'coverFront' as const }],
  }

  if (job.target === 'podcast') {
    if (!(await mb.canEncodeAudio('mp3'))) (await import('@mediabunny/mp3-encoder')).registerMp3Encoder()
    const output = new mb.Output({ format: new mb.Mp3OutputFormat(), target: new mb.BufferTarget() })
    const src = new mb.AudioBufferSource({ codec: 'mp3', bitrate: 128_000 })
    output.addAudioTrack(src)
    output.setMetadataTags(tags)
    await output.start()
    for (let at = 0; at < buf.duration; at += 10) {
      await src.add(chunk(at, 10))
      say(0.15 + 0.83 * Math.min(1, (at + 10) / buf.duration), 'Making the MP3')
    }
    await output.finalize()
    return { blob: new Blob([output.target.buffer!], { type: 'audio/mpeg' }), name, report }
  }

  // YouTube: a still video of the cover and title, with the line being said.
  if (!(await mb.canEncodeAudio('aac'))) (await import('@mediabunny/aac-encoder')).registerAacEncoder()
  const W = 1920
  const H = 1080
  const vcodec = (await mb.canEncodeVideo('avc', { width: W, height: H })) ? 'avc' : (await mb.canEncodeVideo('vp9', { width: W, height: H })) ? 'vp9' : null
  if (!vcodec) throw new Error('This browser can’t make video. Try Chrome or Safari, or export for podcast apps.')
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const cover = await coverCanvas(job.show, 640)
  const draw = frameDrawer(canvas, cover, job, buf.duration)
  const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() })
  const video = new mb.CanvasSource(canvas, { codec: vcodec, bitrate: 2_000_000, keyFrameInterval: 4 })
  const audio = new mb.AudioBufferSource({ codec: 'aac', bitrate: 192_000 })
  output.addVideoTrack(video, { frameRate: 1 })
  output.addAudioTrack(audio)
  output.setMetadataTags(tags)
  await output.start()
  const secs = Math.ceil(buf.duration)
  for (let i = 0; i < secs; i++) {
    draw(i + shift)
    await video.add(i, 1)
    await audio.add(chunk(i, 1))
    if (i % 5 === 0) say(0.15 + 0.83 * (i / secs), 'Making the video')
  }
  await output.finalize()
  return { blob: new Blob([output.target.buffer!], { type: 'video/mp4' }), name, report }
}

// One frame of the YouTube video at time t: flat cream page, the cover, the
// show and title, the line being said, and a thin red line for how far along.
function frameDrawer(canvas: HTMLCanvasElement, cover: HTMLCanvasElement, job: ExportJob, total: number) {
  const g = canvas.getContext('2d')!
  const W = canvas.width
  const H = canvas.height
  const red = '#E8542A'
  const lineAt = (t: number) => job.lines.find((l) => t >= l.start && t < l.end)
  const wrap = (text: string, max: number) => {
    const out: string[] = []
    let cur = ''
    for (const w of text.split(/\s+/)) {
      const next = cur ? cur + ' ' + w : w
      if (g.measureText(next).width > max && cur) {
        out.push(cur)
        cur = w
      } else cur = next
    }
    if (cur) out.push(cur)
    return out
  }
  return (t: number) => {
    g.fillStyle = '#F4EFE8'
    g.fillRect(0, 0, W, H)
    const cs = 560
    const cx = 150
    const cy = (H - cs) / 2 - 40
    g.save()
    g.beginPath()
    g.roundRect(cx, cy, cs, cs, 36)
    g.clip()
    g.drawImage(cover, cx, cy, cs, cs)
    g.restore()
    const tx = cx + cs + 110
    const tw = W - tx - 150
    g.fillStyle = '#8A857C'
    g.font = '500 34px Inter, system-ui, sans-serif'
    g.fillText(job.show && !job.show.single ? job.show.name : '', tx, cy + 40)
    g.fillStyle = '#121211'
    g.font = '600 64px Fraunces, Georgia, serif'
    const title = wrap(job.title, tw).slice(0, 2)
    title.forEach((l, i) => g.fillText(l, tx, cy + 130 + i * 76))
    const line = lineAt(t)
    if (line) {
      g.font = 'italic 400 46px Fraunces, Georgia, serif'
      g.fillStyle = '#3A3833'
      wrap(line.text, tw)
        .slice(0, 4)
        .forEach((l, i) => g.fillText(l, tx, cy + 160 + title.length * 76 + 40 + i * 60))
    }
    // Progress: a thin track, red so far, and the record dot at the head.
    const py = H - 150
    g.fillStyle = '#DED8CE'
    g.fillRect(150, py, W - 300, 4)
    const x = 150 + (W - 300) * Math.min(1, t / Math.max(1, total))
    g.fillStyle = red
    g.fillRect(150, py, x - 150, 4)
    g.beginPath()
    g.arc(x, py + 2, 12, 0, Math.PI * 2)
    g.fill()
  }
}
