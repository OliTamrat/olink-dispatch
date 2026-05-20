'use client'

import { useState } from 'react'
import { Package, MapPin, Truck, Search, ChevronRight, AlertCircle, DollarSign, Clock, Calendar, User, Building2, Weight, FileText, CheckCircle2, Circle } from 'lucide-react'
import { cn } from '@/lib/utils'
import SlideOut from '@/components/SlideOut'

type LoadStatus = 'in-transit' | 'available' | 'pending' | 'delivered' | 'cancelled'

interface Load {
  id: string
  status: LoadStatus
  origin: string
  originFull: string
  dest: string
  destFull: string
  driver: string | null
  driverId: string | null
  broker: string
  brokerContact: string
  equipment: string
  weight: string
  commodity: string
  rate: string | null
  ratePerMile: string | null
  pickup: string
  delivery: string
  miles: number
  priority: boolean
  refNumber: string
  notes: string
  timeline: { time: string; event: string; done: boolean }[]
}

const STATUS_META: Record<LoadStatus, { label: string; color: string }> = {
  'in-transit': { label: 'In Transit', color: '#3B82F6' },
  'available':  { label: 'Available',  color: '#10B981' },
  'pending':    { label: 'Pending',    color: '#F59E0B' },
  'delivered':  { label: 'Delivered',  color: '#52525b' },
  'cancelled':  { label: 'Cancelled',  color: '#EF4444' },
}

