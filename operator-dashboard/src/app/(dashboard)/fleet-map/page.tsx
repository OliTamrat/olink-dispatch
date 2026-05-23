'use client'

import { useEffect, useRef, useState } from 'react'
import { Truck, MapPin, Phone, Mail, Signal, Clock, AlertTriangle } from 'lucide-react'
import SlideOut from '@/components/SlideOut'
import { cn } from '@/lib/utils'
import { api, type ApiDriver } from '@/lib/api'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type LeafletLib = any

// 4-state load status driven by SMS — takes priority over coarse drivers.status
type LoadStatus = 'empty' | 'loaded' | 'at_pickup' | 'at_delivery' | 'idle'

interface MapDriver {
  id: string; init: string; name: string
  loadStatus: LoadStatus; color: string
  phone: string; email: string; eta: string | null
  lat: number | null; lng: number | null
  rawLoadStatus: string | null; lastPing: string | null
}

const STATUS_META: Record<LoadStatus, { label: string; color: string }> = {
  'empty':       { label: 'Available',   color: '#10B981' },
  'loaded':      { label: 'In Transit',  color: '#3B82F6' },
  'at_pickup':   { label: 'At Pickup',   color: '#F59E0B' },
  'at_delivery': { label: 'At Delivery', color: '#06B6D4' },
  'idle':        { label: 'Idle',        color: '#71717a' },
}

function toLoadStatus(d: ApiDriver): LoadStatus {
  // Prefer fine-grained load_status from driver_current_location
  if (d.load_status === 'at_pickup')   return 'at_pickup'
  if (d.load_status === 'at_delivery') return 'at_delivery'
  if (d.load_status === 'loaded')      return 'loaded'
  if (d.load_status === 'empty')       return 'empty'
  // Fall back to coarse drivers.status
  if (d.status === 'on_load')          return 'loaded'
  if (d.status === 'available')        return 'empty'
  return 'idle'
}

function apiToMapDriver(d: ApiDriver): MapDriver {
  const loadStatus = toLoadStatus(d)
  const color = STATUS_META[loadStatus].color
  const init = d.full_name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()
  return {
    id: d.id, init, name: d.full_name, loadStatus, color,
    phone: d.phone, email: d.email ?? '',
    lat: d.lat, lng: d.lng,
    rawLoadStatus: d.load_status, lastPing: d.last_ping,
    eta: null,
  }
}

function fmtPing(iso: string | null) {
  if (!iso) return 'No ping yet'
  const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (diff < 1)  return 'Just now'
  if (diff < 60) return `${diff}m ago`
  return `${Math.floor(diff / 60)}h ago`
}

function fmtLoadStatus(s: string | null) {
  const map: Record<string, string> = {
    empty: 'Empty (no freight)', loaded: 'Loaded (in transit)',
    at_pickup: 'At Pickup', at_delivery: 'At Delivery',
  }
  return s ? (map[s] ?? s) : '—'
}

