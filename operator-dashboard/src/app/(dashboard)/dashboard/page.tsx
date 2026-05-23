'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, Bot, Mail, TrendingUp, Truck, Phone, Signal, Clock, ShieldCheck, Radio, ExternalLink } from 'lucide-react'
import { api, type Thread, type Approval, type ApiDriver } from '@/lib/api'
import { cn } from '@/lib/utils'
import SlideOut from '@/components/SlideOut'
import Link from 'next/link'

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

// ---------- Driver quick-view (dashboard slide-out) ----------
function DriverQuickView({ driver }: { driver: ApiDriver }) {
  const loadStatusColor: Record<string, string> = { at_pickup: '#F59E0B', at_delivery: '#06B6D4', loaded: '#3B82F6', empty: '#10B981' }
  const loadStatusLabel: Record<string, string> = { at_pickup: 'At Pickup', at_delivery: 'At Delivery', loaded: 'In Transit', empty: 'Available' }
  const color = (driver.load_status && loadStatusColor[driver.load_status]) ? loadStatusColor[driver.load_status] : driver.status === 'on_load' ? '#3B82F6' : driver.status === 'available' ? '#10B981' : '#71717a'
  const label = (driver.load_status && loadStatusLabel[driver.load_status]) ? loadStatusLabel[driver.load_status] : driver.status.replace('_', ' ')
  const initials = driver.full_name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()
  function fmtPing(iso: string | null) {
    if (!iso) return 'No ping yet'
    const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
    if (diff < 1) return 'Just now'
    if (diff < 60) return `${diff}m ago`
    return `${Math.floor(diff / 60)}h ago`
  }

  return (
    <div>
      {/* Hero */}
      <div className="px-6 py-5 border-b border-border"
        style={{ background: `linear-gradient(135deg, ${color}08 0%, transparent 60%)` }}>
        <div className="flex items-center gap-4">
          <div className="relative shrink-0">
            <div className="w-14 h-14 rounded-full flex items-center justify-center text-[17px] font-bold border-2"
              style={{ borderColor: color, color, background: '#09090b' }}>
              {initials}
            </div>
            <span className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-bg" style={{ background: color }} />
          </div>
          <div className="min-w-0">
            <p className="text-[16px] font-bold text-t-primary leading-tight">{driver.full_name}</p>
            <span className="inline-flex items-center gap-1.5 mt-1 text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full border"
              style={{ color, borderColor: `${color}40`, background: `${color}12` }}>
              <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: color }} />
              {label}
            </span>
          </div>
        </div>
        <div className="flex gap-2 mt-4">
          <a href={`tel:${driver.phone}`}
            className="flex-1 flex items-center justify-center gap-1.5 py-2 bg-cyan text-black font-bold rounded text-[12px] hover:opacity-90 transition-opacity">
            <Phone size={12} /> Call
          </a>
          <a href={`sms:${driver.phone}`}
            className="flex-1 flex items-center justify-center gap-1.5 py-2 border border-border text-t-muted hover:text-t-primary hover:bg-raised rounded text-[12px] transition-colors">
            <Mail size={12} /> SMS
          </a>
        </div>
      </div>

      <div className="px-6 py-5 space-y-5">
        {/* Location */}
        <div>
          <div className="flex items-center gap-2 mb-2">
            <Signal size={11} className="text-t-subtle" />
            <span className="text-[10px] font-bold uppercase tracking-widest text-t-subtle">Location</span>
          </div>
          <div className="bg-raised border border-border rounded-lg px-4">
            {driver.lat != null && driver.lng != null ? (
              <div className="flex items-center justify-between py-2 border-b border-border/40">
                <span className="text-[11px] text-t-subtle">Coordinates</span>
                <span className="text-[12px] font-mono text-t-primary">{driver.lat.toFixed(4)}, {driver.lng.toFixed(4)}</span>
              </div>
            ) : (
              <div className="py-3 text-[12px] text-t-subtle italic">No location — driver can SMS +1 (878) 867-8086</div>
            )}
            <div className="flex items-center justify-between py-2">
              <span className="text-[11px] text-t-subtle flex items-center gap-1"><Clock size={9} /> Last ping</span>
              <span className="text-[12px] text-t-primary">{fmtPing(driver.last_ping)}</span>
            </div>
          </div>
        </div>

        {/* Credentials */}
        <div>
          <div className="flex items-center gap-2 mb-2">
            <ShieldCheck size={11} className="text-t-subtle" />
            <span className="text-[10px] font-bold uppercase tracking-widest text-t-subtle">Driver Info</span>
          </div>
          <div className="bg-raised border border-border rounded-lg px-4">
            {[
              { label: 'ELD Provider', value: driver.eld_provider?.toUpperCase() ?? '—' },
              { label: 'CDL #', value: driver.cdl_number ? `${driver.cdl_number}${driver.cdl_state ? ` · ${driver.cdl_state}` : ''}` : '—' },
              { label: 'Language', value: driver.preferred_language === 'es' ? 'Spanish' : 'English' },
            ].map(row => (
              <div key={row.label} className="flex items-center justify-between py-2 border-b border-border/40 last:border-0">
                <span className="text-[11px] text-t-subtle">{row.label}</span>
                <span className="text-[12px] text-t-primary font-mono">{row.value}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Contact */}
        <div>
          <div className="flex items-center gap-2 mb-2">
            <Radio size={11} className="text-t-subtle" />
            <span className="text-[10px] font-bold uppercase tracking-widest text-t-subtle">Contact</span>
          </div>
          <div className="bg-raised border border-border rounded-lg px-4">
            <div className="flex items-center justify-between py-2 border-b border-border/40">
              <span className="text-[11px] text-t-subtle">Phone</span>
              <span className="text-[12px] font-mono text-t-primary">{driver.phone || '—'}</span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-[11px] text-t-subtle">Email</span>
              <span className="text-[12px] text-t-primary truncate max-w-[180px]">{driver.email || '—'}</span>
            </div>
          </div>
        </div>

        {/* Link to full detail */}
        <Link href="/fleet-map"
          className="flex items-center justify-center gap-2 w-full py-2.5 border border-border rounded text-[12px] text-t-muted hover:text-t-primary hover:bg-raised transition-colors">
          <ExternalLink size={12} /> View Full Details on Fleet Map
        </Link>
      </div>
    </div>
  )
}

