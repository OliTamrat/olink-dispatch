'use client'

import { useEffect, useRef, useState } from 'react'
import { Clock } from 'lucide-react'
import SlideOut from '@/components/SlideOut'
import { DriverDetailPanel, STATUS_META, apiToMapDriver, type MapDriver, type LoadStatus } from '@/components/DriverDetailPanel'
import { cn } from '@/lib/utils'
import { tone } from '@/lib/palette'
import { Panel, Row, StatusDot, Avatar, PageHeader } from '@/components/ui'
import { api, type ApiDriver } from '@/lib/api'
import { t, dateLocale } from '@/lib/i18n'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type LeafletLib = any

function LiveMap({ drivers, onSelect }: { drivers: MapDriver[]; onSelect: (d: MapDriver) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mapRef = useRef<any>(null)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const observerRef = useRef<any>(null)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const markersRef = useRef<any[]>([])

  // Effect 1: init map ONCE
  useEffect(() => {
    if (!ref.current) return

    function init(Lf: LeafletLib) {
      if (!ref.current || mapRef.current) return
      if (!document.getElementById('leaflet-css')) {
        const link = document.createElement('link')
        link.id = 'leaflet-css'; link.rel = 'stylesheet'
        link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'
        document.head.appendChild(link)
      }
      mapRef.current = Lf.map(ref.current, { center: [37.8, -96], zoom: 4, zoomControl: false })
      Lf.control.zoom({ position: 'bottomleft' }).addTo(mapRef.current)

      // Basemap tiles. CARTO was used here until it began requiring an API key
      // for anonymous traffic, and it does not fail cleanly — the server still
      // returns HTTP 200 with every tile stamped "API KEY REQUIRED", which is
      // why nothing logged an error while the watermark covered the map.
      // Esri's Canvas basemaps are keyless and ship real dark and light
      // variants, so the theme swap is a tileset rather than a CSS filter.
      const ESRI_TILES = {
        dark: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
        light: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
      }
      const ESRI_ATTRIB = '&copy; <a href="https://www.esri.com/">Esri</a> &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap contributors'
      const isDark = () => document.documentElement.classList.contains('dark')
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const tiles: any = Lf.tileLayer(isDark() ? ESRI_TILES.dark : ESRI_TILES.light, {
        attribution: ESRI_ATTRIB,
        maxZoom: 16,
      }).addTo(mapRef.current)

      observerRef.current = new MutationObserver(() =>
        tiles.setUrl(isDark() ? ESRI_TILES.dark : ESRI_TILES.light),
      )
      observerRef.current.observe(document.documentElement, { attributeFilter: ['class'] })

      setTimeout(() => mapRef.current?.invalidateSize(), 200)
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const w = window as any
    if (w.L) { init(w.L) } else {
      const s = document.createElement('script')
      s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'
      s.onload = () => init(w.L)
      document.head.appendChild(s)
    }
    return () => {
      observerRef.current?.disconnect()
      observerRef.current = null
      mapRef.current?.remove()
      mapRef.current = null
    }
  }, [])

  // Effect 2: update markers whenever drivers list changes (no map re-init)
  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const Lf = (window as any).L
    if (!Lf || !mapRef.current) return

    markersRef.current.forEach(m => m.remove())
    markersRef.current = []

    // Pulse ring keyframe (Tailwind animate-ping does not reach divIcon HTML).
    if (!document.getElementById('olink-ping-style')) {
      const st = document.createElement('style')
      st.id = 'olink-ping-style'
      st.textContent = '@keyframes olinkPing{75%,100%{transform:scale(2.2);opacity:0}}'
      document.head.appendChild(st)
    }

    drivers.forEach(d => {
      if (d.lat == null || d.lng == null) return
      const recent = d.lastPing && (Date.now() - new Date(d.lastPing).getTime()) < 15 * 60 * 1000
      const pulseRing = recent
        ? `<span style="position:absolute;inset:0;border-radius:50%;background:${d.color};opacity:0.35;animation:olinkPing 1.5s cubic-bezier(0,0,0.2,1) infinite;"></span>`
        : ''
      const icon = Lf.divIcon({
        className: '',
        html: `<div style="position:relative;width:38px;height:38px;display:flex;align-items:center;justify-content:center;">${pulseRing}<div style="position:relative;background:${d.color};width:34px;height:34px;border-radius:50%;border:2.5px solid white;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;color:white;box-shadow:0 3px 12px rgba(0,0,0,0.45);">${d.init}</div></div>`,
        iconSize: [38, 38],
        iconAnchor: [19, 19],
      })
      const marker = Lf.marker([d.lat, d.lng], { icon })
        .addTo(mapRef.current)
        .bindTooltip(`${d.name} — ${t(STATUS_META[d.loadStatus].label)}`, // i18n-ok: STATUS_META labels are in common.json
          { direction: 'top', offset: [0, -16] })
      marker.on('click', () => onSelect(d))
      markersRef.current.push(marker)
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drivers, onSelect])

  const located = drivers.filter(d => d.lat != null).length

  return (
    <div className="relative w-full h-full">
      <div ref={ref} className="w-full h-full" />
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-[500] pointer-events-none flex items-center gap-2 px-3 py-1.5 rounded-full bg-bg/90 backdrop-blur border border-border">
        <span className="w-[7px] h-[7px] rounded-full" style={{ background: located > 0 ? tone.success : tone.warning }} />
        <span className="text-[13.5px] text-t-muted">
          {located > 0
            ? drivers.length === 1
              ? t('{n} of 1 driver with a position', { n: located })
              : t('{n} of {total} drivers with a position', { n: located, total: drivers.length })
            : t('No driver has shared a position yet')}
        </span>
      </div>
    </div>
  )
}

/** "GPS 5m ago", or the reason there is no fix. */
function gpsAgo(iso: string | null): string {
  if (!iso) return t('No position on file')
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (Number.isNaN(m)) return t('No position on file')
  if (m < 1) return t('GPS just now')
  if (m < 60) return t('GPS {ago}', { ago: t('{n}m ago', { n: m }) })
  const h = Math.floor(m / 60)
  return h < 24
    ? t('GPS {ago}', { ago: t('{n}h ago', { n: h }) })
    : t('GPS {ago}', { ago: t('{n}d ago', { n: Math.floor(h / 24) }) })
}

const ON_LOAD: LoadStatus[] = ['loaded', 'at_pickup', 'at_delivery']

export default function FleetMapPage() {
  const [selected,     setSelected]     = useState<MapDriver | null>(null)
  const [drivers,      setDrivers]      = useState<MapDriver[]>([])
  const [lastUpdated,  setLastUpdated]  = useState<Date | null>(null)
  const [pulse,        setPulse]        = useState(false)
  const [loaded,       setLoaded]       = useState(false)

  useEffect(() => {
    function fetchDrivers() {
      // Load drivers first — never blocked by trucks
      api.drivers()
        .then(driverData => {
          // Build driver list with no truck info initially
          const mapped = driverData.map(d => apiToMapDriver(d, null))
          setDrivers(mapped)
          setSelected(prev => prev ? (mapped.find(d => d.id === prev.id) ?? prev) : null)
          setLastUpdated(new Date())
          setPulse(true)
          setTimeout(() => setPulse(false), 1000)

          // Then enhance with truck data — failure is non-fatal
          api.trucks()
            .then(truckData => {
              const truckByDriver = new Map(
                truckData
                  .filter(t => t.current_driver_id)
                  .map(t => [t.current_driver_id!, t])
              )
              const enhanced = driverData.map(d => apiToMapDriver(d, truckByDriver.get(d.id) ?? null))
              setDrivers(enhanced)
              setSelected(prev => prev ? (enhanced.find(d => d.id === prev.id) ?? prev) : null)
            })
            .catch(() => {}) // truck failure never breaks the map
        })
        .catch(() => {})
        .finally(() => setLoaded(true))
    }

    fetchDrivers()
    const interval = setInterval(fetchDrivers, 15_000)
    return () => clearInterval(interval)
  }, [])

  const onLoad = drivers.filter(d => ON_LOAD.includes(d.loadStatus)).length
  const available = drivers.filter(d => d.loadStatus === 'empty').length
  const located = drivers.filter(d => d.lat != null).length

  return (
    <>
      <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1400px]">
        <PageHeader
          eyebrow={t('Fleet')}
          title={t('Fleet map')}
          subtitle={t('{onLoad} on a load, {available} available, {located} with a position on the map.', { onLoad, available, located })}
          right={
            <span className="inline-flex items-center gap-2 text-[14px] text-t-subtle">
              <span
                className={cn('w-[7px] h-[7px] rounded-full transition-colors duration-500', pulse ? 'bg-success' : 'bg-t-subtle/40')}
              />
              {lastUpdated
                ? <>{t('Updated')} <span className="tabular-nums">{lastUpdated.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span></>
                : t('Updating every 15s')}
            </span>
          }
        />

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-4">
          {/* Map — isolation:isolate contains Leaflet's internal z-indexes (400-1000) */}
          <div
            className="relative h-[45vh] lg:h-[calc(100dvh-210px)] min-h-[360px] rounded-xl border border-border overflow-hidden"
            style={{ isolation: 'isolate' }}
          >
            <LiveMap drivers={drivers} onSelect={setSelected} />
            {/* Legend */}
            <div className="absolute top-3 left-3 z-[1001] hidden sm:flex items-center gap-4 px-3.5 py-2 rounded-full bg-bg/90 backdrop-blur border border-border">
              {(['empty', 'at_pickup', 'loaded', 'at_delivery'] as LoadStatus[]).map(s => (
                <StatusDot key={s} color={STATUS_META[s].color} label={t(STATUS_META[s].label) /* i18n-ok: STATUS_META labels are in common.json */} />
              ))}
            </div>
          </div>

          {/* Driver list */}
          <div className="min-w-0 flex flex-col lg:h-[calc(100dvh-210px)] min-h-0">
            <div className="flex items-center justify-between px-1 mb-2">
              <p className="eyebrow">{t('Drivers')}</p>
              <span className="text-[14px] text-t-subtle tabular-nums">{drivers.length}</span>
            </div>
            <Panel className="min-h-0 overflow-y-auto max-h-[45vh] lg:max-h-full">
              {!loaded && drivers.length === 0 && Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3 px-4 py-3.5">
                  <div className="w-8 h-8 rounded-full skeleton" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3 w-32 rounded skeleton" />
                    <div className="h-2.5 w-20 rounded skeleton" />
                  </div>
                </div>
              ))}
              {loaded && drivers.length === 0 && (
                <div className="px-5 py-10 text-center">
                  <p className="font-display text-[24px] text-t-primary">{t('No drivers yet')}</p>
                  <p className="text-[14.5px] text-t-subtle mt-1">{t('Drivers appear here once they are added to your carrier.')}</p>
                </div>
              )}
              {drivers.map(d => (
                <div key={d.id} className={cn(selected?.id === d.id && 'bg-raised')}>
                  <Row
                    onClick={() => setSelected(d)}
                    leading={<Avatar initials={d.init} ring={d.loadStatus === 'idle' ? undefined : d.color} />}
                    title={d.name}
                    subtitle={
                      (d.loadStatus === 'loaded' || d.loadStatus === 'at_delivery') && d.eta
                        ? <span className="inline-flex items-center gap-1"><Clock size={11} /> ETA {d.eta}</span>
                        : [gpsAgo(d.lastPing), d.truck?.unit_number ? t('Unit {n}', { n: d.truck.unit_number }) : null].filter(Boolean).join(' · ')
                    }
                    trailingSub={<StatusDot color={d.color} label={t(STATUS_META[d.loadStatus].label) /* i18n-ok: STATUS_META labels are in common.json */} />}
                  />
                </div>
              ))}
            </Panel>
          </div>
        </div>
      </div>

      {/* Slide-out */}
      <SlideOut
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected?.name ?? ''}
        subtitle={selected ? t(STATUS_META[selected.loadStatus].label) /* i18n-ok: STATUS_META labels are in common.json */ : ''}
        width="w-[420px]"
      >
        {selected && <DriverDetailPanel driver={selected} />}
      </SlideOut>
    </>
  )
}
