'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, MapPin, Clock, Package, User, Phone } from 'lucide-react'
import { api, type LoadDetail } from '@/lib/api'
import { t, type Lang } from '@/lib/i18n'

const STATUS_COLOR: Record<string, string> = {
  dispatched:   '#3B82F6',
  at_pickup:    '#F59E0B',
  picked_up:    '#F59E0B',
  in_transit:   '#3B82F6',
  at_delivery:  '#10B981',
}

function formatTime(iso: string | null): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString([], {
    month: 'short', day: 'numeric',
    hour: '2-digit', minute: '2-digit',
  })
}

export default function LoadPage() {
  const router = useRouter()
  const [lang, setLang] = useState<Lang>('en')
  const [load, setLoad] = useState<LoadDetail | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const token = localStorage.getItem('driver_token')
    if (!token) { router.replace('/login'); return }

    try {
      const info = JSON.parse(localStorage.getItem('driver_info') ?? '{}')
      setLang((info.preferred_language ?? 'en') as Lang)
    } catch { /* ignore */ }

    api.getLoad()
      .then(r => setLoad(r.load))
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [router])

  const statusColor = load ? (STATUS_COLOR[load.status] ?? '#71717a') : '#71717a'

  return (
    <main className="min-h-screen bg-bg flex flex-col">
      {/* Header */}
      <header className="flex items-center gap-3 px-4 pt-safe-top pt-4 pb-4 border-b border-border">
        <button onClick={() => router.back()}
          className="p-2 -ml-1 rounded-xl text-white/60 hover:text-white transition-colors active:scale-95">
          <ArrowLeft size={20} />
        </button>
        <h1 className="text-[17px] font-semibold">{t(lang, 'loadDetails')}</h1>
        <div className="flex gap-0.5 ml-auto">
          {(['en', 'es'] as Lang[]).map(l => (
            <button key={l} onClick={() => setLang(l)}
              className={`px-2 py-1 rounded text-[10px] font-bold uppercase
                ${lang === l ? 'bg-white/10 text-white' : 'text-white/30 hover:text-white/60'}`}>
              {l}
            </button>
          ))}
        </div>
      </header>

      {loading && (
        <div className="flex-1 flex items-center justify-center text-white/30 text-sm">
          Loading…
        </div>
      )}

      {!loading && !load && (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 px-6 text-center">
          <Package size={36} className="text-white/20" />
          <p className="text-white/40 text-sm">{t(lang, 'noLoadDetails')}</p>
          <button onClick={() => router.back()}
            className="mt-2 px-5 py-2.5 rounded-xl bg-white/5 text-white/60 text-sm font-medium">
            {t(lang, 'back')}
          </button>
        </div>
      )}

      {!loading && load && (
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-3">
          {/* Load # + status */}
          <div className="bg-surface border border-border rounded-2xl px-5 py-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] text-white/40 font-medium uppercase tracking-wider mb-1">Load #</p>
              <p className="text-[20px] font-bold font-mono">{load.load_number ?? '—'}</p>
            </div>
            <span className="text-[11px] font-bold uppercase px-3 py-1.5 rounded-full border"
              style={{ color: statusColor, borderColor: `${statusColor}40`, background: `${statusColor}15` }}>
              {load.status.replace(/_/g, ' ')}
            </span>
          </div>

          {/* Route */}
          <div className="bg-surface border border-border rounded-2xl px-5 py-4 space-y-4">
            <div className="flex gap-3">
              <div className="flex flex-col items-center pt-0.5">
                <div className="w-3 h-3 rounded-full bg-amber-500 shrink-0" />
                <div className="w-0.5 flex-1 bg-border mt-1 mb-1" />
                <div className="w-3 h-3 rounded-full bg-emerald-500 shrink-0" />
              </div>
              <div className="flex-1 space-y-4">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-amber-500/80 mb-0.5">
                    {t(lang, 'pickup')}
                  </p>
                  <p className="text-[14px] font-medium">{load.pickup_location ?? '—'}</p>
                  <div className="flex items-center gap-1 mt-1">
                    <Clock size={11} className="text-white/30" />
                    <p className="text-[12px] text-white/40">{formatTime(load.pickup_time)}</p>
                  </div>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-500/80 mb-0.5">
                    {t(lang, 'delivery')}
                  </p>
                  <p className="text-[14px] font-medium">{load.delivery_location ?? '—'}</p>
                  <div className="flex items-center gap-1 mt-1">
                    <Clock size={11} className="text-white/30" />
                    <p className="text-[12px] text-white/40">{formatTime(load.delivery_time)}</p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Cargo */}
          {(load.commodity || load.weight_lbs) && (
            <div className="bg-surface border border-border rounded-2xl px-5 py-4">
              <p className="text-[10px] font-bold uppercase tracking-wider text-white/30 mb-3">
                {t(lang, 'commodity')}
              </p>
              <div className="flex items-center gap-2">
                <Package size={14} className="text-white/40 shrink-0" />
                <p className="text-[14px]">
                  {load.commodity ?? '—'}
                  {load.weight_lbs && <span className="text-white/40"> · {load.weight_lbs.toLocaleString()} lbs</span>}
                </p>
              </div>
            </div>
          )}

          {/* Broker */}
          {(load.broker_name || load.broker_email) && (
            <div className="bg-surface border border-border rounded-2xl px-5 py-4">
              <p className="text-[10px] font-bold uppercase tracking-wider text-white/30 mb-3">
                {t(lang, 'broker')}
              </p>
              <div className="flex items-center gap-2 mb-3">
                <User size={14} className="text-white/40 shrink-0" />
                <p className="text-[14px]">{load.broker_name ?? '—'}</p>
              </div>
              {load.broker_email && (
                <a href={`mailto:${load.broker_email}`}
                  className="flex items-center justify-center gap-2 w-full py-3 rounded-xl
                    bg-white/5 border border-white/10 text-[13px] font-semibold text-white/80
                    active:opacity-70 transition-opacity">
                  <Phone size={14} />
                  {t(lang, 'callBroker')}
                </a>
              )}
            </div>
          )}

          {/* Instructions */}
          {load.driver_instructions && (
            <div className="bg-surface border border-border rounded-2xl px-5 py-4">
              <p className="text-[10px] font-bold uppercase tracking-wider text-white/30 mb-2">
                {t(lang, 'instructions')}
              </p>
              <p className="text-[13px] text-white/70 leading-relaxed">{load.driver_instructions}</p>
            </div>
          )}
        </div>
      )}
    </main>
  )
}
