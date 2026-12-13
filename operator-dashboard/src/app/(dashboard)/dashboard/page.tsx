'use client'

import { tone, alpha } from '@/lib/palette'
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus, AlertTriangle, Bot, Mail, TrendingUp, Truck, Activity, CheckSquare, Zap, DollarSign, MapPin } from 'lucide-react'
import { api, type Thread, type Approval, type ApiDriver, type ApiLoad, type ActivityItem } from '@/lib/api'
import { cn } from '@/lib/utils'
import SlideOut from '@/components/SlideOut'
import Link from 'next/link'
import { PageHeader, SectionLabel, Panel, Row, StatusDot, Avatar, IntentTile, intentStyle, btn } from '@/components/ui'
import { DriverDetailPanel, apiToMapDriver, mkInitials, type MapDriver } from '@/components/DriverDetailPanel'
import { t, dateLocale } from '@/lib/i18n'
import { KpiStrip, LoadRow, money, perMile, rpmOf, weekStart, type Kpi } from '@/components/v5'

// Maps an activity `kind` to its feed icon + accent colour (parity with mobile Command).
const ACTIVITY_VISUAL: Record<string, { Icon: typeof Zap; color: string }> = {
  approval: { Icon: CheckSquare, color: tone.success },
  rate:     { Icon: DollarSign,  color: tone.warning },
  ai:       { Icon: Zap,         color: tone.success },
  load:     { Icon: Truck,       color: tone.info },
  email:    { Icon: Mail,        color: tone.info },
  driver:   { Icon: MapPin,      color: tone.info },
  event:    { Icon: Activity,    color: tone.muted },
}

function relTime(iso: string | null): string {
  if (!iso) return ''
  const diffMs = Date.now() - new Date(iso).getTime()
  if (Number.isNaN(diffMs)) return ''
  const m = Math.floor(diffMs / 60000)
  if (m < 1) return t('now')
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
      at_pickup:   tone.warning,
      at_delivery: tone.warning,
      loaded:      tone.info,
      empty:       tone.success,
    }
    const loadStatusLabel: Record<string, string> = {
      at_pickup:   'At Pickup',
      at_delivery: 'At Delivery',
      loaded:      'In Transit',
      empty:       'Available',
    }
    function driverColor(d: ApiDriver): string {
      if (d.load_status && loadStatusColor[d.load_status]) return loadStatusColor[d.load_status]
      if (d.status === 'on_load')   return tone.info
      if (d.status === 'available') return tone.success
      return tone.muted
    }
    function driverLabel(d: ApiDriver): string {
      if (d.load_status && loadStatusLabel[d.load_status]) return t(loadStatusLabel[d.load_status]) // i18n-ok: labels are in dispatch.json/common.json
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
        <p className="text-[13.5px] font-semibold text-t-primary truncate">{label}</p>
        <p className="text-[12.5px] text-t-subtle truncate">{sub}</p>
      </div>
      {href && <span className="text-[11.5px] text-t-subtle opacity-0 group-hover:opacity-100 transition-opacity">→</span>}
    </div>
  )
}

// ---------- Page ----------

/** Minutes → a label a dispatcher can read at a glance, days included. */
function ago(mins: number | null): string {
  if (mins === null) return t('no signal')
  if (mins < 1) return t('now')
  if (mins < 60) return `${mins}m`
  const h = Math.floor(mins / 60)
  if (h < 24) return `${h}h`
  return `${Math.floor(h / 24)}d`
}

// A position this old is not a location, it is a memory. Anything past this is
// shown as stale rather than plotted as though the truck is there now.
const STALE_AFTER_MIN = 120

/** Find loads lives on Home until the load board is connected (brand board, step 5). */
const LOAD_IDEAS = ['Dry van from GA to FL', 'Reefer loads from Chicago IL', 'Flatbeds from Dallas TX']

