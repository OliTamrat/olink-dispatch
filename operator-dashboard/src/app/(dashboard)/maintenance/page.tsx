'use client'

/**
 * Service log: oil changes, PM services, tires, brakes and repairs on each
 * truck and trailer, newest first. A record with a next due date shows on
 * Renewals and the office gets a reminder; a record with a cost counts toward
 * that truck's profit.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pencil, Plus, RefreshCw, Search, Trash2, Wrench } from 'lucide-react'
import { api, type ApiTrailer, type ApiTruck, type ServiceRecord, type StaffRole } from '@/lib/api'
import { t, dateLocale } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { PageHeader, StatRow, btn } from '@/components/ui'
import { ListCard, Toolbar, EmptyState, ErrorBanner, SkeletonRows, matches, type Option } from '@/components/ListKit'
import { RemoveModal, daysTo } from '@/components/FleetForms'
import { SERVICES, ServiceFormModal, UPKEEP_EDITORS, serviceLabel } from '@/components/Owner'

const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`

export default function MaintenancePage() {
  const [records, setRecords] = useState<ServiceRecord[] | null>(null)
  const [trucks, setTrucks] = useState<ApiTruck[]>([])
  const [trailers, setTrailers] = useState<ApiTrailer[]>([])
  const [role, setRole] = useState<StaffRole | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [q, setQ] = useState('')
  const [unit, setUnit] = useState('')
  const [service, setService] = useState('')
  const [form, setForm] = useState<'add' | ServiceRecord | null>(null)
  const [removing, setRemoving] = useState<ServiceRecord | null>(null)

  const load = useCallback(() => {
    setLoading(true)
    api.maintenance()
      .then(r => { setRecords(r.records); setFailed(false) })
      .catch(() => setFailed(true))
      .finally(() => setLoading(false))
  }, [])
  useEffect(() => {
    load()
    api.trucks(true).then(setTrucks).catch(() => {})
    api.trailers(true).then(setTrailers).catch(() => {})
    api.me().then(m => setRole(m.role)).catch(() => {})
  }, [load])
  const canEdit = !!role && UPKEEP_EDITORS.includes(role)

  const unitOf = (r: ServiceRecord) => (r.truck_id ? 'truck:' + r.truck_id : 'trailer:' + r.trailer_id)
  const unitName = (r: ServiceRecord) => r.truck_id
    ? t('Truck {unit}', { unit: r.truck_unit ?? '' })
    : t('Trailer {unit}', { unit: r.trailer_unit ?? '' })

  const all = useMemo(() => records ?? [], [records])
  const shown = useMemo(() => all.filter(r =>
    (!unit || unitOf(r) === unit) &&
    (!service || r.service === service) &&
    matches(q, r.label, r.vendor, r.notes, r.truck_unit, r.trailer_unit, serviceLabel(r.service)),
  ), [all, unit, service, q])

  const unitOptions: Option[] = useMemo(() => {
    const seen = new Map<string, string>()
    for (const r of all) seen.set(unitOf(r), unitName(r))
    return [{ value: '', label: t('All trucks and trailers') }, ...Array.from(seen, ([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label))]
  }, [all])

  const year = new Date().getFullYear()
  const spentThisYear = all.filter(r => r.performed_on.startsWith(String(year))).reduce((s, r) => s + (r.cost ?? 0), 0)
  // The newest record of each service on each unit is the one that sets the next date.
  const latest = useMemo(() => {
    const m = new Map<string, ServiceRecord>()
    for (const r of [...all].sort((a, b) => a.performed_on.localeCompare(b.performed_on))) m.set(unitOf(r) + r.service, r)
    return new Set(Array.from(m.values()).map(r => r.id))
  }, [all])
  const dueSoon = all.filter(r => latest.has(r.id) && r.next_due_on && (daysTo(r.next_due_on) ?? 99) <= 30).length

  const date = (s: string | null) => s ? new Date(s + 'T12:00:00').toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric', year: 'numeric' }) : '—'
  function clearAll() { setQ(''); setUnit(''); setService('') }

  return (
    <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1400px]">
      <PageHeader
        eyebrow={t('Fleet')}
        title={t('Service log')}
        subtitle={t('Every oil change, PM service and repair on your trucks and trailers, with the next one due.')}
        right={
          <div className="flex items-center gap-2">
            <button type="button" onClick={load} disabled={loading} className={btn.secondary} aria-label={t('Refresh service log')}>
              <RefreshCw size={14} className={cn(loading && 'animate-spin')} /> <span className="hidden sm:inline">{t('Refresh')}</span>
            </button>
            {canEdit && (
              <button type="button" onClick={() => setForm('add')} className={btn.primary}>
                <Plus size={15} /> {t('Log service')}
              </button>
            )}
          </div>
        }
      />

      <StatRow items={[
        { value: all.length, label: all.length === 1 ? t('service logged') : t('services logged') },
        { value: dueSoon, label: t('due in the next 30 days'), href: '/renewals', color: dueSoon ? 'rgb(var(--warning))' : undefined },
        { value: money(spentThisYear), label: t('spent on service this year') },
      ]} />

      {failed && <div className="mt-6"><ErrorBanner title={t('Service log didn’t load')} onRetry={load} /></div>}

      <Toolbar
        className="mt-7 mb-3"
        search={{ value: q, onChange: setQ, placeholder: t('Search service, shop or notes') }}
        filters={[
          { key: 'unit', label: t('Truck or trailer'), value: unit, onChange: setUnit, options: unitOptions },
          { key: 'service', label: t('Service'), value: service, onChange: setService, options: [{ value: '', label: t('All services') }, ...SERVICES.map(s => ({ value: s, label: serviceLabel(s) }))] },
        ]}
        onClear={clearAll}
        shown={shown.length}
        total={all.length}
      />

      <ListCard title={t('Service history')} ariaLabel={t('Service history')}>
        {records === null ? <SkeletonRows n={5} /> : shown.length === 0 ? (
          all.length === 0
            ? <EmptyState icon={Wrench} title={t('Nothing logged yet')} body={t('Log oil changes, PM services and repairs here. Add the next due date and you get a reminder.')}
                action={canEdit ? <button type="button" onClick={() => setForm('add')} className={cn(btn.primary, 'mt-2')}><Plus size={15} /> {t('Log service')}</button> : undefined} />
            : <EmptyState icon={Search} title={t('Nothing matches')} body={t('No service matches that search.')} onClear={clearAll} />
        ) : shown.map(r => {
          const days = latest.has(r.id) ? daysTo(r.next_due_on) : null
          const next = [
            r.next_due_on ? t('next {date}', { date: date(r.next_due_on) }) : null,
            r.next_due_miles ? t('next at {n} mi', { n: r.next_due_miles.toLocaleString('en-US') }) : null,
          ].filter(Boolean).join(', ')
          const facts = [unitName(r), date(r.performed_on), r.odometer_miles ? t('{n} mi', { n: r.odometer_miles.toLocaleString('en-US') }) : null, r.vendor].filter(Boolean).join(' · ')
          return (
            <div key={r.id} className="border-t border-border first:border-t-0 px-4 md:px-5 py-3 flex items-center gap-3">
              <span className="w-9 h-9 rounded-xl grid place-items-center bg-accent/10 text-accent shrink-0"><Wrench size={16} /></span>
              <div className="min-w-0 flex-1">
                <p className="text-[15.5px] font-medium text-t-primary truncate">{r.label ? `${serviceLabel(r.service)} · ${r.label}` : serviceLabel(r.service)}</p>
                <p className="text-[13.5px] text-t-subtle truncate">{facts}</p>
                {next && (
                  <p className={cn('text-[13px] truncate', days != null && days < 0 ? 'text-danger' : days != null && days <= 30 ? 'text-warning' : 'text-t-subtle')}>
                    {next}{days != null && days < 0 ? ` · ${t('overdue')}` : ''}
                  </p>
                )}
              </div>
              <span className="text-[15.5px] font-semibold tabular-nums text-t-primary shrink-0">{r.cost != null ? money(r.cost) : '—'}</span>
              {canEdit && (<>
                <button type="button" onClick={() => setForm(r)} className="p-2 rounded-lg text-t-subtle hover:text-t-primary hover:bg-raised" aria-label={t('Edit service')}>
                  <Pencil size={15} />
                </button>
                <button type="button" onClick={() => setRemoving(r)} className="p-2 rounded-lg text-t-subtle hover:text-danger hover:bg-raised" aria-label={t('Remove service')}>
                  <Trash2 size={15} />
                </button>
              </>)}
            </div>
          )
        })}
      </ListCard>

      <ServiceFormModal
        open={!!form}
        onClose={() => setForm(null)}
        record={form && form !== 'add' ? form : null}
        unit={unit || undefined}
        trucks={trucks}
        trailers={trailers}
        onSaved={() => { setForm(null); load() }}
      />
      <RemoveModal
        note={null}
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={t('Remove this service?')}
        body={t('It comes off the log, Renewals and profit. The audit log keeps a record.')}
        confirmLabel={t('Remove service')}
        onConfirm={async () => {
          if (!removing) return
          await api.deleteService(removing.id)
          setRemoving(null); load()
        }}
      />
    </div>
  )
}
