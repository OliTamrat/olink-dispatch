'use client'

import { tone } from '@/lib/palette'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Plus, ChevronLeft, ChevronRight, Search, Map as MapIcon, Route } from 'lucide-react'
import { api, type IftaCalculation, type IftaStateLine, type IftaMileage, type ApiDriver } from '@/lib/api'
import { cn } from '@/lib/utils'
import { PageHeader, StatRow, StatusDot, btn } from '@/components/ui'
import { ListCard, Toolbar, GroupHeader, EmptyState, ErrorBanner, SkeletonRows, matches } from '@/components/ListKit'
import { t } from '@/lib/i18n'

/**
 * Quarterly IFTA fuel tax.
 *
 * The calculation is only as good as its inputs, and both of them start empty:
 * nothing writes per-state mileage automatically, and the jurisdictions' tax
 * rates have to be entered from iftach.org. With neither, every quarter totals
 * $0.00 and looks finished. This page leads with what is missing so the number
 * is never mistaken for a return that is ready to file.
 */

const STATES = [
  'AL', 'AR', 'AZ', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA', 'IA', 'ID', 'IL', 'IN',
  'KS', 'KY', 'LA', 'MA', 'MD', 'ME', 'MI', 'MN', 'MO', 'MS', 'MT', 'NC', 'ND',
  'NE', 'NH', 'NJ', 'NM', 'NV', 'NY', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD',
  'TN', 'TX', 'UT', 'VA', 'VT', 'WA', 'WI', 'WV', 'WY',
]

function currentQuarter(): string {
  const d = new Date()
  return `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`
}

function money(n: number): string {
  return n.toLocaleString(undefined, { style: 'currency', currency: 'USD' })
}

const num = (n: number) => n.toLocaleString()

/* ── the by-state list: chips by what each line still needs ── */

const CHIP_KEYS = ['all', 'missing', 'due', 'credit'] as const
type ChipKey = typeof CHIP_KEYS[number]
const CHIP_LABEL: Record<ChipKey, string> = { all: 'All', missing: 'Needs a rate', due: 'Tax due', credit: 'Credit' }
type SortKey = 'smart' | 'state' | 'tax' | 'miles'

