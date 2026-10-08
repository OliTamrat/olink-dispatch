'use client'

import { tone, alpha } from '@/lib/palette'
import { useEffect, useMemo, useState } from 'react'
import {
  Truck, Phone, MessageSquare, MapPin, AlertTriangle, Wifi, WifiOff, Radio,
} from 'lucide-react'
import { api, type ApiDriver } from '@/lib/api'
import { cn } from '@/lib/utils'
import DataTable, { type Column } from '@/components/DataTable'
import SlideOut from '@/components/SlideOut'

/**
 * Fleet roster.
 *
 * Rebuilt from a three-across card grid. Cards read well at 8 drivers and fail
 * at 80: they put a screen-height between one driver and the next, cannot be
 * sorted, and gave every driver the same visual weight whether they were
 * running fine or three days out of contact.
 *
 * The columns are the questions a dispatcher actually asks — who is free, who
 * is out of contact, whose CDL is about to expire — and every one is a field
 * the API already returned. The old page hardcoded `cdl: '—'`, `miles: 0` and
 * `thisWeek: $0` on top of live data, and drew a sparkline seeded from a hash
 * of the driver's id: seven bars of noise, per driver, that looked like a
 * performance trend.
 */

type DutyStatus = 'on-load' | 'available' | 'idle' | 'off-duty'

