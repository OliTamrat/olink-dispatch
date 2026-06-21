'use client'

import { useEffect, useState } from 'react'
import { Truck, MapPin, Clock, Phone, Signal, Search, Mail, AlertTriangle, Send, Zap } from 'lucide-react'
import { cn } from '@/lib/utils'
import SlideOut from '@/components/SlideOut'
import { api, type ApiDriver } from '@/lib/api'

// ── Types ─────────────────────────────────────────────────────────────────────

type DriverStatus = 'on-load' | 'available' | 'idle' | 'off-duty'

interface Driver {
  id: string
  name: string
  initials: string
  phone: string
  email: string
  city: string
  state: string
  status: DriverStatus
  load: string | null
  loadRoute: string | null
  eta: string | null
  lastPing: string
  rawLastPing: string | null
  loadStatus: string | null
  miles: number
  color: string
  cdl: string
  equipment: string[]
  joinDate: string
  thisWeek: { loads: number; miles: number; revenue: string }
  recentActivity: { time: string; text: string; type: 'load' | 'ping' | 'message' | 'alert' }[]
}

const STATUS_META: Record<DriverStatus, { label: string; color: string }> = {
  'on-load':  { label: 'On Load',   color: '#3B82F6' },
  available:  { label: 'Available', color: '#10B981' },
  idle:       { label: 'Idle',      color: '#F59E0B' },
  'off-duty': { label: 'Off Duty',  color: '#52525b' },
}

function toStatus(s: string): DriverStatus {
  if (s === 'on_load')   return 'on-load'
  if (s === 'off_duty')  return 'off-duty'
  if (s === 'available') return 'available'
  return 'idle'
}

function apiToDriver(d: ApiDriver): Driver {
  const status = toStatus(d.status)
  const color = { 'on-load': '#3B82F6', available: '#10B981', idle: '#F59E0B', 'off-duty': '#52525b' }[status]
  const initials = d.full_name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()
  return {
    id: d.id, name: d.full_name, initials,
    phone: d.phone, email: d.email ?? '',
    city: '—', state: '', status,
    load: null, loadRoute: null, eta: null,
    lastPing: 'Unknown',
    rawLastPing: d.last_ping ?? null,
    loadStatus: d.load_status ?? null,
    miles: 0, color, cdl: '—', equipment: ['Dry Van'], joinDate: '—',
    thisWeek: { loads: 0, miles: 0, revenue: '$0' },
    recentActivity: [],
  }
}

// ── Shared visual components ──────────────────────────────────────────────────

/** Deterministic sparkline values seeded from driver ID — consistent across renders */
function seededSpark(id: string, n = 7): number[] {
  const h = id.split('').reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) | 0, 0x811c9dc5)
  return Array.from({ length: n }, (_, i) => ((Math.imul(h ^ (i + 1), 0x9e3779b9) >>> 0) % 100) / 100)
}

function SparkBars({ values, color, h = 20 }: { values: number[]; color: string; h?: number }) {
  const max = Math.max(...values, 0.01)
  const w = 4, gap = 2, totalW = values.length * (w + gap) - gap
  return (
    <svg width={totalW} height={h} aria-hidden>
      {values.map((v, i) => {
        const bh = Math.max(3, (v / max) * h)
        return <rect key={i} x={i * (w + gap)} y={h - bh} width={w} height={bh} rx={1.5}
          fill={color} opacity={0.25 + 0.75 * (v / max)} />
      })}
    </svg>
  )
}

