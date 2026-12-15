'use client'

/**
 * Profit: what the carrier keeps, per load and per truck, for a period.
 *
 * The server does the math (api/src/services/owner_profit.py) with the same
 * pay rule as pay statements, so the numbers here match what drivers are
 * paid: revenue from the invoice (or the load's charges before it is billed),
 * minus driver pay by each driver's pay type (load pay after the dispatch fee,
 * a percent, by the mile, or a salary for the days in the period), plus weekly
 * deductions drivers pay back, minus factoring, load costs and truck costs.
 * Fleet-card fuel a driver pays back is shown but not subtracted; fuel the
 * company pays for its drivers is a cost.
 *
 * Truck costs are entered here. Only owners and accountants see this page.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Lock, Pencil, Plus, RefreshCw, Trash2, TrendingUp, Wallet } from 'lucide-react'
import { api, type ApiTruck, type ProfitReport, type StaffRole, type TruckCost } from '@/lib/api'
import { t, dateLocale } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { PageHeader, StatRow, btn } from '@/components/ui'
import { ListCard, EmptyState, ErrorBanner, SkeletonRows, Chips } from '@/components/ListKit'
import { RemoveModal } from '@/components/FleetForms'
import { MONEY_VIEWERS, TruckCostFormModal, categoryLabel, repeatsLabel } from '@/components/Owner'

type Preset = 'month' | 'last_month' | 'week' | 'last30' | 'year'
const PRESET_LABEL: Record<Preset, string> = {
  month: 'This month', last_month: 'Last month', week: 'This week', last30: 'Last 30 days', year: 'This year',
}

const iso = (d: Date) => d.toLocaleDateString('en-CA')

function range(p: Preset, now = new Date()): { start: string; end: string } {
  const y = now.getFullYear(), m = now.getMonth()
  switch (p) {
    case 'last_month': return { start: iso(new Date(y, m - 1, 1)), end: iso(new Date(y, m, 0)) }
    case 'week': {
      const monday = new Date(now); monday.setDate(now.getDate() - ((now.getDay() + 6) % 7))
      return { start: iso(monday), end: iso(now) }
    }
    case 'last30': { const s = new Date(now); s.setDate(now.getDate() - 29); return { start: iso(s), end: iso(now) } }
    case 'year': return { start: iso(new Date(y, 0, 1)), end: iso(now) }
    default: return { start: iso(new Date(y, m, 1)), end: iso(now) }
  }
}

/** $1,234 or −$1,234. */
function cash(n: number): string {
  const s = `$${Math.abs(Math.round(n)).toLocaleString('en-US')}`
  return n < 0 && Math.round(n) !== 0 ? `−${s}` : s
}
const perMi = (n: number | null) => (n == null ? '—' : `${n < 0 ? '−' : ''}$${Math.abs(n).toFixed(2)}`)
const signTone = (n: number) => (n < 0 ? 'text-danger' : 'text-t-primary')

type Tab = 'trucks' | 'loads' | 'costs'

