'use client'

import { useEffect, useRef, useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { Navigation, WifiOff, ChevronRight, Zap } from 'lucide-react'
import { api, type LoadDetail } from '@/lib/api'
import { t, type Lang, type strings } from '@/lib/i18n'
import BottomNav from '@/components/BottomNav'

type LoadStatus = 'empty' | 'loaded' | 'at_pickup' | 'at_delivery'
type GpsState   = 'requesting' | 'active' | 'denied' | 'unavailable' | 'off'
type StrKey     = keyof typeof strings.en

// Linear flow order — mirrors the Uber "tap to advance" pattern
const STEPS: LoadStatus[] = ['empty', 'at_pickup', 'loaded', 'at_delivery']

interface StatusCfg {
  labelKey:    StrKey
  heroTitle:   string
  heroSubtitle:(load: LoadDetail | null) => string
  gradientBg:  string   // radial gradient CSS for the hero card
  accentColor: string   // used for step dot, action button, hero dot
  actionEn:    string | null
  actionEs:    string | null
  nextStep:    LoadStatus | null
}

const STATUS_CFG: Record<LoadStatus, StatusCfg> = {
  empty: {
    labelKey:     'empty',
    heroTitle:    'Available',
    heroSubtitle: (load) =>
      load ? `Load ${load.load_number} assigned — set status to begin` : 'Waiting for load assignment',
    gradientBg:   'radial-gradient(ellipse at 15% 60%, rgba(255,255,255,0.05) 0%, transparent 65%)',
    accentColor:  '#FFFFFF',
    actionEn:     'Set: Heading to Pickup →',
    actionEs:     'Estado: En camino al origen →',
    nextStep:     'at_pickup',
  },
  at_pickup: {
    labelKey:     'atPickup',
    heroTitle:    'Heading to Pickup',
    heroSubtitle: (load) =>
      load?.pickup_location
        ? load.pickup_location.split(',').slice(0, 2).join(',').trim()
        : 'Navigate to pickup location',
    gradientBg:   'radial-gradient(ellipse at 15% 60%, rgba(245,166,35,0.24) 0%, transparent 65%)',
    accentColor:  '#F5A623',
    actionEn:     "I'm Loaded Up ✓",
    actionEs:     'Carga lista ✓',
    nextStep:     'loaded',
  },
  loaded: {
    labelKey:     'loaded',
    heroTitle:    'En Route',
    heroSubtitle: (load) =>
      load?.delivery_location
        ? load.delivery_location.split(',').slice(0, 2).join(',').trim()
        : 'Navigate to delivery location',
    gradientBg:   'radial-gradient(ellipse at 15% 60%, rgba(59,142,243,0.24) 0%, transparent 65%)',
    accentColor:  '#3B8EF3',
    actionEn:     'Arrived at Delivery ✓',
    actionEs:     'Llegué al destino ✓',
    nextStep:     'at_delivery',
  },
  at_delivery: {
    labelKey:     'atDelivery',
    heroTitle:    'At Delivery',
    heroSubtitle: (load) =>
      load?.delivery_location
        ? load.delivery_location.split(',').slice(0, 2).join(',').trim()
        : 'Confirm delivery completion',
    gradientBg:   'radial-gradient(ellipse at 15% 60%, rgba(6,193,103,0.24) 0%, transparent 65%)',
    accentColor:  '#06C167',
    actionEn:     'Delivery Complete ✓',
    actionEs:     'Entrega completa ✓',
    nextStep:     'empty',
  },
}

const GPS_INTERVAL_MS = 5 * 60 * 1000

export default function HomePage() {
  const router = useRouter()
  const [lang,     setLang]     = useState<Lang>('en')
  const [name,     setName]     = useState('')
  const [initials, setInitials] = useState('?')
  const [truck,    setTruck]    = useState<string | null>(null)
  const [status,   setStatus]   = useState<LoadStatus>('empty')
  const [gps,      setGps]      = useState<GpsState>('off')
  const [pingTime, setPingTime] = useState<string | null>(null)
  const [load,     setLoad]     = useState<LoadDetail | null>(null)
  const [acting,   setActing]   = useState(false)

  const watchId    = useRef<number | null>(null)
  const intervalId = useRef<ReturnType<typeof setInterval> | null>(null)
  const latestPos  = useRef<GeolocationPosition | null>(null)

  useEffect(() => {
    const token = localStorage.getItem('driver_token')
    if (!token) { router.replace('/login'); return }
    try {
      const info = JSON.parse(localStorage.getItem('driver_info') ?? '{}')
      const fullName: string = info.full_name ?? ''
      setName(fullName)
      setLang((info.preferred_language ?? 'en') as Lang)
      setInitials(fullName.split(' ').map((n: string) => n[0]).join('').slice(0, 2).toUpperCase() || '?')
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
      setPingTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))
    } catch { /**/ }
  }, [status])

  function startGps() {
    if (!navigator.geolocation) { setGps('unavailable'); return }
    setGps('requesting')
    if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current)
    watchId.current = navigator.geolocation.watchPosition(
      pos => { latestPos.current = pos; setGps('active') },
      err => { setGps(err.code === 1 ? 'denied' : 'unavailable') },
      { enableHighAccuracy: true },
    )
  }

  useEffect(() => {
    startGps()
    intervalId.current = setInterval(() => {
      if (latestPos.current) sendPing(latestPos.current)
    }, GPS_INTERVAL_MS)
    return () => {
      if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current)
      if (intervalId.current) clearInterval(intervalId.current)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sendPing])

  async function applyStatus(s: LoadStatus) {
    setStatus(s)
    await Promise.allSettled([
      api.updateStatus(s === 'empty' ? 'available' : 'on_load'),
      api.updateLoadStatus(s),
    ])
    if (latestPos.current) {
      try {
        await api.updateLocation({
          lat: latestPos.current.coords.latitude,
          lng: latestPos.current.coords.longitude,
          load_status: s,
        })
        setPingTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))
      } catch { /**/ }
    }
    if (s === 'empty') api.getLoad().then(r => setLoad(r.load)).catch(() => {})
  }

  async function handleAction() {
    const next = STATUS_CFG[status].nextStep
    if (!next) return
    setActing(true)
    await applyStatus(next)
    setActing(false)
  }

  const cfg      = STATUS_CFG[status]
  const stepIdx  = STEPS.indexOf(status)
  // Only show action button when there's something to act on
  const showAction = cfg.actionEn && (status !== 'empty' || load !== null)

  // Action button text color: blue bg → white text, all others → black text
  const actionTextColor = cfg.accentColor === '#3B8EF3' ? '#fff' : '#000'
  const actionChevronColor = cfg.accentColor === '#3B8EF3' ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.35)'

  return (
    <main className="min-h-screen flex flex-col" style={{ background: '#000', paddingBottom: 76 }}>

      {/* ── Top bar ── */}
      <div
        className="flex items-center justify-between px-5"
        style={{ paddingTop: 'max(env(safe-area-inset-top), 48px)', paddingBottom: 16 }}
      >
        {/* Avatar + name */}
        <div className="flex items-center gap-3">
          <div className="relative">
            <div
              className="w-10 h-10 rounded-full flex items-center justify-center text-[13px] font-bold text-white"
              style={{ background: '#1C1C1E', border: '1.5px solid rgba(255,255,255,0.1)' }}
            >
              {initials}
            </div>
            <div
              className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2"
              style={{ background: gps === 'active' ? '#06C167' : '#2C2C2E', borderColor: '#000' }}
            />
          </div>
          <div>
            <p className="text-[15px] font-bold leading-tight text-white">
              {name ? `Hey, ${name.split(' ')[0]}` : 'Driver'}
            </p>
            <p className="text-[12px] leading-none mt-0.5" style={{ color: 'rgba(255,255,255,0.35)' }}>
              {truck ? `Truck #${truck}` : 'Olink Dispatch'}
            </p>
          </div>
        </div>

        {/* Controls */}
        <div className="flex items-center gap-2">
          {/* GPS pill */}
          <button
            onClick={(gps === 'denied' || gps === 'unavailable') ? startGps : undefined}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full"
            style={{
              background: gps === 'active' ? 'rgba(6,193,103,0.1)' : 'rgba(255,255,255,0.05)',
              border: `1px solid ${gps === 'active' ? 'rgba(6,193,103,0.2)' : 'rgba(255,255,255,0.08)'}`,
            }}
          >
            {gps === 'active'
              ? <span className="w-1.5 h-1.5 rounded-full gps-pulse" style={{ background: '#06C167' }} />
              : gps === 'requesting'
              ? <span className="w-1.5 h-1.5 rounded-full gps-pulse" style={{ background: '#F5A623' }} />
              : <WifiOff size={10} style={{ color: 'rgba(255,255,255,0.3)' }} />
            }
            <span
              className="text-[11px] font-semibold"
              style={{
                color: gps === 'active' ? '#06C167'
                     : gps === 'requesting' ? '#F5A623'
                     : 'rgba(255,255,255,0.3)',
              }}
            >
              {gps === 'active' ? (pingTime ?? 'Live') : gps === 'requesting' ? 'Finding…' : 'GPS Off'}
            </span>
          </button>

          {/* Lang toggle */}
          <div
            className="flex rounded-full overflow-hidden"
            style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.08)' }}
          >
            {(['en', 'es'] as Lang[]).map(l => (
              <button
                key={l}
                onClick={() => setLang(l)}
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
      </div>

      {/* ── Hero status card ── */}
      <div
        className="mx-4 mb-4 rounded-3xl overflow-hidden"
        style={{ background: '#111', border: '1px solid rgba(255,255,255,0.07)', minHeight: 148 }}
      >
        <div className="px-6 py-6" style={{ background: cfg.gradientBg }}>
          <div className="flex items-center gap-2 mb-3">
            <div
              className="w-2 h-2 rounded-full"
              style={{ background: cfg.accentColor, opacity: 0.75 }}
            />
            <span
              className="text-[10px] font-black uppercase tracking-[0.15em]"
              style={{ color: `${cfg.accentColor}88` }}
            >
              {t(lang, 'statusLabel')}
            </span>
          </div>
          <p className="text-[30px] font-black tracking-tight leading-none text-white mb-2">
            {cfg.heroTitle}
          </p>
          <p className="text-[13px] leading-snug" style={{ color: 'rgba(255,255,255,0.42)' }}>
            {cfg.heroSubtitle(load)}
          </p>
        </div>
      </div>

      {/* ── Step indicator ── */}
      <div className="mx-4 mb-4 flex gap-1.5">
        {STEPS.map((s, i) => {
          const sc     = STATUS_CFG[s]
          const active = s === status
          const done   = i < stepIdx
          return (
            <button
              key={s}
              onClick={() => applyStatus(s)}
              className="flex-1 flex flex-col items-center gap-1.5 py-2.5 rounded-2xl transition-all active:scale-95"
              style={{
                background: active ? `${sc.accentColor}12` : 'rgba(255,255,255,0.03)',
                border: `1px solid ${active ? `${sc.accentColor}30` : 'rgba(255,255,255,0.05)'}`,
              }}
            >
              <div
                className="w-5 h-5 rounded-full flex items-center justify-center"
                style={{
                  background: active ? sc.accentColor
                    : done ? 'rgba(255,255,255,0.18)'
                    :        'rgba(255,255,255,0.07)',
                }}
              >
                {done
                  ? (
                    <svg width="8" height="6" viewBox="0 0 8 6" fill="none">
                      <path d="M1 3L3 5L7 1" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                  )
                  : (
                    <span
                      className="text-[8px] font-black"
                      style={{ color: active ? (sc.accentColor === '#FFFFFF' ? '#000' : '#000') : 'rgba(255,255,255,0.3)' }}
                    >
                      {i + 1}
                    </span>
                  )
                }
              </div>
              <span
                className="text-[9px] font-bold uppercase tracking-wide text-center leading-tight"
                style={{ color: active ? sc.accentColor : 'rgba(255,255,255,0.2)' }}
              >
                {t(lang, sc.labelKey)}
              </span>
            </button>
          )
        })}
      </div>

      {/* ── Primary action button ── */}
      {showAction && (
        <div className="mx-4 mb-4">
          <button
            onClick={handleAction}
            disabled={acting}
            className="w-full flex items-center justify-center gap-2 rounded-2xl transition-all active:scale-[0.98] disabled:opacity-40"
            style={{
              background: cfg.accentColor,
              padding: '17px 24px',
              minHeight: 58,
            }}
          >
            {acting
              ? (
                <span
                  className="w-5 h-5 rounded-full btn-spin"
                  style={{ border: `2.5px solid ${actionTextColor}22`, borderTopColor: `${actionTextColor}88` }}
                />
              )
              : (
                <>
                  <span
                    className="text-[15px] font-black tracking-tight"
                    style={{ color: actionTextColor }}
                  >
                    {lang === 'en' ? cfg.actionEn : (cfg.actionEs ?? cfg.actionEn)}
                  </span>
                  <ChevronRight size={16} strokeWidth={2.5} style={{ color: actionChevronColor }} />
                </>
              )
            }
          </button>
        </div>
      )}

      {/* ── Active load card ── */}
      <div className="mx-4">
        {load ? (
          <div
            className="rounded-2xl overflow-hidden fade-up"
            style={{ background: '#111', border: '1px solid rgba(255,255,255,0.07)' }}
          >
            {/* Card header row */}
            <div
              className="flex items-center justify-between px-4 py-3"
              style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}
            >
              <div className="flex items-center gap-2">
                <Zap size={12} style={{ color: '#3B8EF3' }} fill="#3B8EF3" />
                <span
                  className="text-[11px] font-black uppercase tracking-[0.1em]"
                  style={{ color: 'rgba(255,255,255,0.28)' }}
                >
                  Active Load
                </span>
              </div>
              <button
                onClick={() => router.push('/load')}
                className="flex items-center gap-0.5 active:opacity-50 transition-opacity"
                style={{ color: '#3B8EF3' }}
              >
                <span className="text-[12px] font-bold">Details</span>
                <ChevronRight size={12} strokeWidth={2.5} />
              </button>
            </div>

            {/* Load number + route */}
            <div className="px-4 pt-3 pb-2">
              <p className="text-[22px] font-black tracking-tight text-white mb-2">
                {load.load_number ?? `#${load.id.slice(0, 8).toUpperCase()}`}
              </p>
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: '#F5A623' }} />
                <span className="text-[12px] truncate flex-1" style={{ color: 'rgba(255,255,255,0.45)' }}>
                  {load.pickup_location?.split(',')[0] ?? '—'}
                </span>
                <span className="text-[10px] shrink-0 px-1" style={{ color: 'rgba(255,255,255,0.15)' }}>→</span>
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: '#06C167' }} />
                <span className="text-[12px] truncate flex-1" style={{ color: 'rgba(255,255,255,0.45)' }}>
                  {load.delivery_location?.split(',')[0] ?? '—'}
                </span>
              </div>
            </div>

            {/* Navigate row */}
            {(load.pickup_location || load.delivery_location) && (
              <div
                className="flex"
                style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}
              >
                {load.pickup_location && (
                  <a
                    href={`https://maps.google.com/?q=${encodeURIComponent(load.pickup_location)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex-1 flex items-center justify-center gap-2 py-3.5 active:bg-white/5 transition-colors"
                  >
                    <Navigation size={14} strokeWidth={2.5} style={{ color: '#F5A623' }} />
                    <span className="text-[12px] font-bold" style={{ color: 'rgba(255,255,255,0.55)' }}>Pickup</span>
                  </a>
                )}
                {load.pickup_location && load.delivery_location && (
                  <div style={{ width: 1, background: 'rgba(255,255,255,0.06)' }} />
                )}
                {load.delivery_location && (
                  <a
                    href={`https://maps.google.com/?q=${encodeURIComponent(load.delivery_location)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex-1 flex items-center justify-center gap-2 py-3.5 active:bg-white/5 transition-colors"
                  >
                    <Navigation size={14} strokeWidth={2.5} style={{ color: '#06C167' }} />
                    <span className="text-[12px] font-bold" style={{ color: 'rgba(255,255,255,0.55)' }}>Delivery</span>
                  </a>
                )}
              </div>
            )}
          </div>
        ) : (
          <div
            className="rounded-2xl py-8 text-center"
            style={{ background: '#111', border: '1px solid rgba(255,255,255,0.05)' }}
          >
            <div
              className="w-11 h-11 rounded-2xl mx-auto mb-3 flex items-center justify-center"
              style={{ background: 'rgba(255,255,255,0.04)' }}
            >
              <svg
                width="20" height="16" viewBox="0 0 24 20" fill="none"
                stroke="rgba(255,255,255,0.18)" strokeWidth="1.8"
                strokeLinecap="round" strokeLinejoin="round"
              >
                <rect x="1" y="3" width="15" height="13" rx="1"/>
                <path d="M16 8h4l3 3v5h-7"/>
                <circle cx="5.5" cy="18.5" r="2"/>
                <circle cx="18.5" cy="18.5" r="2"/>
              </svg>
            </div>
            <p className="text-[14px] font-semibold" style={{ color: 'rgba(255,255,255,0.28)' }}>
              {t(lang, 'noLoad')}
            </p>
          </div>
        )}
      </div>

      <BottomNav lang={lang} />
    </main>
  )
}
