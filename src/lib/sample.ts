// An example show so the app can be explored before any real audio exists.

import { exampleAudio, fakePeaks } from './audio'
import { createEpisode, createShow, getData, putAudio, saveEpisode, saveIdea, saveNote, saveVersion } from './store'
import type { Line, Version } from './types'
import { uid } from './util'

const V1: [string, string][] = [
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

const V2: [string, string][] = [
  ['NARRATION', 'The first time I heard the tape, I almost deleted it.'],
  ['NARRATION', 'It was eleven minutes of a kitchen radio and a kettle that would not boil.'],
  ['GUEST', 'My mother kept that radio on all night. She said silence made the house feel rented.'],
  ['GUEST', 'So I grew up thinking the news was a kind of lullaby.'],
  ['NARRATION', 'This is a story about that radio, and about the night it finally went quiet.'],
  ['NARRATION', 'But first, a detour I probably should cut.'],
  ['NARRATION', 'When I was nine, I tried to build my own transmitter out of a shoebox.'],
  ['GUEST', 'Oh, the shoebox. Everyone on our street heard about the shoebox.'],
  ['TEMP PICKUP', 'Let me back up to the night of the storm.'],
  ['GUEST', 'The power went at ten past two. And for the first time, the radio stopped.'],
  ['NARRATION', 'She did not sleep. Neither did I. We sat there listening to nothing.'],
]

const timed = (rows: [string, string][], total: number): Line[] => {
  const len = rows.reduce((n, r) => n + r[1].length, 0)
  let acc = 0
  return rows.map(([speaker, text], i) => {
    const start = +((acc / len) * total).toFixed(2)
    acc += text.length
    const end = i === rows.length - 1 ? total : +((acc / len) * total).toFixed(2)
    return { start, end, speaker, text }
  })
}

export async function loadExample() {
  const me = getData().me
  const show = await createShow('Kitchen Radio', 0)
  const ep = await createEpisode(show.id, 'Ep 01 · Cold Open + Interview Rough', 'cut')
  const day = 86400000
  const mk = async (n: number, rows: [string, string][], secs: number, summary: string, age: number): Promise<Version> => {
    const blob = exampleAudio(secs, n)
    const v: Version = {
      id: uid(),
      episodeId: ep.id,
      number: n,
      summary,
      fileName: `ep01_roughcut_v${n}.wav`,
      audioKey: await putAudio(blob),
      mime: 'audio/wav',
      duration: secs,
      peaks: fakePeaks(120, n),
      transcript: timed(rows, secs),
      transcriptStatus: 'done',
      createdAt: Date.now() - age,
    }
    await saveVersion(v)
    return v
  }
  const v1 = await mk(1, V1, 75, 'First assembly.', 3 * day)
  const v2 = await mk(2, V2, 70, 'Cut the drive to the coast.\nAdded a temp pickup before the storm.\nTightened the cold open.', 0)
  const note = (versionId: string, line: Line, author: string, text: string, owner = false, done = false) =>
    saveNote({ id: uid(), episodeId: ep.id, versionId, at: line.start, quote: line.text, author, authorIsOwner: owner, text, done, createdAt: Date.now() })
  await note(v1.id, v1.transcript[7]!, 'Dana, editor', 'cut this tangent. the shoebox story slows the cold open.')
  await note(v1.id, v1.transcript[2]!, 'Sam, producer', 'needs room tone under this. too dry.')
  await note(v1.id, v1.transcript[4]!, 'Dana, editor', 'love this line, keep it.')
  await note(v1.id, v1.transcript[0]!, 'Sam, producer', 'open is great. keep it exactly like this.', false, true)
  await note(v2.id, v2.transcript[8]!, me.name, 'temp pickup from my phone. re-record on the main mic.', true)
  await saveEpisode({ ...ep, liveVersionId: v2.id })

  const ep2 = await createEpisode(show.id, 'Ep 02 · The storm episode', 'ideas')
  const memo = exampleAudio(12, 3)
  await saveIdea({
    id: uid(),
    showId: show.id,
    episodeId: ep2.id,
    ownerId: me.id,
    author: me.name,
    kind: 'memo',
    title: 'Cold open: the kettle',
    body: 'Start on the kettle, not the radio. Let it run long before anyone speaks.',
    audioKey: await putAudio(memo),
    mime: 'audio/wav',
    duration: 12,
    peaks: fakePeaks(60, 3),
    useInEpisode: true,
    notes: [{ id: uid(), author: 'Sam', text: 'yes. 20 seconds of kettle minimum', createdAt: Date.now() }],
    createdAt: Date.now() - day,
  })
  await saveIdea({
    id: uid(),
    showId: show.id,
    episodeId: ep2.id,
    ownerId: me.id,
    author: me.name,
    kind: 'text',
    title: 'Questions for the guest',
    body: 'Where were you when the power went?\nWhat did the house sound like after?\nDo you still keep a radio on?',
    audioKey: null,
    mime: null,
    duration: 0,
    peaks: [],
    useInEpisode: false,
    notes: [],
    createdAt: Date.now() - day / 2,
  })
}
