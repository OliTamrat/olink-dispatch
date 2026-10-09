'use client'

/**
 * Subscription gate (ADR-0018), mounted once in the dashboard layout.
 *
 * - While a free trial or a plan runs with REMINDER_DAYS (2) or fewer days left,
 *   a slim banner counts down and links to Billing. Trials show it from day one
 *   so nobody is surprised by the lock.
 * - When the carrier is locked (`needs_renewal`: trial or plan ended and the
 *   account is enforced), a wall blocks the dashboard until they check out.
 *   Trial carriers pick a plan here; paying carriers renew theirs.
 *
 * Reactivation only happens through a real Stripe payment (the webhook), so
 * there is no "dismiss" and no free renew.
 */

import { t } from '@/lib/i18n'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Check, LogOut, RefreshCw } from 'lucide-react'
import { api, type Plan, type Subscription } from '@/lib/api'
import { cn } from '@/lib/utils'
import { tone, alpha } from '@/lib/palette'

const REMINDER_DAYS = 2

export default function RenewalWall() {
  const [sub, setSub] = useState<Subscription | null>(null)
  const [plans, setPlans] = useState<Plan[]>([])

  useEffect(() => {
    api.subscription.get().then(setSub).catch(() => {}) // never block the dashboard on a failed status check
    api.plans().then((r) => setPlans(r.plans)).catch(() => {})
  }, [])

  if (!sub) return null
  if (sub.needs_renewal) return <Wall sub={sub} plans={plans} />

  const trial = sub.tier === 'trial'
  const days = sub.days_remaining
  if (days == null || sub.status !== 'active') return null
  if (!trial && days > REMINDER_DAYS) return null
  return <Banner trial={trial} days={days} />
}

function daysText(days: number) {
  if (days <= 0) return t('ends today')
  if (days === 1) return t('1 day left')
  return t('{n} days left', { n: days })
}

function Banner({ trial, days }: { trial: boolean; days: number }) {
  const urgent = days <= REMINDER_DAYS
  const color = urgent ? tone.warning : tone.info
  return (
    <div
      role="status"
      className="mx-5 md:mx-8 mt-5 flex items-center gap-3 rounded-xl border px-4 py-2.5"
      style={{ borderColor: alpha(color, 0.35), background: alpha(color, 0.08) }}
    >
      <span className="w-[7px] h-[7px] rounded-full shrink-0" style={{ background: color }} />
      <p className="flex-1 min-w-0 text-[14.5px] text-t-primary">
        <span className="font-medium">{trial ? t('Free trial') : t('Your plan')}</span>
        <span className="text-t-muted"> · {daysText(days)}</span>
        {urgent && (
          <span className="hidden sm:inline text-t-muted"> · {trial ? t('pick a plan to keep everything running') : t('renew to avoid a pause')}</span>
        )}
      </p>
      <Link href="/settings?tab=billing" className="shrink-0 text-[14.5px] font-medium text-accent hover:underline">
        {trial ? t('Choose a plan ›') : t('Renew ›')}
      </Link>
    </div>
  )
}

