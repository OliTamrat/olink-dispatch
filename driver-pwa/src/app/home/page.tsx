'use client'

import { useEffect, useRef, useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { MapPin, LogOut, ChevronRight, Wifi, WifiOff, AlertCircle } from 'lucide-react'
import { api, type LoadDetail } from '@/lib/api'
import { t, type Lang, type strings } from '@/lib/i18n'

type LoadStatus = 'empty' | 'loaded' | 'at_pickup' | 'at_delivery'
type GpsState   = 'requesting' | 'active' | 'denied' | 'off'
type StrKey     = keyof typeof strings.en

const STATUS_CONFIG: Record<LoadStatus, { labelKey: StrKey; bg: string; border: string; text: string }> = {
  empty:       { labelKey: 'empty',      bg: '#52525b', border: '#71717a', text: '#e4e4e7' },
  loaded:      { labelKey: 'loaded',     bg: '#1d4ed8', border: '#3B82F6', text: '#bfdbfe' },
  at_pickup:   { labelKey: 'atPickup',   bg: '#92400e', border: '#F59E0B', text: '#fde68a' },
  at_delivery: { labelKey: 'atDelivery', bg: '#065f46', border: '#10B981', text: '#a7f3d0' },
}

const STATUS_KEYS: LoadStatus[] = ['empty', 'loaded', 'at_pickup', 'at_delivery']

const GPS_INTERVAL_MS = 5 * 60 * 1000 // 5 minutes

export default function HomePage() {
  const router   = useRouter()
  const [lang,   setLang]   = useState<Lang>('en')
  const [name,   setName]   = useState('')
  const [status, setStatus] = useState<LoadStatus>('empty')
  const [gps,    setGps]    = useState<GpsState>('off')
  const [lastPingTime, setLastPingTime] = useState<string | null>(null)
  const [load,   setLoad]   = useState<LoadDetail | null>(null)
  const watchId  = useRef<number | null>(null)
  const intervalId = useRef<ReturnType<typeof setInterval> | null>(null)
  const latestPos = useRef<GeolocationPosition | null>(null)

  // Load driver info from localStorage
  useEffect(() => {
    const token = localStorage.getItem('driver_token')
    if (!token) { router.replace('/login'); return }

    try {
      const info = JSON.parse(localStorage.getItem('driver_info') ?? '{}')
      setName(info.full_name ?? '')
      setLang((info.preferred_language ?? 'en') as Lang)
    } catch { /* ignore */ }

    api.getLoad().then(r => setLoad(r.load)).catch(() => {})
  }, [router])

  // GPS setup
  const sendPing = useCallback(async (pos: GeolocationPosition) => {
    try {
      await api.updateLocation({
        lat:      pos.coords.latitude,
        lng:      pos.coords.longitude,
        heading:  pos.coords.heading ?? undefined,
        speed_mph: pos.coords.speed != null ? pos.coords.speed * 2.237 : undefined,
        load_status: status,
      })
      setLastPingTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))
    } catch { /* silent — will retry next interval */ }
  }, [status])

  useEffect(() => {
    if (!navigator.geolocation) { setGps('denied'); return }

    setGps('requesting')
    watchId.current = navigator.geolocation.watchPosition(
      pos => {
        latestPos.current = pos
        setGps('active')
      },
      () => setGps('denied'),
      { enableHighAccuracy: true, timeout: 15000 },
    )

    // Send GPS every 5 minutes if we have a fix
    intervalId.current = setInterval(() => {
      if (latestPos.current) sendPing(latestPos.current)
    }, GPS_INTERVAL_MS)

    return () => {
      if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current)
      if (intervalId.current)     clearInterval(intervalId.current)
    }
  }, [sendPing])

  // When status changes, send a ping immediately
  async function handleStatusChange(s: LoadStatus) {
    setStatus(s)
    try {
      await api.updateStatus(s === 'empty' ? 'available' : 'on_load')
    } catch { /* ignore */ }
    if (latestPos.current) {
      try {
        await api.updateLocation({
          lat:      latestPos.current.coords.latitude,
          lng:      latestPos.current.coords.longitude,
          load_status: s,
        })
        setLastPingTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))
      } catch { /* ignore */ }
    }
  }

  function handleLogout() {
    localStorage.removeItem('driver_token')
    localStorage.removeItem('driver_info')
    router.replace('/login')
  }

  const initials = name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()
  const cfg = STATUS_CONFIG[status]

  return (
    <main className="min-h-screen bg-bg flex flex-col">
      {/* Header */}
      <header className="flex items-center justify-between px-5 pt-safe-top pt-4 pb-3 border-b border-border">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-full bg-white/10 border border-white/20 flex items-center
            justify-center text-xs font-bold text-white/80">
            {initials || '?'}
          </div>
          <div>
            <p className="text-[14px] font-semibold leading-none">{name || 'Driver'}</p>
            <p className="text-[11px] text-white/40 mt-0.5">Olink Dispatch</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {/* Lang toggle */}
          <div className="flex gap-0.5">
            {(['en', 'es'] as Lang[]).map(l => (
              <button key={l} onClick={() => setLang(l)}
                className={`px-2 py-1 rounded text-[10px] font-bold uppercase
                  ${lang === l ? 'bg-white/10 text-white' : 'text-white/30 hover:text-white/60'}`}>
                {l}
              </button>
            ))}
          </div>
          <button onClick={handleLogout} className="p-2 rounded-lg text-white/40 hover:text-white/80 transition-colors">
            <LogOut size={16} />
          </button>
        </div>
      </header>

      {/* GPS status pill */}
      <div className="px-5 pt-4">
        <div className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-semibold
          ${gps === 'active'     ? 'bg-emerald-500/15 text-emerald-400' :
            gps === 'denied'     ? 'bg-red-500/15 text-red-400' :
            gps === 'requesting' ? 'bg-amber-500/15 text-amber-400' :
                                   'bg-white/5 text-white/40'}`}>
          {gps === 'active'     ? <Wifi size={12} /> :
           gps === 'denied'     ? <AlertCircle size={12} /> :
                                  <WifiOff size={12} />}
          {t(lang, gps === 'active' ? 'gpsOn' : gps === 'denied' ? 'gpsDenied' : 'gpsOff')}
          {lastPingTime && gps === 'active' && (
            <span className="text-emerald-500/60 ml-1">{t(lang, 'lastPing')} {lastPingTime}</span>
          )}
        </div>
      </div>

      {/* Status section */}
      <section className="flex-1 px-5 pt-6 pb-4">
        <p className="text-xs font-bold uppercase tracking-widest text-white/40 mb-4">
          {t(lang, 'statusLabel')}
        </p>

        <div className="grid grid-cols-2 gap-3">
          {STATUS_KEYS.map(s => {
            const c   = STATUS_CONFIG[s]
            const active = s === status
            return (
              <button
                key={s}
                onClick={() => handleStatusChange(s)}
                style={active ? {
                  background: `${c.bg}cc`,
                  borderColor: c.border,
                  color: c.text,
                } : {
                  background: 'rgba(255,255,255,0.03)',
                  borderColor: 'rgba(255,255,255,0.08)',
                  color: 'rgba(255,255,255,0.35)',
                }}
                className={`relative rounded-2xl border-2 py-7 flex flex-col items-center justify-center
                  gap-1.5 transition-all active:scale-95 select-none
                  ${active ? 'shadow-lg' : 'hover:border-white/20'}`}
              >
                {active && (
                  <div className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full"
                    style={{ background: c.border }} />
                )}
                <MapPin size={20} strokeWidth={active ? 2.5 : 1.5} />
                <span className="text-[13px] font-bold tracking-wide">
                  {t(lang, c.labelKey)}
                </span>
              </button>
            )
          })}
        </div>
      </section>

      {/* Active load card */}
      <div className="px-5 pb-8">
        {load ? (
          <button
            onClick={() => router.push('/load')}
            className="w-full flex items-center justify-between bg-surface border border-border
              rounded-2xl px-5 py-4 active:opacity-80 transition-opacity"
          >
            <div className="text-left min-w-0">
              <p className="text-[11px] text-white/40 font-medium uppercase tracking-wider mb-1">
                {t(lang, 'viewLoad')}
              </p>
              <p className="text-[15px] font-semibold truncate">
                {load.load_number ?? load.id.slice(0, 8)}
              </p>
              {load.pickup_location && load.delivery_location && (
                <p className="text-[12px] text-white/50 truncate mt-0.5">
                  {load.pickup_location} → {load.delivery_location}
                </p>
              )}
            </div>
            <ChevronRight size={20} className="text-white/30 shrink-0 ml-3" />
          </button>
        ) : (
          <div className="w-full bg-surface border border-border rounded-2xl px-5 py-4 text-center">
            <p className="text-[13px] text-white/30">{t(lang, 'noLoad')}</p>
          </div>
        )}
      </div>
    </main>
  )
}
