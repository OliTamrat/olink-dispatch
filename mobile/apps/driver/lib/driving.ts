import { useEffect, useRef, useState } from 'react'
import * as Location from 'expo-location'

/**
 * Driving mode (FMCSA hand-held rule, ADR-0020): while the truck is moving,
 * Home shows only the next stop, the ETA and a big "Call dispatch".
 *
 * Moving means GPS speed above ENTER_MPH for ENTER_MS straight; stopped means
 * below EXIT_MPH for EXIT_MS. The gap between the two thresholds keeps a truck
 * creeping in traffic from flipping the screen back and forth.
 */
export const ENTER_MPH = 8
export const ENTER_MS = 20_000
export const EXIT_MPH = 3
export const EXIT_MS = 8_000

export interface DrivingState {
  driving: boolean
  /** When the current run above (or below) the threshold began, or null. */
  since: number | null
}

export const INITIAL: DrivingState = { driving: false, since: null }

/** Pure step function: one speed sample (mph, null when unknown) at time `at` (ms). */
export function nextDriving(prev: DrivingState, mph: number | null, at: number): DrivingState {
  // An unknown speed changes nothing: a GPS gap in a tunnel must not unlock
  // the full screen at 60 mph, nor lock it in a parking lot.
  if (mph === null || Number.isNaN(mph)) return prev
  if (!prev.driving) {
    if (mph <= ENTER_MPH) return { driving: false, since: null }
    const since = prev.since ?? at
    return at - since >= ENTER_MS ? { driving: true, since: null } : { driving: false, since }
  }
  if (mph >= EXIT_MPH) return { driving: true, since: null }
  const since = prev.since ?? at
  return at - since >= EXIT_MS ? { driving: false, since: null } : { driving: true, since }
}

/** Watches the phone's GPS speed while `enabled` and reports whether the truck is moving. */
export function useDrivingMode(enabled: boolean): boolean {
  const [driving, setDriving] = useState(false)
  const state = useRef<DrivingState>(INITIAL)

  useEffect(() => {
    if (!enabled) { state.current = INITIAL; setDriving(false); return }
    let sub: Location.LocationSubscription | null = null
    let cancelled = false
    Location.getForegroundPermissionsAsync().then(({ status }) => {
      if (status !== 'granted' || cancelled) return
      Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, timeInterval: 2000, distanceInterval: 0 },
        (loc) => {
          const ms = loc.coords.speed
          // Negative speed means "invalid" on iOS.
          const mph = ms === null || ms === undefined || ms < 0 ? null : ms * 2.237
          state.current = nextDriving(state.current, mph, loc.timestamp || Date.now())
          setDriving(state.current.driving)
        },
      ).then((s) => { if (cancelled) s.remove(); else sub = s })
    })
    return () => { cancelled = true; sub?.remove() }
  }, [enabled])

  return driving
}
