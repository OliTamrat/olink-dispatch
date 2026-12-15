'use client'

import { Inbox, Loader2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { cn } from '@/lib/utils'
import { tone } from '@/lib/palette'
import { api, type MailboxStatus } from '@/lib/api'
import { Row, StatusDot, btn } from '@/components/ui'
import { ListCard } from '@/components/ListKit'
import { t, dateLocale } from '@/lib/i18n'

const inputBox = 'w-full h-11 rounded-xl border border-border bg-bg/40 px-3 text-[15.5px] text-t-primary placeholder:text-subtle outline-none focus:border-accent/60 transition-colors'

function fmtWhen(iso: string | null): string {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleString(dateLocale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  } catch { return '' }
}

function Input({ id, label, hint, value, onChange, type = 'text', placeholder, autoComplete }: {
  id: string; label: string; hint?: string; value: string; onChange: (v: string) => void
  type?: string; placeholder?: string; autoComplete?: string
}) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="block text-[14px] font-medium text-t-muted">{label}</label>
      {hint && <p className="text-[13px] text-t-subtle mt-0.5 leading-snug">{hint}</p>}
      <input id={id} type={type} value={value} onChange={e => onChange(e.target.value)}
        placeholder={placeholder} autoComplete={autoComplete} className={cn(inputBox, 'mt-1.5')} />
    </div>
  )
}

/**
 * A dispatch inbox that isn't Gmail: Yahoo, iCloud, AOL, Zoho, or a company
 * address at a web host. Dispatch signs in over IMAP to read and SMTP to send,
 * and checks for new mail every few minutes.
 */
