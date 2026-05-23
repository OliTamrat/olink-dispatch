'use client'

import { useEffect, useState, useTransition } from 'react'
import { Package, MapPin, Truck, Search, ChevronRight, DollarSign, Clock, Calendar, User, Building2, Weight, FileText, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import SlideOut from '@/components/SlideOut'
import { api, type ApiLoad } from '@/lib/api'

const STATUS_META: Record<string, { label: string; color: string }> = {
  offered:     { label: 'Offered',     color: '#8B5CF6' },
  booked:      { label: 'Booked',      color: '#3B82F6' },
  dispatched:  { label: 'Dispatched',  color: '#06B6D4' },
  at_pickup:   { label: 'At Pickup',   color: '#F59E0B' },
  picked_up:   { label: 'Picked Up',   color: '#F59E0B' },
  in_transit:  { label: 'In Transit',  color: '#3B82F6' },
  at_delivery: { label: 'At Delivery', color: '#10B981' },
  delivered:   { label: 'Delivered',   color: '#52525b' },
  cancelled:   { label: 'Cancelled',   color: '#EF4444' },
}

function fmtDate(iso: string | null) {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function fmtRate(r: number | null) {
  if (!r) return null
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(r)
}

function StatusBadge({ status }: { status: string }) {
  const m = STATUS_META[status] ?? { label: status, color: '#71717a' }
  return (
    <span
      className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full border"
      style={{ color: m.color, borderColor: `${m.color}40`, background: `${m.color}10` }}
    >
      {m.label}
    </span>
  )
}

function LoadPanel({ load }: { load: ApiLoad }) {
  return (
    <div className="p-6 space-y-6">
      {/* Status + load number */}
      <div className="flex items-center gap-2">
        <StatusBadge status={load.status} />
        {load.load_number && (
          <span className="text-[12px] font-mono text-t-subtle">#{load.load_number}</span>
        )}
      </div>

      {/* Route */}
      <div className="bg-raised rounded-lg p-4">
        <div className="flex items-stretch gap-3">
          <div className="flex flex-col items-center gap-1 pt-1">
            <div className="w-2.5 h-2.5 rounded-full bg-cyan border-2 border-bg" />
            <div className="w-px flex-1 border-l border-dashed border-border" />
            <div className="w-2.5 h-2.5 rounded-full bg-available border-2 border-bg" />
          </div>
          <div className="flex-1 space-y-4">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-t-subtle mb-0.5">Pickup</p>
              <p className="text-[13px] font-semibold text-t-primary">{load.pickup_location ?? '—'}</p>
              {load.pickup_time && (
                <p className="text-[11px] text-cyan mt-1 flex items-center gap-1"><Calendar size={10} />{fmtDate(load.pickup_time)}</p>
              )}
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-t-subtle mb-0.5">Delivery</p>
              <p className="text-[13px] font-semibold text-t-primary">{load.delivery_location ?? '—'}</p>
              {load.delivery_time && (
                <p className="text-[11px] text-available mt-1 flex items-center gap-1"><Calendar size={10} />{fmtDate(load.delivery_time)}</p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Details */}
      <div className="bg-raised rounded-lg divide-y divide-border/50">
        {[
          { icon: Package,   label: 'Commodity', value: load.commodity ?? '—' },
          { icon: Weight,    label: 'Weight',    value: load.weight_lbs ? `${load.weight_lbs.toLocaleString()} lbs` : '—' },
          { icon: User,      label: 'Driver',    value: load.driver_name ?? 'Unassigned', unassigned: !load.driver_name },
          { icon: Building2, label: 'Broker',    value: load.broker_name ?? '—' },
          { icon: FileText,  label: 'Contact',   value: load.broker_email ?? '—' },
        ].map(row => (
          <div key={row.label} className="flex items-center gap-3 px-4 py-2.5">
            <row.icon size={12} className="text-t-subtle shrink-0" />
            <span className="text-[11px] text-t-subtle w-20 shrink-0">{row.label}</span>
            <span className={cn('text-[12px]', row.unassigned ? 'text-idle italic' : 'text-t-muted')}>
              {row.value}
            </span>
          </div>
        ))}
      </div>

      {/* Rate */}
      {load.rate && (
        <div className="bg-available/5 border border-available/20 rounded-lg p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-t-subtle mb-1">Rate Confirmed</p>
          <p className="text-[22px] font-bold text-available">{fmtRate(load.rate)}</p>
        </div>
      )}

      {/* Notes */}
      {(load.driver_instructions || load.special_requirements) && (
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-t-subtle mb-2">Instructions</p>
          <p className="text-[12px] text-t-muted leading-relaxed bg-raised border border-border rounded-md px-4 py-3">
            {load.driver_instructions ?? load.special_requirements}
          </p>
        </div>
      )}

      {/* Actions */}
      <div className="flex gap-2 pt-2">
        {!load.driver_name && (
          <button className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2 bg-cyan text-black font-semibold rounded text-[12px] hover:opacity-90 transition-opacity">
            <Truck size={12} /> Assign Driver
          </button>
        )}
        <button className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2 border border-border text-t-muted hover:text-t-primary hover:bg-raised rounded text-[12px] transition-colors">
          <FileText size={12} /> Documents
        </button>
      </div>
    </div>
  )
}

const FILTER_KEYS = ['all', 'offered', 'booked', 'in_transit', 'delivered'] as const
type FilterKey = typeof FILTER_KEYS[number]

const FILTER_LABELS: Record<FilterKey, string> = {
  all:        'All',
  offered:    'Offered',
  booked:     'Booked',
  in_transit: 'In Transit',
  delivered:  'Delivered',
}

export default function LoadsPage() {
  const [loads,    setLoads]    = useState<ApiLoad[]>([])
  const [loading,  setLoading]  = useState(true)
  const [filter,   setFilter]   = useState<FilterKey>('all')
  const [search,   setSearch]   = useState('')
  const [selected, setSelected] = useState<ApiLoad | null>(null)
  const [, startTransition]     = useTransition()

  function load() {
    setLoading(true)
    api.loads().then(d => { setLoads(d); setLoading(false) }).catch(() => setLoading(false))
  }
  useEffect(load, [])

  const filtered = loads.filter(l => {
    const matchFilter = filter === 'all' || l.status === filter
    const q = search.toLowerCase()
    const matchSearch = !q ||
      (l.load_number ?? '').toLowerCase().includes(q) ||
      (l.pickup_location ?? '').toLowerCase().includes(q) ||
      (l.delivery_location ?? '').toLowerCase().includes(q) ||
      (l.driver_name ?? '').toLowerCase().includes(q) ||
      (l.broker_name ?? '').toLowerCase().includes(q)
    return matchFilter && matchSearch
  })

  const counts: Record<string, number> = { all: loads.length }
  FILTER_KEYS.forEach(k => { if (k !== 'all') counts[k] = loads.filter(l => l.status === k).length })

  const totalRevenue = loads.reduce((s, l) => s + (l.rate ?? 0), 0)
  const activeLoads  = loads.filter(l => ['in_transit', 'dispatched', 'at_pickup', 'picked_up', 'at_delivery'].includes(l.status)).length

  return (
    <>
      <div className="flex flex-col h-[calc(100vh-48px)]">
        {/* Toolbar */}
        <div className="flex items-center justify-between px-6 py-3 border-b border-border bg-surface shrink-0 gap-3">
          <div className="flex items-center gap-1">
            {FILTER_KEYS.map(f => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={cn(
                  'px-3 py-1.5 rounded text-[12px] font-medium transition-all',
                  filter === f ? 'bg-raised text-t-primary' : 'text-t-muted hover:text-t-primary hover:bg-raised'
                )}
              >
                {FILTER_LABELS[f]}
                <span className={cn('ml-1.5 text-[10px] font-mono', filter === f ? 'text-cyan' : 'text-t-subtle')}>
                  {counts[f] ?? 0}
                </span>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2 bg-raised border border-border rounded px-3 py-1.5 w-52">
              <Search size={12} className="text-t-subtle shrink-0" />
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search loads…"
                className="bg-transparent text-[12px] text-t-primary placeholder:text-t-subtle outline-none w-full"
              />
            </div>
            <button onClick={load} disabled={loading}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded text-[12px] text-t-muted hover:text-t-primary hover:bg-raised transition-all">
              <RefreshCw size={12} className={cn(loading && 'animate-spin')} /> Refresh
            </button>
          </div>
        </div>

        {/* Stats strip */}
        <div className="grid grid-cols-5 divide-x divide-border border-b border-border bg-surface shrink-0">
          {[
            { label: 'Total Loads',   value: loads.length,  color: 'text-t-primary'  },
            { label: 'Active',        value: activeLoads,   color: 'text-on-load'    },
            { label: 'Offered',       value: counts['offered'] ?? 0, color: 'text-ai' },
            { label: 'Delivered',     value: counts['delivered'] ?? 0, color: 'text-t-subtle' },
            { label: 'Total Revenue', value: fmtRate(totalRevenue) ?? '$0', color: 'text-available' },
          ].map(s => (
            <div key={s.label} className="px-4 py-3 text-center">
              <p className={cn('text-xl font-bold font-mono', s.color)}>{s.value}</p>
              <p className="text-[10px] text-t-subtle uppercase tracking-wider mt-0.5">{s.label}</p>
            </div>
          ))}
        </div>

        {/* Table header */}
        <div className="grid grid-cols-[130px_1fr_1fr_150px_130px_100px_32px] gap-3 px-6 py-2 border-b border-border bg-surface shrink-0">
          {['Load #', 'Pickup', 'Delivery', 'Driver', 'Broker', 'Status', ''].map(h => (
            <div key={h} className="text-[10px] font-bold uppercase tracking-wider text-t-subtle">{h}</div>
          ))}
        </div>

        {/* Rows */}
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="p-6 space-y-2">
              {Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-11 skeleton rounded" />)}
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 gap-3 text-t-subtle">
              <Package size={32} className="opacity-30" />
              <p className="text-sm">{loads.length === 0 ? 'No loads yet — they will appear here once booked' : 'No loads match this filter'}</p>
            </div>
          ) : filtered.map(l => (
            <button
              key={l.id}
              onClick={() => startTransition(() => setSelected(l))}
              className={cn(
                'w-full text-left grid grid-cols-[130px_1fr_1fr_150px_130px_100px_32px] gap-3 px-6 h-12 items-center border-b border-border/50 hover:bg-raised transition-colors',
                selected?.id === l.id && 'bg-raised'
              )}
            >
              <span className="text-[12px] font-mono font-semibold text-cyan">{l.load_number ?? l.id.slice(0, 8)}</span>
              <div className="flex items-center gap-1.5 min-w-0">
                <MapPin size={10} className="text-t-subtle shrink-0" />
                <span className="text-[12px] text-t-muted truncate">{l.pickup_location ?? '—'}</span>
              </div>
              <div className="flex items-center gap-1.5 min-w-0">
                <MapPin size={10} className="text-t-subtle shrink-0" />
                <span className="text-[12px] text-t-muted truncate">{l.delivery_location ?? '—'}</span>
              </div>
              <div className="flex items-center gap-1.5 min-w-0">
                {l.driver_name
                  ? <><Truck size={10} className="text-t-subtle shrink-0" /><span className="text-[12px] text-t-muted truncate">{l.driver_name}</span></>
                  : <span className="text-[11px] text-idle italic">Unassigned</span>
                }
              </div>
              <span className="text-[11px] text-t-subtle truncate">{l.broker_name ?? '—'}</span>
              <StatusBadge status={l.status} />
              <ChevronRight size={14} className="text-t-subtle" />
            </button>
          ))}
        </div>

        {/* Footer */}
        <div className="px-6 py-2 border-t border-border bg-surface flex items-center justify-between shrink-0">
          <p className="text-[11px] text-t-subtle">{filtered.length} loads</p>
          {loads.length > 0 && (
            <div className="flex items-center gap-3 text-[11px] text-t-subtle">
              <span className="flex items-center gap-1"><DollarSign size={10} />Total revenue: <span className="font-mono text-t-muted ml-1">{fmtRate(totalRevenue)}</span></span>
              <span className="flex items-center gap-1"><Clock size={10} />Active loads: <span className="font-mono text-t-muted ml-1">{activeLoads}</span></span>
            </div>
          )}
        </div>
      </div>

      {/* Slide-out */}
      <SlideOut
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected?.load_number ? `Load #${selected.load_number}` : 'Load Detail'}
        subtitle={selected ? `${selected.pickup_location ?? ''} → ${selected.delivery_location ?? ''}` : ''}
        width="w-[520px]"
      >
        {selected && <LoadPanel load={selected} />}
      </SlideOut>
    </>
  )
}
