/**
 * useLivePoll — keep a screen's data live without manual refresh.
 *
 * Runs `fn` immediately, then on an interval. Pauses while the app is
 * backgrounded (saves battery + API calls) and fires once immediately on
 * return to foreground so the user never sees stale data.
 *
 * This is the pragmatic "feels live" layer for small fleets. True server-push
 * (SSE) is the scale-up; this needs no infra and works on web + native.
 */

import { useEffect, useRef } from 'react'
import { AppState } from 'react-native'

export function useLivePoll(fn: () => void | Promise<void>, intervalMs = 8000): void {
  const saved = useRef(fn)
  saved.current = fn

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null

    const tick = () => { void saved.current() }
    const start = () => {
      if (timer) return
      tick()                                   // refresh immediately on (re)start
      timer = setInterval(tick, intervalMs)
    }
    const stop = () => {
      if (timer) { clearInterval(timer); timer = null }
    }

    start()
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') start()
      else stop()
    })

    return () => { stop(); sub.remove() }
  }, [intervalMs])
}
