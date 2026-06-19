'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus, X, Gauge, DollarSign, MapPin, Calendar, Fuel, TrendingDown, TrendingUp, Droplets } from 'lucide-react'
import { t, type Lang } from '@/lib/i18n'
import BottomNav from '@/components/BottomNav'

interface FuelEntry {
  id: string
  date: string
  gallons: number
  pricePerGal: number
  odometer: number | null
  station: string
}

const STORAGE_KEY = 'olink_fuel_log'

function loadEntries(): FuelEntry[] {
  if (typeof window === 'undefined') return []
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') }
  catch { return [] }
}
function saveEntries(entries: FuelEntry[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(entries))
}
function fmt(n: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(n)
}
function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[12px] font-bold text-zinc-500 uppercase tracking-wider mb-1.5">{label}</p>
      {children}
    </div>
  )
}

export default function LogsPage() {
  const router = useRouter()
  const [lang, setLang]         = useState<Lang>('en')
  const [entries, setEntries]   = useState<FuelEntry[]>([])
  const [showForm, setShowForm] = useState(false)
  const [date, setDate]         = useState(new Date().toISOString().slice(0, 10))
  const [gallons, setGallons]   = useState('')
  const [pricePer, setPricePer] = useState('')
  const [odometer, setOdometer] = useState('')
  const [station, setStation]   = useState('')

  useEffect(() => {
    const token = localStorage.getItem('driver_token')
    if (!token) { router.replace('/login'); return }
    try {
      const info = JSON.parse(localStorage.getItem('driver_info') ?? '{}')
      setLang((info.preferred_language ?? 'en') as Lang)
    } catch { /**/ }
    setEntries(loadEntries())
  }, [router])

  function handleSave() {
    const g = parseFloat(gallons)
    const p = parseFloat(pricePer)
    if (!g || !p) return
    const entry: FuelEntry = {
      id: Date.now().toString(), date, gallons: g, pricePerGal: p,
      odometer: odometer ? parseFloat(odometer) : null,
      station: station.trim() || '—',
    }
    const updated = [entry, ...entries]
    setEntries(updated); saveEntries(updated)
    setShowForm(false)
    setGallons(''); setPricePer(''); setOdometer(''); setStation('')
    setDate(new Date().toISOString().slice(0, 10))
  }

  function handleDelete(id: string) {
    const updated = entries.filter(e => e.id !== id)
    setEntries(updated); saveEntries(updated)
  }

  const now = new Date()
  const monthEntries = entries.filter(e => {
    const d = new Date(e.date)
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear()
  })
  const monthSpent = monthEntries.reduce((a, e) => a + e.gallons * e.pricePerGal, 0)
  const totalSpent = entries.reduce((a, e) => a + e.gallons * e.pricePerGal, 0)
  const withOdo    = entries.filter(e => e.odometer != null)
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
  const estMiles   = withOdo.length >= 2
    ? (withOdo[withOdo.length - 1].odometer! - withOdo[0].odometer!)
    : null

  const totalPreview = gallons && pricePer
    ? parseFloat(gallons) * parseFloat(pricePer) : null

  return (
    <main className="min-h-[100dvh] flex flex-col" style={{ background: '#F0EBE3', paddingBottom: 96 }}>

      {/* ── Header ─────────────────────────────────────────────────────── */}
      <div
        className="flex items-center justify-between px-5"
        style={{ paddingTop: 'max(env(safe-area-inset-top), 52px)', paddingBottom: 16 }}
      >
        <h1 className="text-[22px] font-black text-zinc-900 tracking-tight">{t(lang, 'logsTitle')}</h1>
        <div className="flex items-center gap-2">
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
          <button
            onClick={() => setShowForm(true)}
            className="w-9 h-9 rounded-full flex items-center justify-center active:opacity-70 transition-opacity"
            style={{ background: '#F97316', boxShadow: '0 4px 12px rgba(249,115,22,0.3)' }}
          >
            <Plus size={18} color="#fff" strokeWidth={2.5} />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-5 space-y-3 pb-4">

        {/* ── KPI summary cards ──────────────────────────────────────────── */}
        {(() => {
          const totalGallons = entries.reduce((a, e) => a + e.gallons, 0)
          const avgPricePerGal = totalGallons > 0
            ? entries.reduce((a, e) => a + e.pricePerGal * e.gallons, 0) / totalGallons
            : 0
          const estCPM = estMiles && estMiles > 0 && totalSpent > 0
            ? totalSpent / estMiles : null
          // Price trend: last entry vs first entry
          const sortedByDate = [...entries].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
          const priceTrend = sortedByDate.length >= 2
            ? sortedByDate[sortedByDate.length - 1].pricePerGal - sortedByDate[0].pricePerGal
            : 0

          // Mini sparkline for last 8 price-per-gal entries
          const last8 = sortedByDate.slice(-8).map(e => e.pricePerGal)
          const sparkMax = Math.max(...last8, 0.01)
          const sparkMin = Math.min(...last8)
          const sparkRange = sparkMax - sparkMin || 0.01

          const kpis = [
            { icon: DollarSign, bg: '#FFF7ED', iconColor: '#EA580C',
              label: 'This Month', value: fmt(monthSpent), sub: `${fmt(totalSpent)} all time` },
            { icon: Droplets, bg: '#EFF6FF', iconColor: '#2563EB',
              label: 'Total Gallons', value: totalGallons > 0 ? totalGallons.toFixed(1) : '—', sub: `${monthEntries.reduce((a,e) => a + e.gallons, 0).toFixed(1)} gal this month` },
            { icon: Gauge, bg: '#F0FDF4', iconColor: '#16A34A',
              label: 'Avg $/Gallon', value: avgPricePerGal > 0 ? `$${avgPricePerGal.toFixed(3)}` : '—',
              sub: priceTrend !== 0 ? (priceTrend > 0 ? `▲ $${priceTrend.toFixed(3)} vs first fill` : `▼ $${Math.abs(priceTrend).toFixed(3)} vs first fill`) : 'consistent pricing' },
            { icon: TrendingDown, bg: '#FFF1F2', iconColor: '#E11D48',
              label: 'Cost per Mile', value: estCPM ? `$${estCPM.toFixed(3)}` : '—', sub: 'from odometer readings' },
          ]

          return (
            <>
              <div className="grid grid-cols-2 gap-3">
                {kpis.map((k, i) => (
                  <div key={i} className="rounded-2xl p-4" style={{ background: '#FFFFFF', boxShadow: '0 2px 12px rgba(0,0,0,0.06)' }}>
                    <div className="w-9 h-9 rounded-xl flex items-center justify-center mb-3" style={{ background: k.bg }}>
                      <k.icon size={16} color={k.iconColor} />
                    </div>
                    <p className="text-[10px] font-bold uppercase tracking-wider mb-1" style={{ color: '#A1A1AA' }}>{k.label}</p>
                    <p className="text-[20px] font-black text-zinc-900 leading-tight">{k.value}</p>
                    <p className="text-[10px] mt-0.5 truncate" style={{ color: '#A1A1AA' }}>{k.sub}</p>
                  </div>
                ))}
              </div>

              {/* Mini sparkline for price trend */}
              {last8.length >= 3 && (
                <div className="rounded-2xl px-4 py-4" style={{ background: '#FFFFFF', boxShadow: '0 2px 12px rgba(0,0,0,0.06)' }}>
                  <div className="flex items-center justify-between mb-3">
                    <div>
                      <p className="text-[12px] font-bold text-zinc-800">Fuel Price Trend</p>
                      <p className="text-[10px]" style={{ color: '#A1A1AA' }}>Last {last8.length} fill-ups · $/gal</p>
                    </div>
                    <div className="flex items-center gap-1" style={{ color: priceTrend > 0 ? '#E11D48' : '#16A34A' }}>
                      {priceTrend > 0
                        ? <TrendingUp size={14} />
                        : <TrendingDown size={14} />}
                      <span className="text-[11px] font-bold">
                        {priceTrend > 0 ? '+' : ''}{priceTrend.toFixed(3)}
                      </span>
                    </div>
                  </div>
                  <div className="relative">
                    <svg width="100%" height="48" viewBox={`0 0 ${last8.length * 28 - 4} 48`} preserveAspectRatio="none">
                      {/* Area fill */}
                      <defs>
                        <linearGradient id="fuelGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#F97316" stopOpacity="0.25" />
                          <stop offset="100%" stopColor="#F97316" stopOpacity="0.02" />
                        </linearGradient>
                      </defs>
                      <polyline
                        fill="none" stroke="#F97316" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"
                        points={last8.map((v, i) => `${i * 28},${44 - ((v - sparkMin) / sparkRange) * 40}`).join(' ')}
                      />
                      <polygon
                        fill="url(#fuelGrad)"
                        points={[
                          ...last8.map((v, i) => `${i * 28},${44 - ((v - sparkMin) / sparkRange) * 40}`),
                          `${(last8.length - 1) * 28},48`, `0,48`,
                        ].join(' ')}
                      />
                      {/* Dots at each point */}
                      {last8.map((v, i) => (
                        <circle key={i} cx={i * 28} cy={44 - ((v - sparkMin) / sparkRange) * 40} r={3}
                          fill="#F97316" />
                      ))}
                    </svg>
                    {/* Y-axis labels */}
                    <div className="flex justify-between mt-1">
                      {last8.map((v, i) => (
                        <span key={i} className="text-[9px] font-mono" style={{ color: '#A1A1AA' }}>${v.toFixed(2)}</span>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </>
          )
        })()}

        {/* ── Empty state ────────────────────────────────────────────────── */}
        {entries.length === 0 && (
          <div
            className="rounded-3xl px-6 py-10 flex flex-col items-center text-center"
            style={{ background: '#FFFFFF', boxShadow: '0 2px 12px rgba(0,0,0,0.06)' }}
          >
            <div className="w-16 h-16 rounded-2xl flex items-center justify-center mb-4" style={{ background: '#F9F5F2' }}>
              <Fuel size={24} color="#C4BEB8" />
            </div>
            <p className="text-[15px] font-bold text-zinc-600 mb-1">{t(lang, 'noLogs')}</p>
            <button
              onClick={() => setShowForm(true)}
              className="mt-3 inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-[13px] font-bold text-white active:opacity-70"
              style={{ background: '#F97316' }}
            >
              <Plus size={14} />
              {t(lang, 'addFuel')}
            </button>
          </div>
        )}

        {/* ── Entry list ─────────────────────────────────────────────────── */}
        {entries.length > 0 && (
          <div>
            <p className="text-[12px] font-bold uppercase tracking-wider px-1 mb-2" style={{ color: '#A1A1AA' }}>
              {t(lang, 'fuelLog')}
            </p>
            {(() => {
              const allPrices = entries.map(e => e.pricePerGal)
              const maxPrice = Math.max(...allPrices, 0.01)
              const minPrice = Math.min(...allPrices)
              return (
                <div className="space-y-2">
                  {entries.map(e => {
                    const totalCost = e.gallons * e.pricePerGal
                    const priceNorm = (e.pricePerGal - minPrice) / (maxPrice - minPrice || 0.01)
                    const barColor = priceNorm > 0.7 ? '#E11D48' : priceNorm > 0.4 ? '#F97316' : '#16A34A'
                    return (
                      <div key={e.id} className="rounded-2xl overflow-hidden"
                        style={{ background: '#FFFFFF', boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}>
                        {/* Price indicator top bar */}
                        <div className="h-1 w-full" style={{ background: '#F4F0EC' }}>
                          <div className="h-full rounded-full transition-all" style={{ width: `${Math.max(10, priceNorm * 100)}%`, background: barColor }} />
                        </div>
                        <div className="px-4 py-3.5">
                          <div className="flex items-start justify-between">
                            <div className="flex-1 min-w-0">
                              {/* Header: icon + date */}
                              <div className="flex items-center gap-2 mb-2">
                                <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0" style={{ background: '#FFF7ED' }}>
                                  <Fuel size={14} color="#EA580C" />
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <Calendar size={11} color="#A1A1AA" />
                                  <p className="text-[12px] font-semibold" style={{ color: '#71717A' }}>{fmtDate(e.date)}</p>
                                </div>
                              </div>
                              {/* Total cost */}
                              <p className="text-[22px] font-black text-zinc-900 leading-none mb-2">
                                {fmt(totalCost)}
                              </p>
                              {/* Stats row */}
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full"
                                  style={{ background: '#F9F5F2', color: '#52525B' }}>
                                  {e.gallons} gal
                                </span>
                                <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full"
                                  style={{ background: `${barColor}15`, color: barColor }}>
                                  {fmt(e.pricePerGal)}/gal
                                </span>
                                {e.odometer != null && (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full"
                                    style={{ background: '#EFF6FF', color: '#2563EB' }}>
                                    <Gauge size={9} /> {e.odometer.toLocaleString()} mi
                                  </span>
                                )}
                              </div>
                              {e.station !== '—' && (
                                <div className="flex items-center gap-1.5 mt-1.5">
                                  <MapPin size={10} color="#A1A1AA" />
                                  <p className="text-[11px] truncate" style={{ color: '#A1A1AA' }}>{e.station}</p>
                                </div>
                              )}
                            </div>
                            <button onClick={() => handleDelete(e.id)}
                              className="ml-3 w-7 h-7 rounded-full flex items-center justify-center active:opacity-60"
                              style={{ background: '#F4F4F5' }}>
                              <X size={13} color="#A1A1AA" />
                            </button>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )
            })()}
          </div>
        )}
      </div>

      {/* ── Add fuel sheet ─────────────────────────────────────────────── */}
      {showForm && (
        <div className="fixed inset-0 z-40 flex flex-col justify-end">
          <div className="absolute inset-0 bg-black/40" onClick={() => setShowForm(false)} />
          <div
            className="relative rounded-t-3xl px-5 pt-5 z-50 space-y-4"
            style={{
              background: '#F0EBE3',
              paddingBottom: 'max(env(safe-area-inset-bottom), 24px)',
              boxShadow: '0 -8px 32px rgba(0,0,0,0.15)',
            }}
          >
            {/* Handle */}
            <div className="w-10 h-1 rounded-full mx-auto mb-2" style={{ background: '#E4DDD5' }} />
            <div className="flex items-center justify-between">
              <h2 className="text-[18px] font-black text-zinc-900">{t(lang, 'addFuel')}</h2>
              <button
                onClick={() => setShowForm(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center active:opacity-60"
                style={{ background: '#E4DDD5' }}
              >
                <X size={15} color="#71717A" />
              </button>
            </div>

            <Field label={t(lang, 'date')}>
              <input type="date" value={date} onChange={e => setDate(e.target.value)}
                className="w-full rounded-xl px-4 py-3 text-[15px] text-zinc-900 focus:outline-none"
                style={{ background: '#FFFFFF', border: '1.5px solid #E4DDD5' }} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t(lang, 'gallons')}>
                <input type="number" inputMode="decimal" placeholder="12.5" value={gallons}
                  onChange={e => setGallons(e.target.value)}
                  className="w-full rounded-xl px-4 py-3 text-[15px] text-zinc-900 placeholder-zinc-300 focus:outline-none"
                  style={{ background: '#FFFFFF', border: '1.5px solid #E4DDD5' }} />
              </Field>
              <Field label={t(lang, 'pricePerGal')}>
                <input type="number" inputMode="decimal" placeholder="3.89" value={pricePer}
                  onChange={e => setPricePer(e.target.value)}
                  className="w-full rounded-xl px-4 py-3 text-[15px] text-zinc-900 placeholder-zinc-300 focus:outline-none"
                  style={{ background: '#FFFFFF', border: '1.5px solid #E4DDD5' }} />
              </Field>
            </div>
            <Field label={`${t(lang, 'odometer')} (optional)`}>
              <input type="number" inputMode="numeric" placeholder="148250" value={odometer}
                onChange={e => setOdometer(e.target.value)}
                className="w-full rounded-xl px-4 py-3 text-[15px] text-zinc-900 placeholder-zinc-300 focus:outline-none"
                style={{ background: '#FFFFFF', border: '1.5px solid #E4DDD5' }} />
            </Field>
            <Field label={`${t(lang, 'station')} (optional)`}>
              <input type="text" placeholder="Love's Travel Stop" value={station}
                onChange={e => setStation(e.target.value)}
                className="w-full rounded-xl px-4 py-3 text-[15px] text-zinc-900 placeholder-zinc-300 focus:outline-none"
                style={{ background: '#FFFFFF', border: '1.5px solid #E4DDD5' }} />
            </Field>

            {totalPreview != null && (
              <div
                className="px-4 py-3 rounded-xl flex items-center justify-between"
                style={{ background: '#FFF7ED', border: '1px solid rgba(234,88,12,0.2)' }}
              >
                <span className="text-[13px] font-semibold" style={{ color: '#EA580C' }}>{t(lang, 'totalCost')}</span>
                <span className="text-[18px] font-black" style={{ color: '#EA580C' }}>{fmt(totalPreview)}</span>
              </div>
            )}

            <div className="flex gap-3">
              <button onClick={() => setShowForm(false)}
                className="flex-1 py-3.5 rounded-2xl text-[14px] font-bold active:opacity-70"
                style={{ background: '#E4DDD5', color: '#71717A' }}>
                {t(lang, 'cancel')}
              </button>
              <button onClick={handleSave} disabled={!gallons || !pricePer}
                className="flex-1 py-3.5 rounded-2xl text-[14px] font-black text-white active:opacity-80 disabled:opacity-40"
                style={{ background: '#F97316' }}>
                {t(lang, 'saveEntry')}
              </button>
            </div>
          </div>
        </div>
      )}

      <BottomNav lang={lang} />
    </main>
  )
}
