'use client'

import './fleet-map.css'
import dynamic from 'next/dynamic'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { MessageSquare, Phone, X, ChevronRight, MapPinOff, Search, Users } from 'lucide-react'
import SlideOut from '@/components/SlideOut'
import { DriverDetailPanel, STATUS_META, apiToMapDriver, type MapDriver } from '@/components/DriverDetailPanel'
import { cn } from '@/lib/utils'
import { tone } from '@/lib/palette'
import { StatusDot, Avatar, PageHeader, btn } from '@/components/ui'
import { ListCard, Toolbar, GroupHeader, EmptyState, SkeletonRows, matches } from '@/components/ListKit'
import { api, type ApiLoad, type FleetHos } from '@/lib/api'
import { t, dateLocale } from '@/lib/i18n'
import { BUCKET, ON_THE_ROAD, gpsAgo, hm, when, place, dutyLabel, loadStatusLabel, useFleetModel, type Filter, type FleetRow } from './fleet-model'

const FleetLeaflet = dynamic(() => import('./FleetLeaflet'), { ssr: false })

/* ── page ──────────────────────────────────────────────────────────────────── */

export default function FleetMapPage() {
  const [drivers, setDrivers] = useState<MapDriver[]>([])
  const [loads, setLoads] = useState<ApiLoad[]>([])
  const [hos, setHos] = useState<Map<string, FleetHos>>(new Map())
  const [loaded, setLoaded] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [pulse, setPulse] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [focusTick, setFocusTick] = useState(0)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [baseError, setBaseError] = useState(false)
  const [search, setSearch] = useState('')
  // The map refits to what the search leaves, once typing pauses.
  const [fitSearch, setFitSearch] = useState('')
  useEffect(() => {
    const id = setTimeout(() => setFitSearch(search.trim().toLowerCase()), 400)
    return () => clearTimeout(id)
  }, [search])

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

  const { rows, counts, onMap: onMapAll, noPos: noPosAll, pins: pinsAll, visibleRoutes: routesAll, geo, routes } = useFleetModel(drivers, loads, hos, filter)

  // Search narrows the list and the map together, by driver, truck or load.
  const hit = useCallback((r: FleetRow) => matches(search, r.d.name, r.d.truck?.unit_number,
    r.load?.load_number, r.load && place(r.load.pickup_location), r.load && place(r.load.delivery_location)), [search])
  const onMap = useMemo(() => onMapAll.filter(hit), [onMapAll, hit])
  const noPos = useMemo(() => noPosAll.filter(hit), [noPosAll, hit])
  const hitIds = useMemo(() => new Set([...onMap, ...noPos].map(r => r.d.id)), [onMap, noPos])
  const pins = useMemo(() => (search.trim() ? pinsAll.filter(p => hitIds.has(p.id)) : pinsAll), [pinsAll, hitIds, search])
  const visibleRoutes = useMemo(() => (search.trim() ? routesAll.filter(r => hitIds.has(r.driverId)) : routesAll), [routesAll, hitIds, search])
  const listed = onMap.length + noPos.length

  const selected = rows.find(r => r.d.id === selectedId && hitIds.has(r.d.id)) ?? null
  const selectedGeo = selected?.load ? geo.get(selected.load.id) ?? null : null

  const pickFromMap = useCallback((id: string | null) => { setSelectedId(id); if (!id) setDetailsOpen(false) }, [])
  const onBaseError = useCallback(() => setBaseError(true), [])
  function pickFromList(r: FleetRow) {
    setSelectedId(r.d.id)
    if (r.located) setFocusTick(x => x + 1)
    else setDetailsOpen(true)
  }

  const fitKey = `${loaded && drivers.length > 0 ? 1 : 0}|${filter}|${routes.length}|${fitSearch}`

  const chipItems = [
    { key: 'all', label: t('All'), count: counts.all },
    { key: 'on_load', label: t('On a load'), count: counts.on_load },
    { key: 'available', label: t('Available'), count: counts.available },
    { key: 'off_duty', label: t('Off duty'), count: counts.off_duty },
    { key: 'stale', label: t('Old GPS'), count: counts.stale },
  ]
  function clearAll() { setFilter('all'); setSearch(''); setSelectedId(null) }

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

        <Toolbar
          className="mb-3"
          chips={{ items: chipItems, value: filter, onChange: k => { setFilter(k as Filter); setSelectedId(null) }, label: t('Filter by status') }}
          search={{ value: search, onChange: setSearch, placeholder: t('Search driver, truck or load') }}
          onClear={clearAll}
          shown={listed}
          total={counts.all}
        />
        {/* The chips carry no colour, so the pin colours are named here, outside the map */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mb-3 text-[13px] text-t-subtle" aria-hidden>
          {(['on_load', 'available', 'off_duty'] as const).map(b => (
            <span key={b} className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full" style={{ background: BUCKET[b].color }} />{bucketLabel(b)}</span>
          ))}
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full border-[1.5px] border-dashed border-warning" />{t('Old GPS')}</span>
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
          <div className="min-w-0 flex flex-col gap-3 lg:h-[calc(100dvh-250px)] lg:min-h-[520px] lg:overflow-y-auto">
            <ListCard ariaLabel={t('Drivers')} title={t('Drivers')} count={listed}>
              {!loaded && drivers.length === 0 ? <SkeletonRows n={4} /> : drivers.length === 0 ? (
                <EmptyState icon={Users} title={t('No drivers yet')} body={t('Drivers appear here once they are added to your carrier.')} />
              ) : listed === 0 ? (
                <EmptyState icon={Search} title={t('Nothing matches')} body={t('Try another status or clear the search.')} onClear={clearAll} />
              ) : (
                <>
                  <GroupHeader label={t('On the map')} count={onMap.length} />
                  {onMap.length === 0
                    ? <p className="px-4 md:px-5 py-3 text-[14.5px] text-t-subtle border-t border-border">{t('No driver in this view has a position.')}</p>
                    : onMap.map(r => <DriverRow key={r.d.id} r={r} selected={selectedId === r.d.id} onPick={() => pickFromList(r)} />)}
                  {noPos.length > 0 && (
                    <>
                      <GroupHeader label={t('No position on file')} count={noPos.length} />
                      {noPos.map(r => <DriverRow key={r.d.id} r={r} selected={selectedId === r.d.id} onPick={() => pickFromList(r)} />)}
                      <p className="text-[13.5px] text-t-subtle leading-relaxed px-4 md:px-5 py-3 border-t border-border flex gap-1.5">
                        <MapPinOff size={14} className="shrink-0 mt-[3px]" />
                        {t('These drivers show on the map once they open the Driver app or text their location.')}
                      </p>
                    </>
                  )}
                </>
              )}
            </ListCard>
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

function bucketLabel(b: keyof typeof BUCKET): string {
  return { on_load: t('On a load'), available: t('Available'), off_duty: t('Off duty') }[b]
}

function DriverRow({ r, selected, onPick }: { r: FleetRow; selected: boolean; onPick: () => void }) {
  const sub = r.load
    ? `${r.load.load_number ? `#${r.load.load_number}` : t('Load')} · ${place(r.load.pickup_location)} → ${place(r.load.delivery_location)}`
    : [gpsAgo(r.ageMin, r.located), r.d.truck?.unit_number ? t('Unit {n}', { n: r.d.truck.unit_number }) : null].filter(Boolean).join(' · ')
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={selected}
      className={cn(
        'w-full text-left flex items-center gap-3 px-4 md:px-5 min-h-[60px] py-2.5 border-t border-border hover:bg-raised/70 transition-colors focus:outline-none focus-visible:bg-raised',
        selected && 'bg-raised/70 shadow-[inset_2px_0_0_rgb(var(--accent))]',
      )}
    >
      <Avatar initials={r.d.init} ring={BUCKET[r.bucket].color} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15.5px] font-medium text-t-primary">{r.d.name}</span>
        <span className={cn('block truncate text-[13.5px] mt-0.5', r.stale ? 'text-warning' : 'text-t-subtle')}>{sub}</span>
      </span>
      <span className="shrink-0 flex flex-col items-end gap-0.5">
        <StatusDot color={BUCKET[r.bucket].color} label={bucketLabel(r.bucket)} />
        {r.stale && <StatusDot color={tone.warning} label={t('Old GPS')} />}
      </span>
    </button>
  )
}
