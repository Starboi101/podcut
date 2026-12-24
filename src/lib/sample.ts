// Demo shows so the app can be explored before any real audio exists. They
// load automatically the first time the app opens and can be cleared from the
// Library. The audio is a synthetic reading of each transcript, made ahead of
// time by scripts/demo-voices from demoScript.json; demoTakes.json holds each
// recording's length, waveform and exact word times.

import script from './demoScript.json'
import takes from './demoTakes.json'
import { loadDoc } from './edit'
import { accountSettled, createEpisode, createShow, deleteShow, demoAudioKey, getAudio, getData, isToneAudio, saveEpisode, saveIdea, saveNote, saveShow, saveVersion } from './store'
import type { Episode, Idea, Line, Show, TWord, Version } from './types'
import { readJSON, uid } from './util'

const DEMO_KEY = 'podcut.demoShows'
const SEEN_KEY = 'podcut.demoSeen'
const day = 86400000

// Demo shows carry demo: true (older phones also listed them in localStorage).
export const demoShowIds = (): string[] => [
  ...new Set([...getData().shows.filter((s) => s.demo && s.ownerId === getData().me.id).map((s) => s.id), ...readJSON<string[]>(DEMO_KEY, [])]),
]

type CutTake = keyof typeof script.cuts
type MemoTake = keyof typeof script.memos
interface Take {
  duration: number
  peaks: number[]
  words?: [number, number][][] // for each line, each word's start and end
}
const takeOf = (id: CutTake | MemoTake) => (takes as unknown as Record<string, Take>)[id]!

// Which reading belongs to which voice memo.
const MEMO_TITLES: Record<string, MemoTake> = {
  'Cold open: the kettle': 'memo-kettle',
  'Sound of the storm, recorded from the porch': 'memo-storm',
  'What if the episode is told backwards': 'memo-backwards',
  'Test read: the storm paragraph': 'memo-test-read',
  'Sound of the proving room, recorded on site': 'memo-proving-room',
  'Two kids arguing about the moon': 'memo-tram',
}

const sound = (id: CutTake | MemoTake) => ({ audioKey: demoAudioKey(id), mime: 'audio/mpeg', duration: takeOf(id).duration, peaks: takeOf(id).peaks })

function transcriptOf(id: CutTake): Line[] {
  const { words } = takeOf(id)
  return script.cuts[id].rows.map(([speaker, text], i) => {
    const w: TWord[] = text!.split(' ').map((word, k) => ({ w: word, s: words![i]![k]![0], e: words![i]![k]![1] }))
    return { start: w[0]!.s, end: w.at(-1)!.e, speaker: speaker!, text: text!, words: w }
  })
}

async function version(ep: Episode, n: number, take: CutTake, summary: string, age: number): Promise<Version> {
  const v: Version = {
    id: uid(),
    episodeId: ep.id,
    number: n,
    summary,
    fileName: `${ep.title.split('·')[0]!.trim().toLowerCase().replace(/\s+/g, '')}_cut_v${n}.mp3`,
    ...sound(take),
    transcript: transcriptOf(take),
    transcriptStatus: 'done',
    createdAt: Date.now() - age,
  }
  await saveVersion(v)
  return v
}

async function idea(show: Show, ep: Episode, kind: Idea['kind'], title: string, body: string, opts: { take?: MemoTake; author?: string; use?: boolean; age?: number; notes?: [string, string][] } = {}) {
  const me = getData().me
  await saveIdea({
    id: uid(),
    showId: show.id,
    episodeId: ep.id,
    ownerId: me.id,
    author: opts.author ?? me.name,
    kind,
    title,
    body,
    ...(opts.take ? sound(opts.take) : { audioKey: null, mime: null, duration: 0, peaks: [] }),
    useInEpisode: !!opts.use,
    notes: (opts.notes ?? []).map(([author, text], i) => ({ id: uid(), author, text, createdAt: Date.now() - i * 3600000 })),
    createdAt: Date.now() - (opts.age ?? 0),
  })
}