export default function OtherMailbox({ isOwner, ownerNote, version, onChange }: {
  isOwner: boolean
  ownerNote: string
  /** Bumped by the page when another mailbox card changes, so this one reloads. */
  version?: number
  /** Called after connecting or disconnecting, so the Gmail row can update. */
  onChange?: (status: MailboxStatus) => void
}) {
  const [status, setStatus] = useState<MailboxStatus | null>(null)
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading')
  const [open, setOpen] = useState(false)
  const [advanced, setAdvanced] = useState(false)
  const [address, setAddress] = useState('')
  const [password, setPassword] = useState('')
  const [imapHost, setImapHost] = useState('')
  const [smtpHost, setSmtpHost] = useState('')
  const [smtpPort, setSmtpPort] = useState<'465' | '587'>('465')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    setState('loading')
    api.mailbox.get()
      .then(s => { setStatus(s); setState('ok') })
      .catch(() => setState('error'))
  }, [])
  useEffect(() => { load() }, [load, version])

  async function connect() {
    setBusy(true); setError(null)
    try {
      const s = await api.mailbox.connectImap({
        address: address.trim(),
        password,
        ...(advanced && imapHost.trim() ? { imap_host: imapHost.trim() } : {}),
        ...(advanced && smtpHost.trim() ? { smtp_host: smtpHost.trim(), smtp_port: Number(smtpPort) } : {}),
      })
      setStatus(s); setOpen(false); setPassword('')
      onChange?.(s)
    } catch (e) {
      const msg = e instanceof Error ? e.message : ''
      // The server names what to fix (wrong password, missing server names).
      setError(msg || t('The mailbox didn’t connect. Nothing was saved.'))
      if (/server names/i.test(msg)) setAdvanced(true)
    } finally {
      setBusy(false)
      setPassword('')
    }
  }

  async function disconnect() {
    setBusy(true); setError(null)
    try {
      const s = await api.mailbox.disconnectImap()
      setStatus(s)
      onChange?.(s)
    } catch {
      setError(t('The mailbox is still connected. Try again in a moment.'))
    } finally { setBusy(false) }
  }

  const inUse = status?.provider === 'imap' && status.connected
  const available = status?.imap_available !== false

  let subtitle: string
  if (state === 'loading') subtitle = t('Checking…')
  else if (state === 'error') subtitle = t('Couldn’t check the other mailbox')
  else if (inUse && status?.problem === 'login') subtitle = t('{email} stopped accepting the password. Connect it again with a new app password.', { email: status.address ?? '' })
  else if (inUse && status?.problem === 'connect') subtitle = t('Couldn’t reach the mail server for {email} on the last check.', { email: status.address ?? '' })
  else if (inUse && status?.last_checked_at) subtitle = t('Reading {email} every few minutes · last checked {when}', { email: status.address ?? '', when: fmtWhen(status.last_checked_at) })
  else if (inUse) subtitle = t('Reading {email} every few minutes', { email: status?.address ?? '' })
  else if (!available) subtitle = t('Not available yet')
  else subtitle = t('Yahoo, iCloud, AOL, Zoho or a company address instead of Gmail')

  const dot = state !== 'ok' ? undefined
    : inUse && status?.problem ? <StatusDot color={tone.error} label={t('Needs attention')} />
    : inUse ? <StatusDot color={tone.success} label={t('Connected')} />
    : <StatusDot color={tone.muted} label={t('Not connected')} />

  return (
    <ListCard title={t('Other mailbox')} ariaLabel={t('Other mailbox')}>
      <Row
        className="min-h-[64px] md:px-5"
        leading={<span className="w-9 h-9 rounded-lg bg-raised flex items-center justify-center shrink-0"><Inbox size={16} className="text-t-muted" /></span>}
        title={inUse && status?.address ? status.address : t('Other mailbox (IMAP)')}
        subtitle={subtitle}
        trailingSub={dot}
      />

      {open && isOwner && available && (
        <form
          className="px-4 md:px-5 py-4 border-t border-border space-y-3.5"
          onSubmit={e => { e.preventDefault(); if (!busy && address && password) connect() }}
        >
          <p className="text-[14px] text-t-subtle leading-snug">
            {status?.outlook_available
              ? t('For Yahoo, iCloud and AOL, use an app password from your email account’s security settings, not your normal password. For Outlook and Hotmail, use Connect Outlook above.')
              : t('For Yahoo, iCloud and AOL, use an app password from your email account’s security settings, not your normal password. Outlook and Hotmail aren’t available yet.')}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3.5">
            <Input id="mb-address" label={t('Email address')} value={address} onChange={setAddress}
              type="email" placeholder="dispatch@yourcompany.com" autoComplete="off" />
            <Input id="mb-password" label={t('App password')} value={password} onChange={setPassword}
              type="password" autoComplete="new-password" />
          </div>
          <button type="button" onClick={() => setAdvanced(v => !v)} className="text-[14.5px] text-accent hover:underline">
            {advanced ? t('Hide server settings') : t('Enter server settings')}
          </button>
          {advanced && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3.5">
              <Input id="mb-imap" label={t('Incoming server (IMAP)')} hint={t('Port 993, SSL')}
                value={imapHost} onChange={setImapHost} placeholder="imap.yourcompany.com" autoComplete="off" />
              <div className="min-w-0">
                <Input id="mb-smtp" label={t('Outgoing server (SMTP)')} hint={t('Your email provider’s help page lists both servers')}
                  value={smtpHost} onChange={setSmtpHost} placeholder="smtp.yourcompany.com" autoComplete="off" />
                <div className="flex items-center gap-3 mt-2 text-[14px] text-t-muted">
                  <span>{t('SMTP port')}</span>
                  {(['465', '587'] as const).map(p => (
                    <label key={p} className="inline-flex items-center gap-1.5">
                      <input type="radio" name="mb-smtp-port" checked={smtpPort === p} onChange={() => setSmtpPort(p)} />
                      {p}
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}
          {error && <p role="alert" className="text-[14.5px] text-danger leading-snug">{error}</p>}
          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button type="button" className={btn.secondary} onClick={() => { setOpen(false); setError(null); setPassword('') }}>
              {t('Cancel')}
            </button>
            <button type="submit" className={btn.primary} disabled={busy || !address || !password}>
              {busy && <Loader2 size={14} className="animate-spin" />}
              {busy ? t('Checking the sign-in…') : t('Connect mailbox')}
            </button>
          </div>
        </form>
      )}

      {!open && state === 'ok' && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 md:px-5 py-3 bg-raised/30 border-t border-border">
          <div className="text-[14px] text-t-muted flex-1 min-w-[200px] leading-snug">
            {!isOwner ? ownerNote
              : error ? <span role="alert" className="text-danger">{error}</span>
              : inUse ? t('Dispatch reads and sends from this mailbox instead of Gmail. Connecting Gmail again switches back.')
              : available ? t('Dispatch checks the password with your mail server before saving it, and stores it encrypted.')
              : t('Use Connect Gmail for now.')}
          </div>
          {isOwner && (
            <div className="flex items-center gap-2 ml-auto">
              {inUse ? (<>
                {status?.problem === 'login' && (
                  <button type="button" className={btn.primary} onClick={() => { setOpen(true); setAddress(status.address ?? '') }}>
                    {t('Connect again')}
                  </button>
                )}
                <button type="button" className={btn.secondary} disabled={busy} onClick={disconnect}>
                  {busy && <Loader2 size={14} className="animate-spin" />}
                  {t('Disconnect')}
                </button>
              </>) : available && (
                <button type="button" className={btn.secondary} onClick={() => { setOpen(true); setError(null) }}>
                  {t('Use another mailbox')}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </ListCard>
  )
}