export default function ProfitPage() {
  const [role, setRole] = useState<StaffRole | null>(null)
  const [roleKnown, setRoleKnown] = useState(false)
  const [preset, setPreset] = useState<Preset>('month')
  const [report, setReport] = useState<ProfitReport | null>(null)
  const [costs, setCosts] = useState<TruckCost[] | null>(null)
  const [trucks, setTrucks] = useState<ApiTruck[]>([])
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('trucks')
  const [form, setForm] = useState<'add' | TruckCost | null>(null)
  const [removing, setRemoving] = useState<TruckCost | null>(null)

  useEffect(() => {
    api.me().then(m => setRole(m.role)).catch(() => {}).finally(() => setRoleKnown(true))
    api.trucks(true).then(setTrucks).catch(() => {})
  }, [])
  const allowed = !!role && MONEY_VIEWERS.includes(role)
  const period = useMemo(() => range(preset), [preset])

  const load = useCallback(() => {
    if (!allowed) return
    setLoading(true); setFailed(null)
    Promise.all([api.profit(period), api.truckCosts(period)])
      .then(([r, c]) => { setReport(r); setCosts(c.costs) })
      .catch(e => setFailed((e as Error).message))
      .finally(() => setLoading(false))
  }, [allowed, period])
  useEffect(() => { load() }, [load])

  const date = (s: string | null) => s ? new Date(s.length === 10 ? s + 'T12:00:00' : s).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' }) : '—'
  const periodText = `${date(period.start)} – ${date(period.end)}`

  if (roleKnown && !allowed) {
    return (
      <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1400px]">
        <PageHeader eyebrow={t('Fleet')} title={t('Profit')} />
        <ListCard>
          <EmptyState icon={Lock} title={t('Only owners and accountants see profit')} body={t('Ask the owner if you need these numbers.')} />
        </ListCard>
      </div>
    )
  }

  const tot = report?.totals
  const costTotal = tot ? tot.truck_costs + tot.load_costs + tot.factoring + (tot.fuel_cost ?? 0) : 0
  const shownCosts = (costs ?? []).filter(c => c.in_period == null || c.in_period > 0 || c.repeats !== 'once')

  return (
    <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1400px]">
      <PageHeader
        eyebrow={t('Fleet')}
        title={t('Profit')}
        subtitle={t('What you keep after driver pay, factoring and truck costs, by truck and by load.')}
        right={
          <div className="flex items-center gap-2">
            <button type="button" onClick={load} disabled={loading} className={btn.secondary} aria-label={t('Refresh profit')}>
              <RefreshCw size={14} className={cn(loading && 'animate-spin')} /> <span className="hidden sm:inline">{t('Refresh')}</span>
            </button>
            <button type="button" onClick={() => setForm('add')} className={btn.primary}>
              <Plus size={15} /> {t('Add cost')}
            </button>
          </div>
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <Chips
          items={(Object.keys(PRESET_LABEL) as Preset[]).map(k => ({ key: k, label: t(PRESET_LABEL[k]) /* i18n-ok */ }))}
          value={preset}
          onChange={k => setPreset(k as Preset)}
          label={t('Period')}
        />
        <span className="text-[14px] text-t-subtle tabular-nums">{periodText}</span>
      </div>

      {failed && <ErrorBanner title={t('Profit didn’t load')} body={failed} onRetry={load} />}

      <StatRow items={[
        { value: tot ? cash(tot.revenue) : '—', label: t('revenue') },
        { value: tot ? cash(tot.driver_pay + (tot.salaries ?? 0) - tot.deductions) : '—', label: t('driver pay, after deductions') },
        { value: tot ? cash(costTotal) : '—', label: t('costs and factoring') },
        { value: tot ? cash(tot.profit) : '—', label: t('profit'), color: tot && tot.profit < 0 ? 'rgb(var(--error))' : undefined },
        { value: tot ? perMi(tot.profit_per_mile) : '—', label: t('profit per mile') },
      ]} />

      {report?.warnings.map(w => (
        <p key={w.code} className="mt-4 flex items-start gap-2 text-[14px] text-warning">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <span>
            {w.code === 'no_fee_rate'
              ? t('No dispatch fee on file for {names}, so their loads show no profit. Add it on Drivers.', { names: w.drivers.join(', ') })
              : w.code === 'no_pay_rate'
                ? t('No pay rate on file for {names}, so their pay shows as $0 and profit looks higher than it is. Add it on Drivers.', { names: w.drivers.join(', ') })
              : w.code === 'no_miles'
                ? (w.count === 1 ? t('1 load has no miles, so it isn’t in profit per mile.') : t('{n} loads have no miles, so they aren’t in profit per mile.', { n: w.count }))
                : (w.count === 1 ? t('1 load has no truck, so it isn’t in any truck’s numbers.') : t('{n} loads have no truck, so they aren’t in any truck’s numbers.', { n: w.count }))}
          </span>
        </p>
      ))}

      <ListCard
        className="mt-7"
        ariaLabel={t('Profit')}
        right={
          <Chips
            items={[
              { key: 'trucks', label: t('By truck'), count: report?.by_truck.length },
              { key: 'loads', label: t('By load'), count: report?.loads.length },
              { key: 'costs', label: t('Truck costs'), count: costs?.length },
            ]}
            value={tab}
            onChange={k => setTab(k as Tab)}
            label={t('Show')}
          />
        }
      >
        {!report ? <SkeletonRows n={5} /> : tab === 'trucks' ? (
          report.by_truck.length === 0
            ? <EmptyState icon={TrendingUp} title={t('No loads in this period')} body={t('Profit shows once a load is picked up or delivered.')} />
            : <TruckTable rows={report.by_truck} />
        ) : tab === 'loads' ? (
          report.loads.length === 0
            ? <EmptyState icon={TrendingUp} title={t('No loads in this period')} body={t('Profit shows once a load is picked up or delivered.')} />
            : <LoadTable rows={report.loads} date={date} />
        ) : (
          shownCosts.length === 0
            ? <EmptyState icon={Wallet} title={t('No truck costs yet')} body={t('Add truck payments, insurance, repairs and tolls so profit is real.')}
                action={<button type="button" onClick={() => setForm('add')} className={cn(btn.primary, 'mt-2')}><Plus size={15} /> {t('Add cost')}</button>} />
            : <CostList costs={shownCosts} date={date} onEdit={c => setForm(c)} onRemove={setRemoving} />
        )}
      </ListCard>

      {report && report.costs_by_category.length > 0 && tab !== 'loads' && (
        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-[14px] text-t-subtle">
          {report.costs_by_category.map(c => (
            <span key={c.category}>{categoryLabel(c.category)} <span className="text-t-muted tabular-nums">{cash(c.amount)}</span></span>
          ))}
        </div>
      )}

      <div className="mt-8 max-w-[75ch] space-y-1.5 text-[13.5px] text-t-subtle">
        <p>{t('How it is figured: revenue is the invoice total, or the load’s charges before it is invoiced, without lumper. Driver pay follows pay statements, load pay minus the dispatch fee, and weekly deductions drivers pay back are added in.')}</p>
        {tot && ((tot.salaries ?? 0) > 0 || (tot.fuel_cost ?? 0) > 0) && (
          <p>{t('Company drivers are paid their percent or rate per mile on each load. Salaries ({salaries}) and fleet-card fuel the company pays ({fuel}) come off at the truck level.', { salaries: cash(tot.salaries ?? 0), fuel: cash(tot.fuel_cost ?? 0) })}</p>
        )}
        <p>{t('Factoring fees, costs tagged to a load and truck costs come off. Monthly and weekly costs are spread over the days in the period.')}</p>
        {tot && tot.fuel > 0 && <p>{t('Fleet-card fuel this period: {amount}. Drivers pay it back on their statements, so it isn’t subtracted.', { amount: cash(tot.fuel) })}</p>}
      </div>

      <TruckCostFormModal
        open={!!form}
        onClose={() => setForm(null)}
        cost={form && form !== 'add' ? form : null}
        trucks={trucks}
        onSaved={() => { setForm(null); setTab('costs'); load() }}
      />
      <RemoveModal
        note={null}
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={t('Remove this cost?')}
        body={t('It comes off profit for every period. The audit log keeps a record.')}
        confirmLabel={t('Remove cost')}
        onConfirm={async () => {
          if (!removing) return
          await api.deleteTruckCost(removing.id)
          setRemoving(null); load()
        }}
      />
    </div>
  )
}