const LOADS: Load[] = [
  {
    id: 'L-84920', status: 'in-transit',
    origin: 'Dallas, TX', originFull: '4200 Commerce St, Dallas, TX 75226',
    dest: 'Memphis, TN',  destFull: '3750 Distriplex Dr, Memphis, TN 38118',
    driver: 'Jose Martinez', driverId: 'D001',
    broker: 'Coyote Logistics', brokerContact: 'sarah.k@coyote.com',
    equipment: "Dry Van 53'", weight: '42,000 lbs', commodity: 'Packaged Goods',
    rate: '$1,840', ratePerMile: '$3.91/mi',
    pickup: 'May 19, 08:00 AM', delivery: 'May 20, 02:00 PM',
    miles: 471, priority: true, refNumber: 'COY-2024-84920',
    notes: 'Tail-gate delivery required. Driver must have forklift cert.',
    timeline: [
      { time: 'May 19, 07:45 AM', event: 'Driver arrived at pickup', done: true },
      { time: 'May 19, 09:15 AM', event: 'Loaded and departed Dallas TX', done: true },
      { time: 'May 20, 02:00 PM', event: 'Estimated delivery Memphis TN', done: false },
    ],
  },
  {
    id: 'L-84919', status: 'in-transit',
    origin: 'Kansas City, MO', originFull: '8901 Trader\'s Blvd, Kansas City, MO 64157',
    dest: 'Chicago, IL',       destFull: '2200 S Lumber St, Chicago, IL 60616',
    driver: 'Sara Williams', driverId: 'D004',
    broker: 'Echo Global', brokerContact: 'dispatch@echoglobal.com',
    equipment: "Dry Van 53'", weight: '38,500 lbs', commodity: 'Auto Parts',
    rate: '$1,210', ratePerMile: '$2.38/mi',
    pickup: 'May 19, 09:00 AM', delivery: 'May 20, 09:00 AM',
    miles: 508, priority: false, refNumber: 'ECHO-884-2024',
    notes: 'No-touch freight. Lumper service available at destination.',
    timeline: [
      { time: 'May 19, 08:50 AM', event: 'Driver arrived at pickup', done: true },
      { time: 'May 19, 10:05 AM', event: 'Loaded and departed Kansas City MO', done: true },
      { time: 'May 20, 09:00 AM', event: 'Estimated delivery Chicago IL', done: false },
    ],
  },
  {
    id: 'L-84921', status: 'available',
    origin: 'Atlanta, GA',   originFull: '1800 Sullivan Rd, College Park, GA 30337',
    dest: 'Charlotte, NC',   destFull: '4700 Distribution Dr, Charlotte, NC 28208',
    driver: null, driverId: null,
    broker: 'CH Robinson', brokerContact: 'loads@chrobinson.com',
    equipment: "Reefer 53'", weight: '44,200 lbs', commodity: 'Perishable Food',
    rate: null, ratePerMile: null,
    pickup: 'May 20, 06:00 AM', delivery: 'May 21, 12:00 PM',
    miles: 245, priority: true, refNumber: 'CHR-2024-40821',
    notes: 'Reefer set to 34°F. Pre-cool trailer 2h before pickup.',
    timeline: [
      { time: 'May 20, 06:00 AM', event: 'Pickup window opens', done: false },
      { time: 'May 21, 12:00 PM', event: 'Delivery deadline Charlotte NC', done: false },
    ],
  },
  {
    id: 'L-84922', status: 'pending',
    origin: 'Houston, TX', originFull: '9800 Railwood Dr, Houston, TX 77078',
    dest: 'Phoenix, AZ',   destFull: '2150 S 75th Ave, Phoenix, AZ 85043',
    driver: null, driverId: null,
    broker: 'XPO Logistics', brokerContact: 'freight@xpo.com',
    equipment: 'Flatbed', weight: '47,800 lbs', commodity: 'Steel Coils',
    rate: null, ratePerMile: null,
    pickup: 'May 21, 07:00 AM', delivery: 'May 23, 05:00 PM',
    miles: 1168, priority: false, refNumber: 'XPO-TX-884922',
    notes: 'Tarped and strapped required. Steel coils — must have flatbed experience.',
    timeline: [
      { time: 'May 21, 07:00 AM', event: 'Pickup window opens', done: false },
      { time: 'May 23, 05:00 PM', event: 'Delivery deadline Phoenix AZ', done: false },
    ],
  },
  {
    id: 'L-84918', status: 'delivered',
    origin: 'Chicago, IL',       originFull: '2200 S Lumber St, Chicago, IL 60616',
    dest: 'Indianapolis, IN',     destFull: '4500 W Morris St, Indianapolis, IN 46241',
    driver: 'Dan Brooks', driverId: 'D005',
    broker: 'Transplace', brokerContact: 'ops@transplace.com',
    equipment: "Dry Van 53'", weight: '36,000 lbs', commodity: 'Consumer Electronics',
    rate: '$890', ratePerMile: '$4.92/mi',
    pickup: 'May 18, 10:00 AM', delivery: 'May 19, 08:00 AM',
    miles: 181, priority: false, refNumber: 'TPLC-2024-18845',
    notes: 'High-value freight. Signature on delivery required.',
    timeline: [
      { time: 'May 18, 09:55 AM', event: 'Driver arrived at pickup', done: true },
      { time: 'May 18, 11:10 AM', event: 'Loaded and departed Chicago IL', done: true },
      { time: 'May 19, 07:40 AM', event: 'Delivered Indianapolis IN', done: true },
    ],
  },
  {
    id: 'L-84923', status: 'available',
    origin: 'Denver, CO',         originFull: '6200 York St, Denver, CO 80229',
    dest: 'Salt Lake City, UT',    destFull: '1800 W 2100 S, Salt Lake City, UT 84119',
    driver: null, driverId: null,
    broker: 'Uber Freight', brokerContact: 'uberfreight.com/loads',
    equipment: "Dry Van 53'", weight: '40,100 lbs', commodity: 'General Freight',
    rate: null, ratePerMile: null,
    pickup: 'May 21, 09:00 AM', delivery: 'May 22, 03:00 PM',
    miles: 525, priority: false, refNumber: 'UBF-2024-923',
    notes: 'Standard drop-and-hook. Appointment required at delivery.',
    timeline: [
      { time: 'May 21, 09:00 AM', event: 'Pickup window opens', done: false },
      { time: 'May 22, 03:00 PM', event: 'Delivery deadline Salt Lake City UT', done: false },
    ],
  },
]

function StatusBadge({ status }: { status: LoadStatus }) {
  const m = STATUS_META[status]
  return (
    <span
      className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full border"
      style={{ color: m.color, borderColor: `${m.color}40`, background: `${m.color}10` }}
    >
      {m.label}
    </span>
  )
}

