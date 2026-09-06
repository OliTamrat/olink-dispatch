'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, Bot, Mail, TrendingUp, Truck, Activity, CheckSquare, Zap, DollarSign, MapPin } from 'lucide-react'
import { api, type Thread, type Approval, type ApiDriver, type ActivityItem } from '@/lib/api'
import { cn } from '@/lib/utils'
import SlideOut from '@/components/SlideOut'
import { DriverDetailPanel, apiToMapDriver, mkInitials, type MapDriver } from '@/components/DriverDetailPanel'

// Maps an activity `kind` to its feed icon + accent colour (parity with mobile Command).
const ACTIVITY_VISUAL: Record<string, { Icon: typeof Zap; color: string }> = {
  approval: { Icon: CheckSquare, color: '#10B981' },
  rate:     { Icon: DollarSign,  color: '#F59E0B' },
  ai:       { Icon: Zap,         color: '#8B5CF6' },
  load:     { Icon: Truck,       color: '#06B6D4' },
  email:    { Icon: Mail,        color: '#3B82F6' },
  driver:   { Icon: MapPin,      color: '#3B82F6' },
  event:    { Icon: Activity,    color: '#8B5CF6' },
}

function relTime(iso: string | null): string {
  if (!iso) return ''
  const diffMs = Date.now() - new Date(iso).getTime()
  if (Number.isNaN(diffMs)) return ''
  const m = Math.floor(diffMs / 60000)
  if (m < 1) return 'now'
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h`
  return `${Math.floor(h / 24)}d`
}

// ---------- Mini SVG ring for stat pods ----------
function StatRing({ pct, color, size = 44 }: { pct: number; color: string; size?: number }) {
  const r = (size - 6) / 2
  const circ = 2 * Math.PI * r
  const dash = Math.min(Math.max(pct, 0), 100) / 100 * circ
  return (
    <svg width={size} height={size} className="shrink-0" aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth={3} />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={3}
        strokeDasharray={`${dash} ${circ}`} strokeLinecap="round"
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: 'stroke-dasharray 0.8s ease' }} />
    </svg>
  )
}

// ---------- Mini sparkbar for AI activity ----------
function MiniSparkBar({ pct, color }: { pct: number; color: string }) {
  return (
    <div className="h-1.5 bg-raised rounded-full overflow-hidden">
      <div className="h-full rounded-full transition-all duration-700" style={{ width: `${pct}%`, background: color }} />
    </div>
  )
}

// ---------- Stat card (kept for potential future use) ----------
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
  const observerRef = useRef<any>(null)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const markersRef = useRef<any[]>([])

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
      const tiles: any = L.tileLayer(isDark() ? ESRI_TILES.dark : ESRI_TILES.light, {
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
      observerRef.current = null
      mapRef.current?.remove()
      mapRef.current = null
    }
  }, [])

  // Effect 2: update markers whenever drivers list changes
  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const L = (window as any).L
    if (!L || !mapRef.current) return

    // Inject keyframe once for GPS pulse ring (Tailwind animate-ping doesn't reach Leaflet divIcon HTML)
    if (!document.getElementById('olink-ping-style')) {
      const s = document.createElement('style')
      s.id = 'olink-ping-style'
      s.textContent = '@keyframes olinkPing{75%,100%{transform:scale(2.2);opacity:0}}'
      document.head.appendChild(s)
    }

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
      const initials = mkInitials(d.full_name)
      const isPingRecent = d.last_ping && (Date.now() - new Date(d.last_ping).getTime()) < 15 * 60 * 1000
      const pulseRing = isPingRecent
        ? `<span style="position:absolute;inset:0;border-radius:50%;background:${color};opacity:0.35;animation:olinkPing 1.5s cubic-bezier(0,0,0.2,1) infinite;"></span>`
        : ''
      const icon = L.divIcon({
        className: '',
        html: `<div style="position:relative;width:42px;height:42px;display:flex;align-items:center;justify-content:center;">${pulseRing}<div style="position:relative;background:${color};width:38px;height:38px;border-radius:50%;border:2.5px solid white;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:800;color:white;box-shadow:0 3px 12px rgba(0,0,0,0.55);font-family:-apple-system,BlinkMacSystemFont,sans-serif;letter-spacing:-0.5px;">${initials}</div></div>`,
        iconSize: [42, 42],
        iconAnchor: [21, 21],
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
  const [activity,  setActivity]  = useState<ActivityItem[]>([])

  useEffect(() => {
    function fetchLive() {
      api.inbox().then(setThreads).catch(() => {})
      api.approvals().then(setApprovals).catch(() => {})
      api.activity(20).then(setActivity).catch(() => {})
    }
    fetchLive()
    const liveInterval = setInterval(fetchLive, 15_000)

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
    return () => { clearInterval(interval); clearInterval(liveInterval) }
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
        <div className="absolute bottom-0 left-0 right-0 z-[1001] bg-surface/95 backdrop-blur border-t border-border">
          <div className="grid grid-cols-6 divide-x divide-border">
            {(() => {
              const activeLoads = drivers.filter(d => d.status === 'on_load').length
              const stats = [
                { label: 'Threads',      value: threads.length,    hexColor: '#06B6D4', pct: 100 },
                { label: 'Pending',      value: pending,            hexColor: '#EF4444',
                  pct: threads.length > 0 ? (pending / threads.length) * 100 : 0 },
                { label: 'Auto-Replied', value: autoReplied,        hexColor: '#8B5CF6',
                  pct: threads.length > 0 ? (autoReplied / threads.length) * 100 : 0 },
                { label: 'Approvals',    value: approvals.length,   hexColor: '#F59E0B',
                  pct: Math.min(100, approvals.length * 20) },
                { label: 'Drivers',      value: drivers.length,     hexColor: '#06B6D4', pct: 100 },
                { label: 'Active Loads', value: activeLoads,        hexColor: '#3B82F6',
                  pct: drivers.length > 0 ? (activeLoads / drivers.length) * 100 : 0 },
              ]
              return stats.map(s => (
                <div key={s.label} className="px-3 py-2 flex items-center gap-2.5">
                  <StatRing pct={s.pct} color={s.hexColor} size={40} />
                  <div>
                    <p className="text-[16px] font-bold font-mono leading-none" style={{ color: s.hexColor }}>{s.value}</p>
                    <p className="text-[9px] text-t-subtle uppercase tracking-wider mt-0.5">{s.label}</p>
                  </div>
                </div>
              ))
            })()}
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
          <div className="space-y-2.5">
            {[
              { label: 'Emails classified', value: threads.length, color: '#06B6D4', bg: 'bg-cyan' },
              { label: 'Auto-replied',       value: autoReplied,   color: '#8B5CF6', bg: 'bg-ai'   },
              { label: 'Queued for review',  value: pending,       color: '#F59E0B', bg: 'bg-idle'  },
            ].map(r => {
              const pct = threads.length > 0 ? Math.round((r.value / threads.length) * 100) : 0
              return (
                <div key={r.label}>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-t-subtle">{r.label}</span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-t-muted font-mono">{r.value}</span>
                      <span className="text-[9px] font-bold rounded px-1 py-0.5" style={{ color: r.color, background: `${r.color}18` }}>
                        {pct}%
                      </span>
                    </div>
                  </div>
                  <MiniSparkBar pct={pct} color={r.color} />
                </div>
              )
            })}
          </div>

          {/* AI throughput mini-indicator */}
          {threads.length > 0 && (
            <div className="mt-3 pt-3 border-t border-border/50 flex items-center gap-2">
              <Activity size={10} className="text-ai" />
              <span className="text-[10px] text-t-subtle">
                {Math.round((autoReplied / threads.length) * 100)}% auto-resolved this session
              </span>
            </div>
          )}
        </div>

        {/* Recent Activity — live, from the audit log (parity with mobile Command) */}
        <div className="p-4 border-b border-border">
          <h3 className="text-[13px] font-semibold text-t-primary flex items-center gap-2 mb-3">
            <Activity size={13} className="text-ai" />
            Recent Activity
          </h3>
          {activity.length === 0 ? (
            <p className="text-[11px] text-t-subtle px-1">No activity yet</p>
          ) : (
            <div className="space-y-2 max-h-56 overflow-y-auto">
              {activity.map(item => {
                const v = ACTIVITY_VISUAL[item.kind] ?? ACTIVITY_VISUAL.event
                return (
                  <div key={item.id} className="flex items-center gap-2.5">
                    <v.Icon size={13} className="shrink-0" style={{ color: v.color }} />
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] text-t-primary truncate">{item.label}</p>
                      {item.detail && <p className="text-[10px] text-t-subtle truncate">{item.detail}</p>}
                    </div>
                    <span className="text-[10px] text-t-subtle font-mono shrink-0">{relTime(item.created_at)}</span>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Live fleet */}
        <div className="p-4 flex-1 overflow-y-auto">
          <h3 className="text-[13px] font-semibold text-t-primary flex items-center gap-2 mb-3">
            <Truck size={13} className="text-cyan" />
            Live Fleet
          </h3>
          <div className="space-y-1.5">
            {drivers.length === 0 ? (
              <p className="text-[11px] text-t-subtle px-2">No drivers loaded</p>
            ) : drivers.map(d => {
              const loadStatusColor: Record<string, string> = { at_pickup: '#F59E0B', at_delivery: '#06B6D4', loaded: '#3B82F6', empty: '#10B981' }
              const loadStatusLabel: Record<string, string> = { at_pickup: 'At Pickup', at_delivery: 'At Delivery', loaded: 'In Transit', empty: 'Available' }
              const color = (d.load_status && loadStatusColor[d.load_status]) ? loadStatusColor[d.load_status] : d.status === 'on_load' ? '#3B82F6' : d.status === 'available' ? '#10B981' : '#71717a'
              const label = (d.load_status && loadStatusLabel[d.load_status]) ? loadStatusLabel[d.load_status] : d.status.replace('_', ' ')
              const initials = mkInitials(d.full_name)
              const pingMins = d.last_ping ? Math.floor((Date.now() - new Date(d.last_ping).getTime()) / 60000) : null
              const pingColor = pingMins === null ? '#52525b' : pingMins < 5 ? '#10B981' : pingMins < 30 ? '#F59E0B' : '#EF4444'
              const pingPct = pingMins === null ? 0 : Math.max(5, 100 - Math.min(100, pingMins * 3))
              const pingLabel = pingMins === null ? '—' : pingMins < 1 ? 'now' : pingMins < 60 ? `${pingMins}m` : `${Math.floor(pingMins / 60)}h`
              return (
                <div key={d.id}
                  onClick={() => setSelected(driverMap.find(m => m.id === d.id) ?? apiToMapDriver(d))}
                  className="flex items-center gap-2.5 px-2 py-2 rounded hover:bg-raised cursor-pointer transition-colors group">
                  {/* Avatar */}
                  <div className="w-7 h-7 rounded-full border-2 flex items-center justify-center text-[10px] font-bold shrink-0"
                    style={{ borderColor: color, color, background: '#09090b' }}>
                    {initials}
                  </div>
                  {/* Name + ping bar */}
                  <div className="flex-1 min-w-0">
                    <p className="text-[12px] font-medium text-t-primary truncate">{d.full_name}</p>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <div className="relative w-8 h-1 bg-raised rounded-full overflow-hidden">
                        <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${pingPct}%`, background: pingColor }} />
                      </div>
                      <span className="text-[9px] font-mono" style={{ color: pingColor }}>{pingLabel}</span>
                    </div>
                  </div>
                  {/* Status chip */}
                  <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded shrink-0"
                    style={{ color, background: `${color}18` }}>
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
      {selected && (
        <DriverDetailPanel
          driver={selected}
          onRefresh={() => {
            api.drivers()
              .then(driverData => {
                setDrivers(driverData)
                api.trucks()
                  .then(truckData => {
                    const truckByDriver = new Map(truckData.filter(t => t.current_driver_id).map(t => [t.current_driver_id!, t]))
                    const enhanced = driverData.map(d => apiToMapDriver(d, truckByDriver.get(d.id) ?? null))
                    setDriverMap(enhanced)
                    setSelected(prev => prev ? (enhanced.find(d => d.id === prev.id) ?? prev) : null)
                  })
                  .catch(() => {})
              })
              .catch(() => {})
          }}
        />
      )}
    </SlideOut>
    </>
  )
}
