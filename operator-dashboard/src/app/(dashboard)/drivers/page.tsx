'use client'

import { tone } from '@/lib/palette'
import { useEffect, useMemo, useState } from 'react'
import { Phone, MessageSquare, MapPin, Search, Send, Truck, X } from 'lucide-react'
import { api, type ApiDriver } from '@/lib/api'
import { cn } from '@/lib/utils'
import SlideOut from '@/components/SlideOut'
import Modal from '@/components/Modal'
import { PageHeader, Panel, StatRow, StatusDot, Avatar, btn } from '@/components/ui'
import { mkInitials } from '@/components/DriverDetailPanel'

/**
 * Fleet roster.
 *
 * Rebuilt from a three-across card grid. Cards read well at 8 drivers and fail
 * at 80: they put a screen-height between one driver and the next, cannot be
 * sorted, and gave every driver the same visual weight whether they were
 * running fine or three days out of contact.
 *
 * Every row answers the questions a dispatcher actually asks — who is free,
 * who is out of contact, whose CDL is about to expire — and every one is a
 * field the API already returned. Nothing here is padded with placeholder
 * miles, earnings or sparklines.
 */

type DutyStatus = 'on-load' | 'available' | 'idle' | 'off-duty'

const STATUS_META: Record<DutyStatus, { label: string; color: string }> = {
  'on-load':   { label: 'On a load', color: tone.info },
  available:   { label: 'Available', color: tone.success },
  idle:        { label: 'Idle',      color: tone.warning },
  'off-duty':  { label: 'Off duty',  color: tone.muted },
}

function toStatus(s: string): DutyStatus {
  if (s === 'on_load') return 'on-load'
  if (s === 'off_duty') return 'off-duty'
  if (s === 'available') return 'available'
  return 'idle'
}

const DAY = 86_400_000

/** Minutes since a timestamp, or null when there has never been one. */
function minutesSince(iso: string | null): number | null {
  if (!iso) return null
  const t = Date.parse(iso)
  return Number.isNaN(t) ? null : Math.floor((Date.now() - t) / 60_000)
}

