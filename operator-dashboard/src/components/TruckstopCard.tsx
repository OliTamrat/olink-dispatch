'use client'

import { Truck, Loader2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { cn } from '@/lib/utils'
import { tone } from '@/lib/palette'
import { api, type LoadBoardsStatus } from '@/lib/api'
import { Row, StatusDot, btn } from '@/components/ui'
import { ListCard } from '@/components/ListKit'
import { t } from '@/lib/i18n'

const inputBox = 'w-full h-11 rounded-xl border border-border bg-bg/40 px-3 text-[15.5px] text-t-primary placeholder:text-subtle outline-none focus:border-accent/60 transition-colors'

function Input({ id, label, hint, value, onChange, type = 'text', autoComplete }: {
  id: string; label: string; hint?: string; value: string; onChange: (v: string) => void
  type?: string; autoComplete?: string
}) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="block text-[14px] font-medium text-t-muted">{label}</label>
      {hint && <p className="text-[13px] text-t-subtle mt-0.5 leading-snug">{hint}</p>}
      <input id={id} type={type} value={value} onChange={e => onChange(e.target.value)}
        autoComplete={autoComplete} className={cn(inputBox, 'mt-1.5')} />
    </div>
  )
}

/**
 * The carrier's own Truckstop login, so Find loads can search Truckstop.
 * Saved encrypted; the password is never shown again. Find loads uses it only
 * once Dispatch's Truckstop switch is on.
 */
export default function TruckstopCard({ isOwner, ownerNote }: { isOwner: boolean; ownerNote: string }) {
  const [status, setStatus] = useState<LoadBoardsStatus | null>(null)
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading')
  const [open, setOpen] = useState(false)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [integrationId, setIntegrationId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    setState('loading')
    api.loadboards.get()
      .then(s => { setStatus(s); setState('ok') })
      .catch(() => setState('error'))
  }, [])
  useEffect(() => { load() }, [load])

  const ts = status?.truckstop
  const saved = !!ts?.saved
  const enabled = !!ts?.enabled
  const available = ts?.available !== false
  const needId = ts?.integration_id_needed !== false

  async function save() {
    setBusy(true); setError(null)
    try {
      const s = await api.loadboards.saveTruckstop({
        username: username.trim(),
        password,
        ...(integrationId.trim() ? { integration_id: integrationId.trim() } : {}),
      })
      setStatus(s); setOpen(false)
    } catch (e) {
      const msg = e instanceof Error ? e.message : ''
      setError(msg || t('The Truckstop login wasn’t saved.'))
    } finally {
      setBusy(false)
      setPassword('')
    }
  }

  async function remove() {
    setBusy(true); setError(null)
    try {
      setStatus(await api.loadboards.clearTruckstop())
    } catch {
      setError(t('The Truckstop login is still saved. Try again in a moment.'))
    } finally { setBusy(false) }
  }

  let subtitle: string
  if (state === 'loading') subtitle = t('Checking…')
  else if (state === 'error') subtitle = t('Couldn’t check Truckstop')
  else if (saved && !enabled) subtitle = t('Login saved for {user}. Truckstop search isn’t switched on in Dispatch yet.', { user: ts?.username ?? '' })
  else if (!enabled) subtitle = t('Truckstop search isn’t switched on in Dispatch yet.')
  else if (saved) subtitle = t('Find loads searches Truckstop with the login for {user}', { user: ts?.username ?? '' })
  else subtitle = t('Add the carrier’s own Truckstop login so Find loads can search Truckstop')

  const dot = state !== 'ok' ? undefined
    : saved && enabled ? <StatusDot color={tone.success} label={t('Connected')} />
    : <StatusDot color={tone.muted} label={t('Not connected')} />

  return (
    <ListCard title={t('Truckstop load board')} ariaLabel={t('Truckstop load board')}>
      <Row
        className="min-h-[64px] md:px-5"
        leading={<span className="w-9 h-9 rounded-lg bg-raised flex items-center justify-center shrink-0"><Truck size={16} className="text-t-muted" /></span>}
        title={t('Truckstop')}
        subtitle={subtitle}
        trailingSub={dot}
      />

      {open && isOwner && available && (
        <form
          className="px-4 md:px-5 py-4 border-t border-border space-y-3.5"
          onSubmit={e => { e.preventDefault(); if (!busy && username && password) save() }}
        >
          <p className="text-[14px] text-t-subtle leading-snug">
            {t('Use the carrier’s own Truckstop login. Dispatch stores it encrypted and never shows the password again.')}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3.5">
            <Input id="ts-username" label={t('Truckstop user name')} value={username} onChange={setUsername} autoComplete="off" />
            <Input id="ts-password" label={t('Truckstop password')} value={password} onChange={setPassword}
              type="password" autoComplete="new-password" />
            <Input id="ts-integration" label={t('Integration ID')}
              hint={needId ? t('The number Truckstop gave you for this connection') : t('Leave empty to use the one Olink set up')}
              value={integrationId} onChange={setIntegrationId} autoComplete="off" />
          </div>
          {error && <p role="alert" className="text-[14.5px] text-danger leading-snug">{error}</p>}
          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button type="button" className={btn.secondary} onClick={() => { setOpen(false); setError(null); setPassword('') }}>
              {t('Cancel')}
            </button>
            <button type="submit" className={btn.primary} disabled={busy || !username || !password || (needId && !integrationId.trim())}>
              {busy && <Loader2 size={14} className="animate-spin" />}
              {t('Save login')}
            </button>
          </div>
        </form>
      )}

      {!open && state === 'ok' && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 md:px-5 py-3 bg-raised/30 border-t border-border">
          <div className="text-[14px] text-t-muted flex-1 min-w-[200px] leading-snug">
            {!isOwner ? ownerNote
              : error ? <span role="alert" className="text-danger">{error}</span>
              : available ? t('Saving the login doesn’t contact Truckstop. Find loads uses it when it searches.')
              : t('Not available yet')}
          </div>
          {isOwner && (
            <div className="flex items-center gap-2 ml-auto">
              {saved && (
                <button type="button" className={btn.secondary} disabled={busy} onClick={remove}>
                  {busy && <Loader2 size={14} className="animate-spin" />}
                  {t('Remove login')}
                </button>
              )}
              {available && (
                <button type="button" className={btn.secondary} onClick={() => { setOpen(true); setError(null); setUsername(ts?.username ?? '') }}>
                  {saved ? t('Change login') : t('Add Truckstop login')}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </ListCard>
  )
}
