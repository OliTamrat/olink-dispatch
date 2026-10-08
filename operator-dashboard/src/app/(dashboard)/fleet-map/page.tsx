'use client'

import { useEffect, useRef, useState } from 'react'
import { Truck, Signal, Clock } from 'lucide-react'
import SlideOut from '@/components/SlideOut'
import { DriverDetailPanel, STATUS_META, apiToMapDriver, type MapDriver, type LoadStatus } from '@/components/DriverDetailPanel'
import { cn } from '@/lib/utils'
import { api, type ApiDriver } from '@/lib/api'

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

    drivers.forEach(d => {
      if (d.lat == null || d.lng == null) return
      const icon = Lf.divIcon({
        className: '',
        html: `<div style="background:${d.color};width:30px;height:30px;border-radius:50%;border:2px solid white;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;color:white;box-shadow:0 2px 6px rgba(0,0,0,0.4);">${d.init}</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      })
      const marker = Lf.marker([d.lat, d.lng], { icon })
        .addTo(mapRef.current)
        .bindTooltip(`${d.name} — ${STATUS_META[d.loadStatus].label}`, { direction: 'top', offset: [0, -16] })
      marker.on('click', () => onSelect(d))
      markersRef.current.push(marker)
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drivers, onSelect])

  const located = drivers.filter(d => d.lat != null).length

  return (
    <div className="relative w-full h-full">
      <div ref={ref} className="w-full h-full" />
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-surface/90 border border-border rounded-lg px-4 py-2 flex items-center gap-2 text-[11px] text-t-subtle z-[500] pointer-events-none">
        <Signal size={11} className={located > 0 ? 'text-success' : 'text-idle'} />
        {located > 0 ? `${located} driver${located > 1 ? 's' : ''} tracked via SMS` : 'Live GPS tracking — driver PWA coming soon'}
      </div>
    </div>
  )
}

export default function FleetMapPage() {
  const [selected,     setSelected]     = useState<MapDriver | null>(null)
  const [drivers,      setDrivers]      = useState<MapDriver[]>([])
  const [lastUpdated,  setLastUpdated]  = useState<Date | null>(null)
  const [pulse,        setPulse]        = useState(false)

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
    }

    fetchDrivers()
    const interval = setInterval(fetchDrivers, 15_000)
    return () => clearInterval(interval)
  }, [])

  return (
    <>
      <div className="flex flex-col md:flex-row h-[calc(100dvh-48px)]">
        {/* Map — isolation:isolate keeps Leaflet z-indexes contained */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0" style={{ isolation: 'isolate' }}>
          {/* Legend bar */}
          <div className="flex flex-wrap items-center gap-3 md:gap-6 px-4 md:px-6 py-2 md:py-2.5 border-b border-border bg-surface shrink-0">
            <div className="flex items-center gap-1.5">
              <Truck size={11} className="text-t-subtle" />
              <span className="text-[11px] font-semibold text-t-subtle uppercase tracking-wider">Live Fleet</span>
            </div>
            {(['empty', 'at_pickup', 'loaded', 'at_delivery'] as LoadStatus[]).map(s => (
              <div key={s} className="hidden sm:flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full" style={{ background: STATUS_META[s].color }} />
                <span className="text-[11px] text-t-subtle">{STATUS_META[s].label}</span>
              </div>
            ))}
            <div className="ml-auto flex items-center gap-2 text-[11px] text-t-subtle">
              <span
                className={cn('w-1.5 h-1.5 rounded-full transition-colors duration-500', pulse ? 'bg-available' : 'bg-t-subtle/40')}
              />
              {lastUpdated
                ? `Updated ${lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
                : 'Updating every 15s'
              }
            </div>
          </div>
          {/* isolation:isolate contains Leaflet's internal z-indexes (400-1000) */}
          <div className="h-[45vh] md:h-auto md:flex-1 relative" style={{ isolation: 'isolate' }}>
            <LiveMap drivers={drivers} onSelect={setSelected} />
          </div>
        </div>

        {/* Right panel — driver list */}
        <div className="w-full md:w-64 border-t md:border-t-0 md:border-l border-border bg-surface flex flex-col shrink-0 max-h-[45vh] md:max-h-none">
          <div className="px-4 py-3 border-b border-border">
            <p className="text-[13px] font-semibold text-t-primary flex items-center gap-2">
              <Truck size={13} className="text-cyan" /> Drivers
            </p>
            <p className="text-[11px] text-t-subtle mt-0.5">
              {drivers.filter(d => d.loadStatus === 'loaded' || d.loadStatus === 'at_pickup' || d.loadStatus === 'at_delivery').length} on load ·{' '}
              {drivers.filter(d => d.loadStatus === 'empty').length} available
            </p>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-border/50">
            {drivers.length === 0 && (
              <div className="px-4 py-8 text-center text-[12px] text-t-subtle">Loading drivers…</div>
            )}
            {drivers.map(d => (
              <button
                key={d.id}
                onClick={() => setSelected(d)}
                className={cn(
                  'w-full text-left px-4 py-3 hover:bg-raised transition-colors group',
                  selected?.id === d.id && 'bg-raised border-l-2 border-l-cyan'
                )}
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-full border-2 flex items-center justify-center text-[9px] font-bold shrink-0"
                    style={{ borderColor: d.color, color: d.color, background: 'rgb(var(--bg))' }}>
                    {d.init}
                  </div>
                  <div className="min-w-0">
                    <p className="text-[12px] font-medium text-t-primary truncate">{d.name}</p>
                    <p className="text-[10px] truncate" style={{ color: d.color }}>
                      {STATUS_META[d.loadStatus].label}
                    </p>
                  </div>
                </div>
                {(d.loadStatus === 'loaded' || d.loadStatus === 'at_delivery') && d.eta && (
                  <p className="text-[10px] text-cyan mt-1.5 pl-9 flex items-center gap-1">
                    <Clock size={9} /> ETA {d.eta}
                  </p>
                )}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Slide-out */}
      <SlideOut
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected?.name ?? ''}
        subtitle={selected ? STATUS_META[selected.loadStatus].label : ''}
        width="w-[420px]"
      >
        {selected && <DriverDetailPanel driver={selected} />}
      </SlideOut>
    </>
  )
}
