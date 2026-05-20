'use client'

import { useEffect, useRef, useState } from 'react'
import { Truck, MapPin, Phone, Mail, Signal, Clock, AlertTriangle } from 'lucide-react'
import SlideOut from '@/components/SlideOut'
import { cn } from '@/lib/utils'
import { api, type ApiDriver } from '@/lib/api'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type LeafletLib = any

type DriverStatus = 'on-load' | 'available' | 'idle'

interface MapDriver {
  id: string; init: string; name: string
  status: DriverStatus; color: string
  phone: string; email: string; eta: string | null
  thisWeek: { loads: number; miles: number }
  recentActivity: { time: string; text: string; type: 'load' | 'ping' | 'message' | 'alert' }[]
}

const STATUS_META: Record<DriverStatus, { label: string; color: string }> = {
  'on-load':   { label: 'On Load',   color: '#3B82F6' },
  'available': { label: 'Available', color: '#10B981' },
  'idle':      { label: 'Idle',      color: '#F59E0B' },
}

function toStatus(s: string): DriverStatus {
  if (s === 'on_load') return 'on-load'
  if (s === 'available') return 'available'
  return 'idle'
}

function apiToMapDriver(d: ApiDriver): MapDriver {
  const status = toStatus(d.status)
  const color = { 'on-load': '#3B82F6', available: '#10B981', idle: '#F59E0B' }[status]
  const init = d.full_name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()
  return {
    id: d.id, init, name: d.full_name, status, color,
    phone: d.phone, email: d.email ?? '',
    eta: null, thisWeek: { loads: 0, miles: 0 }, recentActivity: [],
  }
}

function ActivityIcon({ type }: { type: MapDriver['recentActivity'][0]['type'] }) {
  const map = { load: Truck, ping: Signal, message: Mail, alert: AlertTriangle }
  const colors = { load: 'text-cyan', ping: 'text-t-subtle', message: 'text-ai', alert: 'text-idle' }
  const Icon = map[type]
  return <Icon size={11} className={colors[type]} />
}

function DriverDetail({ driver }: { driver: MapDriver }) {
  const m = STATUS_META[driver.status]
  return (
    <div className="p-6 space-y-5">
      {/* Identity */}
      <div className="flex items-center gap-4">
        <div className="w-14 h-14 rounded-full border-2 flex items-center justify-center text-[15px] font-bold shrink-0"
          style={{ borderColor: driver.color, color: driver.color, background: '#09090b' }}>
          {driver.init}
        </div>
        <div>
          <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full border mb-1"
            style={{ color: m.color, borderColor: `${m.color}40`, background: `${m.color}10` }}>
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: m.color }} />
            {m.label}
          </span>
          <p className="text-[12px] text-t-subtle">{STATUS_META[driver.status].label}</p>
        </div>
      </div>

      {/* Contact */}
      <div className="bg-raised rounded-lg divide-y divide-border/50">
        {[
          { icon: Phone,  label: 'Phone',    value: driver.phone },
          { icon: Mail,   label: 'Email',    value: driver.email },
          { icon: MapPin, label: 'Location', value: 'GPS pending' },
        ].map(row => (
          <div key={row.label} className="flex items-center gap-3 px-4 py-2.5">
            <row.icon size={12} className="text-t-subtle shrink-0" />
            <span className="text-[11px] text-t-subtle w-16 shrink-0">{row.label}</span>
            <span className="text-[12px] text-t-muted">{row.value}</span>
          </div>
        ))}
      </div>

      {/* Active load */}
      {driver.status === 'on-load' && (
        <div className="bg-on-load/5 border border-on-load/20 rounded-lg p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-t-subtle mb-2">Active Load</p>
          <p className="text-[12px] text-t-muted">Load details coming with GPS integration</p>
        </div>
      )}

      {driver.status === 'idle' && (
        <div className="bg-idle/5 border border-idle/20 rounded-lg p-4 flex items-center gap-3">
          <AlertTriangle size={14} className="text-idle shrink-0" />
          <div>
            <p className="text-[12px] font-semibold text-idle">Driver idle — no recent ping</p>
            <p className="text-[11px] text-t-subtle mt-0.5">GPS tracking not yet active</p>
          </div>
        </div>
      )}

      {/* This week */}
      <div>
        <p className="text-[11px] font-bold uppercase tracking-wider text-t-subtle mb-3">This Week</p>
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-card border border-border rounded-md px-3 py-3 text-center">
            <p className="text-[20px] font-bold font-mono text-t-primary">{driver.thisWeek.loads}</p>
            <p className="text-[10px] text-t-subtle mt-0.5">Loads</p>
          </div>
          <div className="bg-card border border-border rounded-md px-3 py-3 text-center">
            <p className="text-[20px] font-bold font-mono text-t-primary">{driver.thisWeek.miles.toLocaleString()}</p>
            <p className="text-[10px] text-t-subtle mt-0.5">Miles</p>
          </div>
        </div>
      </div>

      {/* Activity */}
      <div>
        <p className="text-[11px] font-bold uppercase tracking-wider text-t-subtle mb-3">Recent Activity</p>
        <div className="space-y-3">
          {driver.recentActivity.map((a, i) => (
            <div key={i} className="flex items-start gap-3">
              <div className="w-5 h-5 rounded bg-raised border border-border flex items-center justify-center shrink-0 mt-0.5">
                <ActivityIcon type={a.type} />
              </div>
              <div>
                <p className="text-[12px] text-t-muted leading-relaxed">{a.text}</p>
                <p className="text-[10px] text-t-subtle mt-0.5">{a.time}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Actions */}
      <div className="flex gap-2 pt-2">
        <button className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2 bg-cyan text-black font-semibold rounded text-[12px] hover:bg-cyan-dim transition-colors">
          <Phone size={12} /> Call
        </button>
        <button className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2 border border-border text-t-muted hover:text-t-primary hover:bg-raised rounded text-[12px] transition-colors">
          <Mail size={12} /> Message
        </button>
      </div>
    </div>
  )
}

