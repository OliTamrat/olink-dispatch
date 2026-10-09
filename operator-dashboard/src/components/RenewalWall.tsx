'use client'

/**
 * RenewalWall — blocks the dashboard when the carrier's subscription is past due
 * (`needs_renewal`). Mounted once in the dashboard layout. Renders nothing until
 * the status loads and only if renewal is required. "Renew" opens Stripe Checkout
 * for the chosen billing interval (monthly / yearly).
 */

import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { api, type Subscription } from '@/lib/api'

export default function RenewalWall() {
  const [sub, setSub] = useState<Subscription | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [interval, setInterval] = useState<'monthly' | 'yearly'>('monthly')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api.subscription.get()
      .then((s) => { setSub(s); if (s.interval === 'yearly') setInterval('yearly') })
      .catch(() => {})       // never block the dashboard on a failed status check
      .finally(() => setLoading(false))
  }, [])

  if (loading || !sub || !sub.needs_renewal) return null

  const plan = sub.plan
  const monthly = plan?.monthly_price ?? null
  const yearly = plan?.yearly_price ?? null
  const yearlyMonthlyEquivalent = yearly != null ? Math.round(yearly / 12) : null
  const monthsFree = monthly != null && yearly != null
    ? Math.max(0, Math.round((monthly * 12 - yearly) / monthly))
    : null

  async function renew() {
    setBusy(true)
    setError(null)
    try {
      const { url } = await api.subscription.checkout(interval)
      if (url) { window.location.href = url; return }
      setError('Could not start checkout. Please contact support.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Checkout unavailable. Please contact support.')
    } finally {
      setBusy(false)
    }
  }

  return (
    // Deliberately not dismissible — a lapsed subscription must be resolved,
    // so there is no Escape handler and no closable backdrop. It still has to
    // announce itself as a dialog.
    <div role="alertdialog" aria-modal="true" aria-label="Subscription required"
      className="fixed inset-0 z-[10001] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-bg border border-border rounded-2xl max-w-md w-full p-8 text-center shadow-2xl">
        <p className="eyebrow mb-3 !text-warning">Subscription past due</p>
        <h2 className="font-display text-[34px] leading-tight text-t-primary mb-2">Renew to keep dispatching</h2>
        <p className="text-sm text-t-subtle mb-6">
          Your <span className="capitalize font-medium text-t-primary">{plan?.name ?? sub.tier}</span> plan
          is past due. Renew to restore the AI dispatch pipeline, approvals, and fleet tools.
        </p>

        {/* Monthly / yearly toggle */}
        {monthly != null && (
          <div className="mb-5">
            <div className="inline-flex rounded-xl border border-border p-1 bg-card">
              {(['monthly', 'yearly'] as const).map((opt) => (
                <button
                  key={opt}
                  onClick={() => setInterval(opt)}
                  className={`px-4 py-1.5 rounded-lg text-sm font-medium capitalize transition-colors ${
                    interval === opt ? 'bg-raised text-t-primary' : 'text-t-subtle hover:text-t-primary'
                  }`}
                >
                  {opt}
                </button>
              ))}
            </div>
            <div className="mt-3 text-sm text-t-primary">
              {interval === 'monthly' ? (
                <span className="font-display text-[34px]">${monthly}<span className="text-t-subtle text-sm font-normal">/mo</span></span>
              ) : (
                <span className="font-display text-[34px]">
                  ${yearlyMonthlyEquivalent}<span className="text-t-subtle text-sm font-normal">/mo</span>
                  <span className="text-t-subtle text-xs font-normal"> · billed ${yearly}/yr</span>
                </span>
              )}
            </div>
            {interval === 'yearly' && monthsFree != null && monthsFree > 0 && (
              <p className="text-[14.5px] text-accent mt-1">Save about {monthsFree} months with annual billing</p>
            )}
          </div>
        )}

        {error && <p className="text-sm text-danger mb-4">{error}</p>}
        <button
          onClick={renew}
          disabled={busy}
          className="w-full flex items-center justify-center gap-2 bg-accent text-accent-ink font-semibold
                     py-3 rounded-xl transition-opacity disabled:opacity-60"
        >
          <RefreshCw size={16} className={busy ? 'animate-spin' : ''} />
          {busy ? 'Starting checkout…' : 'Renew subscription'}
        </button>
        <p className="text-[12.5px] text-t-subtle mt-4">Secure payment via Stripe.</p>
      </div>
    </div>
  )
}