function FindLoadsBox() {
  const router = useRouter()
  const [q, setQ] = useState('')
  const go = (text: string) => { if (text.trim()) router.push(`/find-loads?q=${encodeURIComponent(text.trim())}`) }
  return (
    <Panel>
      <form onSubmit={e => { e.preventDefault(); go(q) }} className="flex items-center gap-2 px-4 pt-4">
        <input
          value={q}
          onChange={e => setQ(e.target.value)}
          placeholder={t('Describe the freight you want')}
          aria-label={t('Describe the freight you want')}
          className="flex-1 min-w-0 h-10 rounded-lg border border-border bg-bg px-3 text-[15.5px] text-t-primary placeholder:text-subtle outline-none focus:border-accent/60"
        />
        <button type="submit" disabled={!q.trim()} className={btn.secondary}>{t('Search')}</button>
      </form>
      <div className="flex flex-wrap gap-1.5 px-4 pt-3 pb-4 !border-t-0">
        {LOAD_IDEAS.map(idea => (
          <button key={idea} type="button" onClick={() => go(idea)}
            className="px-2.5 py-1 rounded-full border border-border text-[14px] text-t-muted hover:text-t-primary hover:bg-raised transition-colors">
            {t(idea) /* i18n-ok: LOAD_IDEAS are in dispatch.json */}
          </button>
        ))}
      </div>
    </Panel>
  )
}