function PingFreshness({ iso }: { iso: string | null }) {
  if (!iso) return <span className="text-[10px] font-mono text-t-subtle opacity-40">—</span>
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000)
  const label = mins < 1 ? 'now' : mins < 60 ? `${mins}m` : `${Math.floor(mins / 60)}h`
  const color = mins < 5 ? '#10B981' : mins < 30 ? '#F59E0B' : '#EF4444'
  const pct = Math.max(5, 100 - Math.min(100, mins * 3))
  return (
    <div className="flex items-center gap-1.5">
      <div className="relative w-10 h-1.5 bg-raised rounded-full overflow-hidden">
        <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${pct}%`, background: color }} />
      </div>
      <span className="text-[10px] font-mono" style={{ color }}>{label}</span>
    </div>
  )
}

const LOAD_STEPS = ['empty', 'at_pickup', 'loaded', 'at_delivery'] as const
const LOAD_COLORS: Record<string, string> = { empty: '#52525b', at_pickup: '#F59E0B', loaded: '#3B82F6', at_delivery: '#10B981' }

function LoadPipeline({ status }: { status: string | null }) {
  const idx = status ? LOAD_STEPS.indexOf(status as typeof LOAD_STEPS[number]) : 0
  return (
    <div className="flex items-center w-full">
      {LOAD_STEPS.map((s, i) => (
        <div key={s} className={cn('flex items-center', i < LOAD_STEPS.length - 1 && 'flex-1')}>
          <div className="rounded-full flex-shrink-0 transition-all duration-500" style={{
            width: i === idx ? 10 : 6, height: i === idx ? 10 : 6,
            background: i <= idx ? LOAD_COLORS[s] : '#27272a',
            boxShadow: i === idx ? `0 0 0 3px ${LOAD_COLORS[s]}35` : 'none',
          }} />
          {i < LOAD_STEPS.length - 1 && (
            <div className="flex-1 mx-0.5 transition-all duration-500"
              style={{ height: 2, borderRadius: 1, background: i < idx ? LOAD_COLORS[s] : '#27272a' }} />
          )}
        </div>
      ))}
    </div>
  )
}

function MiniRing({ pct, color, size = 36 }: { pct: number; color: string; size?: number }) {
  const r = (size - 5) / 2
  const circ = 2 * Math.PI * r
  const dash = Math.min(Math.max(pct, 0), 100) / 100 * circ
  return (
    <svg width={size} height={size} aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#27272a" strokeWidth={2.5} />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={2.5}
        strokeDasharray={`${dash} ${circ}`} strokeLinecap="round"
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: 'stroke-dasharray 0.8s ease' }} />
    </svg>
  )
}

function StatusBadge({ status }: { status: DriverStatus }) {
  const m = STATUS_META[status]
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full border shrink-0"
      style={{ color: m.color, borderColor: `${m.color}40`, background: `${m.color}10` }}>
      <span className="w-1.5 h-1.5 rounded-full" style={{ background: m.color }} />
      {m.label}
    </span>
  )
}

// ── Driver panel (slide-out) ───────────────────────────────────────────────────

function DriverPanel({ driver }: { driver: Driver }) {
  const [inviting, setInviting] = useState(false)
  const [inviteSent, setInviteSent] = useState(false)

  async function invite() {
    setInviting(true)
    try { await api.inviteDriver(driver.id); setInviteSent(true) }
    catch { alert('Failed to send invite — check Twilio config.') }
    finally { setInviting(false) }
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center gap-4">
        <div className="w-14 h-14 rounded-full border-2 flex items-center justify-center text-[15px] font-bold shrink-0"
          style={{ borderColor: driver.color, color: driver.color, background: '#09090b' }}>
          {driver.initials}
        </div>
        <div>
          <div className="flex items-center gap-2 mb-1">
            <StatusBadge status={driver.status} />
            <span className="text-[10px] font-mono text-t-subtle">{driver.id}</span>
          </div>
          <p className="text-[13px] text-t-subtle">{driver.cdl}</p>
        </div>
      </div>

      <div className="bg-raised rounded-lg divide-y divide-border/50">
        {[
          { icon: Phone,  label: 'Phone',    value: driver.phone },
          { icon: Mail,   label: 'Email',    value: driver.email },
          { icon: MapPin, label: 'Location', value: `${driver.city}, ${driver.state}` },
          { icon: Signal, label: 'Last Ping', value: driver.lastPing },
        ].map(row => (
          <div key={row.label} className="flex items-center gap-3 px-4 py-2.5">
            <row.icon size={12} className="text-t-subtle shrink-0" />
            <span className="text-[11px] text-t-subtle w-16 shrink-0">{row.label}</span>
            <span className="text-[12px] text-t-muted">{row.value}</span>
          </div>
        ))}
      </div>

      {driver.load && (
        <div className="bg-on-load/5 border border-on-load/20 rounded-lg p-4 space-y-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-t-subtle">Active Load</p>
          <p className="text-[15px] font-bold text-cyan">{driver.load}</p>
          <p className="text-[12px] text-t-muted">{driver.loadRoute}</p>
          {driver.eta && (
            <div className="flex items-center gap-1.5">
              <Clock size={11} className="text-t-subtle" />
              <span className="text-[12px] text-t-subtle">ETA:</span>
              <span className="text-[12px] font-semibold text-t-primary">{driver.eta}</span>
            </div>
          )}
          {driver.loadStatus && (
            <div>
              <p className="text-[9px] font-bold uppercase tracking-widest text-t-subtle mb-2">Progress</p>
              <LoadPipeline status={driver.loadStatus} />
            </div>
          )}
        </div>
      )}

      <div>
        <p className="text-[11px] font-bold uppercase tracking-wider text-t-subtle mb-3">This Week</p>
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: 'Loads',   value: driver.thisWeek.loads },
            { label: 'Miles',   value: driver.thisWeek.miles.toLocaleString() },
            { label: 'Revenue', value: driver.thisWeek.revenue },
          ].map(s => (
            <div key={s.label} className="bg-card border border-border rounded-md px-3 py-2.5 text-center">
              <p className="text-[18px] font-bold font-mono text-t-primary">{s.value}</p>
              <p className="text-[10px] text-t-subtle mt-0.5">{s.label}</p>
            </div>
          ))}
        </div>
      </div>

      <div>
        <div className="flex justify-between text-[11px] mb-1.5">
          <span className="text-t-subtle font-bold uppercase tracking-wider">YTD Miles</span>
          <span className="font-mono text-t-muted">{driver.miles.toLocaleString()} / 100,000</span>
        </div>
        <div className="h-2 bg-raised rounded-full overflow-hidden">
          <div className="h-full rounded-full" style={{ width: `${Math.min(100, (driver.miles / 100000) * 100)}%`, background: driver.color }} />
        </div>
      </div>

      <div>
        <p className="text-[11px] font-bold uppercase tracking-wider text-t-subtle mb-2">Equipment</p>
        <div className="flex gap-2 flex-wrap">
          {driver.equipment.map(e => (
            <span key={e} className="text-[11px] px-2.5 py-1 bg-raised border border-border rounded text-t-muted">{e}</span>
          ))}
        </div>
      </div>

      {driver.recentActivity.length > 0 && (
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-t-subtle mb-3">Recent Activity</p>
          <div className="space-y-3">
            {driver.recentActivity.map((a, i) => (
              <div key={i} className="flex items-start gap-3">
                <div className="w-5 h-5 rounded bg-raised border border-border flex items-center justify-center shrink-0 mt-0.5">
                  {a.type === 'load'    && <Truck         size={11} className="text-cyan"     />}
                  {a.type === 'ping'    && <Signal        size={11} className="text-t-subtle" />}
                  {a.type === 'message' && <Mail          size={11} className="text-ai"       />}
                  {a.type === 'alert'   && <AlertTriangle size={11} className="text-idle"     />}
                </div>
                <div className="min-w-0">
                  <p className="text-[12px] text-t-muted leading-relaxed">{a.text}</p>
                  <p className="text-[10px] text-t-subtle mt-0.5">{a.time}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex gap-2 pt-2 flex-wrap">
        <button className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2 bg-cyan text-black font-semibold rounded text-[12px] hover:bg-cyan-dim transition-colors">
          <Phone size={12} /> Call
        </button>
        <button className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2 border border-border text-t-muted hover:text-t-primary hover:bg-raised rounded text-[12px] transition-colors">
          <Mail size={12} /> Message
        </button>
        {driver.load && (
          <button className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2 border border-border text-t-muted hover:text-t-primary hover:bg-raised rounded text-[12px] transition-colors">
            <Truck size={12} /> View Load
          </button>
        )}
      </div>

      <button onClick={invite} disabled={inviting || inviteSent}
        className="w-full flex items-center justify-center gap-2 py-2.5 rounded border border-ai/30 bg-ai/5 text-ai text-[12px] font-semibold hover:bg-ai/10 transition-colors disabled:opacity-50">
        <Send size={12} />
        {inviteSent ? 'Invite sent!' : inviting ? 'Sending…' : 'Invite to Driver App'}
      </button>
    </div>
  )
}

// ── Page ─────────────────────────────────────────────────────────────────────

type StatusFilter = 'all' | DriverStatus

export default function DriversPage() {
  const [search,       setSearch]       = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [selected,     setSelected]     = useState<Driver | null>(null)
  const [drivers,      setDrivers]      = useState<Driver[]>([])

  useEffect(() => {
    api.drivers().then(data => setDrivers(data.map(apiToDriver))).catch(() => {})
  }, [])

  const filtered = drivers.filter(d => {
    const matchSearch = d.name.toLowerCase().includes(search.toLowerCase())
    const matchStatus = statusFilter === 'all' || d.status === statusFilter
    return matchSearch && matchStatus
  })

  const counts = {
    all:        drivers.length,
    'on-load':  drivers.filter(d => d.status === 'on-load').length,
    available:  drivers.filter(d => d.status === 'available').length,
    idle:       drivers.filter(d => d.status === 'idle').length,
    'off-duty': drivers.filter(d => d.status === 'off-duty').length,
  }

  const STATUS_FILTERS: { key: StatusFilter; label: string }[] = [
    { key: 'all',       label: 'All'       },
    { key: 'on-load',   label: 'On Load'   },
    { key: 'available', label: 'Available' },
    { key: 'idle',      label: 'Idle'      },
    { key: 'off-duty',  label: 'Off Duty'  },
  ]

  return (
    <>
      <div className="flex flex-col h-[calc(100vh-48px)]">
        {/* Toolbar */}
        <div className="flex items-center justify-between px-6 py-3 border-b border-border bg-surface shrink-0 gap-3">
          <div className="flex items-center gap-1">
            {STATUS_FILTERS.map(f => (
              <button key={f.key} onClick={() => setStatusFilter(f.key)}
                className={cn('px-3 py-1.5 rounded text-[12px] font-medium transition-all',
                  statusFilter === f.key ? 'bg-raised text-t-primary' : 'text-t-muted hover:text-t-primary hover:bg-raised')}>
                {f.label}
                <span className={cn('ml-1.5 text-[10px] font-mono', statusFilter === f.key ? 'text-cyan' : 'text-t-subtle')}>
                  {counts[f.key]}
                </span>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 bg-raised border border-border rounded px-3 py-1.5 w-52">
            <Search size={12} className="text-t-subtle shrink-0" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search drivers…"
              className="bg-transparent text-[12px] text-t-primary placeholder:text-t-subtle outline-none w-full" />
          </div>
        </div>

        {/* Stats strip — mini rings showing fleet composition */}
        <div className="grid grid-cols-4 divide-x divide-border border-b border-border bg-surface shrink-0">
          {[
            { label: 'Total Drivers', value: drivers.length,                     color: '#06B6D4', pct: 100 },
            { label: 'On Load',       value: counts['on-load'],                   color: '#3B82F6',
              pct: drivers.length > 0 ? (counts['on-load']  / drivers.length) * 100 : 0 },
            { label: 'Available',     value: counts['available'],                  color: '#10B981',
              pct: drivers.length > 0 ? (counts['available'] / drivers.length) * 100 : 0 },
            { label: 'Idle / Off',    value: counts['idle'] + counts['off-duty'], color: '#F59E0B',
              pct: drivers.length > 0 ? ((counts['idle'] + counts['off-duty']) / drivers.length) * 100 : 0 },
          ].map(s => (
            <div key={s.label} className="px-6 py-3 flex items-center gap-3">
              <MiniRing pct={s.pct} color={s.color} size={36} />
              <div>
                <p className="text-[20px] font-bold font-mono leading-none" style={{ color: s.color }}>{s.value}</p>
                <p className="text-[10px] text-t-subtle uppercase tracking-wider mt-1">{s.label}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Card grid */}
        <div className="flex-1 overflow-y-auto p-6">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-48 gap-3 text-t-subtle">
              <Truck size={28} className="opacity-30" />
              <p className="text-sm">No drivers match this filter</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filtered.map(d => {
                const spark = seededSpark(d.id)
                const isActive = d.status === 'on-load' || d.status === 'available'
                const isPingFresh = d.rawLastPing
                  ? (Date.now() - new Date(d.rawLastPing).getTime()) < 10 * 60_000
                  : false

                return (
                  <button key={d.id} onClick={() => setSelected(d)}
                    className="bg-card border border-border rounded-xl text-left cursor-pointer hover:shadow-xl hover:shadow-black/25 transition-all overflow-hidden hover:border-subtle group">

                    {/* Status accent line */}
                    <div className="h-[3px] w-full" style={{ background: d.color }} />

                    <div className="p-4 space-y-3">
                      {/* Header: avatar + name + status badge */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="relative shrink-0">
                            {isActive && isPingFresh && (
                              <div className="absolute inset-0 rounded-full"
                                style={{ background: d.color, animation: 'olinkPing 2s cubic-bezier(0,0,0.2,1) infinite' }} />
                            )}
                            <div className="w-11 h-11 rounded-full border-2 flex items-center justify-center text-[12px] font-bold relative"
                              style={{ borderColor: d.color, color: d.color, background: '#09090b' }}>
                              {d.initials}
                            </div>
                            {isActive && isPingFresh && (
                              <div className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-card flex items-center justify-center"
                                style={{ background: '#10B981' }}>
                                <Zap size={6} className="text-black" fill="black" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-[14px] font-semibold text-t-primary leading-tight truncate">{d.name}</p>
                            <p className="text-[10px] font-mono text-t-subtle mt-0.5">{d.cdl}</p>
                          </div>
                        </div>
                        <StatusBadge status={d.status} />
                      </div>

                      {/* Location + ping freshness bar */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <MapPin size={11} className="text-t-subtle shrink-0" />
                          <span className="text-[12px] text-t-muted truncate">{d.city}{d.state ? `, ${d.state}` : ''}</span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <Signal size={10} className="text-t-subtle" />
                          <PingFreshness iso={d.rawLastPing} />
                        </div>
                      </div>

                      {/* Load pipeline — on-load drivers only */}
                      {d.status === 'on-load' && (
                        <div className="bg-raised border border-border/60 rounded-lg px-3 py-2.5 space-y-2">
                          <div className="flex items-center justify-between">
                            {d.load && <span className="text-[11px] font-bold text-cyan">{d.load}</span>}
                            {d.eta && (
                              <div className="flex items-center gap-1">
                                <Clock size={9} className="text-t-subtle" />
                                <span className="text-[10px] font-mono text-t-subtle">ETA {d.eta}</span>
                              </div>
                            )}
                          </div>
                          {d.loadStatus && <LoadPipeline status={d.loadStatus} />}
                          {d.loadRoute && <p className="text-[10px] text-t-subtle truncate">{d.loadRoute}</p>}
                        </div>
                      )}

                      {/* Sparkbar trend + equipment chips */}
                      <div className="flex items-end justify-between pt-0.5">
                        <div>
                          <p className="text-[8px] font-bold uppercase tracking-widest text-t-subtle mb-1.5 opacity-60">7-day trend</p>
                          <SparkBars values={spark} color={d.color} h={20} />
                        </div>
                        <div className="flex gap-1 flex-wrap justify-end">
                          {d.equipment.slice(0, 2).map(e => (
                            <span key={e} className="text-[9px] px-1.5 py-0.5 bg-raised border border-border/70 rounded text-t-subtle">{e}</span>
                          ))}
                        </div>
                      </div>

                      {/* YTD miles bar */}
                      <div className="pt-2 border-t border-border/40">
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-[9px] text-t-subtle uppercase tracking-wider">YTD Miles</span>
                          <span className="text-[10px] font-mono text-t-subtle">{d.miles.toLocaleString()}</span>
                        </div>
                        <div className="h-1.5 bg-raised rounded-full overflow-hidden">
                          <div className="h-full rounded-full transition-all duration-700"
                            style={{ width: `${Math.min(100, (d.miles / 3500) * 100)}%`, background: d.color }} />
                        </div>
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </div>

      <SlideOut
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected?.name ?? ''}
        subtitle={selected ? `${selected.city}, ${selected.state} · ${selected.id}` : ''}
      >
        {selected && <DriverPanel driver={selected} />}
      </SlideOut>
    </>
  )
}