function Wall({ sub, plans }: { sub: Subscription; plans: Plan[] }) {
  const trial = sub.tier === 'trial'
  const [interval, setInterval] = useState<'monthly' | 'yearly'>(sub.interval === 'yearly' ? 'yearly' : 'monthly')
  const [tier, setTier] = useState<string>(trial ? 'starter' : sub.tier)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const shown = trial ? plans : plans.filter((p) => p.id === sub.tier)
  const picked = plans.find((p) => p.id === tier) ?? sub.plan ?? null

  async function checkout() {
    setBusy(true)
    setError(null)
    try {
      const { url } = await api.subscription.checkout(interval, tier)
      if (url) { window.location.href = url; return }
      setError(t('Could not start checkout. Please contact support@olinkgo.us.'))
    } catch (e) {
      setError(e instanceof Error ? e.message : t('Checkout is unavailable. Please contact support@olinkgo.us.'))
    } finally {
      setBusy(false)
    }
  }

  function signOut() {
    localStorage.removeItem('olink_token')
    window.location.href = '/login'
  }

  const price = (p: Plan) => interval === 'monthly' ? p.monthly_price : Math.round(p.yearly_price / 12)

  return (
    // Deliberately not dismissible — a lapsed trial or plan must be resolved,
    // so there is no Escape handler and no closable backdrop. It still has to
    // announce itself as a dialog.
    <div role="alertdialog" aria-modal="true" aria-label={trial ? t('Free trial ended') : t('Subscription required')}
      className="fixed inset-0 z-[10001] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-bg border border-border rounded-2xl max-w-lg w-full p-6 md:p-8 shadow-2xl my-auto">
        <p className="eyebrow mb-3" style={{ color: tone.warning }}>{trial ? t('Free trial ended') : t('Subscription ended')}</p>
        <h2 className="font-display text-[32px] md:text-[36px] leading-tight text-t-primary">
          {trial ? t('Pick a plan to keep dispatching') : t('Renew to keep dispatching')}
        </h2>
        <p className="text-[15px] text-t-muted mt-2">
          {t('Your account is paused: the assistant has stopped reading broker email, and approvals, loads and payroll are read-only. Drivers can still finish the loads they are on. Nothing has been deleted.')}
        </p>

        <div className="mt-5 inline-grid grid-cols-2 p-[3px] rounded-xl bg-surface border border-border">
          {(['monthly', 'yearly'] as const).map((opt) => (
            <button key={opt} type="button" onClick={() => setInterval(opt)} aria-pressed={interval === opt}
              className={cn('px-4 py-[7px] rounded-[9px] text-[14.5px] capitalize transition-colors',
                interval === opt ? 'bg-raised text-t-primary font-medium' : 'text-t-subtle hover:text-t-primary')}>
              {opt === 'monthly' ? t('Monthly') : t('Yearly')}
            </button>
          ))}
        </div>

        {shown.length > 0 && (
          <div role="radiogroup" aria-label={t('Plan')} className="mt-4 space-y-2">
            {shown.map((p) => {
              const on = p.id === tier
              return (
                <button key={p.id} type="button" role="radio" aria-checked={on} onClick={() => setTier(p.id)}
                  className={cn('w-full flex items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors',
                    on ? 'border-accent bg-accent/[0.07]' : 'border-border hover:bg-raised')}>
                  <span className={cn('w-5 h-5 rounded-full border flex items-center justify-center shrink-0',
                    on ? 'bg-accent border-accent' : 'border-border')}>
                    {on && <Check size={12} className="text-accent-ink" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15.5px] font-medium text-t-primary">{p.name}</span>
                    <span className="block text-[13.5px] text-t-subtle truncate">{p.truck_range}</span>
                  </span>
                  <span className="text-right shrink-0">
                    <span className="font-display text-[24px] text-t-primary">${price(p)}</span>
                    <span className="text-[13px] text-t-subtle">{t('/mo')}</span>
                  </span>
                </button>
              )
            })}
          </div>
        )}
        {interval === 'yearly' && picked && (
          <p className="text-[14px] text-t-muted mt-2">{t('Billed ${price} once a year, about 2 months free.', { price: picked.yearly_price })}</p>
        )}

        {error && <p className="text-[14.5px] text-danger mt-4">{error}</p>}
        {!sub.billing_enabled && (
          <p className="text-[14.5px] text-t-muted mt-4">
            {t('Online payment is being switched on. Email support@olinkgo.us and we will activate your plan.')}
          </p>
        )}
        <button type="button" onClick={checkout} disabled={busy || !sub.billing_enabled}
          className="mt-5 w-full flex items-center justify-center gap-2 h-[46px] rounded-[11px] bg-accent text-accent-ink text-[15.5px] font-semibold transition-opacity disabled:opacity-60">
          <RefreshCw size={16} className={busy ? 'animate-spin' : ''} />
          {busy ? t('Starting checkout…') : trial ? t('Continue with {plan}', { plan: picked?.name ?? 'Starter' }) : t('Renew subscription')}
        </button>
        <div className="mt-4 flex items-center justify-between gap-3 text-[13.5px] text-t-subtle">
          <span>{t('Secure payment by Stripe')} · <a href="mailto:support@olinkgo.us" className="hover:text-t-primary">support@olinkgo.us</a></span>
          <button type="button" onClick={signOut} className="shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 hover:text-t-primary">
            <LogOut size={13} /> {t('Sign out')}
          </button>
        </div>
      </div>
    </div>
  )
}
