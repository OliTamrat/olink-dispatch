'use client'

/**
 * Intuit sends the owner or accountant back here after the QuickBooks sign-in
 * (QUICKBOOKS_REDIRECT_URI). This page hands the one-time code, the signed
 * state and the company id to the API while they are still signed in to
 * Dispatch, then removes them from the address bar.
 */
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Loader2 } from 'lucide-react'
import { api } from '@/lib/api'
import { t } from '@/lib/i18n'
import { PageHeader, Panel, btn } from '@/components/ui'

type View =
  | { kind: 'working' }
  | { kind: 'done'; company: string }
  | { kind: 'failed'; message: string }

export default function QuickbooksReturnPage() {
  const [view, setView] = useState<View>({ kind: 'working' })
  const started = useRef(false)

  useEffect(() => {
    // The code works once, so never send it twice (React may run this twice).
    if (started.current) return
    started.current = true

    const params = new URLSearchParams(window.location.search)
    const code = params.get('code')
    const state = params.get('state')
    const realmId = params.get('realmId')
    const qbError = params.get('error')
    window.history.replaceState({}, '', window.location.pathname)

    if (qbError) {
      setView({
        kind: 'failed',
        message: qbError === 'access_denied'
          ? t('The QuickBooks sign-in was cancelled. Nothing was connected.')
          : t('Intuit didn’t finish the sign-in. Nothing was connected.'),
      })
      return
    }
    if (!code || !state || !realmId) {
      setView({ kind: 'failed', message: t('This page needs the QuickBooks sign-in to finish. Start again from Settings.') })
      return
    }
    api.accounting.quickbooksFinish({ code, state, realm_id: realmId })
      .then(s => setView({ kind: 'done', company: s.company_name ?? '' }))
      .catch(e => setView({
        kind: 'failed',
        message: e instanceof Error && e.message ? e.message : t('QuickBooks didn’t connect. Nothing was saved.'),
      }))
  }, [])

  return (
    <div className="max-w-[640px] mx-auto px-4 md:px-6 py-6 space-y-4">
      <PageHeader title={t('Connect QuickBooks')} />
      <Panel className="p-5 space-y-4">
        {view.kind === 'working' && (
          <p className="flex items-center gap-2 text-[15.5px] text-t-muted">
            <Loader2 size={16} className="animate-spin" />
            {t('Finishing the QuickBooks sign-in…')}
          </p>
        )}
        {view.kind === 'done' && (
          <p className="text-[15.5px] text-t-primary leading-snug">
            {view.company
              ? t('QuickBooks is connected to {company}. Send invoices from each invoice’s page.', { company: view.company })
              : t('QuickBooks is connected. Send invoices from each invoice’s page.')}
          </p>
        )}
        {view.kind === 'failed' && (
          <p role="alert" className="text-[15.5px] text-danger leading-snug">{view.message}</p>
        )}
        {view.kind !== 'working' && (
          <div className="flex justify-end">
            <Link href="/settings?tab=connections" className={btn.primary}>{t('Back to Settings')}</Link>
          </div>
        )}
      </Panel>
    </div>
  )
}
