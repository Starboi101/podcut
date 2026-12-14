// Demo shows so the app can be explored before any real audio exists. They
// load automatically the first time the app opens and can be cleared from the
// Library. The audio is a soft generated tone standing in for real speech.

import { fakePeaks } from './audio'
import { accountSettled, createEpisode, createShow, deleteShow, demoAudioKey, getData, saveEpisode, saveIdea, saveNote, saveShow, saveVersion } from './store'
import type { Episode, Idea, Line, Show, Version } from './types'
import { uid } from './util'

const DEMO_KEY = 'podcut.demoShows'
const SEEN_KEY = 'podcut.demoSeen'
const day = 86400000

// Demo shows carry demo: true (older phones also listed them in localStorage).
export const demoShowIds = (): string[] => [
  ...new Set([...getData().shows.filter((s) => s.demo && s.ownerId === getData().me.id).map((s) => s.id), ...(JSON.parse(localStorage.getItem(DEMO_KEY) ?? '[]') as string[])]),
]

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
const CH1_V1: Rows = [
  ['NARRATOR', 'Chapter one. Arrival.'],
  ['NARRATOR', 'We came to the island in the last week of March, when the ferry still ran only twice a day.'],
  ['NARRATOR', 'My father carried the boxes. I carried the cat, who had opinions about the sea.'],
  ['NARRATOR', 'The house had been empty for six winters. It smelled of salt and someone else’s soap.'],
  ['NARRATOR', 'On the kitchen wall, in pencil, a list of names and heights. None of them were ours.'],
  ['NARRATOR', 'I added mine that night, at the bottom, where nobody would see it.'],
  ['NARRATOR', 'That was the first thing I did on the island. I made it a little bit mine.'],
]
const CH1_V2: Rows = [
  ...CH1_V1.slice(0, 3),
  ['NARRATOR', 'The house had been empty for six winters, and it smelled of salt and someone else’s soap.'],
  ...CH1_V1.slice(4),
  ['NARRATOR', 'End of chapter one.'],
]
const CH2_V1: Rows = [
  ['NARRATOR', 'Chapter two. The ferry.'],
  ['NARRATOR', 'Every morning the ferryman counted us out loud, as if we might have changed overnight.'],
  ['NARRATOR', 'Seven, he would say. Seven, and the cat.'],
  ['NARRATOR', 'He had worked the crossing for thirty-one years and had never once been seasick.'],
  ['NARRATOR', 'I asked him what he thought about out there. He said, mostly, the weather.'],
]
const KEEPER: Rows = [
  ['HOST', 'You were the last keeper on this stretch of coast. How long were you out there?'],
  ['GUEST', 'Nineteen years. Twenty, if you count the year I was only covering for someone.'],
  ['HOST', 'What did a normal night look like?'],
  ['GUEST', 'You wind the clock, you check the lamp, you write in the logbook. Then you listen.'],
  ['HOST', 'Listen for what?'],
  ['GUEST', 'For anything that is not the sea. A motor. A shout. Once, a dog, swimming.'],
  ['HOST', 'Do you still have the logbook?'],
  ['GUEST', 'I have all of them. I read one page every night before bed.'],
  ['HOST', 'What do you miss most?'],
  ['GUEST', 'Being the only light for miles. You feel useful in a very simple way.'],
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
    audioKey: await demoAudioKey(secs, seed, lines.slice(1).map((l) => l.start)),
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
    audioKey: kind === 'memo' ? await demoAudioKey(secs, opts.seed ?? 1) : null,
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

  // ---- Audio essay series: a book read by its author ---------------------------
  const bk = await createShow('The Salt Year', 1, 'essay')
  await mark(bk)
  const ch1 = await createEpisode(bk.id, 'Chapter 1 · Arrival', 'cut')
  const c1 = await version(ch1, 1, CH1_V1, 62, 'First read of chapter one.', 6 * day, 8)
  const c2 = await version(ch1, 2, CH1_V2, 66, 'Re-read the soap line as one sentence.\nAdded the chapter end.', day, 13)
  await note(ch1.id, c1, 3, 'Rae, editor', 'read this as one breath, it’s one sentence in the book')
  await note(ch1.id, c1, 4, me.name, 'mouth click before “pencil”, fix in the edit', false, true)
  await note(ch1.id, c2, 5, 'Rae, editor', 'perfect. leave a longer pause after this.')
  await saveEpisode({ ...ch1, liveVersionId: c2.id, updatedAt: Date.now() - day })
  const ch2 = await createEpisode(bk.id, 'Chapter 2 · The ferry', 'edit')
  const f1 = await version(ch2, 1, CH2_V1, 44, 'Chapter two, first read with room tone.', 2 * day, 14)
  await note(ch2.id, f1, 2, 'Rae, editor', 'give the ferryman a slightly lower voice here?')
  await saveEpisode({ ...ch2, liveVersionId: f1.id, updatedAt: Date.now() - 2 * day })
  const ch3 = await createEpisode(bk.id, 'Chapter 3 · Winter', 'ideas')
  await idea(bk, ch3, 'text', 'Pronunciations to check', 'Inishmore · Siobhán · Ballyvaughan\nAsk the author about “Cill”.', { use: true, age: day })
  await idea(bk, ch3, 'memo', 'Test read: the storm paragraph', 'Trying it slower and quieter than chapter two.', { secs: 15, seed: 15, age: day / 2, notes: [['Rae', 'slower works. keep it.']] })

  // ---- Interview collection ------------------------------------------------------
  const sh = await createShow('Small Hours', 2, 'interview')
  await mark(sh)
  const ep5 = await createEpisode(sh.id, 'The lighthouse keeper', 'cut')
  const k1 = await version(ep5, 1, KEEPER, 70, 'Full conversation, lightly trimmed.', 3 * day, 10)
  await note(ep5.id, k1, 5, 'Jo, producer', 'the dog! open the episode on this.')
  await note(ep5.id, k1, 9, me.name, 'end here, no outro music', false, true)
  await saveEpisode({ ...ep5, liveVersionId: k1.id, updatedAt: Date.now() - 3 * day })
  const ep7 = await createEpisode(sh.id, 'The night baker', 'ideas')
  await idea(sh, ep7, 'text', 'Questions for the baker', 'What time does your day start?\nWhat does the street sound like at 3am?\nWho is your first customer?', { use: true, age: day })
  await idea(sh, ep7, 'memo', 'Sound of the proving room, recorded on site', 'Fans and a radio. Could sit under the intro.', { secs: 16, seed: 11, age: 2 * day })

  // ---- A single idea on its own, no show around it -----------------------------
  const solo = await createShow('Overheard on the tram', 3, 'ideas', true)
  await mark(solo)
  const ep6 = await createEpisode(solo.id, 'Overheard on the tram', 'ideas')
  await idea(solo, ep6, 'memo', 'Two kids arguing about the moon', 'Could open something. Not sure what yet.', { secs: 8, seed: 12, age: 4 * 3600000 })

  localStorage.setItem(SEEN_KEY, '1')
  localStorage.setItem(VERSION_KEY, DEMO_VERSION)
}

// The first time the app opens on a phone, fill it with the demo shows.
// Bump when the demo changes: phones holding an older demo get the new one
// (types for every show, the book narration and the interview). Only demo
// shows are replaced; the person's own work is never touched.
const DEMO_VERSION = '3' // 3: demo goes online with the account, audio made on the device
const VERSION_KEY = 'podcut.demoVersion'

export async function loadDemoOnFirstOpen() {
  await accountSettled()
  const ids = demoShowIds()
  const hasOldDemo = ids.length > 0 && getData().shows.some((s) => ids.includes(s.id)) && localStorage.getItem(VERSION_KEY) !== DEMO_VERSION
  if (hasOldDemo) {
    await clearDemo()
    await loadExample()
    return
  }
  if (localStorage.getItem(SEEN_KEY) || getData().shows.length) return
  localStorage.setItem(SEEN_KEY, '1')
  await loadExample()
}

export async function clearDemo() {
  for (const id of demoShowIds()) await deleteShow(id)
  localStorage.setItem(DEMO_KEY, '[]')
}
