'use client'

import { tone } from '@/lib/palette'
import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Plus, ChevronLeft, ChevronRight } from 'lucide-react'
import { api, type IftaCalculation, type ApiDriver } from '@/lib/api'
import { cn } from '@/lib/utils'
import { PageHeader, SectionLabel, Panel, StatRow, StatusDot, btn } from '@/components/ui'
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

export default function IftaPage() {
  const [quarter, setQuarter] = useState(currentQuarter())
  const [calc, setCalc] = useState<IftaCalculation | null>(null)
  const [drivers, setDrivers] = useState<ApiDriver[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // Mileage entry
  const [mDriver, setMDriver] = useState('')
  const [mState, setMState] = useState('')
  const [mMiles, setMMiles] = useState('')

  // Rate entry
  const [rState, setRState] = useState('')
  const [rRate, setRRate] = useState('')
  const [rSurcharge, setRSurcharge] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [c, d] = await Promise.all([api.ifta.calculate(quarter), api.drivers()])
      setCalc(c)
      setDrivers(d)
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
    try {
      await api.ifta.saveMileage({
        driver_id: mDriver, quarter, state: mState, miles: Number(mMiles),
      })
      setMMiles('')
      await load()
    } catch (e) { setError((e as Error).message) }
    finally { setSaving(false) }
  }

  async function saveRate() {
    if (!rState || rRate === '') return
    setSaving(true)
    try {
      await api.ifta.saveTaxRate({
        quarter, state: rState,
        diesel_rate: Number(rRate),
        surcharge: rSurcharge === '' ? 0 : Number(rSurcharge),
      })
      setRRate(''); setRSurcharge('')
      await load()
    } catch (e) { setError((e as Error).message) }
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

  const fieldCls = 'h-10 bg-bg border border-border rounded-lg px-3 text-[15.5px] text-t-primary placeholder:text-subtle outline-none focus:border-accent/60 transition-colors'

  return (
    <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1400px]">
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

      {error && (
        <div className="mb-5 flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3">
          <AlertTriangle size={14} className="text-danger mt-0.5 shrink-0" />
          <p className="text-[15px] text-danger">{error}</p>
        </div>
      )}

      {loading ? (
        <>
          <div className="grid grid-cols-4 gap-px rounded-xl border border-border bg-border overflow-hidden">
            {[0, 1, 2, 3].map(i => (
              <div key={i} className="bg-card/90 px-5 py-4 space-y-3">
                <div className="h-7 w-24 rounded bg-raised animate-pulse" />
                <div className="h-3 w-20 rounded bg-raised/70 animate-pulse" />
              </div>
            ))}
          </div>
          <p className="text-[14.5px] text-t-subtle mt-4 px-1">{t('Loading {quarter}…', { quarter })}</p>
        </>
      ) : !calc ? null : (
        <>
          {/* Readiness leads. The total means nothing until this is clear. */}
          {ready && !ready.complete ? (
            <div className="rounded-xl border border-warning/30 bg-warning/[0.06] px-5 py-4">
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
            <div className="rounded-xl border border-border bg-card/70 px-5 py-3.5 flex items-center gap-3">
              <StatusDot color={tone.success} label={t('Ready to file')} />
              <span className="text-[15px] text-t-subtle">{t('All inputs present for {quarter}.', { quarter: calc.quarter })}</span>
            </div>
          )}

          {/* Totals */}
          <div className="mt-5">
            <StatRow items={[
              { label: t('total miles'), value: calc.total_miles.toLocaleString(), color: !ready?.has_mileage ? tone.muted : undefined },
              { label: t('gallons purchased'), value: calc.total_gallons.toLocaleString(), color: !ready?.has_fuel ? tone.muted : undefined },
              { label: t('fleet MPG'), value: calc.fleet_mpg || '—', color: !calc.fleet_mpg ? tone.muted : undefined },
              { label: ready?.complete ? t('net tax due') : t('net tax due, not final'), value: money(calc.net_tax_due), color: !ready?.complete ? tone.muted : undefined },
            ]} />
          </div>

          {/* Per-state */}
          <SectionLabel>{t('By state · {quarter}', { quarter: calc.quarter })}</SectionLabel>
          {calc.states.length === 0 ? (
            <Panel>
              <div className="px-6 py-10 text-center">
                <p className="font-display text-[27px] text-t-primary">{t('Nothing recorded yet')}</p>
                <p className="text-[15px] text-t-subtle mt-1">{t('No mileage or fuel is recorded for {quarter}. Add state miles below to start.', { quarter: calc.quarter })}</p>
              </div>
            </Panel>
          ) : (
            <div className="rounded-xl border border-border bg-card/70 overflow-x-auto">
              <table className="w-full text-[15.5px]">
                <thead>
                  <tr className="border-b border-border">
                    <th className="text-left eyebrow font-normal px-5 py-3">{t('State')}</th>
                    <th className="text-right eyebrow font-normal px-5 py-3">{t('Miles')}</th>
                    <th className="text-right eyebrow font-normal px-5 py-3">{t('Gal used')}</th>
                    <th className="text-right eyebrow font-normal px-5 py-3">{t('Gal bought')}</th>
                    <th className="text-right eyebrow font-normal px-5 py-3">{t('Net taxable')}</th>
                    <th className="text-right eyebrow font-normal px-5 py-3">{t('Rate')}</th>
                    <th className="text-right eyebrow font-normal px-5 py-3">{t('Tax due')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {calc.states.map(st => {
                    const noRate = ready?.states_missing_rates.includes(st.state)
                    return (
                      <tr key={st.state} className="hover:bg-raised/50 transition-colors">
                        <td className="px-5 h-[52px] font-medium text-t-primary">{st.state}</td>
                        <td className="px-5 text-right text-t-muted tabular-nums">{st.miles.toLocaleString()}</td>
                        <td className="px-5 text-right text-t-muted tabular-nums">{st.gallons_consumed.toLocaleString()}</td>
                        <td className="px-5 text-right text-t-muted tabular-nums">{st.gallons_purchased.toLocaleString()}</td>
                        <td className="px-5 text-right text-t-muted tabular-nums">{st.net_taxable_gallons.toLocaleString()}</td>
                        <td className="px-5 text-right">
                          {noRate
                            ? <StatusDot color={tone.warning} label={t('No rate')} />
                            : <span className="text-t-muted tabular-nums">{st.tax_rate.toFixed(4)}</span>}
                        </td>
                        <td className="px-5 text-right font-medium text-t-primary tabular-nums">{money(st.tax_due)}</td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t border-border">
                    <td className="px-5 h-[52px] text-t-subtle">{t('Total')}</td>
                    <td className="px-5 text-right text-t-primary tabular-nums">{calc.total_miles.toLocaleString()}</td>
                    <td colSpan={4} />
                    <td className="px-5 text-right text-t-primary font-medium tabular-nums">{money(calc.net_tax_due)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {/* Inputs */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-6">
            <div className="min-w-0">
              <SectionLabel>{t('Record state mileage')}</SectionLabel>
              <Panel>
                <div className="px-4 py-4">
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
                        className={cn(fieldCls, 'w-24')}>
                        <option value="">{t('State')}</option>
                        {STATES.map(st => <option key={st} value={st}>{st}</option>)}
                      </select>
                      <input aria-label={t('Miles')} type="number" min="0" step="0.1" value={mMiles}
                        onChange={e => setMMiles(e.target.value)} placeholder={t('Miles')}
                        className={cn(fieldCls, 'flex-1 min-w-0 tabular-nums')} />
                      <button type="button" onClick={saveMileage} disabled={saving || !mDriver || !mState || mMiles === ''}
                        className={btn.secondary}>
                        <Plus size={14} /> {t('Add')}
                      </button>
                    </div>
                  </div>
                </div>
              </Panel>
            </div>

            <div className="min-w-0">
              <SectionLabel>{t('Enter published tax rate')}</SectionLabel>
              <Panel>
                <div className="px-4 py-4">
                  <p className="text-[14.5px] text-t-subtle mb-4 leading-relaxed">
                    {t('Rates are set by each jurisdiction and published quarterly at iftach.org. They are wrong if guessed, so nothing defaults them.')}
                  </p>
                  <div className="flex gap-2">
                    <select aria-label={t('Rate state')} value={rState} onChange={e => setRState(e.target.value)}
                      className={cn(fieldCls, 'w-24')}>
                      <option value="">{t('State')}</option>
                      {STATES.map(st => <option key={st} value={st}>{st}</option>)}
                    </select>
                    <input aria-label={t('Diesel rate')} type="number" min="0" step="0.0001" value={rRate}
                      onChange={e => setRRate(e.target.value)} placeholder={t('Rate')}
                      className={cn(fieldCls, 'flex-1 min-w-0 tabular-nums')} />
                    <input aria-label={t('Surcharge')} type="number" min="0" step="0.0001" value={rSurcharge}
                      onChange={e => setRSurcharge(e.target.value)} placeholder={t('Surcharge')}
                      className={cn(fieldCls, 'w-28 tabular-nums')} />
                    <button type="button" onClick={saveRate} disabled={saving || !rState || rRate === ''}
                      className={btn.secondary}>
                      <Plus size={14} /> {t('Add')}
                    </button>
                  </div>
                </div>
              </Panel>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