const STATUS_META: Record<DutyStatus, { label: string; color: string }> = {
  'on-load':   { label: 'On load',   color: tone.info },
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

function initials(name: string): string {
  return name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()
}

export default function DriversPage() {
  const [drivers, setDrivers] = useState<ApiDriver[]>([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState<ApiDriver | null>(null)
  const [dutyFilter, setDutyFilter] = useState<DutyStatus | 'all'>('all')

  useEffect(() => {
    api.drivers()
      .then(setDrivers)
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: drivers.length }
    for (const d of drivers) {
      const k = toStatus(d.status)
      c[k] = (c[k] ?? 0) + 1
    }
    return c
  }, [drivers])

  const rows = useMemo(
    () => (dutyFilter === 'all' ? drivers : drivers.filter(d => toStatus(d.status) === dutyFilter)),
    [drivers, dutyFilter],
  )

  const columns: Column<ApiDriver>[] = useMemo(() => [
    {
      key: 'name',
      header: 'Driver',
      sortValue: d => d.full_name,
      render: d => {
        const meta = STATUS_META[toStatus(d.status)]
        return (
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="w-7 h-7 rounded-full border flex items-center justify-center text-[10px] font-bold shrink-0"
              style={{ borderColor: meta.color, color: meta.color }}
            >
              {initials(d.full_name)}
            </span>
            <span className="truncate font-medium text-t-primary">{d.full_name}</span>
          </div>
        )
      },
    },
    {
      key: 'status',
      header: 'Status',
      width: 'w-28',
      sortValue: d => STATUS_META[toStatus(d.status)].label,
      render: d => {
        const meta = STATUS_META[toStatus(d.status)]
        return (
          <span
            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-medium"
            style={{ background: `${alpha(meta.color, 0.1)}`, color: meta.color }}
          >
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: meta.color }} />
            {meta.label}
          </span>
        )
      },
    },
    {
      key: 'ping',
      header: 'Last seen',
      width: 'w-32',
      // Never-seen sorts as the worst, not as zero.
      sortValue: d => minutesSince(d.last_ping) ?? Number.MAX_SAFE_INTEGER,
      render: d => {
        const mins = minutesSince(d.last_ping)
        const stale = gpsStale(d)
        const Icon = d.gps_source === 'sms' ? Radio : mins === null ? WifiOff : Wifi
        return (
          <span className={cn('inline-flex items-center gap-1.5', stale ? 'text-idle' : 'text-t-muted')}>
            <Icon size={12} className="shrink-0" />
            {relTime(mins)}
          </span>
        )
      },
    },
    {
      key: 'source',
      header: 'GPS',
      width: 'w-24',
      secondary: true,
      sortValue: d => d.gps_source ?? 'none',
      render: d => (
        <span className="text-[12px] text-t-subtle">
          {d.gps_source === 'pwa' ? 'Phone' : d.gps_source === 'sms' ? 'SMS' : '—'}
        </span>
      ),
    },
    {
      key: 'cdl',
      header: 'CDL',
      width: 'w-40',
      secondary: true,
      sortValue: d => daysUntil(d.cdl_expiry) ?? Number.MAX_SAFE_INTEGER,
      render: d => {
        if (!d.cdl_number) return <span className="text-t-subtle">—</span>
        const days = daysUntil(d.cdl_expiry)
        const expired = days !== null && days < 0
        const soon = days !== null && days >= 0 && days <= 30
        return (
          <span className="inline-flex items-center gap-1.5">
            <span className="font-mono text-[12px] text-t-muted">
              {d.cdl_number}{d.cdl_state ? ` · ${d.cdl_state}` : ''}
            </span>
            {(expired || soon) && (
              <span className={cn('text-[11px] font-medium', expired ? 'text-critical' : 'text-idle')}>
                {expired ? 'expired' : `${days}d`}
              </span>
            )}
          </span>
        )
      },
    },
    {
      key: 'rate',
      header: 'Fee',
      width: 'w-20',
      numeric: true,
      secondary: true,
      sortValue: d => d.commission_rate ?? -1,
      render: d => (
        d.commission_rate != null
          ? <span className="text-t-muted">{d.commission_rate}%</span>
          : <span className="text-t-subtle">—</span>
      ),
    },
    {
      key: 'contact',
      header: '',
      width: 'w-20',
      render: d => (
        <div className="flex items-center gap-1 justify-end">
          {d.phone && (
            <>
              <a
                href={`tel:${d.phone}`}
                onClick={e => e.stopPropagation()}
                aria-label={`Call ${d.full_name}`}
                className="p-1.5 rounded text-t-subtle hover:text-cyan hover:bg-raised transition-colors"
              >
                <Phone size={13} />
              </a>
              <a
                href={`sms:${d.phone}`}
                onClick={e => e.stopPropagation()}
                aria-label={`Message ${d.full_name}`}
                className="p-1.5 rounded text-t-subtle hover:text-cyan hover:bg-raised transition-colors"
              >
                <MessageSquare size={13} />
              </a>
            </>
          )}
        </div>
      ),
    },
  ], [])

  const FILTERS: { key: DutyStatus | 'all'; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'available', label: 'Available' },
    { key: 'on-load', label: 'On load' },
    { key: 'idle', label: 'Idle' },
    { key: 'off-duty', label: 'Off duty' },
  ]

  return (
    <div className="flex flex-col h-screen">
      <header className="border-b border-border px-6 py-4 shrink-0">
        <h1 className="font-display text-[30px] leading-[1.1] text-t-primary">Drivers</h1>
        <p className="text-xs text-t-subtle mt-0.5">
          {drivers.length} in the fleet · sorted so anything needing action sits on top
        </p>
      </header>

      <div className="flex-1 min-h-0">
        <DataTable
          rows={rows}
          columns={columns}
          rowKey={d => d.id}
          onRowClick={setSelected}
          loading={loading}
          searchText={d => `${d.full_name} ${d.phone ?? ''} ${d.cdl_number ?? ''} ${d.email ?? ''}`}
          searchPlaceholder="Search name, phone, CDL…"
          attention={needsAttention}
          attentionLabel="need attention"
          emptyTitle="No drivers match"
          emptyHint="Clear the search or pick a different duty status."
          toolbar={
            <div className="flex items-center gap-1">
              {FILTERS.map(f => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setDutyFilter(f.key)}
                  aria-pressed={dutyFilter === f.key}
                  className={cn(
                    'px-2.5 py-1.5 rounded-md text-[12px] font-medium transition-colors',
                    dutyFilter === f.key
                      ? 'bg-cyan/15 text-cyan'
                      : 'text-t-muted hover:text-t-primary hover:bg-raised',
                  )}
                >
                  {f.label}
                  {counts[f.key] != null && (
                    <span className="ml-1.5 tabular-nums opacity-60">{counts[f.key]}</span>
                  )}
                </button>
              ))}
            </div>
          }
        />
      </div>

      <SlideOut
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected?.full_name ?? ''}
        subtitle={selected ? STATUS_META[toStatus(selected.status)].label : undefined}
      >
        {selected && <DriverDetail driver={selected} />}
      </SlideOut>
    </div>
  )
}

