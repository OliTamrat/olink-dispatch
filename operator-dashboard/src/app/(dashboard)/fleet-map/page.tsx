'use client'

import './fleet-map.css'
import dynamic from 'next/dynamic'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { MessageSquare, Phone, X, ChevronRight, MapPinOff } from 'lucide-react'
import SlideOut from '@/components/SlideOut'
import { DriverDetailPanel, STATUS_META, apiToMapDriver, type MapDriver } from '@/components/DriverDetailPanel'
import { cn } from '@/lib/utils'
import { tone } from '@/lib/palette'
import { Panel, Row, StatusDot, Avatar, PageHeader, btn } from '@/components/ui'
import { api, type ApiLoad, type FleetHos } from '@/lib/api'
import { t, dateLocale } from '@/lib/i18n'
import type { Bucket, FleetPin, RouteDraw } from './FleetLeaflet'
import { interstatePath, type LatLng } from './fleet-geo'

const FleetLeaflet = dynamic(() => import('./FleetLeaflet'), { ssr: false })

/* ── rules ─────────────────────────────────────────────────────────────────── */

/** Load statuses where the truck is out working the load (mirrors the API's ON_THE_ROAD). */
const ON_THE_ROAD = ['dispatched', 'at_pickup', 'picked_up', 'in_transit', 'at_delivery']
/** Before these, the truck is still heading to pickup. */
const BEFORE_PICKUP = ['dispatched', 'at_pickup']
/** A position older than this is marked old on the map. */
const STALE_MIN = 60

const BUCKET: Record<Bucket, { label: string; color: string }> = {
  on_load:   { label: 'On a load', color: tone.accent },
  available: { label: 'Available', color: tone.success },
  off_duty:  { label: 'Off duty',  color: tone.muted },
}

type Filter = 'all' | Bucket | 'stale'

interface FleetRow {
  d: MapDriver
  bucket: Bucket
  load: ApiLoad | null
  hos: FleetHos | null
  located: boolean
  ageMin: number | null
  stale: boolean
}

interface LoadGeo { pickup: LatLng; delivery: LatLng; miles: number; minutes: number }

/* ── formatting ────────────────────────────────────────────────────────────── */

function minutesSince(iso: string | null): number | null {
  if (!iso) return null
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  return Number.isNaN(m) ? null : Math.max(0, m)
}

