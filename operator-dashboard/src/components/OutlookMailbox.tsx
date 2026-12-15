'use client'

import { Loader2, Mail } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { tone } from '@/lib/palette'
import { api, type MailboxStatus } from '@/lib/api'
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
 * Outlook, Hotmail or Microsoft 365 as the dispatch inbox. The owner signs in
 * with Microsoft; Dispatch keeps only an encrypted sign-in token and checks
 * for new mail every few minutes. /settings/outlook finishes the sign-in.
 */
export default function OutlookMailbox({ isOwner, ownerNote, version, onChange }: {
  isOwner: boolean
  ownerNote: string
  /** Bumped by the page when another mailbox card changes, so this one reloads. */
  version?: number
  onChange?: (status: MailboxStatus) => void
}) {
  const [status, setStatus] = useState<MailboxStatus | null>(null)
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [otherSite, setOtherSite] = useState<string | null>(null)

  const load = useCallback(() => {
    setState('loading')
    api.mailbox.get()
      .then(s => { setStatus(s); setState('ok') })
      .catch(() => setState('error'))
  }, [])
  useEffect(() => { load() }, [load, version])

  async function start() {
    setBusy(true); setError(null); setOtherSite(null)
    try {
      const { url, return_to } = await api.mailbox.outlookStart()
      // Microsoft sends the owner back to one fixed site. Finishing needs the
      // Dispatch sign-in on that same site.
      const back = new URL(return_to).origin
      if (back !== window.location.origin) {
        setOtherSite(back)
        setBusy(false)
        return
      }
      window.location.href = url
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t('Couldn’t start the Microsoft sign-in. Try again in a moment.'))
      setBusy(false)
    }
  }

  async function disconnect() {
    setBusy(true); setError(null)
    try {
      const s = await api.mailbox.disconnectOutlook()
      setStatus(s)
      onChange?.(s)
    } catch {
      setError(t('The mailbox is still connected. Try again in a moment.'))
    } finally { setBusy(false) }
  }

  const inUse = status?.provider === 'outlook' && status.connected
  const available = status?.outlook_available === true

  let subtitle: string
  if (state === 'loading') subtitle = t('Checking…')
  else if (state === 'error') subtitle = t('Couldn’t check the Outlook connection')
  else if (inUse && status?.problem === 'login') subtitle = t('Microsoft signed Dispatch out of {email}. Connect it again.', { email: status.address ?? '' })
  else if (inUse && status?.problem === 'connect') subtitle = t('Couldn’t reach Microsoft for {email} on the last check.', { email: status.address ?? '' })
  else if (inUse && status?.last_checked_at) subtitle = t('Reading {email} every few minutes · last checked {when}', { email: status.address ?? '', when: fmtWhen(status.last_checked_at) })
  else if (inUse) subtitle = t('Reading {email} every few minutes', { email: status?.address ?? '' })
  else if (!available) subtitle = t('Not available yet')
  else subtitle = t('Outlook, Hotmail or Microsoft 365 instead of Gmail')

  const dot = state !== 'ok' ? undefined
    : inUse && status?.problem ? <StatusDot color={tone.error} label={t('Needs attention')} />
    : inUse ? <StatusDot color={tone.success} label={t('Connected')} />
    : <StatusDot color={tone.muted} label={t('Not connected')} />

  return (
    <ListCard title={t('Outlook')} ariaLabel={t('Outlook')}>
      <Row
        className="min-h-[64px] md:px-5"
        leading={<span className="w-9 h-9 rounded-lg bg-raised flex items-center justify-center shrink-0"><Mail size={16} className="text-t-muted" /></span>}
        title={inUse && status?.address ? status.address : t('Outlook or Microsoft 365')}
        subtitle={subtitle}
        trailingSub={dot}
      />
      {state === 'ok' && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 md:px-5 py-3 bg-raised/30 border-t border-border">
          <div className="text-[14px] text-t-muted flex-1 min-w-[200px] leading-snug">
            {!isOwner ? ownerNote
              : error ? <span role="alert" className="text-danger">{error}</span>
              : otherSite ? (
                <span role="alert">
                  {t('Microsoft sends you back to {site}. Sign in to Dispatch there and connect Outlook from Settings.', { site: otherSite.replace(/^https?:\/\//, '') })}{' '}
                  <a className="text-accent hover:underline" href={`${otherSite}/settings?tab=connections`}>{t('Open Settings there')}</a>
                </span>
              )
              : inUse ? t('Dispatch reads and sends from this mailbox instead of Gmail. Connecting Gmail again switches back.')
              : available ? t('You sign in on Microsoft’s own page. Dispatch never sees your password.')
              : t('Use Connect Gmail for now.')}
          </div>
          {isOwner && (
            <div className="flex items-center gap-2 ml-auto">
              {inUse ? (<>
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
                  {t('Connect Outlook')}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </ListCard>
  )
}