export async function loadExample() {
  const me = getData().me
  const mark = async (s: Show) => {
    await saveShow({ ...s, demo: true })
    localStorage.setItem(DEMO_KEY, JSON.stringify([...demoShowIds(), s.id]))
  }
  const note = (epId: string, v: Version, line: number, author: string, text: string, done = false, owner = false) =>
    saveNote({ id: uid(), episodeId: epId, versionId: v.id, at: v.transcript[line]!.start, quote: v.transcript[line]!.text, author, authorIsOwner: owner, text, done, createdAt: v.createdAt + 3600000 })

  // ---- Show 1: Kitchen Radio -------------------------------------------------
  const kr = await createShow('Kitchen Radio', 0)
  await mark(kr)

  const ep1 = await createEpisode(kr.id, 'Ep 01 · Cold Open + Interview Rough', 'cut')
  const v1 = await version(ep1, 1, 'kitchen-1', 'First assembly.', 9 * day)
  const v2 = await version(ep1, 2, 'kitchen-2', 'Cut the drive to the coast.\nAdded the shipping forecast line.\nTemp pickup before the storm.', 3 * day)
  const v3 = await version(ep1, 3, 'kitchen-3', 'Opened on the kettle instead of the tape.\nReplaced the shoebox tangent with one line.\nNew ending: the radio comes back on.', 2 * 3600000)
  await note(ep1.id, v1, 7, 'Dana, editor', 'cut this tangent. the shoebox story slows the cold open.')
  await note(ep1.id, v1, 2, 'Sam, producer', 'needs room tone under this. too dry.')
  await note(ep1.id, v1, 4, 'Dana, editor', 'love this line, keep it.')
  await note(ep1.id, v1, 0, 'Sam, producer', 'open is great. keep it exactly like this.', true)
  await note(ep1.id, v2, 4, 'Jo, co-host', 'this is the best line in the episode')
  await note(ep1.id, v2, 9, me.name, 'temp pickup from my phone. re-record on the main mic.', false, true)
  await note(ep1.id, v3, 10, 'Dana, editor', 'new ending works. maybe 2 seconds more silence before it?')
  await saveEpisode({ ...ep1, liveVersionId: v3.id, updatedAt: Date.now() - 2 * 3600000 })

  const ep2 = await createEpisode(kr.id, 'Ep 02 · The storm episode', 'ideas')
  await idea(kr, ep2, 'memo', 'Cold open: the kettle', 'Start on the kettle, not the radio. Let it run long before anyone speaks.', { take: 'memo-kettle', use: true, age: day, notes: [['Sam', 'yes. 20 seconds of kettle minimum']] })
  await idea(kr, ep2, 'memo', 'Sound of the storm, recorded from the porch', 'Rain on the tin roof. Could sit under the whole second half.', { take: 'memo-storm', author: 'Sam', age: 2 * day })
  await idea(kr, ep2, 'text', 'Questions for the guest', 'Where were you when the power went?\nWhat did the house sound like after?\nDo you still keep a radio on?', { use: true, age: day / 2 })
  await idea(kr, ep2, 'memo', 'What if the episode is told backwards', 'Start the morning after, then rewind to the storm.', { take: 'memo-backwards', age: 3 * 3600000, notes: [['Jo', 'risky but I love it'], ['Sam', 'only if the ending still lands']] })

  const ep0 = await createEpisode(kr.id, 'Ep 00 · Trailer', 'edit')
  const t1 = await version(ep0, 1, 'trailer-1', 'Trailer, first pass.', 5 * day)
  await note(ep0.id, t1, 2, 'Jo, co-host', 'thirty years! keep this in')
  await saveEpisode({ ...ep0, liveVersionId: t1.id, updatedAt: Date.now() - 5 * day })

  // ---- Audio essay series: a book read by its author ---------------------------
  const bk = await createShow('The Salt Year', 1, 'essay')
  await mark(bk)
  const ch1 = await createEpisode(bk.id, 'Chapter 1 · Arrival', 'cut')
  const c1 = await version(ch1, 1, 'salt-ch1-1', 'First read of chapter one.', 6 * day)
  const c2 = await version(ch1, 2, 'salt-ch1-2', 'Re-read the soap line as one sentence.\nAdded the chapter end.', day)
  await note(ch1.id, c1, 3, 'Rae, editor', 'read this as one breath, it’s one sentence in the book')
  await note(ch1.id, c1, 4, me.name, 'slow down a touch before “pencil”', false, true)
  await note(ch1.id, c2, 5, 'Rae, editor', 'perfect. leave a longer pause after this.')
  await saveEpisode({ ...ch1, liveVersionId: c2.id, updatedAt: Date.now() - day })
  const ch2 = await createEpisode(bk.id, 'Chapter 2 · The ferry', 'edit')
  const f1 = await version(ch2, 1, 'salt-ch2-1', 'Chapter two, first read.', 2 * day)
  await note(ch2.id, f1, 2, 'Rae, editor', 'give the ferryman a slightly lower voice here?')
  await saveEpisode({ ...ch2, liveVersionId: f1.id, updatedAt: Date.now() - 2 * day })
  const ch3 = await createEpisode(bk.id, 'Chapter 3 · Winter', 'ideas')
  await idea(bk, ch3, 'text', 'Pronunciations to check', 'Inishmore · Siobhán · Ballyvaughan\nAsk the author about “Cill”.', { use: true, age: day })
  await idea(bk, ch3, 'memo', 'Test read: the storm paragraph', 'Trying it slower and quieter than chapter two.', { take: 'memo-test-read', age: day / 2, notes: [['Rae', 'slower works. keep it.']] })

  // ---- Interview collection ------------------------------------------------------
  const sh = await createShow('Small Hours', 2, 'interview')
  await mark(sh)
  const ep5 = await createEpisode(sh.id, 'The lighthouse keeper', 'cut')
  const k1 = await version(ep5, 1, 'keeper-1', 'Full conversation, lightly trimmed.', 3 * day)
  await note(ep5.id, k1, 5, 'Jo, producer', 'the dog! open the episode on this.')
  await note(ep5.id, k1, 9, me.name, 'end here, no outro music', false, true)
  await saveEpisode({ ...ep5, liveVersionId: k1.id, updatedAt: Date.now() - 3 * day })
  const ep7 = await createEpisode(sh.id, 'The night baker', 'ideas')
  await idea(sh, ep7, 'text', 'Questions for the baker', 'What time does your day start?\nWhat does the street sound like at 3am?\nWho is your first customer?', { use: true, age: day })
  await idea(sh, ep7, 'memo', 'Sound of the proving room, recorded on site', 'Fans and a low hum. Could sit under the intro.', { take: 'memo-proving-room', age: 2 * day })

  // ---- A single idea on its own, no show around it -----------------------------
  const solo = await createShow('Overheard on the tram', 3, 'ideas', true)
  await mark(solo)
  const ep6 = await createEpisode(solo.id, 'Overheard on the tram', 'ideas')
  await idea(solo, ep6, 'memo', 'Two kids arguing about the moon', 'Could open something. Not sure what yet.', { take: 'memo-tram', age: 4 * 3600000 })

  localStorage.setItem(SEEN_KEY, '1')
}

