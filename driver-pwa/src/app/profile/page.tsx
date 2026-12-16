'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  Phone, Truck, CreditCard, Globe, LogOut,
  Shield, Headphones, MessageSquare, Building2,
  ChevronRight, BadgeCheck, Camera
} from 'lucide-react'
import { api, type CarrierInfo, type DriverProfile } from '@/lib/api'
import { t, type Lang } from '@/lib/i18n'
import BottomNav from '@/components/BottomNav'

const DUTY_BADGE: Record<string, { label: string; color: string; bg: string; border: string; dot: string }> = {
  available: { label: 'Available', color: '#16A34A', bg: '#F0FDF4', border: 'rgba(22,163,74,0.2)',  dot: '#16A34A' },
  on_load:   { label: 'On Load',   color: '#2563EB', bg: '#EFF6FF', border: 'rgba(37,99,235,0.2)',  dot: '#2563EB' },
  off_duty:  { label: 'Off Duty',  color: '#71717A', bg: '#F4F4F5', border: 'rgba(113,113,122,0.2)',dot: '#A1A1AA' },
}

function InfoRow({
  icon, iconBg, iconColor, label, value
}: {
  icon: React.ReactNode; iconBg: string; iconColor: string; label: string; value: string
}) {
  return (
    <div className="flex items-center gap-3 px-5 py-3.5">
      <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${iconBg}`}>
        <span className={iconColor}>{icon}</span>
      </div>
      <div className="flex-1 flex items-center justify-between gap-3">
        <p className="text-[13px]" style={{ color: '#71717A' }}>{label}</p>
        <p className="text-[13px] font-semibold text-zinc-800 text-right">{value}</p>
      </div>
    </div>
  )
}

function RowDivider() {
  return <div className="h-px mx-5" style={{ background: '#F4F0EC' }} />
}

function safeInitials(name: string): string {
  return name.split(' ')
    .filter(w => /^[A-Za-z]/.test(w))
    .map(w => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || '?'
}

export default function ProfilePage() {
  const router = useRouter()
  const [lang, setLang]       = useState<Lang>('en')
  const [profile, setProfile] = useState<DriverProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [avatar, setAvatar]   = useState<string | null>(null)
  // The driver's own carrier, so dispatch contact and company show whoever they drive for.
  const [carrier, setCarrier] = useState<CarrierInfo | null>(null)

  useEffect(() => {
    const token = localStorage.getItem('driver_token')
    if (!token) { router.replace('/login'); return }
    try {
      const info = JSON.parse(localStorage.getItem('driver_info') ?? '{}')
      setLang((info.preferred_language ?? 'en') as Lang)
    } catch { /**/ }
    const saved = localStorage.getItem('driver_avatar')
    if (saved) setAvatar(saved)
    api.me()
      .then(p => { setProfile(p); setLang(p.preferred_language as Lang) })
      .catch(() => {})
      .finally(() => setLoading(false))
    api.carrier().then(setCarrier).catch(() => {})
  }, [router])

  function handleAvatarChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = reader.result as string
      localStorage.setItem('driver_avatar', dataUrl)
      setAvatar(dataUrl)
    }
    reader.readAsDataURL(file)
  }

  function handleLogout() {
    localStorage.removeItem('driver_token')
    localStorage.removeItem('driver_info')
    router.replace('/login')
  }

  const initials = profile?.full_name ? safeInitials(profile.full_name) : '?'

  const duty = DUTY_BADGE[profile?.status ?? 'available'] ?? DUTY_BADGE.available

  return (
    <main className="min-h-[100dvh] flex flex-col" style={{ background: '#F0EBE3', paddingBottom: 96 }}>

      {/* ── Header ─────────────────────────────────────────────────────── */}
      <div
        className="flex items-center justify-between px-5"
        style={{ paddingTop: 'max(env(safe-area-inset-top), 52px)', paddingBottom: 16 }}
      >
        <h1 className="text-[22px] font-black text-zinc-900 tracking-tight">{t(lang, 'profileTitle')}</h1>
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
      </div>

      <div className="flex-1 overflow-y-auto px-5 space-y-3 pb-4">

        {/* ── Avatar hero card ───────────────────────────────────────────── */}
        <div
          className="rounded-3xl p-5 flex items-center gap-4"
          style={{ background: '#FFFFFF', boxShadow: '0 4px 24px rgba(0,0,0,0.08)' }}
        >
          <div className="relative shrink-0">
            {/* Tap avatar or camera badge to change photo */}
            <label htmlFor="avatar-upload" className="cursor-pointer block active:opacity-75 transition-opacity">
              <div
                className="w-[72px] h-[72px] rounded-2xl overflow-hidden flex items-center justify-center text-[24px] font-black text-white"
                style={{ background: avatar ? 'transparent' : '#F97316' }}
              >
                {avatar
                  ? <img src={avatar} alt="Profile" className="w-full h-full object-cover" />
                  : (loading ? '…' : initials)
                }
              </div>
            </label>
            <input
              id="avatar-upload"
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={handleAvatarChange}
            />
            {/* Camera badge — tap to change photo */}
            <label htmlFor="avatar-upload"
              className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full border-2 flex items-center justify-center cursor-pointer active:opacity-70 transition-opacity"
              style={{ borderColor: '#F0EBE3', background: '#18181B' }}
            >
              <Camera size={11} color="#fff" />
            </label>
            {/* Status dot */}
            <div
              className="absolute -top-1 -right-1 w-4 h-4 rounded-full border-2"
              style={{ borderColor: '#FFFFFF', background: duty.dot }}
            />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[20px] font-black text-zinc-900 truncate leading-tight tracking-tight">
              {loading ? '—' : (profile?.full_name ?? '—')}
            </p>
            <p className="text-[13px] mt-0.5" style={{ color: '#71717A' }}>{profile?.phone ?? '—'}</p>
            <div className="flex items-center flex-wrap gap-1.5 mt-2">
              <span
                className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full"
                style={{ background: duty.bg, color: duty.color, border: `1px solid ${duty.border}` }}
              >
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: duty.dot }} />
                {duty.label}
              </span>
              {profile?.cdl_expiry && (() => {
                const daysUntil = Math.ceil((new Date(profile.cdl_expiry).getTime() - Date.now()) / 86400000)
                return (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full" style={{
                    background: daysUntil < 30 ? '#FEF2F2' : daysUntil < 90 ? '#FFF7ED' : '#F0FDF4',
                    color: daysUntil < 30 ? '#EF4444' : daysUntil < 90 ? '#EA580C' : '#16A34A',
                  }}>
                    CDL · {daysUntil > 365 ? `${Math.floor(daysUntil / 365)}y` : `${daysUntil}d`}
                  </span>
                )
              })()}
            </div>
          </div>
        </div>

        {/* ── Vehicle & credentials ──────────────────────────────────────── */}
        <div
          className="rounded-2xl overflow-hidden"
          style={{ background: '#FFFFFF', boxShadow: '0 2px 12px rgba(0,0,0,0.06)' }}
        >
          <InfoRow
            icon={<Truck size={15} />} iconBg="bg-blue-50" iconColor="text-blue-600"
            label={t(lang, 'truckUnit')}
            value={profile?.truck_unit ? `Truck #${profile.truck_unit}` : 'Not assigned'}
          />
          <RowDivider />
          <InfoRow
            icon={<CreditCard size={15} />} iconBg="bg-purple-50" iconColor="text-purple-600"
            label={t(lang, 'cdlNumber')}
            value={profile?.cdl_number
              ? `${profile.cdl_number}${profile.cdl_state ? ` · ${profile.cdl_state}` : ''}`
              : 'Not on file'}
          />
          {profile?.cdl_expiry && (() => {
            const daysLeft = Math.ceil((new Date(profile.cdl_expiry).getTime() - Date.now()) / 86400000)
            const pct = Math.max(0, Math.min(100, (daysLeft / (5 * 365)) * 100))
            return (
              <>
                <RowDivider />
                <InfoRow
                  icon={<Shield size={15} />} iconBg="bg-amber-50" iconColor="text-amber-600"
                  label={t(lang, 'cdlExpiry')}
                  value={new Date(profile.cdl_expiry).toLocaleDateString([], {
                    year: 'numeric', month: 'long', day: 'numeric'
                  })}
                />
                <div className="px-5 pb-3">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px]" style={{ color: '#A1A1AA' }}>Validity remaining</span>
                    <span className="text-[10px] font-bold" style={{
                      color: daysLeft < 30 ? '#EF4444' : daysLeft < 90 ? '#EA580C' : '#16A34A'
                    }}>
                      {daysLeft > 365
                        ? `${Math.floor(daysLeft / 365)}y ${Math.floor((daysLeft % 365) / 30)}m`
                        : `${daysLeft}d left`}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full overflow-hidden" style={{ background: '#F4F0EC' }}>
                    <div className="h-full rounded-full transition-all" style={{
                      width: `${pct}%`,
                      background: daysLeft < 30 ? '#EF4444' : daysLeft < 90 ? '#F97316' : '#16A34A',
                    }} />
                  </div>
                </div>
              </>
            )
          })()}
          <RowDivider />
          <InfoRow
            icon={<Globe size={15} />} iconBg="bg-green-50" iconColor="text-green-600"
            label={t(lang, 'language')}
            value={lang === 'en' ? 'English' : 'Español'}
          />
        </div>

        {/* ── Dispatcher ────────────────────────────────────────────────── */}
        <div
          className="rounded-2xl p-5"
          style={{ background: '#FFFFFF', boxShadow: '0 2px 12px rgba(0,0,0,0.06)' }}
        >
          <p className="text-[12px] font-bold uppercase tracking-wider mb-4" style={{ color: '#A1A1AA' }}>
            {t(lang, 'dispatcherContact')}
          </p>
          <div className="flex items-center gap-3 mb-4">
            <div className="relative shrink-0">
              <div
                className="w-12 h-12 rounded-2xl flex items-center justify-center"
                style={{ background: '#EFF6FF' }}
              >
                <Headphones size={20} color="#2563EB" />
              </div>
              {/* Live availability pulse */}
              <div className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center"
                style={{ borderColor: '#FFFFFF', background: '#16A34A' }}>
                <div className="w-1.5 h-1.5 rounded-full" style={{ background: '#fff', animation: 'dotBlink 2s ease-in-out infinite' }} />
              </div>
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="text-[16px] font-bold text-zinc-900">{carrier?.name ?? '—'}</p>
                <BadgeCheck size={15} color="#2563EB" />
              </div>
              <div className="flex items-center gap-1.5 mt-0.5">
                <p className="text-[13px]" style={{ color: '#71717A' }}>{t(lang, 'dispatcherContact')}</p>
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full" style={{ background: '#F0FDF4', color: '#16A34A' }}>
                  Available
                </span>
              </div>
            </div>
          </div>
          {carrier?.phone && <div className="grid grid-cols-2 gap-2">
            <a
              href={`tel:${carrier.phone}`}
              className="flex items-center justify-center gap-2 py-3.5 rounded-2xl active:opacity-70 transition-opacity"
              style={{ background: '#F97316' }}
            >
              <Phone size={15} color="#fff" strokeWidth={2.2} />
              <span className="text-[13px] font-bold text-white">{t(lang, 'callDispatcher')}</span>
            </a>
            <a
              href={`sms:${carrier.phone}`}
              className="flex items-center justify-center gap-2 py-3.5 rounded-2xl active:opacity-70 transition-opacity"
              style={{ background: '#F4F4F5' }}
            >
              <MessageSquare size={15} color="#71717A" strokeWidth={2.2} />
              <span className="text-[13px] font-bold" style={{ color: '#71717A' }}>{t(lang, 'textDispatcher')}</span>
            </a>
          </div>}
        </div>

        {/* ── Company ───────────────────────────────────────────────────── */}
        {carrier && <div
          className="rounded-2xl px-5 py-4 flex items-center gap-3"
          style={{ background: '#FFFFFF', boxShadow: '0 2px 12px rgba(0,0,0,0.06)' }}
        >
          <div className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0" style={{ background: '#F4F4F5' }}>
            <Building2 size={18} color="#71717A" />
          </div>
          <div>
            <p className="text-[15px] font-bold text-zinc-900">{carrier.name}</p>
            <div className="flex items-center gap-1.5 mt-1.5">
              {carrier.mc_number && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: '#EFF6FF', color: '#2563EB' }}>MC {carrier.mc_number}</span>}
              {carrier.dot_number && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: '#F4F4F5', color: '#71717A' }}>DOT {carrier.dot_number}</span>}
            </div>
          </div>
        </div>}

        {/* ── Logout ────────────────────────────────────────────────────── */}
        <button
          onClick={handleLogout}
          className="w-full flex items-center justify-between px-5 py-4 rounded-2xl active:opacity-70 transition-opacity"
          style={{ background: '#FEF2F2', border: '1px solid rgba(239,68,68,0.15)' }}
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl flex items-center justify-center" style={{ background: 'rgba(239,68,68,0.1)' }}>
              <LogOut size={16} color="#EF4444" />
            </div>
            <span className="text-[14px] font-bold" style={{ color: '#EF4444' }}>{t(lang, 'logout')}</span>
          </div>
          <ChevronRight size={16} color="#FCA5A5" />
        </button>

      </div>

      <BottomNav lang={lang} />
    </main>
  )
}