// ---------- Page ----------
export default function DashboardPage() {
  const [threads,   setThreads]   = useState<Thread[]>([])
  const [approvals, setApprovals] = useState<Approval[]>([])
  const [drivers,   setDrivers]   = useState<ApiDriver[]>([])
  const [selected,  setSelected]  = useState<ApiDriver | null>(null)

  useEffect(() => {
    // Initial load
    api.inbox().then(setThreads).catch(() => {})
    api.approvals().then(setApprovals).catch(() => {})
    api.drivers().then(setDrivers).catch(() => {})

    // Poll driver locations every 15 seconds
    const interval = setInterval(() => {
      api.drivers().then(setDrivers).catch(() => {})
    }, 15_000)
    return () => clearInterval(interval)
  }, [])

  const autoReplied = threads.filter(t => t.status === 'auto_replied').length
  const pending     = threads.filter(t => t.status === 'awaiting_approval').length

  return (
    <>
    <div className="flex h-[calc(100vh-48px)]">
      {/* Map — isolation:isolate contains Leaflet's internal z-indexes (400-1000) */}
      <div className="flex-1 relative min-w-0" style={{ isolation: 'isolate' }}>
        <LiveMap drivers={drivers} onSelect={setSelected} />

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
                <div key={d.id} onClick={() => setSelected(d)} className="flex items-center gap-3 px-2 py-2 rounded hover:bg-raised cursor-pointer transition-colors">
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
      title={selected?.full_name ?? ''}
      subtitle={selected ? (selected.load_status ?? selected.status).replace('_', ' ') : ''}
      width="w-[400px]"
    >
      {selected && <DriverQuickView driver={selected} />}
    </SlideOut>
    </>
  )
}
