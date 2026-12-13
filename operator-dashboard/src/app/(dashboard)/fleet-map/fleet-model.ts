// The fleet map's rules and the data behind its pins and load routes.
// Shared by the Fleet map page and the Home screen's "On the road" card.
import { useEffect, useMemo, useState } from 'react'
import { type MapDriver } from '@/components/DriverDetailPanel'
import { tone } from '@/lib/palette'
import { api, type ApiLoad, type FleetHos } from '@/lib/api'
import { t, dateLocale } from '@/lib/i18n'
import type { Bucket, FleetPin, RouteDraw } from './FleetLeaflet'
import { interstatePath, type LatLng } from './fleet-geo'

/* ── rules ─────────────────────────────────────────────────────────────────── */

/** Load statuses where the truck is out working the load (mirrors the API's ON_THE_ROAD). */
export const ON_THE_ROAD = ['dispatched', 'at_pickup', 'picked_up', 'in_transit', 'at_delivery']
/** Before these, the truck is still heading to pickup. */
export const BEFORE_PICKUP = ['dispatched', 'at_pickup']
/** A position older than this is marked old on the map. */
export const STALE_MIN = 60

export const BUCKET: Record<Bucket, { label: string; color: string }> = {
  on_load:   { label: 'On a load', color: tone.accent },
  available: { label: 'Available', color: tone.success },
  off_duty:  { label: 'Off duty',  color: tone.muted },
}

export type Filter = 'all' | Bucket | 'stale'

export interface FleetRow {
  d: MapDriver
  bucket: Bucket
  load: ApiLoad | null
  hos: FleetHos | null
  located: boolean
  ageMin: number | null
  stale: boolean
}

export interface LoadGeo { pickup: LatLng; delivery: LatLng; miles: number; minutes: number }

/* ── formatting ────────────────────────────────────────────────────────────── */

export function minutesSince(iso: string | null): number | null {
  if (!iso) return null
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  return Number.isNaN(m) ? null : Math.max(0, m)
}

/** "GPS 5m ago", or the reason there is no fix. */
export function gpsAgo(min: number | null, located: boolean): string {
  if (!located) return t('No position on file')
  if (min == null) return t('GPS time unknown')
  if (min < 1) return t('GPS just now')
  if (min < 60) return t('GPS {ago}', { ago: t('{n}m ago', { n: min }) })
  const h = Math.floor(min / 60)
  return h < 24
    ? t('GPS {ago}', { ago: t('{n}h ago', { n: h }) })
    : t('GPS {ago}', { ago: t('{n}d ago', { n: Math.floor(h / 24) }) })
}

/** Short age for a pin: "3h", "126d". */
export function shortAge(min: number | null): string {
  if (min == null) return '?'
  if (min < 60) return `${min}m`
  const h = Math.floor(min / 60)
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`
}

export function hm(min: number | null): string {
  if (min == null) return '—'
  const v = Math.max(0, min), h = Math.floor(v / 60), m = v % 60
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`
}