function relTime(mins: number | null): string {
  if (mins === null) return 'Never'
  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins}m ago`
  const h = Math.floor(mins / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

/** Days until a CDL expires; negative once it has. */
function daysUntil(iso: string | null): number | null {
  if (!iso) return null
  const t = Date.parse(iso)
  return Number.isNaN(t) ? null : Math.ceil((t - Date.now()) / DAY)
}

/** A driver on duty whose last position is over two hours old is unaccounted for. */
function gpsStale(d: ApiDriver): boolean {
  if (d.status === 'off_duty') return false
  const m = minutesSince(d.last_ping)
  return m === null || m > 120
}

function cdlExpiringSoon(d: ApiDriver): boolean {
  const days = daysUntil(d.cdl_expiry)
  return days !== null && days <= 30
}

function needsAttention(d: ApiDriver): boolean {
  return gpsStale(d) || cdlExpiringSoon(d)
}

function gpsLabel(src: string | null): string | null {
  return src === 'pwa' ? 'Phone' : src === 'sms' ? 'SMS' : null
}

/** "GPS 5m ago · Phone", or the reason there is no fix. */
function pingLine(d: ApiDriver): string {
  const mins = minutesSince(d.last_ping)
  const src = gpsLabel(d.gps_source)
  if (mins === null) return 'No position on file'
  return `GPS ${relTime(mins).replace(/^Just now$/, 'just now')}${src ? ` · ${src}` : ''}`
}

type SortKey = 'attention' | 'name' | 'status' | 'ping' | 'cdl' | 'fee'

const SORTS: { key: SortKey; label: string; value: (d: ApiDriver) => string | number }[] = [
  { key: 'attention', label: 'Needs attention first', value: d => (needsAttention(d) ? 0 : 1) },
  { key: 'name',      label: 'Name',                  value: d => d.full_name.toLowerCase() },
  { key: 'status',    label: 'Status',                value: d => STATUS_META[toStatus(d.status)].label },
  // Never-seen sorts as the worst, not as zero.
  { key: 'ping',      label: 'Last seen',             value: d => minutesSince(d.last_ping) ?? Number.MAX_SAFE_INTEGER },
  { key: 'cdl',       label: 'CDL expiry',            value: d => daysUntil(d.cdl_expiry) ?? Number.MAX_SAFE_INTEGER },
  { key: 'fee',       label: 'Dispatch fee',          value: d => d.commission_rate ?? -1 },
]

const FILTERS: { key: DutyStatus | 'all' | 'attention'; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'available', label: 'Available' },
  { key: 'on-load', label: 'On a load' },
  { key: 'idle', label: 'Idle' },
  { key: 'off-duty', label: 'Off duty' },
  { key: 'attention', label: 'Need attention' },
]

export default function DriversPage() {
  const [drivers, setDrivers] = useState<ApiDriver[]>([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState<ApiDriver | null>(null)
  const [dutyFilter, setDutyFilter] = useState<DutyStatus | 'all' | 'attention'>('all')
  const [query, setQuery] = useState('')
  const [sortKey, setSortKey] = useState<SortKey>('attention')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')
  const [inviteOpen, setInviteOpen] = useState(false)

  useEffect(() => {
    api.drivers()
      .then(setDrivers)
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: drivers.length, attention: 0 }
    for (const d of drivers) {
      const k = toStatus(d.status)
      c[k] = (c[k] ?? 0) + 1
      if (needsAttention(d)) c.attention += 1
    }
    return c
  }, [drivers])

  const rows = useMemo(() => {
    let out = dutyFilter === 'all'
      ? drivers
      : dutyFilter === 'attention'
        ? drivers.filter(needsAttention)
        : drivers.filter(d => toStatus(d.status) === dutyFilter)
    const q = query.trim().toLowerCase()
    if (q) {
      out = out.filter(d =>
        `${d.full_name} ${d.phone ?? ''} ${d.cdl_number ?? ''} ${d.email ?? ''}`.toLowerCase().includes(q))
    }
    const s = SORTS.find(x => x.key === sortKey) ?? SORTS[0]
    const mul = sortDir === 'asc' ? 1 : -1
    return [...out].sort((a, b) => {
      const av = s.value(a), bv = s.value(b)
      const c = av < bv ? -1 : av > bv ? 1 : 0
      return c !== 0 ? c * mul : a.full_name.localeCompare(b.full_name)
    })
  }, [drivers, dutyFilter, query, sortKey, sortDir])

  return (
    <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1400px]">
      <PageHeader
        eyebrow="Fleet"
        title="Drivers"
        subtitle={loading
          ? 'Loading the roster.'
          : `${drivers.length} in the fleet. Anyone out of contact or with a CDL about to lapse is flagged.`}
        right={
          <button type="button" onClick={() => setInviteOpen(true)} className={btn.primary}>
            <Send size={15} /> Invite to driver app
          </button>
        }
      />

      <StatRow items={[
        { value: counts.available ?? 0, label: 'available', color: counts.available ? tone.success : undefined },
        { value: counts['on-load'] ?? 0, label: 'on a load' },
        { value: counts['off-duty'] ?? 0, label: 'off duty' },
        { value: counts.attention, label: 'need attention', color: counts.attention ? tone.warning : undefined },
      ]} />

      {/* Toolbar: quiet chips, search, sort */}
      <div className="flex flex-wrap items-center gap-3 mt-7 mb-3">
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter by status">
          {FILTERS.map(f => (
            <button
              key={f.key}
              type="button"
              onClick={() => setDutyFilter(f.key)}
              aria-pressed={dutyFilter === f.key}
              className={cn(
                'h-8 px-3 rounded-lg text-[14.5px] transition-colors',
                dutyFilter === f.key
                  ? 'bg-raised text-accent font-medium'
                  : 'text-t-subtle hover:text-t-primary hover:bg-raised/60',
              )}
            >
              {f.label}
              <span className="ml-1.5 tabular-nums opacity-60">{counts[f.key] ?? 0}</span>
            </button>
          ))}
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <label className="relative flex-1 min-w-0 sm:flex-none">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-t-subtle pointer-events-none" />
            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Search name, phone, CDL…"
              aria-label="Search name, phone, CDL"
              className="h-9 w-full sm:w-64 rounded-lg border border-border bg-card pl-9 pr-8 text-[14.5px] text-t-primary placeholder:text-subtle focus:outline-none focus:border-accent/60"
            />
            {query && (
              <button type="button" onClick={() => setQuery('')} aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-t-subtle hover:text-t-primary">
                <X size={12} />
              </button>
            )}
          </label>
          <select
            value={sortKey}
            onChange={e => { setSortKey(e.target.value as SortKey); setSortDir('asc') }}
            aria-label="Sort drivers"
            className="h-9 rounded-lg border border-border bg-card px-2.5 text-[14.5px] text-t-muted focus:outline-none focus:border-accent/60"
          >
            {SORTS.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
          <button
            type="button"
            onClick={() => setSortDir(d => (d === 'asc' ? 'desc' : 'asc'))}
            aria-label={sortDir === 'asc' ? 'Sorted ascending' : 'Sorted descending'}
            title={sortDir === 'asc' ? 'Ascending' : 'Descending'}
            className="h-9 w-9 rounded-lg border border-border bg-card text-t-muted hover:bg-raised text-[14.5px]"
          >
            {sortDir === 'asc' ? '↑' : '↓'}
          </button>
        </div>
      </div>

      <Panel>
        {loading ? (
          Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 px-4 py-3.5">
              <div className="w-9 h-9 rounded-full skeleton" />
              <div className="flex-1 space-y-2">
                <div className="h-3 w-40 rounded skeleton" />
                <div className="h-2.5 w-28 rounded skeleton" />
              </div>
              <div className="h-3 w-24 rounded skeleton" />
            </div>
          ))
        ) : rows.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="font-display text-[27px] text-t-primary">
              {drivers.length === 0 ? 'No drivers yet' : 'No drivers match'}
            </p>
            <p className="text-[15px] text-t-subtle mt-1">
              {drivers.length === 0
                ? 'Drivers added to your carrier show up here.'
                : 'Clear the search or pick a different status.'}
            </p>
          </div>
        ) : rows.map(d => <DriverRow key={d.id} d={d} onOpen={() => setSelected(d)} />)}
      </Panel>

      <SlideOut
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected?.full_name ?? ''}
        subtitle={selected ? STATUS_META[toStatus(selected.status)].label : undefined}
      >
        {selected && <DriverDetail driver={selected} />}
      </SlideOut>

      <InviteModal open={inviteOpen} onClose={() => setInviteOpen(false)} drivers={drivers} />
    </div>
  )
}

function DriverRow({ d, onOpen }: { d: ApiDriver; onOpen: () => void }) {
  const meta = STATUS_META[toStatus(d.status)]
  const stale = gpsStale(d)
  const days = daysUntil(d.cdl_expiry)
  const expired = days !== null && days < 0
  const soon = days !== null && days >= 0 && days <= 30
  const ring = toStatus(d.status) === 'off-duty' ? undefined : meta.color

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen() } }}
      className="flex items-center gap-3 md:gap-4 px-4 min-h-[60px] py-2.5 cursor-pointer hover:bg-raised/70 transition-colors focus:outline-none focus-visible:bg-raised"
    >
      <Avatar initials={mkInitials(d.full_name)} ring={ring} size={36} />

      <div className="min-w-0 flex-1">
        <p className="truncate text-[15.5px] font-medium text-t-primary">{d.full_name}</p>
        <p className={cn('truncate text-[14px] mt-0.5', stale ? 'text-warning' : 'text-t-subtle')}>
          {pingLine(d)}
        </p>
      </div>

      {/* CDL */}
      <div className="hidden md:block w-48 shrink-0">
        {d.cdl_number ? (
          <>
            <p className="font-mono text-[13.5px] text-t-muted truncate">
              {d.cdl_number}{d.cdl_state ? ` · ${d.cdl_state}` : ''}
            </p>
            <div className="mt-0.5">
              {expired
                ? <StatusDot color={tone.error} label="CDL expired" />
                : soon
                  ? <StatusDot color={tone.warning} label={`CDL expires in ${days}d`} />
                  : <span className="text-[13.5px] text-t-subtle">{d.cdl_expiry ? `Valid to ${new Date(d.cdl_expiry).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}` : 'No expiry on file'}</span>}
            </div>
          </>
        ) : (
          <p className="text-[14px] text-t-subtle">No CDL on file</p>
        )}
      </div>

      {/* Fee */}
      <div className="hidden lg:block w-24 shrink-0 text-right">
        {d.commission_rate != null
          ? <p className="text-[14.5px] text-t-muted"><span className="tabular-nums text-t-primary">{d.commission_rate}%</span> fee</p>
          : <p className="text-[14px] text-t-subtle">No fee set</p>}
      </div>

      <div className="shrink-0 md:w-28">
        <StatusDot color={meta.color} label={meta.label} />
      </div>

      <div className="hidden sm:flex w-[72px] shrink-0 items-center justify-end gap-1">
        {d.phone && (
          <>
            <a
              href={`tel:${d.phone}`}
              onClick={e => e.stopPropagation()}
              aria-label={`Call ${d.full_name}`}
              className="p-2 rounded-lg text-t-subtle hover:text-accent hover:bg-raised transition-colors"
            >
              <Phone size={15} />
            </a>
            <a
              href={`sms:${d.phone}`}
              onClick={e => e.stopPropagation()}
              aria-label={`Message ${d.full_name}`}
              className="p-2 rounded-lg text-t-subtle hover:text-accent hover:bg-raised transition-colors"
            >
              <MessageSquare size={15} />
            </a>
          </>
        )}
      </div>
    </div>
  )
}

/** Sends a driver the SMS with the driver-app link (POST /operator/drivers/{id}/invite). */
function useInvite(driverId: string) {
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [error, setError] = useState<string | null>(null)
  async function send() {
    setState('sending'); setError(null)
    try { await api.inviteDriver(driverId); setState('sent') }
    catch (e) { setState('idle'); setError((e as Error).message || 'Could not send the invite. Check the Twilio setup.') }
  }
  return { state, error, send }
}

function InviteModal({ open, onClose, drivers }: { open: boolean; onClose: () => void; drivers: ApiDriver[] }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Invite to driver app"
      subtitle="Each driver gets a text with the app link and how to sign in."
      width="max-w-lg"
      footer={<button type="button" onClick={onClose} className={btn.secondary}>Done</button>}
    >
      <div className="max-h-[60vh] overflow-y-auto">
        {drivers.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <p className="font-display text-[24px] text-t-primary">No drivers yet</p>
            <p className="text-[15px] text-t-subtle mt-1">Drivers added to your carrier can be invited from here.</p>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {drivers.map(d => <InviteRow key={d.id} d={d} />)}
          </div>
        )}
      </div>
    </Modal>
  )
}

function InviteRow({ d }: { d: ApiDriver }) {
  const { state, error, send } = useInvite(d.id)
  return (
    <div className="flex items-center gap-3 px-5 py-3">
      <Avatar initials={mkInitials(d.full_name)} size={32} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15.5px] font-medium text-t-primary">{d.full_name}</p>
        <p className={cn('truncate text-[14px] mt-0.5', error ? 'text-danger' : 'text-t-subtle')}>
          {error ?? (d.phone || 'No phone number on file')}
        </p>
      </div>
      {state === 'sent' ? (
        <StatusDot color={tone.success} label="Invite sent" />
      ) : (
        <button type="button" onClick={send} disabled={!d.phone || state === 'sending'}
          className={cn(btn.secondary, 'h-8 px-3 text-[14.5px]')}>
          {state === 'sending' ? 'Sending…' : 'Send invite'}
        </button>
      )}
    </div>
  )
}

function DetailRow({ label, children, mono }: { label: string; children: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 px-4 py-3">
      <dt className="text-[14.5px] text-t-subtle shrink-0">{label}</dt>
      <dd className={cn('text-[15px] text-t-primary text-right min-w-0 break-words', mono && 'font-mono text-[14px]')}>{children}</dd>
    </div>
  )
}

function DriverDetail({ driver }: { driver: ApiDriver }) {
  const mins = minutesSince(driver.last_ping)
  const cdlDays = daysUntil(driver.cdl_expiry)
  const meta = STATUS_META[toStatus(driver.status)]
  const invite = useInvite(driver.id)
  const src = gpsLabel(driver.gps_source)

  return (
    <div className="flex flex-col min-h-full">
      <div className="px-6 pt-6 pb-2 space-y-5 flex-1">
        <div className="flex items-center gap-4">
          <Avatar initials={mkInitials(driver.full_name)} ring={toStatus(driver.status) === 'off-duty' ? undefined : meta.color} size={52} />
          <div className="min-w-0">
            <StatusDot color={meta.color} label={meta.label} />
            <p className={cn('text-[14.5px] mt-1 truncate', gpsStale(driver) ? 'text-warning' : 'text-t-subtle')}>{pingLine(driver)}</p>
          </div>
        </div>

        {needsAttention(driver) && (
          <div className="rounded-xl border border-warning/30 bg-warning/[0.08] px-4 py-3 space-y-1">
            <p className="eyebrow !text-warning">Needs attention</p>
            {gpsStale(driver) && (
              <p className="text-[14.5px] text-t-muted">No position for {relTime(mins).toLowerCase()} while on duty.</p>
            )}
            {cdlExpiringSoon(driver) && (
              <p className="text-[14.5px] text-t-muted">
                {cdlDays !== null && cdlDays < 0 ? 'CDL has expired.' : `CDL expires in ${cdlDays} days.`}
              </p>
            )}
          </div>
        )}

        <div>
          <p className="eyebrow mb-2 px-1">Status</p>
          <Panel>
            <DetailRow label="Duty status">{meta.label}</DetailRow>
            <DetailRow label="Load status">{driver.load_status ? driver.load_status.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()) : '—'}</DetailRow>
            <DetailRow label="Last position">{`${relTime(mins)}${src ? ` · ${src === 'Phone' ? 'phone GPS' : 'SMS'}` : ''}`}</DetailRow>
            <DetailRow label="Coordinates" mono={driver.lat != null && driver.lng != null}>
              {driver.lat != null && driver.lng != null
                ? `${driver.lat.toFixed(4)}, ${driver.lng.toFixed(4)}`
                : <span className="text-t-subtle font-sans">No position reported</span>}
            </DetailRow>
          </Panel>
        </div>

        <div>
          <p className="eyebrow mb-2 px-1">Contact</p>
          <Panel>
            <DetailRow label="Phone" mono={!!driver.phone}>{driver.phone || '—'}</DetailRow>
            <DetailRow label="Email">{driver.email || '—'}</DetailRow>
            <DetailRow label="Language">{driver.preferred_language === 'es' ? 'Spanish' : 'English'}</DetailRow>
          </Panel>
        </div>

        <div>
          <p className="eyebrow mb-2 px-1">Credentials and pay</p>
          <Panel>
            <DetailRow label="CDL" mono={!!driver.cdl_number}>
              {driver.cdl_number ? `${driver.cdl_number}${driver.cdl_state ? ` · ${driver.cdl_state}` : ''}` : '—'}
            </DetailRow>
            <DetailRow label="CDL expires">
              {driver.cdl_expiry ? (
                <span className="inline-flex items-center gap-2">
                  {new Date(driver.cdl_expiry).toLocaleDateString()}
                  {cdlDays !== null && (cdlDays < 0
                    ? <StatusDot color={tone.error} label="Expired" />
                    : cdlDays <= 30
                      ? <StatusDot color={tone.warning} label={`${cdlDays} days`} />
                      : <span className="text-t-subtle">· {cdlDays} days</span>)}
                </span>
              ) : '—'}
            </DetailRow>
            <DetailRow label="Dispatch fee">{driver.commission_rate != null ? `${driver.commission_rate}%` : 'Not set'}</DetailRow>
            <DetailRow label="ELD">{driver.eld_provider ? driver.eld_provider.toUpperCase() : '—'}</DetailRow>
          </Panel>
        </div>

        <TaxIdEditor driver={driver} />

        <p className="text-[13.5px] text-t-subtle flex items-center gap-1.5 px-1">
          <Truck size={12} />
          Assigned loads and settlement history live on the Loads and Payroll pages.
        </p>
      </div>

      {/* Footer actions */}
      <div className="sticky bottom-0 border-t border-border bg-bg/95 backdrop-blur px-6 py-4 space-y-2">
        {invite.error && <p className="text-[14px] text-danger">{invite.error}</p>}
        <div className="flex flex-wrap gap-2">
          {driver.phone && (
            <>
              <a href={`tel:${driver.phone}`} className={cn(btn.primary, 'flex-1')}>
                <Phone size={15} /> Call
              </a>
              <a href={`sms:${driver.phone}`} className={cn(btn.secondary, 'flex-1')}>
                <MessageSquare size={15} /> Message
              </a>
            </>
          )}
          {driver.lat != null && driver.lng != null && (
            <a href={`https://www.google.com/maps?q=${driver.lat},${driver.lng}`} target="_blank" rel="noreferrer" className={btn.secondary}>
              <MapPin size={15} /> Map
            </a>
          )}
        </div>
        {driver.phone && (
          <button type="button" onClick={invite.send} disabled={invite.state !== 'idle'} className={cn(btn.ghost, 'w-full')}>
            <Send size={14} />
            {invite.state === 'sent' ? 'Invite sent' : invite.state === 'sending' ? 'Sending…' : 'Invite to driver app'}
          </button>
        )}
      </div>
    </div>
  )
}

