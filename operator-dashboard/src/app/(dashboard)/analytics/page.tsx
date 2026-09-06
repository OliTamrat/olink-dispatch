'use client'

import { useEffect, useState } from 'react'
import { Bot, TrendingUp, Mail, Truck, DollarSign, ChevronRight, BarChart2, Route, Users, Package, Clock, Zap } from 'lucide-react'
import { cn } from '@/lib/utils'
import DataTable from '@/components/DataTable'
import SlideOut from '@/components/SlideOut'
import { api, type ApiDriver, type ApiLoad, type Thread, type MetricsSummary } from '@/lib/api'

// ── Types ─────────────────────────────────────────────────────────────────────

interface DayVolume { day: string; dayFull: string; total: number; auto: number }
interface IntentRow  { label: string; count: number; color: string; autoRate: number }
interface LaneRow    { lane: string; loads: number; revenue: number }

interface Analytics {
  totalEmails: number
  autoReplied: number
  pending: number
  avgConfidence: number
  weeklyVolume: DayVolume[]
  intents: IntentRow[]
  drivers: ApiDriver[]
  loads: ApiLoad[]
  laneRevenue: LaneRow[]
  estRevenue: number
  threads: Thread[]
}

type DrillKey = 'emails' | 'auto_reply' | 'revenue' | 'loads' | 'intent' | 'ai_pipeline' | 'drivers' | 'lanes'

const INTENT_META: Record<string, { label: string; color: string }> = {
  load_offer:       { label: 'Load Offers',   color: '#3B82F6' },
  info_request:     { label: 'Info Requests', color: '#8B5CF6' },
  check_call:       { label: 'Check Calls',   color: '#06B6D4' },
  document_request: { label: 'Doc Requests',  color: '#F59E0B' },
  rate_confirm:     { label: 'Rate Confirms', color: '#10B981' },
  other:            { label: 'Other',         color: '#52525b' },
}

// ── SVG helpers ───────────────────────────────────────────────────────────────

