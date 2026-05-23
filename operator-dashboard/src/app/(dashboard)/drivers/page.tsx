'use client'

import { useEffect, useState } from 'react'
import { Truck, MapPin, Clock, Phone, Signal, Search, Bot, Mail, CheckSquare, AlertTriangle, Send } from 'lucide-react'
import { cn } from '@/lib/utils'
import SlideOut from '@/components/SlideOut'
import { api, type ApiDriver } from '@/lib/api'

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
  miles: number
  color: string
  cdl: string
  equipment: string[]
  joinDate: string
  thisWeek: { loads: number; miles: number; revenue: string }
  recentActivity: { time: string; text: string; type: 'load' | 'ping' | 'message' | 'alert' }[]
}

const STATUS_META: Record<DriverStatus, { label: string; color: string }> = {
  'on-load':   { label: 'On Load',   color: '#3B82F6' },
  'available': { label: 'Available', color: '#10B981' },
  'idle':      { label: 'Idle',      color: '#F59E0B' },
  'off-duty':  { label: 'Off Duty',  color: '#52525b' },
}

// Maps API status strings (snake_case from DB) to the UI status type
function toStatus(s: string): DriverStatus {
  if (s === 'on_load')  return 'on-load'
  if (s === 'off_duty') return 'off-duty'
  if (s === 'available') return 'available'
  return 'idle'
}

function apiToDriver(d: ApiDriver): Driver {
  const status = toStatus(d.status)
  const color = { 'on-load': '#3B82F6', available: '#10B981', idle: '#F59E0B', 'off-duty': '#52525b' }[status]
  const initials = d.full_name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()
  return {
    id: d.id,
    name: d.full_name,
    initials,
    phone: d.phone,
    email: d.email ?? '',
    city: '—', state: '',
    status,
    load: null, loadRoute: null, eta: null,
    lastPing: 'Unknown',
    miles: 0,
    color,
    cdl: '—',
    equipment: ['Dry Van'],
    joinDate: '—',
    thisWeek: { loads: 0, miles: 0, revenue: '$0' },
    recentActivity: [],
  }
}

