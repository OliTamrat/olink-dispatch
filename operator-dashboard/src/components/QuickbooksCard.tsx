'use client'

import { BookOpen, Loader2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { tone } from '@/lib/palette'
import { api, type AccountingStatus } from '@/lib/api'
import { Row, StatusDot, btn } from '@/components/ui'
import { ListCard } from '@/components/ListKit'
import { t, dateLocale } from '@/lib/i18n'

function fmtWhen(iso: string | null): string {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleString(dateLocale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  } catch { return '' }
}

/**
 * QuickBooks Online for the carrier's books. An owner or accountant signs in
 * with Intuit; invoices then go to QuickBooks from the invoice itself, and
 * payments seen in QuickBooks mark invoices paid here (checked about hourly). /settings/quickbooks
 * finishes the sign-in.
 */
export default function QuickbooksCard({ canConnect }: { canConnect: boolean }) {
  const [status, setStatus] = useState<AccountingStatus | null>(null)
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [otherSite, setOtherSite] = useState<string | null>(null)

  const load = useCallback(() => {
    setState('loading')
    api.accounting.get()
      .then(s => { setStatus(s); setState('ok') })
      .catch(() => setState('error'))
  }, [])
  useEffect(() => { load() }, [load])

  async function start() {
    setBusy(true); setError(null); setOtherSite(null)
    try {
      const { url, return_to } = await api.accounting.quickbooksStart()
      // Intuit sends you back to one fixed site, where the Dispatch sign-in has to be.
      const back = new URL(return_to).origin
      if (back !== window.location.origin) {
        setOtherSite(back)
        setBusy(false)
        return
      }
      window.location.href = url
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t('Couldn’t start the QuickBooks sign-in. Try again in a moment.'))
      setBusy(false)
    }
  }

  async function disconnect() {
    setBusy(true); setError(null)
    try {
      setStatus(await api.accounting.disconnect())
    } catch {
      setError(t('QuickBooks is still connected. Try again in a moment.'))
    } finally { setBusy(false) }
  }

  const connected = status?.connected === true
  const available = status?.available === true

  let subtitle: string
  if (state === 'loading') subtitle = t('Checking…')
  else if (state === 'error') subtitle = t('Couldn’t check the QuickBooks connection')
  else if (connected && status?.problem === 'login') subtitle = t('QuickBooks signed Dispatch out. Connect it again.')
  else if (connected && status?.problem === 'sync') subtitle = t('QuickBooks didn’t take the last change. Open the invoice to see why.')
  else if (connected && status?.last_sync_at) subtitle = t('Connected · last sent {when}', { when: fmtWhen(status.last_sync_at) })
  else if (connected) subtitle = t('Connected')
  else if (!available) subtitle = t('Not available yet')
  else subtitle = t('Send invoices and payments to your books')

  const dot = state !== 'ok' ? undefined
    : connected && status?.problem ? <StatusDot color={tone.error} label={t('Needs attention')} />
    : connected ? <StatusDot color={tone.success} label={t('Connected')} />
    : <StatusDot color={tone.muted} label={t('Not connected')} />

  return (
    <ListCard title={t('Accounting')} ariaLabel={t('QuickBooks Online')}>
      <Row
        className="min-h-[64px] md:px-5"
        leading={<span className="w-9 h-9 rounded-lg bg-raised flex items-center justify-center shrink-0"><BookOpen size={16} className="text-t-muted" /></span>}
        title={connected && status?.company_name ? status.company_name : t('QuickBooks Online')}
        subtitle={subtitle}
        trailingSub={dot}
      />
      {state === 'ok' && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 md:px-5 py-3 bg-raised/30 border-t border-border">
          <div className="text-[14px] text-t-muted flex-1 min-w-[200px] leading-snug">
            {!canConnect ? t('Only an owner or accountant can change this.')
              : error ? <span role="alert" className="text-danger">{error}</span>
              : otherSite ? (
                <span role="alert">
                  {t('Intuit sends you back to {site}. Sign in to Dispatch there and connect QuickBooks from Settings.', { site: otherSite.replace(/^https?:\/\//, '') })}{' '}
                  <a className="text-accent hover:underline" href={`${otherSite}/settings?tab=connections`}>{t('Open Settings there')}</a>
                </span>
              )
              : connected && status?.sandbox ? t('This is a QuickBooks test company, not your real books.')
              : connected ? t('Send an invoice to QuickBooks from the invoice. About every hour, Dispatch marks invoices paid here once they are paid in QuickBooks.')
              : available ? t('You sign in on Intuit’s own page. Dispatch never sees your password.')
              : t('QuickBooks Online isn’t switched on for Dispatch yet.')}
          </div>
          {canConnect && (
            <div className="flex items-center gap-2 ml-auto">
              {connected ? (<>
                {status?.problem === 'login' && available && (
                  <button type="button" className={btn.primary} disabled={busy} onClick={start}>
                    {t('Connect again')}
                  </button>
                )}
                <button type="button" className={btn.secondary} disabled={busy} onClick={disconnect}>
                  {busy && <Loader2 size={14} className="animate-spin" />}
                  {t('Disconnect')}
                </button>
              </>) : available && (
                <button type="button" className={btn.secondary} disabled={busy} onClick={start}>
                  {busy && <Loader2 size={14} className="animate-spin" />}
                  {t('Connect QuickBooks')}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </ListCard>
  )
}
