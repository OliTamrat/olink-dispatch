'use client'

/**
 * Renewals: every date that keeps the fleet legal, in one list. CDLs and
 * medical cards for active drivers, registrations and annual inspections for
 * trucks and trailers, the carrier's insurance, and the next service from the
 * service log. Overdue first, then the next 30 days, then dates nobody has
 * entered, then the rest.
 *
 * The office's phones get a push a month, two weeks, a week and a day before
 * each date, on the day, and weekly once it has passed.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { CalendarClock, ChevronRight, Pencil, RefreshCw, ShieldCheck } from 'lucide-react'
import { api, type RenewalItem, type RenewalList, type RenewalState, type StaffRole } from '@/lib/api'
import { t, dateLocale } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { tone } from '@/lib/palette'
import Modal from '@/components/Modal'
import { PageHeader, StatRow, btn } from '@/components/ui'
import { ListCard, Chips, GroupHeader, EmptyState, ErrorBanner, SkeletonRows } from '@/components/ListKit'
import { Field, FormError, Text } from '@/components/FleetForms'
import { STATE_LABEL, UPKEEP_EDITORS, renewalHref, renewalWhat, renewalWhen } from '@/components/Owner'

const STATE_COLOR: Record<RenewalState, string> = {
  overdue: tone.error, soon: tone.warning, missing: tone.muted, later: tone.success,
}
type ChipKey = 'all' | RenewalState

export default function RenewalsPage() {
  const [data, setData] = useState<RenewalList | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [role, setRole] = useState<StaffRole | null>(null)
  const [chip, setChip] = useState<ChipKey>('all')
  const [editingInsurance, setEditingInsurance] = useState(false)

  const load = useCallback(() => {
    setLoading(true)
    api.renewals()
      .then(r => { setData(r); setFailed(false) })
      .catch(() => setFailed(true))
      .finally(() => setLoading(false))
  }, [])
  useEffect(() => { load(); api.me().then(m => setRole(m.role)).catch(() => {}) }, [load])
  const canEdit = !!role && UPKEEP_EDITORS.includes(role)

  const items = useMemo(() => data?.items ?? [], [data])
  const shown = chip === 'all' ? items : items.filter(i => i.state === chip)
  const counts = data?.counts ?? { overdue: 0, soon: 0, missing: 0, later: 0 }

  const date = (s: string | null) => s ? new Date(s + 'T12:00:00').toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric', year: 'numeric' }) : '—'

  const rows: ({ kind: 'group'; s: RenewalState; n: number } | { kind: 'item'; i: RenewalItem })[] = []
  let last = ''
  for (const i of shown) {
    if (i.state !== last) { rows.push({ kind: 'group', s: i.state, n: shown.filter(x => x.state === i.state).length }); last = i.state }
    rows.push({ kind: 'item', i })
  }

  const chips = (['all', 'overdue', 'soon', 'missing', 'later'] as ChipKey[])
    .filter(k => k === 'all' || k === chip || counts[k as RenewalState] > 0)
    .map(k => ({ key: k, label: k === 'all' ? t('All') : t(STATE_LABEL[k as RenewalState]) /* i18n-ok */, count: k === 'all' ? items.length : counts[k as RenewalState] }))

  const subtitle = !data
    ? t('CDLs, medical cards, registrations, inspections, insurance and service, all in one place.')
    : counts.overdue + counts.soon === 0
      ? t('Nothing is due in the next 30 days.')
      : t('{overdue} overdue and {soon} due in the next 30 days.', { overdue: counts.overdue, soon: counts.soon })

  return (
    <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1400px]">
      <PageHeader
        eyebrow={t('Fleet')}
        title={t('Renewals')}
        subtitle={subtitle}
        right={
          <div className="flex items-center gap-2">
            <button type="button" onClick={load} disabled={loading} className={btn.secondary} aria-label={t('Refresh renewals')}>
              <RefreshCw size={14} className={cn(loading && 'animate-spin')} /> <span className="hidden sm:inline">{t('Refresh')}</span>
            </button>
            {canEdit && (
              <button type="button" onClick={() => setEditingInsurance(true)} className={btn.secondary}>
                <ShieldCheck size={15} /> {t('Insurance date')}
              </button>
            )}
          </div>
        }
      />

      <StatRow items={[
        { value: data ? counts.overdue : '—', label: t('overdue'), color: counts.overdue ? tone.error : undefined },
        { value: data ? counts.soon : '—', label: t('due in the next 30 days'), color: counts.soon ? tone.warning : undefined },
        { value: data ? counts.missing : '—', label: t('with no date on file') },
        { value: data?.insurance_expiry ? date(data.insurance_expiry) : '—', label: t('insurance expires') },
      ]} />

      {failed && <div className="mt-6"><ErrorBanner title={t('Renewals didn’t load')} onRetry={load} /></div>}

      <ListCard
        className="mt-7"
        title={t('Dates to keep')}
        ariaLabel={t('Dates to keep')}
        right={items.length > 0 ? <Chips items={chips} value={chip} onChange={k => setChip(k as ChipKey)} label={t('Filter renewals')} /> : undefined}
      >
        {!data ? <SkeletonRows n={6} /> : shown.length === 0 ? (
          <EmptyState icon={CalendarClock} title={t('No dates yet')} body={t('Add CDL and medical card dates on Drivers, registration and inspection on Trucks & trailers, and the next service on the Service log.')} />
        ) : rows.map(r => r.kind === 'group'
          ? <GroupHeader key={'g' + r.s} label={t(STATE_LABEL[r.s]) /* i18n-ok */} count={r.n} color={STATE_COLOR[r.s]} />
          : <RenewalRow key={r.i.key} r={r.i} date={date} onInsurance={canEdit ? () => setEditingInsurance(true) : undefined} />)}
      </ListCard>

      <p className="mt-4 max-w-[75ch] text-[13.5px] text-t-subtle">
        {t('Office phones signed in to the Dispatch app get a reminder a month, two weeks, a week and a day before each date, on the day, and every week after it passes.')}
      </p>

      <InsuranceModal
        open={editingInsurance}
        current={data?.insurance_expiry ?? null}
        onClose={() => setEditingInsurance(false)}
        onSaved={() => { setEditingInsurance(false); load() }}
      />
    </div>
  )
}

