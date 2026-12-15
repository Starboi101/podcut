// podcut: automatic transcripts.
//
// The app POSTs the raw audio file here. This function adds the secret
// Deepgram key (Edge Function secret DEEPGRAM_API_KEY), asks Deepgram Nova-3
// for a transcript with word timings and speakers, and returns a compact
// version of it. The key never reaches the phone.
//
// Signed-in callers (Authorization: Bearer <their access token>) are held to
// their plan's allowance: Free = 1 hour in total, Creator = 10 hours a month
// (public.transcribed_seconds / plan_limits). REQUIRE_SIGNIN switches off the
// old signed-out path once every app sends a token. Also guarded by: allowed
// app addresses (CORS), a file size cap, a per-device hourly limit and a
// daily cap on audio minutes for everyone together.

import { createClient } from 'npm:@supabase/supabase-js@2'

const MAX_BYTES = 80 * 1024 * 1024 // the app splits anything bigger
const PER_CLIENT_PER_HOUR = Number(Deno.env.get('TRANSCRIBE_PER_HOUR') ?? 30)
const REQUIRE_SIGNIN = (Deno.env.get('TRANSCRIBE_REQUIRE_SIGNIN') ?? 'false') === 'true'
const DAILY_MINUTES = Number(Deno.env.get('TRANSCRIBE_DAILY_MINUTES') ?? 600) // ~ $2.60/day at Nova-3 prices

const ALLOWED = [
  /^https:\/\/podcut[a-z0-9-]*\.vercel\.app$/,
  /^https:\/\/starboi101\.github\.io$/i,
  /^http:\/\/localhost(:\d+)?$/,
  /^http:\/\/127\.0\.0\.1(:\d+)?$/,
]

function cors(origin: string | null) {
  const ok = origin && ALLOWED.some((r) => r.test(origin))
  return {
    'Access-Control-Allow-Origin': ok ? origin! : 'null',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-podcut-device, x-audio-seconds',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  }
}

function serviceKey() {
  const k = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (k) return k
  try {
    return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default as string
  } catch {
    return ''
  }
}
const db = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey(), { auth: { persistSession: false } })

async function hash(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('podcut:' + s))
  return Array.from(new Uint8Array(d).slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('')
}