/** "GPS 5m ago", or the reason there is no fix. */
function gpsAgo(min: number | null, located: boolean): string {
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
function shortAge(min: number | null): string {
  if (min == null) return '?'
  if (min < 60) return `${min}m`
  const h = Math.floor(min / 60)
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`
}

function hm(min: number | null): string {
  if (min == null) return '—'
  const v = Math.max(0, min), h = Math.floor(v / 60), m = v % 60
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`
}

/** Load times are stored as written (no zone), so they are shown as written. */
function when(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleString(dateLocale(), { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

/** "Chicago, IL" from a full address, for the tight places. */
function place(addr: string | null): string {
  if (!addr) return '?'
  const zip = /\s*\d{5}(-\d{4})?$/
  const parts = addr.split(',').map(s => s.trim()).filter(Boolean)
  if (parts.length >= 3 && /^(USA|US|United States)$/i.test(parts[parts.length - 1])) parts.pop()
  if (parts.length >= 2) return `${parts[parts.length - 2]}, ${parts[parts.length - 1].replace(zip, '')}`
  return addr
}

function dutyLabel(s: string | null): string | null {
  if (s === 'driving') return t('Driving')
  if (s === 'on_duty') return t('On duty')
  if (s === 'sleeper') return t('Sleeper')
  if (s === 'off_duty') return t('Off duty')
  return null
}

function loadStatusLabel(s: string): string {
  const m: Record<string, string> = {
    dispatched: t('Heading to pickup'), at_pickup: t('At pickup'), picked_up: t('Picked up'),
    in_transit: t('In transit'), at_delivery: t('At delivery'),
  }
  return m[s] ?? s.replace(/_/g, ' ')
}

/* ── truck-route geocoding, cached so the routing quota is spent once per load ── */

const GEO_TTL = 7 * 24 * 3600 * 1000
const geoMemo = new Map<string, Promise<LoadGeo | null>>()
function loadGeo(l: ApiLoad): Promise<LoadGeo | null> {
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

/* ── page ──────────────────────────────────────────────────────────────────── */

export default function FleetMapPage() {
  const [drivers, setDrivers] = useState<MapDriver[]>([])
  const [loads, setLoads] = useState<ApiLoad[]>([])
  const [hos, setHos] = useState<Map<string, FleetHos>>(new Map())
  const [geo, setGeo] = useState<Map<string, LoadGeo | null>>(new Map())
  const [routes, setRoutes] = useState<RouteDraw[]>([])
  const [loaded, setLoaded] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [pulse, setPulse] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [focusTick, setFocusTick] = useState(0)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [baseError, setBaseError] = useState(false)

  /* drivers and trucks every 15 s; loads and hours every minute */
  useEffect(() => {
    let n = 0
    function tick() {
      api.drivers().then(ds => {
        api.trucks().then(ts => {
          const byDriver = new Map(ts.filter(x => x.current_driver_id).map(x => [x.current_driver_id!, x]))
          setDrivers(ds.map(d => apiToMapDriver(d, byDriver.get(d.id) ?? null)))
        }).catch(() => setDrivers(ds.map(d => apiToMapDriver(d, null))))
        setLastUpdated(new Date()); setPulse(true); setTimeout(() => setPulse(false), 1000)
      }).catch(() => {}).finally(() => setLoaded(true))
      if (n++ % 4 === 0) {
        api.loads().then(ls => setLoads(ls.filter(l => l.driver_id && ON_THE_ROAD.includes(l.status)))).catch(() => {})
        api.fleetHos().then(hs => setHos(new Map(hs.map(h => [h.driver_id, h])))).catch(() => {})
      }
    }
    tick()
    const id = setInterval(tick, 15_000)
    return () => clearInterval(id)
  }, [])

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

  const selected = rows.find(r => r.d.id === selectedId) ?? null
  const selectedGeo = selected?.load ? geo.get(selected.load.id) ?? null : null

  const pickFromMap = useCallback((id: string | null) => { setSelectedId(id); if (!id) setDetailsOpen(false) }, [])
  const onBaseError = useCallback(() => setBaseError(true), [])
  function pickFromList(r: FleetRow) {
    setSelectedId(r.d.id)
    if (r.located) setFocusTick(x => x + 1)
    else setDetailsOpen(true)
  }

  const fitKey = `${loaded && drivers.length > 0 ? 1 : 0}|${filter}|${routes.length}`

  const chips: [Filter, string, number, string | null][] = [
    ['all', t('All'), counts.all, null],
    ['on_load', t('On a load'), counts.on_load, BUCKET.on_load.color],
    ['available', t('Available'), counts.available, BUCKET.available.color],
    ['off_duty', t('Off duty'), counts.off_duty, BUCKET.off_duty.color],
    ['stale', t('Old GPS'), counts.stale, 'stale'],
  ]

  return (
    <>
      <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1500px]">
        <PageHeader
          eyebrow={t('Fleet')}
          title={t('Fleet map')}
          subtitle={t('{onLoad} on a load, {available} available, {off} off duty. {located} on the map, {none} with no position.', {
            onLoad: counts.on_load, available: counts.available, off: counts.off_duty, located: counts.located, none: counts.none,
          })}
          right={
            <span className="inline-flex items-center gap-2 text-[14px] text-t-subtle">
              <span className={cn('w-[7px] h-[7px] rounded-full transition-colors duration-500', pulse ? 'bg-success' : 'bg-t-subtle/40')} />
              {lastUpdated
                ? <>{t('Updated')} <span className="tabular-nums">{lastUpdated.toLocaleTimeString(dateLocale(), { hour: 'numeric', minute: '2-digit', second: '2-digit' })}</span></>
                : t('Updating every 15s')}
            </span>
          }
        />

        {/* Filters, which double as the colour key */}
        <div role="group" aria-label={t('Filter by status')} className="fm-chips -mx-5 px-5 md:mx-0 md:px-0 mb-3">
          {chips.map(([k, label, n, c]) => (
            <button key={k} type="button" aria-pressed={filter === k} onClick={() => { setFilter(k); setSelectedId(null) }}
              className={cn('fm-chip', filter === k && 'on')}>
              {c === 'stale' ? <span className="key stale" /> : c ? <span className="key" style={{ background: c }} /> : null}
              {label}<span className="n">{n}</span>
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-4">
          {/* Map. isolation keeps Leaflet's own z-indexes (400 to 1000) inside the card. */}
          <div className="relative h-[60vh] min-h-[400px] lg:h-[calc(100dvh-250px)] lg:min-h-[520px] rounded-[20px] border border-border overflow-hidden fm-shell" style={{ isolation: 'isolate' }}>
            <FleetLeaflet
              pins={pins}
              routes={visibleRoutes}
              selectedId={selectedId}
              focusTick={focusTick}
              fitKey={fitKey}
              onSelect={pickFromMap}
              onBaseError={onBaseError}
              attribution={t('Map data: US Census Bureau, Natural Earth')}
            />

            {/* Key for what the chips do not explain */}
            <div className="fm-key absolute top-3 left-3 z-[1001] pointer-events-none">
              <span><i className="ln" />{t('Load route')}</span>
              <span><i className="pd">P</i>{t('Pickup')}</span>
              <span><i className="pd">D</i>{t('Delivery')}</span>
            </div>

            {baseError && (
              <div className="absolute top-14 left-3 right-3 sm:right-auto z-[1001] fm-note">{t('The map background did not load. Drivers are still placed correctly.')}</div>
            )}
            {loaded && counts.located === 0 && drivers.length > 0 && (
              <div className="absolute inset-x-3 top-14 z-[1001] fm-note text-center">{t('No driver has shared a position yet')}</div>
            )}

            {/* Drill-down for the picked driver */}
            {selected && (
              <div className="fm-card absolute z-[1002] left-3 right-3 bottom-3 sm:right-auto sm:w-[380px]" role="dialog" aria-label={selected.d.name}>
                <div className="flex items-start gap-3">
                  <Avatar initials={selected.d.init} ring={BUCKET[selected.bucket].color} size={40} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[16.5px] font-semibold text-t-primary truncate">{selected.d.name}</p>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      <StatusDot color={BUCKET[selected.bucket].color} label={t(BUCKET[selected.bucket].label) /* i18n-ok: BUCKET labels are in common.json */} />
                      {selected.stale && <StatusDot color={tone.warning} label={t('Old GPS')} />}
                    </div>
                  </div>
                  <button type="button" onClick={() => setSelectedId(null)} aria-label={t('Close')} className="w-8 h-8 -mr-1 -mt-1 inline-flex items-center justify-center rounded-full text-t-subtle hover:text-t-primary hover:bg-raised">
                    <X size={16} />
                  </button>
                </div>

                <dl className="fm-facts mt-3">
                  <div><dt>{t('Last update')}</dt><dd className={selected.stale ? 'text-warning' : undefined}>{gpsAgo(selected.ageMin, selected.located)}</dd></div>
                  <div><dt>{t('Truck')}</dt><dd>{selected.d.truck?.unit_number ? t('Unit {n}', { n: selected.d.truck.unit_number }) : t('No truck assigned')}</dd></div>
                  {selected.load ? (
                    <>
                      <div><dt>{t('Load')}</dt><dd>{selected.load.load_number ?? selected.load.id.slice(0, 8)} · {loadStatusLabel(selected.load.status)}</dd></div>
                      <div><dt>{t('Lane')}</dt><dd>{place(selected.load.pickup_location)} → {place(selected.load.delivery_location)}</dd></div>
                      {when(selected.load.delivery_time) && <div><dt>{t('Delivery')}</dt><dd>{when(selected.load.delivery_time)}</dd></div>}
                      <div><dt>{t('Route')}</dt><dd>{selectedGeo
                        ? t('{mi} mi, about {time} driving', { mi: Math.round(selectedGeo.miles).toLocaleString(dateLocale()), time: hm(selectedGeo.minutes) })
                        : geo.has(selected.load.id) ? t('Not found for these addresses') : t('Looking up…')}</dd></div>
                    </>
                  ) : (
                    <div><dt>{t('Load')}</dt><dd>{t('No load right now')}</dd></div>
                  )}
                  <div>
                    <dt>{t('Hours left')}</dt>
                    <dd>
                      {selected.hos?.source === 'eld'
                        ? <>{t('Drive {d} · Shift {s} · Cycle {c}', { d: hm(selected.hos.drive_remaining_min), s: hm(selected.hos.shift_remaining_min), c: hm(selected.hos.cycle_remaining_min) })}{dutyLabel(selected.hos.duty_status) ? <span className="text-t-subtle"> · {dutyLabel(selected.hos.duty_status)}</span> : null}</>
                        : <span className="text-t-subtle">{selected.hos?.reason === 'No ELD connected.' ? t('No ELD connected') : selected.hos?.reason ? t('No recent hours reading') : '—'}</span>}
                    </dd>
                  </div>
                </dl>

                <div className="flex gap-2 mt-3">
                  <button type="button" onClick={() => setDetailsOpen(true)} className={cn(btn.primary, 'flex-1 h-[40px]')}>
                    {t('Details')} <ChevronRight size={15} />
                  </button>
                  <a href={`sms:${selected.d.phone}`} className={cn(btn.secondary, 'h-[40px] px-3.5')} aria-label={t('Text {name}', { name: selected.d.name })}><MessageSquare size={15} /></a>
                  <a href={`tel:${selected.d.phone}`} className={cn(btn.secondary, 'h-[40px] px-3.5')} aria-label={t('Call {name}', { name: selected.d.name })}><Phone size={15} /></a>
                </div>
              </div>
            )}
          </div>

          {/* The list, in step with the map */}
          <div className="min-w-0 flex flex-col gap-4 lg:h-[calc(100dvh-250px)] lg:min-h-[520px] lg:overflow-y-auto">
            <section>
              <div className="flex items-center justify-between px-1 mb-2">
                <p className="eyebrow">{t('On the map')}</p>
                <span className="text-[14px] text-t-subtle tabular-nums">{onMap.length}</span>
              </div>
              <Panel>
                {!loaded && drivers.length === 0 && Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3 px-4 py-3.5">
                    <div className="w-8 h-8 rounded-full skeleton" />
                    <div className="flex-1 space-y-2"><div className="h-3 w-32 rounded skeleton" /><div className="h-2.5 w-20 rounded skeleton" /></div>
                  </div>
                ))}
                {loaded && drivers.length === 0 && (
                  <div className="px-5 py-10 text-center">
                    <p className="font-display text-[24px] text-t-primary">{t('No drivers yet')}</p>
                    <p className="text-[14.5px] text-t-subtle mt-1">{t('Drivers appear here once they are added to your carrier.')}</p>
                  </div>
                )}
                {loaded && drivers.length > 0 && onMap.length === 0 && (
                  <p className="px-4 py-4 text-[14.5px] text-t-subtle">{t('No driver in this view has a position.')}</p>
                )}
                {onMap.map(r => <DriverRow key={r.d.id} r={r} selected={selectedId === r.d.id} onPick={() => pickFromList(r)} />)}
              </Panel>
            </section>

            {noPos.length > 0 && (
              <section>
                <div className="flex items-center justify-between px-1 mb-2">
                  <p className="eyebrow">{t('No position on file')}</p>
                  <span className="text-[14px] text-t-subtle tabular-nums">{noPos.length}</span>
                </div>
                <Panel>
                  {noPos.map(r => <DriverRow key={r.d.id} r={r} selected={selectedId === r.d.id} onPick={() => pickFromList(r)} />)}
                </Panel>
                <p className="text-[13.5px] text-t-subtle leading-relaxed mt-2 px-1 flex gap-1.5">
                  <MapPinOff size={14} className="shrink-0 mt-[3px]" />
                  {t('These drivers show on the map once they open the Driver app or text their location.')}
                </p>
              </section>
            )}
          </div>
        </div>
      </div>

      <SlideOut
        open={detailsOpen && selected !== null}
        onClose={() => setDetailsOpen(false)}
        title={selected?.d.name ?? ''}
        subtitle={selected ? t(STATUS_META[selected.d.loadStatus].label) /* i18n-ok: STATUS_META labels are in common.json */ : ''}
        width="w-[420px]"
      >
        {selected && <DriverDetailPanel driver={selected.d} />}
      </SlideOut>
    </>
  )
}

function DriverRow({ r, selected, onPick }: { r: FleetRow; selected: boolean; onPick: () => void }) {
  const sub = r.load
    ? `${r.load.load_number ?? t('Load')} · ${place(r.load.pickup_location)} → ${place(r.load.delivery_location)}`
    : [gpsAgo(r.ageMin, r.located), r.d.truck?.unit_number ? t('Unit {n}', { n: r.d.truck.unit_number }) : null].filter(Boolean).join(' · ')
  return (
    <div className={cn('fm-row', selected && 'is-sel', r.stale && 'is-stale')}>
      <Row
        onClick={onPick}
        leading={<Avatar initials={r.d.init} ring={BUCKET[r.bucket].color} />}
        title={r.d.name}
        subtitle={sub}
        trailingSub={
          <span className="inline-flex flex-wrap justify-end gap-1">
            {r.stale && <StatusDot color={tone.warning} label={t('Old GPS')} />}
            <StatusDot color={BUCKET[r.bucket].color} label={t(BUCKET[r.bucket].label) /* i18n-ok: BUCKET labels are in common.json */} />
          </span>
        }
      />
    </div>
  )
}