export default function IftaPage() {
  const [quarter, setQuarter] = useState(currentQuarter())
  const [calc, setCalc] = useState<IftaCalculation | null>(null)
  const [drivers, setDrivers] = useState<ApiDriver[]>([])
  const [entries, setEntries] = useState<IftaMileage[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // Mileage entry
  const [mDriver, setMDriver] = useState('')
  const [mState, setMState] = useState('')
  const [mMiles, setMMiles] = useState('')

  // Rate entry
  const [rState, setRState] = useState('')
  const [rRate, setRRate] = useState('')
  const [rSurcharge, setRSurcharge] = useState('')

  // List controls
  const [search, setSearch] = useState('')
  const [chip, setChip] = useState<ChipKey>('all')
  const [fuel, setFuel] = useState('')
  const [sort, setSort] = useState<SortKey>('smart')
  const [entryDriver, setEntryDriver] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [c, d, m] = await Promise.all([
        api.ifta.calculate(quarter),
        api.drivers(),
        // The entries list is a read-out of what was typed in; the page still works without it.
        api.ifta.mileage(quarter).catch(() => null),
      ])
      setCalc(c)
      setDrivers(d)
      setEntries(m)
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [quarter])

  useEffect(() => { load() }, [load])

  async function saveMileage() {
    if (!mDriver || !mState || mMiles === '') return
    setSaving(true)
    setSaveError(null)
    try {
      await api.ifta.saveMileage({
        driver_id: mDriver, quarter, state: mState, miles: Number(mMiles),
      })
      setMMiles('')
      await load()
    } catch (e) { setSaveError((e as Error).message) }
    finally { setSaving(false) }
  }

  async function saveRate() {
    if (!rState || rRate === '') return
    setSaving(true)
    setSaveError(null)
    try {
      await api.ifta.saveTaxRate({
        quarter, state: rState,
        diesel_rate: Number(rRate),
        surcharge: rSurcharge === '' ? 0 : Number(rSurcharge),
      })
      setRRate(''); setRSurcharge('')
      await load()
    } catch (e) { setSaveError((e as Error).message) }
    finally { setSaving(false) }
  }

  const ready = calc?.readiness

  function stepQuarter(delta: number) {
    const m = quarter.match(/^(\d{4})-Q([1-4])$/)
    if (!m) return
    let y = Number(m[1]); let q = Number(m[2]) + delta
    if (q < 1) { q = 4; y -= 1 }
    if (q > 4) { q = 1; y += 1 }
    setQuarter(`${y}-Q${q}`)
  }

  /* ── by-state list ── */
  const states = useMemo(() => calc?.states ?? [], [calc])
  const missingRate = useCallback((st: IftaStateLine) => !!ready?.states_missing_rates.includes(st.state), [ready])
  const chipOf = (st: IftaStateLine, k: ChipKey) =>
    k === 'all' || (k === 'missing' && missingRate(st)) || (k === 'due' && st.tax_due > 0) || (k === 'credit' && st.tax_due < 0)

  const narrowed = useMemo(() => states.filter(st =>
    (!fuel || (fuel === 'bought' ? st.gallons_purchased > 0 : st.gallons_purchased <= 0)) &&
    matches(search, st.state),
  ), [states, fuel, search])

  const counts = useMemo(() => {
    const c: Record<ChipKey, number> = { all: 0, missing: 0, due: 0, credit: 0 }
    for (const st of narrowed) for (const k of CHIP_KEYS) if (chipOf(st, k)) c[k]++
    return c
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [narrowed, missingRate])

  const filtered = useMemo(() => {
    const out = narrowed.filter(st => chipOf(st, chip))
    const by: Record<SortKey, (a: IftaStateLine, b: IftaStateLine) => number> = {
      smart: (a, b) => Number(missingRate(b)) - Number(missingRate(a)) || a.state.localeCompare(b.state),
      state: (a, b) => a.state.localeCompare(b.state),
      tax:   (a, b) => b.tax_due - a.tax_due,
      miles: (a, b) => b.miles - a.miles,
    }
    return [...out].sort(by[sort])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [narrowed, chip, sort, missingRate])

  function clearAll() { setSearch(''); setChip('all'); setFuel('') }

  const chips = CHIP_KEYS
    .filter(k => k === 'all' || k === chip || counts[k] > 0)
    .map(k => ({ key: k, label: t(CHIP_LABEL[k]) /* i18n-ok: chip labels are in the dictionary */, count: counts[k] }))

  const listRows: ({ kind: 'group'; missing: boolean; n: number } | { kind: 'row'; st: IftaStateLine })[] = []
  let last: boolean | null = null
  for (const st of filtered) {
    const m = missingRate(st)
    if (sort === 'smart' && m !== last) {
      listRows.push({ kind: 'group', missing: m, n: filtered.filter(x => missingRate(x) === m).length })
      last = m
    }
    listRows.push({ kind: 'row', st })
  }

  /* ── mileage entries, grouped by driver ── */
  const driverName = useCallback((id: string) => drivers.find(d => d.id === id)?.full_name ?? t('Unknown driver'), [drivers])
  const entryDriverOpts = useMemo(() => {
    const ids = Array.from(new Set((entries ?? []).map(e => e.driver_id)))
    return [{ value: '', label: t('All drivers') }, ...ids.map(id => ({ value: id, label: driverName(id) })).sort((a, b) => a.label.localeCompare(b.label))]
  }, [entries, driverName])
  const shownEntries = useMemo(() => (entries ?? [])
    .filter(e => !entryDriver || e.driver_id === entryDriver)
    .sort((a, b) => driverName(a.driver_id).localeCompare(driverName(b.driver_id)) || a.state.localeCompare(b.state)),
  [entries, entryDriver, driverName])

  const fieldCls = 'h-10 bg-bg border border-border rounded-lg px-3 text-[15.5px] text-t-primary placeholder:text-subtle outline-none focus:border-accent/60 transition-colors'

  return (
    <div className="px-5 md:px-8 py-5 md:py-6 max-w-[1400px]">
      <PageHeader
        eyebrow={t('Fuel tax · {quarter}', { quarter })}
        title={t('IFTA')}
        subtitle={calc ? t('Quarterly fuel tax return for {quarter}, due {deadline}.', { quarter: calc.quarter, deadline: calc.deadline }) : t('Quarterly fuel tax return.')}
        right={
          <div className="flex items-center gap-1 rounded-xl border border-border bg-card/70 p-1">
            <button type="button" aria-label={t('Previous quarter')} onClick={() => stepQuarter(-1)}
              className="h-8 w-8 rounded-lg flex items-center justify-center text-t-muted hover:bg-raised hover:text-t-primary transition-colors">
              <ChevronLeft size={15} />
            </button>
            <input
              aria-label={t('Quarter')}
              value={quarter}
              onChange={e => setQuarter(e.target.value)}
              placeholder="2026-Q3"
              className="bg-transparent h-8 w-[84px] text-center text-[15.5px] text-t-primary tabular-nums outline-none"
            />
            <button type="button" aria-label={t('Next quarter')} onClick={() => stepQuarter(1)}
              className="h-8 w-8 rounded-lg flex items-center justify-center text-t-muted hover:bg-raised hover:text-t-primary transition-colors">
              <ChevronRight size={15} />
            </button>
          </div>
        }
      />

      {error && <ErrorBanner title={t('IFTA didn’t load for {quarter}', { quarter })} body={error} onRetry={load} />}
      {saveError && <ErrorBanner title={t('That didn’t save')} body={saveError} />}

      {loading && !calc ? (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-x-4 gap-y-6 py-1" aria-hidden>
            {[0, 1, 2, 3].map(i => (
              <div key={i} className="space-y-3">
                <div className="h-7 w-24 skeleton rounded" />
                <div className="h-3 w-20 skeleton rounded" />
              </div>
            ))}
          </div>
          <ListCard className="mt-7"><SkeletonRows n={5} /></ListCard>
          <p className="text-[14.5px] text-t-subtle mt-4 px-1">{t('Loading {quarter}…', { quarter })}</p>
        </>
      ) : !calc ? null : (
        <>
          {/* Readiness leads. The total means nothing until this is clear. */}
          <div>
            {ready && !ready.complete ? (
              <div className="rounded-[20px] border border-warning/30 bg-warning/[0.06] px-4 md:px-5 py-4">
                <StatusDot color={tone.warning} label={t('Not ready to file')} />
                <p className="text-[16.5px] font-medium text-t-primary mt-2">{t('This return is missing inputs')}</p>
                <ul className="mt-2 space-y-1">
                  {ready.blockers.map((b, i) => (
                    <li key={i} className="text-[15px] text-t-muted leading-relaxed flex gap-2">
                      <span className="text-t-subtle">–</span><span>{b}</span>
                    </li>
                  ))}
                </ul>
                <p className="text-[14px] text-t-subtle mt-3">
                  {t('The totals below are computed from whatever data exists. With inputs missing they are not a filing figure.')}
                </p>
              </div>
            ) : (
              <div className="card-v5 rounded-[20px] px-4 md:px-5 py-3.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                <StatusDot color={tone.success} label={t('Ready to file')} />
                <span className="text-[15px] text-t-subtle">{t('All inputs present for {quarter}.', { quarter: calc.quarter })}</span>
              </div>
            )}
          </div>

          {/* Totals */}
          <div className="mt-6">
            <StatRow items={[
              { label: t('total miles'), value: num(calc.total_miles), color: !ready?.has_mileage ? tone.muted : undefined },
              { label: t('gallons purchased'), value: num(calc.total_gallons), color: !ready?.has_fuel ? tone.muted : undefined },
              { label: t('fleet MPG'), value: calc.fleet_mpg || '—', color: !calc.fleet_mpg ? tone.muted : undefined },
              { label: ready?.complete ? t('net tax due') : t('net tax due, not final'), value: money(calc.net_tax_due), color: !ready?.complete ? tone.muted : undefined },
            ]} />
          </div>

          {/* Per-state */}
          <Toolbar
            className="mt-4 mb-3"
            chips={{ items: chips, value: chip, onChange: k => setChip(k as ChipKey), label: t('Filter states') }}
            search={{ value: search, onChange: setSearch, placeholder: t('Search states') }}
            filters={[
              { key: 'fuel', label: t('Fuel'), value: fuel, onChange: setFuel, options: [
                { value: '', label: t('Any fuel') },
                { value: 'bought', label: t('Fuel bought here') },
                { value: 'none', label: t('No fuel bought here') },
              ] },
            ]}
            sort={{ value: sort, onChange: v => setSort(v as SortKey), options: [
              { value: 'smart', label: t('Needs a rate first, then state') },
              { value: 'state', label: t('State, A to Z') },
              { value: 'tax', label: t('Tax due, highest first') },
              { value: 'miles', label: t('Miles, highest first') },
            ] }}
            onClear={clearAll}
            shown={filtered.length}
            total={states.length}
          />

          <ListCard ariaLabel={t('By state · {quarter}', { quarter: calc.quarter })}>
            {loading ? <SkeletonRows n={4} /> : filtered.length === 0 ? (
              states.length === 0
                ? <EmptyState icon={MapIcon} title={t('Nothing recorded yet')} body={t('No mileage or fuel is recorded for {quarter}. Add state miles below to start.', { quarter: calc.quarter })} />
                : <EmptyState icon={Search} title={t('Nothing matches')} body={t('Try another filter or clear the search.')} onClear={clearAll} />
            ) : (
              <>
                <div className={cn('hidden md:grid gap-4 px-5 py-3 border-b border-border', COLS)}>
                  {['State', 'Miles', 'Gal used', 'Gal bought', 'Net taxable', 'Rate', 'Tax due'].map((h, i) => (
                    <p key={h} className={cn('eyebrow', i > 0 && 'text-right')}>{t(h) /* i18n-ok: column headers are in the dictionary */}</p>
                  ))}
                </div>
                <div>
                  {listRows.map(x => x.kind === 'group'
                    ? <GroupHeader
                        key={x.missing ? 'g-missing' : 'g-rated'}
                        label={x.missing ? t('Needs a rate') : t('Rate entered')}
                        count={x.n}
                        color={x.missing ? tone.warning : tone.success}
                      />
                    : <StateRow key={x.st.state} st={x.st} noRate={missingRate(x.st)} />)}
                </div>
              </>
            )}

            {states.length > 0 && (
              <div className="px-4 md:px-5 py-3 border-t border-border flex flex-wrap items-center justify-between gap-3 text-[14px] text-t-subtle">
                <p>
                  {filtered.length === states.length
                    ? (states.length === 1 ? t('1 state') : t('{n} states', { n: states.length }))
                    : t('{shown} of {n} states', { shown: filtered.length, n: states.length })}
                </p>
                <p>
                  {t('Total miles')} <span className="text-t-muted tabular-nums">{num(calc.total_miles)}</span>
                  <span className="mx-2">·</span>
                  {t('Net tax due')} <span className="text-t-primary font-medium tabular-nums">{money(calc.net_tax_due)}</span>
                </p>
              </div>
            )}
          </ListCard>

          {/* Inputs */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-8">
            <ListCard className="min-w-0" title={t('Record state mileage')}>
              <div className="px-4 md:px-5 py-4">
                <p className="text-[14.5px] text-t-subtle mb-4 leading-relaxed">
                  {t('Nothing writes this automatically. IFTA mileage is an auditable record, so it is entered from trip logs rather than estimated from GPS.')}
                </p>
                <div className="space-y-2">
                  <select aria-label={t('Driver')} value={mDriver} onChange={e => setMDriver(e.target.value)}
                    className={cn(fieldCls, 'w-full')}>
                    <option value="">{t('Select a driver')}</option>
                    {drivers.map(d => <option key={d.id} value={d.id}>{d.full_name}</option>)}
                  </select>
                  <div className="flex gap-2">
                    <select aria-label={t('State')} value={mState} onChange={e => setMState(e.target.value)}
                      className={cn(fieldCls, 'w-24 shrink-0')}>
                      <option value="">{t('State')}</option>
                      {STATES.map(st => <option key={st} value={st}>{st}</option>)}
                    </select>
                    <input aria-label={t('Miles')} type="number" min="0" step="0.1" value={mMiles}
                      onChange={e => setMMiles(e.target.value)} placeholder={t('Miles')}
                      className={cn(fieldCls, 'flex-1 min-w-0 tabular-nums')} />
                    <button type="button" onClick={saveMileage} disabled={saving || !mDriver || !mState || mMiles === ''}
                      className={cn(btn.secondary, 'px-4 shrink-0')}>
                      <Plus size={14} /> {t('Add')}
                    </button>
                  </div>
                </div>
              </div>
            </ListCard>

            <ListCard className="min-w-0" title={t('Enter published tax rate')}>
              <div className="px-4 md:px-5 py-4">
                <p className="text-[14.5px] text-t-subtle mb-4 leading-relaxed">
                  {t('Rates are set by each jurisdiction and published quarterly at iftach.org. They are wrong if guessed, so nothing defaults them.')}
                </p>
                <div className="grid grid-cols-2 sm:flex gap-2">
                  <select aria-label={t('Rate state')} value={rState} onChange={e => setRState(e.target.value)}
                    className={cn(fieldCls, 'w-full sm:w-24 sm:shrink-0')}>
                    <option value="">{t('State')}</option>
                    {STATES.map(st => <option key={st} value={st}>{st}</option>)}
                  </select>
                  <input aria-label={t('Diesel rate')} type="number" min="0" step="0.0001" value={rRate}
                    onChange={e => setRRate(e.target.value)} placeholder={t('Rate')}
                    className={cn(fieldCls, 'w-full sm:flex-1 min-w-0 tabular-nums')} />
                  <input aria-label={t('Surcharge')} type="number" min="0" step="0.0001" value={rSurcharge}
                    onChange={e => setRSurcharge(e.target.value)} placeholder={t('Surcharge')}
                    className={cn(fieldCls, 'w-full sm:w-28 min-w-0 tabular-nums')} />
                  <button type="button" onClick={saveRate} disabled={saving || !rState || rRate === ''}
                    className={cn(btn.secondary, 'px-4')}>
                    <Plus size={14} /> {t('Add')}
                  </button>
                </div>
              </div>
            </ListCard>
          </div>

          {/* What has been entered, so it can be checked against the trip logs */}
          <ListCard
            className="mt-4"
            title={t('Mileage entries · {quarter}', { quarter: calc.quarter })}
            count={entries ? entries.length : undefined}
            right={entries && entries.length > 0 && entryDriverOpts.length > 2 ? (
              <select
                aria-label={t('Driver')}
                value={entryDriver}
                onChange={e => setEntryDriver(e.target.value)}
                className={cn('h-9 rounded-lg border border-border bg-card/60 px-2.5 text-[14px] text-t-primary outline-none focus:border-accent max-w-[200px]', entryDriver && 'border-accent text-accent')}
              >
                {entryDriverOpts.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            ) : undefined}
          >
            {entries === null ? (
              <div className="px-4 md:px-5 pt-4">
                <ErrorBanner title={t('Mileage entries didn’t load')} body={t('The totals above still use them.')} onRetry={load} />
              </div>
            ) : shownEntries.length === 0 ? (
              <EmptyState icon={Route} title={t('No mileage entered yet')} body={t('State miles you record for {quarter} are listed here by driver.', { quarter: calc.quarter })} />
            ) : (
              <div>
                {shownEntries.map((e, i) => {
                  const first = i === 0 || shownEntries[i - 1].driver_id !== e.driver_id
                  const n = first ? shownEntries.filter(x => x.driver_id === e.driver_id).length : 0
                  return (
                    <div key={e.id ?? `${e.driver_id}-${e.state}`}>
                      {first && <GroupHeader label={driverName(e.driver_id)} count={n} />}
                      <div className="flex items-center justify-between gap-3 px-4 md:px-5 py-3 border-t border-border">
                        <span className="text-[15.5px] font-medium text-t-primary">{e.state}</span>
                        <span className="text-[15px] text-t-muted tabular-nums">{t('{n} mi', { n: num(e.miles) })}</span>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </ListCard>
        </>
      )}
    </div>
  )
}

const COLS = 'grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.1fr)]'

function StateRow({ st, noRate }: { st: IftaStateLine; noRate: boolean }) {
  const rate = noRate
    ? <StatusDot color={tone.warning} label={t('No rate')} />
    : <span className="text-t-muted tabular-nums">{st.tax_rate.toFixed(4)}</span>
  return (
    <div className="border-t border-border first:border-t-0">
      {/* Phone: state and tax due on top, the gallons under it */}
      <div className="md:hidden px-4 py-3">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-[15.5px] font-medium text-t-primary">{st.state}</span>
          <span className="text-[15.5px] font-semibold text-t-primary tabular-nums">{money(st.tax_due)}</span>
        </div>
        <p className="text-[13.5px] text-t-subtle mt-1 tabular-nums">
          {t('{miles} mi · {used} gal used · {bought} gal bought', { miles: num(st.miles), used: num(st.gallons_consumed), bought: num(st.gallons_purchased) })}
        </p>
        <div className="mt-1.5 flex items-center justify-between gap-3 text-[13.5px]">
          <span className="text-t-subtle tabular-nums">{t('{n} net taxable gal', { n: num(st.net_taxable_gallons) })}</span>
          {rate}
        </div>
      </div>

      {/* Desktop */}
      <div className={cn('hidden md:grid gap-4 px-5 min-h-[52px] py-2.5 items-center text-[15.5px] hover:bg-raised/50 transition-colors', COLS)}>
        <span className="font-medium text-t-primary">{st.state}</span>
        <span className="text-right text-t-muted tabular-nums">{num(st.miles)}</span>
        <span className="text-right text-t-muted tabular-nums">{num(st.gallons_consumed)}</span>
        <span className="text-right text-t-muted tabular-nums">{num(st.gallons_purchased)}</span>
        <span className="text-right text-t-muted tabular-nums">{num(st.net_taxable_gallons)}</span>
        <span className="text-right">{rate}</span>
        <span className="text-right font-medium text-t-primary tabular-nums">{money(st.tax_due)}</span>
      </div>
    </div>
  )
}
