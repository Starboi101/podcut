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

// Listening for words while recording works in Chrome and Edge. Every iPhone
// browser, and Safari on a Mac, hands the microphone to the recording and the
// listener hears nothing, so there the script follows the sound instead.
const webkitOnly = () => {
  const ua = navigator.userAgent
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  return ios || (/AppleWebKit/.test(ua) && !/Chrome|Chromium|Edg|Android|Firefox/.test(ua))
}
export const canHearWords = () => typeof window !== 'undefined' && !!Engine() && !webkitOnly()
// Following the voice always works, by words where possible and by sound everywhere else.
export const canFollowVoice = () => typeof window !== 'undefined' && typeof AudioContext !== 'undefined'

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

// ---- Following the sound of the voice ----------------------------------------
// Where the phone can't listen for words while it records (iPhone browsers give
// the microphone to one or the other), the script follows the beats of the
// voice instead: each syllable-sized burst of sound moves the words on, and
// they wait when the reader pauses. Free, and nothing leaves the phone.

export class Beats {
  private env = 0
  private floor = 0.02
  private valley = 0
  private peak = 0
  private inPeak = false
  private last = -1e9
  // level: 0..1 loudness right now; t: milliseconds. Returns new beats heard.
  feed(level: number, t: number): number {
    this.env = this.env * 0.55 + level * 0.45
    const e = this.env
    // The room's own noise, followed slowly upwards and quickly downwards.
    this.floor = e < this.floor ? this.floor * 0.9 + e * 0.1 : this.floor + (e - this.floor) * 0.004
    const gate = Math.max(0.05, this.floor * 2.2 + 0.03)
    if (this.inPeak) {
      this.peak = Math.max(this.peak, e)
      if (e < this.peak * 0.72 || e < gate) {
        this.inPeak = false
        this.valley = e
      }
      return 0
    }
    this.valley = Math.min(this.valley, e)
    if (e > gate && e > this.valley * 1.3 + 0.01 && t - this.last > 120) {
      this.inPeak = true
      this.peak = e
      this.last = t
      return 1
    }
    return 0
  }
}
