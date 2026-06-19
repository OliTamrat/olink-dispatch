'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { TrendingUp, ChevronDown, ChevronUp, Banknote, CreditCard, Fuel } from 'lucide-react'
import { api, type Settlement } from '@/lib/api'
import { t, type Lang } from '@/lib/i18n'
import BottomNav from '@/components/BottomNav'

interface FuelEntry {
  id: string; date: string; gallons: number; pricePerGal: number
  odometer: number | null; station: string; fuelCard?: boolean
}

const STATUS_META: Record<string, { bg: string; color: string; border: string; label: string }> = {
  settled: { bg: '#F0FDF4', color: '#16A34A', border: 'rgba(22,163,74,0.2)',   label: 'Settled' },
  draft:   { bg: '#FFF7ED', color: '#EA580C', border: 'rgba(234,88,12,0.2)',   label: 'Pending' },
  void:    { bg: '#F4F4F5', color: '#71717A', border: 'rgba(113,113,122,0.2)', label: 'Void'    },
}

function fmt(n: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n)
}

function fmtPeriod(start: string | null, end: string | null): string {
  if (!start || !end) return '—'
  const s = new Date(start).toLocaleDateString([], { month: 'short', day: 'numeric' })
  const e = new Date(end).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })
  return `${s} – ${e}`
}

function LineItem({
  label, value, icon, labelClass = 'text-zinc-500', valueClass = 'text-zinc-800'
}: {
  label: string; value: string; icon?: React.ReactNode
  labelClass?: string; valueClass?: string
}) {
  return (
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-1.5">
        {icon}
        <p className={`text-[13px] ${labelClass}`}>{label}</p>
      </div>
      <p className={`text-[13px] font-semibold ${valueClass}`}>{value}</p>
    </div>
  )
}

