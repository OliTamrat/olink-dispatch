'use client'

import { useEffect, useRef, useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { Navigation, WifiOff, ChevronRight, ChevronDown } from 'lucide-react'
import { api, type LoadDetail } from '@/lib/api'
import { t, type Lang, type strings } from '@/lib/i18n'
import BottomNav from '@/components/BottomNav'

type LoadStatus = 'empty' | 'loaded' | 'at_pickup' | 'at_delivery'
type GpsState   = 'requesting' | 'active' | 'denied' | 'unavailable' | 'off'
type StrKey     = keyof typeof strings.en

const STEPS: LoadStatus[] = ['empty', 'at_pickup', 'loaded', 'at_delivery']

// Colors matched to Uber's actual driver app palette
const C = {
  white:    '#FFFFFF',
  amber:    '#F6A51B',   // pickup / heading
  blue:     '#2FA7E5',   // en route
  green:    '#1DB954',   // at delivery / complete  (Uber uses a slightly brighter green)
}

interface Cfg {
  labelKey:   StrKey
  ringLabel:  string        // large text inside ring
  ringDesc:   string        // small line inside ring
  color:      string        // ring border + glow + accent
  btnLabel:   string
  btnLabelEs: string
  nextStep:   LoadStatus | null
}

const CFG: Record<LoadStatus, Cfg> = {
  empty: {
    labelKey:   'empty',
    ringLabel:  'AVAILABLE',
    ringDesc:   'Waiting for load',
    color:      C.white,
    btnLabel:   'Set: Heading to Pickup',
    btnLabelEs: 'En camino al origen',
    nextStep:   'at_pickup',
  },
  at_pickup: {
    labelKey:   'atPickup',
    ringLabel:  'AT PICKUP',
    ringDesc:   'Head to pickup location',
    color:      C.amber,
    btnLabel:   "Loaded Up — Confirm",
    btnLabelEs: "Carga confirmada",
    nextStep:   'loaded',
  },
  loaded: {
    labelKey:   'loaded',
    ringLabel:  'EN ROUTE',
    ringDesc:   'Driving to delivery',
    color:      C.blue,
    btnLabel:   'Arrived at Delivery',
    btnLabelEs: 'Llegué al destino',
    nextStep:   'at_delivery',
  },
  at_delivery: {
    labelKey:   'atDelivery',
    ringLabel:  'DELIVERING',
    ringDesc:   'Confirm delivery below',
    color:      C.green,
    btnLabel:   'Complete Delivery ✓',
    btnLabelEs: 'Entrega completa ✓',
    nextStep:   'empty',
  },
}

const GPS_INTERVAL = 5 * 60 * 1000

export default function HomePage() {
  const router = useRouter()
  const [lang,     setLang]     = useState<Lang>('en')
  const [name,     setName]     = useState('')
  const [initials, setInitials] = useState('?')
  const [truck,    setTruck]    = useState<string | null>(null)
  const [status,   setStatus]   = useState<LoadStatus>('empty')
  const [gps,      setGps]      = useState<GpsState>('off')
  const [ping,     setPing]     = useState<string | null>(null)
  const [load,     setLoad]     = useState<LoadDetail | null>(null)
  const [acting,   setActing]   = useState(false)
  const [showSteps,setShowSteps]= useState(false)

  const watchId    = useRef<number | null>(null)
  const timerId    = useRef<ReturnType<typeof setInterval> | null>(null)
  const lastPos    = useRef<GeolocationPosition | null>(null)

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

  const cfg      = CFG[status]
  const stepIdx  = STEPS.indexOf(status)
  const hasAction = cfg.btnLabel && (status !== 'empty' || load !== null)
  // Text on the action button: dark for light-bg colors, white for blue
  const btnTextColor = cfg.color === C.blue ? '#fff' : '#000'
  const isActive = status !== 'empty'

  return (
    <div style={{ minHeight: '100dvh', background: '#000', display: 'flex', flexDirection: 'column', paddingBottom: 82 }}>

      {/* ─────────────── TOP BAR ─────────────── */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: `max(env(safe-area-inset-top), 52px) 20px 14px`,
      }}>
        {/* Avatar */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ position: 'relative' }}>
            <div style={{
              width: 42, height: 42, borderRadius: '50%', background: '#1C1C1E',
              border: '1.5px solid rgba(255,255,255,0.14)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 14, fontWeight: 700, color: '#fff', letterSpacing: '-0.02em',
            }}>
              {initials}
            </div>
            {/* Online dot */}
            <div style={{
              position: 'absolute', bottom: 0, right: 0,
              width: 12, height: 12, borderRadius: '50%',
              background: gps === 'active' ? '#1DB954' : '#3A3A3C',
              border: '2.5px solid #000',
              animation: gps === 'active' ? 'dotBlink 2.5s ease-in-out infinite' : 'none',
            }} />
          </div>
          <div>
            <div style={{ fontSize: 16, fontWeight: 800, color: '#fff', letterSpacing: '-0.025em', lineHeight: 1.1 }}>
              {name ? name.split(' ')[0] : 'Driver'}
            </div>
            <div style={{ fontSize: 12, fontWeight: 500, color: 'rgba(255,255,255,0.5)', marginTop: 2 }}>
              {truck ? `Truck #${truck}` : 'Olink Dispatch'}
            </div>
          </div>
        </div>

        {/* Right controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {/* GPS status pill */}
          <button
            onClick={gps === 'denied' || gps === 'unavailable' ? startGps : undefined}
            style={{
              display: 'flex', alignItems: 'center', gap: 5,
              padding: '6px 11px', borderRadius: 24,
              background: gps === 'active' ? 'rgba(29,185,84,0.13)' : 'rgba(255,255,255,0.07)',
              border: `1px solid ${gps === 'active' ? 'rgba(29,185,84,0.3)' : 'rgba(255,255,255,0.1)'}`,
              cursor: gps === 'denied' || gps === 'unavailable' ? 'pointer' : 'default',
            }}
          >
            {gps === 'active' || gps === 'requesting'
              ? <span style={{
                  width: 6, height: 6, borderRadius: '50%',
                  background: gps === 'active' ? '#1DB954' : C.amber,
                  animation: 'dotBlink 1.6s ease-in-out infinite',
                  flexShrink: 0,
                }} />
              : <WifiOff size={11} color="rgba(255,255,255,0.4)" />
            }
            <span style={{
              fontSize: 11, fontWeight: 600,
              color: gps === 'active' ? '#1DB954' : gps === 'requesting' ? C.amber : 'rgba(255,255,255,0.4)',
              letterSpacing: '0.01em',
            }}>
              {gps === 'active' ? (ping ?? 'Live') : gps === 'requesting' ? 'Finding…' : 'GPS Off'}
            </span>
          </button>

          {/* Lang toggle */}
          <div style={{
            display: 'flex', borderRadius: 24, overflow: 'hidden',
            background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.11)',
          }}>
            {(['en', 'es'] as Lang[]).map(l => (
              <button key={l} onClick={() => setLang(l)} style={{
                padding: '6px 11px', fontSize: 11, fontWeight: 700,
                textTransform: 'uppercase', letterSpacing: '0.06em',
                background: lang === l ? 'rgba(255,255,255,0.18)' : 'transparent',
                color: lang === l ? '#fff' : 'rgba(255,255,255,0.38)',
                border: 'none', cursor: 'pointer',
              }}>{l}</button>
            ))}
          </div>
        </div>
      </div>

      {/* ─────────────── STATUS RING (HERO) ─────────────── */}
      <div style={{
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        padding: '10px 0 28px',
      }}>
        <div style={{ position: 'relative', width: 210, height: 210 }}>
          {/* Pulse ring 1 — only when active */}
          {isActive && (
            <div style={{
              position: 'absolute', inset: -14, borderRadius: '50%',
              border: `1.5px solid ${cfg.color}`,
              animation: 'ringPulse 2.6s ease-out infinite',
              pointerEvents: 'none',
            }} />
          )}
          {/* Pulse ring 2 — staggered */}
          {isActive && (
            <div style={{
              position: 'absolute', inset: -7, borderRadius: '50%',
              border: `1px solid ${cfg.color}`,
              animation: 'ringPulse 2.6s ease-out infinite 0.9s',
              pointerEvents: 'none',
            }} />
          )}

          {/* Main ring */}
          <div style={{
            width: 210, height: 210, borderRadius: '50%',
            border: `2px solid ${cfg.color}`,
            boxShadow: isActive
              ? `0 0 0 1px ${cfg.color}15, 0 0 48px ${cfg.color}40, 0 0 100px ${cfg.color}18`
              : `0 0 0 1px rgba(255,255,255,0.06)`,
            background: isActive
              ? `radial-gradient(circle at 50% 35%, ${cfg.color}10 0%, transparent 68%)`
              : 'radial-gradient(circle at 50% 35%, rgba(255,255,255,0.025) 0%, transparent 65%)',
            display: 'flex', flexDirection: 'column',
            alignItems: 'center', justifyContent: 'center',
            gap: 6, transition: 'all 0.5s ease',
          }}>
            {/* Icon */}
            <RingIcon status={status} color={cfg.color} />

            {/* Status label */}
            <div style={{
              fontSize: 20, fontWeight: 900,
              letterSpacing: '-0.03em', lineHeight: 1,
              color: cfg.color === C.white ? '#fff' : cfg.color,
              textAlign: 'center', marginTop: 4,
            }}>
              {cfg.ringLabel}
            </div>

            {/* Sub-label */}
            <div style={{
              fontSize: 11, fontWeight: 500,
              color: 'rgba(255,255,255,0.52)',
              textAlign: 'center', letterSpacing: '-0.01em',
            }}>
              {cfg.ringDesc}
            </div>
          </div>
        </div>

        {/* Route info under ring */}
        {load ? (
          <div style={{ marginTop: 22, textAlign: 'center', padding: '0 28px' }}>
            <div style={{
              fontSize: 26, fontWeight: 900, letterSpacing: '-0.04em',
              color: '#fff', lineHeight: 1,
            }}>
              {load.load_number ?? `#${load.id.slice(0, 8).toUpperCase()}`}
            </div>
            {load.pickup_location && load.delivery_location && (
              <div style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                gap: 8, marginTop: 8,
              }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: C.amber, flexShrink: 0 }} />
                <span style={{ fontSize: 14, fontWeight: 600, color: 'rgba(255,255,255,0.72)', letterSpacing: '-0.01em' }}>
                  {load.pickup_location.split(',')[0]}
                </span>
                <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.25)' }}>→</span>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: C.green, flexShrink: 0 }} />
                <span style={{ fontSize: 14, fontWeight: 600, color: 'rgba(255,255,255,0.72)', letterSpacing: '-0.01em' }}>
                  {load.delivery_location.split(',')[0]}
                </span>
              </div>
            )}
          </div>
        ) : (
          <div style={{ marginTop: 18, fontSize: 14, fontWeight: 500, color: 'rgba(255,255,255,0.38)' }}>
            {t(lang, 'noLoad')}
          </div>
        )}
      </div>

      {/* ─────────────── ACTION BUTTON ─────────────── */}
      {hasAction && (
        <div style={{ padding: '0 20px 14px' }}>
          <button
            onClick={handleAction}
            disabled={acting}
            style={{
              width: '100%', borderRadius: 18,
              background: cfg.color,
              border: 'none', padding: '19px 28px',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10,
              cursor: 'pointer',
              opacity: acting ? 0.55 : 1,
              transition: 'opacity 0.15s, transform 0.1s',
              WebkitTapHighlightColor: 'transparent',
            }}
          >
            {acting ? (
              <span style={{
                width: 22, height: 22, borderRadius: '50%',
                border: `2.5px solid ${btnTextColor}25`,
                borderTopColor: btnTextColor,
                animation: 'spin 0.7s linear infinite',
                display: 'block',
              }} />
            ) : (
              <>
                <span style={{
                  fontSize: 17, fontWeight: 900,
                  letterSpacing: '-0.025em', color: btnTextColor,
                }}>
                  {lang === 'en' ? cfg.btnLabel : cfg.btnLabelEs}
                </span>
                <ChevronRight size={20} strokeWidth={2.8} color={btnTextColor} style={{ opacity: 0.55 }} />
              </>
            )}
          </button>
        </div>
      )}

      {/* ─────────────── STATUS STEPS (tap to expand) ─────────────── */}
      <div style={{ padding: '0 20px 14px' }}>
        <button
          onClick={() => setShowSteps(v => !v)}
          style={{
            width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            padding: '12px 16px', borderRadius: 14,
            background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.09)',
            cursor: 'pointer', WebkitTapHighlightColor: 'transparent',
          }}
        >
          <span style={{ fontSize: 13, fontWeight: 700, color: 'rgba(255,255,255,0.65)', letterSpacing: '-0.01em' }}>
            Change Status
          </span>
          <ChevronDown
            size={15}
            color="rgba(255,255,255,0.4)"
            style={{ transform: showSteps ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}
          />
        </button>

        {showSteps && (
          <div style={{
            marginTop: 8, borderRadius: 14, overflow: 'hidden',
            border: '1px solid rgba(255,255,255,0.08)',
            animation: 'slideUp 0.2s ease-out',
          }}>
            {STEPS.map((s, i) => {
              const sc     = CFG[s]
              const active = s === status
              const done   = i < stepIdx
              return (
                <button
                  key={s}
                  onClick={() => applyStatus(s)}
                  style={{
                    width: '100%', display: 'flex', alignItems: 'center', gap: 14,
                    padding: '15px 18px',
                    background: active ? `${sc.color}14` : i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.015)',
                    borderBottom: i < STEPS.length - 1 ? '1px solid rgba(255,255,255,0.06)' : 'none',
                    cursor: 'pointer', WebkitTapHighlightColor: 'transparent',
                    transition: 'background 0.15s',
                  }}
                >
                  {/* Step indicator */}
                  <div style={{
                    width: 30, height: 30, borderRadius: '50%', flexShrink: 0,
                    background: active ? sc.color : done ? `${sc.color}25` : 'rgba(255,255,255,0.07)',
                    border: `2px solid ${active ? sc.color : done ? `${sc.color}60` : 'rgba(255,255,255,0.12)'}`,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}>
                    {done ? (
                      <svg width="11" height="9" viewBox="0 0 11 9" fill="none">
                        <path d="M1.5 4.5L4 7L9.5 1.5" stroke={sc.color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                      </svg>
                    ) : (
                      <span style={{
                        fontSize: 10, fontWeight: 800,
                        color: active ? (sc.color === C.white ? '#000' : '#000') : 'rgba(255,255,255,0.38)',
                      }}>{i + 1}</span>
                    )}
                  </div>
                  <div style={{ flex: 1, textAlign: 'left' }}>
                    <div style={{
                      fontSize: 15, fontWeight: active ? 800 : 600,
                      letterSpacing: '-0.02em',
                      color: active ? '#fff' : 'rgba(255,255,255,0.72)',
                    }}>
                      {sc.ringLabel}
                    </div>
                    <div style={{
                      fontSize: 12, fontWeight: 500, marginTop: 2,
                      color: active ? `${sc.color}` : 'rgba(255,255,255,0.4)',
                    }}>
                      {sc.ringDesc}
                    </div>
                  </div>
                  {active && (
                    <div style={{
                      width: 8, height: 8, borderRadius: '50%',
                      background: sc.color, flexShrink: 0,
                      boxShadow: `0 0 8px ${sc.color}`,
                    }} />
                  )}
                </button>
              )
            })}
          </div>
        )}
      </div>

      {/* ─────────────── NAVIGATE ROW ─────────────── */}
      {load && (load.pickup_location || load.delivery_location) && (
        <div style={{ padding: '0 20px 10px', display: 'flex', gap: 10 }}>
          {load.pickup_location && (
            <a
              href={`https://maps.google.com/?q=${encodeURIComponent(load.pickup_location)}`}
              target="_blank" rel="noreferrer"
              style={{
                flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                padding: '14px 16px', borderRadius: 14, textDecoration: 'none',
                background: 'rgba(246,165,27,0.1)', border: `1px solid rgba(246,165,27,0.22)`,
              }}
            >
              <Navigation size={15} strokeWidth={2.5} color={C.amber} />
              <span style={{ fontSize: 13, fontWeight: 700, color: C.amber, letterSpacing: '-0.01em' }}>
                Pickup
              </span>
            </a>
          )}
          {load.delivery_location && (
            <a
              href={`https://maps.google.com/?q=${encodeURIComponent(load.delivery_location)}`}
              target="_blank" rel="noreferrer"
              style={{
                flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                padding: '14px 16px', borderRadius: 14, textDecoration: 'none',
                background: 'rgba(29,185,84,0.1)', border: `1px solid rgba(29,185,84,0.22)`,
              }}
            >
              <Navigation size={15} strokeWidth={2.5} color={C.green} />
              <span style={{ fontSize: 13, fontWeight: 700, color: C.green, letterSpacing: '-0.01em' }}>
                Delivery
              </span>
            </a>
          )}
        </div>
      )}

      {/* ─────────────── LOAD DETAILS ROW ─────────────── */}
      {load && (
        <button
          onClick={() => router.push('/load')}
          style={{
            margin: '0 20px 6px', padding: '14px 18px', borderRadius: 14,
            background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)',
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            cursor: 'pointer', WebkitTapHighlightColor: 'transparent',
            animation: 'slideUp 0.25s ease-out',
          }}
        >
          <div style={{ textAlign: 'left' }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'rgba(255,255,255,0.45)', letterSpacing: '0.04em', textTransform: 'uppercase', marginBottom: 4 }}>
              Active Load
            </div>
            <div style={{ fontSize: 16, fontWeight: 800, color: '#fff', letterSpacing: '-0.025em' }}>
              {load.load_number ?? load.id.slice(0, 8).toUpperCase()}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: 'rgba(255,255,255,0.45)' }}>Details</span>
            <ChevronRight size={15} color="rgba(255,255,255,0.35)" strokeWidth={2.5} />
          </div>
        </button>
      )}

      <BottomNav lang={lang} />
    </div>
  )
}

