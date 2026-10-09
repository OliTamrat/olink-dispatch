'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Eye, EyeOff } from 'lucide-react'
import { api } from '@/lib/api'
import { t } from '@/lib/i18n'
import {
  AuthShell, BrandHeadline, MobileWordmark, Field, ErrorNote, StoreLinks, Spinner, fieldCls, primaryWide,
} from '@/components/auth/AuthShell'

// English here; translated at render time (t() at module level would freeze to English).
const VALUE_PROPS = [
  { label: 'Email agent', desc: 'Reads broker email, sorts it and drafts the reply' },
  { label: 'Rate intelligence', desc: 'Lane history and counter-offers' },
  { label: 'Live fleet map', desc: 'Where every driver is, from their phone' },
]

export default function LoginPage() {
  const router = useRouter()
  const [email,    setEmail]    = useState('')
  const [password, setPassword] = useState('')
  const [showPw,   setShowPw]   = useState(false)
  const [loading,  setLoading]  = useState(false)
  const [error,    setError]    = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      const { access_token } = await api.login(email, password)
      localStorage.setItem('olink_token', access_token)
      const me = await api.me()
      localStorage.setItem('olink_user', me.full_name)
      localStorage.setItem('olink_carrier', me.carrier_name)
      router.replace('/dashboard')
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Login failed'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell
      aside={
        <>
          <BrandHeadline lead={t('Calm control')} rest={t('for the people who keep trucks moving.')} />
          <p className="text-[16.5px] text-t-muted mt-5 max-w-[46ch] leading-relaxed">
            {t('Olink reads broker email, drafts the replies and keeps your loads in order, so you can spend the day on the work that pays.')}
          </p>
          <div className="mt-10 border-t border-border">
            {VALUE_PROPS.map(f => (
              <div key={f.label} className="flex items-baseline justify-between gap-6 py-3 border-b border-border">
                <span className="text-[15.5px] font-medium text-t-primary">{t(f.label) /* i18n-ok */}</span>
                <span className="text-[14.5px] text-t-muted text-right">{t(f.desc) /* i18n-ok */}</span>
              </div>
            ))}
          </div>
          <p className="eyebrow mt-8">© 2026 Olink Technologies · olinkgo.us</p>
        </>
      }
    >
      <MobileWordmark />
      <p className="eyebrow mb-3">{t('Operator console')}</p>
      <h1 className="font-display text-[40px] leading-[1.05] text-t-primary">{t('Welcome back')}</h1>
      <p className="text-[15.5px] text-t-subtle mt-2 mb-8">{t('Sign in to your dispatch console.')}</p>

      <form onSubmit={handleSubmit} className="space-y-4">
        <Field label={t('Email address')}>
          <input
            type="email"
            value={email}
            onChange={e => setEmail(e.target.value)}
            required
            autoComplete="email"
            placeholder="operator@carrier.com"
            className={fieldCls}
          />
        </Field>

        <Field label={t('Password')}>
          <div className="relative">
            <input
              type={showPw ? 'text' : 'password'}
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
              autoComplete="current-password"
              placeholder="••••••••"
              className={`${fieldCls} pr-11`}
            />
            <button
              type="button"
              onClick={() => setShowPw(v => !v)}
              aria-label={showPw ? t('Hide password') : t('Show password')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-t-subtle hover:text-t-primary transition-colors"
            >
              {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
        </Field>

        {error && <ErrorNote>{error}</ErrorNote>}

        <button type="submit" disabled={loading || !email || !password} className={`${primaryWide} mt-2`}>
          {loading ? <><Spinner /> {t('Signing in…')}</> : t('Sign in')}
        </button>
      </form>

      <p className="text-center text-[15px] text-t-subtle mt-6">
        {t('New carrier?')}{' '}
        <Link href="/register" className="text-accent hover:underline">{t('Create a free account')}</Link>
      </p>

      <StoreLinks />
    </AuthShell>
  )
}
