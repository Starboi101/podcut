// Demo shows so the app can be explored before any real audio exists. They
// load automatically the first time the app opens and can be cleared from the
// Library. The audio is a soft generated tone standing in for real speech.

import { exampleAudio, fakePeaks } from './audio'
import { createEpisode, createShow, deleteShow, getData, putAudio, saveEpisode, saveIdea, saveNote, saveVersion } from './store'
import type { Episode, Idea, Line, Show, Version } from './types'
import { uid } from './util'

const DEMO_KEY = 'podcut.demoShows'
const SEEN_KEY = 'podcut.demoSeen'
const day = 86400000

export const demoShowIds = (): string[] => JSON.parse(localStorage.getItem(DEMO_KEY) ?? '[]')

type Rows = [string, string][]

const EP01_V1: Rows = [
  ['NARRATION', 'The first time I heard the tape, I almost deleted it.'],
  ['NARRATION', 'It was eleven minutes of a kitchen radio and a kettle that would not boil.'],
  ['GUEST', 'My mother kept that radio on all night. She said silence made the house feel rented.'],
  ['GUEST', 'So I grew up thinking the news was a kind of lullaby.'],
  ['NARRATION', 'And then we drove out to the coast, because she wanted to hear it from the water.'],
  ['NARRATION', 'This is a story about that radio, and about the night it finally went quiet.'],
  ['NARRATION', 'But first, a detour I probably should cut.'],
  ['NARRATION', 'When I was nine, I tried to build my own transmitter out of a shoebox.'],
  ['GUEST', 'Oh, the shoebox. Everyone on our street heard about the shoebox.'],
  ['GUEST', 'The power went at ten past two. And for the first time, the radio stopped.'],
  ['NARRATION', 'She did not sleep. Neither did I. We sat there listening to nothing.'],
]
const EP01_V2: Rows = [
  ...EP01_V1.slice(0, 4),
  ['GUEST', 'Some nights I would wake up and hear the shipping forecast, and feel safe.'],
  ...EP01_V1.slice(5, 9),
  ['TEMP PICKUP', 'Let me back up to the night of the storm.'],
  ...EP01_V1.slice(9),
]
const EP01_V3: Rows = [
  EP01_V1[1]!,
  EP01_V1[0]!,
  ...EP01_V2.slice(2, 6),
  ['NARRATION', 'The shoebox never worked, but that is another episode.'],
  ['NARRATION', 'Let me back up to the night of the storm.'],
  ...EP01_V1.slice(9),
  ['GUEST', 'In the morning she turned it back on, and we never talked about it.'],
]
const TRAILER: Rows = [
  ['NARRATION', 'Every house has a sound it makes when nobody is talking.'],
  ['NARRATION', 'In ours, it was a radio.'],
  ['GUEST', 'It was on for thirty years. I am not exaggerating.'],
  ['NARRATION', 'Kitchen Radio. Stories about the sounds we keep on in the background.'],
  ['NARRATION', 'New episodes every other Thursday.'],
]
const WAITING: Rows = [
  ['NARRATION', 'The 38 bus is supposed to come every twelve minutes.'],
  ['NARRATION', 'I have been keeping a list of what happens in those twelve minutes.'],
  ['NARRATION', 'A woman teaching her son to whistle. A fox, once, at the bottom of the hill.'],
  ['NARRATION', 'Waiting, I have decided, is not the opposite of doing something.'],
  ['NARRATION', 'It is a room you walk into on purpose.'],
  ['NARRATION', 'This essay is about that room, and the people I have met in it.'],
  ['NARRATION', 'Tonight the bus is late. Good.'],
]

const timed = (rows: Rows, total: number): Line[] => {
  const len = rows.reduce((n, r) => n + r[1].length, 0)
  let acc = 0
  return rows.map(([speaker, text], i) => {
    const start = +((acc / len) * total).toFixed(2)
    acc += text.length
    const end = i === rows.length - 1 ? total : +((acc / len) * total).toFixed(2)
    return { start, end, speaker, text }
  })
}

