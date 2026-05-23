'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, Bot, Mail, TrendingUp, Truck } from 'lucide-react'
import { api, type Thread, type Approval, type ApiDriver } from '@/lib/api'
import { cn } from '@/lib/utils'
import SlideOut from '@/components/SlideOut'
import { DriverDetailPanel, apiToMapDriver, type MapDriver } from '@/components/DriverDetailPanel'

// ---------- Stat card ----------
function Stat({ label, value, sub, color = 'text-t-primary' }: {
  label: string; value: string | number; sub?: string; color?: string
}) {
  return (
    <div className="bg-card border border-border rounded-md px-4 py-3">
      <p className="text-[11px] font-semibold text-t-subtle uppercase tracking-wider mb-1">{label}</p>
      <p className={cn('text-2xl font-bold font-mono', color)}>{value}</p>
      {sub && <p className="text-[11px] text-t-subtle mt-0.5">{sub}</p>}
    </div>
  )
}

// ---------- Live Map (Leaflet) ----------
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type LeafletLib = any

function LiveMap({ drivers, onSelect }: { drivers: ApiDriver[]; onSelect: (d: ApiDriver) => void }) {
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

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    function init(L: LeafletLib) {
      if (!ref.current || mapRef.current) return
      if (!document.getElementById('leaflet-css')) {
        const link = document.createElement('link')
        link.id   = 'leaflet-css'
        link.rel  = 'stylesheet'
        link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'
        document.head.appendChild(link)
      }

      mapRef.current = L.map(ref.current, { center: [37.8, -96], zoom: 5, zoomControl: false })
      L.control.zoom({ position: 'bottomleft' }).addTo(mapRef.current)

      const isDark = () => document.documentElement.classList.contains('dark')
      const tileUrl = (dark: boolean) => dark
        ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
        : 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png'
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const tiles: any = L.tileLayer(tileUrl(isDark()), { attribution: '© CartoDB', maxZoom: 18 }).addTo(mapRef.current)

      observerRef.current = new MutationObserver(() => tiles.setUrl(tileUrl(isDark())))
      observerRef.current.observe(document.documentElement, { attributeFilter: ['class'] })

      setTimeout(() => mapRef.current?.invalidateSize(), 200)
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const w = window as any
    if (w.L) {
      init(w.L)
    } else {
      const script  = document.createElement('script')
      script.src    = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'
      script.onload = () => init(w.L)
      document.head.appendChild(script)
    }

    return () => {
      observerRef.current?.disconnect()
      mapRef.current?.remove()
      mapRef.current = null
    }
  }, [])

  // Effect 2: update markers whenever drivers list changes
  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const L = (window as any).L
    if (!L || !mapRef.current) return

    markersRef.current.forEach(m => m.remove())
    markersRef.current = []

    // 4-state color — matches Fleet Map exactly
    const loadStatusColor: Record<string, string> = {
      at_pickup:   '#F59E0B',
      at_delivery: '#06B6D4',
      loaded:      '#3B82F6',
      empty:       '#10B981',
    }
    const loadStatusLabel: Record<string, string> = {
      at_pickup:   'At Pickup',
      at_delivery: 'At Delivery',
      loaded:      'In Transit',
      empty:       'Available',
    }
    function driverColor(d: ApiDriver): string {
      if (d.load_status && loadStatusColor[d.load_status]) return loadStatusColor[d.load_status]
      if (d.status === 'on_load')   return '#3B82F6'
      if (d.status === 'available') return '#10B981'
      return '#71717a'
    }
    function driverLabel(d: ApiDriver): string {
      if (d.load_status && loadStatusLabel[d.load_status]) return loadStatusLabel[d.load_status]
      return d.status.replace('_', ' ')
    }

    drivers.forEach(d => {
      if (d.lat == null || d.lng == null) return
      const color = driverColor(d)
      const initials = d.full_name.split(' ').map((n: string) => n[0]).join('').slice(0, 2).toUpperCase()
      const icon = L.divIcon({
        className: '',
        html: `<div style="background:${color};width:30px;height:30px;border-radius:50%;border:2px solid white;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;color:white;box-shadow:0 2px 6px rgba(0,0,0,0.4);">${initials}</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      })
      const marker = L.marker([d.lat, d.lng], { icon })
        .addTo(mapRef.current)
        .bindTooltip(`${d.full_name} — ${driverLabel(d)}`, { direction: 'top', offset: [0, -16] })
      marker.on('click', () => onSelect(d))
      markersRef.current.push(marker)
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drivers, onSelect])

  return <div ref={ref} className="w-full h-full" />
}

// ---------- Attention item ----------
function AttentionItem({ icon: Icon, label, sub, color, href }: {
  icon: React.ElementType; label: string; sub: string; color: string; href?: string
}) {
  const router = useRouter()
  return (
    <div
      className="flex items-center gap-3 px-3 py-2.5 rounded hover:bg-raised cursor-pointer transition-colors group"
      onClick={() => href && router.push(href)}
    >
      <div className={cn('w-7 h-7 rounded flex items-center justify-center shrink-0', `bg-${color}/10`)}>
        <Icon size={14} className={`text-${color}`} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[12px] font-semibold text-t-primary truncate">{label}</p>
        <p className="text-[11px] text-t-subtle truncate">{sub}</p>
      </div>
      {href && <span className="text-[10px] text-t-subtle opacity-0 group-hover:opacity-100 transition-opacity">→</span>}
    </div>
  )
}

// ---------- Page ----------
export default function DashboardPage() {
  const [threads,   setThreads]   = useState<Thread[]>([])
  const [approvals, setApprovals] = useState<Approval[]>([])
  const [drivers,   setDrivers]   = useState<ApiDriver[]>([])
  const [selected,  setSelected]  = useState<MapDriver | null>(null)
  const [driverMap, setDriverMap] = useState<MapDriver[]>([])

  useEffect(() => {
    api.inbox().then(setThreads).catch(() => {})
    api.approvals().then(setApprovals).catch(() => {})

    function fetchDrivers() {
      api.drivers()
        .then(driverData => {
          setDrivers(driverData)
          const mapped = driverData.map(d => apiToMapDriver(d, null))
          setDriverMap(mapped)
          setSelected(prev => prev ? (mapped.find(d => d.id === prev.id) ?? prev) : null)
          // Enhance with truck data (non-blocking)
          api.trucks()
            .then(truckData => {
              const truckByDriver = new Map(
                truckData.filter(t => t.current_driver_id).map(t => [t.current_driver_id!, t])
              )
              const enhanced = driverData.map(d => apiToMapDriver(d, truckByDriver.get(d.id) ?? null))
              setDriverMap(enhanced)
              setSelected(prev => prev ? (enhanced.find(d => d.id === prev.id) ?? prev) : null)
            })
            .catch(() => {})
        })
        .catch(() => {})
    }

    fetchDrivers()
    const interval = setInterval(fetchDrivers, 15_000)
    return () => clearInterval(interval)
  }, [])

  const autoReplied = threads.filter(t => t.status === 'auto_replied').length
  const pending     = threads.filter(t => t.status === 'awaiting_approval').length

  return (
    <>
    <div className="flex h-[calc(100vh-48px)]">
      {/* Map — isolation:isolate contains Leaflet's internal z-indexes (400-1000) */}
      <div className="flex-1 relative min-w-0" style={{ isolation: 'isolate' }}>
        <LiveMap drivers={drivers} onSelect={d => setSelected(driverMap.find(m => m.id === d.id) ?? apiToMapDriver(d))} />

        {/* Stats bar — bottom — z-[1001] sits above Leaflet's max z-index (1000) */}
        <div className="absolute bottom-0 left-0 right-0 z-[1001] bg-surface/90 backdrop-blur border-t border-border">
          <div className="grid grid-cols-6 divide-x divide-border">
            {[
              { label: 'Threads',     value: threads.length,  color: 'text-t-primary' },
              { label: 'Pending',     value: pending,         color: 'text-critical' },
              { label: 'Auto-Replied',value: autoReplied,     color: 'text-ai' },
              { label: 'Approvals',   value: approvals.length,color: 'text-idle' },
              { label: 'Drivers',     value: drivers.length,                                          color: 'text-t-primary' },
              { label: 'Active Loads',value: drivers.filter(d => d.status === 'on_load').length,    color: 'text-on-load' },
            ].map(s => (
              <div key={s.label} className="px-4 py-2.5 text-center">
                <p className={cn('text-lg font-bold font-mono', s.color)}>{s.value}</p>
                <p className="text-[10px] text-t-subtle uppercase tracking-wider">{s.label}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Right panel */}
      <div className="w-72 border-l border-border bg-surface flex flex-col shrink-0">
        {/* Needs Attention */}
        <div className="p-4 border-b border-border">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-[13px] font-semibold text-t-primary flex items-center gap-2">
              <AlertTriangle size={13} className="text-critical" />
              Needs Attention
            </h3>
            {(pending + approvals.length) > 0 && (
              <span className="text-[10px] font-bold bg-critical/10 text-critical px-1.5 py-0.5 rounded">
                {pending + approvals.length}
              </span>
            )}
          </div>
          <div className="space-y-0.5">
            {pending > 0 && <AttentionItem icon={Mail} label={`${pending} unread email${pending>1?'s':''}`} sub="Requires action" color="critical" href="/inbox" />}
            {approvals.length > 0 && <AttentionItem icon={TrendingUp} label={`${approvals.length} pending approval${approvals.length>1?'s':''}`} sub="Load offers awaiting review" color="idle" href="/approvals" />}
            {pending === 0 && approvals.length === 0 && <AttentionItem icon={Bot} label="All clear" sub="No action needed" color="ai" />}
            {autoReplied > 0 && <AttentionItem icon={Bot} label={`${autoReplied} auto-replied`} sub="AI handled — view in Inbox" color="ai" href="/inbox" />}
          </div>
        </div>

        {/* AI Activity */}
        <div className="p-4 border-b border-border">
          <h3 className="text-[13px] font-semibold text-t-primary flex items-center gap-2 mb-3">
            <Bot size={13} className="text-ai" />
            AI Activity
          </h3>
          <div className="space-y-2">
            {[
              { label: 'Emails classified', value: threads.length, color: 'bg-cyan' },
              { label: 'Auto-replied',       value: autoReplied,   color: 'bg-ai' },
              { label: 'Queued for review',  value: pending,       color: 'bg-idle' },
            ].map(r => (
              <div key={r.label}>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-t-subtle">{r.label}</span>
                  <span className="text-t-muted font-mono">{r.value}</span>
                </div>
                <div className="h-1 bg-raised rounded-full overflow-hidden">
                  <div
                    className={cn('h-full rounded-full transition-all', r.color)}
                    style={{ width: threads.length > 0 ? `${Math.round((r.value / threads.length) * 100)}%` : '0%' }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Live fleet */}
        <div className="p-4 flex-1 overflow-y-auto">
          <h3 className="text-[13px] font-semibold text-t-primary flex items-center gap-2 mb-3">
            <Truck size={13} className="text-cyan" />
            Live Fleet
          </h3>
          <div className="space-y-2">
            {drivers.length === 0 ? (
              <p className="text-[11px] text-t-subtle px-2">No drivers loaded</p>
            ) : drivers.map(d => {
              const loadStatusColor: Record<string, string> = { at_pickup: '#F59E0B', at_delivery: '#06B6D4', loaded: '#3B82F6', empty: '#10B981' }
              const loadStatusLabel: Record<string, string> = { at_pickup: 'At Pickup', at_delivery: 'At Delivery', loaded: 'In Transit', empty: 'Available' }
              const color = (d.load_status && loadStatusColor[d.load_status]) ? loadStatusColor[d.load_status] : d.status === 'on_load' ? '#3B82F6' : d.status === 'available' ? '#10B981' : '#71717a'
              const label = (d.load_status && loadStatusLabel[d.load_status]) ? loadStatusLabel[d.load_status] : d.status.replace('_', ' ')
              const initials = d.full_name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()
              function fmtPing(iso: string | null) {
                if (!iso) return '—'
                const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
                if (diff < 1) return 'just now'
                if (diff < 60) return `${diff}m ago`
                return `${Math.floor(diff / 60)}h ago`
              }
              return (
                <div key={d.id} onClick={() => setSelected(driverMap.find(m => m.id === d.id) ?? apiToMapDriver(d))} className="flex items-center gap-3 px-2 py-2 rounded hover:bg-raised cursor-pointer transition-colors">
                  <div
                    className="w-7 h-7 rounded-full border-2 flex items-center justify-center text-[10px] font-bold shrink-0"
                    style={{ borderColor: color, color, background: '#09090b' }}
                  >
                    {initials}
                  </div>
                  <div className="min-w-0">
                    <p className="text-[12px] font-medium text-t-primary truncate">{d.full_name}</p>
                    <p className="text-[10px] text-t-subtle">Last ping: {fmtPing(d.last_ping)}</p>
                  </div>
                  <span
                    className="ml-auto text-[9px] font-bold uppercase px-1.5 py-0.5 rounded shrink-0"
                    style={{ color, background: `${color}18` }}
                  >
                    {label}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>

    <SlideOut
      open={selected !== null}
      onClose={() => setSelected(null)}
      title={selected?.name ?? ''}
      subtitle={selected ? (selected.rawLoadStatus ?? selected.loadStatus).replace('_', ' ') : ''}
      width="w-[400px]"
    >
      {selected && <DriverDetailPanel driver={selected} />}
    </SlideOut>
    </>
  )
}
