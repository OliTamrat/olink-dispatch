'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Navigation, Mail, Clock } from 'lucide-react'
import { api, type LoadDetail } from '@/lib/api'
import { t, type Lang } from '@/lib/i18n'
import BottomNav from '@/components/BottomNav'

// Progress steps
const STEPS = [
  { statuses: ['dispatched'],               label: 'Assigned',   labelEs: 'Asignado',  color: '#71717A', bg: '#F4F4F5' },
  { statuses: ['at_pickup', 'picked_up'],   label: 'Pickup',     labelEs: 'Recolecta', color: '#EA580C', bg: '#FFF7ED' },
  { statuses: ['in_transit'],               label: 'In Transit', labelEs: 'En Ruta',   color: '#2563EB', bg: '#EFF6FF' },
  { statuses: ['at_delivery', 'delivered'], label: 'Delivered',  labelEs: 'Entregado', color: '#16A34A', bg: '#F0FDF4' },
] as const

function getStepIdx(status: string): number {
  for (let i = 0; i < STEPS.length; i++) {
    if ((STEPS[i].statuses as readonly string[]).includes(status)) return i
  }
  return 0
}

function formatTime(iso: string | null): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString([], {
    weekday: 'short', month: 'short', day: 'numeric',
    hour: '2-digit', minute: '2-digit',
  })
}

function formatDate(iso: string | null): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString([], {
    month: 'short', day: 'numeric', year: 'numeric',
  })
}

function mapsUrl(addr: string): string {
  return `https://maps.google.com/?q=${encodeURIComponent(addr)}`
}

