'use client'

import { useEffect, useRef, useState } from 'react'
import { Truck, MapPin, Phone, Mail, Signal, Clock, ShieldCheck, Radio, ChevronRight } from 'lucide-react'
import SlideOut from '@/components/SlideOut'
import { cn } from '@/lib/utils'
import { api, type ApiDriver, type ApiTruck } from '@/lib/api'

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
  // Extended fields
  eldProvider: string | null
  preferredLanguage: string | null
  cdlNumber: string | null; cdlState: string | null; cdlExpiry: string | null
  // Assigned truck
  truck: ApiTruck | null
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

function apiToMapDriver(d: ApiDriver, truck: ApiTruck | null = null): MapDriver {
  const loadStatus = toLoadStatus(d)
  const color = STATUS_META[loadStatus].color
  const init = d.full_name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()
  return {
    id: d.id, init, name: d.full_name, loadStatus, color,
    phone: d.phone, email: d.email ?? '',
    lat: d.lat, lng: d.lng,
    rawLoadStatus: d.load_status, lastPing: d.last_ping,
    eta: null,
    eldProvider: d.eld_provider,
    preferredLanguage: d.preferred_language,
    cdlNumber: d.cdl_number, cdlState: d.cdl_state, cdlExpiry: d.cdl_expiry,
    truck,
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

function SectionLabel({ icon: Icon, label }: { icon: React.ElementType; label: string }) {
  return (
    <div className="flex items-center gap-2 mb-2">
      <Icon size={11} className="text-t-subtle" />
      <span className="text-[10px] font-bold uppercase tracking-widest text-t-subtle">{label}</span>
    </div>
  )
}

function InfoRow({ label, value, mono = false, warn = false }: {
  label: string; value: string | null | undefined; mono?: boolean; warn?: boolean
}) {
  return (
    <div className="flex items-center justify-between py-2 border-b border-border/40 last:border-0">
      <span className="text-[11px] text-t-subtle shrink-0 w-28">{label}</span>
      <span className={cn(
        'text-[12px] text-right truncate max-w-[180px]',
        mono ? 'font-mono' : '',
        warn ? 'text-amber-400' : 'text-t-primary',
        !value && 'text-t-subtle italic'
      )}>
        {value || '—'}
      </span>
    </div>
  )
}

function fmtTrailerType(t: string | null) {
  const map: Record<string, string> = {
    dry_van: 'Dry Van', reefer: 'Reefer', flatbed: 'Flatbed',
    step_deck: 'Step Deck', other: 'Other',
  }
  return t ? (map[t] ?? t) : null
}

function fmtCdlExpiry(iso: string | null): { text: string; warn: boolean } {
  if (!iso) return { text: '—', warn: false }
  const exp = new Date(iso)
  const daysLeft = Math.floor((exp.getTime() - Date.now()) / 86400000)
  const text = exp.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  return { text: daysLeft < 90 ? `${text} (${daysLeft}d left)` : text, warn: daysLeft < 90 }
}

function DriverDetail({ driver }: { driver: MapDriver }) {
  const m = STATUS_META[driver.loadStatus]
  const hasLocation = driver.lat != null && driver.lng != null
  const cdlExp = fmtCdlExpiry(driver.cdlExpiry)
  const t = driver.truck

  return (
    <div>

      {/* ── Hero header ── */}
      <div className="px-6 py-5 border-b border-border"
        style={{ background: `linear-gradient(135deg, ${driver.color}08 0%, transparent 60%)` }}>
        <div className="flex items-center gap-4">
          <div className="relative shrink-0">
            <div className="w-14 h-14 rounded-full flex items-center justify-center text-[17px] font-bold border-2"
              style={{ borderColor: driver.color, color: driver.color, background: '#09090b' }}>
              {driver.init}
            </div>
            <span className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-bg"
              style={{ background: driver.color }} />
          </div>
          <div className="min-w-0">
            <p className="text-[16px] font-bold text-t-primary leading-tight">{driver.name}</p>
            <span className="inline-flex items-center gap-1.5 mt-1 text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full border"
              style={{ color: m.color, borderColor: `${m.color}40`, background: `${m.color}12` }}>
              <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: m.color }} />
              {m.label}
            </span>
          </div>
        </div>

        {/* Quick actions */}
        <div className="flex gap-2 mt-4">
          <a href={`tel:${driver.phone}`}
            className="flex-1 flex items-center justify-center gap-1.5 py-2 bg-cyan text-black font-bold rounded text-[12px] hover:opacity-90 transition-opacity">
            <Phone size={12} /> Call
          </a>
          <a href={`sms:${driver.phone}`}
            className="flex-1 flex items-center justify-center gap-1.5 py-2 border border-border text-t-muted hover:text-t-primary hover:bg-raised rounded text-[12px] transition-colors">
            <Mail size={12} /> SMS
          </a>
          <button
            className="flex-1 flex items-center justify-center gap-1.5 py-2 border border-border text-t-muted hover:text-t-primary hover:bg-raised rounded text-[12px] transition-colors">
            <ChevronRight size={12} /> Assign Load
          </button>
        </div>
      </div>

      <div className="px-6 py-5 space-y-5">

        {/* ── Location & Status ── */}
        <div>
          <SectionLabel icon={MapPin} label="Location & Status" />
          <div className="bg-raised border border-border rounded-lg px-4">
            {hasLocation ? (
              <InfoRow label="Coordinates" value={`${driver.lat!.toFixed(5)}, ${driver.lng!.toFixed(5)}`} mono />
            ) : (
              <div className="py-3 text-[12px] text-t-subtle italic">No location yet — driver can SMS their position</div>
            )}
            <InfoRow label="Load Status" value={fmtLoadStatus(driver.rawLoadStatus)} />
            <InfoRow label="Last Ping" value={fmtPing(driver.lastPing)} />
          </div>
          <div className="mt-2 flex items-start gap-2 bg-surface/60 border border-border/50 rounded px-3 py-2">
            <Signal size={11} className="text-t-subtle shrink-0 mt-0.5" />
            <p className="text-[10px] text-t-subtle leading-relaxed">
              Text location to <span className="font-mono text-t-muted">+1 (878) 867-8086</span> — updates map in real time.
            </p>
          </div>
        </div>

        {/* ── Truck & Trailer ── */}
        <div>
          <SectionLabel icon={Truck} label="Truck & Trailer" />
          {t ? (
            <div className="bg-raised border border-border rounded-lg px-4">
              <InfoRow label="Unit #" value={t.unit_number} mono />
              <InfoRow label="Vehicle"
                value={[t.year, t.make, t.model].filter(Boolean).join(' ') || null} />
              <InfoRow label="License Plate"
                value={t.plate ? `${t.plate}${t.plate_state ? ` · ${t.plate_state}` : ''}` : null} mono />
              <InfoRow label="VIN" value={t.vin} mono />
              <InfoRow label="Trailer Type" value={fmtTrailerType(t.trailer_type)} />
              <InfoRow label="Trailer Tag" value={t.trailer_tag} mono />
              <InfoRow label="GVWR"
                value={t.gross_weight_lbs ? `${t.gross_weight_lbs.toLocaleString()} lbs` : null} />
              <InfoRow label="ELD" value={t.eld_provider?.toUpperCase() ?? null} />
            </div>
          ) : (
            <div className="bg-raised border border-border rounded-lg px-4 py-3 text-[12px] text-t-subtle italic">
              No truck assigned
            </div>
          )}
        </div>

        {/* ── Driver Credentials ── */}
        <div>
          <SectionLabel icon={ShieldCheck} label="Credentials" />
          <div className="bg-raised border border-border rounded-lg px-4">
            <InfoRow label="CDL #"
              value={driver.cdlNumber ? `${driver.cdlNumber}${driver.cdlState ? ` · ${driver.cdlState}` : ''}` : null}
              mono />
            <InfoRow label="CDL Expiry" value={cdlExp.text} warn={cdlExp.warn} />
            <InfoRow label="ELD Provider" value={driver.eldProvider?.toUpperCase() ?? null} />
            <InfoRow label="Language"
              value={driver.preferredLanguage === 'es' ? 'Spanish' : driver.preferredLanguage === 'en' ? 'English' : null} />
          </div>
        </div>

        {/* ── Contact ── */}
        <div>
          <SectionLabel icon={Radio} label="Contact" />
          <div className="bg-raised border border-border rounded-lg px-4">
            <InfoRow label="Phone" value={driver.phone || null} mono />
            <InfoRow label="Email" value={driver.email || null} />
          </div>
        </div>

      </div>
    </div>
  )
}

function LiveMap({ drivers, onSelect }: { drivers: MapDriver[]; onSelect: (d: MapDriver) => void }) {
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
            <LiveMap drivers={drivers} onSelect={setSelected} />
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
        width="w-[420px]"
      >
        {selected && <DriverDetail driver={selected} />}
      </SlideOut>
    </>
  )
}
