'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Clock, User, Mail, Navigation, FileText, Package, Weight } from 'lucide-react'
import { api, type LoadDetail } from '@/lib/api'
import { t, type Lang } from '@/lib/i18n'
import BottomNav from '@/components/BottomNav'

// All possible load statuses in order
const PROGRESS_STEPS = ['dispatched', 'at_pickup', 'picked_up', 'in_transit', 'at_delivery', 'delivered'] as const
type ProgressStatus = typeof PROGRESS_STEPS[number]

const STEP_LABELS: Record<ProgressStatus, string> = {
  dispatched:  'Assigned',
  at_pickup:   'At Pickup',
  picked_up:   'Picked Up',
  in_transit:  'In Transit',
  at_delivery: 'At Delivery',
  delivered:   'Delivered',
}

// Condensed to 4 display steps for compact progress bar
const DISPLAY_STEPS: { statuses: ProgressStatus[]; label: string; color: string }[] = [
  { statuses: ['dispatched'],                    label: 'Assigned',  color: '#888' },
  { statuses: ['at_pickup', 'picked_up'],        label: 'Pickup',    color: '#F5A623' },
  { statuses: ['in_transit'],                    label: 'En Route',  color: '#3B8EF3' },
  { statuses: ['at_delivery', 'delivered'],      label: 'Delivery',  color: '#06C167' },
]