interface DgWord {
  word: string
  punctuated_word?: string
  start: number
  end: number
  confidence: number
  speaker?: number
}
interface DgUtterance {
  start: number
  end: number
  speaker?: number
  transcript: string
  words: DgWord[]
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin')
  const headers = { ...cors(origin), 'Content-Type': 'application/json' }
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers })

  if (req.method === 'OPTIONS') return new Response('ok', { headers })
  if (req.method !== 'POST') return reply(405, { error: 'Use POST' })
  if (!origin || !ALLOWED.some((r) => r.test(origin))) return reply(403, { error: 'This address is not allowed to transcribe' })

  const key = Deno.env.get('DEEPGRAM_API_KEY')
  if (!key) return reply(503, { error: 'Transcription is not set up yet (DEEPGRAM_API_KEY is missing)', code: 'no-key' })

  const size = Number(req.headers.get('content-length') ?? 0)
  if (size > MAX_BYTES) return reply(413, { error: 'This piece of audio is too big', code: 'too-big' })

  // Who is asking, and how much of their allowance is left.
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  let userId: string | null = null
  if (token && token.split('.').length === 3) {
    const { data } = await db.auth.getUser(token)
    userId = data.user?.id ?? null
  }
  if (!userId && REQUIRE_SIGNIN) return reply(401, { error: 'Sign in to get transcripts', code: 'sign-in' })
  if (userId) {
    const [plan, used] = await Promise.all([
      db.rpc('plan_of', { p_user: userId }),
      db.rpc('transcribed_seconds', { p_user: userId }),
    ])
    const { data: lim } = await db.rpc('plan_limits', { p_plan: plan.data ?? 'free' })
    const allowance = Number(lim?.transcribe_seconds ?? 3600)
    const left = allowance - Number(used.data ?? 0)
    const want = Number(req.headers.get('x-audio-seconds') ?? 0) || 0
    if (left <= 0 || want > left + 30)
      return reply(402, { error: 'Not enough transcription time left on your plan', code: 'allowance', left: Math.max(0, left), plan: plan.data ?? 'free' })
  }

  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0]!.trim() || 'unknown'
  const client = await hash(ip + '|' + (req.headers.get('x-podcut-device') ?? ''))

  // Limits.
  const hourAgo = new Date(Date.now() - 3600_000).toISOString()
  const dayAgo = new Date(Date.now() - 86400_000).toISOString()
  const [{ count }, day] = await Promise.all([
    db.from('transcribe_usage').select('id', { count: 'exact', head: true }).eq('client', client).gte('created_at', hourAgo),
    db.from('transcribe_usage').select('seconds').gte('created_at', dayAgo),
  ])
  if ((count ?? 0) >= PER_CLIENT_PER_HOUR) return reply(429, { error: 'Too many transcripts this hour. Try again later.', code: 'rate' })
  const usedMin = (day.data ?? []).reduce((n, r) => n + Number(r.seconds), 0) / 60
  if (usedMin >= DAILY_MINUTES) return reply(429, { error: 'The daily transcription allowance is used up. Try again tomorrow.', code: 'daily' })

  const audio = new Uint8Array(await req.arrayBuffer())
  if (audio.byteLength === 0) return reply(400, { error: 'No audio was sent' })
  if (audio.byteLength > MAX_BYTES) return reply(413, { error: 'This piece of audio is too big', code: 'too-big' })

  const url = new URL(req.url)
  const q = new URLSearchParams({
    model: 'nova-3',
    smart_format: 'true',
    punctuate: 'true',
    diarize: 'true',
    utterances: 'true',
  })
  const lang = url.searchParams.get('language')
  if (lang && /^[a-z]{2,3}(-[A-Za-z]{2,4})?$|^multi$/.test(lang)) q.set('language', lang)
  else q.set('detect_language', 'true')

  const row = { client, user_id: userId, bytes: audio.byteLength, seconds: 0, ok: false }
  let dg: Response
  try {
    dg = await fetch(`https://api.deepgram.com/v1/listen?${q}`, {
      method: 'POST',
      headers: { Authorization: `Token ${key}`, 'Content-Type': req.headers.get('content-type') || 'application/octet-stream' },
      body: audio,
    })
  } catch (e) {
    await db.from('transcribe_usage').insert(row)
    return reply(502, { error: 'Could not reach Deepgram', detail: String(e) })
  }
  if (!dg.ok) {
    const detail = await dg.text()
    await db.from('transcribe_usage').insert(row)
    const code = dg.status === 401 || dg.status === 403 ? 'bad-key' : dg.status === 402 ? 'no-credit' : 'deepgram'
    console.error('deepgram', dg.status, detail.slice(0, 500))
    return reply(502, { error: `Deepgram said no (${dg.status})`, code, detail: detail.slice(0, 300) })
  }

  const json = await dg.json()
  const duration = Number(json?.metadata?.duration ?? 0)
  const alt = json?.results?.channels?.[0]?.alternatives?.[0]
  const utterances: DgUtterance[] = json?.results?.utterances ?? []
  row.seconds = duration
  row.ok = true
  await db.from('transcribe_usage').insert(row)

  // Compact shape: utterances with their words. w = text, s/e = seconds,
  // c = confidence. Speakers are numbers from 0, in order of first speaking.
  const out = {
    duration,
    language: json?.results?.channels?.[0]?.detected_language ?? lang ?? null,
    utterances: utterances.map((u) => ({
      start: u.start,
      end: u.end,
      speaker: u.speaker ?? 0,
      text: u.transcript,
      words: u.words.map((w) => ({ w: w.punctuated_word ?? w.word, s: round(w.start), e: round(w.end), c: round(w.confidence) })),
    })),
    // Fallback when Deepgram returns no utterances (very short audio).
    words: utterances.length ? undefined : (alt?.words ?? []).map((w: DgWord) => ({ w: w.punctuated_word ?? w.word, s: round(w.start), e: round(w.end), c: round(w.confidence), sp: w.speaker ?? 0 })),
  }
  return reply(200, out)
})

const round = (n: number) => Math.round(n * 1000) / 1000