// The first demos played a hum. Give each one its reading in place, so notes,
// teammates and links on it stay. Anything the person has changed (its words, an
// edit in progress, suggestions) keeps the sound it was made with.
async function giveDemoItsVoice() {
  const shows = new Set(demoShowIds())
  const d = getData()
  for (const ep of d.episodes.filter((e) => shows.has(e.showId))) {
    const hums = d.versions.filter((v) => v.episodeId === ep.id && isToneAudio(v.audioKey))
    if (!hums.length || (await loadDoc(ep.id))) continue
    for (const v of hums) {
      if (d.suggestions.some((s) => s.versionId === v.id)) continue
      const said = v.transcript.map((l) => `${l.speaker}: ${l.text}`).join('\n')
      const take = (Object.keys(script.cuts) as CutTake[]).find((k) => script.cuts[k].rows.map(([who, text]) => `${who}: ${text}`).join('\n') === said)
      if (!take) continue
      const transcript = transcriptOf(take)
      await saveVersion({ ...v, ...sound(take), fileName: v.fileName.replace(/\.wav$/, '.mp3'), transcript })
      // Notes stay on the line they were left on.
      for (const n of d.notes.filter((x) => x.versionId === v.id)) {
        const line = v.transcript.findLastIndex((l) => l.start <= n.at + 0.01)
        const [was, now] = [v.transcript[line], transcript[line]]
        if (!was || !now) continue
        const part = Math.min(1, (n.at - was.start) / Math.max(0.01, was.end - was.start))
        await saveNote({ ...n, at: +(now.start + part * (now.end - now.start)).toFixed(2) })
      }
    }
  }
  for (const it of d.ideas.filter((x) => shows.has(x.showId) && x.audioKey && isToneAudio(x.audioKey))) {
    const take = MEMO_TITLES[it.title]
    if (take) await saveIdea({ ...it, ...sound(take) })
  }
}

// Fetch the readings ahead of time, so the first tap on play is instant and the
// demo works offline.
async function fetchReadings() {
  const shows = new Set(demoShowIds())
  const d = getData()
  const eps = new Set(d.episodes.filter((e) => shows.has(e.showId)).map((e) => e.id))
  const keys = [...d.versions.filter((v) => eps.has(v.episodeId)).map((v) => v.audioKey), ...d.ideas.filter((i) => shows.has(i.showId)).map((i) => i.audioKey)]
  for (const key of keys) if (key && !isToneAudio(key)) await getAudio(key)
}

// The first time the app opens on a phone, fill it with the demo shows.
export async function loadDemoOnFirstOpen() {
  await accountSettled()
  if (demoShowIds().some((id) => getData().shows.some((s) => s.id === id))) await giveDemoItsVoice()
  else if (!localStorage.getItem(SEEN_KEY) && !getData().shows.length) await loadExample()
  await fetchReadings()
}

export async function clearDemo() {
  for (const id of demoShowIds()) await deleteShow(id)
  localStorage.setItem(DEMO_KEY, '[]')
}