function getDisplayStep(status: string): number {
  for (let i = 0; i < DISPLAY_STEPS.length; i++) {
    if (DISPLAY_STEPS[i].statuses.includes(status as ProgressStatus)) return i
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

function mapsUrl(address: string): string {
  return `https://maps.google.com/?q=${encodeURIComponent(address)}`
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

  const activeStep = load ? getDisplayStep(load.status) : 0
  const activeColor = DISPLAY_STEPS[activeStep]?.color ?? '#888'

  return (
    <main className="min-h-screen flex flex-col" style={{ background: '#000', paddingBottom: 80 }}>

      {/* ── Header ── */}
      <div
        className="flex items-center gap-3 px-4"
        style={{ paddingTop: 'max(env(safe-area-inset-top), 48px)', paddingBottom: 16 }}
      >
        <button
          onClick={() => router.back()}
          className="w-9 h-9 rounded-full flex items-center justify-center transition-opacity active:opacity-50"
          style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.1)' }}
        >
          <ArrowLeft size={17} className="text-white" />
        </button>
        <h1 className="text-[18px] font-black flex-1 tracking-tight text-white">
          {t(lang, 'loadDetails')}
        </h1>
        <div
          className="flex rounded-full overflow-hidden"
          style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.08)' }}
        >
          {(['en', 'es'] as Lang[]).map(l => (
            <button
              key={l} onClick={() => setLang(l)}
              className="px-2.5 py-1.5 text-[11px] font-bold uppercase transition-all"
              style={{
                background: lang === l ? 'rgba(255,255,255,0.15)' : 'transparent',
                color: lang === l ? '#fff' : 'rgba(255,255,255,0.3)',
              }}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      {loading && (
        <div className="flex-1 flex items-center justify-center" style={{ color: 'rgba(255,255,255,0.25)' }}>
          <div className="w-6 h-6 rounded-full btn-spin" style={{ border: '2px solid rgba(255,255,255,0.1)', borderTopColor: 'rgba(255,255,255,0.5)' }} />
        </div>
      )}

      {!loading && !load && (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 px-6 text-center">
          <div
            className="w-16 h-16 rounded-3xl flex items-center justify-center mb-2"
            style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}
          >
            <svg width="28" height="22" viewBox="0 0 24 20" fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <rect x="1" y="3" width="15" height="13" rx="1"/>
              <path d="M16 8h4l3 3v5h-7"/>
              <circle cx="5.5" cy="18.5" r="2"/>
              <circle cx="18.5" cy="18.5" r="2"/>
            </svg>
          </div>
          <p className="text-[15px] font-semibold" style={{ color: 'rgba(255,255,255,0.45)' }}>
            {t(lang, 'noLoadDetails')}
          </p>
          <button
            onClick={() => router.back()}
            className="mt-2 px-6 py-2.5 rounded-2xl text-[14px] font-bold active:opacity-70"
            style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.55)' }}
          >
            {t(lang, 'back')}
          </button>
        </div>
      )}

      {!loading && load && (
        <div className="flex-1 overflow-y-auto px-4 pb-4 space-y-3">

          {/* ── Load # + progress bar ── */}
          <div
            className="rounded-3xl overflow-hidden"
            style={{ background: '#111', border: '1px solid rgba(255,255,255,0.07)' }}
          >
            {/* Load number */}
            <div className="px-5 pt-5 pb-4" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
              <p className="text-[11px] font-black uppercase tracking-[0.15em] mb-1" style={{ color: 'rgba(255,255,255,0.3)' }}>
                Load #
              </p>
              <p className="text-[32px] font-black tracking-tight text-white leading-none">
                {load.load_number ?? '—'}
              </p>
            </div>

            {/* Status progress bar */}
            <div className="px-5 py-4">
              <div className="flex items-center gap-0">
                {DISPLAY_STEPS.map((step, i) => {
                  const isActive = i === activeStep
                  const isDone   = i < activeStep
                  const color    = isDone || isActive ? step.color : 'rgba(255,255,255,0.12)'
                  return (
                    <div key={i} className="flex items-center flex-1">
                      {/* Node */}
                      <div className="flex flex-col items-center" style={{ minWidth: 36 }}>
                        <div
                          className="w-7 h-7 rounded-full flex items-center justify-center"
                          style={{
                            background: isActive ? step.color : isDone ? `${step.color}30` : 'rgba(255,255,255,0.06)',
                            border: `1.5px solid ${color}`,
                          }}
                        >
                          {isDone
                            ? (
                              <svg width="10" height="8" viewBox="0 0 10 8" fill="none">
                                <path d="M1 4L3.5 6.5L9 1" stroke={step.color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                              </svg>
                            )
                            : isActive
                            ? <div className="w-2 h-2 rounded-full" style={{ background: '#000' }} />
                            : null
                          }
                        </div>
                        <span
                          className="text-[9px] font-bold mt-1.5 text-center whitespace-nowrap"
                          style={{ color: isActive ? step.color : isDone ? `${step.color}80` : 'rgba(255,255,255,0.2)' }}
                        >
                          {step.label}
                        </span>
                      </div>
                      {/* Connector line */}
                      {i < DISPLAY_STEPS.length - 1 && (
                        <div
                          className="flex-1 h-px mx-1"
                          style={{ background: i < activeStep ? DISPLAY_STEPS[i].color : 'rgba(255,255,255,0.08)' }}
                        />
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>

          {/* ── Route ── */}
          <div
            className="rounded-2xl overflow-hidden"
            style={{ background: '#111', border: '1px solid rgba(255,255,255,0.07)' }}
          >
            <p
              className="text-[10px] font-black uppercase tracking-[0.15em] px-5 pt-4 pb-3"
              style={{ color: 'rgba(255,255,255,0.28)' }}
            >
              Route
            </p>

            {/* Pickup */}
            <div className="px-5 pb-4" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
              <div className="flex items-start gap-3">
                <div className="w-3 h-3 rounded-full mt-1 shrink-0" style={{ background: '#F5A623', boxShadow: '0 0 8px rgba(245,166,35,0.5)' }} />
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] font-black uppercase tracking-wider mb-1" style={{ color: '#F5A623' }}>
                    {t(lang, 'pickup')}
                  </p>
                  <p className="text-[15px] font-bold leading-snug text-white">
                    {load.pickup_location ?? '—'}
                  </p>
                  <div className="flex items-center gap-1.5 mt-1.5">
                    <Clock size={11} style={{ color: 'rgba(255,255,255,0.25)' }} />
                    <p className="text-[12px]" style={{ color: 'rgba(255,255,255,0.35)' }}>
                      {formatTime(load.pickup_time)}
                    </p>
                  </div>
                </div>
              </div>
              {load.pickup_location && (
                <a
                  href={mapsUrl(load.pickup_location)}
                  target="_blank" rel="noreferrer"
                  className="mt-3 w-full flex items-center justify-center gap-2 py-3 rounded-2xl active:opacity-70 transition-opacity"
                  style={{ background: 'rgba(245,166,35,0.1)', border: '1px solid rgba(245,166,35,0.2)' }}
                >
                  <Navigation size={14} strokeWidth={2.5} style={{ color: '#F5A623' }} />
                  <span className="text-[13px] font-bold" style={{ color: '#F5A623' }}>
                    {t(lang, 'navigatePickup')}
                  </span>
                </a>
              )}
            </div>

            {/* Delivery */}
            <div className="px-5 py-4">
              <div className="flex items-start gap-3">
                <div className="w-3 h-3 rounded-full mt-1 shrink-0" style={{ background: '#06C167', boxShadow: '0 0 8px rgba(6,193,103,0.5)' }} />
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] font-black uppercase tracking-wider mb-1" style={{ color: '#06C167' }}>
                    {t(lang, 'delivery')}
                  </p>
                  <p className="text-[15px] font-bold leading-snug text-white">
                    {load.delivery_location ?? '—'}
                  </p>
                  <div className="flex items-center gap-1.5 mt-1.5">
                    <Clock size={11} style={{ color: 'rgba(255,255,255,0.25)' }} />
                    <p className="text-[12px]" style={{ color: 'rgba(255,255,255,0.35)' }}>
                      {formatTime(load.delivery_time)}
                    </p>
                  </div>
                </div>
              </div>
              {load.delivery_location && (
                <a
                  href={mapsUrl(load.delivery_location)}
                  target="_blank" rel="noreferrer"
                  className="mt-3 w-full flex items-center justify-center gap-2 py-3 rounded-2xl active:opacity-70 transition-opacity"
                  style={{ background: 'rgba(6,193,103,0.1)', border: '1px solid rgba(6,193,103,0.2)' }}
                >
                  <Navigation size={14} strokeWidth={2.5} style={{ color: '#06C167' }} />
                  <span className="text-[13px] font-bold" style={{ color: '#06C167' }}>
                    {t(lang, 'navigateDelivery')}
                  </span>
                </a>
              )}
            </div>
          </div>

          {/* ── Cargo ── */}
          {(load.commodity || load.weight_lbs) && (
            <div
              className="rounded-2xl px-5 py-4"
              style={{ background: '#111', border: '1px solid rgba(255,255,255,0.07)' }}
            >
              <p className="text-[10px] font-black uppercase tracking-[0.15em] mb-3" style={{ color: 'rgba(255,255,255,0.28)' }}>
                {t(lang, 'commodity')}
              </p>
              <div className="flex items-center gap-3">
                <div
                  className="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0"
                  style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.08)' }}
                >
                  <Package size={17} style={{ color: 'rgba(255,255,255,0.45)' }} />
                </div>
                <div>
                  <p className="text-[15px] font-bold text-white">{load.commodity ?? '—'}</p>
                  {load.weight_lbs && (
                    <div className="flex items-center gap-1 mt-0.5">
                      <Weight size={11} style={{ color: 'rgba(255,255,255,0.28)' }} />
                      <p className="text-[12px]" style={{ color: 'rgba(255,255,255,0.38)' }}>
                        {load.weight_lbs.toLocaleString()} lbs
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ── Broker ── */}
          {(load.broker_name || load.broker_email) && (
            <div
              className="rounded-2xl px-5 py-4"
              style={{ background: '#111', border: '1px solid rgba(255,255,255,0.07)' }}
            >
              <p className="text-[10px] font-black uppercase tracking-[0.15em] mb-3" style={{ color: 'rgba(255,255,255,0.28)' }}>
                {t(lang, 'broker')}
              </p>
              <div className="flex items-center gap-3 mb-4">
                <div
                  className="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0"
                  style={{ background: 'rgba(59,142,243,0.1)', border: '1px solid rgba(59,142,243,0.15)' }}
                >
                  <User size={16} style={{ color: '#3B8EF3' }} />
                </div>
                <p className="text-[15px] font-bold text-white">{load.broker_name ?? '—'}</p>
              </div>
              {load.broker_email && (
                <a
                  href={`mailto:${load.broker_email}`}
                  className="flex items-center justify-center gap-2 w-full py-3 rounded-2xl active:opacity-70 transition-opacity"
                  style={{ background: 'rgba(59,142,243,0.1)', border: '1px solid rgba(59,142,243,0.15)' }}
                >
                  <Mail size={14} style={{ color: '#3B8EF3' }} />
                  <span className="text-[13px] font-bold" style={{ color: '#3B8EF3' }}>
                    {t(lang, 'emailBroker')}
                  </span>
                </a>
              )}
            </div>
          )}

          {/* ── Instructions ── */}
          {load.driver_instructions && (
            <div
              className="rounded-2xl px-5 py-4"
              style={{ background: '#111', border: '1px solid rgba(255,255,255,0.07)' }}
            >
              <div className="flex items-center gap-2 mb-3">
                <div
                  className="w-7 h-7 rounded-xl flex items-center justify-center shrink-0"
                  style={{ background: 'rgba(245,166,35,0.1)' }}
                >
                  <FileText size={13} style={{ color: '#F5A623' }} />
                </div>
                <p className="text-[10px] font-black uppercase tracking-[0.15em]" style={{ color: 'rgba(255,255,255,0.28)' }}>
                  {t(lang, 'instructions')}
                </p>
              </div>
              <p className="text-[13px] leading-relaxed" style={{ color: 'rgba(255,255,255,0.6)' }}>
                {load.driver_instructions}
              </p>
            </div>
          )}

        </div>
      )}

      <BottomNav lang={lang} />
    </main>
  )
}

// Suppress unused warning — activeColor used via DISPLAY_STEPS
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const _unused = STEP_LABELS
