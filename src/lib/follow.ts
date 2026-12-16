// Listening for the words being read, so the script can follow the voice.
// This is the only file that talks to a speech engine. In the browser it uses
// the free built-in Web Speech API; an app build can swap in the phone's own
// speech recogniser (Apple's, through a Capacitor plugin) behind the same shape.

export interface Ears {
  stop: () => void
}

export interface EarsEvents {
  // The words heard so far in the current stretch of speech, newest last.
  // Called often, with guesses that may still change.
  heard: (words: string[]) => void
  // Listening can't go on (no permission, no service, mic busy).
  failed: (why: string) => void
}

type Rec = {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  start: () => void
  stop: () => void
  abort: () => void
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
}

const Engine = (): (new () => Rec) | undefined => {
  const w = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition
}

export const canFollowVoice = () => typeof window !== 'undefined' && !!Engine()

// Errors that mean listening won't work here, as opposed to a quiet moment.
const FATAL = new Set(['not-allowed', 'service-not-allowed', 'audio-capture', 'network', 'language-not-supported', 'bad-grammar'])

export function listen(ev: EarsEvents): Ears | null {
  const E = Engine()
  if (!E) return null
  let on = true
  let r: Rec | null = null
  let quick = 0 // restarts in a row that ended before hearing anything
  let startedAt = 0
  let heardSince = false

  const begin = () => {
    if (!on) return
    const rec = new E()
    rec.lang = navigator.language || 'en-US'
    rec.continuous = true
    rec.interimResults = true
    rec.maxAlternatives = 1
    rec.onresult = (e) => {
      heardSince = true
      quick = 0
      // Everything heard since this session started, final and not.
      let text = ''
      for (let i = 0; i < e.results.length; i++) text += ' ' + (e.results[i]![0]?.transcript ?? '')
      const words = text.split(/\s+/).filter(Boolean)
      if (words.length) ev.heard(words)
    }
    rec.onerror = (e) => {
      if (!FATAL.has(e.error)) return // 'no-speech' and 'aborted' just end the session
      on = false
      ev.failed(e.error)
    }
    rec.onend = () => {
      if (!on) return
      // Phones end a listening session every so often; start another straight
      // away. If sessions keep ending at once, the engine isn't really there.
      if (!heardSince && performance.now() - startedAt < 1500) quick++
      if (quick >= 4) {
        on = false
        return ev.failed('stopped')
      }
      setTimeout(begin, quick ? 250 : 0)
    }
    r = rec
    startedAt = performance.now()
    heardSince = false
    try {
      rec.start()
    } catch {
      on = false
      ev.failed('start')
    }
  }
  begin()

  return {
    stop: () => {
      on = false
      try {
        r?.abort()
      } catch {
        /* already stopped */
      }
      r = null
    },
  }
}