async function version(ep: Episode, n: number, rows: Rows, secs: number, summary: string, age: number, seed: number): Promise<Version> {
  const lines = timed(rows, secs)
  const v: Version = {
    id: uid(),
    episodeId: ep.id,
    number: n,
    summary,
    fileName: `${ep.title.split('·')[0]!.trim().toLowerCase().replace(/\s+/g, '')}_cut_v${n}.wav`,
    audioKey: await putAudio(exampleAudio(secs, seed, lines.slice(1).map((l) => l.start))),
    mime: 'audio/wav',
    duration: secs,
    peaks: fakePeaks(120, seed),
    transcript: lines,
    transcriptStatus: 'done',
    createdAt: Date.now() - age,
  }
  await saveVersion(v)
  return v
}

async function idea(show: Show, ep: Episode, kind: Idea['kind'], title: string, body: string, opts: { secs?: number; seed?: number; author?: string; use?: boolean; age?: number; notes?: [string, string][] } = {}) {
  const me = getData().me
  const secs = opts.secs ?? 0
  await saveIdea({
    id: uid(),
    showId: show.id,
    episodeId: ep.id,
    ownerId: me.id,
    author: opts.author ?? me.name,
    kind,
    title,
    body,
    audioKey: kind === 'memo' ? await putAudio(exampleAudio(secs, opts.seed ?? 1)) : null,
    mime: kind === 'memo' ? 'audio/wav' : null,
    duration: secs,
    peaks: kind === 'memo' ? fakePeaks(60, opts.seed ?? 1) : [],
    useInEpisode: !!opts.use,
    notes: (opts.notes ?? []).map(([author, text], i) => ({ id: uid(), author, text, createdAt: Date.now() - i * 3600000 })),
    createdAt: Date.now() - (opts.age ?? 0),
  })
}

