'use client'

/**
 * Microsoft sends the owner back here after the Outlook sign-in
 * (MICROSOFT_REDIRECT_URI). This page hands the one-time code and the signed
 * state to the API while the owner is still signed in to Dispatch, then
 * removes them from the address bar.
 */
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Loader2 } from 'lucide-react'
import { api } from '@/lib/api'
import { t } from '@/lib/i18n'
import { PageHeader, Panel, btn } from '@/components/ui'

type View =
  | { kind: 'working' }
  | { kind: 'done'; address: string }
  | { kind: 'failed'; message: string }

export default function OutlookReturnPage() {
  const [view, setView] = useState<View>({ kind: 'working' })
  const started = useRef(false)

  useEffect(() => {
    // The code works once, so never send it twice (React may run this twice).
    if (started.current) return
    started.current = true

    const params = new URLSearchParams(window.location.search)
    const code = params.get('code')
    const state = params.get('state')
    const msError = params.get('error')
    window.history.replaceState({}, '', window.location.pathname)

    if (msError) {
      setView({
        kind: 'failed',
        message: msError === 'access_denied'
          ? t('The Microsoft sign-in was cancelled. Nothing was connected.')
          : t('Microsoft didn’t finish the sign-in. Nothing was connected.'),
      })
      return
    }
    if (!code || !state) {
      setView({ kind: 'failed', message: t('This page needs the Microsoft sign-in to finish. Start again from Settings.') })
      return
    }
    api.mailbox.outlookFinish({ code, state })
      .then(s => setView({ kind: 'done', address: s.address ?? '' }))
      .catch(e => setView({
        kind: 'failed',
        message: e instanceof Error && e.message ? e.message : t('Outlook didn’t connect. Nothing was saved.'),
      }))
  }, [])

  return (
    <div className="max-w-[640px] mx-auto px-4 md:px-6 py-6 space-y-4">
      <PageHeader title={t('Connect Outlook')} />
      <Panel className="p-5 space-y-4">
        {view.kind === 'working' && (
          <p className="flex items-center gap-2 text-[15.5px] text-t-muted">
            <Loader2 size={16} className="animate-spin" />
            {t('Finishing the Microsoft sign-in…')}
          </p>
        )}
        {view.kind === 'done' && (
          <p className="text-[15.5px] text-t-primary leading-snug">
            {t('Dispatch now reads and sends broker email from {email}. It checks for new mail every few minutes.', { email: view.address })}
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