function DriverDetail({ driver }: { driver: MapDriver }) {
  const m = STATUS_META[driver.loadStatus]
  const hasLocation = driver.lat != null && driver.lng != null

  return (
    <div className="p-6 space-y-5">
      {/* Avatar + status */}
      <div className="flex items-center gap-4">
        <div className="w-16 h-16 rounded-full border-2 flex items-center justify-center text-[18px] font-bold shrink-0"
          style={{ borderColor: driver.color, color: driver.color, background: '#09090b' }}>
          {driver.init}
        </div>
        <div className="space-y-1">
          <p className="text-[15px] font-semibold text-t-primary">{driver.name}</p>
          <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide px-2.5 py-1 rounded-full border"
            style={{ color: m.color, borderColor: `${m.color}40`, background: `${m.color}10` }}>
            <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: m.color }} />
            {m.label}
          </span>
        </div>
      </div>

      {/* Location card */}
      <div className="bg-raised border border-border rounded-lg p-4 space-y-2">
        <p className="text-[10px] font-bold uppercase tracking-wider text-t-subtle flex items-center gap-1.5">
          <MapPin size={10} /> Last Known Location
        </p>
        {hasLocation ? (
          <>
            <p className="text-[13px] font-mono text-t-primary">
              {driver.lat!.toFixed(4)}, {driver.lng!.toFixed(4)}
            </p>
            <p className="text-[11px] text-t-subtle">
              Status: <span className="text-t-muted">{fmtLoadStatus(driver.rawLoadStatus)}</span>
            </p>
          </>
        ) : (
          <p className="text-[12px] text-t-subtle italic">No location data yet — send an SMS update</p>
        )}
        <p className="text-[10px] text-t-subtle flex items-center gap-1">
          <Clock size={9} /> Last ping: {fmtPing(driver.lastPing)}
        </p>
      </div>

      {/* Contact */}
      <div className="bg-raised rounded-lg divide-y divide-border/50">
        {[
          { icon: Phone, label: 'Phone', value: driver.phone || '—' },
          { icon: Mail,  label: 'Email', value: driver.email || '—' },
        ].map(row => (
          <div key={row.label} className="flex items-center gap-3 px-4 py-3">
            <row.icon size={13} className="text-t-subtle shrink-0" />
            <span className="text-[11px] text-t-subtle w-14 shrink-0">{row.label}</span>
            <span className="text-[12px] text-t-primary truncate">{row.value}</span>
          </div>
        ))}
      </div>

      {/* SMS instruction */}
      <div className="bg-surface border border-border rounded-lg p-3 flex items-start gap-2">
        <Signal size={12} className="text-t-subtle shrink-0 mt-0.5" />
        <p className="text-[11px] text-t-subtle leading-relaxed">
          Driver can text their location to <span className="font-mono text-t-muted">+1 (878) 867-8086</span> to update this pin in real time.
        </p>
      </div>

      {/* Actions */}
      <div className="flex gap-2">
        <a href={`tel:${driver.phone}`}
          className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2.5 bg-cyan text-black font-semibold rounded text-[12px] hover:opacity-90 transition-opacity">
          <Phone size={12} /> Call
        </a>
        <a href={`sms:${driver.phone}`}
          className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2.5 border border-border text-t-muted hover:text-t-primary hover:bg-raised rounded text-[12px] transition-colors">
          <Mail size={12} /> SMS
        </a>
      </div>
    </div>
  )
}

function LiveMap({ drivers }: { drivers: MapDriver[] }) {
  const ref = useRef<HTMLDivElement>(null)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mapRef = useRef<any>(null)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const markersRef = useRef<any[]>([])
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const observerRef = useRef<any>(null)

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

      const isDark = () => document.documentElement.classList.contains('dark')
      const tileUrl = (dark: boolean) => dark
        ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
        : 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png'
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const tiles: any = Lf.tileLayer(tileUrl(isDark()), { attribution: '© CartoDB', maxZoom: 18 }).addTo(mapRef.current)

      observerRef.current = new MutationObserver(() => tiles.setUrl(tileUrl(isDark())))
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
      markersRef.current.push(marker)
    })
  }, [drivers])

  const located = drivers.filter(d => d.lat != null).length

  return (
    <div className="relative w-full h-full">
      <div ref={ref} className="w-full h-full" />
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-surface/90 border border-border rounded-lg px-4 py-2 flex items-center gap-2 text-[11px] text-t-subtle z-[500] pointer-events-none">
        <Signal size={11} className={located > 0 ? 'text-green-400' : 'text-idle'} />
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
      api.drivers()
        .then(data => {
          setDrivers(data.map(apiToMapDriver))
          setLastUpdated(new Date())
          setPulse(true)
          setTimeout(() => setPulse(false), 1000)
        })
        .catch(() => {})
    }

    fetchDrivers()
    const interval = setInterval(fetchDrivers, 15_000)
    return () => clearInterval(interval)
  }, [])

  return (
    <>
      <div className="flex h-[calc(100vh-48px)]">
        {/* Map — isolation:isolate keeps Leaflet z-indexes contained */}
        <div className="flex-1 flex flex-col min-w-0" style={{ isolation: 'isolate' }}>
          {/* Legend bar */}
          <div className="flex items-center gap-6 px-6 py-2.5 border-b border-border bg-surface shrink-0">
            <div className="flex items-center gap-1.5">
              <Truck size={11} className="text-t-subtle" />
              <span className="text-[11px] font-semibold text-t-subtle uppercase tracking-wider">Live Fleet</span>
            </div>
            {(['empty', 'at_pickup', 'loaded', 'at_delivery'] as LoadStatus[]).map(s => (
              <div key={s} className="flex items-center gap-1.5">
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
          <div className="flex-1 relative" style={{ isolation: 'isolate' }}>
            <LiveMap drivers={drivers} />
          </div>
        </div>

        {/* Right panel — driver list */}
        <div className="w-64 border-l border-border bg-surface flex flex-col shrink-0">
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
                    style={{ borderColor: d.color, color: d.color, background: '#09090b' }}>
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
      >
        {selected && <DriverDetail driver={selected} />}
      </SlideOut>
    </>
  )
}
