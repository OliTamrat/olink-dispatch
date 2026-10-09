import { tone } from '@/lib/palette'
import type { ApiDriver, ApiLoad, Thread } from '@/lib/api'
import type { DayVolume } from './parts'

export interface IntentRow { label: string; count: number; color: string; autoRate: number }
export interface LaneRow { lane: string; loads: number; revenue: number }
export interface BrokerRow { broker: string; email: string | null; loads: number; revenue: number }
export interface DriverLoadRow { loads: number; revenue: number }

export interface Analytics {
  /** Every thread the inbox returned, regardless of age. */
  totalEmails: number
  /** Threads created inside the selected window — what the stat row shows. */
  windowEmails: number
  windowAutoReplied: number
  windowDays: number
  autoReplied: number
  pending: number
  avgConfidence: number
  weeklyVolume: DayVolume[]
  intents: IntentRow[]
  drivers: ApiDriver[]
  loads: ApiLoad[]
  laneRevenue: LaneRow[]
  /** Every broker on a load, ranked by confirmed rates. */
  brokerRevenue: BrokerRow[]
  /** Loads and confirmed rates per driver id, all time. */
  driverLoads: Record<string, DriverLoadRow>
  /** Every load with a rate, delivered included. */
  estRevenue: number
  /** Loads still in flight — not delivered, not cancelled. */
  activeLoads: ApiLoad[]
  deliveredCount: number
  /** Loads created inside the selected window, and their rates. */
  windowLoadCount: number
  windowRevenue: number
  threads: Thread[]
}

export type DrillKey = 'emails' | 'auto_reply' | 'revenue' | 'loads' | 'intent' | 'ai_pipeline' | 'drivers' | 'lanes' | 'brokers'

export const INTENT_META: Record<string, { label: string; color: string }> = {
  load_offer:       { label: 'Load offers',   color: tone.info },
  info_request:     { label: 'Info requests', color: tone.accent },
  check_call:       { label: 'Check calls',   color: tone.accent },
  document_request: { label: 'Doc requests',  color: tone.warning },
  rate_confirm:     { label: 'Rate confirms', color: tone.success },
  other:            { label: 'Other',         color: tone.faint },
}