export default function PayPage() {
  const router = useRouter()
  const [lang, setLang]               = useState<Lang>('en')
  const [settlements, setSettlements] = useState<Settlement[]>([])
  const [loading, setLoading]         = useState(true)
  const [expanded, setExpanded]       = useState<string | null>(null)
  const [fuelCardEntries, setFuelCardEntries] = useState<FuelEntry[]>([])

  useEffect(() => {
    const token = localStorage.getItem('driver_token')
    if (!token) { router.replace('/login'); return }
    try {
      const info = JSON.parse(localStorage.getItem('driver_info') ?? '{}')
      setLang((info.preferred_language ?? 'en') as Lang)
    } catch { /**/ }
    api.getSettlements().then(setSettlements).catch(() => {}).finally(() => setLoading(false))
    try {
      const all: FuelEntry[] = JSON.parse(localStorage.getItem('olink_fuel_log') ?? '[]')
      setFuelCardEntries(all.filter(e => e.fuelCard))
    } catch { /**/ }
  }, [router])

  const totalNet     = settlements.filter(s => s.status === 'settled').reduce((a, s) => a + s.net_pay, 0)
  const totalGross   = settlements.filter(s => s.status === 'settled').reduce((a, s) => a + s.gross_pay, 0)
  const pendingNet   = settlements.filter(s => s.status === 'draft').reduce((a, s) => a + s.net_pay, 0)
  const pendingCount = settlements.filter(s => s.status === 'draft').length

  return (
    <main className="min-h-[100dvh] flex flex-col" style={{ background: '#F0EBE3', paddingBottom: 96 }}>

      {/* ── Header ─────────────────────────────────────────────────────── */}
      <div
        className="flex items-center justify-between px-5"
        style={{ paddingTop: 'max(env(safe-area-inset-top), 52px)', paddingBottom: 16 }}
      >
        <h1 className="text-[22px] font-black text-zinc-900 tracking-tight">{t(lang, 'payTitle')}</h1>
        <div className="flex rounded-xl overflow-hidden" style={{ background: '#E4DDD5' }}>
          {(['en', 'es'] as Lang[]).map(l => (
            <button key={l} onClick={() => setLang(l)}
              className="px-2.5 py-1.5 text-[11px] font-bold uppercase transition-all"
              style={{
                background: lang === l ? '#18181B' : 'transparent',
                color: lang === l ? '#fff' : '#71717A',
                borderRadius: 10,
              }}>
              {l}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-5 space-y-3 pb-4">

        {/* ── Earnings hero card ─────────────────────────────────────────── */}
        <div className="rounded-3xl overflow-hidden" style={{ background: '#18181B', boxShadow: '0 8px 24px rgba(0,0,0,0.18)' }}>
          <div className="p-5">
            <div className="flex items-start justify-between mb-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-widest mb-1.5" style={{ color: 'rgba(255,255,255,0.4)' }}>
                  {t(lang, 'totalEarned')}
                </p>
                <p className="text-[40px] font-black text-white leading-none tracking-tight">{fmt(totalNet)}</p>
                <p className="text-[12px] mt-2" style={{ color: 'rgba(255,255,255,0.4)' }}>
                  {fmt(totalGross)} gross · <span style={{ color: '#F97316' }}>{fmt(totalGross - totalNet)} fees</span>
                </p>
              </div>
              <div className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0"
                style={{ background: 'rgba(249,115,22,0.15)', border: '1px solid rgba(249,115,22,0.3)' }}>
                <Banknote size={22} color="#F97316" />
              </div>
            </div>

            {/* Gross → Net breakdown bar */}
            {totalGross > 0 && (
              <div className="mb-4">
                <div className="flex justify-between text-[10px] mb-1.5" style={{ color: 'rgba(255,255,255,0.35)' }}>
                  <span>Net take-home</span>
                  <span className="font-bold" style={{ color: '#16A34A' }}>
                    {Math.round((totalNet / totalGross) * 100)}%
                  </span>
                </div>
                <div className="h-2 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.08)' }}>
                  <div className="h-full rounded-full transition-all duration-700"
                    style={{ width: `${(totalNet / totalGross) * 100}%`, background: 'linear-gradient(90deg, #16A34A, #22c55e)' }} />
                </div>
              </div>
            )}

            {/* KPI row */}
            <div className="grid grid-cols-2 gap-3" style={{ borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: 16 }}>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest mb-1" style={{ color: 'rgba(255,255,255,0.35)' }}>Gross Pay</p>
                <p className="text-[17px] font-black text-white">{fmt(totalGross)}</p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest mb-1" style={{ color: 'rgba(255,255,255,0.35)' }}>Settlements</p>
                <p className="text-[17px] font-black text-white">{settlements.filter(s => s.status === 'settled').length}</p>
              </div>
            </div>
          </div>

          {pendingNet > 0 && (
            <div className="px-5 py-3 flex items-center gap-2"
              style={{ background: 'rgba(249,115,22,0.12)', borderTop: '1px solid rgba(249,115,22,0.2)' }}>
              <div className="w-2 h-2 rounded-full" style={{ background: '#F97316', animation: 'dotBlink 2s ease-in-out infinite' }} />
              <p className="text-[13px] font-bold" style={{ color: '#F97316' }}>
                {fmt(pendingNet)} pending
              </p>
              <span className="text-[11px]" style={{ color: 'rgba(255,255,255,0.3)' }}>
                · {pendingCount} settlement{pendingCount > 1 ? 's' : ''}
              </span>
            </div>
          )}
        </div>

        {/* ── Fleet card charges card ──────────────────────────────────────── */}
        {fuelCardEntries.length > 0 && (() => {
          const cardTotal = fuelCardEntries.reduce((a, e) => a + e.gallons * e.pricePerGal, 0)
          const totalGallons = fuelCardEntries.reduce((a, e) => a + e.gallons, 0)
          // Group by station
          const byStation = new Map<string, number>()
          fuelCardEntries.forEach(e => {
            if (e.station !== '—') byStation.set(e.station, (byStation.get(e.station) ?? 0) + e.gallons * e.pricePerGal)
          })
          return (
            <div className="rounded-2xl overflow-hidden"
              style={{ background: '#FFFFFF', boxShadow: '0 2px 12px rgba(0,0,0,0.06)', border: '1.5px solid rgba(37,99,235,0.2)' }}>
              {/* Top accent */}
              <div className="h-1" style={{ background: 'linear-gradient(90deg,#2563EB,#60A5FA)' }} />
              <div className="px-4 pt-3.5 pb-4">
                <div className="flex items-start justify-between mb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl flex items-center justify-center"
                      style={{ background: 'rgba(37,99,235,0.08)' }}>
                      <CreditCard size={16} color="#2563EB" />
                    </div>
                    <div>
                      <p className="text-[13px] font-black text-zinc-900">Fleet Card Charges</p>
                      <p className="text-[11px]" style={{ color: '#71717A' }}>Ayele&apos;s card · pending deduction</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-[20px] font-black" style={{ color: '#1D4ED8' }}>{fmt(cardTotal)}</p>
                    <p className="text-[10px]" style={{ color: '#93C5FD' }}>{totalGallons.toFixed(1)} gal total</p>
                  </div>
                </div>

                {/* Per-fill breakdown */}
                <div className="space-y-1.5">
                  {fuelCardEntries.slice(0, 5).map((e, i) => (
                    <div key={i} className="flex items-center gap-2.5 px-3 py-2 rounded-xl"
                      style={{ background: 'rgba(37,99,235,0.04)' }}>
                      <div className="w-6 h-6 rounded-lg flex items-center justify-center shrink-0"
                        style={{ background: 'rgba(37,99,235,0.1)' }}>
                        <Fuel size={11} color="#2563EB" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[12px] text-zinc-700 truncate">{e.station !== '—' ? e.station : 'Fuel stop'}</p>
                        <p className="text-[10px]" style={{ color: '#A1A1AA' }}>
                          {new Date(e.date).toLocaleDateString([], { month: 'short', day: 'numeric' })} · {e.gallons} gal @ ${e.pricePerGal.toFixed(3)}
                        </p>
                      </div>
                      <span className="text-[12px] font-bold shrink-0 px-2 py-0.5 rounded-lg"
                        style={{ background: 'rgba(37,99,235,0.1)', color: '#1D4ED8' }}>
                        {fmt(e.gallons * e.pricePerGal)}
                      </span>
                    </div>
                  ))}
                  {fuelCardEntries.length > 5 && (
                    <p className="text-[11px] text-center py-1" style={{ color: '#93C5FD' }}>
                      +{fuelCardEntries.length - 5} more in Fuel Log
                    </p>
                  )}
                </div>

                <div className="mt-3 px-3 py-2.5 rounded-xl flex items-center justify-between"
                  style={{ background: 'rgba(37,99,235,0.06)', border: '1px dashed rgba(37,99,235,0.3)' }}>
                  <p className="text-[12px] font-semibold" style={{ color: '#3B82F6' }}>Total deducted from settlement</p>
                  <p className="text-[14px] font-black" style={{ color: '#1D4ED8' }}>−{fmt(cardTotal)}</p>
                </div>
              </div>
            </div>
          )
        })()}

        {/* ── Settlement bar chart (last 8) ───────────────────────────────── */}
        {settlements.length >= 2 && (() => {
          const last8 = [...settlements].slice(0, 8).reverse()
          const maxNet = Math.max(...last8.map(s => s.net_pay), 1)
          return (
            <div className="rounded-2xl px-4 py-4" style={{ background: '#FFFFFF', boxShadow: '0 2px 12px rgba(0,0,0,0.06)' }}>
              <div className="flex items-center justify-between mb-3">
                <div>
                  <p className="text-[13px] font-bold text-zinc-800">Pay History</p>
                  <p className="text-[10px]" style={{ color: '#A1A1AA' }}>Last {last8.length} settlements · net pay</p>
                </div>
                <TrendingUp size={16} color="#F97316" />
              </div>
              <div className="flex items-end gap-1.5" style={{ height: 52 }}>
                {last8.map((s, i) => {
                  const h = Math.max(6, (s.net_pay / maxNet) * 52)
                  const isSettled = s.status === 'settled'
                  return (
                    <div key={s.id} className="flex-1 flex flex-col items-center gap-1">
                      <div className="w-full rounded-t-md transition-all duration-500"
                        style={{ height: h, background: isSettled ? '#F97316' : '#F4DCC8', opacity: 0.7 + 0.3 * (i / last8.length) }} />
                    </div>
                  )
                })}
              </div>
              <div className="flex justify-between mt-1">
                {last8.map(s => (
                  <div key={s.id} className="flex-1 text-center">
                    <p className="text-[8px] font-mono truncate" style={{ color: '#A1A1AA' }}>
                      {s.period_start ? new Date(s.period_start).toLocaleDateString([], { month: 'numeric', day: 'numeric' }) : '—'}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )
        })()}

        {/* ── Loading ───────────────────────────────────────────────────── */}
        {loading && (
          <div className="flex items-center justify-center py-10">
            <div
              className="w-6 h-6 rounded-full"
              style={{ border: '2px solid #E4DDD5', borderTopColor: '#F97316', animation: 'spin 0.8s linear infinite' }}
            />
          </div>
        )}

        {/* ── Empty state ───────────────────────────────────────────────── */}
        {!loading && settlements.length === 0 && (
          <div
            className="rounded-3xl px-6 py-10 flex flex-col items-center text-center"
            style={{ background: '#FFFFFF', boxShadow: '0 2px 12px rgba(0,0,0,0.06)' }}
          >
            <div className="w-16 h-16 rounded-2xl flex items-center justify-center mb-4" style={{ background: '#F9F5F2' }}>
              <TrendingUp size={24} color="#C4BEB8" />
            </div>
            <p className="text-[15px] font-bold text-zinc-600">{t(lang, 'noSettlements')}</p>
          </div>
        )}

        {/* ── Settlement list ───────────────────────────────────────────── */}
        {!loading && settlements.length > 0 && (
          <div>
            <p className="text-[12px] font-bold uppercase tracking-wider px-1 mb-2" style={{ color: '#A1A1AA' }}>History</p>
            <div className="space-y-2">
              {settlements.map(s => {
                const isOpen = expanded === s.id
                const meta   = STATUS_META[s.status] ?? STATUS_META.draft
                const fee    = s.gross_pay - s.net_pay

                return (
                  <div
                    key={s.id}
                    className="rounded-2xl overflow-hidden"
                    style={{ background: '#FFFFFF', boxShadow: '0 2px 8px rgba(0,0,0,0.05)', border: `1px solid ${meta.border}` }}
                  >
                    <button
                      className="w-full px-5 py-4 flex items-center justify-between active:bg-zinc-50 transition-colors"
                      onClick={() => setExpanded(isOpen ? null : s.id)}
                    >
                      <div className="text-left flex-1 min-w-0">
                        <p className="text-[14px] font-bold text-zinc-900 truncate">{fmtPeriod(s.period_start, s.period_end)}</p>
                        <div className="flex items-center gap-2 mt-1.5">
                          <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full"
                            style={{ background: meta.bg, color: meta.color, border: `1px solid ${meta.border}` }}>
                            {meta.label}
                          </span>
                          {s.loads.length > 0 && (
                            <span className="text-[12px]" style={{ color: '#A1A1AA' }}>
                              {s.loads.length} load{s.loads.length > 1 ? 's' : ''}
                            </span>
                          )}
                        </div>
                        {/* Mini gross→net bar */}
                        {s.gross_pay > 0 && (
                          <div className="mt-2">
                            <div className="h-1 rounded-full overflow-hidden" style={{ background: '#F4F0EC' }}>
                              <div className="h-full rounded-full" style={{
                                width: `${(s.net_pay / s.gross_pay) * 100}%`,
                                background: meta.color,
                              }} />
                            </div>
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-3 shrink-0 ml-3">
                        <div className="text-right">
                          <p className="text-[18px] font-black" style={{ color: meta.color }}>{fmt(s.net_pay)}</p>
                          <p className="text-[11px]" style={{ color: '#A1A1AA' }}>{t(lang, 'netPay')}</p>
                        </div>
                        <div className="w-7 h-7 rounded-full flex items-center justify-center" style={{ background: '#F4F4F5' }}>
                          {isOpen ? <ChevronUp size={14} color="#71717A" /> : <ChevronDown size={14} color="#71717A" />}
                        </div>
                      </div>
                    </button>

                    {isOpen && (
                      <div className="px-5 py-4 space-y-4" style={{ borderTop: '1px solid #F4F0EC' }}>
                        {/* Visual pay breakdown */}
                        <div className="rounded-xl overflow-hidden" style={{ background: '#F9F5F2' }}>
                          <div className="px-3.5 pt-3.5 pb-3">
                            {/* Segmented bar */}
                            {s.gross_pay > 0 && (() => {
                              const netPct = (s.net_pay / s.gross_pay) * 100
                              const feePct = (fee / s.gross_pay) * 100
                              const dedPct = s.deductions.reduce((a, d) => a + (d.amount ?? 0), 0) / s.gross_pay * 100
                              return (
                                <div className="mb-3.5">
                                  <div className="flex items-center justify-between mb-1.5">
                                    <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: '#A1A1AA' }}>Pay Breakdown</span>
                                    <span className="text-[11px] font-bold" style={{ color: '#16A34A' }}>{Math.round(netPct)}% take-home</span>
                                  </div>
                                  <div className="flex h-2.5 rounded-full overflow-hidden" style={{ background: '#E4DDD5', gap: 1 }}>
                                    <div style={{ width: `${netPct}%`, background: 'linear-gradient(90deg,#16A34A,#22C55E)', borderRadius: '99px 0 0 99px', flexShrink: 0 }} />
                                    {feePct > 0 && <div style={{ width: `${feePct}%`, background: '#F97316', flexShrink: 0 }} />}
                                    {dedPct > 0 && <div style={{ width: `${dedPct}%`, background: '#EF4444', borderRadius: '0 99px 99px 0', flexShrink: 0 }} />}
                                  </div>
                                  {/* Legend */}
                                  <div className="flex gap-3 mt-1.5">
                                    <span className="flex items-center gap-1 text-[9px]" style={{ color: '#71717A' }}>
                                      <span className="inline-block w-2 h-2 rounded-sm" style={{ background: '#22C55E' }} />Net
                                    </span>
                                    {feePct > 0 && <span className="flex items-center gap-1 text-[9px]" style={{ color: '#71717A' }}>
                                      <span className="inline-block w-2 h-2 rounded-sm" style={{ background: '#F97316' }} />Fee
                                    </span>}
                                    {dedPct > 0 && <span className="flex items-center gap-1 text-[9px]" style={{ color: '#71717A' }}>
                                      <span className="inline-block w-2 h-2 rounded-sm" style={{ background: '#EF4444' }} />Deductions
                                    </span>}
                                  </div>
                                </div>
                              )
                            })()}

                            {/* Gross row */}
                            <div className="flex items-center justify-between py-2" style={{ borderBottom: '1px solid #EDE8E2' }}>
                              <div className="flex items-center gap-2">
                                <div className="w-2.5 h-2.5 rounded-sm" style={{ background: '#D4CFC9' }} />
                                <span className="text-[13px] text-zinc-500">{t(lang, 'grossPay')}</span>
                              </div>
                              <span className="text-[13px] font-semibold text-zinc-800">{fmt(s.gross_pay)}</span>
                            </div>

                            {/* Dispatch fee */}
                            {fee > 0 && (
                              <div className="flex items-center justify-between py-2" style={{ borderBottom: '1px solid #EDE8E2' }}>
                                <div className="flex items-center gap-2">
                                  <div className="w-2.5 h-2.5 rounded-sm" style={{ background: '#F97316' }} />
                                  <span className="text-[13px] text-zinc-500">Dispatch fee (9%)</span>
                                </div>
                                <span className="text-[13px] font-semibold" style={{ color: '#F97316' }}>−{fmt(fee)}</span>
                              </div>
                            )}

                            {/* Other deductions */}
                            {s.deductions.map((d, i) => (
                              <div key={i} className="flex items-center justify-between py-2" style={{ borderBottom: '1px solid #EDE8E2' }}>
                                <div className="flex items-center gap-2">
                                  <div className="w-2.5 h-2.5 rounded-sm" style={{ background: '#EF4444' }} />
                                  <span className="text-[13px] text-zinc-500">{d.label ?? 'Deduction'}</span>
                                </div>
                                <span className="text-[13px] font-semibold text-red-500">−{fmt(d.amount ?? 0)}</span>
                              </div>
                            ))}

                            {/* Net pay row */}
                            <div className="flex items-center justify-between pt-3 pb-0.5">
                              <div className="flex items-center gap-2">
                                <div className="w-2.5 h-2.5 rounded-full" style={{ background: '#16A34A' }} />
                                <span className="text-[13px] font-bold text-zinc-700">{t(lang, 'netPay')}</span>
                              </div>
                              <span className="text-[17px] font-black" style={{ color: '#16A34A' }}>{fmt(s.net_pay)}</span>
                            </div>
                          </div>
                        </div>

                        {/* Loads */}
                        {s.loads.length > 0 && (
                          <div>
                            <p className="text-[11px] font-bold uppercase tracking-wider mb-2" style={{ color: '#A1A1AA' }}>Loads</p>
                            <div className="space-y-1.5">
                              {s.loads.map((l, i) => (
                                <div key={i} className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl" style={{ background: '#F9F5F2' }}>
                                  <div className="w-6 h-6 rounded-lg flex items-center justify-center shrink-0" style={{ background: 'rgba(249,115,22,0.12)' }}>
                                    <svg width="12" height="10" viewBox="0 0 12 10" fill="none">
                                      <rect x="0.5" y="1.5" width="7" height="6" rx="0.75" stroke="#F97316" strokeWidth="1.2"/>
                                      <path d="M7.5 3.5h2l2 2.5V8.5H7.5" stroke="#F97316" strokeWidth="1.2" strokeLinejoin="round"/>
                                      <circle cx="2.5" cy="9" r="1" stroke="#F97316" strokeWidth="1.1"/>
                                      <circle cx="9" cy="9" r="1" stroke="#F97316" strokeWidth="1.1"/>
                                    </svg>
                                  </div>
                                  <p className="text-[12px] text-zinc-600 flex-1 truncate">{l.route ?? '—'}</p>
                                  {l.amount != null && (
                                    <span className="text-[12px] font-bold shrink-0 px-2 py-0.5 rounded-lg"
                                      style={{ background: 'rgba(22,163,74,0.1)', color: '#16A34A' }}>
                                      {fmt(l.amount)}
                                    </span>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {s.notes && (
                          <p className="text-[12px] text-zinc-500 leading-relaxed pt-3" style={{ borderTop: '1px solid #F4F0EC' }}>
                            {s.notes}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>

      <BottomNav lang={lang} />
      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes dotBlink { 0%,100% { opacity:1; } 50% { opacity:0.3; } }
      `}</style>
    </main>
  )
}