/* ── Ring icon — changes per status ── */
function RingIcon({ status, color }: { status: LoadStatus; color: string }) {
  const s = { stroke: color, strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' }

  if (status === 'empty') return (
    <svg width="38" height="30" viewBox="0 0 38 30" {...s}>
      <rect x="1" y="4" width="22" height="18" rx="2" stroke={color} strokeWidth={s.strokeWidth} fill="none"/>
      <path d="M23 11h6.5L33 17v7h-10V11z" stroke={color} strokeWidth={s.strokeWidth} fill="none" strokeLinejoin="round"/>
      <circle cx="8.5" cy="27" r="3" stroke={color} strokeWidth={s.strokeWidth} fill="none"/>
      <circle cx="27.5" cy="27" r="3" stroke={color} strokeWidth={s.strokeWidth} fill="none"/>
      <path d="M11.5 27h13" stroke={color} strokeWidth={s.strokeWidth}/>
    </svg>
  )

  if (status === 'at_pickup') return (
    <svg width="30" height="36" viewBox="0 0 30 36" fill="none">
      <circle cx="15" cy="13" r="11" stroke={color} strokeWidth="2"/>
      <circle cx="15" cy="13" r="4" fill={color}/>
      <path d="M8 22C6 25 5 28 15 34C25 28 24 25 22 22" stroke={color} strokeWidth="2" strokeLinecap="round"/>
    </svg>
  )

  if (status === 'loaded') return (
    <svg width="38" height="22" viewBox="0 0 38 22" fill="none">
      <path d="M2 11h34M24 3l12 8-12 8" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  )

  // at_delivery
  return (
    <svg width="34" height="34" viewBox="0 0 34 34" fill="none">
      <circle cx="17" cy="17" r="14" stroke={color} strokeWidth="2"/>
      <path d="M10 17l5 5 9-9" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  )
}
