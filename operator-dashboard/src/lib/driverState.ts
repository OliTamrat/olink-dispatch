/**
 * What a driver is really doing, from the facts we hold, not from the stored
 * status word alone. The stored status said "Available" for drivers last seen
 * months ago; a dispatcher reading that would send them a load.
 *
 * Order of truth: a load on the road wins, then whether we can see them at all
 * (no position, or out of contact), then the ELD duty status, then the stored
 * status. Used by Home, Drivers and anywhere else a driver's state is shown.
 */
import type { ApiLoad, FleetHos } from '@/lib/api'
import { tone } from '@/lib/palette'
import { t } from '@/lib/i18n'

export const ROAD_STATUSES = ['dispatched', 'at_pickup', 'picked_up', 'in_transit', 'at_delivery']
/** GPS older than this gets an "old GPS" mark. */
export const OLD_GPS_MIN = 60
/** Not seen for this long and not on a load: out of contact, not available. */
export const OUT_OF_CONTACT_MIN = 12 * 60

export type DriverStateKey = 'on_load' | 'available' | 'off_duty' | 'out_of_contact' | 'no_position'

export const DRIVER_STATE_ORDER: DriverStateKey[] = ['on_load', 'available', 'off_duty', 'out_of_contact', 'no_position']

export type DriverState = {
  key: DriverStateKey
  label: string
  color: string
  /** Minutes since the last GPS fix, or null when there has never been one. */
  gpsMin: number | null
  /** True when there is a fix but it is older than OLD_GPS_MIN. */
  oldGps: boolean
  /** The load they are on, when there is one. */
  load: ApiLoad | null
  /** ELD duty word when the ELD reports one ("Driving", "Sleeper"…). */
  duty: string | null
}

type DriverLike = { id: string; status: string; last_ping: string | null; load_status?: string | null }

export function minutesAgo(iso: string | null | undefined, now = Date.now()): number | null {
  if (!iso) return null
  const ms = Date.parse(iso)
  return Number.isNaN(ms) ? null : Math.max(0, Math.floor((now - ms) / 60_000))
}

export function driverStateLabel(k: DriverStateKey): string {
  return {
    on_load: t('On a load'),
    available: t('Available'),
    off_duty: t('Off duty'),
    out_of_contact: t('Out of contact'),
    no_position: t('No position on file'),
  }[k]
}

export function driverStateColor(k: DriverStateKey): string {
  return { on_load: tone.accent, available: tone.success, off_duty: tone.muted, out_of_contact: tone.warning, no_position: tone.muted }[k]
}

function dutyWord(s: string | null | undefined): string | null {
  if (s === 'driving') return t('Driving')
  if (s === 'on_duty') return t('On duty')
  if (s === 'sleeper') return t('Sleeper')
  if (s === 'off_duty') return t('Off duty')
  return null
}

export function driverState(d: DriverLike, loads: ApiLoad[] = [], hos?: FleetHos | null, now = Date.now()): DriverState {
  const gpsMin = minutesAgo(d.last_ping, now)
  const load = loads.find(l => l.driver_id === d.id && ROAD_STATUSES.includes(l.status)) ?? null
  const eld = hos && hos.source === 'eld' ? hos.duty_status : null
  const duty = dutyWord(eld)
  let key: DriverStateKey
  if (load || d.status === 'on_load') key = 'on_load'
  else if (gpsMin === null) key = 'no_position'
  else if (gpsMin > OUT_OF_CONTACT_MIN && !(eld === 'driving' || eld === 'on_duty')) key = 'out_of_contact'
  else if (eld === 'off_duty' || eld === 'sleeper' || d.status === 'off_duty') key = 'off_duty'
  else key = 'available'
  return {
    key,
    label: driverStateLabel(key),
    color: driverStateColor(key),
    gpsMin,
    oldGps: gpsMin !== null && gpsMin > OLD_GPS_MIN,
    load,
    duty,
  }
}

/** "5m", "3h", "126d": how long ago, short. */
export function shortAgo(min: number | null): string {
  if (min === null) return '—'
  if (min < 60) return `${min}m`
  const h = Math.floor(min / 60)
  return h < 48 ? `${h}h` : `${Math.floor(h / 24)}d`
}