export default function DashboardPage() {
  const router = useRouter()
  const [threads,   setThreads]   = useState<Thread[]>([])
  const [approvals, setApprovals] = useState<Approval[]>([])
  const [drivers,   setDrivers]   = useState<ApiDriver[]>([])
  const [loads,     setLoads]     = useState<ApiLoad[]>([])
  const [selected,  setSelected]  = useState<MapDriver | null>(null)
  const [driverMap, setDriverMap] = useState<MapDriver[]>([])
  const [activity,  setActivity]  = useState<ActivityItem[]>([])

  useEffect(() => {
    function fetchLive() {
      api.inbox().then(setThreads).catch(() => {})
      api.approvals().then(setApprovals).catch(() => {})
      api.activity(20).then(setActivity).catch(() => {})
      // The board never fetched loads at all — "Active Loads" was counting
      // drivers whose status was on_load, so a fleet sitting available showed
      // zero active loads while the Loads page listed a dispatched one.
      api.loads().then(setLoads).catch(() => {})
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

  // A load is in flight until it is delivered or cancelled.
  const DONE = new Set(['delivered', 'cancelled'])
  const inFlight   = loads.filter(l => !DONE.has(l.status))
  const unassigned = inFlight.filter(l => !l.driver_id)
  const flightRevenue = inFlight.reduce((s, l) => s + (l.rate ?? 0), 0)
  const availableDrivers = drivers.filter(d => d.status === 'available').length
  const onLoadDrivers    = drivers.filter(d => d.status === 'on_load').length

  const pingMinsOf = (d: ApiDriver) =>
    d.last_ping ? Math.floor((Date.now() - new Date(d.last_ping).getTime()) / 60000) : null
  const staleDrivers = drivers.filter(d => {
    const m = pingMinsOf(d)
    return m === null || m > STALE_AFTER_MIN
  }).length

  const KPIS: {
    label: string; value: number | string; sub: string; color: string; pct: number; href?: string
  }[] = [
    {
      label: 'Loads in flight', value: inFlight.length,
      sub: `${loads.length} total · ${loads.length - inFlight.length} closed`,
      color: tone.info, pct: loads.length ? (inFlight.length / loads.length) * 100 : 0,
      href: '/loads',
    },
    {
      label: 'Unassigned', value: unassigned.length,
      sub: unassigned.length ? 'No driver on the load' : 'Every load has a driver',
      color: unassigned.length ? tone.error : tone.success,
      pct: inFlight.length ? (unassigned.length / inFlight.length) * 100 : 0,
      href: '/loads',
    },
    {
      label: 'Approvals', value: approvals.length,
      sub: approvals.length ? 'Awaiting your review' : 'Queue is clear',
      color: tone.warning, pct: Math.min(100, approvals.length * 20),
      href: '/approvals',
    },
    {
      label: 'Needs reply', value: pending,
      sub: `of ${threads.length} · ${autoReplied} auto-replied`,
      color: tone.error, pct: threads.length ? (pending / threads.length) * 100 : 0,
      href: '/inbox',
    },
    {
      label: 'Drivers', value: `${availableDrivers}/${drivers.length}`,
      sub: `${onLoadDrivers} on load · ${staleDrivers} without a fix`,
      color: tone.success, pct: drivers.length ? (availableDrivers / drivers.length) * 100 : 0,
      href: '/drivers',
    },
    {
      label: 'Revenue in flight',
      value: `$${flightRevenue.toLocaleString('en-US', { maximumFractionDigits: 0 })}`,
      sub: 'Undelivered, confirmed rates',
      color: tone.success, pct: 100,
      href: '/loads',
    },
  ]
  void KPIS

  // Redesign v5 strip: five numbers from real loads and approvals; each opens its list.
  const [kpi, setKpi] = useState<string | null>(null)
  const since = weekStart().getTime()
  const bookedWeek = loads.filter(l => Date.parse(l.created_at) >= since && l.status !== 'cancelled')
  const rpmWeek = rpmOf(bookedWeek)
  const kpis: Kpi[] = [
    { key: 'week', label: t('Booked this week'), value: money(bookedWeek.reduce((s, l) => s + (l.rate ?? 0), 0)), note: t('{n} loads', { n: bookedWeek.length }) },
    { key: 'rpm', label: t('Average rate per mile'), value: rpmWeek ? perMile(rpmWeek) : '—', note: t('this week') },
    { key: 'flight', label: t('Loads in flight'), value: String(inFlight.length), note: money(flightRevenue), tone: 'muted' },
    { key: 'driver', label: t('Need a driver'), value: String(unassigned.length), tone: unassigned.length ? 'wt' : 'ok', note: unassigned.length ? t('Assign') : t('All set') },
    { key: 'approve', label: t('To approve'), value: String(approvals.length), tone: approvals.length ? 'wt' : 'ok', note: approvals.length ? t('Review') : t('All clear') },
  ]
  const kpiLoads: Record<string, { title: string; sub: string; list: ApiLoad[] }> = {
    week: { title: t('Booked this week'), sub: t('Loads booked since Monday'), list: bookedWeek },
    rpm: { title: t('Average rate per mile'), sub: t('Loads booked since Monday with both a rate and miles'), list: bookedWeek.filter(l => l.rate && l.miles) },
    flight: { title: t('Loads in flight'), sub: t('Booked and not delivered yet'), list: inFlight },
    driver: { title: t('Need a driver'), sub: t('In flight with nobody assigned'), list: unassigned },
  }
  const drill = kpi && kpi !== 'approve' ? kpiLoads[kpi] : null

  const [firstName, setFirstName] = useState('')
  useEffect(() => {
    try { setFirstName((localStorage.getItem('olink_user') || '').trim().split(/\s+/)[0] || '') } catch { /* private mode */ }
  }, [])
  const hour = new Date().getHours()
  const greeting = hour < 12 ? t('Good morning') : hour < 17 ? t('Good afternoon') : t('Good evening')
  const first = approvals[0]
  const statusOf = (d: ApiDriver) => d.load_status === 'at_pickup' || d.load_status === 'at_delivery' ? d.load_status : d.load_status === 'loaded' ? 'in_transit' : d.status
  const rank = (d: ApiDriver) => (d.status === 'on_load' ? 0 : d.status === 'available' ? 1 : 2)
  const roster = [...drivers].sort((x, y) => rank(x) - rank(y))

  return (
    <>
    <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1400px]">
      <PageHeader
        eyebrow={new Date().toLocaleDateString(dateLocale(), { weekday: 'long', month: 'long', day: 'numeric' })}
        title={firstName && firstName !== 'Operator' ? t('{greeting}, {name}', { greeting, name: firstName }) : greeting}
        right={
          <Link href="/loads?create=1" aria-label={t('Create a load')} title={t('Create a load')}
            className="w-11 h-11 rounded-full border border-accent/40 bg-accent/10 text-accent flex items-center justify-center hover:bg-accent/15 transition-colors">
            <Plus size={20} />
          </Link>
        }
      />

      {(approvals.length > 0 || drivers.length > 0) && (
        <p className="-mt-5 mb-6 text-[15.5px] text-t-muted">
          {approvals.length > 0 && (
            <button type="button" onClick={() => setKpi('approve')} className="text-accent hover:underline">
              {approvals.length === 1 ? t('1 load offer is waiting') : t('{n} load offers are waiting', { n: approvals.length })}
            </button>
          )}
          {approvals.length > 0 && drivers.length > 0 && <span className="text-t-subtle"> · </span>}
          {drivers.length > 0 && (
            <Link href="/drivers" className="hover:underline">
              {t('{n} of {total} drivers are on loads', { n: onLoadDrivers, total: drivers.length })}
            </Link>
          )}
        </p>
      )}

      <KpiStrip items={kpis} onOpen={setKpi} />

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] gap-x-6">
        <div className="min-w-0">
          <SectionLabel action={approvals.length > 1 ? t('{n} more', { n: approvals.length - 1 }) : undefined} href="/approvals">{t('Needs you')}</SectionLabel>
          {first ? (
            <div className="rounded-xl border border-accent/40 bg-accent/[0.07] p-5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <IntentTile intent={first.intent} size={28} />
                  <p className="eyebrow" style={{ color: intentStyle(first.intent).color }}>{intentStyle(first.intent).label}</p>
                </div>
                <span className="text-[13.5px] text-t-subtle">{t('{time} ago', { time: relTime(first.created_at) })}</span>
              </div>
              <p className="font-display text-[26px] md:text-[30px] leading-[1.1] text-t-primary mt-3">{first.subject}</p>
              <p className="text-[14.5px] text-t-subtle mt-1">{first.broker_email}</p>
              {first.action_summary && <p className="text-[15.5px] text-t-muted mt-3 leading-relaxed">{first.action_summary}</p>}
              {first.draft_reply && (
                <div className="mt-4 border-l-2 border-accent/40 pl-3">
                  <p className="eyebrow mb-1">{t('Draft reply')}</p>
                  <p className="text-[15px] text-t-subtle leading-relaxed line-clamp-3">{first.draft_reply.replace(/\s*\n\s*/g, " ")}</p>
                </div>
              )}
              <div className="flex flex-wrap gap-2 mt-5">
                <Link href="/approvals" className={btn.primary}>{t('Review and send')}</Link>
                <Link href={`/inbox`} className={btn.secondary}>{t('Open inbox')}</Link>
              </div>
            </div>
          ) : (
            <Panel>
              <div className="px-5 py-8 text-center">
                <p className="font-display text-[27px] text-t-primary">{t('All clear')}</p>
                <p className="text-[15px] text-t-subtle mt-1">{t('Nothing is waiting on you. New broker emails that need a decision land here.')}</p>
              </div>
            </Panel>
          )}
          {(pending > 0 || unassigned.length > 0) && (
            <Panel className="mt-3">
              {pending > 0 && <Row href="/inbox" title={pending > 1 ? t('{n} broker emails waiting for a reply', { n: pending }) : t('1 broker email waiting for a reply')} subtitle={t('Classified, not answered yet')} trailingSub={<StatusDot status="awaiting_approval" label={t('Waiting')} />} />}
              {unassigned.length > 0 && <Row href="/loads" title={unassigned.length > 1 ? t('{n} loads without a driver', { n: unassigned.length }) : t('1 load without a driver')} subtitle={t('In flight, nobody assigned')} trailingSub={<StatusDot color={tone.warning} label={t('Needs driver')} />} />}
            </Panel>
          )}

          <SectionLabel action={t('Fleet map')} href="/fleet-map">{t('On the road')}</SectionLabel>
          <div className="relative h-[380px] rounded-xl border border-border overflow-hidden" style={{ isolation: 'isolate' }}>
            <LiveMap drivers={drivers} onSelect={d => setSelected(driverMap.find(m => m.id === d.id) ?? apiToMapDriver(d))} />
            {staleDrivers > 0 && (
              <div className="absolute top-3 left-3 z-[1001] flex items-center gap-2 px-3 py-1.5 rounded-full bg-bg/90 backdrop-blur border border-border">
                <span className="w-[7px] h-[7px] rounded-full bg-warning" />
                <span className="text-[13.5px] text-t-muted">{t('{n} of {total} without a recent position', { n: staleDrivers, total: drivers.length })}</span>
              </div>
            )}
          </div>
        </div>

        <div className="min-w-0">
          <SectionLabel action={t('Load board')} href="/find-loads">{t('Find loads')}</SectionLabel>
          <FindLoadsBox />

          <SectionLabel action={t('All drivers')} href="/drivers">{t('Drivers')}</SectionLabel>
          <Panel>
            {roster.length === 0 ? (
              <p className="px-4 py-6 text-[14.5px] text-t-subtle">{t('No drivers yet. Invite them from Drivers.')}</p>
            ) : roster.map(d => {
              const pm = pingMinsOf(d)
              const stale = pm === null || pm > STALE_AFTER_MIN
              return (
                <Row
                  key={d.id}
                  onClick={() => setSelected(driverMap.find(m => m.id === d.id) ?? apiToMapDriver(d))}
                  leading={<Avatar initials={mkInitials(d.full_name)} ring={d.status === 'on_load' ? tone.accent : d.status === 'available' ? tone.success : undefined} />}
                  title={d.full_name}
                  subtitle={stale ? (pm === null ? t('No position on file') : t('Last seen {time} ago', { time: ago(pm) })) : t('GPS {time} ago', { time: ago(pm) })}
                  trailingSub={<StatusDot status={statusOf(d)} />}
                />
              )
            })}
          </Panel>

          <SectionLabel>{t('Recent activity')}</SectionLabel>
          <Panel>
            {activity.length === 0 ? (
              <p className="px-4 py-6 text-[14.5px] text-t-subtle">{t('Nothing yet today.')}</p>
            ) : activity.slice(0, 8).map(item => {
              const v = ACTIVITY_VISUAL[item.kind] ?? ACTIVITY_VISUAL.event
              const bare = /^\d+$/.test(item.label ?? '')
              return (
                <Row
                  key={item.id}
                  leading={<v.Icon size={15} className="shrink-0" style={{ color: v.color }} />}
                  title={bare ? (item.kind === 'load' ? t('Load #{n}', { n: item.label }) : t('Ref #{n}', { n: item.label })) : item.label}
                  subtitle={item.detail || undefined}
                  trailing={<span className="font-mono text-[13px] text-t-subtle">{relTime(item.created_at)}</span>}
                />
              )
            })}
          </Panel>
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
    <SlideOut open={!!drill} onClose={() => setKpi(null)} title={drill?.title ?? ''} subtitle={drill?.sub} width="w-full sm:w-[480px]">
      {drill && (
        <div className="px-5 sm:px-6 pt-5 pb-8">
          <p className="text-[14px] text-t-subtle mb-3">{t('{n} loads · {total}', { n: drill.list.length, total: money(drill.list.reduce((s, l) => s + (l.rate ?? 0), 0)) })}</p>
          <Panel>
            {drill.list.length === 0
              ? <p className="px-4 py-6 text-[14.5px] text-t-subtle">{t('Nothing here right now.')}</p>
              : [...drill.list].sort((x, y) => y.created_at.localeCompare(x.created_at)).map(l => <LoadRow key={l.id} load={l} />)}
          </Panel>
          <Link href="/loads" className="inline-block mt-4 text-[14.5px] text-accent hover:underline">{t('Open all loads')} ›</Link>
        </div>
      )}
    </SlideOut>
    <SlideOut open={kpi === 'approve'} onClose={() => setKpi(null)} title={t('To approve')} subtitle={t('Replies Olink drafted that wait for your yes')} width="w-full sm:w-[480px]">
      <div className="px-5 sm:px-6 pt-5 pb-8">
        <Panel>
          {approvals.length === 0
            ? <p className="px-4 py-6 text-[14.5px] text-t-subtle">{t('Nothing is waiting on you.')}</p>
            : approvals.map(a => (
              <Row key={a.id} href="/approvals" leading={<IntentTile intent={a.intent} size={30} />}
                title={a.subject || intentStyle(a.intent).label} subtitle={a.broker_email ?? undefined}
                trailingSub={<span className="text-[13px] text-t-subtle">{relTime(a.created_at)}</span>} />
            ))}
        </Panel>
        <Link href="/approvals" className="inline-block mt-4 text-[14.5px] text-accent hover:underline">{t('Open approvals')} ›</Link>
      </div>
    </SlideOut>
    </>
  )
}
