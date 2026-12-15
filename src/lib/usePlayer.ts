import { useCallback, useEffect, useRef, useState } from 'react'
import { getPrefs } from './prefs'
import { audioUrl } from './store'

// One audio element per screen, with its time, length, speed and play state.
export function usePlayer(audioKey: string | null | undefined, knownDuration = 0) {
  const el = useRef<HTMLAudioElement | null>(null)
  const [t, setT] = useState(0)
  const [duration, setDuration] = useState(knownDuration)
  const [playing, setPlaying] = useState(false)
  const [rate, setRateState] = useState(() => getPrefs().speed)
  const [ready, setReady] = useState(false)
  const [loop, setLoopState] = useState(false)

  useEffect(() => {
    const a = new Audio()
    a.preload = 'auto'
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

  const play = useCallback(() => void el.current?.play().catch(() => setPlaying(false)), [])
  const pause = useCallback(() => el.current?.pause(), [])
  const toggle = useCallback(() => (el.current?.paused ? play() : pause()), [play, pause])
  const seek = useCallback((s: number) => {
    const a = el.current
    if (!a) return
    a.currentTime = Math.max(0, Math.min(s, (Number.isFinite(a.duration) ? a.duration : s) - 0.01))
    setT(a.currentTime)
  }, [])
  const setLoop = useCallback((on: boolean) => {
    if (el.current) el.current.loop = on
    setLoopState(on)
  }, [])
  const setRate = useCallback((r: number) => {
    if (el.current) el.current.playbackRate = r
    setRateState(r)
  }, [])
  return { t, duration, playing, rate, ready, loop, play, pause, toggle, seek, setRate, setLoop }
}

export type Player = ReturnType<typeof usePlayer>