const TRUCK_COLS = 'grid-cols-[minmax(0,1.4fr)_64px_84px_110px_110px_110px_84px]'

function TruckTable({ rows }: { rows: ProfitReport['by_truck'] }) {
  return (
    <>
      <div className={cn('hidden md:grid gap-4 px-5 py-3 border-b border-border', TRUCK_COLS)}>
        {['Truck', 'Loads', 'Miles', 'Revenue', 'Costs', 'Profit', 'Per mile'].map((h, i) => (
          <p key={h} className={cn('eyebrow', i > 0 && 'text-right')}>{t(h) /* i18n-ok */}</p>
        ))}
      </div>
      {rows.map(r => {
        const costs = r.driver_pay + (r.salaries ?? 0) - r.deductions + r.factoring + r.load_costs + r.truck_costs + (r.fuel_cost ?? 0)
        const name = r.truck_id ? t('Truck {unit}', { unit: r.truck_unit ?? '' }) : t('No truck or whole fleet')
        return (
          <div key={r.truck_id ?? 'none'} className="border-t border-border first:border-t-0">
            <div className="md:hidden px-4 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-[15.5px] font-medium text-t-primary truncate">{name}</span>
                <span className={cn('text-[15.5px] font-semibold tabular-nums', signTone(r.profit))}>{cash(r.profit)}</span>
              </div>
              <p className="mt-1 text-[13.5px] text-t-subtle">
                {[r.loads === 1 ? t('1 load') : t('{n} loads', { n: r.loads }), t('{amount} revenue', { amount: cash(r.revenue) }), r.profit_per_mile != null ? t('{amount} a mile', { amount: perMi(r.profit_per_mile) }) : null].filter(Boolean).join(' · ')}
              </p>
            </div>
            <div className={cn('hidden md:grid gap-4 px-5 min-h-[54px] py-2.5 items-center', TRUCK_COLS)}>
              <div className="min-w-0">
                <p className="text-[15.5px] font-medium text-t-primary truncate">{name}</p>
                {r.truck_costs > 0 && <p className="text-[13px] text-t-subtle">{t('{amount} in truck costs', { amount: cash(r.truck_costs) })}</p>}
              </div>
              <span className="text-right text-[14.5px] text-t-muted tabular-nums">{r.loads}</span>
              <span className="text-right text-[14.5px] text-t-muted tabular-nums">{r.miles ? r.miles.toLocaleString('en-US') : '—'}</span>
              <span className="text-right text-[14.5px] text-t-muted tabular-nums">{cash(r.revenue)}</span>
              <span className="text-right text-[14.5px] text-t-muted tabular-nums">{cash(costs)}</span>
              <span className={cn('text-right text-[15.5px] font-semibold tabular-nums', signTone(r.profit))}>{cash(r.profit)}</span>
              <span className="text-right text-[14.5px] text-t-muted tabular-nums">{perMi(r.profit_per_mile)}</span>
            </div>
          </div>
        )
      })}
    </>
  )
}

