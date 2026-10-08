'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Eye, EyeOff } from 'lucide-react'
import { api, type Plan } from '@/lib/api'
import { cn } from '@/lib/utils'
import {
  AuthShell, BrandHeadline, MobileWordmark, Field, ErrorNote, StoreLinks, Spinner, fieldCls, primaryWide,
} from '@/components/auth/AuthShell'

interface FormState {
  company_name: string; mc_number: string; dot_number: string; dispatch_email: string
  full_name: string; email: string; phone: string; password: string
  subscription_tier: string
}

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
        <span className="block text-[14px] font-medium text-t-primary">
          {title}{meta && <span className="font-normal text-t-subtle"> · {meta}</span>}
        </span>
        <span className="block text-[12.5px] text-t-subtle mt-0.5 truncate">{subtitle}</span>
      </span>
      {price && (
        <span className="shrink-0 text-right">
          <span className="font-display text-[24px] leading-none text-t-primary tabular-nums">{price}</span>
          <span className="text-[12px] text-t-subtle">{unit}</span>
        </span>
      )}
    </button>
  )
}

export default function RegisterPage() {
  const router = useRouter()
  const [form, setForm] = useState<FormState>({
    company_name: '', mc_number: '', dot_number: '', dispatch_email: '',
    full_name: '', email: '', phone: '', password: '', subscription_tier: 'trial',
  })
  const [showPw,   setShowPw]   = useState(false)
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

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      const { access_token } = await api.register(form)
      localStorage.setItem('olink_token', access_token)
      const me = await api.me()
      localStorage.setItem('olink_user', me.full_name)
      localStorage.setItem('olink_carrier', me.carrier_name)
      router.replace('/dashboard')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed')
    } finally {
      setLoading(false)
    }
  }

  const fmt = (n: number) => `$${n.toLocaleString('en-US')}`

  return (
    <AuthShell
      wide
      aside={
        <>
          <BrandHeadline lead="Calm control" rest="for the people who keep trucks moving." />
          <p className="text-[15px] text-t-muted mt-5 max-w-[46ch] leading-relaxed">
            Set up your fleet on Olink Dispatch in about two minutes. Start with a 14-day free trial, no card required.
          </p>
          <div className="mt-10 border-t border-border">
            {INCLUDED.map(item => (
              <div key={item} className="flex items-center gap-3 py-3 border-b border-border">
                <span className="w-[7px] h-[7px] rounded-full bg-success shrink-0" />
                <span className="text-[14px] text-t-muted">{item}</span>
              </div>
            ))}
          </div>
          <p className="eyebrow mt-8">© 2026 Olink Technologies · olinkgo.us</p>
        </>
      }
    >
      <MobileWordmark />
      <p className="eyebrow mb-3">New carrier</p>
      <h1 className="font-display text-[34px] leading-[1.05] text-t-primary">Create your account</h1>
      <p className="text-[14px] text-t-subtle mt-2 mb-8">Get your fleet on Olink Dispatch in two minutes.</p>

      <form onSubmit={handleSubmit}>
        <p className="eyebrow mb-3">Carrier</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-4">
          <Field label="Company name" required>
            <input type="text" required placeholder="Nehm Trucking LLC"
              value={form.company_name} onChange={e => set('company_name', e.target.value)} className={fieldCls} />
          </Field>
          <Field label="Dispatch email" required>
            <input type="email" required placeholder="dispatch@yourcompany.com"
              value={form.dispatch_email} onChange={e => set('dispatch_email', e.target.value)} className={fieldCls} />
          </Field>
          <Field label="MC number">
            <input type="text" placeholder="MC-123456"
              value={form.mc_number} onChange={e => set('mc_number', e.target.value)} className={`${fieldCls} font-mono`} />
          </Field>
          <Field label="DOT number">
            <input type="text" placeholder="1234567"
              value={form.dot_number} onChange={e => set('dot_number', e.target.value)} className={`${fieldCls} font-mono`} />
          </Field>
        </div>

        <p className="eyebrow mt-8 mb-3">Owner</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-4">
          <Field label="Full name" required>
            <input type="text" required placeholder="Ayele Kassaye"
              value={form.full_name} onChange={e => set('full_name', e.target.value)} className={fieldCls} />
          </Field>
          <Field label="Phone">
            <input type="tel" placeholder="+1 (202) 555-0100"
              value={form.phone} onChange={e => set('phone', e.target.value)} className={fieldCls} />
          </Field>
          <Field label="Login email" required>
            <input type="email" required placeholder="you@example.com"
              value={form.email} onChange={e => set('email', e.target.value)} className={fieldCls} />
          </Field>
          <Field label="Password" required>
            <div className="relative">
              <input type={showPw ? 'text' : 'password'} required placeholder="••••••••"
                value={form.password} onChange={e => set('password', e.target.value)} className={`${fieldCls} pr-11`} />
              <button type="button" onClick={() => setShowPw(v => !v)}
                aria-label={showPw ? 'Hide password' : 'Show password'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-t-subtle hover:text-t-primary transition-colors">
                {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </Field>
        </div>

        <div className="flex items-center justify-between gap-3 mt-8 mb-3">
          <p className="eyebrow">Plan</p>
          {plans.length > 0 && (
            <div className="inline-flex p-[3px] rounded-[10px] border border-border bg-surface" role="group" aria-label="Billing interval">
              {(['monthly', 'yearly'] as const).map(iv => (
                <button key={iv} type="button" onClick={() => setBillingInterval(iv)} aria-pressed={interval === iv}
                  className={cn(
                    'px-3 py-1 rounded-[7px] text-[12.5px] transition-colors',
                    interval === iv ? 'bg-raised text-t-primary' : 'text-t-subtle hover:text-t-primary',
                  )}>
                  {iv === 'monthly' ? 'Monthly' : 'Yearly'}
                </button>
              ))}
            </div>
          )}
        </div>
        <div role="radiogroup" aria-label="Choose your plan" className="rounded-xl border border-border bg-card/70 overflow-hidden divide-y divide-border">
          <PlanRow
            selected={form.subscription_tier === 'trial'}
            onSelect={() => set('subscription_tier', 'trial')}
            title="Free 14-day trial"
            subtitle="Full access, no credit card, pick a plan later"
          />
          {plans.map(p => (
            <PlanRow
              key={p.id}
              selected={form.subscription_tier === p.id}
              onSelect={() => set('subscription_tier', p.id)}
              title={p.name}
              meta={p.truck_range}
              subtitle={p.blurb || `${fmt(p.monthly_price)}/mo or ${fmt(p.yearly_price)}/yr`}
              price={fmt(interval === 'monthly' ? p.monthly_price : p.yearly_price)}
              unit={interval === 'monthly' ? '/mo' : '/yr'}
            />
          ))}
        </div>
        <p className="text-[12.5px] text-t-subtle mt-2.5 leading-relaxed">
          {interval === 'yearly' && plans.length > 0 && 'Yearly saves about two months. '}
          You won&apos;t be charged now. Billing starts when you activate a plan from Settings.
        </p>

        {error && <div className="mt-5"><ErrorNote>{error}</ErrorNote></div>}

        <button
          type="submit"
          disabled={loading || !form.company_name || !form.dispatch_email || !form.full_name || !form.email || !form.password}
          className={`${primaryWide} mt-6`}
        >
          {loading ? <><Spinner /> Creating account…</> : 'Create account'}
        </button>
      </form>

      <p className="text-center text-[13.5px] text-t-subtle mt-6">
        Already have an account?{' '}
        <Link href="/login" className="text-accent hover:underline">Sign in</Link>
      </p>
      <p className="text-center text-[12.5px] text-t-subtle mt-2">Free 14-day trial · No credit card required</p>

      <StoreLinks />
    </AuthShell>
  )
}