function LoadPanel({ load }: { load: Load }) {
  const m = STATUS_META[load.status]
  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <StatusBadge status={load.status} />
            {load.priority && load.status !== 'delivered' && (
              <span className="text-[10px] font-bold uppercase text-idle border border-idle/30 bg-idle/10 px-2 py-0.5 rounded-full">
                Priority
              </span>
            )}
          </div>
          <p className="text-[12px] font-mono text-t-subtle">Ref: {load.refNumber}</p>
        </div>
      </div>

      {/* Route */}
      <div className="bg-raised rounded-lg p-4">
        <div className="flex items-stretch gap-3">
          <div className="flex flex-col items-center gap-1 pt-1">
            <div className="w-2.5 h-2.5 rounded-full bg-cyan border-2 border-bg" />
            <div className="w-px flex-1 bg-border/60 border-l border-dashed border-border" />
            <div className="w-2.5 h-2.5 rounded-full bg-available border-2 border-bg" />
          </div>
          <div className="flex-1 space-y-4">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-t-subtle mb-0.5">Pickup</p>
              <p className="text-[13px] font-semibold text-t-primary">{load.origin}</p>
              <p className="text-[11px] text-t-subtle mt-0.5">{load.originFull}</p>
              <p className="text-[11px] text-cyan mt-1 flex items-center gap-1"><Calendar size={10} />{load.pickup}</p>
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-t-subtle mb-0.5">Delivery</p>
              <p className="text-[13px] font-semibold text-t-primary">{load.dest}</p>
              <p className="text-[11px] text-t-subtle mt-0.5">{load.destFull}</p>
              <p className="text-[11px] text-available mt-1 flex items-center gap-1"><Calendar size={10} />{load.delivery}</p>
            </div>
          </div>
        </div>
        <div className="mt-3 pt-3 border-t border-border/60 flex items-center gap-4 text-[11px] text-t-subtle">
          <span className="flex items-center gap-1"><Truck size={10} />{load.miles.toLocaleString()} miles</span>
          {load.rate && <span className="flex items-center gap-1"><DollarSign size={10} />{load.rate} · {load.ratePerMile}</span>}
        </div>
      </div>

      {/* Details grid */}
      <div className="bg-raised rounded-lg divide-y divide-border/50">
        {[
          { icon: Truck,     label: 'Equipment', value: load.equipment },
          { icon: Weight,    label: 'Weight',    value: load.weight },
          { icon: Package,   label: 'Commodity', value: load.commodity },
          { icon: User,      label: 'Driver',    value: load.driver ?? 'Unassigned' },
          { icon: Building2, label: 'Broker',    value: load.broker },
          { icon: FileText,  label: 'Contact',   value: load.brokerContact },
        ].map(row => (
          <div key={row.label} className="flex items-center gap-3 px-4 py-2.5">
            <row.icon size={12} className="text-t-subtle shrink-0" />
            <span className="text-[11px] text-t-subtle w-20 shrink-0">{row.label}</span>
            <span className={cn('text-[12px]', row.label === 'Driver' && !load.driver ? 'text-idle italic' : 'text-t-muted')}>
              {row.value}
            </span>
          </div>
        ))}
      </div>

      {/* Rate — if available */}
      {load.rate && (
        <div className="bg-available/5 border border-available/20 rounded-lg p-4 flex items-center justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-t-subtle mb-1">Rate Confirmed</p>
            <p className="text-[22px] font-bold text-available">{load.rate}</p>
          </div>
          <div className="text-right">
            <p className="text-[10px] font-bold uppercase tracking-wider text-t-subtle mb-1">Per Mile</p>
            <p className="text-[16px] font-bold text-t-primary">{load.ratePerMile}</p>
          </div>
        </div>
      )}

      {/* Timeline */}
      <div>
        <p className="text-[11px] font-bold uppercase tracking-wider text-t-subtle mb-3">Load Timeline</p>
        <div className="space-y-3">
          {load.timeline.map((t, i) => (
            <div key={i} className="flex items-start gap-3">
              <div className="shrink-0 mt-0.5">
                {t.done
                  ? <CheckCircle2 size={15} className="text-available" />
                  : <Circle size={15} className="text-t-subtle" />
                }
              </div>
              <div>
                <p className={cn('text-[12px]', t.done ? 'text-t-muted' : 'text-t-subtle')}>{t.event}</p>
                <p className="text-[10px] text-t-subtle mt-0.5 flex items-center gap-1"><Clock size={9} />{t.time}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Notes */}
      {load.notes && (
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-t-subtle mb-2">Special Instructions</p>
          <p className="text-[12px] text-t-muted leading-relaxed bg-raised border border-border rounded-md px-4 py-3">
            {load.notes}
          </p>
        </div>
      )}

      {/* Actions */}
      <div className="flex gap-2 pt-2">
        {!load.driver && (
          <button className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2 bg-cyan text-black font-semibold rounded text-[12px] hover:bg-cyan-dim transition-colors">
            <Truck size={12} /> Assign Driver
          </button>
        )}
        {load.status === 'available' && (
          <button className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2 border border-border text-t-muted hover:text-t-primary hover:bg-raised rounded text-[12px] transition-colors">
            <DollarSign size={12} /> Negotiate Rate
          </button>
        )}
        <button className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2 border border-border text-t-muted hover:text-t-primary hover:bg-raised rounded text-[12px] transition-colors">
          <FileText size={12} /> Documents
        </button>
      </div>
    </div>
  )
}

type FilterKey = 'all' | LoadStatus

export default function LoadsPage() {
  const [filter,   setFilter]   = useState<FilterKey>('all')
  const [search,   setSearch]   = useState('')
  const [selected, setSelected] = useState<Load | null>(null)

  const filtered = LOADS.filter(l => {
    const matchFilter = filter === 'all' || l.status === filter
    const q = search.toLowerCase()
    const matchSearch = !q || l.id.toLowerCase().includes(q) ||
      l.origin.toLowerCase().includes(q) || l.dest.toLowerCase().includes(q) ||
      (l.driver ?? '').toLowerCase().includes(q) || l.broker.toLowerCase().includes(q)
    return matchFilter && matchSearch
  })

  const counts: Record<string, number> = { all: LOADS.length }
  Object.keys(STATUS_META).forEach(k => { counts[k] = LOADS.filter(l => l.status === k).length })

  const FILTERS: { key: FilterKey; label: string }[] = [
    { key: 'all',        label: 'All' },
    { key: 'in-transit', label: 'In Transit' },
    { key: 'available',  label: 'Available' },
    { key: 'pending',    label: 'Pending' },
    { key: 'delivered',  label: 'Delivered' },
  ]

  return (
    <>
      <div className="flex flex-col h-[calc(100vh-48px)]">
        {/* Toolbar */}
        <div className="flex items-center justify-between px-6 py-3 border-b border-border bg-surface shrink-0 gap-3">
          <div className="flex items-center gap-1">
            {FILTERS.map(f => (
              <button
                key={f.key}
                onClick={() => setFilter(f.key)}
                className={cn(
                  'px-3 py-1.5 rounded text-[12px] font-medium transition-all',
                  filter === f.key ? 'bg-raised text-t-primary' : 'text-t-muted hover:text-t-primary hover:bg-raised'
                )}
              >
                {f.label}
                <span className={cn('ml-1.5 text-[10px] font-mono', filter === f.key ? 'text-cyan' : 'text-t-subtle')}>
                  {counts[f.key] ?? 0}
                </span>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 bg-raised border border-border rounded px-3 py-1.5 w-56">
            <Search size={12} className="text-t-subtle shrink-0" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search loads…"
              className="bg-transparent text-[12px] text-t-primary placeholder:text-t-subtle outline-none w-full"
            />
          </div>
        </div>

        {/* Stats strip */}
        <div className="grid grid-cols-5 divide-x divide-border border-b border-border bg-surface shrink-0">
          {[
            { label: 'Total Loads', value: LOADS.length,          color: 'text-t-primary' },
            { label: 'In Transit',  value: counts['in-transit'],  color: 'text-on-load'   },
            { label: 'Available',   value: counts['available'],   color: 'text-available' },
            { label: 'Pending',     value: counts['pending'],     color: 'text-idle'      },
            { label: 'Delivered',   value: counts['delivered'],   color: 'text-t-subtle'  },
          ].map(s => (
            <div key={s.label} className="px-4 py-3 text-center">
              <p className={cn('text-xl font-bold font-mono', s.color)}>{s.value}</p>
              <p className="text-[10px] text-t-subtle uppercase tracking-wider mt-0.5">{s.label}</p>
            </div>
          ))}
        </div>

        {/* Table header */}
        <div className="grid grid-cols-[120px_1fr_1fr_140px_110px_90px_80px_32px] gap-3 px-6 py-2 border-b border-border bg-surface shrink-0">
          {['Load ID', 'Origin', 'Destination', 'Driver', 'Broker', 'Miles', 'Status', ''].map(h => (
            <div key={h} className="text-[10px] font-bold uppercase tracking-wider text-t-subtle">{h}</div>
          ))}
        </div>

        {/* Rows */}
        <div className="flex-1 overflow-y-auto">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-48 gap-3 text-t-subtle">
              <Package size={28} className="opacity-30" />
              <p className="text-sm">No loads match this filter</p>
            </div>
          ) : filtered.map(load => (
            <button
              key={load.id}
              onClick={() => setSelected(load)}
              className={cn(
                'w-full text-left grid grid-cols-[120px_1fr_1fr_140px_110px_90px_80px_32px] gap-3 px-6 h-12 items-center border-b border-border/50 cursor-pointer hover:bg-raised transition-colors',
                load.priority && load.status === 'available' && 'bg-idle/[0.03]',
                selected?.id === load.id && 'bg-raised'
              )}
            >
              <div className="flex items-center gap-1.5">
                {load.priority && load.status !== 'delivered' && (
                  <AlertCircle size={10} className="text-idle shrink-0" />
                )}
                <span className="text-[12px] font-mono font-semibold text-cyan">{load.id}</span>
              </div>
              <div className="flex items-center gap-1.5 min-w-0">
                <MapPin size={10} className="text-t-subtle shrink-0" />
                <span className="text-[12px] text-t-muted truncate">{load.origin}</span>
              </div>
              <div className="flex items-center gap-1.5 min-w-0">
                <MapPin size={10} className="text-t-subtle shrink-0" />
                <span className="text-[12px] text-t-muted truncate">{load.dest}</span>
              </div>
              <div className="flex items-center gap-1.5 min-w-0">
                {load.driver
                  ? <><Truck size={10} className="text-t-subtle shrink-0" /><span className="text-[12px] text-t-muted truncate">{load.driver}</span></>
                  : <span className="text-[11px] text-t-subtle italic">Unassigned</span>
                }
              </div>
              <div><span className="text-[11px] text-t-subtle truncate block">{load.broker}</span></div>
              <div><span className="text-[12px] font-mono text-t-muted">{load.miles.toLocaleString()} mi</span></div>
              <div><StatusBadge status={load.status} /></div>
              <div><ChevronRight size={14} className="text-t-subtle" /></div>
            </button>
          ))}
        </div>

        {/* Footer */}
        <div className="px-6 py-2 border-t border-border bg-surface flex items-center justify-between shrink-0">
          <p className="text-[11px] text-t-subtle">{filtered.length} loads</p>
          <div className="flex items-center gap-3 text-[11px] text-t-subtle">
            <span className="flex items-center gap-1"><DollarSign size={10} />Revenue this week: <span className="font-mono text-t-muted ml-1">$3,940</span></span>
            <span className="flex items-center gap-1"><Clock size={10} />Avg transit: <span className="font-mono text-t-muted ml-1">1.4 days</span></span>
          </div>
        </div>
      </div>

      {/* Slide-out panel */}
      <SlideOut
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected?.id ?? ''}
        subtitle={selected ? `${selected.origin} → ${selected.dest}` : ''}
        width="w-[520px]"
      >
        {selected && <LoadPanel load={selected} />}
      </SlideOut>
    </>
  )
}
