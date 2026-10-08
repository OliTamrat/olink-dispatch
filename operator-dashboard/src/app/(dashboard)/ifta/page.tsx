'use client'

import { tone } from '@/lib/palette'
import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Fuel, Loader2, Plus, CheckCircle2 } from 'lucide-react'
import { api, type IftaCalculation, type ApiDriver } from '@/lib/api'
import { cn } from '@/lib/utils'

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

  return (
    <div className="min-h-screen">
      <div className="border-b border-border px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <Fuel size={18} className="text-cyan" />
          <div>
            <h1 className="font-display text-[30px] leading-[1.1] text-t-primary">IFTA</h1>
            <p className="text-xs text-t-subtle mt-0.5">
              Quarterly fuel tax {calc ? `· due ${calc.deadline}` : ''}
            </p>
          </div>
        </div>
        <input
          aria-label="Quarter"
          value={quarter}
          onChange={e => setQuarter(e.target.value)}
          placeholder="2026-Q3"
          className="bg-raised border border-border rounded-md px-3 py-1.5 text-[13px] text-t-primary w-32 outline-none focus:border-cyan"
        />
      </div>

      <div className="max-w-5xl mx-auto px-6 py-6 space-y-5">
        {error && (
          <div className="flex items-start gap-2 rounded-md border border-critical/30 bg-critical/10 px-3 py-2.5">
            <AlertTriangle size={14} className="text-critical mt-0.5 shrink-0" />
            <p className="text-[13px] text-critical">{error}</p>
          </div>
        )}

        {loading ? (
          <div className="flex items-center gap-2 py-16 justify-center text-t-muted text-[13px]">
            <Loader2 size={15} className="animate-spin" /> Loading {quarter}…
          </div>
        ) : !calc ? null : (
          <>
            {/* Readiness leads. The total means nothing until this is clear. */}
            {ready && !ready.complete ? (
              <div className="rounded-xl border p-5"
                style={{ background: 'rgba(217,119,6,0.06)', borderColor: 'rgba(217,119,6,0.3)' }}>
                <div className="flex items-center gap-2 mb-2">
                  <AlertTriangle size={15} style={{ color: tone.warning }} />
                  <p className="text-[14px] font-bold" style={{ color: tone.warning }}>
                    This return is not ready to file
                  </p>
                </div>
                <ul className="space-y-1.5 mt-2">
                  {ready.blockers.map((b, i) => (
                    <li key={i} className="text-[13px] leading-relaxed" style={{ color: tone.warning }}>
                      • {b}
                    </li>
                  ))}
                </ul>
                <p className="text-[12px] mt-3" style={{ color: 'rgb(var(--warning))' }}>
                  The totals below are computed from whatever data exists. With inputs
                  missing they are not a filing figure.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-available/30 bg-available/10 px-4 py-3 flex items-center gap-2">
                <CheckCircle2 size={15} className="text-available" />
                <p className="text-[13px] text-available font-medium">
                  All inputs present for {calc.quarter}.
                </p>
              </div>
            )}

            {/* Totals */}
            <div className="grid grid-cols-4 gap-3">
              {[
                { label: 'Total miles', value: calc.total_miles.toLocaleString(), dim: !ready?.has_mileage },
                { label: 'Gallons purchased', value: calc.total_gallons.toLocaleString(), dim: !ready?.has_fuel },
                { label: 'Fleet MPG', value: calc.fleet_mpg || '—', dim: !calc.fleet_mpg },
                { label: 'Net tax due', value: money(calc.net_tax_due), dim: !ready?.complete },
              ].map(k => (
                <div key={k.label} className="bg-raised border border-border rounded-xl p-4">
                  <p className="text-[11px] uppercase tracking-wider text-t-subtle mb-1.5">{k.label}</p>
                  <p className={cn('font-display text-[24px]', k.dim ? 'text-t-subtle' : 'text-t-primary')}>
                    {k.value}
                  </p>
                </div>
              ))}
            </div>

            {/* Per-state */}
            <div className="rounded-xl border border-border overflow-hidden">
              <div className="px-4 py-3 border-b border-border">
                <p className="text-[13px] font-semibold text-t-primary">Per-state breakdown</p>
              </div>
              {calc.states.length === 0 ? (
                <p className="px-4 py-8 text-center text-[13px] text-t-muted">
                  Nothing to show — no mileage or fuel recorded for {calc.quarter}.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-[13px]">
                    <thead>
                      <tr className="bg-raised text-t-subtle text-xs">
                        <th className="text-left font-medium px-4 py-2">State</th>
                        <th className="text-right font-medium px-4 py-2">Miles</th>
                        <th className="text-right font-medium px-4 py-2">Gal used</th>
                        <th className="text-right font-medium px-4 py-2">Gal bought</th>
                        <th className="text-right font-medium px-4 py-2">Net taxable</th>
                        <th className="text-right font-medium px-4 py-2">Rate</th>
                        <th className="text-right font-medium px-4 py-2">Tax due</th>
                      </tr>
                    </thead>
                    <tbody>
                      {calc.states.map(st => {
                        const noRate = ready?.states_missing_rates.includes(st.state)
                        return (
                          <tr key={st.state} className="border-t border-border">
                            <td className="px-4 py-2 font-medium text-t-primary">{st.state}</td>
                            <td className="px-4 py-2 text-right text-t-muted">{st.miles.toLocaleString()}</td>
                            <td className="px-4 py-2 text-right text-t-muted">{st.gallons_consumed.toLocaleString()}</td>
                            <td className="px-4 py-2 text-right text-t-muted">{st.gallons_purchased.toLocaleString()}</td>
                            <td className="px-4 py-2 text-right text-t-muted">{st.net_taxable_gallons.toLocaleString()}</td>
                            <td className="px-4 py-2 text-right">
                              {noRate
                                ? <span className="text-[11px] px-1.5 py-0.5 rounded" style={{ background: 'rgba(217,119,6,0.15)', color: tone.warning }}>no rate</span>
                                : <span className="text-t-muted">{st.tax_rate.toFixed(4)}</span>}
                            </td>
                            <td className="px-4 py-2 text-right font-semibold text-t-primary">{money(st.tax_due)}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Inputs */}
            <div className="grid grid-cols-2 gap-4">
              <div className="rounded-xl border border-border p-4">
                <p className="text-[13px] font-semibold text-t-primary mb-1">Record state mileage</p>
                <p className="text-[12px] text-t-subtle mb-3 leading-relaxed">
                  Nothing writes this automatically. IFTA mileage is an auditable record,
                  so it is entered from trip logs rather than estimated from GPS.
                </p>
                <div className="space-y-2">
                  <select aria-label="Driver" value={mDriver} onChange={e => setMDriver(e.target.value)}
                    className="w-full bg-raised border border-border rounded-md px-2.5 py-2 text-[13px] text-t-primary outline-none focus:border-cyan">
                    <option value="">Select driver…</option>
                    {drivers.map(d => <option key={d.id} value={d.id}>{d.full_name}</option>)}
                  </select>
                  <div className="flex gap-2">
                    <select aria-label="State" value={mState} onChange={e => setMState(e.target.value)}
                      className="w-24 bg-raised border border-border rounded-md px-2.5 py-2 text-[13px] text-t-primary outline-none focus:border-cyan">
                      <option value="">State</option>
                      {STATES.map(st => <option key={st} value={st}>{st}</option>)}
                    </select>
                    <input aria-label="Miles" type="number" min="0" step="0.1" value={mMiles}
                      onChange={e => setMMiles(e.target.value)} placeholder="Miles"
                      className="flex-1 bg-raised border border-border rounded-md px-2.5 py-2 text-[13px] text-t-primary outline-none focus:border-cyan" />
                    <button type="button" onClick={saveMileage} disabled={saving || !mDriver || !mState || mMiles === ''}
                      className="flex items-center gap-1 bg-cyan text-accent-ink rounded-md px-3 text-[13px] font-medium disabled:opacity-40">
                      <Plus size={13} /> Add
                    </button>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-border p-4">
                <p className="text-[13px] font-semibold text-t-primary mb-1">Enter published tax rate</p>
                <p className="text-[12px] text-t-subtle mb-3 leading-relaxed">
                  Rates are set by each jurisdiction and published quarterly at
                  iftach.org. They are wrong if guessed, so nothing defaults them.
                </p>
                <div className="flex gap-2">
                  <select aria-label="Rate state" value={rState} onChange={e => setRState(e.target.value)}
                    className="w-24 bg-raised border border-border rounded-md px-2.5 py-2 text-[13px] text-t-primary outline-none focus:border-cyan">
                    <option value="">State</option>
                    {STATES.map(st => <option key={st} value={st}>{st}</option>)}
                  </select>
                  <input aria-label="Diesel rate" type="number" min="0" step="0.0001" value={rRate}
                    onChange={e => setRRate(e.target.value)} placeholder="Rate"
                    className="flex-1 bg-raised border border-border rounded-md px-2.5 py-2 text-[13px] text-t-primary outline-none focus:border-cyan" />
                  <input aria-label="Surcharge" type="number" min="0" step="0.0001" value={rSurcharge}
                    onChange={e => setRSurcharge(e.target.value)} placeholder="Surch."
                    className="w-20 bg-raised border border-border rounded-md px-2.5 py-2 text-[13px] text-t-primary outline-none focus:border-cyan" />
                  <button type="button" onClick={saveRate} disabled={saving || !rState || rRate === ''}
                    className="flex items-center gap-1 bg-cyan text-accent-ink rounded-md px-3 text-[13px] font-medium disabled:opacity-40">
                    <Plus size={13} /> Add
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