export const money = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
export const city = (s: string | null | undefined, fallback = '?') => (s ?? fallback).split(',')[0].trim() || fallback
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export function buildAnalytics(
  threads: Thread[],
  loads: ApiLoad[],
  drivers: ApiDriver[],
  windowDays = 7,
): Analytics {
  // Use UTC date strings (YYYY-MM-DD) to avoid timezone shifts
  const isoDay = (d: Date) => d.toISOString().slice(0, 10)
  const now = new Date()
  // The bar series spans the selected window, capped at 30 buckets so a 90-day
  // range does not render 90 hairline bars. Beyond that it buckets weekly.
  const bucketDays = windowDays > 30 ? 7 : 1
  const buckets = Math.ceil(windowDays / bucketDays)
  const days = Array.from({ length: buckets }, (_, i) => {
    const d = new Date(now)
    d.setUTCDate(d.getUTCDate() - (buckets - 1 - i) * bucketDays)
    return d
  })
  const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const DAY_FULL   = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

  const weeklyVolume: DayVolume[] = days.map(d => {
    const end = d.getTime() + 86400000                       // bucket is [start, end)
    const start = end - bucketDays * 86400000
    const matching = threads.filter(t => {
      if (!t.created_at) return false
      const ts = Date.parse(t.created_at)
      return !Number.isNaN(ts) && ts >= start && ts < end
    })
    const key = isoDay(d)
    // Weekday names only read as labels over a single week; across 30 days
    // they repeat four times and identify nothing. Longer windows get dates.
    const asDate = key.slice(5).replace('-', '/')             // MM/DD
    const short = bucketDays === 1 && windowDays <= 7
      ? DAY_LABELS[new Date(key).getUTCDay()]
      : asDate
    const full = bucketDays === 1
      ? `${DAY_FULL[new Date(key).getUTCDay()]} ${asDate}`
      : `Week ending ${asDate}`
    return {
      day: short,
      dayFull: full,
      total: matching.length,
      auto: matching.filter(t => t.status === 'auto_replied').length,
    }
  })

  // Counts over the selected window. The stat row used to show every thread
  // ever under "this week", so a four-month inbox read as one week's traffic.
  const windowStart = Date.now() - windowDays * 86400000
  const inWindow = threads.filter(t => {
    const ts = t.created_at ? Date.parse(t.created_at) : NaN
    return !Number.isNaN(ts) && ts >= windowStart
  })

  const autoReplied = threads.filter(t => t.status === 'auto_replied').length
  const pending     = threads.filter(t => t.status === 'awaiting_approval').length
  const avgConf     = threads.filter(t => t.confidence).reduce((s, t) => s + (t.confidence ?? 0), 0) /
                      (threads.filter(t => t.confidence).length || 1)

  // Intent counts, over the selected window, so the breakdown adds up to the
  // email count sitting directly above it.
  const intentMap: Record<string, { count: number; auto: number }> = {}
  inWindow.forEach(t => {
    const key = t.intent ?? 'other'
    if (!intentMap[key]) intentMap[key] = { count: 0, auto: 0 }
    intentMap[key].count++
    if (t.status === 'auto_replied') intentMap[key].auto++
  })
  const intents: IntentRow[] = Object.entries(intentMap)
    .map(([key, v]) => ({
      label: INTENT_META[key]?.label ?? key.replace(/_/g, ' '),
      count: v.count,
      color: INTENT_META[key]?.color ?? tone.faint,
      autoRate: v.count > 0 ? Math.round((v.auto / v.count) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count)

  // Revenue & lanes
  const estRevenue = loads.reduce((s, l) => s + (l.rate ?? 0), 0)
  // In flight means not delivered and not cancelled.
  const DONE = new Set(['delivered', 'cancelled'])
  const activeLoads = loads.filter(l => !DONE.has(l.status))
  const windowLoads = loads.filter(l => {
    const ts = l.created_at ? Date.parse(l.created_at) : NaN
    return !Number.isNaN(ts) && ts >= windowStart
  })
  const laneMap: Record<string, { loads: number; revenue: number }> = {}
  loads.forEach(l => {
    const pu = (l.pickup_location ?? '').split(',')[0].trim()
    const dl = (l.delivery_location ?? '').split(',')[0].trim()
    if (!pu || !dl) return
    const lane = `${pu} → ${dl}`
    if (!laneMap[lane]) laneMap[lane] = { loads: 0, revenue: 0 }
    laneMap[lane].loads++
    laneMap[lane].revenue += l.rate ?? 0
  })
  const laneRevenue: LaneRow[] = Object.entries(laneMap)
    .map(([lane, v]) => ({ lane, ...v }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 6)

  // Brokers, from the broker named on each load. Loads with neither a name
  // nor an email are left out rather than grouped under a made-up label.
  const brokerMap: Record<string, BrokerRow> = {}
  loads.forEach(l => {
    const name = (l.broker_name ?? '').trim() || (l.broker_email ?? '').trim()
    if (!name) return
    const k = name.toLowerCase()
    if (!brokerMap[k]) brokerMap[k] = { broker: name, email: l.broker_email, loads: 0, revenue: 0 }
    brokerMap[k].loads++
    brokerMap[k].revenue += l.rate ?? 0
  })
  const brokerRevenue = Object.values(brokerMap).sort((a, b) => b.revenue - a.revenue || b.loads - a.loads)

  const driverLoads: Record<string, DriverLoadRow> = {}
  loads.forEach(l => {
    if (!l.driver_id) return
    if (!driverLoads[l.driver_id]) driverLoads[l.driver_id] = { loads: 0, revenue: 0 }
    driverLoads[l.driver_id].loads++
    driverLoads[l.driver_id].revenue += l.rate ?? 0
  })

  return {
    totalEmails: threads.length,
    windowEmails: inWindow.length,
    windowAutoReplied: inWindow.filter(t => t.status === 'auto_replied').length,
    windowDays,
    autoReplied,
    pending,
    avgConfidence: Math.round(avgConf * 100),
    weeklyVolume,
    intents,
    drivers,
    loads,
    laneRevenue,
    brokerRevenue,
    driverLoads,
    estRevenue,
    activeLoads,
    deliveredCount: loads.filter(l => l.status === 'delivered').length,
    windowLoadCount: windowLoads.length,
    windowRevenue: windowLoads.reduce((s, l) => s + (l.rate ?? 0), 0),
    threads,
  }
}
