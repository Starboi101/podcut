// Turning the Edit room's work into a real version, and telling when there is
// edit work that isn't in any version yet (so sharing can use the edit, not the
// file as it was uploaded).

import { useEffect, useState } from 'react'
import { analyse } from './audio'
import { deleteDoc, editTranscript, exportWav, loadDoc, saveDoc, type EditDoc } from './edit'
import { audioRoom, deleteVersion, putAudio, saveEpisode, saveVersion } from './store'
import type { Episode, Version } from './types'
import { uid } from './util'

// True when the saved edit has changes made after the version it last became.
export function isPending(doc: EditDoc | null | undefined, versions: Version[]) {
  if (!doc || !doc.clips.length) return false
  const from = versions.find((v) => v.id === doc.fromVersion)
  const savedAt = from?.createdAt ?? doc.savedAt
  return !savedAt || doc.updatedAt > savedAt + 500
}

// The saved edit for an episode, if it holds work not saved as a version yet.
export function usePendingEdit(episodeId: string | undefined, versions: Version[]) {
  const [doc, setDoc] = useState<EditDoc | null>(null)
  const key = versions.map((v) => v.id).join()
  useEffect(() => {
    if (!episodeId) return
    let live = true
    void loadDoc(episodeId).then((d) => live && setDoc(d ?? null))
    return () => {
      live = false
    }
  }, [episodeId, key])
  return isPending(doc, versions) ? doc : null
}

// No room online for the mix: the message says why, for the person.
export class RoomError extends Error {}

// Mix the edit and save it as the next version, live on the share link.
// Throws a RoomError when there's no room for it online.
export async function saveEditAsVersion(ep: Episode, doc: EditDoc, versions: Version[]): Promise<Version> {
  const latest = [...versions].filter((v) => v.episodeId === ep.id).sort((a, b) => b.number - a.number)[0]
  const { blob, duration } = await exportWav(doc)
  const full = audioRoom(duration)
  if (full) throw new RoomError(full)
  const audioKey = await putAudio(blob)
  const { peaks } = await analyse(blob)
  const n = (latest?.number ?? 0) + 1
  const v: Version = {
    id: uid(),
    episodeId: ep.id,
    number: n,
    summary: 'Edited in the edit room.',
    fileName: `${ep.title.replace(/[^\w -]/g, '').slice(0, 40)}_v${n}.wav`,
    audioKey,
    mime: 'audio/wav',
    duration,
    peaks,
    transcript: editTranscript(doc, versions),
    transcriptStatus: 'done',
    createdAt: Date.now(),
  }
  // The edit points at its new version before the version appears, so anything
  // watching for the new version reads the edit as saved.
  await saveDoc({ ...doc, fromVersion: v.id, savedAt: v.createdAt })
  await saveVersion(v)
  await saveEpisode({ ...ep, stage: 'edit', liveVersionId: v.id })
  return v
}

// ---- Deleting an old version ----------------------------------------------------

/** How this device's edit room work leans on a version's recording: not at all, in
 *  an edit already saved as a version, or in one that isn't saved yet. */
export async function editUse(v: Version, versions: Version[]): Promise<'none' | 'saved' | 'unsaved'> {
  const doc = await loadDoc(v.episodeId)
  if (!doc?.clips.some((c) => c.audioKey === v.audioKey)) return 'none'
  return isPending(doc, versions) ? 'unsaved' : 'saved'
}

/** Deletes a version. A saved edit cut from its recording goes too, so the edit room
 *  starts fresh from the newest cut instead of opening with missing sound. */
export async function deleteOldVersion(v: Version, versions: Version[]) {
  const doc = await loadDoc(v.episodeId)
  if (doc) {
    const pending = isPending(doc, versions)
    if (doc.clips.some((c) => c.audioKey === v.audioKey)) {
      if (pending) throw new Error('in use')
      await deleteDoc(v.episodeId)
    } else if (doc.fromVersion === v.id && !pending) {
      // Remember it was saved, now that the version it became is going.
      await saveDoc({ ...doc, savedAt: v.createdAt })
    }
  }
  await deleteVersion(v)
}
