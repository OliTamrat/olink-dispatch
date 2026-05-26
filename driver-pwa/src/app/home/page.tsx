'use client'

import { useEffect, useRef, useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { Bell, WifiOff, Navigation, ChevronRight, ChevronDown } from 'lucide-react'
import { api, type LoadDetail } from '@/lib/api'
import { t, type Lang, type strings } from '@/lib/i18n'
import BottomNav from '@/components/BottomNav'

type LoadStatus = 'empty' | 'loaded' | 'at_pickup' | 'at_delivery'
type GpsState   = 'requesting' | 'active' | 'denied' | 'unavailable' | 'off'
type StrKey     = keyof typeof strings.en

const STEPS: LoadStatus[] = ['empty', 'at_pickup', 'loaded', 'at_delivery']

// Status config
interface Cfg {
  labelKey:   StrKey
  ringLabel:  string
  badgeColor: string
  badgeBg:    string
  btnLabel:   string
  btnLabelEs: string
  nextStep:   LoadStatus | null
}

const CFG: Record<LoadStatus, Cfg> = {
  empty: {
    labelKey:   'empty',
    ringLabel:  'Available',
    badgeColor: '#71717A',
    badgeBg:    '#F4F4F5',
    btnLabel:   'Head to Pickup',
    btnLabelEs: 'En camino al origen',
    nextStep:   'at_pickup',
  },
  at_pickup: {
    labelKey:   'atPickup',
    ringLabel:  'At Pickup',
    badgeColor: '#EA580C',
    badgeBg:    '#FFF7ED',
    btnLabel:   'Load Confirmed',
    btnLabelEs: 'Carga confirmada',
    nextStep:   'loaded',
  },
  loaded: {
    labelKey:   'loaded',
    ringLabel:  'In Transit',
    badgeColor: '#2563EB',
    badgeBg:    '#EFF6FF',
    btnLabel:   'Arrived at Delivery',
    btnLabelEs: 'Llegué al destino',
    nextStep:   'at_delivery',
  },
  at_delivery: {
    labelKey:   'atDelivery',
    ringLabel:  'Delivering',
    badgeColor: '#16A34A',
    badgeBg:    '#F0FDF4',
    btnLabel:   'Complete Delivery',
    btnLabelEs: 'Entrega completa',
    nextStep:   'empty',
  },
}

const GPS_INTERVAL = 5 * 60 * 1000

export default function HomePage() {
  const router = useRouter()
  const [lang,      setLang]      = useState<Lang>('en')
  const [name,      setName]      = useState('')
  const [initials,  setInitials]  = useState('?')
  const [truck,     setTruck]     = useState<string | null>(null)
  const [status,    setStatus]    = useState<LoadStatus>('empty')
  const [gps,       setGps]       = useState<GpsState>('off')
  const [ping,      setPing]      = useState<string | null>(null)
  const [load,      setLoad]      = useState<LoadDetail | null>(null)
  const [acting,    setActing]    = useState(false)
  const [showSteps, setShowSteps] = useState(false)

  const watchId  = useRef<number | null>(null)
  const timerId  = useRef<ReturnType<typeof setInterval> | null>(null)
  const lastPos  = useRef<GeolocationPosition | null>(null)

  useEffect(() => {
    if (!localStorage.getItem('driver_token')) { router.replace('/login'); return }
    try {
      const info = JSON.parse(localStorage.getItem('driver_info') ?? '{}')
      const n: string = info.full_name ?? ''
      setName(n)
      setLang((info.preferred_language ?? 'en') as Lang)
      setInitials(n.split(' ').map((w: string) => w[0]).join('').slice(0, 2).toUpperCase() || '?')
    } catch { /**/ }
    api.getLoad().then(r => setLoad(r.load)).catch(() => {})
    api.me().then(p => { if (p.truck_unit) setTruck(p.truck_unit) }).catch(() => {})
  }, [router])

  const sendPing = useCallback(async (pos: GeolocationPosition) => {
    try {
      await api.updateLocation({
        lat: pos.coords.latitude, lng: pos.coords.longitude,
        heading:   pos.coords.heading  ?? undefined,
        speed_mph: pos.coords.speed != null ? pos.coords.speed * 2.237 : undefined,
        load_status: status,
      })
      setPing(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))
    } catch { /**/ }
  }, [status])

  function startGps() {
    if (!navigator.geolocation) { setGps('unavailable'); return }
    setGps('requesting')
    if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current)
    watchId.current = navigator.geolocation.watchPosition(
      pos => { lastPos.current = pos; setGps('active') },
      err => setGps(err.code === 1 ? 'denied' : 'unavailable'),
      { enableHighAccuracy: true },
    )
  }

  useEffect(() => {
    startGps()
    timerId.current = setInterval(() => {
      if (lastPos.current) sendPing(lastPos.current)
    }, GPS_INTERVAL)
    return () => {
      if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current)
      if (timerId.current) clearInterval(timerId.current)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sendPing])

  async function applyStatus(s: LoadStatus) {
    setStatus(s)
    setShowSteps(false)
    await Promise.allSettled([
      api.updateStatus(s === 'empty' ? 'available' : 'on_load'),
      api.updateLoadStatus(s),
    ])
    if (lastPos.current) {
      try {
        await api.updateLocation({
          lat: lastPos.current.coords.latitude,
          lng: lastPos.current.coords.longitude,
          load_status: s,
        })
        setPing(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))
      } catch { /**/ }
    }
    if (s === 'empty') api.getLoad().then(r => setLoad(r.load)).catch(() => {})
  }

  async function handleAction() {
    const next = CFG[status].nextStep
    if (!next) return
    setActing(true)
    await applyStatus(next)
    setActing(false)
  }

  const cfg       = CFG[status]
  const stepIdx   = STEPS.indexOf(status)
  const hasAction = status !== 'empty' || load !== null

  // Truncate city name from "Chicago, IL 60601"
  function city(addr: string): string {
    return addr.split(',')[0].trim()
  }

  return (
    <div
      className="min-h-[100dvh] flex flex-col"
      style={{ background: '#F0EBE3', paddingBottom: 96 }}
    >

      {/* ── Top bar ─────────────────────────────────────────────────────── */}
      <div
        className="flex items-center justify-between px-5"
        style={{ paddingTop: 'max(env(safe-area-inset-top), 52px)', paddingBottom: 16 }}
      >
        {/* Avatar + name */}
        <div className="flex items-center gap-3">
          <div
            className="w-11 h-11 rounded-full flex items-center justify-center text-sm font-bold text-white shrink-0"
            style={{ background: '#F97316' }}
          >
            {initials}
          </div>
          <div>
            <div className="text-[17px] font-bold text-zinc-900 leading-tight">
              {name ? name.split(' ')[0] : 'Driver'}
            </div>
            <div className="flex items-center gap-1.5 mt-0.5">
              <div
                className="w-1.5 h-1.5 rounded-full"
                style={{
                  background: gps === 'active' ? '#16A34A' : '#A1A1AA',
                  animation: gps === 'active' ? 'dotBlink 2.5s ease-in-out infinite' : 'none',
                }}
              />
              <span className="text-[12px] font-medium" style={{ color: '#71717A' }}>
                {gps === 'active' ? (ping ? `Updated ${ping}` : 'GPS Active') :
                 gps === 'requesting' ? 'Getting location…' : 'GPS Off'}
              </span>
            </div>
          </div>
        </div>

        {/* Right: lang + bell */}
        <div className="flex items-center gap-2">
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
          <div
            className="w-9 h-9 rounded-full flex items-center justify-center"
            style={{ background: '#FFFFFF', boxShadow: '0 2px 8px rgba(0,0,0,0.08)' }}
          >
            {gps === 'denied' || gps === 'unavailable'
              ? <WifiOff size={16} color="#EF4444" />
              : <Bell size={16} color="#18181B" />
            }
          </div>
        </div>
      </div>

      {/* ── Truck/unit pill ─────────────────────────────────────────────── */}
      {truck && (
        <div className="px-5 mb-4">
          <span
            className="inline-flex items-center gap-1.5 text-[12px] font-semibold px-3 py-1.5 rounded-full"
            style={{ background: '#FFFFFF', color: '#52525B', boxShadow: '0 1px 4px rgba(0,0,0,0.06)' }}
          >
            <svg width="14" height="12" viewBox="0 0 14 12" fill="none">
              <rect x="0.5" y="1.5" width="8" height="7" rx="1" stroke="#52525B" strokeWidth="1.2"/>
              <path d="M8.5 4h2.5l2 2.5V9h-4.5" stroke="#52525B" strokeWidth="1.2" strokeLinejoin="round"/>
              <circle cx="2.5" cy="10" r="1.5" stroke="#52525B" strokeWidth="1.2"/>
              <circle cx="10.5" cy="10" r="1.5" stroke="#52525B" strokeWidth="1.2"/>
            </svg>
            Truck #{truck}
          </span>
        </div>
      )}

      {/* ── Current Load Card ────────────────────────────────────────────── */}
      {load ? (
        <div className="px-5 mb-4" style={{ animation: 'slideUp 0.25s ease-out' }}>
          <p className="text-[13px] font-bold text-zinc-500 mb-2 uppercase tracking-wider">Current Load</p>
          <div
            className="rounded-3xl overflow-hidden"
            style={{ background: '#FFFFFF', boxShadow: '0 4px 24px rgba(0,0,0,0.09)' }}
          >
            {/* Load # + badge */}
            <div className="flex items-center justify-between px-5 pt-5 pb-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: '#A1A1AA' }}>
                  Load #
                </p>
                <p className="text-[24px] font-black text-zinc-900 leading-tight tracking-tight">
                  {load.load_number ?? `#${load.id.slice(0, 8).toUpperCase()}`}
                </p>
              </div>
              <span
                className="text-[12px] font-bold px-3 py-1.5 rounded-full"
                style={{ background: cfg.badgeBg, color: cfg.badgeColor }}
              >
                {cfg.ringLabel}
              </span>
            </div>

            {/* Route visualization */}
            {(load.pickup_location || load.delivery_location) && (
              <div className="px-5 pb-4">
                <div className="flex items-center gap-2 mb-2">
                  {/* Origin dot */}
                  <div
                    className="w-3 h-3 rounded-full shrink-0"
                    style={{ background: '#F97316', boxShadow: '0 0 0 3px rgba(249,115,22,0.2)' }}
                  />
                  {/* Dashed line */}
                  <div className="flex-1 flex items-center gap-0.5">
                    {Array.from({ length: 12 }).map((_, i) => (
                      <div
                        key={i}
                        className="flex-1 rounded-full"
                        style={{ height: 2, background: i < Math.floor(12 * (stepIdx / 3)) ? '#F97316' : '#E4DDD5' }}
                      />
                    ))}
                  </div>
                  {/* Destination dot */}
                  <div
                    className="w-3 h-3 rounded-full shrink-0"
                    style={{ background: stepIdx >= 3 ? '#16A34A' : '#E4DDD5' }}
                  />
                </div>
                <div className="flex justify-between">
                  <div>
                    <p className="text-[12px] font-semibold text-zinc-900">{load.pickup_location ? city(load.pickup_location) : '—'}</p>
                    {load.pickup_time && (
                      <p className="text-[11px] mt-0.5" style={{ color: '#A1A1AA' }}>
                        {new Date(load.pickup_time).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                      </p>
                    )}
                  </div>
                  <div className="text-right">
                    <p className="text-[12px] font-semibold text-zinc-900">{load.delivery_location ? city(load.delivery_location) : '—'}</p>
                    {load.delivery_time && (
                      <p className="text-[11px] mt-0.5" style={{ color: '#A1A1AA' }}>
                        {new Date(load.delivery_time).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Navigate row */}
            {(load.pickup_location || load.delivery_location) && (
              <div
                className="flex gap-2 px-4 py-3 mx-3 mb-3 rounded-2xl"
                style={{ background: '#F9F5F2' }}
              >
                {load.pickup_location && (
                  <a
                    href={`https://maps.google.com/?q=${encodeURIComponent(load.pickup_location)}`}
                    target="_blank" rel="noreferrer"
                    className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl active:opacity-70 transition-opacity"
                    style={{ background: 'rgba(249,115,22,0.1)' }}
                  >
                    <Navigation size={13} color="#F97316" strokeWidth={2.5} />
                    <span className="text-[12px] font-bold" style={{ color: '#F97316' }}>Pickup</span>
                  </a>
                )}
                {load.delivery_location && (
                  <a
                    href={`https://maps.google.com/?q=${encodeURIComponent(load.delivery_location)}`}
                    target="_blank" rel="noreferrer"
                    className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl active:opacity-70 transition-opacity"
                    style={{ background: 'rgba(22,163,74,0.1)' }}
                  >
                    <Navigation size={13} color="#16A34A" strokeWidth={2.5} />
                    <span className="text-[12px] font-bold" style={{ color: '#16A34A' }}>Delivery</span>
                  </a>
                )}
              </div>
            )}

            {/* View details tap row */}
            <button
              onClick={() => router.push('/load')}
              className="w-full flex items-center justify-between px-5 py-3 active:bg-zinc-50 transition-colors"
              style={{ borderTop: '1px solid #F4F0EC' }}
            >
              <span className="text-[13px] font-semibold" style={{ color: '#71717A' }}>View Full Details</span>
              <ChevronRight size={16} color="#A1A1AA" />
            </button>
          </div>
        </div>
      ) : (
        <div className="px-5 mb-4">
          <div
            className="rounded-3xl px-6 py-8 flex flex-col items-center text-center"
            style={{ background: '#FFFFFF', boxShadow: '0 4px 24px rgba(0,0,0,0.06)' }}
          >
            <div
              className="w-16 h-16 rounded-2xl flex items-center justify-center mb-4"
              style={{ background: '#F9F5F2' }}
            >
              <svg width="32" height="28" viewBox="0 0 32 28" fill="none">
                <rect x="1" y="3" width="18" height="16" rx="1.5" stroke="#A1A1AA" strokeWidth="1.8"/>
                <path d="M19 8h7l4 5v7H19" stroke="#A1A1AA" strokeWidth="1.8" strokeLinejoin="round"/>
                <circle cx="7" cy="25" r="2.5" stroke="#A1A1AA" strokeWidth="1.8"/>
                <circle cx="24" cy="25" r="2.5" stroke="#A1A1AA" strokeWidth="1.8"/>
              </svg>
            </div>
            <p className="text-[16px] font-bold text-zinc-700 mb-1">{t(lang, 'noLoad')}</p>
            <p className="text-[13px]" style={{ color: '#A1A1AA' }}>Your dispatcher will assign a load soon</p>
          </div>
        </div>
      )}

      {/* ── Action button ────────────────────────────────────────────────── */}
      {hasAction && (
        <div className="px-5 mb-3">
          <button
            onClick={handleAction}
            disabled={acting}
            className="w-full rounded-2xl flex items-center justify-center gap-3 active:opacity-80 transition-all"
            style={{
              background: '#F97316',
              padding: '17px 24px',
              opacity: acting ? 0.65 : 1,
              boxShadow: '0 4px 16px rgba(249,115,22,0.35)',
            }}
          >
            {acting ? (
              <div
                className="w-5 h-5 rounded-full"
                style={{
                  border: '2px solid rgba(255,255,255,0.35)',
                  borderTopColor: '#fff',
                  animation: 'spin 0.7s linear infinite',
                }}
              />
            ) : (
              <>
                <span className="text-[16px] font-black text-white tracking-tight">
                  {lang === 'en' ? cfg.btnLabel : cfg.btnLabelEs}
                </span>
                <ChevronRight size={18} strokeWidth={2.8} color="rgba(255,255,255,0.7)" />
              </>
            )}
          </button>
        </div>
      )}

      {/* ── Change status drawer ─────────────────────────────────────────── */}
      <div className="px-5 mb-3">
        <button
          onClick={() => setShowSteps(v => !v)}
          className="w-full flex items-center justify-between px-4 py-3.5 rounded-2xl active:opacity-70 transition-opacity"
          style={{ background: '#FFFFFF', boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}
        >
          <span className="text-[14px] font-semibold text-zinc-700">Change Status</span>
          <ChevronDown
            size={16}
            color="#A1A1AA"
            style={{ transform: showSteps ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}
          />
        </button>

        {showSteps && (
          <div
            className="mt-2 rounded-2xl overflow-hidden"
            style={{
              background: '#FFFFFF',
              boxShadow: '0 4px 16px rgba(0,0,0,0.08)',
              animation: 'slideUp 0.18s ease-out',
            }}
          >
            {STEPS.map((s, i) => {
              const sc     = CFG[s]
              const active = s === status
              const done   = i < stepIdx
              return (
                <button
                  key={s}
                  onClick={() => applyStatus(s)}
                  className="w-full flex items-center gap-3 px-4 py-4 active:bg-zinc-50 transition-colors"
                  style={{ borderBottom: i < STEPS.length - 1 ? '1px solid #F4F0EC' : 'none' }}
                >
                  {/* Node */}
                  <div
                    className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
                    style={{
                      background: active ? sc.badgeBg : done ? '#F4F0EC' : '#F9F5F2',
                      border: `2px solid ${active ? sc.badgeColor : done ? '#E4DDD5' : '#E4DDD5'}`,
                    }}
                  >
                    {done ? (
                      <svg width="10" height="8" viewBox="0 0 10 8" fill="none">
                        <path d="M1 4L3.5 6.5L9 1" stroke={sc.badgeColor} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                      </svg>
                    ) : (
                      <span className="text-[11px] font-bold" style={{ color: active ? sc.badgeColor : '#A1A1AA' }}>
                        {i + 1}
                      </span>
                    )}
                  </div>
                  <div className="flex-1 text-left">
                    <p className="text-[14px] font-semibold text-zinc-800">{sc.ringLabel}</p>
                    <p className="text-[12px] mt-0.5" style={{ color: '#A1A1AA' }}>
                      {lang === 'en' ? sc.btnLabel : sc.btnLabelEs}
                    </p>
                  </div>
                  {active && (
                    <span
                      className="text-[11px] font-bold px-2.5 py-1 rounded-full"
                      style={{ background: sc.badgeBg, color: sc.badgeColor }}
                    >
                      Current
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        )}
      </div>

      <BottomNav lang={lang} />
    </div>
  )
}
