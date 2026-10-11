import i18n from './i18n'
import { dateLocale } from './format'

/**
 * "Baltimore, MD" from "123 Main St, Baltimore, MD 21230".
 * The peek title is the place a driver steers for; the full address is one
 * level down.
 */
export function cityLine(address: string | null | undefined): string {
  if (!address) return i18n.t('home.tbd', 'Address to come')
  const parts = address.split(',').map((p) => p.trim()).filter(Boolean)
  if (parts.length < 2) return address
  const state = parts[parts.length - 1].replace(/\s*\d{5}(-\d{4})?$/, '').trim()
  const city = parts[parts.length - 2]
  return state ? `${city}, ${state}` : city
}

const NBSP = '\u00a0'

/** "51 min", "6 h 12 min" — non-breaking, so a number never wraps away from its unit. */
export function durationText(mins: number): string {
  const total = Math.max(1, Math.round(mins))
  const h = Math.floor(total / 60)
  const m = total % 60
  const text = h === 0
    ? i18n.t('home.minutes', '{{m}} min', { m })
    : m ? i18n.t('home.hoursMinutes', '{{h}} h {{m}} min', { h, m }) : i18n.t('home.hours', '{{h}} h', { h })
  return text.replace(/ /g, NBSP)
}

/** "42 mi" (whole miles past 10, one decimal under). */
export function milesText(mi: number): string {
  return `${mi >= 10 ? Math.round(mi).toLocaleString('en-US') : mi.toFixed(1)}${NBSP}mi`
}

/** "8:00 AM" today, "Mon 8:00 AM" otherwise. */
export function appointmentTime(iso: string, now: Date = new Date()): string {
  const d = new Date(iso)
  const sameDay = d.toDateString() === now.toDateString()
  return d.toLocaleString(dateLocale(), sameDay
    ? { hour: 'numeric', minute: '2-digit' }
    : { weekday: 'short', hour: 'numeric', minute: '2-digit' })
}
