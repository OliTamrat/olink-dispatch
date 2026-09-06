'use client'

/**
 * RenewalWall — blocks the dashboard when the carrier's subscription is past due
 * (`needs_renewal`). Mounted once in the dashboard layout. Renders nothing until
 * the status loads and only if renewal is required. "Renew" opens Stripe Checkout
 * for the chosen billing interval (monthly / yearly).
 */

import { useEffect, useState } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'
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
      className="fixed inset-0 z-[10001] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-2xl max-w-md w-full p-8 text-center shadow-2xl">
        <div className="w-14 h-14 rounded-full bg-idle/15 flex items-center justify-center mx-auto mb-4">
          <AlertTriangle size={26} className="text-idle" />
        </div>
        <h2 className="text-xl font-bold text-t-primary mb-2">Your subscription has expired</h2>
        <p className="text-sm text-t-subtle mb-6">
          Your <span className="capitalize font-semibold text-t-primary">{plan?.name ?? sub.tier}</span> plan
          is past due. Renew to restore the AI dispatch pipeline, approvals, and fleet tools.
        </p>

        {/* Monthly / yearly toggle */}
        {monthly != null && (
          <div className="mb-5">
            <div className="inline-flex rounded-xl border border-border p-1 bg-bg">
              {(['monthly', 'yearly'] as const).map((opt) => (
                <button
                  key={opt}
                  onClick={() => setInterval(opt)}
                  className={`px-4 py-1.5 rounded-lg text-sm font-semibold capitalize transition-colors ${
                    interval === opt ? 'bg-ai text-white' : 'text-t-subtle hover:text-t-primary'
                  }`}
                >
                  {opt}
                </button>
              ))}
            </div>
            <div className="mt-3 text-sm text-t-primary">
              {interval === 'monthly' ? (
                <span className="font-bold text-lg">${monthly}<span className="text-t-subtle text-sm font-normal">/mo</span></span>
              ) : (
                <span className="font-bold text-lg">
                  ${yearlyMonthlyEquivalent}<span className="text-t-subtle text-sm font-normal">/mo</span>
                  <span className="text-t-subtle text-xs font-normal"> · billed ${yearly}/yr</span>
                </span>
              )}
            </div>
            {interval === 'yearly' && monthsFree != null && monthsFree > 0 && (
              <p className="text-xs text-ai font-semibold mt-1">Save ~{monthsFree} months with annual billing</p>
            )}
          </div>
        )}

        {error && <p className="text-sm text-red mb-4">{error}</p>}
        <button
          onClick={renew}
          disabled={busy}
          className="w-full flex items-center justify-center gap-2 bg-ai text-white font-semibold
                     py-3 rounded-xl transition-opacity disabled:opacity-60"
        >
          <RefreshCw size={16} className={busy ? 'animate-spin' : ''} />
          {busy ? 'Starting checkout…' : 'Renew subscription'}
        </button>
        <p className="text-[11px] text-t-subtle mt-4">Secure payment via Stripe.</p>
      </div>
    </div>
  )
}