function DriverDetail({ driver }: { driver: ApiDriver }) {
  const mins = minutesSince(driver.last_ping)
  const cdlDays = daysUntil(driver.cdl_expiry)

  const rows: { label: string; value: React.ReactNode }[] = [
    { label: 'Phone', value: driver.phone || '—' },
    { label: 'Email', value: driver.email || '—' },
    { label: 'Duty status', value: STATUS_META[toStatus(driver.status)].label },
    { label: 'Load status', value: driver.load_status ?? '—' },
    { label: 'Last position', value: `${relTime(mins)}${driver.gps_source ? ` · ${driver.gps_source === 'pwa' ? 'phone GPS' : 'SMS'}` : ''}` },
    {
      label: 'Coordinates',
      value: driver.lat != null && driver.lng != null
        ? `${driver.lat.toFixed(4)}, ${driver.lng.toFixed(4)}`
        : 'No position reported',
    },
    { label: 'CDL', value: driver.cdl_number ? `${driver.cdl_number}${driver.cdl_state ? ` · ${driver.cdl_state}` : ''}` : '—' },
    {
      label: 'CDL expires',
      value: driver.cdl_expiry
        ? `${new Date(driver.cdl_expiry).toLocaleDateString()}${cdlDays !== null ? ` · ${cdlDays < 0 ? 'expired' : `${cdlDays} days`}` : ''}`
        : '—',
    },
    { label: 'Dispatch fee', value: driver.commission_rate != null ? `${driver.commission_rate}%` : 'Not set' },
    { label: 'ELD', value: driver.eld_provider ? driver.eld_provider.toUpperCase() : '—' },
    { label: 'Language', value: driver.preferred_language === 'es' ? 'Spanish' : 'English' },
  ]

  return (
    <div className="p-6 space-y-5">
      {needsAttention(driver) && (
        <div className="flex items-start gap-2 rounded-lg border border-idle/30 bg-idle/10 px-3 py-2.5">
          <AlertTriangle size={14} className="text-idle mt-0.5 shrink-0" />
          <div className="text-[13px] text-idle space-y-1">
            {gpsStale(driver) && (
              <p>No position for {relTime(mins).toLowerCase()} while on duty.</p>
            )}
            {cdlExpiringSoon(driver) && (
              <p>
                {cdlDays !== null && cdlDays < 0
                  ? 'CDL has expired.'
                  : `CDL expires in ${cdlDays} days.`}
              </p>
            )}
          </div>
        </div>
      )}

      <div className="flex gap-2">
        {driver.phone && (
          <>
            <a
              href={`tel:${driver.phone}`}
              className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-md bg-cyan text-accent-ink text-[13px] font-medium hover:bg-cyan/90 transition-colors"
            >
              <Phone size={13} /> Call
            </a>
            <a
              href={`sms:${driver.phone}`}
              className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-md border border-border text-t-muted text-[13px] hover:text-t-primary hover:bg-raised transition-colors"
            >
              <MessageSquare size={13} /> Message
            </a>
          </>
        )}
        {driver.lat != null && driver.lng != null && (
          <a
            href={`https://www.google.com/maps?q=${driver.lat},${driver.lng}`}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border border-border text-t-muted text-[13px] hover:text-t-primary hover:bg-raised transition-colors"
          >
            <MapPin size={13} /> Map
          </a>
        )}
      </div>

      <dl className="rounded-lg border border-border overflow-hidden">
        {rows.map((r, i) => (
          <div
            key={r.label}
            className={cn(
              'flex items-baseline justify-between gap-4 px-4 py-2.5 text-[13px]',
              i > 0 && 'border-t border-border/60',
            )}
          >
            <dt className="text-t-subtle shrink-0">{r.label}</dt>
            <dd className="text-t-primary text-right">{r.value}</dd>
          </div>
        ))}
      </dl>

      <TaxIdEditor driver={driver} />

      <p className="text-[11px] text-t-subtle flex items-center gap-1.5">
        <Truck size={11} />
        Assigned loads and settlement history live on the Loads and Payroll pages.
      </p>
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
    <div className="rounded-lg border border-border p-4 space-y-2">
      <p className="text-[12px] font-semibold text-t-primary">Tax ID on settlements</p>
      <div className="flex gap-2">
        <select value={kind} onChange={e => setKind(e.target.value as 'ssn' | 'ein')}
          className="rounded-md border border-border bg-surface px-2 py-1.5 text-[13px] text-t-primary focus:border-cyan focus:outline-none">
          <option value="ssn">SSN</option>
          <option value="ein">EIN</option>
        </select>
        <input value={last4} onChange={e => { setLast4(e.target.value.replace(/\D/g, '').slice(0, 4)); setSaved(null) }}
          inputMode="numeric" maxLength={4} placeholder="Last 4 digits"
          className="flex-1 min-w-0 rounded-md border border-border bg-surface px-3 py-1.5 text-[13px] font-mono tracking-widest text-t-primary placeholder-t-subtle focus:border-cyan focus:outline-none" />
        <button onClick={save} disabled={busy}
          className="px-3 py-1.5 rounded-md bg-cyan text-accent-ink text-[12px] font-semibold hover:opacity-90 disabled:opacity-40">
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
      <p className="text-[11px] text-t-subtle">
        {error ? <span className="text-critical">{error}</span>
          : saved ? `Saved — settlements will show ${saved}.`
          : 'Only the last 4 digits are stored, and statements print them masked.'}
      </p>
    </div>
  )
}
