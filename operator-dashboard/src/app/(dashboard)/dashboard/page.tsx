'use client'

import { tone, alpha } from '@/lib/palette'
import '../fleet-map/fleet-map.css'
import dynamic from 'next/dynamic'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus, AlertTriangle, ShieldAlert, Bot, Mail, TrendingUp, Truck, Activity, CheckSquare, Zap, DollarSign, MapPin, ChevronDown, ChevronRight, Users } from 'lucide-react'
import { api, type Thread, type Approval, type ApiDriver, type ApiLoad, type ActivityItem, type FleetHos } from '@/lib/api'
import { cn } from '@/lib/utils'
import SlideOut from '@/components/SlideOut'
import Link from 'next/link'
import { PageHeader, SectionLabel, Panel, Row, StatusDot, Avatar, IntentTile, intentStyle, btn } from '@/components/ui'
import { needsFraudCheck, fraudText } from '../approvals/FraudPanel'
import { DriverDetailPanel, apiToMapDriver, mkInitials, type MapDriver } from '@/components/DriverDetailPanel'
import { t, dateLocale } from '@/lib/i18n'
import { ON_THE_ROAD, useFleetModel } from '../fleet-map/fleet-model'
import { KpiStrip, LoadRow, money, perMile, rpmOf, weekStart, type Kpi } from '@/components/v5'
import { ListCard, Chips, GroupHeader, EmptyState, ErrorBanner, SkeletonRows } from '@/components/ListKit'
import { driverState, shortAgo, DRIVER_STATE_ORDER, type DriverState, type DriverStateKey } from '@/lib/driverState'

const FleetLeaflet = dynamic(() => import('../fleet-map/FleetLeaflet'), { ssr: false })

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

/** Each kind of activity in plain words, in the order the filter shows them. */
const ACTIVITY_KINDS: { key: string; label: string }[] = [
  { key: 'approval', label: 'Approvals' },
  { key: 'ai', label: 'Assistant' },
  { key: 'rate', label: 'Counter offers' },
  { key: 'load', label: 'Loads' },
  { key: 'email', label: 'Email' },
  { key: 'driver', label: 'Drivers' },
  { key: 'event', label: 'Other' },
]
const kindOf = (k: string) => (ACTIVITY_KINDS.some(x => x.key === k) ? k : 'event')
/** Groups shown before "Show more". */
const ACTIVITY_CAP = 8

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

const msOf = (iso: string | null | undefined) => (iso ? Date.parse(iso) || 0 : 0)
const dayOf = (ms: number) => new Date(ms).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' })
const dayTimeOf = (ms: number) => `${dayOf(ms)}, ${new Date(ms).toLocaleTimeString(dateLocale(), { hour: 'numeric', minute: '2-digit' })}`
const cap1 = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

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

// ---------- Recent activity: repeats collapsed into one row ----------

type ActivityGroup = { key: string; kind: string; label: string; items: ActivityItem[]; latest: number; oldest: number }

/** Entries with the same kind and label become one group, newest group first. */
function groupActivity(items: ActivityItem[]): ActivityGroup[] {
  const byKey = new Map<string, ActivityGroup>()
  for (const it of items) {
    const kind = kindOf(it.kind)
    const key = `${kind}|${it.label}`
    const at = msOf(it.created_at)
    const g = byKey.get(key)
    if (g) {
      g.items.push(it)
      if (at) { g.latest = Math.max(g.latest, at); g.oldest = g.oldest ? Math.min(g.oldest, at) : at }
    } else {
      byKey.set(key, { key, kind, label: it.label, items: [it], latest: at, oldest: at })
    }
  }
  const out = Array.from(byKey.values())
  for (const g of out) g.items.sort((a, b) => msOf(b.created_at) - msOf(a.created_at))
  return out.sort((a, b) => b.latest - a.latest)
}

/** The feed's label, with a bare number read as a load or a reference. */
function activityTitle(item: { kind: string; label: string }): string {
  if (/^\d+$/.test(item.label ?? '')) return item.kind === 'load' ? t('Load #{n}', { n: item.label }) : t('Ref #{n}', { n: item.label })
  return item.label
}