const LOAD_COLS = 'grid-cols-[minmax(0,2fr)_100px_100px_100px_100px]'

function LoadTable({ rows, date }: { rows: ProfitReport['loads']; date: (s: string | null) => string }) {
  return (
    <>
      <div className={cn('hidden md:grid gap-4 px-5 py-3 border-b border-border', LOAD_COLS)}>
        {['Load', 'Revenue', 'Driver pay', 'Other costs', 'Profit'].map((h, i) => (
          <p key={h} className={cn('eyebrow', i > 0 && 'text-right')}>{t(h) /* i18n-ok */}</p>
        ))}
      </div>
      {rows.map(r => {
        const lane = [r.pickup_location, r.delivery_location].filter(Boolean).join(' → ')
        const sub = [date(r.pickup_time), r.driver_name, r.truck_unit ? t('Truck {unit}', { unit: r.truck_unit }) : null, r.status === 'cancelled' ? t('Cancelled, fee only') : null].filter(Boolean).join(' · ')
        const other = r.factoring + r.load_costs - r.deductions
        return (
          <div key={r.id} className="border-t border-border first:border-t-0">
            <div className="md:hidden px-4 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-[15.5px] font-medium text-t-primary truncate">{r.load_number || lane || t('Load')}</span>
                <span className={cn('text-[15.5px] font-semibold tabular-nums', signTone(r.profit))}>{cash(r.profit)}</span>
              </div>
              <p className="mt-1 text-[13.5px] text-t-subtle truncate">{sub}</p>
            </div>
            <div className={cn('hidden md:grid gap-4 px-5 min-h-[56px] py-2.5 items-center', LOAD_COLS)}>
              <div className="min-w-0">
                <p className="text-[15.5px] font-medium text-t-primary truncate">{r.load_number ? `${r.load_number} · ${lane}` : lane || t('Load')}</p>
                <p className="text-[13px] text-t-subtle truncate">{sub}</p>
              </div>
              <span className="text-right text-[14.5px] text-t-muted tabular-nums">{cash(r.revenue)}</span>
              <span className="text-right text-[14.5px] text-t-muted tabular-nums">{cash(r.driver_pay)}</span>
              <span className="text-right text-[14.5px] text-t-muted tabular-nums">{cash(other)}</span>
              <span className={cn('text-right text-[15.5px] font-semibold tabular-nums', signTone(r.profit))}>{cash(r.profit)}</span>
            </div>
          </div>
        )
      })}
    </>
  )
}

function CostList({ costs, date, onEdit, onRemove }: {
  costs: TruckCost[]; date: (s: string | null) => string; onEdit: (c: TruckCost) => void; onRemove: (c: TruckCost) => void
}) {
  return (
    <div>
      {costs.map(c => {
        const when = c.repeats === 'once'
          ? date(c.starts_on)
          : c.ends_on ? t('{from} to {to}', { from: date(c.starts_on), to: date(c.ends_on) }) : t('Since {date}', { date: date(c.starts_on) })
        const facts = [
          repeatsLabel(c.repeats),
          when,
          c.load_number ? t('Load {n}', { n: c.load_number }) : c.truck_unit ? t('Truck {unit}', { unit: c.truck_unit }) : t('Whole fleet'),
          c.vendor,
        ].filter(Boolean).join(' · ')
        return (
          <div key={c.id} className="border-t border-border first:border-t-0 px-4 md:px-5 py-3 flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[15.5px] font-medium text-t-primary truncate">{c.label || categoryLabel(c.category)}</p>
              <p className="text-[13.5px] text-t-subtle truncate">{c.label ? `${categoryLabel(c.category)} · ${facts}` : facts}</p>
            </div>
            <div className="text-right shrink-0">
              <p className="text-[15.5px] font-semibold tabular-nums text-t-primary">{cash(c.amount)}</p>
              {c.in_period != null && c.repeats !== 'once' && (
                <p className="text-[12.5px] text-t-subtle tabular-nums">{t('{amount} this period', { amount: cash(c.in_period) })}</p>
              )}
            </div>
            <button type="button" onClick={() => onEdit(c)} className="p-2 rounded-lg text-t-subtle hover:text-t-primary hover:bg-raised" aria-label={t('Edit cost')}>
              <Pencil size={15} />
            </button>
            <button type="button" onClick={() => onRemove(c)} className="p-2 rounded-lg text-t-subtle hover:text-danger hover:bg-raised" aria-label={t('Remove cost')}>
              <Trash2 size={15} />
            </button>
          </div>
        )
      })}
    </div>
  )
}