/** Masked SSN/EIN printed on this driver's settlements. Only the last four digits are ever sent or stored. */
function TaxIdEditor({ driver }: { driver: ApiDriver }) {
  const [kind, setKind] = useState<'ssn' | 'ein'>(driver.tax_id_type ?? 'ssn')
  const [last4, setLast4] = useState(driver.tax_id_last4 ?? '')
  const [saved, setSaved] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    if (last4 && !/^\d{4}$/.test(last4)) { setError('Enter exactly 4 digits.'); return }
    setBusy(true); setError(null)
    try {
      const r = await api.setDriverTaxId(driver.id, last4 ? kind : null, last4 || null)
      driver.tax_id_type = last4 ? kind : null
      driver.tax_id_last4 = last4 || null
      setSaved(r.tax_id_masked ?? 'Cleared')
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }

  return (
    <div>
      <p className="eyebrow mb-2 px-1">Tax ID on settlements</p>
      <Panel>
        <div className="p-4 space-y-2.5">
          <div className="flex gap-2">
            <select value={kind} onChange={e => setKind(e.target.value as 'ssn' | 'ein')}
              aria-label="Tax ID type"
              className="h-9 rounded-lg border border-border bg-bg px-2 text-[14.5px] text-t-primary focus:border-accent/60 focus:outline-none">
              <option value="ssn">SSN</option>
              <option value="ein">EIN</option>
            </select>
            <input value={last4} onChange={e => { setLast4(e.target.value.replace(/\D/g, '').slice(0, 4)); setSaved(null) }}
              inputMode="numeric" maxLength={4} placeholder="Last 4 digits" aria-label="Last 4 digits"
              className="h-9 flex-1 min-w-0 rounded-lg border border-border bg-bg px-3 text-[14.5px] font-mono tracking-widest text-t-primary placeholder:text-subtle placeholder:font-sans placeholder:tracking-normal focus:border-accent/60 focus:outline-none" />
            <button onClick={save} disabled={busy} className={cn(btn.secondary, 'h-9 px-3 text-[14.5px]')}>
              {busy ? 'Saving…' : 'Save'}
            </button>
          </div>
          <p className="text-[13.5px] text-t-subtle">
            {error ? <span className="text-danger">{error}</span>
              : saved ? `Saved. Settlements will show ${saved}.`
              : 'Only the last 4 digits are stored, and statements print them masked.'}
          </p>
        </div>
      </Panel>
    </div>
  )
}