function Donut({ pct, color, size = 80, label }: { pct: number; color: string; size?: number; label?: string }) {
  const r = (size - 10) / 2
  const circ = 2 * Math.PI * r
  const dash = Math.min(pct / 100, 1) * circ
  return (
    <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#27272a" strokeWidth={7} />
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

function SvgBarChart({ data, height = 100 }: { data: { auto: number; total: number }[]; height?: number }) {
  const maxVal = Math.max(...data.map(d => d.total), 1)
  const n = data.length
  const W = 100 / n
  return (
    <svg width="100%" height={height} viewBox={`0 0 ${n * 20} ${height}`} preserveAspectRatio="none">
      {data.map((d, i) => {
        const barH = (d.total / maxVal) * (height - 4)
        const autoH = (d.auto / maxVal) * (height - 4)
        return (
          <g key={i}>
            <rect x={i * 20 + 2} y={height - barH} width={16} height={barH - autoH}
              fill="#3f3f46" rx="2" />
            <rect x={i * 20 + 2} y={height - autoH} width={16} height={autoH}
              fill="#8B5CF6" fillOpacity="0.85" rx="2" />
          </g>
        )
      })}
    </svg>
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

function buildAnalytics(threads: Thread[], loads: ApiLoad[], drivers: ApiDriver[]): Analytics {
  // Use UTC date strings (YYYY-MM-DD) to avoid timezone shifts
  const isoDay = (d: Date) => d.toISOString().slice(0, 10)
  const now = new Date()
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now)
    d.setUTCDate(d.getUTCDate() - (6 - i))
    return d
  })
  const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const DAY_FULL   = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

  const weeklyVolume: DayVolume[] = days.map(d => {
    const key = isoDay(d)
    const matching = threads.filter(t => t.created_at && isoDay(new Date(t.created_at)) === key)
    return {
      day: DAY_LABELS[new Date(key).getUTCDay()],
      dayFull: DAY_FULL[new Date(key).getUTCDay()],
      total: matching.length,
      auto: matching.filter(t => t.status === 'auto_replied').length,
    }
  })

  const autoReplied = threads.filter(t => t.status === 'auto_replied').length
  const pending     = threads.filter(t => t.status === 'awaiting_approval').length
  const avgConf     = threads.filter(t => t.confidence).reduce((s, t) => s + (t.confidence ?? 0), 0) /
                      (threads.filter(t => t.confidence).length || 1)

  // Intent counts
  const intentMap: Record<string, { count: number; auto: number }> = {}
  threads.forEach(t => {
    const key = t.intent ?? 'other'
    if (!intentMap[key]) intentMap[key] = { count: 0, auto: 0 }
    intentMap[key].count++
    if (t.status === 'auto_replied') intentMap[key].auto++
  })
  const intents: IntentRow[] = Object.entries(intentMap)
    .map(([key, v]) => ({
      label: INTENT_META[key]?.label ?? key,
      count: v.count,
      color: INTENT_META[key]?.color ?? '#52525b',
      autoRate: v.count > 0 ? Math.round((v.auto / v.count) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count)

  // Revenue & lanes
  const estRevenue = loads.reduce((s, l) => s + (l.rate ?? 0), 0)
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
    autoReplied,
    pending,
    avgConfidence: Math.round(avgConf * 100),
    weeklyVolume,
    intents,
    drivers,
    loads,
    laneRevenue,
    estRevenue,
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
          color="#8B5CF6" size={100} label={`${a.totalEmails}`} />
        <div className="flex-1 space-y-2 pt-1">
          <StatRow label="Total emails"     value={a.totalEmails} />
          <StatRow label="Auto-replied"     value={a.autoReplied} color="text-ai" />
          <StatRow label="Queued for review" value={a.pending}   color="text-amber-400" />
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
          <Donut pct={rate} color="#8B5CF6" size={110} label={`${rate}%`} />
          <p className="text-[10px] text-t-subtle">Auto-Reply Rate</p>
        </div>
        <div className="flex-1 space-y-4">
          <div>
            <p className="text-[10px] text-t-subtle mb-1">Avg classifier confidence</p>
            <p className="text-2xl font-bold font-mono text-available">{a.avgConfidence}%</p>
          </div>
          <div>
            <p className="text-[10px] text-t-subtle mb-1">Escalation rate</p>
            <p className="text-2xl font-bold font-mono text-amber-400">{escRate}%</p>
          </div>
        </div>
      </div>
      <div>
        <p className="text-[11px] font-bold uppercase tracking-widest text-t-subtle mb-3">Pipeline Breakdown</p>
        <div className="space-y-2">
          <StatRow label="Classified"     value={a.totalEmails} />
          <StatRow label="Auto-replied"   value={a.autoReplied}  color="text-ai" />
          <StatRow label="Sent to queue"  value={a.pending}      color="text-amber-400" />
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
              <MiniBar value={l.rate ?? 0} max={maxRate} color="#10B981" />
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
  const STATUS_C = { in_transit: '#3B82F6', at_pickup: '#F59E0B', dispatched: '#06B6D4', booked: '#8B5CF6', offered: '#52525b', delivered: '#10B981' }
  const STATUS_L = { in_transit: 'In Transit', at_pickup: 'At Pickup', dispatched: 'Dispatched', booked: 'Booked', offered: 'Offered', delivered: 'Delivered' }
  return (
    <div className="px-6 py-5 space-y-6">
      <div className="flex items-center gap-6">
        <Donut pct={a.loads.length > 0 ? (byStatus.delivered / a.loads.length) * 100 : 0}
          color="#10B981" size={100} label={`${a.loads.length}`} />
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
                <span className="text-[10px] font-bold uppercase" style={{ color: STATUS_C[l.status as keyof typeof STATUS_C] ?? '#71717a' }}>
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
          { label: 'Avg Confidence',    value: `${a.avgConfidence}%`, color: '#10B981', pct: a.avgConfidence },
          { label: 'Auto-Reply Rate',   value: `${autoRate}%`,       color: '#8B5CF6', pct: autoRate },
          { label: 'Escalation Rate',   value: `${escRate}%`,        color: '#F59E0B', pct: escRate },
          { label: 'Queue Pending',     value: `${a.pending}`,       color: '#06B6D4', pct: a.pending > 0 ? 100 : 0 },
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
          { label: 'Emails received',    value: a.totalEmails,   color: '#06B6D4', pct: 100 },
          { label: 'Successfully classified', value: a.totalEmails, color: '#8B5CF6', pct: 100 },
          { label: 'Auto-replied',       value: a.autoReplied,   color: '#10B981', pct: autoRate },
          { label: 'Sent to queue',      value: a.pending,       color: '#F59E0B', pct: escRate },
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
        <Donut pct={util} color="#3B82F6" size={100} label={`${util}%`} />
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
                  const color = onLoad ? '#3B82F6' : d.status === 'available' ? '#10B981' : '#71717A'
                  const label = onLoad ? 'On load' : d.status === 'available' ? 'Available' : 'Off duty'
                  return (
                    <span
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-medium"
                      style={{ background: `${color}1A`, color }}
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
            const colors = ['#10B981', '#3B82F6', '#8B5CF6', '#06B6D4', '#F59E0B', '#52525b']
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

export default function AnalyticsPage() {
  const [analytics, setAnalytics] = useState<Analytics | null>(null)
  const [drill, setDrill]         = useState<DrillKey | null>(null)
  const [metrics, setMetrics]     = useState<MetricsSummary | null>(null)
  const [dateRange, setDateRange] = useState<DateRange>('30')
  const [metricsLoading, setMetricsLoading] = useState(true)

  useEffect(() => {
    Promise.all([api.inbox(), api.loads(), api.drivers()])
      .then(([threads, loads, drivers]) => {
        setAnalytics(buildAnalytics(threads, loads, drivers))
      })
      .catch(() => {
        setAnalytics(buildAnalytics([], [], []))
      })
  }, [])

  useEffect(() => {
    setMetricsLoading(true)
    const endDate = new Date().toISOString().slice(0, 10)
    const startDate = new Date(Date.now() - parseInt(dateRange) * 86400000).toISOString().slice(0, 10)
    api.metrics.summary(startDate, endDate)
      .then(m => { setMetrics(m); setMetricsLoading(false) })
      .catch(() => { setMetrics(null); setMetricsLoading(false) })
  }, [dateRange])

  const a = analytics

  // Derived display values
  const autoRate   = a && a.totalEmails > 0 ? Math.round((a.autoReplied / a.totalEmails) * 100) : 0
  const onLoad     = a ? a.drivers.filter(d => d.status === 'on_load').length : 0
  const maxVol     = a ? Math.max(...a.weeklyVolume.map(d => d.total), 1) : 1
  const maxIntent  = a ? Math.max(...a.intents.map(i => i.count), 1) : 1

  const DRILL_PANELS: Record<DrillKey, { title: string; subtitle: string; content: React.ReactNode }> = a ? {
    emails:      { title: 'Email Volume',        subtitle: 'Last 7 days · all intents',         content: <DrillEmails a={a} /> },
    auto_reply:  { title: 'AI Auto-Reply',       subtitle: 'Pipeline performance breakdown',    content: <DrillAutoReply a={a} /> },
    revenue:     { title: 'Revenue (Est.)',       subtitle: 'Confirmed rates from active loads', content: <DrillRevenue a={a} /> },
    loads:       { title: 'Active Loads',         subtitle: 'All loads by status',              content: <DrillLoads a={a} /> },
    intent:      { title: 'Intent Breakdown',     subtitle: 'Email classification distribution', content: <DrillIntent a={a} /> },
    ai_pipeline: { title: 'AI Pipeline',          subtitle: 'Classifier + agent performance',   content: <DrillAIPipeline a={a} /> },
    drivers:     { title: 'Driver Utilization',   subtitle: 'Fleet status overview',            content: <DrillDrivers a={a} /> },
    lanes:       { title: 'Revenue by Lane',      subtitle: 'Estimated from confirmed rates',   content: <DrillLanes a={a} /> },
  } : {} as never

  function Skel({ w = 'w-full', h = 'h-4' }: { w?: string; h?: string }) {
    return <div className={cn('bg-raised rounded animate-pulse', w, h)} />
  }

  return (
    <div className="h-[calc(100vh-48px)] overflow-y-auto">
      <div className="p-6 space-y-4 max-w-screen-2xl">

        {/* ── ROI Metrics ── */}
        <div className="bg-card border border-border rounded-lg p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Zap size={15} className="text-ai" />
              <h2 className="text-[13px] font-semibold text-t-primary">AI ROI Metrics</h2>
            </div>
            <div className="flex items-center gap-1 bg-raised rounded-lg p-0.5">
              {(['7', '30', '90'] as DateRange[]).map(d => (
                <button
                  key={d}
                  onClick={() => setDateRange(d)}
                  className={cn(
                    'px-3 py-1 rounded-md text-[11px] font-medium transition-colors',
                    dateRange === d
                      ? 'bg-cyan text-black'
                      : 'text-t-subtle hover:text-t-primary'
                  )}
                >
                  {d}d
                </button>
              ))}
            </div>
          </div>

          {metricsLoading ? (
            <div className="grid grid-cols-5 gap-4">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="space-y-2">
                  <div className="h-3 bg-raised rounded animate-pulse w-20" />
                  <div className="h-7 bg-raised rounded animate-pulse w-16" />
                </div>
              ))}
            </div>
          ) : metrics ? (
            <div className="space-y-4">
              {/* Top row: key metrics */}
              <div className="grid grid-cols-5 gap-4">
                {[
                  { label: 'Emails Processed', value: metrics.emails_processed ?? 0, fmt: (v: number) => v.toLocaleString(), color: 'text-cyan', icon: <Mail size={11} className="text-cyan" /> },
                  { label: 'Auto-Reply Rate', value: metrics.auto_reply_rate ?? 0, fmt: (v: number) => `${Math.round(v * 100)}%`, color: 'text-ai', icon: <Bot size={11} className="text-ai" /> },
                  { label: 'Median Latency', value: metrics.median_latency_ms ?? 0, fmt: (v: number) => `${(v / 1000).toFixed(1)}s`, color: 'text-t-primary', icon: <Clock size={11} className="text-t-subtle" /> },
                  { label: 'Hours Saved', value: metrics.hours_saved ?? 0, fmt: (v: number) => `${v.toFixed(1)}h`, color: 'text-available', icon: <TrendingUp size={11} className="text-available" /> },
                  { label: 'Cost per Email', value: metrics.cost_per_email_usd ?? 0, fmt: (v: number) => `$${v.toFixed(3)}`, color: 'text-amber-400', icon: <DollarSign size={11} className="text-amber-400" /> },
                ].map(m => (
                  <div key={m.label} className="bg-raised border border-border/60 rounded-lg px-4 py-3">
                    <div className="flex items-center gap-1.5 mb-1">
                      {m.icon}
                      <p className="text-[10px] font-bold uppercase tracking-widest text-t-subtle">{m.label}</p>
                    </div>
                    <p className={cn('text-2xl font-bold font-mono leading-none', m.color)}>{m.fmt(m.value)}</p>
                  </div>
                ))}
              </div>

              {/* Bottom row: cost breakdown + approval stats */}
              <div className="grid grid-cols-2 gap-4">
                {/* Cost breakdown */}
                <div className="bg-raised border border-border/60 rounded-lg px-4 py-3">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-t-subtle mb-2">Cost Breakdown</p>
                  <div className="space-y-2">
                    {[
                      { label: 'LLM Cost', value: `$${(metrics.llm_cost_usd ?? 0).toFixed(2)}`, color: '#8B5CF6' },
                      { label: 'SMS Cost', value: `$${(metrics.sms_cost_usd ?? 0).toFixed(2)}`, color: '#06B6D4' },
                      { label: 'Total COGS', value: `$${(metrics.total_cogs_usd ?? 0).toFixed(2)}`, color: '#F59E0B' },
                    ].map(c => (
                      <div key={c.label} className="flex items-center justify-between text-[12px]">
                        <span className="text-t-subtle flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full" style={{ background: c.color }} />
                          {c.label}
                        </span>
                        <span className="font-mono text-t-muted">{c.value}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Approval stats */}
                <div className="bg-raised border border-border/60 rounded-lg px-4 py-3">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-t-subtle mb-2">Approval Outcomes</p>
                  <div className="flex items-center gap-4">
                    {[
                      { label: 'Approved', value: metrics.approved_count ?? 0, color: '#10B981' },
                      { label: 'Edited', value: metrics.edited_count ?? 0, color: '#F59E0B' },
                      { label: 'Rejected', value: metrics.rejected_count ?? 0, color: '#EF4444' },
                    ].map(s => {
                      const total = (metrics.approved_count ?? 0) + (metrics.edited_count ?? 0) + (metrics.rejected_count ?? 0)
                      const pct = total > 0 ? Math.round((s.value / total) * 100) : 0
                      return (
                        <div key={s.label} className="flex-1 text-center">
                          <p className="text-xl font-bold font-mono" style={{ color: s.color }}>{s.value}</p>
                          <p className="text-[10px] text-t-subtle">{s.label}</p>
                          <div className="h-1 bg-bg rounded-full mt-1.5 overflow-hidden">
                            <div className="h-full rounded-full" style={{ width: `${pct}%`, background: s.color }} />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="text-center py-4">
              <p className="text-[12px] text-t-subtle">Metrics not available. The API may not be returning data yet.</p>
            </div>
          )}
        </div>

        {/* ── KPI Row ── */}
        <div className="grid grid-cols-4 gap-4">
          {[
            {
              key: 'emails' as DrillKey,
              icon: <Mail size={11} className="text-t-subtle" />,
              label: 'EMAILS THIS WEEK',
              value: a ? a.totalEmails : null,
              sub: 'Across all intents',
              delta: null,
              up: true,
              color: 'text-cyan',
            },
            {
              key: 'auto_reply' as DrillKey,
              icon: <Bot size={11} className="text-ai" />,
              label: 'AI AUTO-REPLIED',
              value: a ? `${autoRate}%` : null,
              sub: a ? `${a.autoReplied} of ${a.totalEmails} handled` : '',
              delta: null,
              up: true,
              color: 'text-ai',
            },
            {
              key: 'loads' as DrillKey,
              icon: <Truck size={11} className="text-cyan" />,
              label: 'ACTIVE LOADS',
              value: a ? a.loads.length : null,
              sub: a ? `${onLoad} in transit` : '',
              delta: null,
              up: true,
              color: 'text-cyan',
            },
            {
              key: 'revenue' as DrillKey,
              icon: <DollarSign size={11} className="text-available" />,
              label: 'REVENUE (EST.)',
              value: a ? `$${a.estRevenue.toLocaleString('en-US', { maximumFractionDigits: 0 })}` : null,
              sub: 'Active loads with confirmed rates',
              delta: null,
              up: true,
              color: 'text-available',
            },
          ].map(kpi => (
            <div
              key={kpi.key}
              onClick={() => setDrill(kpi.key)}
              className="bg-card border border-border rounded-lg px-5 py-4 flex flex-col gap-1 cursor-pointer hover:border-border/70 hover:bg-card/80 transition-colors group relative"
            >
              <div className="flex items-center gap-1.5">
                {kpi.icon}
                <p className="text-[10px] font-bold uppercase tracking-widest text-t-subtle">{kpi.label}</p>
              </div>
              {kpi.value !== null ? (
                <p className={cn('text-3xl font-bold font-mono leading-none mt-2', kpi.color)}>{kpi.value}</p>
              ) : (
                <Skel h="h-9 mt-2" />
              )}
              {kpi.sub && <p className="text-[11px] text-t-subtle mt-1">{kpi.sub}</p>}
              <div className="absolute top-3 right-3 opacity-0 group-hover:opacity-100 transition-opacity">
                <ChevronRight size={13} className="text-t-subtle" />
              </div>
            </div>
          ))}
        </div>

        {/* ── Row 2: Volume chart | Intent | AI Pipeline ── */}
        <div className="grid grid-cols-[1fr_260px_300px] gap-4 items-stretch">

          {/* Volume bar chart */}
          <Section onClick={() => setDrill('emails')} className="flex flex-col">
            <p className="text-[12px] font-semibold text-t-primary mb-4 flex items-center gap-2 shrink-0">
              <Mail size={13} className="text-t-subtle" /> Email Volume — Last 7 Days
            </p>
            <div className="flex-1 flex flex-col justify-between min-h-0">
              {a ? (
                <>
                  <div className="flex items-end gap-2" style={{ height: '100px' }}>
                    {a.weeklyVolume.map(w => {
                      const totalH = maxVol > 0 ? (w.total / maxVol) * 96 : 0
                      const autoH  = maxVol > 0 ? (w.auto  / maxVol) * 96 : 0
                      return (
                        <div key={w.day} className="flex-1 flex flex-col items-center gap-1">
                          <div className="w-full flex flex-col justify-end" style={{ height: '96px' }}>
                            <div className="w-full rounded-t-sm bg-[#3f3f46] transition-all"
                              style={{ height: Math.max(totalH - autoH, 0) }} />
                            <div className="w-full bg-[#8B5CF6]/85 rounded-b-sm transition-all"
                              style={{ height: autoH }} />
                          </div>
                          <span className="text-[9px] text-t-subtle">{w.day}</span>
                        </div>
                      )
                    })}
                  </div>
                  <div className="flex items-center gap-4 pt-3 border-t border-border/60 mt-2 shrink-0">
                    <span className="flex items-center gap-1.5 text-[10px] text-t-subtle">
                      <span className="w-2.5 h-2.5 rounded-sm bg-[#8B5CF6]/85" /> AI Handled
                    </span>
                    <span className="flex items-center gap-1.5 text-[10px] text-t-subtle">
                      <span className="w-2.5 h-2.5 rounded-sm bg-[#3f3f46] border border-border" /> Queued
                    </span>
                    <span className="ml-auto text-[11px] font-mono text-t-subtle">
                      Total: <span className="text-t-muted">{a.totalEmails}</span>
                    </span>
                  </div>
                </>
              ) : (
                <div className="flex items-end gap-2 h-[100px]">
                  {Array.from({ length: 7 }).map((_, i) => (
                    <div key={i} className="flex-1 bg-raised rounded animate-pulse"
                      style={{ height: `${30 + Math.random() * 50}px` }} />
                  ))}
                </div>
              )}
            </div>
          </Section>

          {/* Intent breakdown */}
          <Section onClick={() => setDrill('intent')} className="flex flex-col">
            <p className="text-[12px] font-semibold text-t-primary mb-4 flex items-center gap-2 shrink-0">
              <BarChart2 size={13} className="text-ai" /> Intent Breakdown
            </p>
            <div className="flex-1 space-y-3 flex flex-col justify-between">
              {a ? (
                a.intents.length > 0 ? a.intents.map(int => (
                  <div key={int.label}>
                    <div className="flex justify-between text-[11px] mb-1.5">
                      <span className="text-t-muted">{int.label}</span>
                      <span className="font-mono text-t-subtle">{int.count}</span>
                    </div>
                    <MiniBar value={int.count} max={maxIntent} color={int.color} />
                  </div>
                )) : (
                  <p className="text-[12px] text-t-subtle italic">No emails classified yet</p>
                )
              ) : (
                Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="space-y-1.5">
                    <Skel h="h-3" w="w-full" />
                    <Skel h="h-1.5" w="w-full" />
                  </div>
                ))
              )}
            </div>
          </Section>

          {/* AI Pipeline */}
          <Section onClick={() => setDrill('ai_pipeline')} className="flex flex-col">
            <p className="text-[12px] font-semibold text-t-primary mb-4 flex items-center gap-2 shrink-0">
              <TrendingUp size={13} className="text-ai" /> AI Pipeline
            </p>
            <div className="flex-1 flex flex-col justify-between">
              <div className="grid grid-cols-2 gap-2.5">
                {a ? [
                  { label: 'Avg Confidence',  value: `${a.avgConfidence}%`, color: 'text-available' },
                  { label: 'Auto-Reply Rate',  value: `${autoRate}%`,       color: 'text-ai'        },
                  { label: 'Queued for Review',value: `${a.pending}`,        color: 'text-amber-400' },
                  { label: 'Intents Detected', value: `${a.intents.length}`, color: 'text-cyan'     },
                ].map(s => (
                  <div key={s.label} className="bg-raised border border-border/60 rounded-lg px-3 py-3">
                    <p className={cn('text-xl font-bold font-mono leading-none', s.color)}>{s.value}</p>
                    <p className="text-[10px] text-t-subtle mt-1.5 leading-tight">{s.label}</p>
                  </div>
                )) : Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="bg-raised border border-border/60 rounded-lg px-3 py-3 space-y-2">
                    <Skel h="h-6" w="w-14" />
                    <Skel h="h-3" w="w-20" />
                  </div>
                ))}
              </div>
              <div className="mt-4 pt-3 border-t border-border/60 space-y-1.5 shrink-0">
                {a ? [
                  { label: 'Emails classified', value: a.totalEmails,  color: '#06B6D4' },
                  { label: 'Auto-replied',       value: a.autoReplied, color: '#8B5CF6' },
                  { label: 'Sent to queue',      value: a.pending,     color: '#F59E0B' },
                ].map(r => (
                  <div key={r.label} className="flex items-center justify-between text-[11px]">
                    <span className="text-t-subtle flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: r.color }} />
                      {r.label}
                    </span>
                    <span className="font-mono text-t-muted">{r.value}</span>
                  </div>
                )) : Array.from({ length: 3 }).map((_, i) => <Skel key={i} h="h-3" />)}
              </div>
            </div>
          </Section>
        </div>

        {/* ── Row 3: Driver Utilization | Revenue by Lane | Load Summary ── */}
        <div className="grid grid-cols-3 gap-4 items-stretch">

          {/* Driver utilization */}
          <Section onClick={() => setDrill('drivers')} className="flex flex-col">
            <p className="text-[12px] font-semibold text-t-primary mb-4 flex items-center gap-2 shrink-0">
              <Users size={13} className="text-cyan" /> Driver Utilization
            </p>
            <div className="flex-1 space-y-3">
              {a ? (
                a.drivers.length > 0 ? a.drivers.map(d => {
                  const isOn = d.status === 'on_load'
                  const color = isOn ? '#3B82F6' : d.status === 'available' ? '#10B981' : '#52525b'
                  const pct   = isOn ? 100 : d.status === 'available' ? 60 : 0
                  return (
                    <div key={d.id}>
                      <div className="flex justify-between text-[12px] mb-1.5">
                        <span className="text-t-muted truncate">{d.full_name}</span>
                        <span className="font-bold shrink-0 ml-2" style={{ color }}>
                          {isOn ? 'On Load' : d.status === 'available' ? 'Available' : 'Off Duty'}
                        </span>
                      </div>
                      <MiniBar value={pct} max={100} color={color} />
                    </div>
                  )
                }) : <p className="text-[12px] text-t-subtle italic">No drivers found</p>
              ) : (
                Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="space-y-1.5">
                    <div className="flex justify-between"><Skel h="h-3" w="w-28" /><Skel h="h-3" w="w-12" /></div>
                    <Skel h="h-1.5" />
                  </div>
                ))
              )}
            </div>
            <p className="text-[10px] text-t-subtle mt-4 pt-3 border-t border-border/60 shrink-0">
              {a ? `${onLoad} of ${a.drivers.length} drivers on load` : 'Loading…'}
            </p>
          </Section>

          {/* Revenue by lane */}
          <Section onClick={() => setDrill('lanes')} className="flex flex-col">
            <p className="text-[12px] font-semibold text-t-primary mb-4 flex items-center gap-2 shrink-0">
              <Route size={13} className="text-available" /> Revenue by Lane
            </p>
            <div className="flex-1 space-y-3">
              {a ? (
                a.laneRevenue.length > 0 ? a.laneRevenue.map((lane, i) => {
                  const colors = ['#10B981', '#3B82F6', '#8B5CF6', '#06B6D4', '#F59E0B', '#52525b']
                  const color = colors[i % colors.length]
                  const maxRev = a.laneRevenue[0]?.revenue ?? 1
                  return (
                    <div key={lane.lane}>
                      <div className="flex justify-between text-[12px] mb-1.5">
                        <span className="text-t-muted font-mono text-[11px]">{lane.lane}</span>
                        <span className="font-mono shrink-0 ml-2" style={{ color }}>${lane.revenue.toLocaleString()}</span>
                      </div>
                      <MiniBar value={lane.revenue} max={maxRev} color={color} />
                    </div>
                  )
                }) : <p className="text-[12px] text-t-subtle italic">No load data yet</p>
              ) : (
                Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="space-y-1.5">
                    <div className="flex justify-between"><Skel h="h-3" w="w-24" /><Skel h="h-3" w="w-16" /></div>
                    <Skel h="h-1.5" />
                  </div>
                ))
              )}
            </div>
            <p className="text-[10px] text-t-subtle mt-4 pt-3 border-t border-border/60 shrink-0">
              {a ? `Est. from ${a.loads.filter(l => l.rate).length} confirmed rates` : 'Loading…'}
            </p>
          </Section>

          {/* Load summary */}
          <Section onClick={() => setDrill('loads')} className="flex flex-col">
            <p className="text-[12px] font-semibold text-t-primary mb-4 flex items-center gap-2 shrink-0">
              <Package size={13} className="text-t-subtle" /> Load Summary
            </p>
            <div className="flex-1 space-y-0">
              {a ? [
                { label: 'Total loads',       value: a.loads.length,                                                 color: 'text-t-primary' },
                { label: 'In transit',         value: a.loads.filter(l => l.status === 'in_transit').length,          color: 'text-on-load'   },
                { label: 'At pickup/delivery', value: a.loads.filter(l => ['at_pickup','at_delivery'].includes(l.status)).length, color: 'text-amber-400' },
                { label: 'Dispatched',         value: a.loads.filter(l => l.status === 'dispatched').length,          color: 'text-cyan'      },
                { label: 'Offered/Booked',     value: a.loads.filter(l => ['offered','booked'].includes(l.status)).length, color: 'text-ai' },
                { label: 'Delivered',          value: a.loads.filter(l => l.status === 'delivered').length,           color: 'text-t-subtle'  },
              ].map(r => (
                <div key={r.label} className="flex items-center justify-between py-2.5 border-b border-border/40 last:border-0">
                  <span className="text-[12px] text-t-subtle">{r.label}</span>
                  <span className={cn('text-[14px] font-bold font-mono', r.color)}>{r.value}</span>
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