/** Who did it, in plain words. Unknown actors (raw ids) are left out rather than shown. */
function actorWord(actor: string | null): string | null {
  if (!actor) return null
  if (actor === 'operator' || actor.startsWith('user:')) return t('By your team')
  if (actor.startsWith('driver:')) return t('By the driver')
  if (actor === 'agent' || actor === 'load_agent') return t('By the assistant')
  if (actor === 'system') return t('Automatic')
  if (actor === 'simulate') return t('Simulated')
  if (actor === 'stripe') return 'Stripe'
  return null
}

/** What the entry was about, and where it opens. Drivers and Loads both read ?open=<id>. */
function entityOf(it: ActivityItem, loads: ApiLoad[], drivers: ApiDriver[]): { label: string; href: string | null } | null {
  const id = it.entity_id
  if (it.entity_type === 'load') {
    const l = id ? loads.find(x => x.id === id) : undefined
    return { label: l?.load_number ? t('Load {n}', { n: l.load_number }) : t('Load'), href: id ? `/loads?open=${encodeURIComponent(id)}` : null }
  }
  if (it.entity_type === 'driver') {
    const d = id ? drivers.find(x => x.id === id) : undefined
    return { label: d?.full_name ?? t('Driver'), href: id ? `/drivers?open=${encodeURIComponent(id)}` : null }
  }
  return null
}

function describe(it: ActivityItem, loads: ApiLoad[], drivers: ApiDriver[]): string {
  return [it.detail ? cap1(it.detail) : null, entityOf(it, loads, drivers)?.label, actorWord(it.actor)].filter(Boolean).join(' · ')
}

function ActivityIcon({ kind }: { kind: string }) {
  const v = ACTIVITY_VISUAL[kind] ?? ACTIVITY_VISUAL.event
  return (
    <span className="w-8 h-8 rounded-[10px] grid place-items-center shrink-0" style={{ color: v.color, background: alpha(v.color, 0.14) }}>
      <v.Icon size={15} />
    </span>
  )
}

function ActivityGroupRow({ g, open, onToggle, loads, drivers }: {
  g: ActivityGroup; open: boolean; onToggle: () => void; loads: ApiLoad[]; drivers: ApiDriver[]
}) {
  const first = g.items[0]
  const many = g.items.length > 1
  const kindLabel = t(ACTIVITY_KINDS.find(k => k.key === g.kind)?.label ?? 'Other') // i18n-ok: kind labels are in the dictionary
  const span = !g.latest ? '' : !g.oldest || dayOf(g.oldest) === dayOf(g.latest) ? dayOf(g.latest) : t('{from} to {to}', { from: dayOf(g.oldest), to: dayOf(g.latest) })
  const ent = many ? null : entityOf(first, loads, drivers)
  const sub = many
    ? [t('{n} times', { n: g.items.length }), span].filter(Boolean).join(' · ')
    : describe(first, loads, drivers) || kindLabel

  const body = (
    <div className="flex items-center gap-3 px-4 md:px-5 py-3">
      <ActivityIcon kind={g.kind} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <p className="min-w-0 flex-1 truncate text-[15px] font-medium text-t-primary">
            {activityTitle(first)}
            {many && <span className="ml-2 font-mono text-[13px] font-normal text-t-subtle tabular-nums">×{g.items.length}</span>}
          </p>
          <span className="shrink-0 font-mono text-[13px] text-t-subtle tabular-nums">{relTime(first.created_at)}</span>
        </div>
        <p className="truncate text-[13.5px] text-t-subtle mt-0.5">{sub}</p>
      </div>
      {many
        ? <ChevronDown size={15} className={cn('text-t-subtle shrink-0 transition-transform', open && 'rotate-180')} />
        : ent?.href ? <ChevronRight size={15} className="text-t-subtle shrink-0" /> : null}
    </div>
  )

  if (!many) {
    return ent?.href
      ? <Link href={ent.href} className="block border-t border-border first:border-t-0 hover:bg-raised/70 transition-colors">{body}</Link>
      : <div className="border-t border-border first:border-t-0">{body}</div>
  }
  return (
    <div className="border-t border-border first:border-t-0">
      <button type="button" onClick={onToggle} aria-expanded={open}
        className={cn('block w-full text-left hover:bg-raised/70 transition-colors focus:outline-none focus-visible:bg-raised', open && 'bg-raised/40')}>
        {body}
      </button>
      {open && (
        <ul className="pb-2 bg-raised/20">
          {g.items.map(it => {
            const e = entityOf(it, loads, drivers)
            const words = describe(it, loads, drivers) || t('No details recorded')
            const inner = (
              <>
                <span className="w-[112px] shrink-0 whitespace-nowrap font-mono text-[12px] text-t-subtle tabular-nums">{it.created_at ? dayTimeOf(msOf(it.created_at)) : '—'}</span>
                <span className="min-w-0 flex-1 truncate text-[14px] text-t-muted">{words}</span>
                {e?.href && <ChevronRight size={14} className="text-t-subtle shrink-0" />}
              </>
            )
            return (
              <li key={it.id}>
                {e?.href
                  ? <Link href={e.href} className="flex items-center gap-3 pl-[60px] md:pl-[64px] pr-4 md:pr-5 py-2 hover:bg-raised/70 transition-colors">{inner}</Link>
                  : <div className="flex items-center gap-3 pl-[60px] md:pl-[64px] pr-4 md:pr-5 py-2">{inner}</div>}
              </li>
            )
          })}
        </ul>
      )}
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
    <ListCard ariaLabel={t('Find loads')}>
      <form onSubmit={e => { e.preventDefault(); go(q) }} className="flex items-center gap-2 px-4 md:px-5 pt-5">
        <input
          value={q}
          onChange={e => setQ(e.target.value)}
          placeholder={t('Describe the freight you want')}
          aria-label={t('Describe the freight you want')}
          className="flex-1 min-w-0 h-10 rounded-lg border border-border bg-bg px-3 text-[15.5px] text-t-primary placeholder:text-subtle outline-none focus:border-accent/60"
        />
        <button type="submit" disabled={!q.trim()} className={btn.secondary}>{t('Search')}</button>
      </form>
      <div className="flex flex-wrap gap-1.5 px-4 md:px-5 pt-3 pb-5">
        {LOAD_IDEAS.map(idea => (
          <button key={idea} type="button" onClick={() => go(idea)}
            className="px-2.5 py-1 rounded-full border border-border text-[14px] text-t-muted hover:text-t-primary hover:bg-raised transition-colors">
            {t(idea) /* i18n-ok: LOAD_IDEAS are in dispatch.json */}
          </button>
        ))}
      </div>
    </ListCard>
  )
}