function LiveMap() {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!ref.current) return
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let map: any
    let observer: MutationObserver

    function init(Lf: LeafletLib) {
      if (!ref.current) return
      if (!document.getElementById('leaflet-css')) {
        const link = document.createElement('link')
        link.id = 'leaflet-css'; link.rel = 'stylesheet'
        link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'
        document.head.appendChild(link)
      }
      map = Lf.map(ref.current, { center: [37.8, -96], zoom: 4, zoomControl: false })
      Lf.control.zoom({ position: 'bottomleft' }).addTo(map)

      const isDark = () => document.documentElement.classList.contains('dark')
      const tileUrl = (dark: boolean) => dark
        ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
        : 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png'
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const tiles: any = Lf.tileLayer(tileUrl(isDark()), { attribution: '© CartoDB', maxZoom: 18 }).addTo(map)

      observer = new MutationObserver(() => tiles.setUrl(tileUrl(isDark())))
      observer.observe(document.documentElement, { attributeFilter: ['class'] })

      setTimeout(() => map.invalidateSize(), 200)
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const w = window as any
    if (w.L) { init(w.L) } else {
      const s = document.createElement('script')
      s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'
      s.onload = () => init(w.L)
      document.head.appendChild(s)
    }
    return () => { observer?.disconnect(); map?.remove() }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="relative w-full h-full">
      <div ref={ref} className="w-full h-full" />
      {/* GPS pending overlay */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-surface/90 border border-border rounded-lg px-4 py-2 flex items-center gap-2 text-[11px] text-t-subtle z-[500] pointer-events-none">
        <Signal size={11} className="text-idle" />
        Live GPS tracking — driver PWA coming soon
      </div>
    </div>
  )
}

export default function FleetMapPage() {
  const [selected, setSelected] = useState<MapDriver | null>(null)
  const [drivers,  setDrivers]  = useState<MapDriver[]>([])

  useEffect(() => {
    api.drivers().then(data => setDrivers(data.map(apiToMapDriver))).catch(() => {})
  }, [])

  return (
    <>
      <div className="flex h-[calc(100vh-48px)]">
        {/* Map */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Legend bar */}
          <div className="flex items-center gap-6 px-6 py-2.5 border-b border-border bg-surface shrink-0">
            <div className="flex items-center gap-1.5">
              <Truck size={11} className="text-t-subtle" />
              <span className="text-[11px] font-semibold text-t-subtle uppercase tracking-wider">Live Fleet</span>
            </div>
            {(['on-load', 'available', 'idle'] as DriverStatus[]).map(s => (
              <div key={s} className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full" style={{ background: STATUS_META[s].color }} />
                <span className="text-[11px] text-t-subtle">{STATUS_META[s].label}</span>
              </div>
            ))}
            <p className="ml-auto text-[11px] text-t-subtle">
              Select a driver card to view details
            </p>
          </div>
          {/* isolation:isolate contains Leaflet's internal z-indexes (400-1000) */}
          <div className="flex-1 relative" style={{ isolation: 'isolate' }}>
            <LiveMap />
          </div>
        </div>

        {/* Right panel — driver list */}
        <div className="w-64 border-l border-border bg-surface flex flex-col shrink-0">
          <div className="px-4 py-3 border-b border-border">
            <p className="text-[13px] font-semibold text-t-primary flex items-center gap-2">
              <Truck size={13} className="text-cyan" /> Drivers
            </p>
            <p className="text-[11px] text-t-subtle mt-0.5">
              {drivers.filter(d => d.status === 'on-load').length} on load ·{' '}
              {drivers.filter(d => d.status === 'available').length} available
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
                      {STATUS_META[d.status].label}
                    </p>
                  </div>
                </div>
                {d.status === 'on-load' && d.eta && (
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
        subtitle={selected ? STATUS_META[selected.status].label : ''}
      >
        {selected && <DriverDetail driver={selected} />}
      </SlideOut>
    </>
  )
}
