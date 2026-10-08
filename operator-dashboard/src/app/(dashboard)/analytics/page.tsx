'use client'

import { tone, alpha } from '@/lib/palette'
import { useEffect, useState } from 'react'
import { Bot, TrendingUp, Mail, Truck, DollarSign, ChevronRight, BarChart2, Route, Users, Package, Clock, Zap, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import DataTable from '@/components/DataTable'
import SlideOut from '@/components/SlideOut'
import { api, type ApiDriver, type ApiLoad, type Thread, type MetricsSummary } from '@/lib/api'

// ── Types ─────────────────────────────────────────────────────────────────────

interface DayVolume { day: string; dayFull: string; total: number; auto: number }
interface IntentRow  { label: string; count: number; color: string; autoRate: number }
interface LaneRow    { lane: string; loads: number; revenue: number }

interface Analytics {
  /** Every thread the inbox returned, regardless of age. */
  totalEmails: number
  /** Threads created inside the selected window — what the KPI row shows. */
  windowEmails: number
  windowAutoReplied: number
  windowDays: number
  autoReplied: number
  pending: number
  avgConfidence: number
  weeklyVolume: DayVolume[]
  intents: IntentRow[]
  drivers: ApiDriver[]
  loads: ApiLoad[]
  laneRevenue: LaneRow[]
  /** Every load with a rate, delivered included. */
  estRevenue: number
  /** Loads still in flight — not delivered, not cancelled. */
  activeLoads: ApiLoad[]
  deliveredCount: number
  /** Loads created inside the selected window, and their rates. */
  windowLoadCount: number
  windowRevenue: number
  threads: Thread[]
}

type DrillKey = 'emails' | 'auto_reply' | 'revenue' | 'loads' | 'intent' | 'ai_pipeline' | 'drivers' | 'lanes'

const INTENT_META: Record<string, { label: string; color: string }> = {
  load_offer:       { label: 'Load Offers',   color: tone.info },
  info_request:     { label: 'Info Requests', color: tone.accent },
  check_call:       { label: 'Check Calls',   color: tone.accent },
  document_request: { label: 'Doc Requests',  color: tone.warning },
  rate_confirm:     { label: 'Rate Confirms', color: tone.success },
  other:            { label: 'Other',         color: tone.faint },
}

// ── SVG helpers ───────────────────────────────────────────────────────────────

function Donut({ pct, color, size = 80, label }: { pct: number; color: string; size?: number; label?: string }) {
  const r = (size - 10) / 2
  const circ = 2 * Math.PI * r
  const dash = Math.min(pct / 100, 1) * circ
  return (
    <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={tone.border} strokeWidth={7} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={7}
          strokeDasharray={`${dash} ${circ - dash}`} strokeLinecap="round" />
      </svg>
      {label && (
        <span className="absolute text-[11px] font-bold text-t-primary" style={{ lineHeight: 1 }}>{label}</span>
      )}
    </div>
  )
}

function MiniBar({ value, max, color }: { value: number; max: number; color: string }) {
  return (
    <div className="h-1.5 bg-raised rounded-full overflow-hidden w-full">
      <div className="h-full rounded-full transition-all duration-700"
        style={{ width: `${max > 0 ? (value / max) * 100 : 0}%`, background: color }} />
    </div>
  )
}

// ── Stat row used in drill-down panels ────────────────────────────────────────

function StatRow({ label, value, color = 'text-t-primary' }: { label: string; value: string | number; color?: string }) {
  return (
    <div className="flex items-center justify-between py-2 border-b border-border/40 last:border-0">
      <span className="text-[12px] text-t-subtle">{label}</span>
      <span className={cn('text-[13px] font-semibold font-mono', color)}>{value}</span>
    </div>
  )
}

// ── Clickable section card ────────────────────────────────────────────────────

function Section({ children, onClick, className }: {
  children: React.ReactNode; onClick: () => void; className?: string
}) {
  return (
    <div
      onClick={onClick}
      className={cn(
        'bg-card border border-border rounded-lg p-5 cursor-pointer group',
        'hover:border-border/80 hover:bg-card/80 transition-colors relative',
        className
      )}
    >
      {children}
      <div className="absolute top-3 right-3 opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1 text-[10px] text-t-subtle">
        Details <ChevronRight size={10} />
      </div>
    </div>
  )
}

// ── Data fetch & compute ──────────────────────────────────────────────────────

function buildAnalytics(
  threads: Thread[],
  loads: ApiLoad[],
  drivers: ApiDriver[],
  windowDays = 7,
): Analytics {
  // Use UTC date strings (YYYY-MM-DD) to avoid timezone shifts
  const isoDay = (d: Date) => d.toISOString().slice(0, 10)
  const now = new Date()
  // The bar series spans the selected window, capped at 30 buckets so a 90-day
  // range does not render 90 hairline bars. Beyond that it buckets weekly.
  const bucketDays = windowDays > 30 ? 7 : 1
  const buckets = Math.ceil(windowDays / bucketDays)
  const days = Array.from({ length: buckets }, (_, i) => {
    const d = new Date(now)
    d.setUTCDate(d.getUTCDate() - (buckets - 1 - i) * bucketDays)
    return d
  })
  const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const DAY_FULL   = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

  const weeklyVolume: DayVolume[] = days.map(d => {
    const end = d.getTime() + 86400000                       // bucket is [start, end)
    const start = end - bucketDays * 86400000
    const matching = threads.filter(t => {
      if (!t.created_at) return false
      const ts = Date.parse(t.created_at)
      return !Number.isNaN(ts) && ts >= start && ts < end
    })
    const key = isoDay(d)
    // Weekday names only read as labels over a single week; across 30 days
    // they repeat four times and identify nothing. Longer windows get dates.
    const asDate = key.slice(5).replace('-', '/')             // MM/DD
    const short = bucketDays === 1 && windowDays <= 7
      ? DAY_LABELS[new Date(key).getUTCDay()]
      : asDate
    const full = bucketDays === 1
      ? `${DAY_FULL[new Date(key).getUTCDay()]} ${asDate}`
      : `Week ending ${asDate}`
    return {
      day: short,
      dayFull: full,
      total: matching.length,
      auto: matching.filter(t => t.status === 'auto_replied').length,
    }
  })

  // Counts over the selected window. The KPI row used to show `threads.length`
  // — every thread ever — under the label "EMAILS THIS WEEK", so an inbox
  // spanning four months reported all 32 of them as this week's traffic.
  const windowStart = Date.now() - windowDays * 86400000
  const inWindow = threads.filter(t => {
    const ts = t.created_at ? Date.parse(t.created_at) : NaN
    return !Number.isNaN(ts) && ts >= windowStart
  })

  const autoReplied = threads.filter(t => t.status === 'auto_replied').length
  const pending     = threads.filter(t => t.status === 'awaiting_approval').length
  const avgConf     = threads.filter(t => t.confidence).reduce((s, t) => s + (t.confidence ?? 0), 0) /
                      (threads.filter(t => t.confidence).length || 1)

  // Intent counts, over the selected window. These used to be all-time while
  // every other figure on the page was windowed, so the breakdown never added
  // up to the email count sitting directly above it.
  const intentMap: Record<string, { count: number; auto: number }> = {}
  inWindow.forEach(t => {
    const key = t.intent ?? 'other'
    if (!intentMap[key]) intentMap[key] = { count: 0, auto: 0 }
    intentMap[key].count++
    if (t.status === 'auto_replied') intentMap[key].auto++
  })
  const intents: IntentRow[] = Object.entries(intentMap)
    .map(([key, v]) => ({
      label: INTENT_META[key]?.label ?? key,
      count: v.count,
      color: INTENT_META[key]?.color ?? tone.faint,
      autoRate: v.count > 0 ? Math.round((v.auto / v.count) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count)

  // Revenue & lanes
  const estRevenue = loads.reduce((s, l) => s + (l.rate ?? 0), 0)
  // "Active loads" counted every load ever returned, delivered included — so a
  // carrier with 26 delivered and 1 dispatched read as 27 active, and the
  // revenue beside it was labelled "active loads" while summing all of them.
  const DONE = new Set(["delivered", "cancelled"])
  const activeLoads = loads.filter(l => !DONE.has(l.status))
  const windowLoads = loads.filter(l => {
    const ts = l.created_at ? Date.parse(l.created_at) : NaN
    return !Number.isNaN(ts) && ts >= windowStart
  })
  const laneMap: Record<string, { loads: number; revenue: number }> = {}
  loads.forEach(l => {
    const pu = (l.pickup_location ?? '').split(',')[0].trim()
    const dl = (l.delivery_location ?? '').split(',')[0].trim()
    if (!pu || !dl) return
    const lane = `${pu} → ${dl}`
    if (!laneMap[lane]) laneMap[lane] = { loads: 0, revenue: 0 }
    laneMap[lane].loads++
    laneMap[lane].revenue += l.rate ?? 0
  })
  const laneRevenue: LaneRow[] = Object.entries(laneMap)
    .map(([lane, v]) => ({ lane, ...v }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 6)

  return {
    totalEmails: threads.length,
    windowEmails: inWindow.length,
    windowAutoReplied: inWindow.filter(t => t.status === 'auto_replied').length,
    windowDays,
    autoReplied,
    pending,
    avgConfidence: Math.round(avgConf * 100),
    weeklyVolume,
    intents,
    drivers,
    loads,
    laneRevenue,
    estRevenue,
    activeLoads,
    deliveredCount: loads.filter(l => l.status === "delivered").length,
    windowLoadCount: windowLoads.length,
    windowRevenue: windowLoads.reduce((s, l) => s + (l.rate ?? 0), 0),
    threads,
  }
}

// ── Drill-down panel content ──────────────────────────────────────────────────

function DrillEmails({ a }: { a: Analytics }) {
  const maxVol = Math.max(...a.weeklyVolume.map(d => d.total), 1)
  return (
    <div className="px-6 py-5 space-y-6">
      <div className="flex items-start gap-6">
        <Donut pct={a.totalEmails > 0 ? (a.autoReplied / a.totalEmails) * 100 : 0}
          color={tone.accent} size={100} label={`${a.totalEmails}`} />
        <div className="flex-1 space-y-2 pt-1">
          <StatRow label="Total emails"     value={a.totalEmails} />
          <StatRow label="Auto-replied"     value={a.autoReplied} color="text-ai" />
          <StatRow label="Queued for review" value={a.pending}   color="text-warning" />
        </div>
      </div>
      <div>
        <p className="text-[11px] font-bold uppercase tracking-widest text-t-subtle mb-3">Daily Breakdown</p>
        <div className="space-y-2.5">
          {a.weeklyVolume.map(d => (
            <div key={d.day}>
              <div className="flex justify-between text-[11px] mb-1">
                <span className="text-t-subtle w-20">{d.dayFull}</span>
                <span className="font-mono text-t-muted">{d.auto} AI / {d.total} total</span>
              </div>
              <div className="h-2 bg-raised rounded-full overflow-hidden relative">
                <div className="absolute inset-y-0 left-0 rounded-full bg-[#3f3f46]"
                  style={{ width: `${(d.total / maxVol) * 100}%` }} />
                <div className="absolute inset-y-0 left-0 rounded-full bg-[#8B5CF6]"
                  style={{ width: `${(d.auto / maxVol) * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
        <div className="mt-3 flex items-center gap-4 text-[10px] text-t-subtle">
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#8B5CF6]" /> AI handled</span>
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#3f3f46]" /> Queued</span>
        </div>
      </div>
    </div>
  )
}

function DrillAutoReply({ a }: { a: Analytics }) {
  const rate = a.totalEmails > 0 ? Math.round((a.autoReplied / a.totalEmails) * 100) : 0
  const escRate = a.totalEmails > 0 ? Math.round((a.pending / a.totalEmails) * 100) : 0
  return (
    <div className="px-6 py-5 space-y-6">
      <div className="flex items-center gap-8">
        <div className="flex flex-col items-center gap-2">
          <Donut pct={rate} color={tone.accent} size={110} label={`${rate}%`} />
          <p className="text-[10px] text-t-subtle">Auto-Reply Rate</p>
        </div>
        <div className="flex-1 space-y-4">
          <div>
            <p className="text-[10px] text-t-subtle mb-1">Avg classifier confidence</p>
            <p className="text-2xl font-bold font-mono text-available">{a.avgConfidence}%</p>
          </div>
          <div>
            <p className="text-[10px] text-t-subtle mb-1">Escalation rate</p>
            <p className="text-2xl font-bold font-mono text-warning">{escRate}%</p>
          </div>
        </div>
      </div>
      <div>
        <p className="text-[11px] font-bold uppercase tracking-widest text-t-subtle mb-3">Pipeline Breakdown</p>
        <div className="space-y-2">
          <StatRow label="Classified"     value={a.totalEmails} />
          <StatRow label="Auto-replied"   value={a.autoReplied}  color="text-ai" />
          <StatRow label="Sent to queue"  value={a.pending}      color="text-warning" />
          <StatRow label="Avg confidence" value={`${a.avgConfidence}%`} color="text-available" />
        </div>
      </div>
      <div>
        <p className="text-[11px] font-bold uppercase tracking-widest text-t-subtle mb-3">By Intent</p>
        <div className="space-y-2.5">
          {a.intents.map(int => (
            <div key={int.label}>
              <div className="flex justify-between text-[11px] mb-1">
                <span className="text-t-subtle" style={{ color: int.color }}>{int.label}</span>
                <span className="font-mono text-t-muted">{int.autoRate}% auto</span>
              </div>
              <MiniBar value={int.autoRate} max={100} color={int.color} />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function DrillRevenue({ a }: { a: Analytics }) {
  const maxRate = Math.max(...a.loads.map(l => l.rate ?? 0), 1)
  return (
    <div className="px-6 py-5 space-y-6">
      <div className="flex items-center gap-6">
        <div>
          <p className="text-[10px] text-t-subtle uppercase tracking-wider mb-1">Est. Revenue</p>
          <p className="text-3xl font-bold font-mono text-available">
            ${a.estRevenue.toLocaleString('en-US', { maximumFractionDigits: 0 })}
          </p>
          <p className="text-[11px] text-t-subtle mt-1">{a.loads.filter(l => l.rate).length} loads with confirmed rates</p>
        </div>
      </div>
      <div>
        <p className="text-[11px] font-bold uppercase tracking-widest text-t-subtle mb-3">Per Load</p>
        <div className="space-y-2.5">
          {a.loads.filter(l => l.rate).sort((a, b) => (b.rate ?? 0) - (a.rate ?? 0)).map(l => (
            <div key={l.id}>
              <div className="flex justify-between text-[11px] mb-1">
                <span className="text-t-muted truncate max-w-[200px]">
                  {(l.pickup_location ?? '?').split(',')[0]} → {(l.delivery_location ?? '?').split(',')[0]}
                </span>
                <span className="font-mono text-available ml-2 shrink-0">${(l.rate ?? 0).toLocaleString()}</span>
              </div>
              <MiniBar value={l.rate ?? 0} max={maxRate} color={tone.success} />
            </div>
          ))}
        </div>
      </div>
      <div>
        <p className="text-[11px] font-bold uppercase tracking-widest text-t-subtle mb-3">By Lane</p>
        {a.laneRevenue.map(lane => (
          <div key={lane.lane} className="flex items-center justify-between py-2 border-b border-border/40 last:border-0">
            <span className="text-[12px] text-t-muted font-mono">{lane.lane}</span>
            <div className="text-right">
              <p className="text-[12px] font-mono text-available">${lane.revenue.toLocaleString()}</p>
              <p className="text-[10px] text-t-subtle">{lane.loads} load{lane.loads !== 1 ? 's' : ''}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function DrillLoads({ a }: { a: Analytics }) {
  const byStatus = {
    in_transit:   a.loads.filter(l => l.status === 'in_transit').length,
    at_pickup:    a.loads.filter(l => l.status === 'at_pickup').length,
    dispatched:   a.loads.filter(l => l.status === 'dispatched').length,
    booked:       a.loads.filter(l => l.status === 'booked').length,
    offered:      a.loads.filter(l => l.status === 'offered').length,
    delivered:    a.loads.filter(l => l.status === 'delivered').length,
  }
  const STATUS_C = { in_transit: tone.info, at_pickup: tone.warning, dispatched: tone.accent, booked: tone.accent, offered: tone.faint, delivered: tone.success }
  const STATUS_L = { in_transit: 'In Transit', at_pickup: 'At Pickup', dispatched: 'Dispatched', booked: 'Booked', offered: 'Offered', delivered: 'Delivered' }
  return (
    <div className="px-6 py-5 space-y-6">
      <div className="flex items-center gap-6">
        <Donut pct={a.loads.length > 0 ? (byStatus.delivered / a.loads.length) * 100 : 0}
          color={tone.success} size={100} label={`${a.loads.length}`} />
        <div className="flex-1 space-y-1">
          {Object.entries(byStatus).filter(([, v]) => v > 0).map(([k, v]) => (
            <div key={k} className="flex items-center justify-between text-[12px]">
              <span className="flex items-center gap-1.5 text-t-subtle">
                <span className="w-2 h-2 rounded-full" style={{ background: STATUS_C[k as keyof typeof STATUS_C] }} />
                {STATUS_L[k as keyof typeof STATUS_L]}
              </span>
              <span className="font-mono" style={{ color: STATUS_C[k as keyof typeof STATUS_C] }}>{v}</span>
            </div>
          ))}
        </div>
      </div>
      <div>
        <p className="text-[11px] font-bold uppercase tracking-widest text-t-subtle mb-3">Load List</p>
        <div className="space-y-2">
          {a.loads.map(l => (
            <div key={l.id} className="bg-raised border border-border/60 rounded-lg px-3 py-2.5">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] font-mono text-t-subtle">#{l.load_number ?? '—'}</span>
                <span className="text-[10px] font-bold uppercase" style={{ color: STATUS_C[l.status as keyof typeof STATUS_C] ?? tone.muted }}>
                  {STATUS_L[l.status as keyof typeof STATUS_L] ?? l.status}
                </span>
              </div>
              <p className="text-[12px] text-t-muted truncate">
                {(l.pickup_location ?? '?').split(',')[0]} → {(l.delivery_location ?? '?').split(',')[0]}
              </p>
              {l.driver_name && <p className="text-[11px] text-t-subtle mt-0.5">{l.driver_name}</p>}
              {l.rate && <p className="text-[11px] font-mono text-available mt-0.5">${l.rate.toLocaleString()}</p>}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function DrillIntent({ a }: { a: Analytics }) {
  const maxCount = Math.max(...a.intents.map(i => i.count), 1)
  return (
    <div className="px-6 py-5 space-y-6">
      <div>
        <p className="text-[10px] text-t-subtle uppercase tracking-wider mb-1">Total Classified</p>
        <p className="text-3xl font-bold font-mono text-cyan">{a.totalEmails}</p>
        <p className="text-[11px] text-t-subtle mt-1">{a.intents.length} intent types detected</p>
      </div>
      <div>
        <p className="text-[11px] font-bold uppercase tracking-widest text-t-subtle mb-4">Intent Distribution</p>
        <div className="space-y-4">
          {a.intents.map(int => (
            <div key={int.label}>
              <div className="flex justify-between text-[12px] mb-1.5">
                <span className="font-medium" style={{ color: int.color }}>{int.label}</span>
                <div className="flex items-center gap-3">
                  <span className="text-t-subtle text-[11px]">{int.autoRate}% auto</span>
                  <span className="font-mono text-t-muted w-6 text-right">{int.count}</span>
                </div>
              </div>
              <div className="h-2 bg-raised rounded-full overflow-hidden relative">
                <div className="absolute inset-y-0 left-0 rounded-full transition-all"
                  style={{ width: `${(int.count / maxCount) * 100}%`, background: int.color, opacity: 0.3 }} />
                <div className="absolute inset-y-0 left-0 rounded-full transition-all"
                  style={{ width: `${(int.count / maxCount) * int.autoRate}%`, background: int.color }} />
              </div>
              <p className="text-[10px] text-t-subtle mt-1">
                {int.count} emails · {Math.round((int.count / a.totalEmails) * 100)}% of total
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function DrillAIPipeline({ a }: { a: Analytics }) {
  const autoRate = a.totalEmails > 0 ? Math.round((a.autoReplied / a.totalEmails) * 100) : 0
  const escRate  = a.totalEmails > 0 ? Math.round((a.pending / a.totalEmails) * 100) : 0
  return (
    <div className="px-6 py-5 space-y-6">
      <div className="grid grid-cols-2 gap-3">
        {[
          { label: 'Avg Confidence',    value: `${a.avgConfidence}%`, color: tone.success, pct: a.avgConfidence },
          { label: 'Auto-Reply Rate',   value: `${autoRate}%`,       color: tone.accent, pct: autoRate },
          { label: 'Escalation Rate',   value: `${escRate}%`,        color: tone.warning, pct: escRate },
          { label: 'Queue Pending',     value: `${a.pending}`,       color: tone.accent, pct: a.pending > 0 ? 100 : 0 },
        ].map(s => (
          <div key={s.label} className="bg-raised border border-border/60 rounded-lg p-3 flex flex-col items-center gap-2">
            <Donut pct={s.pct} color={s.color} size={70} label={s.value} />
            <p className="text-[10px] text-t-subtle text-center leading-tight">{s.label}</p>
          </div>
        ))}
      </div>
      <div>
        <p className="text-[11px] font-bold uppercase tracking-widest text-t-subtle mb-3">Pipeline Funnel</p>
        {[
          { label: 'Emails received',    value: a.totalEmails,   color: tone.accent, pct: 100 },
          { label: 'Successfully classified', value: a.totalEmails, color: tone.accent, pct: 100 },
          { label: 'Auto-replied',       value: a.autoReplied,   color: tone.success, pct: autoRate },
          { label: 'Sent to queue',      value: a.pending,       color: tone.warning, pct: escRate },
        ].map(s => (
          <div key={s.label} className="py-2 border-b border-border/40 last:border-0">
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-t-subtle">{s.label}</span>
              <span className="font-mono" style={{ color: s.color }}>{s.value}</span>
            </div>
            <MiniBar value={s.pct} max={100} color={s.color} />
          </div>
        ))}
      </div>
    </div>
  )
}

function DrillDrivers({ a }: { a: Analytics }) {
  const onLoad = a.drivers.filter(d => d.status === 'on_load').length
  const avail  = a.drivers.filter(d => d.status === 'available').length
  const util   = a.drivers.length > 0 ? Math.round((onLoad / a.drivers.length) * 100) : 0
  return (
    <div className="px-6 py-5 space-y-6">
      <div className="flex items-center gap-6">
        <Donut pct={util} color={tone.info} size={100} label={`${util}%`} />
        <div className="flex-1 space-y-2">
          <StatRow label="Total drivers"  value={a.drivers.length} />
          <StatRow label="On load"        value={onLoad} color="text-on-load" />
          <StatRow label="Available"      value={avail}  color="text-available" />
          <StatRow label="Off duty"       value={a.drivers.filter(d => d.status === 'off_duty').length} color="text-t-subtle" />
        </div>
      </div>
      <div>
        <p className="text-[11px] font-bold uppercase tracking-widest text-t-subtle mb-3">Driver Status</p>
        {/* An avatar row per driver is a 5,000px scroll at a hundred drivers,
            inside a slide-out, with nothing to sort or search by. */}
        <div className="border border-border rounded-lg overflow-hidden" style={{ height: 420 }}>
          <DataTable
            rows={a.drivers}
            rowKey={d => d.id}
            searchText={d => `${d.full_name} ${d.phone ?? ''}`}
            searchPlaceholder="Search drivers…"
            emptyTitle="No drivers match"
            columns={[
              {
                key: 'name',
                header: 'Driver',
                sortValue: d => d.full_name,
                render: d => (
                  <div className="min-w-0">
                    <p className="font-medium text-t-primary truncate">{d.full_name}</p>
                    <p className="text-[11px] text-t-subtle">{d.phone}</p>
                  </div>
                ),
              },
              {
                key: 'status',
                header: 'Status',
                width: 'w-28',
                sortValue: d => d.status,
                render: d => {
                  const onLoad = d.status === 'on_load'
                  const color = onLoad ? tone.info : d.status === 'available' ? tone.success : tone.muted
                  const label = onLoad ? 'On load' : d.status === 'available' ? 'Available' : 'Off duty'
                  return (
                    <span
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-medium"
                      style={{ background: `${alpha(color, 0.1)}`, color }}
                    >
                      <span className="w-1.5 h-1.5 rounded-full" style={{ background: color }} />
                      {label}
                    </span>
                  )
                },
              },
            ]}
          />
        </div>
      </div>
    </div>
  )
}

function DrillLanes({ a }: { a: Analytics }) {
  const maxRev = Math.max(...a.laneRevenue.map(l => l.revenue), 1)
  return (
    <div className="px-6 py-5 space-y-6">
      <div>
        <p className="text-[10px] text-t-subtle uppercase tracking-wider mb-1">Total Est. Revenue</p>
        <p className="text-3xl font-bold font-mono text-available">
          ${a.estRevenue.toLocaleString('en-US', { maximumFractionDigits: 0 })}
        </p>
        <p className="text-[11px] text-t-subtle mt-1">{a.laneRevenue.length} active lanes</p>
      </div>
      <div>
        <p className="text-[11px] font-bold uppercase tracking-widest text-t-subtle mb-4">Revenue by Lane</p>
        <div className="space-y-4">
          {a.laneRevenue.map((lane, i) => {
            const colors = [tone.success, tone.info, tone.accent, tone.accent, tone.warning, tone.faint]
            const color = colors[i % colors.length]
            return (
              <div key={lane.lane}>
                <div className="flex justify-between text-[12px] mb-1.5">
                  <span className="font-mono text-t-muted">{lane.lane}</span>
                  <div className="flex items-center gap-3">
                    <span className="text-t-subtle text-[11px]">{lane.loads} load{lane.loads !== 1 ? 's' : ''}</span>
                    <span className="font-mono text-available">${lane.revenue.toLocaleString()}</span>
                  </div>
                </div>
                <MiniBar value={lane.revenue} max={maxRev} color={color} />
                <p className="text-[10px] text-t-subtle mt-1">
                  Avg ${lane.loads > 0 ? Math.round(lane.revenue / lane.loads).toLocaleString() : 0}/load
                </p>
              </div>
            )
          })}
        </div>
      </div>
      <div>
        <p className="text-[11px] font-bold uppercase tracking-widest text-t-subtle mb-3">Load Detail</p>
        {a.loads.filter(l => l.rate).map(l => (
          <div key={l.id} className="flex items-center justify-between py-2 border-b border-border/40 last:border-0">
            <div>
              <p className="text-[12px] text-t-muted">
                {(l.pickup_location ?? '').split(',')[0]} → {(l.delivery_location ?? '').split(',')[0]}
              </p>
              <p className="text-[10px] text-t-subtle">{l.driver_name ?? 'Unassigned'} · {l.commodity ?? '—'}</p>
            </div>
            <p className="text-[12px] font-mono text-available">${(l.rate ?? 0).toLocaleString()}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────

type DateRange = '7' | '30' | '90'

const RANGE_LABEL: Record<DateRange, string> = {
  '7':  'Last 7 days',
  '30': 'Last 30 days',
  '90': 'Last 90 days',
}

// ── Chart ─────────────────────────────────────────────────────────────────────

/**
 * Email volume over the selected window.
 *
 * The previous version drew bare bars with no axis and no scale, so a window
 * where a single day carried every email rendered as one grey block floating
 * in whitespace with nothing to read it against. Gridlines and a labelled axis
 * make the shape legible even when the data is lumpy.
 */
function VolumeChart({ data }: { data: DayVolume[] }) {
  const peak = Math.max(...data.map(d => d.total), 1)
  // Round the axis up to something a person reads easily.
  const step = peak <= 4 ? 1 : peak <= 10 ? 2 : peak <= 25 ? 5 : peak <= 50 ? 10 : 20
  const top = Math.ceil(peak / step) * step
  const ticks = Array.from({ length: top / step + 1 }, (_, i) => top - i * step)
  const H = 132

  return (
    <div className="flex gap-3">
      {/* Y axis */}
      <div className="flex flex-col justify-between shrink-0" style={{ height: H }}>
        {ticks.map(t => (
          <span key={t} className="text-[9px] font-mono text-t-subtle leading-none tabular-nums">
            {t}
          </span>
        ))}
      </div>

      <div className="flex-1 min-w-0">
        <div className="relative" style={{ height: H }}>
          {/* Gridlines */}
          {ticks.map((t, i) => (
            <div
              key={t}
              className={cn(
                'absolute left-0 right-0 border-t',
                i === ticks.length - 1 ? 'border-border' : 'border-border/30'
              )}
              style={{ top: (i / (ticks.length - 1)) * H }}
            />
          ))}

          {/* Bars */}
          <div className="absolute inset-0 flex items-end gap-[3px]">
            {data.map((d, i) => {
              const totalH = (d.total / top) * H
              const autoH  = (d.auto  / top) * H
              return (
                <div key={i} className="flex-1 min-w-0 h-full flex flex-col justify-end group/bar relative">
                  {d.total > 0 && (
                    <span
                      className="absolute left-1/2 -translate-x-1/2 text-[9px] font-mono text-t-muted tabular-nums opacity-0 group-hover/bar:opacity-100 transition-opacity"
                      style={{ bottom: totalH + 3 }}
                    >
                      {d.total}
                    </span>
                  )}
                  <div className="w-full rounded-t-[2px] bg-[#3f3f46]" style={{ height: Math.max(totalH - autoH, 0) }} />
                  <div className="w-full bg-ai/85" style={{ height: autoH }} />
                </div>
              )
            })}
          </div>
        </div>

        {/* X axis — thin the labels out when the window is long */}
        <div className="flex gap-[3px] mt-1.5">
          {data.map((d, i) => {
            const every = data.length > 14 ? Math.ceil(data.length / 8) : 1
            return (
              // No truncate: a 30-bucket window gives each cell ~24px, which
              // clips "08/15" to "08…". Only every Nth cell carries a label,
              // so letting it overflow its empty neighbours is safe.
              <span key={i} className="flex-1 min-w-0 text-center text-[9px] text-t-subtle whitespace-nowrap">
                {i % every === 0 ? d.day : ''}
              </span>
            )
          })}
        </div>
      </div>
    </div>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function AnalyticsPage() {
  const [threads, setThreads] = useState<Thread[] | null>(null)
  const [loadsData, setLoadsData] = useState<ApiLoad[]>([])
  const [driversData, setDriversData] = useState<ApiDriver[]>([])
  const [drill, setDrill]         = useState<DrillKey | null>(null)
  const [metrics, setMetrics]     = useState<MetricsSummary | null>(null)
  const [dateRange, setDateRange] = useState<DateRange>('30')
  const [metricsLoading, setMetricsLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)

  useEffect(() => {
    Promise.all([api.inbox(), api.loads(), api.drivers()])
      .then(([t, l, d]) => { setThreads(t); setLoadsData(l); setDriversData(d) })
      .catch(() => { setThreads([]); setLoadsData([]); setDriversData([]) })
  }, [])

  const windowDays = parseInt(dateRange)

  // Recomputed when the period changes, so the selector governs the whole page
  // rather than only the ROI card it used to sit inside.
  const a: Analytics | null = threads
    ? buildAnalytics(threads, loadsData, driversData, windowDays)
    : null

  const rangeDates = () => {
    const end = new Date().toISOString().slice(0, 10)
    const start = new Date(Date.now() - windowDays * 86400000).toISOString().slice(0, 10)
    return { start, end }
  }

  const loadMetrics = () => {
    setMetricsLoading(true)
    const { start, end } = rangeDates()
    api.metrics.summary(start, end)
      .then(m => { setMetrics(m); setMetricsLoading(false) })
      .catch(() => { setMetrics(null); setMetricsLoading(false) })
  }

  useEffect(loadMetrics, [dateRange])

  async function refreshRollups() {
    setRefreshing(true)
    const { start, end } = rangeDates()
    try {
      await api.metrics.refresh(start, end)
      loadMetrics()
    } finally {
      setRefreshing(false)
    }
  }

  // Derived display values
  const autoRate  = a && a.windowEmails > 0 ? Math.round((a.windowAutoReplied / a.windowEmails) * 100) : 0
  const onLoad    = a ? a.drivers.filter(d => d.status === 'on_load').length : 0
  const maxIntent = a ? Math.max(...a.intents.map(i => i.count), 1) : 1

  const DRILL_PANELS: Record<DrillKey, { title: string; subtitle: string; content: React.ReactNode }> = a ? {
    emails:      { title: 'Email Volume',       subtitle: `${RANGE_LABEL[dateRange]} · all intents`, content: <DrillEmails a={a} /> },
    auto_reply:  { title: 'AI Auto-Reply',      subtitle: 'Pipeline performance breakdown',          content: <DrillAutoReply a={a} /> },
    revenue:     { title: 'Revenue (Est.)',     subtitle: 'Confirmed rates from active loads',       content: <DrillRevenue a={a} /> },
    loads:       { title: 'Active Loads',       subtitle: 'All loads by status',                     content: <DrillLoads a={a} /> },
    intent:      { title: 'Intent Breakdown',   subtitle: 'Email classification distribution',       content: <DrillIntent a={a} /> },
    ai_pipeline: { title: 'AI Pipeline',        subtitle: 'Classifier + agent performance',          content: <DrillAIPipeline a={a} /> },
    drivers:     { title: 'Driver Utilization', subtitle: 'Fleet status overview',                   content: <DrillDrivers a={a} /> },
    lanes:       { title: 'Revenue by Lane',    subtitle: 'Estimated from confirmed rates',          content: <DrillLanes a={a} /> },
  } : {} as never

  function Skel({ w = 'w-full', h = 'h-4' }: { w?: string; h?: string }) {
    return <div className={cn('bg-raised rounded animate-pulse', w, h)} />
  }

  // The rollup table is only ever written by the metrics cron. When it holds
  // nothing for this period that is "not measured", not "measured zero" — so
  // the panel says so rather than rendering a wall of 0 / 0% / 0.0s / $0.000.
  const hasRollup = !!metrics && (
    metrics.emails.total_processed > 0 ||
    metrics.approvals.total_drafts > 0 ||
    metrics.loads.booked_from_ai > 0
  )

  const PanelHead = ({ icon, title, hint }: { icon: React.ReactNode; title: string; hint?: string }) => (
    <div className="flex items-baseline gap-2 mb-4 shrink-0">
      <span className="translate-y-[2px]">{icon}</span>
      <h2 className="text-[13px] font-semibold text-t-primary">{title}</h2>
      {hint && <span className="text-[10px] text-t-subtle ml-auto">{hint}</span>}
    </div>
  )

  return (
    <div className="h-[calc(100vh-48px)] overflow-y-auto">
      <div className="p-6 max-w-screen-2xl">

        {/* ── Header: one period control, governing the whole page ── */}
        <div className="flex items-center justify-between mb-5">
          <div>
            <h1 className="font-display text-[30px] leading-[1.1] text-t-primary">Analytics</h1>
            <p className="text-[11px] text-t-subtle mt-0.5">
              {RANGE_LABEL[dateRange]} · every figure below is scoped to this period unless labelled otherwise
            </p>
          </div>
          <div className="flex items-center gap-1 bg-raised rounded-lg p-0.5 shrink-0">
            {(['7', '30', '90'] as DateRange[]).map(d => (
              <button
                key={d}
                onClick={() => setDateRange(d)}
                aria-pressed={dateRange === d}
                className={cn(
                  'px-3 py-1 rounded-md text-[11px] font-medium transition-colors',
                  dateRange === d ? 'bg-cyan text-accent-ink' : 'text-t-subtle hover:text-t-primary'
                )}
              >
                {d}d
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-12 gap-4">

          {/* ── KPI row ── */}
          {[
            {
              key: 'emails' as DrillKey,
              icon: <Mail size={11} className="text-cyan" />,
              label: 'EMAILS RECEIVED',
              value: a ? a.windowEmails : null,
              sub: a && a.totalEmails > a.windowEmails
                ? `${a.totalEmails} in the inbox all time`
                : 'Across all intents',
              color: 'text-cyan',
            },
            {
              key: 'auto_reply' as DrillKey,
              icon: <Bot size={11} className="text-ai" />,
              label: 'AI AUTO-REPLIED',
              value: a ? `${autoRate}%` : null,
              sub: a ? `${a.windowAutoReplied} of ${a.windowEmails} handled` : '',
              color: 'text-ai',
            },
            {
              key: 'loads' as DrillKey,
              icon: <Truck size={11} className="text-cyan" />,
              label: 'LOADS IN FLIGHT',
              value: a ? a.activeLoads.length : null,
              sub: a ? `${a.deliveredCount} delivered · ${a.loads.length} total · current, not period` : '',
              color: 'text-t-primary',
            },
            {
              key: 'revenue' as DrillKey,
              icon: <DollarSign size={11} className="text-available" />,
              label: 'REVENUE (EST.)',
              value: a ? `$${a.windowRevenue.toLocaleString('en-US', { maximumFractionDigits: 0 })}` : null,
              sub: a
                ? `${a.windowLoadCount} load${a.windowLoadCount === 1 ? '' : 's'} booked · $${a.estRevenue.toLocaleString('en-US', { maximumFractionDigits: 0 })} all time`
                : '',
              color: 'text-available',
            },
          ].map(kpi => (
            <div
              key={kpi.key}
              onClick={() => setDrill(kpi.key)}
              role="button"
              tabIndex={0}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDrill(kpi.key) } }}
              className="col-span-3 bg-card border border-border rounded-lg px-5 py-4 cursor-pointer hover:border-border/70 hover:bg-card/80 transition-colors group relative focus:outline-none focus:ring-1 focus:ring-cyan"
            >
              <div className="flex items-center gap-1.5">
                {kpi.icon}
                <p className="text-[10px] font-bold uppercase tracking-widest text-t-subtle">{kpi.label}</p>
              </div>
              {kpi.value !== null
                ? <p className={cn('text-3xl font-bold font-mono leading-none mt-2 tabular-nums', kpi.color)}>{kpi.value}</p>
                : <div className="mt-2"><Skel h="h-9" w="w-24" /></div>}
              {kpi.sub && <p className="text-[11px] text-t-subtle mt-1.5">{kpi.sub}</p>}
              <div className="absolute top-3 right-3 opacity-0 group-hover:opacity-100 transition-opacity">
                <ChevronRight size={13} className="text-t-subtle" />
              </div>
            </div>
          ))}

          {/* ── Volume chart ── */}
          <Section onClick={() => setDrill('emails')} className="col-span-8 flex flex-col">
            <PanelHead
              icon={<Mail size={13} className="text-t-subtle" />}
              title="Email Volume"
              hint={a ? `${a.windowEmails} in ${RANGE_LABEL[dateRange].toLowerCase()}` : undefined}
            />
            {a ? (
              <>
                <VolumeChart data={a.weeklyVolume} />
                <div className="flex items-center gap-4 pt-3 mt-3 border-t border-border/60">
                  <span className="flex items-center gap-1.5 text-[10px] text-t-subtle">
                    <span className="w-2.5 h-2.5 rounded-sm bg-ai/85" /> AI handled
                  </span>
                  <span className="flex items-center gap-1.5 text-[10px] text-t-subtle">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#3f3f46]" /> Queued or escalated
                  </span>
                </div>
              </>
            ) : (
              <div className="flex items-end gap-1 h-[132px]">
                {Array.from({ length: 12 }).map((_, i) => (
                  <div key={i} className="flex-1 bg-raised rounded animate-pulse" style={{ height: `${25 + ((i * 37) % 60)}px` }} />
                ))}
              </div>
            )}
          </Section>

          {/* ── Intent breakdown ── */}
          <Section onClick={() => setDrill('intent')} className="col-span-4 flex flex-col">
            <PanelHead icon={<BarChart2 size={13} className="text-ai" />} title="Intent Breakdown" />
            <div className="flex-1 space-y-3">
              {a ? (
                a.intents.length > 0 ? a.intents.map(int => (
                  <div key={int.label}>
                    <div className="flex justify-between text-[11px] mb-1.5">
                      <span className="text-t-muted">{int.label}</span>
                      <span className="font-mono text-t-subtle tabular-nums">{int.count}</span>
                    </div>
                    <MiniBar value={int.count} max={maxIntent} color={int.color} />
                  </div>
                )) : <p className="text-[12px] text-t-subtle italic">No emails classified yet</p>
              ) : Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="space-y-1.5"><Skel h="h-3" /><Skel h="h-1.5" /></div>
              ))}
            </div>
          </Section>

          {/* ── AI performance, from the daily rollups ── */}
          <div className="col-span-12 bg-card border border-border rounded-lg p-5">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-baseline gap-2">
                <Zap size={15} className="text-ai translate-y-[2px]" />
                <h2 className="text-[13px] font-semibold text-t-primary">AI Performance &amp; Cost</h2>
                <span className="text-[10px] text-t-subtle">
                  from daily rollups · {RANGE_LABEL[dateRange].toLowerCase()}
                </span>
              </div>
              <button
                onClick={refreshRollups}
                disabled={refreshing}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-raised text-[11px] text-t-subtle hover:text-t-primary transition-colors disabled:opacity-50"
              >
                <RefreshCw size={11} className={refreshing ? 'animate-spin' : ''} />
                {refreshing ? 'Recomputing…' : 'Recompute'}
              </button>
            </div>

            {metricsLoading ? (
              <div className="grid grid-cols-6 gap-4">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="space-y-2"><Skel h="h-3" w="w-20" /><Skel h="h-7" w="w-16" /></div>
                ))}
              </div>
            ) : !metrics ? (
              <p className="text-[12px] text-t-subtle py-3">Could not load metrics for this period.</p>
            ) : !hasRollup ? (
              /* Honest empty state. The old panel rendered this exact case as
                 0 emails / 0% / 0.0s / $0.000, which reads as measured fact. */
              <div className="py-3">
                <p className="text-[12px] text-t-muted">
                  No daily rollups recorded for {RANGE_LABEL[dateRange].toLowerCase()}.
                </p>
                <p className="text-[11px] text-t-subtle mt-1">
                  These figures come from <span className="font-mono">tenant_metrics_daily</span>, written by the nightly
                  rollup job. Recompute to build them for this period.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-6 gap-4">
                  {[
                    {
                      label: 'Emails Processed',
                      value: metrics.emails.total_processed.toLocaleString(),
                      color: 'text-cyan', icon: <Mail size={11} className="text-cyan" />,
                    },
                    {
                      label: 'Auto-Reply Rate',
                      value: `${Math.round(metrics.emails.auto_reply_rate * 100)}%`,
                      color: 'text-ai', icon: <Bot size={11} className="text-ai" />,
                    },
                    {
                      // 0 ms is not a latency anyone measured — show a dash.
                      label: 'Median Latency',
                      value: metrics.performance.median_reply_latency_ms > 0
                        ? `${(metrics.performance.median_reply_latency_ms / 1000).toFixed(1)}s`
                        : '—',
                      color: 'text-t-primary', icon: <Clock size={11} className="text-t-subtle" />,
                    },
                    {
                      label: 'Hours Saved',
                      value: `${metrics.roi.hours_saved.toFixed(1)}h`,
                      color: 'text-available', icon: <TrendingUp size={11} className="text-available" />,
                    },
                    {
                      label: 'Loads from AI',
                      value: metrics.loads.booked_from_ai.toLocaleString(),
                      color: 'text-t-primary', icon: <Package size={11} className="text-t-subtle" />,
                    },
                    {
                      // Untracked spend must not render as a measured $0.000.
                      label: 'Cost / Email',
                      value: metrics.cost.total_cogs_usd > 0
                        ? `$${metrics.cost.cost_per_email_usd.toFixed(3)}`
                        : '—',
                      color: 'text-warning', icon: <DollarSign size={11} className="text-warning" />,
                    },
                  ].map(m => (
                    <div key={m.label} className="bg-raised border border-border/60 rounded-lg px-4 py-3">
                      <div className="flex items-center gap-1.5 mb-1.5">
                        {m.icon}
                        <p className="text-[10px] font-bold uppercase tracking-widest text-t-subtle">{m.label}</p>
                      </div>
                      <p className={cn('text-2xl font-bold font-mono leading-none tabular-nums', m.color)}>{m.value}</p>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-12 gap-4">
                  {/* Approval outcomes */}
                  <div className="col-span-8 bg-raised border border-border/60 rounded-lg px-4 py-3">
                    <div className="flex items-baseline justify-between mb-2.5">
                      <p className="text-[10px] font-bold uppercase tracking-widest text-t-subtle">Approval Outcomes</p>
                      <p className="text-[10px] text-t-subtle font-mono tabular-nums">
                        {metrics.approvals.total_drafts.toLocaleString()} drafts
                      </p>
                    </div>
                    {(() => {
                      const { approved, edited, rejected } = metrics.approvals
                      const total = approved + edited + rejected
                      if (total === 0) {
                        return <p className="text-[12px] text-t-subtle italic">No drafts reviewed in this period.</p>
                      }
                      const rows = [
                        { label: 'Approved', value: approved, color: tone.success },
                        { label: 'Edited',   value: edited,   color: tone.warning },
                        { label: 'Rejected', value: rejected, color: tone.error },
                      ]
                      return (
                        <>
                          {/* One stacked bar reads faster than three separate meters */}
                          <div className="flex h-2 rounded-full overflow-hidden mb-3">
                            {rows.map(r => (
                              <div key={r.label} style={{ width: `${(r.value / total) * 100}%`, background: r.color }} />
                            ))}
                          </div>
                          <div className="flex items-center gap-6 flex-wrap">
                            {rows.map(r => (
                              <div key={r.label} className="flex items-baseline gap-1.5">
                                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: r.color }} />
                                <span className="text-[11px] text-t-subtle">{r.label}</span>
                                <span className="text-[13px] font-bold font-mono tabular-nums" style={{ color: r.color }}>
                                  {r.value}
                                </span>
                                <span className="text-[10px] text-t-subtle">
                                  ({Math.round((r.value / total) * 100)}%)
                                </span>
                              </div>
                            ))}
                          </div>
                        </>
                      )
                    })()}
                  </div>

                  {/* Cost breakdown */}
                  <div className="col-span-4 bg-raised border border-border/60 rounded-lg px-4 py-3">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-t-subtle mb-2.5">Cost Breakdown</p>
                    {metrics.cost.total_cogs_usd > 0 ? (
                      <div className="space-y-2">
                        {[
                          { label: 'LLM',   value: metrics.cost.total_llm_cost_usd, color: tone.accent },
                          { label: 'SMS',   value: metrics.cost.total_sms_cost_usd, color: tone.accent },
                          { label: 'Total', value: metrics.cost.total_cogs_usd,     color: tone.warning },
                        ].map(c => (
                          <div key={c.label} className="flex items-center justify-between text-[12px]">
                            <span className="text-t-subtle flex items-center gap-1.5">
                              <span className="w-1.5 h-1.5 rounded-full" style={{ background: c.color }} />
                              {c.label}
                            </span>
                            <span className="font-mono text-t-muted tabular-nums">${c.value.toFixed(2)}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-t-subtle italic leading-relaxed">
                        No per-call spend recorded in this period.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* ── Fleet & revenue ── */}
          <Section onClick={() => setDrill('drivers')} className="col-span-4 flex flex-col">
            <PanelHead icon={<Users size={13} className="text-cyan" />} title="Driver Utilization" />
            <div className="flex-1 space-y-3">
              {a ? (
                a.drivers.length > 0 ? a.drivers.slice(0, 8).map(d => {
                  const isOn = d.status === 'on_load'
                  const color = isOn ? tone.info : d.status === 'available' ? tone.success : tone.faint
                  const pct   = isOn ? 100 : d.status === 'available' ? 60 : 0
                  return (
                    <div key={d.id}>
                      <div className="flex justify-between text-[12px] mb-1.5">
                        <span className="text-t-muted truncate">{d.full_name}</span>
                        <span className="font-medium shrink-0 ml-2" style={{ color }}>
                          {isOn ? 'On Load' : d.status === 'available' ? 'Available' : 'Off Duty'}
                        </span>
                      </div>
                      <MiniBar value={pct} max={100} color={color} />
                    </div>
                  )
                }) : <p className="text-[12px] text-t-subtle italic">No drivers found</p>
              ) : Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="space-y-1.5"><Skel h="h-3" w="w-28" /><Skel h="h-1.5" /></div>
              ))}
            </div>
            <p className="text-[10px] text-t-subtle mt-4 pt-3 border-t border-border/60 shrink-0">
              {a
                ? `${onLoad} of ${a.drivers.length} on load${a.drivers.length > 8 ? ' · open for the full list' : ''}`
                : 'Loading…'}
            </p>
          </Section>

          <Section onClick={() => setDrill('lanes')} className="col-span-4 flex flex-col">
            <PanelHead icon={<Route size={13} className="text-available" />} title="Revenue by Lane" />
            <div className="flex-1 space-y-3">
              {a ? (
                a.laneRevenue.length > 0 ? a.laneRevenue.map((lane, i) => {
                  const colors = [tone.success, tone.info, tone.accent, tone.accent, tone.warning, tone.faint]
                  const color = colors[i % colors.length]
                  const maxRev = a.laneRevenue[0]?.revenue ?? 1
                  return (
                    <div key={lane.lane}>
                      <div className="flex justify-between text-[12px] mb-1.5 gap-2">
                        <span className="text-t-muted text-[11px] truncate">{lane.lane}</span>
                        <span className="font-mono shrink-0 tabular-nums" style={{ color }}>
                          ${lane.revenue.toLocaleString()}
                        </span>
                      </div>
                      <MiniBar value={lane.revenue} max={maxRev} color={color} />
                    </div>
                  )
                }) : <p className="text-[12px] text-t-subtle italic">No load data yet</p>
              ) : Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="space-y-1.5"><Skel h="h-3" w="w-24" /><Skel h="h-1.5" /></div>
              ))}
            </div>
            <p className="text-[10px] text-t-subtle mt-4 pt-3 border-t border-border/60 shrink-0">
              {a ? `Est. from ${a.loads.filter(l => l.rate).length} confirmed rates` : 'Loading…'}
            </p>
          </Section>

          <Section onClick={() => setDrill('loads')} className="col-span-4 flex flex-col">
            <PanelHead icon={<Package size={13} className="text-t-subtle" />} title="Load Summary" />
            <div className="flex-1">
              {a ? [
                { label: 'Total loads',        value: a.loads.length,                                                             color: 'text-t-primary' },
                { label: 'In transit',         value: a.loads.filter(l => l.status === 'in_transit').length,                      color: 'text-on-load'   },
                { label: 'At pickup/delivery', value: a.loads.filter(l => ['at_pickup','at_delivery'].includes(l.status)).length,  color: 'text-warning' },
                { label: 'Dispatched',         value: a.loads.filter(l => l.status === 'dispatched').length,                      color: 'text-cyan'      },
                { label: 'Offered/Booked',     value: a.loads.filter(l => ['offered','booked'].includes(l.status)).length,         color: 'text-ai'        },
                { label: 'Delivered',          value: a.loads.filter(l => l.status === 'delivered').length,                       color: 'text-t-subtle'  },
              ].map(r => (
                <div key={r.label} className="flex items-center justify-between py-2.5 border-b border-border/40 last:border-0">
                  <span className="text-[12px] text-t-subtle">{r.label}</span>
                  <span className={cn('text-[14px] font-bold font-mono tabular-nums', r.color)}>{r.value}</span>
                </div>
              )) : Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="flex justify-between py-2.5 border-b border-border/40 last:border-0">
                  <Skel h="h-3" w="w-28" /><Skel h="h-4" w="w-8" />
                </div>
              ))}
            </div>
          </Section>
        </div>
      </div>

      {/* ── Drill-down slide-out ── */}
      {a && drill && DRILL_PANELS[drill] && (
        <SlideOut
          open={drill !== null}
          onClose={() => setDrill(null)}
          title={DRILL_PANELS[drill].title}
          subtitle={DRILL_PANELS[drill].subtitle}
          width="w-[480px]"
        >
          {DRILL_PANELS[drill].content}
        </SlideOut>
      )}
    </div>
  )
}
