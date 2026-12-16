'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Eye, EyeOff } from 'lucide-react'
import { api, type Plan } from '@/lib/api'
import { cn } from '@/lib/utils'
import { t } from '@/lib/i18n'
import { LEGAL_VERSION } from '@/legal/types'
import {
  AuthShell, BrandHeadline, MobileWordmark, Field, ErrorNote, StoreLinks, Spinner, fieldCls, primaryWide,
} from '@/components/auth/AuthShell'

interface FormState {
  company_name: string; mc_number: string; dot_number: string; dispatch_email: string
  full_name: string; email: string; phone: string; password: string
  subscription_tier: string
}

// English in the module constants below; translated at render time
// (t() at module level would freeze to English).
const INCLUDED = [
  'Reads and answers broker email',
  'Rate intelligence with lane history',
  'Drivers and live GPS from their phones',
  'Payroll, settlements and document storage',
]

function PlanRow({ selected, onSelect, title, meta, subtitle, price, unit }: {
  selected: boolean; onSelect: () => void
  title: string; meta?: string; subtitle: string; price?: string; unit?: string
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        'w-full flex items-center gap-3 px-4 py-3.5 text-left transition-colors',
        selected ? 'bg-accent/[0.09]' : 'hover:bg-raised/60',
      )}
    >
      <span
        className={cn(
          'w-[18px] h-[18px] rounded-full border flex items-center justify-center shrink-0',
          selected ? 'border-accent' : 'border-subtle',
        )}
      >
        {selected && <span className="w-2 h-2 rounded-full bg-accent" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15.5px] font-medium text-t-primary">
          {title}{meta && <span className="font-normal text-t-subtle"> · {meta}</span>}
        </span>
        <span className="block text-[14px] text-t-subtle mt-0.5 truncate">{subtitle}</span>
      </span>
      {price && (
        <span className="shrink-0 text-right">
          <span className="font-display text-[27px] leading-none text-t-primary tabular-nums">{price}</span>
          <span className="text-[13.5px] text-t-subtle">{unit}</span>
        </span>
      )}
    </button>
  )
}

const STEPS = [
  { key: 'company', title: 'Your company',  blurb: 'The carrier you dispatch for. MC and DOT can wait.' },
  { key: 'login',   title: 'Your login',    blurb: 'You will be the owner of this account.' },
  { key: 'plan',    title: 'Pick a plan',   blurb: 'Every account starts on the free trial. Nothing is charged today.' },
] as const

const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim())