function RenewalRow({ r, date, onInsurance }: { r: RenewalItem; date: (s: string | null) => string; onInsurance?: () => void }) {
  const href = r.kind === 'maintenance' ? '/maintenance' : renewalHref(r)
  const color = STATE_COLOR[r.state]
  const subject = r.subject_type === 'truck' ? t('Truck {unit}', { unit: r.subject })
    : r.subject_type === 'trailer' ? t('Trailer {unit}', { unit: r.subject })
      : r.subject
  const inner = (
    <>
      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: color }} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-[15.5px] font-medium text-t-primary truncate">{renewalWhat(r)} · {subject}</p>
        <p className="text-[13.5px] text-t-subtle truncate">{r.due_on ? date(r.due_on) : t('Add the date so you get a reminder.')}</p>
      </div>
      <span className="text-[14px] font-medium shrink-0 tabular-nums" style={{ color: r.state === 'later' ? undefined : color }}>{renewalWhen(r)}</span>
    </>
  )
  const rowCls = 'border-t border-border first:border-t-0 px-4 md:px-5 py-3 flex items-center gap-3'
  if (r.kind === 'insurance' && onInsurance) {
    return (
      <button type="button" onClick={onInsurance} className={cn(rowCls, 'w-full text-left hover:bg-raised/70 transition-colors')}>
        {inner}<Pencil size={14} className="text-t-subtle shrink-0" />
      </button>
    )
  }
  if (href) {
    return (
      <Link href={href} className={cn(rowCls, 'hover:bg-raised/70 transition-colors')}>
        {inner}<ChevronRight size={15} className="text-t-subtle shrink-0" />
      </Link>
    )
  }
  return <div className={rowCls}>{inner}</div>
}

function InsuranceModal({ open, current, onClose, onSaved }: {
  open: boolean; current: string | null; onClose: () => void; onSaved: () => void
}) {
  const [value, setValue] = useState(current ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { if (open) { setValue(current ?? ''); setError(null) } }, [open, current])

  async function save(next: string | null) {
    setBusy(true); setError(null)
    try { await api.setInsuranceExpiry(next); onSaved() }
    catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('Insurance expiry')}
      subtitle={t('The date on your liability insurance certificate. You get a reminder before it runs out.')}
      width="max-w-md"
      footer={<>
        {current && <button type="button" onClick={() => save(null)} disabled={busy} className={cn(btn.secondary, 'mr-auto')}>{t('Clear date')}</button>}
        <button type="button" onClick={onClose} className={btn.secondary}>{t('Cancel')}</button>
        <button type="button" onClick={() => save(value || null)} disabled={busy || !value} className={btn.primary}>{busy ? t('Saving…') : t('Save')}</button>
      </>}
    >
      <form className="px-6 py-5 space-y-4" onSubmit={e => { e.preventDefault(); if (value) save(value) }}>
        <FormError text={error} />
        <Field label={t('Expires on')}>
          <Text value={value} onChange={setValue} type="date" />
        </Field>
      </form>
    </Modal>
  )
}
