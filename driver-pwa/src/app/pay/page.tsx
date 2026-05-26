'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { TrendingUp, Package, ChevronDown, ChevronUp, ArrowDownRight } from 'lucide-react'
import { api, type Settlement } from '@/lib/api'
import { t, type Lang } from '@/lib/i18n'
import BottomNav from '@/components/BottomNav'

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

  useEffect(() => {
    const token = localStorage.getItem('driver_token')
    if (!token) { router.replace('/login'); return }
    try {
      const info = JSON.parse(localStorage.getItem('driver_info') ?? '{}')
      setLang((info.preferred_language ?? 'en') as Lang)
    } catch { /**/ }
    api.getSettlements().then(setSettlements).catch(() => {}).finally(() => setLoading(false))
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
        <div
          className="rounded-3xl p-5"
          style={{ background: '#18181B', boxShadow: '0 8px 24px rgba(0,0,0,0.15)' }}
        >
          <div className="flex items-start justify-between mb-4">
            <div>
              <p className="text-[12px] font-bold uppercase tracking-wider mb-1" style={{ color: 'rgba(255,255,255,0.45)' }}>
                {t(lang, 'totalEarned')}
              </p>
              <p className="text-[38px] font-black text-white leading-none tracking-tight">{fmt(totalNet)}</p>
              <p className="text-[13px] mt-1.5" style={{ color: 'rgba(255,255,255,0.45)' }}>
                {fmt(totalGross)} gross · {fmt(totalGross - totalNet)} fees
              </p>
            </div>
            <div
              className="w-12 h-12 rounded-2xl flex items-center justify-center"
              style={{ background: 'rgba(249,115,22,0.2)' }}
            >
              <TrendingUp size={22} color="#F97316" />
            </div>
          </div>
          {pendingNet > 0 && (
            <div
              className="flex items-center gap-2 pt-3"
              style={{ borderTop: '1px solid rgba(255,255,255,0.08)' }}
            >
              <div className="w-2 h-2 rounded-full" style={{ background: '#F97316', animation: 'dotBlink 2s ease-in-out infinite' }} />
              <p className="text-[13px] font-bold" style={{ color: '#F97316' }}>
                {fmt(pendingNet)} pending
              </p>
              <span className="text-[12px]" style={{ color: 'rgba(255,255,255,0.35)' }}>
                ({pendingCount} settlement{pendingCount > 1 ? 's' : ''})
              </span>
            </div>
          )}
        </div>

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
                    style={{ background: '#FFFFFF', boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}
                  >
                    <button
                      className="w-full px-5 py-4 flex items-center justify-between active:bg-zinc-50 transition-colors"
                      onClick={() => setExpanded(isOpen ? null : s.id)}
                    >
                      <div className="text-left flex-1 min-w-0">
                        <p className="text-[14px] font-bold text-zinc-900 truncate">{fmtPeriod(s.period_start, s.period_end)}</p>
                        <div className="flex items-center gap-2 mt-1.5">
                          <span
                            className="text-[11px] font-bold px-2.5 py-0.5 rounded-full"
                            style={{ background: meta.bg, color: meta.color, border: `1px solid ${meta.border}` }}
                          >
                            {meta.label}
                          </span>
                          {s.loads.length > 0 && (
                            <span className="text-[12px]" style={{ color: '#A1A1AA' }}>
                              {s.loads.length} load{s.loads.length > 1 ? 's' : ''}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0 ml-3">
                        <div className="text-right">
                          <p className="text-[18px] font-black text-zinc-900">{fmt(s.net_pay)}</p>
                          <p className="text-[11px]" style={{ color: '#A1A1AA' }}>{t(lang, 'netPay')}</p>
                        </div>
                        <div className="w-7 h-7 rounded-full flex items-center justify-center" style={{ background: '#F4F4F5' }}>
                          {isOpen
                            ? <ChevronUp size={14} color="#71717A" />
                            : <ChevronDown size={14} color="#71717A" />}
                        </div>
                      </div>
                    </button>

                    {isOpen && (
                      <div className="px-5 py-4 space-y-4" style={{ borderTop: '1px solid #F4F0EC' }}>
                        <div className="rounded-xl p-3.5 space-y-2.5" style={{ background: '#F9F5F2' }}>
                          <LineItem label={t(lang, 'grossPay')} value={fmt(s.gross_pay)} />
                          {fee > 0 && (
                            <LineItem label="Dispatch fee (9%)" value={`−${fmt(fee)}`}
                              icon={<ArrowDownRight size={12} color="#EF4444" />}
                              valueClass="text-red-500 font-semibold" />
                          )}
                          {s.deductions.map((d, i) => (
                            <LineItem key={i} label={d.label ?? 'Deduction'} value={`−${fmt(d.amount ?? 0)}`}
                              valueClass="text-red-500 font-semibold" />
                          ))}
                          <div className="pt-2.5" style={{ borderTop: '1px solid #E4DDD5' }}>
                            <LineItem
                              label={t(lang, 'netPay')}
                              value={fmt(s.net_pay)}
                              labelClass="font-bold text-zinc-700"
                              valueClass="font-black text-green-600 text-[15px]"
                            />
                          </div>
                        </div>

                        {s.loads.length > 0 && (
                          <div>
                            <p className="text-[11px] font-bold uppercase tracking-wider mb-2" style={{ color: '#A1A1AA' }}>Loads</p>
                            <div className="space-y-2">
                              {s.loads.map((l, i) => (
                                <div key={i} className="flex items-center gap-2.5">
                                  <div className="w-6 h-6 rounded-lg flex items-center justify-center shrink-0" style={{ background: '#F4F4F5' }}>
                                    <Package size={11} color="#A1A1AA" />
                                  </div>
                                  <p className="text-[12px] text-zinc-600 flex-1 truncate">{l.route ?? '—'}</p>
                                  {l.amount != null && (
                                    <p className="text-[12px] font-bold text-zinc-800 shrink-0">{fmt(l.amount)}</p>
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
