'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Navigation, Mail } from 'lucide-react'
import { api, type LoadDetail } from '@/lib/api'
import { t, type Lang } from '@/lib/i18n'
import BottomNav from '@/components/BottomNav'

// ── Colors matching home/page.tsx ───────────────────────────────────────────
const C = {
  amber:  '#F6A51B',
  blue:   '#2FA7E5',
  green:  '#1DB954',
  white:  '#FFFFFF',
  dim52:  'rgba(255,255,255,0.52)',
  dim72:  'rgba(255,255,255,0.72)',
}

// ── Progress steps ───────────────────────────────────────────────────────────
const STEPS = [
  { statuses: ['dispatched'],               label: 'Assigned',  labelEs: 'Asignado',  color: C.dim52  },
  { statuses: ['at_pickup', 'picked_up'],   label: 'Pickup',    labelEs: 'Recolecta', color: C.amber  },
  { statuses: ['in_transit'],               label: 'En Route',  labelEs: 'En Ruta',   color: C.blue   },
  { statuses: ['at_delivery', 'delivered'], label: 'Delivered', labelEs: 'Entregado', color: C.green  },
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

function mapsUrl(addr: string): string {
  return `https://maps.google.com/?q=${encodeURIComponent(addr)}`
}

// ── Thin divider ─────────────────────────────────────────────────────────────
function Divider() {
  return <div style={{ height: 1, background: 'rgba(255,255,255,0.07)', margin: '0 20px' }} />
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
  const isComplete = load?.status === 'delivered'

  return (
    <main
      className="min-h-[100dvh] flex flex-col"
      style={{ background: '#000000', paddingBottom: 90 }}
    >

      {/* ── Header ───────────────────────────────────────────────────────── */}
      <div
        className="flex items-center gap-3 px-5"
        style={{ paddingTop: 'max(env(safe-area-inset-top), 52px)', paddingBottom: 8 }}
      >
        <button
          onClick={() => router.back()}
          className="w-10 h-10 rounded-full flex items-center justify-center active:opacity-50 transition-opacity"
          style={{ background: 'rgba(255,255,255,0.08)' }}
        >
          <ArrowLeft size={18} color="#fff" strokeWidth={2.5} />
        </button>

        <div className="flex-1">
          <p
            className="text-[12px] font-black uppercase tracking-[0.12em]"
            style={{ color: 'rgba(255,255,255,0.38)' }}
          >
            {t(lang, 'loadDetails')}
          </p>
          {load && (
            <p
              className="text-[22px] font-black leading-tight"
              style={{ color: '#fff', letterSpacing: '-0.03em', marginTop: 1 }}
            >
              #{load.load_number ?? '—'}
            </p>
          )}
        </div>

        {/* Language toggle */}
        <div
          className="flex rounded-full overflow-hidden"
          style={{ background: 'rgba(255,255,255,0.07)' }}
        >
          {(['en', 'es'] as Lang[]).map(l => (
            <button
              key={l} onClick={() => setLang(l)}
              className="px-3 py-1.5 text-[11px] font-black uppercase transition-all"
              style={{
                background: lang === l ? 'rgba(255,255,255,0.18)' : 'transparent',
                color: lang === l ? '#fff' : 'rgba(255,255,255,0.32)',
              }}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      {/* ── Loading spinner ──────────────────────────────────────────────── */}
      {loading && (
        <div className="flex-1 flex items-center justify-center">
          <div
            className="w-7 h-7 rounded-full"
            style={{
              border: '2.5px solid rgba(255,255,255,0.1)',
              borderTopColor: 'rgba(255,255,255,0.7)',
              animation: 'spin 0.8s linear infinite',
            }}
          />
        </div>
      )}

      {/* ── No load ──────────────────────────────────────────────────────── */}
      {!loading && !load && (
        <div className="flex-1 flex flex-col items-center justify-center px-8 text-center gap-4">
          <svg width="52" height="52" viewBox="0 0 52 52" fill="none">
            <rect x="4" y="10" width="28" height="22" rx="2" stroke="rgba(255,255,255,0.2)" strokeWidth="2"/>
            <path d="M32 18h10l6 6v10H32" stroke="rgba(255,255,255,0.2)" strokeWidth="2" strokeLinejoin="round"/>
            <circle cx="14" cy="38" r="4" stroke="rgba(255,255,255,0.2)" strokeWidth="2"/>
            <circle cx="40" cy="38" r="4" stroke="rgba(255,255,255,0.2)" strokeWidth="2"/>
          </svg>
          <p
            className="text-[18px] font-black"
            style={{ color: 'rgba(255,255,255,0.52)', letterSpacing: '-0.02em' }}
          >
            {t(lang, 'noLoadDetails')}
          </p>
          <button
            onClick={() => router.back()}
            className="mt-2 px-8 py-3 rounded-full text-[15px] font-black active:opacity-70 transition-opacity"
            style={{ background: 'rgba(255,255,255,0.1)', color: '#fff' }}
          >
            {t(lang, 'back')}
          </button>
        </div>
      )}

      {/* ── Load content ─────────────────────────────────────────────────── */}
      {!loading && load && (
        <div className="flex-1 overflow-y-auto">

          {/* ── Progress track ───────────────────────────────────────────── */}
          <div className="px-5 pt-5 pb-6">
            <div className="flex items-start">
              {STEPS.map((step, i) => {
                const isDone   = i < stepIdx
                const isActive = i === stepIdx
                const color    = isActive ? step.color : isDone ? step.color : 'rgba(255,255,255,0.14)'
                const label    = lang === 'es' ? step.labelEs : step.label
                return (
                  <div key={i} className="flex-1 flex flex-col items-center relative">
                    {/* Connector left */}
                    {i > 0 && (
                      <div
                        style={{
                          position: 'absolute',
                          top: 11,
                          right: '50%',
                          left: '-50%',
                          height: 2,
                          background: i <= stepIdx ? STEPS[i - 1].color : 'rgba(255,255,255,0.1)',
                          transition: 'background 0.3s',
                        }}
                      />
                    )}
                    {/* Node */}
                    <div
                      style={{
                        width: 22,
                        height: 22,
                        borderRadius: '50%',
                        background: isActive ? step.color : isDone ? `${step.color}28` : 'rgba(255,255,255,0.08)',
                        border: `2px solid ${color}`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        position: 'relative',
                        zIndex: 1,
                        transition: 'all 0.3s',
                        ...(isActive && {
                          boxShadow: `0 0 14px ${step.color}60`,
                        }),
                      }}
                    >
                      {isDone && (
                        <svg width="9" height="7" viewBox="0 0 9 7" fill="none">
                          <path d="M1 3.5L3 5.5L8 1" stroke={step.color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                        </svg>
                      )}
                      {isActive && (
                        <div style={{ width: 7, height: 7, borderRadius: '50%', background: '#000' }} />
                      )}
                    </div>
                    {/* Label */}
                    <p
                      className="text-[9px] font-black uppercase tracking-wider text-center mt-1.5"
                      style={{
                        color: isActive ? step.color : isDone ? `${step.color}80` : 'rgba(255,255,255,0.2)',
                        lineHeight: 1.3,
                      }}
                    >
                      {label}
                    </p>
                  </div>
                )
              })}
            </div>
          </div>

          <Divider />

          {/* ── Pickup section ───────────────────────────────────────────── */}
          <div className="px-5 py-5">
            <p
              className="text-[11px] font-black uppercase tracking-[0.14em] mb-3"
              style={{ color: C.amber }}
            >
              {t(lang, 'pickup')}
            </p>
            <p
              className="text-[20px] font-black leading-tight mb-1"
              style={{ color: '#fff', letterSpacing: '-0.025em' }}
            >
              {load.pickup_location ?? '—'}
            </p>
            <p
              className="text-[13px] font-semibold mb-4"
              style={{ color: C.dim52 }}
            >
              {formatTime(load.pickup_time)}
            </p>
            {load.pickup_location && (
              <a
                href={mapsUrl(load.pickup_location)}
                target="_blank" rel="noreferrer"
                className="flex items-center justify-center gap-2.5 w-full py-4 rounded-2xl active:opacity-80 transition-opacity"
                style={{ background: C.amber }}
              >
                <Navigation size={16} color="#000" strokeWidth={2.8} />
                <span
                  className="text-[15px] font-black"
                  style={{ color: '#000', letterSpacing: '-0.01em' }}
                >
                  {t(lang, 'navigatePickup')}
                </span>
              </a>
            )}
          </div>

          <Divider />

          {/* ── Delivery section ─────────────────────────────────────────── */}
          <div className="px-5 py-5">
            <p
              className="text-[11px] font-black uppercase tracking-[0.14em] mb-3"
              style={{ color: C.green }}
            >
              {t(lang, 'delivery')}
            </p>
            <p
              className="text-[20px] font-black leading-tight mb-1"
              style={{ color: '#fff', letterSpacing: '-0.025em' }}
            >
              {load.delivery_location ?? '—'}
            </p>
            <p
              className="text-[13px] font-semibold mb-4"
              style={{ color: C.dim52 }}
            >
              {formatTime(load.delivery_time)}
            </p>
            {load.delivery_location && (
              <a
                href={mapsUrl(load.delivery_location)}
                target="_blank" rel="noreferrer"
                className="flex items-center justify-center gap-2.5 w-full py-4 rounded-2xl active:opacity-80 transition-opacity"
                style={{ background: C.green }}
              >
                <Navigation size={16} color="#000" strokeWidth={2.8} />
                <span
                  className="text-[15px] font-black"
                  style={{ color: '#000', letterSpacing: '-0.01em' }}
                >
                  {t(lang, 'navigateDelivery')}
                </span>
              </a>
            )}
          </div>

          {/* ── Cargo ────────────────────────────────────────────────────── */}
          {(load.commodity || load.weight_lbs) && (
            <>
              <Divider />
              <div className="px-5 py-5">
                <p
                  className="text-[11px] font-black uppercase tracking-[0.14em] mb-3"
                  style={{ color: 'rgba(255,255,255,0.38)' }}
                >
                  {t(lang, 'commodity')}
                </p>
                {load.commodity && (
                  <p
                    className="text-[20px] font-black leading-tight"
                    style={{ color: '#fff', letterSpacing: '-0.025em' }}
                  >
                    {load.commodity}
                  </p>
                )}
                {load.weight_lbs && (
                  <p
                    className="text-[14px] font-semibold mt-1"
                    style={{ color: C.dim72 }}
                  >
                    {load.weight_lbs.toLocaleString()} lbs
                  </p>
                )}
              </div>
            </>
          )}

          {/* ── Broker ───────────────────────────────────────────────────── */}
          {(load.broker_name || load.broker_email) && (
            <>
              <Divider />
              <div className="px-5 py-5">
                <p
                  className="text-[11px] font-black uppercase tracking-[0.14em] mb-3"
                  style={{ color: 'rgba(255,255,255,0.38)' }}
                >
                  {t(lang, 'broker')}
                </p>
                {load.broker_name && (
                  <p
                    className="text-[20px] font-black leading-tight mb-4"
                    style={{ color: '#fff', letterSpacing: '-0.025em' }}
                  >
                    {load.broker_name}
                  </p>
                )}
                {load.broker_email && (
                  <a
                    href={`mailto:${load.broker_email}`}
                    className="flex items-center justify-center gap-2.5 w-full py-4 rounded-2xl active:opacity-80 transition-opacity"
                    style={{ background: C.blue }}
                  >
                    <Mail size={16} color="#000" strokeWidth={2.5} />
                    <span
                      className="text-[15px] font-black"
                      style={{ color: '#000', letterSpacing: '-0.01em' }}
                    >
                      {t(lang, 'emailBroker')}
                    </span>
                  </a>
                )}
              </div>
            </>
          )}

          {/* ── Instructions ─────────────────────────────────────────────── */}
          {load.driver_instructions && (
            <>
              <Divider />
              <div className="px-5 py-5">
                <p
                  className="text-[11px] font-black uppercase tracking-[0.14em] mb-3"
                  style={{ color: 'rgba(255,255,255,0.38)' }}
                >
                  {t(lang, 'instructions')}
                </p>
                <p
                  className="text-[15px] leading-relaxed font-medium"
                  style={{ color: C.dim72 }}
                >
                  {load.driver_instructions}
                </p>
              </div>
            </>
          )}

          {/* ── Completion banner ────────────────────────────────────────── */}
          {isComplete && (
            <>
              <Divider />
              <div
                className="mx-5 my-5 py-5 rounded-2xl flex flex-col items-center gap-2"
                style={{ background: `${C.green}12`, border: `1px solid ${C.green}30` }}
              >
                <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
                  <circle cx="16" cy="16" r="14" stroke={C.green} strokeWidth="2"/>
                  <path d="M9 16.5L13.5 21L23 11" stroke={C.green} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
                <p
                  className="text-[17px] font-black"
                  style={{ color: C.green, letterSpacing: '-0.02em' }}
                >
                  Load Delivered
                </p>
                <p
                  className="text-[13px] font-semibold text-center px-4"
                  style={{ color: C.dim52 }}
                >
                  Great work. Your dispatcher has been notified.
                </p>
              </div>
            </>
          )}

        </div>
      )}

      <BottomNav lang={lang} />

      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
      `}</style>
    </main>
  )
}