export default function LoadPage() {
  const router = useRouter()
  const [lang,    setLang]    = useState<Lang>('en')
  const [load,    setLoad]    = useState<LoadDetail | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const token = localStorage.getItem('driver_token')
    if (!token) { router.replace('/login'); return }
    try {
      const info = JSON.parse(localStorage.getItem('driver_info') ?? '{}')
      setLang((info.preferred_language ?? 'en') as Lang)
    } catch { /**/ }
    api.getLoad().then(r => setLoad(r.load)).catch(() => {}).finally(() => setLoading(false))
  }, [router])

  const stepIdx    = load ? getStepIdx(load.status) : 0
  const activeStep = STEPS[stepIdx]
  const isComplete = load?.status === 'delivered'

  return (
    <main
      className="min-h-[100dvh] flex flex-col"
      style={{ background: '#F0EBE3', paddingBottom: 96 }}
    >

      {/* ── Header ─────────────────────────────────────────────────────── */}
      <div
        className="flex items-center gap-3 px-5"
        style={{
          paddingTop: 'max(env(safe-area-inset-top), 52px)',
          paddingBottom: 12,
        }}
      >
        <button
          onClick={() => router.back()}
          className="w-9 h-9 rounded-full flex items-center justify-center active:opacity-60 transition-opacity shrink-0"
          style={{ background: '#FFFFFF', boxShadow: '0 2px 8px rgba(0,0,0,0.08)' }}
        >
          <ArrowLeft size={17} color="#18181B" strokeWidth={2.5} />
        </button>
        <h1 className="flex-1 text-[18px] font-black text-zinc-900 tracking-tight">
          {t(lang, 'loadDetails')}
        </h1>
        {/* Lang toggle */}
        <div className="flex rounded-xl overflow-hidden" style={{ background: '#E4DDD5' }}>
          {(['en', 'es'] as Lang[]).map(l => (
            <button
              key={l} onClick={() => setLang(l)}
              className="px-2.5 py-1.5 text-[11px] font-bold uppercase transition-all"
              style={{
                background: lang === l ? '#18181B' : 'transparent',
                color: lang === l ? '#fff' : '#71717A',
                borderRadius: 10,
              }}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      {/* ── Loading ─────────────────────────────────────────────────────── */}
      {loading && (
        <div className="flex-1 flex items-center justify-center">
          <div
            className="w-7 h-7 rounded-full"
            style={{
              border: '2.5px solid #E4DDD5',
              borderTopColor: '#F97316',
              animation: 'spin 0.8s linear infinite',
            }}
          />
        </div>
      )}

      {/* ── No load ─────────────────────────────────────────────────────── */}
      {!loading && !load && (
        <div className="flex-1 flex flex-col items-center justify-center px-8 text-center gap-4">
          <div
            className="w-20 h-20 rounded-3xl flex items-center justify-center"
            style={{ background: '#FFFFFF', boxShadow: '0 4px 16px rgba(0,0,0,0.07)' }}
          >
            <svg width="40" height="36" viewBox="0 0 40 36" fill="none">
              <rect x="1" y="4" width="24" height="19" rx="2" stroke="#A1A1AA" strokeWidth="2"/>
              <path d="M25 10h8l5 7v9H25" stroke="#A1A1AA" strokeWidth="2" strokeLinejoin="round"/>
              <circle cx="9" cy="32" r="3.5" stroke="#A1A1AA" strokeWidth="2"/>
              <circle cx="30" cy="32" r="3.5" stroke="#A1A1AA" strokeWidth="2"/>
            </svg>
          </div>
          <p className="text-[18px] font-bold text-zinc-700">{t(lang, 'noLoadDetails')}</p>
          <button
            onClick={() => router.back()}
            className="px-8 py-3 rounded-full text-[15px] font-bold active:opacity-70 transition-opacity text-white"
            style={{ background: '#F97316' }}
          >
            {t(lang, 'back')}
          </button>
        </div>
      )}

      {/* ── Load content ────────────────────────────────────────────────── */}
      {!loading && load && (
        <div className="flex-1 overflow-y-auto pb-4 space-y-3 px-5">

          {/* ── Load # + status card ────────────────────────────────────── */}
          <div
            className="rounded-3xl overflow-hidden"
            style={{ background: '#FFFFFF', boxShadow: '0 4px 24px rgba(0,0,0,0.08)' }}
          >
            {/* Status accent strip */}
            <div style={{ height: 3, background: `linear-gradient(90deg, ${activeStep.color}, transparent)` }} />
            <div className="p-5">
              <div className="flex items-start justify-between mb-4">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider mb-1" style={{ color: '#A1A1AA' }}>Load #</p>
                  <p className="text-[28px] font-black text-zinc-900 leading-none tracking-tight">
                    {load.load_number ?? '—'}
                  </p>
                </div>
                <span
                  className="text-[12px] font-bold px-3 py-1.5 rounded-full mt-1"
                  style={{ background: activeStep.bg, color: activeStep.color }}
                >
                  {lang === 'en' ? activeStep.label : activeStep.labelEs}
                </span>
              </div>

              {/* Progress dots */}
              <div className="flex items-start gap-0">
                {STEPS.map((step, i) => {
                  const isDone   = i < stepIdx
                  const isActive = i === stepIdx
                  const label    = lang === 'en' ? step.label : step.labelEs
                  return (
                    <div key={i} className="flex-1 flex flex-col items-center relative">
                      {i > 0 && (
                        <div style={{
                          position: 'absolute', top: 10, right: '50%', left: '-50%', height: 2,
                          background: i <= stepIdx ? STEPS[i - 1].color : '#E4DDD5',
                        }} />
                      )}
                      <div
                        className="flex items-center justify-center rounded-full relative z-10"
                        style={{
                          width: 22, height: 22,
                          background: isActive ? step.color : isDone ? step.bg : '#F4F4F5',
                          border: `2px solid ${isActive ? step.color : isDone ? step.color : '#E4DDD5'}`,
                          boxShadow: isActive ? `0 0 0 3px ${step.bg}` : 'none',
                        }}
                      >
                        {isDone && (
                          <svg width="9" height="7" viewBox="0 0 9 7" fill="none">
                            <path d="M1 3.5L3 5.5L8 1" stroke={step.color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                          </svg>
                        )}
                        {isActive && <div style={{ width: 6, height: 6, borderRadius: '50%', background: '#fff' }} />}
                      </div>
                      <p className="text-[9px] font-bold uppercase tracking-wide text-center mt-1.5"
                        style={{ color: isActive ? step.color : isDone ? step.color : '#C4BEB8' }}>
                        {label}
                      </p>
                    </div>
                  )
                })}
              </div>

              {/* KPI mini strip */}
              {(load.weight_lbs || load.commodity) && (
                <div className="flex gap-2 mt-4 pt-3" style={{ borderTop: '1px solid #F4F0EC' }}>
                  {load.commodity && (
                    <div className="flex-1 px-3 py-2 rounded-xl" style={{ background: '#F9F5F2' }}>
                      <p className="text-[9px] font-bold uppercase tracking-wider mb-0.5" style={{ color: '#A1A1AA' }}>Cargo</p>
                      <p className="text-[12px] font-bold text-zinc-800 truncate">{load.commodity}</p>
                    </div>
                  )}
                  {load.weight_lbs && (
                    <div className="flex-1 px-3 py-2 rounded-xl" style={{ background: '#F9F5F2' }}>
                      <p className="text-[9px] font-bold uppercase tracking-wider mb-0.5" style={{ color: '#A1A1AA' }}>Weight</p>
                      <p className="text-[12px] font-bold text-zinc-800">{load.weight_lbs.toLocaleString()} lbs</p>
                      <div className="h-1 rounded-full mt-1 overflow-hidden" style={{ background: '#E4DDD5' }}>
                        <div className="h-full rounded-full" style={{
                          width: `${Math.min(100, (load.weight_lbs / 44000) * 100)}%`,
                          background: load.weight_lbs > 38000 ? '#EF4444' : load.weight_lbs > 28000 ? '#F97316' : '#16A34A',
                        }} />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* ── Route card ──────────────────────────────────────────────── */}
          <div
            className="rounded-3xl overflow-hidden"
            style={{ background: '#FFFFFF', boxShadow: '0 4px 24px rgba(0,0,0,0.08)' }}
          >
            {/* Pickup */}
            <div className="px-5 py-4">
              <div className="flex items-start gap-3">
                <div className="flex flex-col items-center pt-1">
                  <div
                    className="w-3 h-3 rounded-full shrink-0"
                    style={{ background: '#F97316', boxShadow: '0 0 0 3px rgba(249,115,22,0.15)' }}
                  />
                  <div className="w-px flex-1 mt-2 mb-0" style={{ background: '#E4DDD5', minHeight: 32 }} />
                </div>
                <div className="flex-1 pb-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider mb-1" style={{ color: '#F97316' }}>
                    {t(lang, 'pickup')}
                  </p>
                  <p className="text-[16px] font-bold text-zinc-900 leading-snug">
                    {load.pickup_location ?? '—'}
                  </p>
                  {load.pickup_time && (
                    <div className="flex items-center gap-1.5 mt-1.5">
                      <Clock size={11} color="#A1A1AA" />
                      <p className="text-[12px]" style={{ color: '#A1A1AA' }}>{formatTime(load.pickup_time)}</p>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Delivery */}
            <div className="px-5 py-4" style={{ borderTop: '1px solid #F4F0EC' }}>
              <div className="flex items-start gap-3">
                <div className="w-3 h-3 rounded-full shrink-0 mt-1" style={{ background: '#16A34A', boxShadow: '0 0 0 3px rgba(22,163,74,0.15)' }} />
                <div className="flex-1">
                  <p className="text-[11px] font-bold uppercase tracking-wider mb-1" style={{ color: '#16A34A' }}>
                    {t(lang, 'delivery')}
                  </p>
                  <p className="text-[16px] font-bold text-zinc-900 leading-snug">
                    {load.delivery_location ?? '—'}
                  </p>
                  {load.delivery_time && (
                    <div className="flex items-center gap-1.5 mt-1.5">
                      <Clock size={11} color="#A1A1AA" />
                      <p className="text-[12px]" style={{ color: '#A1A1AA' }}>{formatTime(load.delivery_time)}</p>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Journey progress strip */}
            <div className="px-5 py-2.5" style={{ borderTop: '1px solid #F4F0EC', background: '#FAFAF9' }}>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: '#A1A1AA' }}>Journey Progress</span>
                <span className="text-[10px] font-bold" style={{ color: activeStep.color }}>
                  {lang === 'en' ? activeStep.label : activeStep.labelEs}
                </span>
              </div>
              <div className="flex gap-0.5">
                {[0, 1, 2, 3].map(i => (
                  <div key={i} className="flex-1 rounded-full" style={{
                    height: 4,
                    background: i <= stepIdx ? activeStep.color : '#E4DDD5',
                    opacity: i === stepIdx ? 1 : i < stepIdx ? 0.55 : 0.25,
                  }} />
                ))}
              </div>
            </div>

            {/* Navigate buttons */}
            <div className="px-4 pb-4 grid grid-cols-2 gap-2">
              {load.pickup_location && (
                <a
                  href={mapsUrl(load.pickup_location)}
                  target="_blank" rel="noreferrer"
                  className="flex items-center justify-center gap-2 py-3.5 rounded-2xl active:opacity-70 transition-opacity"
                  style={{ background: '#F97316' }}
                >
                  <Navigation size={14} color="#fff" strokeWidth={2.5} />
                  <span className="text-[13px] font-bold text-white">{t(lang, 'navigatePickup')}</span>
                </a>
              )}
              {load.delivery_location && (
                <a
                  href={mapsUrl(load.delivery_location)}
                  target="_blank" rel="noreferrer"
                  className="flex items-center justify-center gap-2 py-3.5 rounded-2xl active:opacity-70 transition-opacity"
                  style={{ background: '#16A34A' }}
                >
                  <Navigation size={14} color="#fff" strokeWidth={2.5} />
                  <span className="text-[13px] font-bold text-white">{t(lang, 'navigateDelivery')}</span>
                </a>
              )}
            </div>
          </div>

          {/* ── Cargo card ──────────────────────────────────────────────── */}
          {(load.commodity || load.weight_lbs) && (
            <div
              className="rounded-2xl px-5 py-4"
              style={{ background: '#FFFFFF', boxShadow: '0 2px 12px rgba(0,0,0,0.06)' }}
            >
              <div className="flex items-center justify-between mb-2">
                <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: '#A1A1AA' }}>
                  {t(lang, 'commodity')}
                </p>
                {load.weight_lbs && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{
                    background: load.weight_lbs > 38000 ? '#FEF2F2' : '#F0FDF4',
                    color: load.weight_lbs > 38000 ? '#EF4444' : '#16A34A',
                  }}>
                    {load.weight_lbs > 38000 ? 'Heavy Load' : 'Standard'}
                  </span>
                )}
              </div>
              <p className="text-[18px] font-bold text-zinc-900 mb-3">{load.commodity ?? '—'}</p>
              {load.weight_lbs && (
                <div>
                  <div className="flex items-center justify-between text-[11px] mb-1.5">
                    <span className="font-bold text-zinc-700">{load.weight_lbs.toLocaleString()} lbs</span>
                    <span style={{ color: '#A1A1AA' }}>{Math.round((load.weight_lbs / 44000) * 100)}% of max payload</span>
                  </div>
                  <div className="h-2.5 rounded-full overflow-hidden" style={{ background: '#F4F0EC' }}>
                    <div className="h-full rounded-full" style={{
                      width: `${Math.min(100, (load.weight_lbs / 44000) * 100)}%`,
                      background: load.weight_lbs > 38000
                        ? 'linear-gradient(90deg,#F97316,#EF4444)'
                        : 'linear-gradient(90deg,#16A34A,#22C55E)',
                    }} />
                  </div>
                  <div className="flex justify-between mt-1">
                    <span className="text-[9px]" style={{ color: '#C4BEB8' }}>0</span>
                    <span className="text-[9px]" style={{ color: '#C4BEB8' }}>22k</span>
                    <span className="text-[9px]" style={{ color: '#C4BEB8' }}>44k lbs</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ── Broker card ─────────────────────────────────────────────── */}
          {(load.broker_name || load.broker_email) && (
            <div
              className="rounded-2xl px-5 py-4"
              style={{ background: '#FFFFFF', boxShadow: '0 2px 12px rgba(0,0,0,0.06)' }}
            >
              <p className="text-[11px] font-bold uppercase tracking-wider mb-3" style={{ color: '#A1A1AA' }}>
                {t(lang, 'broker')}
              </p>
              <p className="text-[18px] font-bold text-zinc-900 mb-3">{load.broker_name ?? '—'}</p>
              {load.broker_email && (
                <a
                  href={`mailto:${load.broker_email}`}
                  className="flex items-center justify-center gap-2 py-3.5 rounded-2xl active:opacity-70 transition-opacity"
                  style={{ background: '#EFF6FF' }}
                >
                  <Mail size={15} color="#2563EB" strokeWidth={2} />
                  <span className="text-[13px] font-bold" style={{ color: '#2563EB' }}>{t(lang, 'emailBroker')}</span>
                </a>
              )}
            </div>
          )}

          {/* ── Instructions ────────────────────────────────────────────── */}
          {load.driver_instructions && (
            <div
              className="rounded-2xl px-5 py-4"
              style={{ background: '#FFFFFF', boxShadow: '0 2px 12px rgba(0,0,0,0.06)' }}
            >
              <p className="text-[11px] font-bold uppercase tracking-wider mb-3" style={{ color: '#A1A1AA' }}>
                {t(lang, 'instructions')}
              </p>
              <p className="text-[14px] leading-relaxed text-zinc-700">{load.driver_instructions}</p>
            </div>
          )}

          {/* ── Timeline card ───────────────────────────────────────────── */}
          {(load.pickup_time || load.delivery_time) && (() => {
            const daysLeft = load.delivery_time
              ? Math.ceil((new Date(load.delivery_time).getTime() - Date.now()) / 86400000)
              : null
            return (
              <div
                className="rounded-2xl px-5 py-4"
                style={{ background: '#FFFFFF', boxShadow: '0 2px 12px rgba(0,0,0,0.06)' }}
              >
                <p className="text-[11px] font-bold uppercase tracking-wider mb-3" style={{ color: '#A1A1AA' }}>Timeline</p>
                <div className="flex items-stretch gap-3">
                  <div className="flex flex-col items-center" style={{ paddingTop: 2 }}>
                    <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: '#F97316' }} />
                    <div className="flex-1 w-px my-1.5" style={{ background: '#E4DDD5', minHeight: 24 }} />
                    <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{
                      background: isComplete ? '#16A34A' : '#E4DDD5',
                      border: isComplete ? 'none' : '2px solid #C4BEB8',
                    }} />
                  </div>
                  <div className="flex-1">
                    <div className="mb-3">
                      <p className="text-[10px] font-bold uppercase tracking-wider mb-0.5" style={{ color: '#F97316' }}>Pickup</p>
                      <p className="text-[14px] font-bold text-zinc-800">{formatDate(load.pickup_time)}</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider mb-0.5"
                        style={{ color: isComplete ? '#16A34A' : '#A1A1AA' }}>
                        Est. Delivery
                      </p>
                      <p className="text-[14px] font-bold text-zinc-800">{formatDate(load.delivery_time)}</p>
                      {daysLeft != null && !isComplete && (
                        <span className="inline-block mt-1.5 text-[10px] font-bold px-2 py-0.5 rounded-full" style={{
                          background: daysLeft <= 0 ? '#FEF2F2' : daysLeft === 1 ? '#FFF7ED' : '#F0FDF4',
                          color: daysLeft <= 0 ? '#EF4444' : daysLeft === 1 ? '#EA580C' : '#16A34A',
                        }}>
                          {daysLeft <= 0 ? 'Overdue' : daysLeft === 1 ? 'Due tomorrow' : `${daysLeft} days remaining`}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )
          })()}

          {/* ── Completion banner ───────────────────────────────────────── */}
          {isComplete && (
            <div
              className="rounded-2xl px-5 py-5 flex items-center gap-4"
              style={{ background: '#F0FDF4', border: '1px solid rgba(22,163,74,0.2)' }}
            >
              <div
                className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0"
                style={{ background: '#16A34A' }}
              >
                <svg width="22" height="18" viewBox="0 0 22 18" fill="none">
                  <path d="M1.5 9L7.5 15L20.5 1.5" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </div>
              <div>
                <p className="text-[16px] font-bold" style={{ color: '#16A34A' }}>Load Delivered</p>
                <p className="text-[13px] mt-0.5" style={{ color: '#52525B' }}>Great work — dispatcher has been notified.</p>
              </div>
            </div>
          )}

        </div>
      )}

      <BottomNav lang={lang} />

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </main>
  )
}