/** A fraud warning, or an email with a serious warning nobody has checked by phone yet. */
function isFlagged(a: Approval): boolean {
  return a.context?.source === 'fraud_shield' || needsFraudCheck(a.context)
}

/**
 * The first email waiting on a decision. A flagged one reads as a warning, not a
 * reply to send: its button opens the phone check on Approvals, and the server
 * refuses to send anything for it until that check is done.
 */
function NeedsYouCard({ item }: { item: Approval }) {
  const open = `/approvals?open=${encodeURIComponent(item.id)}`
  const ago = t('{time} ago', { time: relTime(item.created_at) })
  // The server puts its "[SECURITY] …" line first; the warning block says it in full, so it isn't repeated.
  const summary = (item.action_summary ?? '').split('\n').filter(l => !l.startsWith('[SECURITY]')).join(' ').trim()

  if (isFlagged(item)) {
    const flags = item.context?.fraud_flags ?? []
    return (
      <div className="rounded-[20px] border border-danger/45 bg-danger/[0.06] p-5" data-testid="needs-you-fraud">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-[9px] grid place-items-center bg-danger/15 text-danger shrink-0"><ShieldAlert size={15} /></span>
            <p className="eyebrow text-danger">{t('Possible fraud')}</p>
          </div>
          <span className="text-[14px] text-t-muted">{ago}</span>
        </div>
        <p className="font-display text-[24px] md:text-[28px] leading-[1.12] text-t-primary mt-3 break-words">{item.subject || t('Fraud warning')}</p>
        {item.broker_email && <p className="text-[15px] text-t-muted mt-1 break-all">{item.broker_email}</p>}
        {flags.length > 0 && (
          <ul className="mt-3 space-y-1.5">
            {flags.slice(0, 3).map((f, i) => (
              <li key={i} className="flex gap-2 text-[15.5px] text-t-primary leading-relaxed">
                <AlertTriangle size={15} className="text-danger shrink-0 mt-[5px]" />
                <span className="min-w-0 break-words">{fraudText(f)}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-[15px] text-t-muted mt-3 leading-relaxed">
          {t('Call them on a number you already had, not one from this email. Nothing is sent, and no bank or billing detail should change, until you do.')}
        </p>
        {summary && <p className="text-[15px] text-t-muted mt-2 leading-relaxed">{summary}</p>}
        <div className="flex flex-wrap gap-2 mt-5">
          <Link href={open} className="inline-flex items-center justify-center gap-2 whitespace-nowrap h-[42px] px-5 rounded-[11px] bg-danger text-accent-ink text-[15.5px] font-semibold hover:opacity-90 transition-opacity"><ShieldAlert size={16} />{t('Check this email')}</Link>
          <Link href="/inbox" className={btn.secondary}>{t('Open inbox')}</Link>
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-[20px] border border-accent/40 bg-accent/[0.07] p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <IntentTile intent={item.intent} size={28} />
          <p className="eyebrow" style={{ color: intentStyle(item.intent).color }}>{intentStyle(item.intent).label}</p>
        </div>
        <span className="text-[14px] text-t-muted">{ago}</span>
      </div>
      <p className="font-display text-[24px] md:text-[28px] leading-[1.12] text-t-primary mt-3 break-words">{item.subject}</p>
      {item.broker_email && <p className="text-[15px] text-t-muted mt-1 break-all">{item.broker_email}</p>}
      {summary && <p className="text-[15.5px] text-t-primary/90 mt-3 leading-relaxed">{summary}</p>}
      {item.draft_reply && (
        <div className="mt-4 border-l-2 border-accent/50 pl-3">
          <p className="eyebrow mb-1">{t('Draft reply')}</p>
          <p className="text-[15px] text-t-muted leading-relaxed line-clamp-3">{item.draft_reply.replace(/\s*\n\s*/g, ' ')}</p>
        </div>
      )}
      <div className="flex flex-wrap gap-2 mt-5">
        <Link href={open} className={btn.primary}>{item.draft_reply ? t('Review and send') : t('Review')}</Link>
        <Link href="/inbox" className={btn.secondary}>{t('Open inbox')}</Link>
      </div>
    </div>
  )
}

/** Where a driver's GPS stands, in a few words; an old fix is marked as old. */
function gpsLine(s: DriverState): React.ReactNode {
  if (s.gpsMin === null) return t('No position on file')
  if (s.key === 'out_of_contact') return t('Last seen {time} ago', { time: shortAgo(s.gpsMin) })
  if (s.oldGps) return <span className="text-warning">{t('Old GPS, {time}', { time: shortAgo(s.gpsMin) })}</span>
  return t('GPS {time} ago', { time: ago(s.gpsMin) })
}

type SourceKey = 'loads' | 'drivers' | 'approvals' | 'inbox' | 'activity'
type SourceState = 'ok' | 'fail'
const SOURCE_LABEL: Record<SourceKey, string> = { loads: 'Loads', drivers: 'Drivers', approvals: 'Approvals', inbox: 'Inbox', activity: 'Activity' }

export default function DashboardPage() {
  const router = useRouter()
  const [threads,   setThreads]   = useState<Thread[]>([])
  const [approvals, setApprovals] = useState<Approval[]>([])
  const [drivers,   setDrivers]   = useState<ApiDriver[]>([])
  const [loads,     setLoads]     = useState<ApiLoad[]>([])
  const [selected,  setSelected]  = useState<MapDriver | null>(null)
  const [driverMap, setDriverMap] = useState<MapDriver[]>([])
  const [activity,  setActivity]  = useState<ActivityItem[]>([])
  const [hos,       setHos]       = useState<Map<string, FleetHos>>(new Map())
  // Whether each main fetch has answered, and how. Missing = still loading.
  const [sources,   setSources]   = useState<Partial<Record<SourceKey, SourceState>>>({})
  const refreshAll = useRef<() => void>(() => {})

  useEffect(() => {
    const mark = (k: SourceKey, s: SourceState) => setSources(p => (p[k] === s ? p : { ...p, [k]: s }))
    function fetchLive() {
      api.inbox().then(d => { setThreads(d); mark('inbox', 'ok') }).catch(() => mark('inbox', 'fail'))
      api.approvals().then(d => { setApprovals(d); mark('approvals', 'ok') }).catch(() => mark('approvals', 'fail'))
      // Enough history that repeats over several days collapse into one row (the API caps this at 100).
      api.activity(100).then(d => { setActivity(d); mark('activity', 'ok') }).catch(() => mark('activity', 'fail'))
      // The board never fetched loads at all — "Active Loads" was counting
      // drivers whose status was on_load, so a fleet sitting available showed
      // zero active loads while the Loads page listed a dispatched one.
      api.loads().then(d => { setLoads(d); mark('loads', 'ok') }).catch(() => mark('loads', 'fail'))
    }
    fetchLive()
    const liveInterval = setInterval(fetchLive, 15_000)

    // Hours of service decide who is off duty on the map; a minute is fresh enough.
    const fetchHos = () => api.fleetHos().then(hs => setHos(new Map(hs.map(h => [h.driver_id, h])))).catch(() => {})
    fetchHos()
    const hosInterval = setInterval(fetchHos, 60_000)

    function fetchDrivers() {
      api.drivers()
        .then(driverData => {
          setDrivers(driverData)
          mark('drivers', 'ok')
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
        .catch(() => mark('drivers', 'fail'))
    }

    fetchDrivers()
    const interval = setInterval(fetchDrivers, 15_000)
    refreshAll.current = () => { fetchLive(); fetchDrivers(); fetchHos() }
    return () => { clearInterval(interval); clearInterval(liveInterval); clearInterval(hosInterval) }
  }, [])

  const loadingOf = (k: SourceKey) => sources[k] === undefined
  const failedSources = (Object.keys(SOURCE_LABEL) as SourceKey[]).filter(k => sources[k] === 'fail')

  const autoReplied = threads.filter(t => t.status === 'auto_replied').length
  const pending     = threads.filter(t => t.status === 'awaiting_approval').length

  // A load is in flight until it is delivered or cancelled.
  const DONE = new Set(['delivered', 'cancelled'])
  const inFlight   = loads.filter(l => !DONE.has(l.status))
  const unassigned = inFlight.filter(l => !l.driver_id)
  const flightRevenue = inFlight.reduce((s, l) => s + (l.rate ?? 0), 0)
  const availableDrivers = drivers.filter(d => d.status === 'available').length

  const pingMinsOf = (d: ApiDriver) =>
    d.last_ping ? Math.floor((Date.now() - new Date(d.last_ping).getTime()) / 60000) : null
  const staleDrivers = drivers.filter(d => {
    const m = pingMinsOf(d)
    return m === null || m > STALE_AFTER_MIN
  }).length

  // What each driver is really doing, from loads, GPS age and the ELD, not the stored word alone.
  const states = useMemo(() => {
    const m = new Map<string, DriverState>()
    for (const d of drivers) m.set(d.id, driverState(d, loads, hos.get(d.id)))
    return m
  }, [drivers, loads, hos])
  const onLoadDrivers = drivers.filter(d => states.get(d.id)?.key === 'on_load').length

  // Same pins, colours and load routes as the Fleet map page.
  const roadLoads = loads.filter(l => l.driver_id && ON_THE_ROAD.includes(l.status))
  const fleet = useFleetModel(driverMap, roadLoads, hos)
  const fleetFit = `${driverMap.length > 0 ? 1 : 0}|${fleet.routes.length}`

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

  // Drivers roster: on a load, available, off duty, then the ones we can't see.
  const roster = useMemo(() => {
    const rank = (k: DriverStateKey) => DRIVER_STATE_ORDER.indexOf(k)
    return [...drivers]
      .map(d => ({ d, s: states.get(d.id) ?? driverState(d, loads, hos.get(d.id)) }))
      .sort((x, y) => rank(x.s.key) - rank(y.s.key) || (x.s.gpsMin ?? Infinity) - (y.s.gpsMin ?? Infinity) || x.d.full_name.localeCompare(y.d.full_name))
  }, [drivers, states, loads, hos])
  const rosterCount = (k: DriverStateKey) => roster.filter(r => r.s.key === k).length

  // Recent activity: filter by kind, repeats collapsed, a few groups at a time.
  const [kind, setKind] = useState('all')
  const [openGroup, setOpenGroup] = useState<string | null>(null)
  const [groupCap, setGroupCap] = useState(ACTIVITY_CAP)
  const kindCounts = useMemo(() => {
    const c: Record<string, number> = {}
    for (const it of activity) { const k = kindOf(it.kind); c[k] = (c[k] ?? 0) + 1 }
    return c
  }, [activity])
  // A kind that drops out of the feed after a poll falls back to All.
  const kindNow = kind !== 'all' && !kindCounts[kind] ? 'all' : kind
  const groups = useMemo(
    () => groupActivity(kindNow === 'all' ? activity : activity.filter(it => kindOf(it.kind) === kindNow)),
    [activity, kindNow],
  )
  const kindChips = [
    { key: 'all', label: t('All'), count: activity.length },
    ...ACTIVITY_KINDS.filter(k => kindCounts[k.key]).map(k => ({ key: k.key, label: t(k.label) /* i18n-ok: kind labels are in the dictionary */, count: kindCounts[k.key] })),
  ]

  return (
    <>
    <div className="px-5 md:px-8 py-5 md:py-6 max-w-[1400px]">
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

      {failedSources.length > 0 && (
        <ErrorBanner
          title={t('Part of Home didn’t load')}
          body={t('{what} didn’t answer. What you see may be out of date.', { what: failedSources.map(k => t(SOURCE_LABEL[k]) /* i18n-ok: source names are in common.json */).join(', ') })}
          onRetry={() => refreshAll.current()}
        />
      )}

      {loadingOf('loads') ? (
        <div className="card-v5 rounded-[20px] grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-4 px-4 py-4" aria-hidden>
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i}><div className="h-3 w-2/3 skeleton rounded" /><div className="h-6 w-1/2 skeleton rounded mt-2.5" /></div>
          ))}
        </div>
      ) : (
        <KpiStrip items={kpis} onOpen={setKpi} />
      )}

      {/* Laptop: the email that needs a decision on the left; load search and the smaller to-dos stacked on the right.
          Phone: the to-dos stay right under the email, before load search. */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] xl:grid-rows-[auto_1fr] gap-x-6">
        <div className="min-w-0 xl:col-start-1 xl:row-start-1 xl:row-span-2">
          <SectionLabel action={approvals.length > 1 ? t('{n} more', { n: approvals.length - 1 }) : undefined} href="/approvals">{t('Needs you')}</SectionLabel>
          {loadingOf('approvals') ? (
            <div className="card-v5 rounded-[20px] p-5 space-y-3" aria-hidden>
              <div className="h-3 w-32 skeleton rounded" />
              <div className="h-7 w-2/3 skeleton rounded" />
              <div className="h-4 w-1/3 skeleton rounded" />
            </div>
          ) : first ? (
            <NeedsYouCard item={first} />
          ) : (
            <ListCard ariaLabel={t('Needs you')}>
              <EmptyState icon={CheckSquare} title={t('All clear')} body={t('Nothing is waiting on you. New broker emails that need a decision land here.')} />
            </ListCard>
          )}
        </div>

        {(pending > 0 || unassigned.length > 0) && (
          <div className="min-w-0 xl:col-start-2 xl:row-start-2">
            <Panel className="mt-3">
              {pending > 0 && <Row href="/inbox" title={pending > 1 ? t('{n} broker emails waiting for a reply', { n: pending }) : t('1 broker email waiting for a reply')} subtitle={t('Classified, not answered yet')} trailingSub={<StatusDot status="awaiting_approval" label={t('Waiting')} />} />}
              {unassigned.length > 0 && <Row href="/loads" title={unassigned.length > 1 ? t('{n} loads without a driver', { n: unassigned.length }) : t('1 load without a driver')} subtitle={t('In flight, nobody assigned')} trailingSub={<StatusDot color={tone.warning} label={t('Needs driver')} />} />}
            </Panel>
          </div>
        )}

        <div className="min-w-0 xl:col-start-2 xl:row-start-1">
          <SectionLabel action={t('Load board')} href="/find-loads">{t('Find loads')}</SectionLabel>
          <FindLoadsBox />
        </div>
      </div>

      {/* The map gets the full width; the roster and the feed sit under it on one line. */}
      <SectionLabel action={t('Fleet map')} href="/fleet-map">{t('On the road')}</SectionLabel>
      <div className="relative h-[360px] md:h-[460px] xl:h-[520px] rounded-[20px] border border-border overflow-hidden fm-shell" style={{ isolation: 'isolate' }}>
        <FleetLeaflet
          pins={fleet.pins}
          routes={fleet.visibleRoutes}
          selectedId={selected?.id ?? null}
          focusTick={0}
          fitKey={fleetFit}
          onSelect={id => { const d = id ? driverMap.find(m => m.id === id) : null; if (d) setSelected(d) }}
          attribution={t('Map data: US Census Bureau, Natural Earth')}
        />
        {driverMap.length > 0 && (
          <Link href="/fleet-map" className="fm-sum absolute top-3 left-3 right-3 sm:right-auto z-[1001]">
            {fleet.counts.on_load > 0 && <span><i style={{ background: tone.accent }} />{t('{n} on a load', { n: fleet.counts.on_load })}</span>}
            {fleet.counts.available > 0 && <span><i style={{ background: tone.success }} />{t('{n} available', { n: fleet.counts.available })}</span>}
            {fleet.counts.stale > 0 && <span><i className="stale" />{t('{n} old GPS', { n: fleet.counts.stale })}</span>}
            {fleet.counts.none > 0 && <span className="text-t-muted">{t('{n} with no position', { n: fleet.counts.none })}</span>}
          </Link>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-6 items-stretch">
        <ListCard
          className="min-w-0 h-full"
          ariaLabel={t('Drivers')}
          title={t('Drivers')}
          count={drivers.length || undefined}
          right={<Link href="/drivers" className="text-[14.5px] text-accent hover:underline">{t('All drivers')} ›</Link>}
        >
          {loadingOf('drivers') ? <SkeletonRows n={4} /> : roster.length === 0 ? (
            <EmptyState icon={Users} title={t('No drivers yet')} body={t('No drivers yet. Invite them from Drivers.')} />
          ) : (
            <div>
              {roster.map(({ d, s }, i) => {
                const newGroup = i === 0 || roster[i - 1].s.key !== s.key
                return (
                  <div key={d.id}>
                    {newGroup && <GroupHeader label={s.label} count={rosterCount(s.key)} color={s.color} />}
                    <Row
                      onClick={() => setSelected(driverMap.find(m => m.id === d.id) ?? apiToMapDriver(d))}
                      className="md:px-5"
                      leading={<Avatar initials={mkInitials(d.full_name)} ring={s.key === 'on_load' || s.key === 'available' ? s.color : undefined} />}
                      title={d.full_name}
                      subtitle={<>{gpsLine(s)}{s.duty && <span>{' · '}{t('ELD: {duty}', { duty: s.duty })}</span>}</>}
                      trailingSub={<StatusDot color={s.color} label={s.label} />}
                    />
                  </div>
                )
              })}
            </div>
          )}
        </ListCard>

        <ListCard
          className="min-w-0 h-full"
          ariaLabel={t('Recent activity')}
          title={t('Recent activity')}
          count={activity.length || undefined}
          right={<Link href="/audit" className="text-[14.5px] text-accent hover:underline">{t('Audit trail')} ›</Link>}
        >
          {loadingOf('activity') ? <SkeletonRows n={4} /> : activity.length === 0 ? (
            sources.activity === 'fail'
              ? <EmptyState icon={AlertTriangle} title={t('Activity didn’t load')} action={<button type="button" onClick={() => refreshAll.current()} className={cn(btn.secondary, 'mt-2')}>{t('Try again')}</button>} />
              : <EmptyState icon={Activity} title={t('No activity yet')} body={t('What you and the assistant do (approvals, new loads, driver updates) shows up here.')} />
          ) : (
            <>
              {kindChips.length > 2 && (
                <div className="px-4 md:px-5 py-3 border-b border-border">
                  <Chips items={kindChips} value={kindNow} onChange={k => { setKind(k); setOpenGroup(null); setGroupCap(ACTIVITY_CAP) }} label={t('Filter activity by type')} />
                </div>
              )}
              <div>
                {groups.slice(0, groupCap).map(g => (
                  <ActivityGroupRow key={g.key} g={g} open={openGroup === g.key}
                    onToggle={() => setOpenGroup(o => (o === g.key ? null : g.key))}
                    loads={loads} drivers={drivers} />
                ))}
              </div>
              {groups.length > ACTIVITY_CAP && (
                <div className="px-4 md:px-5 py-3 border-t border-border flex items-center justify-between gap-3 text-[14px] text-t-muted">
                  <span>{t('{shown} of {n} shown', { shown: Math.min(groupCap, groups.length), n: groups.length })}</span>
                  {groupCap < groups.length
                    ? <button type="button" onClick={() => setGroupCap(c => c + ACTIVITY_CAP)} className="text-accent hover:underline">{t('Show more')}</button>
                    : <button type="button" onClick={() => setGroupCap(ACTIVITY_CAP)} className="text-accent hover:underline">{t('Show fewer')}</button>}
                </div>
              )}
            </>
          )}
        </ListCard>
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
              ? <EmptyState icon={Truck} title={t('Nothing here right now.')} />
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
            ? <EmptyState icon={CheckSquare} title={t('Nothing is waiting on you.')} />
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
