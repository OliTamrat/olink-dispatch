'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus, X, Gauge, DollarSign, MapPin, Calendar, Fuel } from 'lucide-react'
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

        {/* ── Stats ──────────────────────────────────────────────────────── */}
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl p-4" style={{ background: '#FFFFFF', boxShadow: '0 2px 12px rgba(0,0,0,0.06)' }}>
            <div className="w-9 h-9 rounded-xl flex items-center justify-center mb-3" style={{ background: '#FFF7ED' }}>
              <DollarSign size={16} color="#EA580C" />
            </div>
            <p className="text-[11px] font-bold uppercase tracking-wider mb-1" style={{ color: '#A1A1AA' }}>
              {t(lang, 'monthSpent')}
            </p>
            <p className="text-[22px] font-black text-zinc-900">{fmt(monthSpent)}</p>
            <p className="text-[11px] mt-0.5" style={{ color: '#A1A1AA' }}>{fmt(totalSpent)} all time</p>
          </div>
          <div className="rounded-2xl p-4" style={{ background: '#FFFFFF', boxShadow: '0 2px 12px rgba(0,0,0,0.06)' }}>
            <div className="w-9 h-9 rounded-xl flex items-center justify-center mb-3" style={{ background: '#EFF6FF' }}>
              <Gauge size={16} color="#2563EB" />
            </div>
            <p className="text-[11px] font-bold uppercase tracking-wider mb-1" style={{ color: '#A1A1AA' }}>
              {t(lang, 'totalMiles')}
            </p>
            <p className="text-[22px] font-black text-zinc-900">
              {estMiles != null ? estMiles.toLocaleString() : '—'}
            </p>
            <p className="text-[11px] mt-0.5" style={{ color: '#A1A1AA' }}>from odometer</p>
          </div>
        </div>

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
            <div className="space-y-2">
              {entries.map(e => (
                <div
                  key={e.id}
                  className="rounded-2xl px-4 py-4"
                  style={{ background: '#FFFFFF', boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}
                >
                  <div className="flex items-start justify-between">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-2">
                        <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0" style={{ background: '#FFF7ED' }}>
                          <Fuel size={14} color="#EA580C" />
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Calendar size={11} color="#A1A1AA" />
                          <p className="text-[12px] font-medium" style={{ color: '#71717A' }}>{fmtDate(e.date)}</p>
                        </div>
                      </div>
                      <p className="text-[22px] font-black text-zinc-900 leading-none mb-1.5">
                        {fmt(e.gallons * e.pricePerGal)}
                      </p>
                      <div className="flex flex-wrap gap-x-3 gap-y-1">
                        <span className="text-[12px]" style={{ color: '#71717A' }}>
                          <span className="font-bold text-zinc-700">{e.gallons}</span> gal
                          <span className="mx-1" style={{ color: '#C4BEB8' }}>·</span>
                          <span className="font-bold text-zinc-700">{fmt(e.pricePerGal)}</span>/gal
                        </span>
                        {e.odometer != null && (
                          <span className="text-[12px] flex items-center gap-1" style={{ color: '#71717A' }}>
                            <Gauge size={11} color="#A1A1AA" />
                            <span className="font-bold text-zinc-700">{e.odometer.toLocaleString()}</span> mi
                          </span>
                        )}
                      </div>
                      {e.station !== '—' && (
                        <div className="flex items-center gap-1.5 mt-2">
                          <MapPin size={11} color="#A1A1AA" />
                          <p className="text-[12px] truncate" style={{ color: '#71717A' }}>{e.station}</p>
                        </div>
                      )}
                    </div>
                    <button
                      onClick={() => handleDelete(e.id)}
                      className="ml-3 w-7 h-7 rounded-full flex items-center justify-center transition-colors active:opacity-60"
                      style={{ background: '#F4F4F5' }}
                    >
                      <X size={13} color="#A1A1AA" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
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
