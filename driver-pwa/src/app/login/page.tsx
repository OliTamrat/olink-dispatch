'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronRight, ArrowLeft } from 'lucide-react'
import { api } from '@/lib/api'
import { t, type Lang } from '@/lib/i18n'

export default function LoginPage() {
  const router = useRouter()
  const [lang,  setLang]  = useState<Lang>('en')
  const [phone, setPhone] = useState('')
  const [code,  setCode]  = useState('')
  const [step,  setStep]  = useState<'splash' | 'phone' | 'code'>('splash')
  const [busy,  setBusy]  = useState(false)
  const [error, setError] = useState('')

  async function handleSend() {
    if (!phone.trim()) return
    setBusy(true); setError('')
    try {
      await api.sendCode(phone.trim())
      setStep('code')
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Error sending code')
    } finally {
      setBusy(false)
    }
  }

  async function handleVerify() {
    if (!code.trim()) return
    setBusy(true); setError('')
    try {
      const data = await api.verify(phone.trim(), code.trim())
      localStorage.setItem('driver_token', data.access_token)
      localStorage.setItem('driver_info', JSON.stringify({
        id: data.driver_id,
        full_name: data.full_name,
        preferred_language: data.preferred_language,
      }))
      router.push('/home')
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t(lang, 'invalidCode'))
    } finally {
      setBusy(false)
    }
  }

  // ── SPLASH ──────────────────────────────────────────────────────────────
  if (step === 'splash') {
    return (
      <main
        className="min-h-[100dvh] flex flex-col"
        style={{ background: '#0C0C0E', position: 'relative', overflow: 'hidden' }}
      >
        {/* Ambient glow behind truck */}
        <div style={{
          position: 'absolute', top: '20%', left: '50%', transform: 'translateX(-50%)',
          width: 340, height: 240, borderRadius: '50%',
          background: 'radial-gradient(ellipse, rgba(249,115,22,0.18) 0%, transparent 70%)',
          pointerEvents: 'none',
        }} />
        {/* Subtle dot grid */}
        <div style={{
          position: 'absolute', inset: 0, opacity: 0.035,
          backgroundImage: 'radial-gradient(circle, #fff 1px, transparent 1px)',
          backgroundSize: '28px 28px',
          pointerEvents: 'none',
        }} />
        {/* Lang toggle */}
        <div className="absolute top-0 right-4 z-10 flex gap-1" style={{ paddingTop: 'max(env(safe-area-inset-top), 16px)' }}>
          {(['en', 'es'] as Lang[]).map(l => (
            <button key={l} onClick={() => setLang(l)}
              className="px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase"
              style={{
                background: lang === l ? 'rgba(255,255,255,0.15)' : 'transparent',
                color: lang === l ? '#fff' : 'rgba(255,255,255,0.4)',
              }}
            >
              {l}
            </button>
          ))}
        </div>

        {/* Truck illustration SVG */}
        <div className="flex-1 flex items-center justify-center px-8 pt-20">
          <div className="w-full max-w-xs">
            {/* Abstract truck graphic */}
            <svg viewBox="0 0 320 200" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-full">
              {/* Road */}
              <rect x="0" y="160" width="320" height="40" fill="#27272A" rx="4"/>
              <rect x="40" y="178" width="60" height="4" fill="#3F3F46" rx="2"/>
              <rect x="130" y="178" width="60" height="4" fill="#3F3F46" rx="2"/>
              <rect x="220" y="178" width="60" height="4" fill="#3F3F46" rx="2"/>
              {/* Trailer */}
              <rect x="20" y="80" width="190" height="80" rx="6" fill="#2A2A2E"/>
              <rect x="20" y="80" width="190" height="80" rx="6" stroke="#3F3F46" strokeWidth="2"/>
              {/* Trailer detail lines */}
              <line x1="75" y1="80" x2="75" y2="160" stroke="#3F3F46" strokeWidth="1.5"/>
              <line x1="130" y1="80" x2="130" y2="160" stroke="#3F3F46" strokeWidth="1.5"/>
              <line x1="185" y1="80" x2="185" y2="160" stroke="#3F3F46" strokeWidth="1.5"/>
              {/* Cab */}
              <rect x="210" y="95" width="90" height="65" rx="8" fill="#F97316"/>
              {/* Cab window */}
              <rect x="225" y="105" width="55" height="32" rx="4" fill="#18181B" opacity="0.7"/>
              <rect x="225" y="105" width="55" height="32" rx="4" stroke="#EA580C" strokeWidth="1.5"/>
              {/* Exhaust pipe */}
              <rect x="286" y="75" width="6" height="25" rx="3" fill="#3F3F46"/>
              <circle cx="289" cy="73" r="5" fill="#52525B"/>
              {/* Orange smoke puff */}
              <circle cx="285" cy="62" r="7" fill="#F97316" opacity="0.15"/>
              <circle cx="292" cy="54" r="5" fill="#F97316" opacity="0.1"/>
              {/* Wheels */}
              <circle cx="60" cy="160" r="18" fill="#18181B" stroke="#52525B" strokeWidth="3"/>
              <circle cx="60" cy="160" r="8" fill="#3F3F46"/>
              <circle cx="155" cy="160" r="18" fill="#18181B" stroke="#52525B" strokeWidth="3"/>
              <circle cx="155" cy="160" r="8" fill="#3F3F46"/>
              <circle cx="250" cy="160" r="18" fill="#18181B" stroke="#EA580C" strokeWidth="3"/>
              <circle cx="250" cy="160" r="9" fill="#F97316"/>
              <circle cx="250" cy="160" r="4" fill="#18181B"/>
              {/* Orange glow under cab */}
              <ellipse cx="255" cy="162" rx="50" ry="8" fill="#F97316" opacity="0.12"/>
              {/* Headlight */}
              <rect x="295" y="130" width="12" height="8" rx="2" fill="#FEF3C7"/>
              <rect x="295" y="130" width="12" height="8" rx="2" fill="#F97316" opacity="0.6"/>
              {/* Light beam */}
              <path d="M307 134 L320 126 L320 142 Z" fill="#F97316" opacity="0.1"/>
            </svg>
          </div>
        </div>

        {/* Text content */}
        <div className="px-8 pb-6">
          {/* Orange accent line */}
          <div className="w-10 h-1 rounded-full mb-4" style={{ background: '#F97316' }} />
          <h1
            className="text-[38px] font-black text-white leading-tight mb-3"
            style={{ letterSpacing: '-0.04em' }}
          >
            Track every<br />
            <span style={{ color: '#F97316' }}>delivery</span> in<br />
            real time
          </h1>
          <p className="text-[15px] font-medium mb-8" style={{ color: 'rgba(255,255,255,0.45)', lineHeight: 1.6 }}>
            Check in, update your status, and manage loads from one powerful app.
          </p>

          {/* CTA */}
          <button
            onClick={() => setStep('phone')}
            className="w-full flex items-center justify-between px-6 rounded-2xl active:opacity-80 transition-opacity"
            style={{ background: '#F97316', height: 60, boxShadow: '0 8px 24px rgba(249,115,22,0.4)' }}
          >
            <div className="flex items-center gap-3">
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center"
                style={{ background: 'rgba(255,255,255,0.2)' }}
              >
                <svg width="18" height="16" viewBox="0 0 18 16" fill="none">
                  <rect x="0.5" y="1" width="10" height="10" rx="1.5" stroke="white" strokeWidth="1.5"/>
                  <path d="M10.5 4H14L17 7.5V13H10.5" stroke="white" strokeWidth="1.5" strokeLinejoin="round"/>
                  <circle cx="4" cy="14" r="2" stroke="white" strokeWidth="1.5"/>
                  <circle cx="13.5" cy="14" r="2" stroke="white" strokeWidth="1.5"/>
                </svg>
              </div>
              <span className="text-[17px] font-black text-white">Get Started</span>
            </div>
            <div className="flex items-center gap-0.5">
              <ChevronRight size={18} color="rgba(255,255,255,0.7)" strokeWidth={2.5} />
              <ChevronRight size={18} color="rgba(255,255,255,0.4)" strokeWidth={2.5} style={{ marginLeft: -10 }} />
            </div>
          </button>

          <p
            className="text-center text-[13px] mt-4"
            style={{ color: 'rgba(255,255,255,0.3)', paddingBottom: 'max(env(safe-area-inset-bottom), 8px)' }}
          >
            Olink Dispatch — Driver App
          </p>
        </div>
      </main>
    )
  }

  // ── PHONE / CODE ENTRY ──────────────────────────────────────────────────
  return (
    <main
      className="min-h-[100dvh] flex flex-col"
      style={{ background: '#F0EBE3' }}
    >
      {/* Header */}
      <div
        className="flex items-center gap-3 px-5"
        style={{ paddingTop: 'max(env(safe-area-inset-top), 52px)', paddingBottom: 24 }}
      >
        <button
          onClick={() => { setStep(step === 'code' ? 'phone' : 'splash'); setCode(''); setError('') }}
          className="w-9 h-9 rounded-full flex items-center justify-center active:opacity-60 transition-opacity"
          style={{ background: '#FFFFFF', boxShadow: '0 2px 8px rgba(0,0,0,0.08)' }}
        >
          <ArrowLeft size={17} color="#18181B" strokeWidth={2.5} />
        </button>
        <div>
          <h1 className="text-[20px] font-black text-zinc-900 tracking-tight">
            {step === 'phone' ? 'Your number' : 'Enter code'}
          </h1>
          <p className="text-[13px]" style={{ color: '#71717A' }}>
            {step === 'phone' ? 'We\'ll send a verification text' : t(lang, 'codeSent')}
          </p>
        </div>
      </div>

      {/* Form */}
      <div className="flex-1 px-5">
        {step === 'phone' ? (
          <div className="space-y-3">
            <div
              className="rounded-2xl overflow-hidden"
              style={{ background: '#FFFFFF', boxShadow: '0 2px 12px rgba(0,0,0,0.07)' }}
            >
              <input
                type="tel"
                value={phone}
                onChange={e => setPhone(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleSend()}
                placeholder={t(lang, 'phonePlaceholder')}
                className="w-full px-5 py-5 text-[18px] font-semibold text-zinc-900 focus:outline-none bg-transparent placeholder-zinc-400"
                autoFocus
              />
            </div>

            <button
              onClick={handleSend}
              disabled={busy || !phone.trim()}
              className="w-full py-4 rounded-2xl text-[16px] font-black text-white active:opacity-80 disabled:opacity-40 transition-all flex items-center justify-center gap-2"
              style={{ background: '#F97316', boxShadow: '0 4px 16px rgba(249,115,22,0.3)' }}
            >
              {busy ? (
                <div className="w-5 h-5 rounded-full" style={{ border: '2px solid rgba(255,255,255,0.35)', borderTopColor: '#fff', animation: 'spin 0.7s linear infinite' }} />
              ) : (
                <>{t(lang, 'sendCode')} <ChevronRight size={18} strokeWidth={2.8} /></>
              )}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-[14px] font-medium px-1 mb-4" style={{ color: '#71717A' }}>
              Code sent to <span className="font-bold text-zinc-800">{phone}</span>
            </p>
            <div
              className="rounded-2xl overflow-hidden"
              style={{ background: '#FFFFFF', boxShadow: '0 2px 12px rgba(0,0,0,0.07)' }}
            >
              <input
                type="number"
                inputMode="numeric"
                maxLength={6}
                value={code}
                onChange={e => setCode(e.target.value.slice(0, 6))}
                onKeyDown={e => e.key === 'Enter' && handleVerify()}
                placeholder="000000"
                className="w-full px-5 py-5 text-[32px] font-black text-zinc-900 tracking-[0.25em] text-center focus:outline-none bg-transparent placeholder-zinc-300"
                autoFocus
              />
            </div>

            <button
              onClick={handleVerify}
              disabled={busy || code.length < 6}
              className="w-full py-4 rounded-2xl text-[16px] font-black text-white active:opacity-80 disabled:opacity-40 transition-all flex items-center justify-center gap-2"
              style={{ background: '#F97316', boxShadow: '0 4px 16px rgba(249,115,22,0.3)' }}
            >
              {busy ? (
                <div className="w-5 h-5 rounded-full" style={{ border: '2px solid rgba(255,255,255,0.35)', borderTopColor: '#fff', animation: 'spin 0.7s linear infinite' }} />
              ) : (
                <>{t(lang, 'verify')} <ChevronRight size={18} strokeWidth={2.8} /></>
              )}
            </button>
          </div>
        )}

        {error && (
          <div
            className="mt-3 px-4 py-3 rounded-2xl"
            style={{ background: '#FEF2F2', border: '1px solid rgba(239,68,68,0.2)' }}
          >
            <p className="text-[14px] font-semibold text-center" style={{ color: '#DC2626' }}>{error}</p>
          </div>
        )}
      </div>

      {/* Lang toggle at bottom */}
      <div
        className="flex justify-center gap-2 px-5 pb-6"
        style={{ paddingBottom: 'max(env(safe-area-inset-bottom), 24px)' }}
      >
        {(['en', 'es'] as Lang[]).map(l => (
          <button key={l} onClick={() => setLang(l)}
            className="px-4 py-2 rounded-full text-[12px] font-bold uppercase"
            style={{
              background: lang === l ? '#18181B' : '#E4DDD5',
              color: lang === l ? '#fff' : '#71717A',
            }}
          >
            {l === 'en' ? 'English' : 'Español'}
          </button>
        ))}
      </div>

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </main>
  )
}