export default function RegisterPage() {
  const router = useRouter()
  const [form, setForm] = useState<FormState>({
    company_name: '', mc_number: '', dot_number: '', dispatch_email: '',
    full_name: '', email: '', phone: '', password: '', subscription_tier: 'trial',
  })
  const [step,     setStep]     = useState(0)
  const [showPw,   setShowPw]   = useState(false)
  // Unticked until the owner ticks it: sign-up records their agreement to the Terms.
  const [agreed,   setAgreed]   = useState(false)
  const [loading,  setLoading]  = useState(false)
  const [error,    setError]    = useState<string | null>(null)
  const [plans,    setPlans]    = useState<Plan[]>([])
  // Display only: registration always starts on the trial, so the interval is
  // picked again at checkout. This just shows the yearly prices.
  const [interval, setBillingInterval] = useState<'monthly' | 'yearly'>('monthly')

  useEffect(() => {
    api.plans().then(r => setPlans(r.plans)).catch(() => {})
  }, [])

  function set(k: keyof FormState, v: string) { setForm(f => ({ ...f, [k]: v })) }

  // What stops each step from moving on, in plain words. Empty = ready.
  const blockers: string[][] = [
    [
      !form.company_name.trim() ? t('Add your company name') : '',
      !isEmail(form.dispatch_email) ? t('Add the email brokers write to') : '',
    ].filter(Boolean),
    [
      !form.full_name.trim() ? t('Add your name') : '',
      !isEmail(form.email) ? t('Add the email you will sign in with') : '',
      form.password.length < 8 ? t('Use a password of at least 8 characters') : '',
    ].filter(Boolean),
    [!agreed ? t('Tick the box to agree to the Terms of Service and Privacy Policy') : ''].filter(Boolean),
  ]
  const last = step === STEPS.length - 1

  async function next(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (blockers[step].length) { setError(blockers[step][0]); return }
    if (!last) { setStep(s => s + 1); return }
    setLoading(true)
    try {
      const { access_token } = await api.register({ ...form, accepted_terms: LEGAL_VERSION })
      localStorage.setItem('olink_token', access_token)
      const me = await api.me()
      localStorage.setItem('olink_user', me.full_name)
      localStorage.setItem('olink_carrier', me.carrier_name)
      router.replace('/dashboard')
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Registration failed'))
    } finally {
      setLoading(false)
    }
  }

  function back() { setError(null); setStep(s => Math.max(0, s - 1)) }

  const fmt = (n: number) => `$${n.toLocaleString('en-US')}`
  const current = STEPS[step]

  return (
    <AuthShell
      wide
      aside={
        <>
          <BrandHeadline lead={t('Calm control')} rest={t('for the people who keep trucks moving.')} />
          <p className="text-[16.5px] text-t-muted mt-5 max-w-[46ch] leading-relaxed">
            {t('Set up your fleet on Olink Dispatch in about two minutes. Start with a 7-day free trial, no card required.')}
          </p>
          <div className="mt-10 border-t border-border">
            {INCLUDED.map(item => (
              <div key={item} className="flex items-center gap-3 py-3 border-b border-border">
                <span className="w-[7px] h-[7px] rounded-full bg-success shrink-0" />
                <span className="text-[15.5px] text-t-muted">{t(item) /* i18n-ok */}</span>
              </div>
            ))}
          </div>
          <p className="eyebrow mt-8">© 2026 Olink Technologies · olinkgo.us</p>
        </>
      }
    >
      <MobileWordmark />

      {/* Progress: three hairline segments, filled up to the current step */}
      <div className="flex items-center justify-between mb-3">
        <p className="eyebrow">{t('Step {n} of {total}', { n: step + 1, total: STEPS.length })}</p>
        {step > 0 && (
          <button type="button" onClick={back} className="text-[15px] text-accent hover:underline">‹ {t('Back')}</button>
        )}
      </div>
      <div className="grid grid-cols-3 gap-1.5 mb-8" aria-hidden>
        {STEPS.map((s, i) => (
          <span key={s.key} className={cn('h-[3px] rounded-full transition-colors', i <= step ? 'bg-accent' : 'bg-border')} />
        ))}
      </div>

      <h1 className="font-display text-[40px] leading-[1.05] text-t-primary">{t(current.title) /* i18n-ok */}</h1>
      <p className="text-[15.5px] text-t-muted mt-2 mb-7">{t(current.blurb) /* i18n-ok */}</p>

      <form onSubmit={next} noValidate>
        {step === 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-4">
            <div className="sm:col-span-2">
              <Field label={t('Company name')} required>
                <input type="text" autoFocus placeholder="Nehm Trucking LLC" autoComplete="organization"
                  value={form.company_name} onChange={e => set('company_name', e.target.value)} className={fieldCls} />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label={t('Dispatch email')} required>
                <input type="email" placeholder="dispatch@yourcompany.com"
                  value={form.dispatch_email} onChange={e => set('dispatch_email', e.target.value)} className={fieldCls} />
              </Field>
              <p className="text-[14px] text-t-muted mt-1.5">{t('The inbox brokers send loads to. You connect it after sign-up.')}</p>
            </div>
            <Field label={t('MC number')}>
              <input type="text" placeholder="MC-123456"
                value={form.mc_number} onChange={e => set('mc_number', e.target.value)} className={`${fieldCls} font-mono`} />
            </Field>
            <Field label={t('DOT number')}>
              <input type="text" placeholder="1234567"
                value={form.dot_number} onChange={e => set('dot_number', e.target.value)} className={`${fieldCls} font-mono`} />
            </Field>
          </div>
        )}

        {step === 1 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-4">
            <Field label={t('Full name')} required>
              <input type="text" autoFocus placeholder="Ayele Kassaye" autoComplete="name"
                value={form.full_name} onChange={e => set('full_name', e.target.value)} className={fieldCls} />
            </Field>
            <Field label={t('Phone')}>
              <input type="tel" placeholder="+1 (202) 555-0100" autoComplete="tel"
                value={form.phone} onChange={e => set('phone', e.target.value)} className={fieldCls} />
            </Field>
            <div className="sm:col-span-2">
              <Field label={t('Login email')} required>
                <input type="email" placeholder="you@example.com" autoComplete="email"
                  value={form.email} onChange={e => set('email', e.target.value)} className={fieldCls} />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label={t('Password')} required>
                <div className="relative">
                  <input type={showPw ? 'text' : 'password'} placeholder={t('At least 8 characters')} autoComplete="new-password"
                    value={form.password} onChange={e => set('password', e.target.value)} className={`${fieldCls} pr-11`} />
                  <button type="button" onClick={() => setShowPw(v => !v)}
                    aria-label={showPw ? t('Hide password') : t('Show password')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-t-muted hover:text-t-primary transition-colors">
                    {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </Field>
            </div>
          </div>
        )}

        {step === 2 && (<>
          <div className="flex items-center justify-between gap-3 mb-3">
            <p className="eyebrow">{t('Plans')}</p>
            {plans.length > 0 && (
              <div className="inline-flex p-[3px] rounded-[10px] border border-border bg-surface" role="group" aria-label={t('Billing interval')}>
                {(['monthly', 'yearly'] as const).map(iv => (
                  <button key={iv} type="button" onClick={() => setBillingInterval(iv)} aria-pressed={interval === iv}
                    className={cn(
                      'px-3 py-1 rounded-[7px] text-[14px] font-medium transition-colors',
                      interval === iv ? 'bg-raised text-t-primary' : 'text-t-muted hover:text-t-primary',
                    )}>
                    {iv === 'monthly' ? t('Monthly') : t('Yearly')}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div role="radiogroup" aria-label={t('Choose your plan')} className="rounded-xl border border-border bg-card/70 overflow-hidden divide-y divide-border">
            <PlanRow
              selected={form.subscription_tier === 'trial'}
              onSelect={() => set('subscription_tier', 'trial')}
              title={t('Free 7-day trial')}
              subtitle={t('Full access, no credit card, pick a plan later')}
            />
            {plans.map(p => (
              <PlanRow
                key={p.id}
                selected={form.subscription_tier === p.id}
                onSelect={() => set('subscription_tier', p.id)}
                title={p.name}
                meta={p.truck_range}
                subtitle={p.blurb || t('{monthly}/mo or {yearly}/yr', { monthly: fmt(p.monthly_price), yearly: fmt(p.yearly_price) })}
                price={fmt(interval === 'monthly' ? p.monthly_price : p.yearly_price)}
                unit={interval === 'monthly' ? t('/mo') : t('/yr')}
              />
            ))}
          </div>
          <p className="text-[14px] text-t-muted mt-2.5 leading-relaxed">
            {interval === 'yearly' && plans.length > 0 && `${t('Yearly saves about two months.')} `}
            {t("You won't be charged now. Billing starts when you activate a plan from Settings.")}
          </p>
          <div className="mt-5 rounded-xl border border-border divide-y divide-border text-[15px]">
            <div className="flex justify-between gap-3 px-4 py-2.5"><span className="text-t-muted">{t('Company')}</span><span className="text-t-primary font-medium truncate">{form.company_name}</span></div>
            <div className="flex justify-between gap-3 px-4 py-2.5"><span className="text-t-muted">{t('Owner')}</span><span className="text-t-primary font-medium truncate">{form.full_name} · {form.email}</span></div>
          </div>
        </>)}

        {step === 2 && (
          <label className="mt-5 flex items-start gap-3 text-[15px] text-t-muted leading-relaxed cursor-pointer">
            <input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)}
              className="mt-[3px] h-4 w-4 shrink-0 accent-[rgb(var(--accent))]" />
            <span>
              {t('I agree to the')}{' '}
              <a href="/terms" target="_blank" rel="noopener" className="text-accent font-medium hover:underline">{t('Terms of Service')}</a>
              {' '}{t('and the')}{' '}
              <a href="/privacy" target="_blank" rel="noopener" className="text-accent font-medium hover:underline">{t('Privacy Policy')}</a>
              {t(', for myself and for the company I am signing up.')}
            </span>
          </label>
        )}

        {error && <div className="mt-5"><ErrorNote>{error}</ErrorNote></div>}

        <button type="submit" disabled={loading} className={`${primaryWide} mt-6`}>
          {loading ? <><Spinner /> {t('Creating account…')}</> : last ? t('Create account') : t('Continue')}
        </button>
      </form>

      <p className="text-center text-[15px] text-t-muted mt-6">
        {t('Already have an account?')}{' '}
        <Link href="/login" className="text-accent font-medium hover:underline">{t('Sign in')}</Link>
      </p>
      {step === 0 && <StoreLinks />}
    </AuthShell>
  )
}
