// Makes audio small before it goes online: one channel, AAC at 64 kbps in an
// .m4a (about 0.5 MB a minute), which is plenty for voices and plays in every
// browser. The original stays on this phone at full quality. Mediabunny reads
// and writes the file in pieces, so long recordings don't fill the memory.

export const VOICE_BITRATE = 64_000
const BYTES_PER_SEC = VOICE_BITRATE / 8

/** Roughly how big a recording of this length will be once made small. */
export const smallSize = (secs: number) => Math.ceil(secs * BYTES_PER_SEC * 1.03)

export async function compressVoice(blob: Blob): Promise<Blob> {
  const mb = await import('mediabunny')
  const input = new mb.Input({ source: new mb.BlobSource(blob), formats: mb.ALL_FORMATS })
  try {
    // Already small (an earlier upload, or a low bitrate memo): leave it alone.
    const secs = await input.computeDuration().catch(() => 0)
    if (secs > 0 && blob.size <= smallSize(secs) * 1.15) return blob

    if (!(await mb.canEncodeAudio('aac'))) (await import('@mediabunny/aac-encoder')).registerAacEncoder()
    const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() })
    const conv = await mb.Conversion.init({
      input,
      output,
      video: { discard: true },
      audio: { codec: 'aac', bitrate: VOICE_BITRATE, numberOfChannels: 1, sampleRate: 44100, forceTranscode: true },
      showWarnings: false,
    })
    if (!conv.isValid) throw new Error('Can’t read this audio')
    await conv.execute()
    const out = new Blob([output.target.buffer!], { type: 'audio/mp4' })
    return out.size < blob.size ? out : blob
  } finally {
    input.dispose?.()
  }
}
