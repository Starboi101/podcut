import { useCallback, useEffect, useRef, useState } from 'react'
import { audioUrl } from './store'

// One audio element per screen, with its time, length, speed and play state.
export function usePlayer(audioKey: string | null | undefined, knownDuration = 0) {
  const el = useRef<HTMLAudioElement | null>(null)
  const [t, setT] = useState(0)
  const [duration, setDuration] = useState(knownDuration)
  const [playing, setPlaying] = useState(false)
  const [rate, setRateState] = useState(1)
  const [ready, setReady] = useState(false)
  // Web Audio route for the spectrum. Built on the first play tap (a user gesture,
  // so phones allow the sound to start) and reused after that.
  const graph = useRef<{ ctx: AudioContext; an: AnalyserNode } | null>(null)

  useEffect(() => {
    const a = new Audio()
    a.preload = 'auto'
    a.crossOrigin = 'anonymous' // cloud audio must be CORS-clean for the spectrum and Web Audio
    el.current = a
    let raf = 0
    const tick = () => {
      setT(a.currentTime)
      raf = requestAnimationFrame(tick)
    }
    a.onplay = () => {
      setPlaying(true)
      raf = requestAnimationFrame(tick)
    }
    a.onpause = a.onended = () => {
      setPlaying(false)
      cancelAnimationFrame(raf)
      setT(a.currentTime)
    }
    a.onloadedmetadata = () => {
      if (Number.isFinite(a.duration)) setDuration(a.duration)
      setReady(true)
    }
    a.onseeked = () => setT(a.currentTime)
    return () => {
      cancelAnimationFrame(raf)
      void graph.current?.ctx.close().catch(() => {})
      graph.current = null
      a.pause()
      a.removeAttribute('src')
      el.current = null
    }
  }, [])

  useEffect(() => {
    const a = el.current
    if (!a || !audioKey) return
    let live = true
    setReady(false)
    a.pause()
    void audioUrl(audioKey).then((url) => {
      if (!live || !url) return
      a.src = url
      a.playbackRate = rate
      a.currentTime = 0
      setT(0)
    })
    return () => {
      live = false
    }
  }, [audioKey]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => setDuration(knownDuration), [knownDuration])

  const play = useCallback(() => {
    const a = el.current
    if (!a) return
    if (!graph.current) {
      try {
        const ctx = new AudioContext()
        const an = ctx.createAnalyser()
        an.fftSize = 512
        an.smoothingTimeConstant = 0.78
        ctx.createMediaElementSource(a).connect(an)
        an.connect(ctx.destination)
        graph.current = { ctx, an }
      } catch {
        /* no Web Audio: play straight from the element, the spectrum fakes it */
      }
    }
    if (graph.current && graph.current.ctx.state !== 'running') void graph.current.ctx.resume().catch(() => {})
    void a.play().catch(() => setPlaying(false))
  }, [])
  // The live analyser, or null when sound isn't going through Web Audio.
  const analyser = useCallback(() => (graph.current?.ctx.state === 'running' ? graph.current.an : null), [])
  const pause = useCallback(() => el.current?.pause(), [])
  const toggle = useCallback(() => (el.current?.paused ? play() : pause()), [play, pause])
  const seek = useCallback((s: number) => {
    const a = el.current
    if (!a) return
    a.currentTime = Math.max(0, Math.min(s, (Number.isFinite(a.duration) ? a.duration : s) - 0.01))
    setT(a.currentTime)
  }, [])
  const setRate = useCallback((r: number) => {
    if (el.current) el.current.playbackRate = r
    setRateState(r)
  }, [])
  return { t, duration, playing, rate, ready, play, pause, toggle, seek, setRate, analyser }
}

export type Player = ReturnType<typeof usePlayer>