/** Load times are stored as written (no zone), so they are shown as written. */
export function when(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleString(dateLocale(), { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

/** "Chicago, IL" from a full address, for the tight places. */
export function place(addr: string | null): string {
  if (!addr) return '?'
  const zip = /\s*\d{5}(-\d{4})?$/
  const parts = addr.split(',').map(s => s.trim()).filter(Boolean)
  if (parts.length >= 3 && /^(USA|US|United States)$/i.test(parts[parts.length - 1])) parts.pop()
  if (parts.length >= 2) return `${parts[parts.length - 2]}, ${parts[parts.length - 1].replace(zip, '')}`
  return addr
}

export function dutyLabel(s: string | null): string | null {
  if (s === 'driving') return t('Driving')
  if (s === 'on_duty') return t('On duty')
  if (s === 'sleeper') return t('Sleeper')
  if (s === 'off_duty') return t('Off duty')
  return null
}

export function loadStatusLabel(s: string): string {
  const m: Record<string, string> = {
    dispatched: t('Heading to pickup'), at_pickup: t('At pickup'), picked_up: t('Picked up'),
    in_transit: t('In transit'), at_delivery: t('At delivery'),
  }
  return m[s] ?? s.replace(/_/g, ' ')
}

/* ── truck-route geocoding, cached so the routing quota is spent once per load ── */

const GEO_TTL = 7 * 24 * 3600 * 1000
const geoMemo = new Map<string, Promise<LoadGeo | null>>()
export function loadGeo(l: ApiLoad): Promise<LoadGeo | null> {
  if (!l.pickup_location || !l.delivery_location) return Promise.resolve(null)
  const key = `olink.fleet.route:${l.pickup_location}|${l.delivery_location}`
  const hit = geoMemo.get(key)
  if (hit) return hit
  const p = (async () => {
    try {
      const raw = localStorage.getItem(key)
      if (raw) {
        const v = JSON.parse(raw) as LoadGeo & { ts: number }
        if (Date.now() - v.ts < GEO_TTL) return v
      }
    } catch { /* storage unavailable */ }
    const res = await api.truckRoute(l.pickup_location!, l.delivery_location!).catch(() => null)
    const r = res?.route
    if (!r || r.stops.length < 2) return null
    const v: LoadGeo = {
      pickup: [r.stops[0].lat, r.stops[0].lng],
      delivery: [r.stops[r.stops.length - 1].lat, r.stops[r.stops.length - 1].lng],
      miles: r.totalMiles, minutes: r.totalTimeMinutes,
    }
    try { localStorage.setItem(key, JSON.stringify({ ...v, ts: Date.now() })) } catch { /* full or blocked */ }
    return v
  })()
  geoMemo.set(key, p)
  return p
}


/* ── the model: rows, counts, pins and routes for one view ─────────────────── */

export function useFleetModel(drivers: MapDriver[], loads: ApiLoad[], hos: Map<string, FleetHos>, filter: Filter = 'all') {
  const [geo, setGeo] = useState<Map<string, LoadGeo | null>>(new Map())
  const [routes, setRoutes] = useState<RouteDraw[]>([])

  /* geocode each active load once */
  useEffect(() => {
    for (const l of loads) {
      if (geo.has(l.id)) continue
      loadGeo(l).then(g => setGeo(prev => (prev.has(l.id) ? prev : new Map(prev).set(l.id, g))))
    }
  }, [loads, geo])

  const rows: FleetRow[] = useMemo(() => drivers.map(d => {
    const load = loads.find(l => l.driver_id === d.id) ?? null
    const h = hos.get(d.id) ?? null
    const located = d.lat != null && d.lng != null
    const ageMin = minutesSince(d.lastPing)
    const onLoad = !!load || ['loaded', 'at_pickup', 'at_delivery'].includes(d.loadStatus)
    const bucket: Bucket = onLoad
      ? 'on_load'
      : h?.duty_status === 'off_duty' || h?.duty_status === 'sleeper' || d.loadStatus !== 'empty'
        ? 'off_duty'
        : 'available'
    return { d, bucket, load, hos: h, located, ageMin, stale: located && (ageMin == null || ageMin > STALE_MIN) }
  }), [drivers, loads, hos])

  const counts = useMemo(() => ({
    all: rows.length,
    on_load: rows.filter(r => r.bucket === 'on_load').length,
    available: rows.filter(r => r.bucket === 'available').length,
    off_duty: rows.filter(r => r.bucket === 'off_duty').length,
    stale: rows.filter(r => r.stale).length,
    located: rows.filter(r => r.located).length,
    none: rows.filter(r => !r.located).length,
  }), [rows])

  const shown = useMemo(() => rows.filter(r =>
    filter === 'all' ? true : filter === 'stale' ? r.stale : r.bucket === filter,
  ), [rows, filter])
  const onMap = useMemo(() => shown.filter(r => r.located), [shown])
  const noPos = useMemo(() => shown.filter(r => !r.located), [shown])

  /* load lines along the interstates, recomputed when a truck or a load moves */
  const routeKey = rows
    .filter(r => r.load && geo.get(r.load.id))
    .map(r => `${r.load!.id}:${r.load!.status}:${r.located ? `${r.d.lat!.toFixed(2)},${r.d.lng!.toFixed(2)}` : '-'}`)
    .join('|')
  useEffect(() => {
    let dead = false
    const jobs = rows.filter(r => r.load && geo.get(r.load.id)).map(async (r): Promise<RouteDraw> => {
      const g = geo.get(r.load!.id)!
      const at: LatLng | null = r.located ? [r.d.lat!, r.d.lng!] : null
      const base = {
        driverId: r.d.id, pickup: g.pickup, delivery: g.delivery,
        pickupTip: `${t('Pickup')} · ${place(r.load!.pickup_location)}`,
        deliveryTip: `${t('Delivery')} · ${place(r.load!.delivery_location)}`,
      }
      if (!at) return { ...base, done: null, todo: (await interstatePath(g.pickup, g.delivery)).path }
      if (BEFORE_PICKUP.includes(r.load!.status) || r.d.loadStatus === 'at_pickup') {
        const [a, b] = await Promise.all([interstatePath(at, g.pickup), interstatePath(g.pickup, g.delivery)])
        return { ...base, done: null, todo: [...a.path, ...b.path.slice(1)] }
      }
      const [a, b] = await Promise.all([interstatePath(g.pickup, at), interstatePath(at, g.delivery)])
      return { ...base, done: a.path, todo: b.path }
    })
    Promise.all(jobs).then(rs => { if (!dead) setRoutes(rs) }).catch(() => {})
    return () => { dead = true }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey])

  const pinKey = onMap.map(r => `${r.d.id}${r.bucket}${r.d.lat}${r.d.lng}${r.stale}${r.ageMin}`).join()
  const pins: FleetPin[] = useMemo(() => onMap.map(r => ({
    id: r.d.id, init: r.d.init, name: r.d.name, bucket: r.bucket,
    lat: r.d.lat!, lng: r.d.lng!, stale: r.stale, age: r.stale ? shortAge(r.ageMin) : null,
    tip: `${r.d.name} · ${t(BUCKET[r.bucket].label) /* i18n-ok: BUCKET labels are in common.json */} · ${gpsAgo(r.ageMin, true)}`,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  })), [pinKey])
  const shownIds = useMemo(() => new Set(shown.map(r => r.d.id)), [shown])
  const visibleRoutes = useMemo(() => routes.filter(r => shownIds.has(r.driverId)), [routes, shownIds])

  return { rows, counts, shown, onMap, noPos, pins, visibleRoutes, geo, routes }
}