// Legacy fixture kept for reference — replaced by live API below
const _UNUSED_DRIVERS_FIXTURE: Driver[] = [
  {
    id: 'D001', name: 'Jose Martinez', initials: 'JM', phone: '+1 (214) 555-0143',
    email: 'jmartinez@nehimtrucking.com', city: 'Dallas', state: 'TX',
    status: 'on-load', load: 'L-84920', loadRoute: 'Dallas TX → Memphis TN', eta: '4h 12m',
    lastPing: '2m ago', miles: 1840, color: '#3B82F6',
    cdl: 'Class A · Hazmat endorsed', equipment: ['Dry Van', 'Reefer'],
    joinDate: 'Mar 2024',
    thisWeek: { loads: 3, miles: 1420, revenue: '$4,210' },
    recentActivity: [
      { time: '10:32 AM', text: 'Departed Dallas TX — en route Memphis TN', type: 'load' },
      { time: '09:15 AM', text: 'Loaded L-84920 at Coyote dock', type: 'load' },
      { time: '08:50 AM', text: 'Pinged GPS: Dallas TX', type: 'ping' },
      { time: 'Yesterday', text: 'Delivered L-84917 to Nashville TN', type: 'load' },
    ],
  },
  {
    id: 'D002', name: 'Roy Thompson', initials: 'RT', phone: '+1 (404) 555-0192',
    email: 'rthompson@nehimtrucking.com', city: 'Atlanta', state: 'GA',
    status: 'available', load: null, loadRoute: null, eta: null,
    lastPing: '5m ago', miles: 2210, color: '#10B981',
    cdl: 'Class A', equipment: ['Dry Van', 'Flatbed'],
    joinDate: 'Jan 2023',
    thisWeek: { loads: 2, miles: 980, revenue: '$2,870' },
    recentActivity: [
      { time: '11:04 AM', text: 'Available — awaiting load assignment', type: 'ping' },
      { time: '08:00 AM', text: 'Delivered L-84916 to Atlanta GA', type: 'load' },
      { time: 'Yesterday', text: 'Broker email: rate confirmation L-84916', type: 'message' },
    ],
  },
  {
    id: 'D003', name: 'Mike Nguyen', initials: 'MN', phone: '+1 (713) 555-0117',
    email: 'mnguyen@nehimtrucking.com', city: 'Houston', state: 'TX',
    status: 'idle', load: null, loadRoute: null, eta: null,
    lastPing: '2h ago', miles: 1560, color: '#F59E0B',
    cdl: 'Class A · Tanker endorsed', equipment: ['Dry Van', 'Tanker'],
    joinDate: 'Jun 2024',
    thisWeek: { loads: 1, miles: 320, revenue: '$940' },
    recentActivity: [
      { time: '2h ago', text: 'Last GPS ping — Houston TX', type: 'ping' },
      { time: '3h ago', text: 'No-ping alert triggered (>1h idle)', type: 'alert' },
      { time: 'Yesterday', text: 'Delivered L-84913 to San Antonio TX', type: 'load' },
    ],
  },
  {
    id: 'D004', name: 'Sara Williams', initials: 'SW', phone: '+1 (816) 555-0204',
    email: 'swilliams@nehimtrucking.com', city: 'Kansas City', state: 'MO',
    status: 'on-load', load: 'L-84919', loadRoute: 'Kansas City MO → Chicago IL', eta: '6h 45m',
    lastPing: '1m ago', miles: 3020, color: '#3B82F6',
    cdl: 'Class A · Doubles/Triples', equipment: ['Dry Van'],
    joinDate: 'Sep 2022',
    thisWeek: { loads: 4, miles: 2100, revenue: '$6,180' },
    recentActivity: [
      { time: '10:58 AM', text: 'In transit — Kansas City MO → Chicago IL', type: 'load' },
      { time: '09:00 AM', text: 'Loaded L-84919 at XPO dock', type: 'load' },
      { time: 'Yesterday', text: 'Delivered L-84918 to St Louis MO', type: 'load' },
      { time: 'Yesterday', text: 'AI auto-replied to Coyote check-call', type: 'message' },
    ],
  },
  {
    id: 'D005', name: 'Dan Brooks', initials: 'DB', phone: '+1 (312) 555-0158',
    email: 'dbrooks@nehimtrucking.com', city: 'Chicago', state: 'IL',
    status: 'available', load: null, loadRoute: null, eta: null,
    lastPing: '8m ago', miles: 2780, color: '#10B981',
    cdl: 'Class A', equipment: ['Dry Van', 'Reefer'],
    joinDate: 'Nov 2022',
    thisWeek: { loads: 2, miles: 760, revenue: '$2,210' },
    recentActivity: [
      { time: '10:45 AM', text: 'Available — Chicago IL', type: 'ping' },
      { time: 'Yesterday', text: 'Delivered L-84918 to Indianapolis IN', type: 'load' },
      { time: 'Yesterday', text: 'New load offer from Echo Global reviewed', type: 'message' },
    ],
  },
]

function StatusBadge({ status }: { status: DriverStatus }) {
  const m = STATUS_META[status]
  return (
    <span
      className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full border"
      style={{ color: m.color, borderColor: `${m.color}40`, background: `${m.color}10` }}
    >
      <span className="w-1.5 h-1.5 rounded-full" style={{ background: m.color }} />
      {m.label}
    </span>
  )
}

function ActivityIcon({ type }: { type: Driver['recentActivity'][0]['type'] }) {
  const map = {
    load:    { icon: Truck,         color: 'text-cyan'     },
    ping:    { icon: Signal,        color: 'text-t-subtle' },
    message: { icon: Mail,          color: 'text-ai'       },
    alert:   { icon: AlertTriangle, color: 'text-idle'     },
  }
  const { icon: Icon, color } = map[type]
  return <Icon size={11} className={color} />
}

