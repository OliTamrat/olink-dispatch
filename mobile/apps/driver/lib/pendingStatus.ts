import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { updateLoadStatus } from './api'

/** How long the driver can undo a status slide before it is sent. */
export const UNDO_MS = 10_000

export interface Pending {
  loadId: string
  driverStatus: string
  /** The load status Home should show while the change is pending. */
  showAs: string
  /** Removes this change's Undo toast once it can no longer be undone. */
  dismiss?: () => void
}

/**
 * A status change that waits UNDO_MS before it is sent, so a slide can be
 * taken back. Dispatch sees nothing until it commits; the app is honest about
 * that because the toast says "Sending in 10 s · Undo".
 *
 * It commits early when the app goes to the background or Home unmounts —
 * a driver who slides and pockets the phone must not lose the update.
 */
export function usePendingStatus(onCommitted: (p: Pending) => void | Promise<void>, onFailed: (p: Pending) => void) {
  const [pending, setPending] = useState<Pending | null>(null)
  const ref = useRef<Pending | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const cb = useRef({ onCommitted, onFailed })
  cb.current = { onCommitted, onFailed }

  const commit = useCallback(async () => {
    const p = ref.current
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    if (!p) return
    ref.current = null
    // Sent (early, if the app went to the background): an Undo button still
    // on screen would now be a lie.
    p.dismiss?.()
    try {
      await updateLoadStatus(p.driverStatus)
      // Keep showing the new status until the fresh load has arrived.
      await cb.current.onCommitted(p)
    } catch {
      cb.current.onFailed(p)
    } finally {
      setPending((cur) => (cur === p ? null : cur))
    }
  }, [])

  const schedule = useCallback((p: Pending) => {
    // A second slide inside the window sends the first one now.
    if (ref.current) commit()
    ref.current = p
    setPending(p)
    timer.current = setTimeout(commit, UNDO_MS)
  }, [commit])

  /** Cancels `p` if it has not been sent yet; a stale Undo never cancels a newer change. */
  const undo = useCallback((p: Pending) => {
    if (ref.current !== p) return
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    ref.current = null
    setPending(null)
  }, [])

  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => { if (st !== 'active') commit() })
    return () => { sub.remove(); commit() }
  }, [commit])

  return { pending, schedule, undo }
}
