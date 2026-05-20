'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { api } from '@/lib/api'
import { t, type Lang } from '@/lib/i18n'

export default function LoginPage() {
  const router = useRouter()
  const [lang,  setLang]  = useState<Lang>('en')
  const [phone, setPhone] = useState('')
  const [code,  setCode]  = useState('')
  const [step,  setStep]  = useState<'phone' | 'code'>('phone')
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

  return (
    <main className="min-h-screen bg-bg flex flex-col items-center justify-center px-6 py-12">
      {/* Lang toggle */}
      <div className="absolute top-4 right-4 flex gap-1">
        {(['en', 'es'] as Lang[]).map(l => (
          <button key={l} onClick={() => setLang(l)}
            className={`px-3 py-1.5 rounded text-xs font-bold uppercase transition-colors
              ${lang === l ? 'bg-white/10 text-white' : 'text-white/40 hover:text-white/70'}`}>
            {l}
          </button>
        ))}
      </div>

      {/* Logo */}
      <div className="mb-10 text-center">
        <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-white/5 border border-white/10 mb-4">
          <span className="text-2xl">🚛</span>
        </div>
        <h1 className="text-2xl font-bold tracking-tight">{t(lang, 'appName')}</h1>
        <p className="text-sm text-white/40 mt-1">Olink Dispatch</p>
      </div>

      <div className="w-full max-w-sm space-y-4">
        {step === 'phone' ? (
          <>
            <div>
              <label className="block text-xs font-medium text-white/60 mb-2">
                {t(lang, 'phone')}
              </label>
              <input
                type="tel"
                value={phone}
                onChange={e => setPhone(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleSend()}
                placeholder={t(lang, 'phonePlaceholder')}
                className="w-full bg-surface border border-border rounded-xl px-4 py-4 text-base
                  text-white placeholder-white/30 focus:outline-none focus:border-white/40
                  transition-colors"
                autoFocus
              />
            </div>
            <button
              onClick={handleSend}
              disabled={busy || !phone.trim()}
              className="w-full py-4 rounded-xl font-bold text-base bg-white text-black
                disabled:opacity-40 active:scale-[0.98] transition-all"
            >
              {busy ? t(lang, 'sending') : t(lang, 'sendCode')}
            </button>
          </>
        ) : (
          <>
            <p className="text-sm text-white/50 text-center">{t(lang, 'codeSent')}</p>
            <div>
              <label className="block text-xs font-medium text-white/60 mb-2">
                {t(lang, 'enterCode')}
              </label>
              <input
                type="number"
                inputMode="numeric"
                maxLength={6}
                value={code}
                onChange={e => setCode(e.target.value.slice(0, 6))}
                onKeyDown={e => e.key === 'Enter' && handleVerify()}
                placeholder="000000"
                className="w-full bg-surface border border-border rounded-xl px-4 py-4 text-2xl
                  font-mono tracking-[0.3em] text-center text-white placeholder-white/20
                  focus:outline-none focus:border-white/40 transition-colors"
                autoFocus
              />
            </div>
            <button
              onClick={handleVerify}
              disabled={busy || code.length < 6}
              className="w-full py-4 rounded-xl font-bold text-base bg-white text-black
                disabled:opacity-40 active:scale-[0.98] transition-all"
            >
              {busy ? t(lang, 'verifying') : t(lang, 'verify')}
            </button>
            <button
              onClick={() => { setStep('phone'); setCode(''); setError('') }}
              className="w-full py-2 text-sm text-white/40 hover:text-white/70 transition-colors"
            >
              ← Change number
            </button>
          </>
        )}

        {error && (
          <p className="text-center text-sm text-red-400 bg-red-400/10 rounded-lg px-4 py-3">
            {error}
          </p>
        )}
      </div>
    </main>
  )
}