function DriverPanel({ driver }: { driver: Driver }) {
  const m = STATUS_META[driver.status]
  const [inviting, setInviting] = useState(false)
  const [inviteSent, setInviteSent] = useState(false)

  async function invite() {
    setInviting(true)
    try {
      await api.inviteDriver(driver.id)
      setInviteSent(true)
    } catch {
      alert('Failed to send invite — check Twilio config.')
    } finally {
      setInviting(false)
    }
  }

  return (
    <div className="p-6 space-y-6">
      {/* Identity */}
      <div className="flex items-center gap-4">
        <div
          className="w-14 h-14 rounded-full border-2 flex items-center justify-center text-[15px] font-bold shrink-0"
          style={{ borderColor: driver.color, color: driver.color, background: '#09090b' }}
        >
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

      {/* Contact */}
      <div className="bg-raised rounded-lg divide-y divide-border/50">
        {[
          { icon: Phone,  label: 'Phone',    value: driver.phone },
          { icon: Mail,   label: 'Email',    value: driver.email },
          { icon: MapPin, label: 'Location', value: `${driver.city}, ${driver.state}` },
          { icon: Signal, label: 'Last Ping',value: driver.lastPing },
        ].map(row => (
          <div key={row.label} className="flex items-center gap-3 px-4 py-2.5">
            <row.icon size={12} className="text-t-subtle shrink-0" />
            <span className="text-[11px] text-t-subtle w-16 shrink-0">{row.label}</span>
            <span className="text-[12px] text-t-muted">{row.value}</span>
          </div>
        ))}
      </div>

      {/* Active load */}
      {driver.load && (
        <div className="bg-on-load/5 border border-on-load/20 rounded-lg p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-t-subtle mb-2">Active Load</p>
          <p className="text-[15px] font-bold text-cyan mb-1">{driver.load}</p>
          <p className="text-[12px] text-t-muted mb-3">{driver.loadRoute}</p>
          <div className="flex items-center gap-1.5">
            <Clock size={11} className="text-t-subtle" />
            <span className="text-[12px] text-t-subtle">ETA:</span>
            <span className="text-[12px] font-semibold text-t-primary">{driver.eta}</span>
          </div>
        </div>
      )}

      {/* This week stats */}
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

      {/* YTD miles */}
      <div>
        <div className="flex justify-between text-[11px] mb-1.5">
          <span className="text-t-subtle font-bold uppercase tracking-wider">YTD Miles</span>
          <span className="font-mono text-t-muted">{driver.miles.toLocaleString()} / 100,000</span>
        </div>
        <div className="h-2 bg-raised rounded-full overflow-hidden">
          <div
            className="h-full rounded-full"
            style={{ width: `${Math.min(100, (driver.miles / 100000) * 100)}%`, background: driver.color }}
          />
        </div>
      </div>

      {/* Equipment */}
      <div>
        <p className="text-[11px] font-bold uppercase tracking-wider text-t-subtle mb-2">Equipment</p>
        <div className="flex gap-2 flex-wrap">
          {driver.equipment.map(e => (
            <span key={e} className="text-[11px] px-2.5 py-1 bg-raised border border-border rounded text-t-muted">{e}</span>
          ))}
        </div>
      </div>

      {/* Activity feed */}
      <div>
        <p className="text-[11px] font-bold uppercase tracking-wider text-t-subtle mb-3">Recent Activity</p>
        <div className="space-y-3">
          {driver.recentActivity.map((a, i) => (
            <div key={i} className="flex items-start gap-3">
              <div className="w-5 h-5 rounded bg-raised border border-border flex items-center justify-center shrink-0 mt-0.5">
                <ActivityIcon type={a.type} />
              </div>
              <div className="min-w-0">
                <p className="text-[12px] text-t-muted leading-relaxed">{a.text}</p>
                <p className="text-[10px] text-t-subtle mt-0.5">{a.time}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Actions */}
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

      {/* Invite to app */}
      <button
        onClick={invite}
        disabled={inviting || inviteSent}
        className="w-full flex items-center justify-center gap-2 py-2.5 rounded border border-ai/30 bg-ai/5 text-ai text-[12px] font-semibold hover:bg-ai/10 transition-colors disabled:opacity-50"
      >
        <Send size={12} />
        {inviteSent ? 'Invite sent!' : inviting ? 'Sending…' : 'Invite to Driver App'}
      </button>
    </div>
  )
}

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
    all:         drivers.length,
    'on-load':   drivers.filter(d => d.status === 'on-load').length,
    available:   drivers.filter(d => d.status === 'available').length,
    idle:        drivers.filter(d => d.status === 'idle').length,
    'off-duty':  drivers.filter(d => d.status === 'off-duty').length,
  }

  const STATUS_FILTERS: { key: StatusFilter; label: string }[] = [
    { key: 'all',       label: 'All' },
    { key: 'on-load',   label: 'On Load' },
    { key: 'available', label: 'Available' },
    { key: 'idle',      label: 'Idle' },
    { key: 'off-duty',  label: 'Off Duty' },
  ]

  return (
    <>
      <div className="flex flex-col h-[calc(100vh-48px)]">
        {/* Toolbar */}
        <div className="flex items-center justify-between px-6 py-3 border-b border-border bg-surface shrink-0 gap-3">
          <div className="flex items-center gap-1">
            {STATUS_FILTERS.map(f => (
              <button
                key={f.key}
                onClick={() => setStatusFilter(f.key)}
                className={cn(
                  'px-3 py-1.5 rounded text-[12px] font-medium transition-all',
                  statusFilter === f.key
                    ? 'bg-raised text-t-primary'
                    : 'text-t-muted hover:text-t-primary hover:bg-raised'
                )}
              >
                {f.label}
                <span className={cn('ml-1.5 text-[10px] font-mono', statusFilter === f.key ? 'text-cyan' : 'text-t-subtle')}>
                  {counts[f.key]}
                </span>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 bg-raised border border-border rounded px-3 py-1.5 w-52">
            <Search size={12} className="text-t-subtle shrink-0" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search drivers…"
              className="bg-transparent text-[12px] text-t-primary placeholder:text-t-subtle outline-none w-full"
            />
          </div>
        </div>

        {/* Stats strip */}
        <div className="grid grid-cols-4 divide-x divide-border border-b border-border bg-surface shrink-0">
          {[
            { label: 'Total Drivers', value: drivers.length,              color: 'text-t-primary' },
            { label: 'On Load',       value: counts['on-load'],           color: 'text-on-load'   },
            { label: 'Available',     value: counts['available'],         color: 'text-available' },
            { label: 'Idle / Off',    value: counts['idle'] + counts['off-duty'], color: 'text-idle' },
          ].map(s => (
            <div key={s.label} className="px-6 py-3 text-center">
              <p className={cn('text-xl font-bold font-mono', s.color)}>{s.value}</p>
              <p className="text-[10px] text-t-subtle uppercase tracking-wider mt-0.5">{s.label}</p>
            </div>
          ))}
        </div>

        {/* Grid */}
        <div className="flex-1 overflow-y-auto p-6">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-48 gap-3 text-t-subtle">
              <Truck size={28} className="opacity-30" />
              <p className="text-sm">No drivers match this filter</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filtered.map(d => {
                const m = STATUS_META[d.status]
                return (
                  <button
                    key={d.id}
                    onClick={() => setSelected(d)}
                    className="bg-card border border-border rounded-lg p-4 hover:border-subtle transition-all text-left group cursor-pointer hover:shadow-lg hover:shadow-black/20"
                  >
                    <div className="flex items-start justify-between mb-3">
                      <div className="flex items-center gap-3">
                        <div
                          className="w-10 h-10 rounded-full border-2 flex items-center justify-center text-[11px] font-bold shrink-0"
                          style={{ borderColor: d.color, color: d.color, background: '#09090b' }}
                        >
                          {d.initials}
                        </div>
                        <div>
                          <p className="text-[13px] font-semibold text-t-primary">{d.name}</p>
                          <p className="text-[11px] text-t-subtle font-mono">{d.id}</p>
                        </div>
                      </div>
                      <StatusBadge status={d.status} />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2">
                        <MapPin size={11} className="text-t-subtle shrink-0" />
                        <span className="text-[12px] text-t-muted">{d.city}, {d.state}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Signal size={11} className="text-t-subtle shrink-0" />
                        <span className="text-[12px] text-t-subtle">Last ping: {d.lastPing}</span>
                      </div>
                    </div>

                    {d.load && (
                      <div className="mt-3 pt-3 border-t border-border/60 flex items-center justify-between">
                        <div>
                          <p className="text-[10px] text-t-subtle uppercase tracking-wider font-bold">Active Load</p>
                          <p className="text-[12px] font-semibold text-cyan mt-0.5">{d.load}</p>
                        </div>
                        {d.eta && (
                          <div className="text-right">
                            <p className="text-[10px] text-t-subtle uppercase tracking-wider font-bold">ETA</p>
                            <div className="flex items-center gap-1 mt-0.5">
                              <Clock size={10} className="text-t-subtle" />
                              <p className="text-[12px] font-semibold text-t-muted">{d.eta}</p>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="mt-3 pt-3 border-t border-border/60">
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[10px] text-t-subtle">YTD Miles</span>
                        <span className="text-[11px] font-mono text-t-subtle">{d.miles.toLocaleString()}</span>
                      </div>
                      <div className="h-1 bg-raised rounded-full overflow-hidden">
                        <div className="h-full rounded-full" style={{ width: `${Math.min(100, (d.miles / 3500) * 100)}%`, background: d.color }} />
                      </div>
                    </div>

                    <p className="text-[11px] text-cyan mt-3 opacity-0 group-hover:opacity-100 transition-opacity">
                      Click to view details →
                    </p>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {/* Slide-out panel */}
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