export async function loadExample() {
  const me = getData().me
  const mark = (id: string) => localStorage.setItem(DEMO_KEY, JSON.stringify([...demoShowIds(), id]))
  const note = (epId: string, v: Version, line: number, author: string, text: string, done = false, owner = false) =>
    saveNote({ id: uid(), episodeId: epId, versionId: v.id, at: v.transcript[line]!.start, quote: v.transcript[line]!.text, author, authorIsOwner: owner, text, done, createdAt: v.createdAt + 3600000 })

  // ---- Show 1: Kitchen Radio -------------------------------------------------
  const kr = await createShow('Kitchen Radio', 0)
  mark(kr.id)

  const ep1 = await createEpisode(kr.id, 'Ep 01 · Cold Open + Interview Rough', 'cut')
  const v1 = await version(ep1, 1, EP01_V1, 75, 'First assembly.', 9 * day, 1)
  const v2 = await version(ep1, 2, EP01_V2, 80, 'Cut the drive to the coast.\nAdded the shipping forecast line.\nTemp pickup before the storm.', 3 * day, 2)
  const v3 = await version(ep1, 3, EP01_V3, 78, 'Opened on the kettle instead of the tape.\nReplaced the shoebox tangent with one line.\nNew ending: the radio comes back on.', 2 * 3600000, 3)
  await note(ep1.id, v1, 7, 'Dana, editor', 'cut this tangent. the shoebox story slows the cold open.')
  await note(ep1.id, v1, 2, 'Sam, producer', 'needs room tone under this. too dry.')
  await note(ep1.id, v1, 4, 'Dana, editor', 'love this line, keep it.')
  await note(ep1.id, v1, 0, 'Sam, producer', 'open is great. keep it exactly like this.', true)
  await note(ep1.id, v2, 4, 'Jo, co-host', 'this is the best line in the episode')
  await note(ep1.id, v2, 9, me.name, 'temp pickup from my phone. re-record on the main mic.', false, true)
  await note(ep1.id, v3, 10, 'Dana, editor', 'new ending works. maybe 2 seconds more silence before it?')
  await saveEpisode({ ...ep1, liveVersionId: v3.id, updatedAt: Date.now() - 2 * 3600000 })

  const ep2 = await createEpisode(kr.id, 'Ep 02 · The storm episode', 'ideas')
  await idea(kr, ep2, 'memo', 'Cold open: the kettle', 'Start on the kettle, not the radio. Let it run long before anyone speaks.', { secs: 14, seed: 4, use: true, age: day, notes: [['Sam', 'yes. 20 seconds of kettle minimum']] })
  await idea(kr, ep2, 'memo', 'Sound of the storm, recorded from the porch', 'Rain on the tin roof. Could sit under the whole second half.', { secs: 22, seed: 5, author: 'Sam', age: 2 * day })
  await idea(kr, ep2, 'text', 'Questions for the guest', 'Where were you when the power went?\nWhat did the house sound like after?\nDo you still keep a radio on?', { use: true, age: day / 2 })
  await idea(kr, ep2, 'memo', 'What if the episode is told backwards', 'Start the morning after, then rewind to the storm.', { secs: 9, seed: 6, age: 3 * 3600000, notes: [['Jo', 'risky but I love it'], ['Sam', 'only if the ending still lands']] })

  const ep0 = await createEpisode(kr.id, 'Ep 00 · Trailer', 'edit')
  const t1 = await version(ep0, 1, TRAILER, 40, 'Trailer, first pass.', 5 * day, 7)
  await note(ep0.id, t1, 2, 'Jo, co-host', 'thirty years! keep the laugh after this')
  await saveEpisode({ ...ep0, liveVersionId: t1.id, updatedAt: Date.now() - 5 * day })

  // ---- Show 2: Night Bus Essays ----------------------------------------------
  const nb = await createShow('Night Bus Essays', 1, 'essay')
  mark(nb.id)
  const ep3 = await createEpisode(nb.id, 'On waiting', 'cut')
  const w1 = await version(ep3, 1, WAITING, 60, 'First full read, no music yet.', 7 * day, 8)
  await note(ep3.id, w1, 4, 'Rae, editor', 'this is the thesis. slow down here.')
  await note(ep3.id, w1, 2, me.name, 'add the fox recording from October', false, true)
  await saveEpisode({ ...ep3, liveVersionId: w1.id, updatedAt: Date.now() - 7 * day })
  const ep4 = await createEpisode(nb.id, 'A letter to the night driver', 'ideas')
  await idea(nb, ep4, 'memo', 'What if the essay is a letter', 'Address the whole thing to the driver of the last bus.', { secs: 12, seed: 9, use: true, age: 2 * day })
  await idea(nb, ep4, 'text', 'Outline', '1. The last bus\n2. Who rides it\n3. What the driver sees\n4. Thank you', { age: 2 * day })

  // ---- Show 3: Small Hours -----------------------------------------------------
  const sh = await createShow('Small Hours', 2, 'interview')
  mark(sh.id)
  const ep5 = await createEpisode(sh.id, 'The lighthouse keeper', 'ideas')
  await idea(sh, ep5, 'memo', 'Sound of the foghorn, recorded at night', 'Use as the show’s opening sting?', { secs: 16, seed: 10, age: 11 * day })
  await idea(sh, ep5, 'memo', 'Interview idea: the last keeper on the coast', 'Ask about the logbook. Ask what she misses.', { secs: 10, seed: 11, use: true, age: 10 * day })

  // ---- A single idea on its own, no show around it -----------------------------
  const solo = await createShow('Overheard on the tram', 3, 'ideas', true)
  mark(solo.id)
  const ep6 = await createEpisode(solo.id, 'Overheard on the tram', 'ideas')
  await idea(solo, ep6, 'memo', 'Two kids arguing about the moon', 'Could open something. Not sure what yet.', { secs: 8, seed: 12, age: 4 * 3600000 })

  localStorage.setItem(SEEN_KEY, '1')
}

// The first time the app opens on a phone, fill it with the demo shows.
export async function loadDemoOnFirstOpen() {
  if (localStorage.getItem(SEEN_KEY) || getData().shows.length) return
  localStorage.setItem(SEEN_KEY, '1')
  await loadExample()
}

export async function clearDemo() {
  for (const id of demoShowIds()) await deleteShow(id)
  localStorage.setItem(DEMO_KEY, '[]')
}
