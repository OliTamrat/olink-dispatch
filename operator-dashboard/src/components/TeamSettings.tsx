'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, Copy, Loader2, Mail, Plus, RefreshCw, Trash2, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { tone } from '@/lib/palette'
import { api, type InviteCreated, type StaffInvite, type StaffRole, type TeamMember } from '@/lib/api'
import { SectionLabel, Panel, Row, StatusDot, Avatar, btn } from '@/components/ui'
import { t, dateLocale } from '@/lib/i18n'

// English here; translated at render time (every label and desc is in settings.json).
export const ROLE_INFO: Record<StaffRole, { label: string; desc: string }> = {
  owner:          { label: 'Owner',          desc: 'Everything, including team, billing and company settings' },
  dispatcher:     { label: 'Dispatcher',     desc: 'Loads, approvals, broker email, drivers and payroll' },
  driver_manager: { label: 'Driver manager', desc: 'Drivers, load assignment, documents and ELD sync' },
  accountant:     { label: 'Accountant',     desc: 'Settlements, deductions, IFTA and documents' },
  read_only:      { label: 'Read-only',      desc: 'Can view everything, change nothing' },
}
const ROLES = Object.keys(ROLE_INFO) as StaffRole[]

const ROLE_TONE: Record<StaffRole, string> = {
  owner:          tone.info,
  dispatcher:     tone.muted,
  driver_manager: tone.muted,
  accountant:     tone.muted,
  read_only:      tone.muted,
}

function fmtDate(iso: string | null): string {
  if (!iso) return '—'
  try { return new Date(iso).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric', year: 'numeric' }) }
  catch { return '—' }
}

function initials(name: string): string {
  return name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase() || '?'
}

/** Puts the email (bold) where `{email}` sits in an already-translated sentence. */
function withEmail(text: string, email: string): React.ReactNode {
  const [before, after = ''] = text.split('{email}')
  return <>{before}<span className="text-t-primary font-medium">{email}</span>{after}</>
}

function RoleDot({ role }: { role: StaffRole }) {
  return <StatusDot color={ROLE_TONE[role]} label={t(ROLE_INFO[role].label) /* i18n-ok */} />
}

const inputCls = 'w-full h-10 rounded-lg border border-border bg-bg/40 px-3 text-[15.5px] text-t-primary placeholder:text-subtle focus:border-accent/60 focus:outline-none transition-colors'

export default function TeamSettings() {
  const [members, setMembers] = useState<TeamMember[]>([])
  const [invites, setInvites] = useState<StaffInvite[]>([])
  const [myRole,  setMyRole]  = useState<StaffRole | null>(null)
  const [loading, setLoading] = useState(true)
  const [error,   setError]   = useState<string | null>(null)
  const [busy,    setBusy]    = useState<string | null>(null)

  const [showForm, setShowForm] = useState(false)
  const [invName,  setInvName]  = useState('')
  const [invEmail, setInvEmail] = useState('')
  const [invRole,  setInvRole]  = useState<StaffRole>('dispatcher')

  // The link is only returned when an invite is created or resent — show it once.
  const [lastInvite, setLastInvite] = useState<InviteCreated | null>(null)
  const [copied, setCopied] = useState(false)

  const isOwner = myRole === 'owner'

  const load = useCallback(async () => {
    try {
      const team = await api.team.get()
      setMembers(team.members); setInvites(team.invites); setMyRole(team.my_role); setError(null)
    } catch (e) { setError((e as Error).message) }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { load() }, [load])

  async function run(key: string, fn: () => Promise<void>) {
    setBusy(key)
    try { await fn(); setError(null) }
    catch (e) { setError((e as Error).message) }
    finally { setBusy(null) }
  }

  function sendInvite() {
    if (!invName.trim() || !invEmail.trim()) return
    run('invite', async () => {
      const created = await api.team.invite({ full_name: invName.trim(), email: invEmail.trim(), role: invRole })
      setLastInvite(created); setCopied(false)
      setInvName(''); setInvEmail(''); setInvRole('dispatcher'); setShowForm(false)
      await load()
    })
  }

  function resend(id: string) {
    run(id, async () => {
      const r = await api.team.resend(id)
      setLastInvite(r); setCopied(false)
      await load()
    })
  }

  function revoke(inv: StaffInvite) {
    if (!window.confirm(t('Cancel the invite for {email}? The link will stop working.', { email: inv.email }))) return
    run(inv.id, async () => {
      await api.team.revoke(inv.id)
      if (lastInvite?.id === inv.id) setLastInvite(null)
      await load()
    })
  }

  function changeRole(m: TeamMember, role: StaffRole) {
    if (role === m.role) return
    run(m.user_id, async () => { await api.team.changeRole(m.user_id, role); await load() })
  }

  function remove(m: TeamMember) {
    if (!window.confirm(t('Remove {name} from the team? They lose access immediately.', { name: m.full_name }))) return
    run(m.user_id, async () => { await api.team.remove(m.user_id); await load() })
  }

  async function copyLink() {
    if (!lastInvite) return
    try { await navigator.clipboard.writeText(lastInvite.invite_url); setCopied(true) } catch { /* ignore */ }
  }

  if (loading) {
    return (
      <div className="mt-7">
        <Panel>
          {[0, 1, 2].map(i => (
            <div key={i} className="flex items-center gap-3 px-4 py-3.5">
              <div className="w-9 h-9 rounded-full bg-raised animate-pulse" />
              <div className="flex-1 space-y-2">
                <div className="h-3 w-40 rounded bg-raised animate-pulse" />
                <div className="h-2.5 w-56 rounded bg-raised/70 animate-pulse" />
              </div>
            </div>
          ))}
        </Panel>
      </div>
    )
  }

  return (
    <div>
      {error && (
        <div className="flex items-start gap-3 rounded-xl border border-border bg-card/70 px-4 py-3 mt-5">
          <span className="w-[7px] h-[7px] rounded-full mt-[7px] shrink-0" style={{ background: tone.error }} />
          <span className="flex-1 text-[15px] text-t-muted">{error}</span>
          <button onClick={() => setError(null)} aria-label={t('Dismiss')} className="text-t-subtle hover:text-t-primary mt-0.5"><X size={14} /></button>
        </div>
      )}

      {lastInvite && (
        <div className="rounded-xl border border-border bg-card/70 px-4 py-3.5 mt-5 space-y-3">
          <div className="flex items-start gap-3">
            <span className="w-[7px] h-[7px] rounded-full mt-[7px] shrink-0" style={{ background: lastInvite.email_sent ? tone.success : tone.warning }} />
            <p className="flex-1 text-[15px] text-t-muted leading-relaxed">
              {lastInvite.email_sent
                ? withEmail(t('Invite emailed to {email}. The link works once and expires on {date}.', { date: fmtDate(lastInvite.expires_at) }), lastInvite.email)
                : withEmail(t('The invite for {email} was created, but the email could not be sent. Copy the link below and send it to them yourself.'), lastInvite.email)}
            </p>
            <button onClick={() => setLastInvite(null)} className="text-t-subtle hover:text-t-primary mt-0.5" aria-label={t('Dismiss')}><X size={14} /></button>
          </div>
          <div className="flex items-center gap-2 pl-[19px]">
            <input readOnly value={lastInvite.invite_url} className={cn(inputCls, 'font-mono text-[13px]')} onFocus={e => e.currentTarget.select()} />
            <button onClick={copyLink} className={cn(btn.secondary, 'shrink-0')}>
              {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? t('Copied') : t('Copy link')}
            </button>
          </div>
        </div>
      )}

      <SectionLabel
        action={isOwner && !showForm ? t('Invite employee') : undefined}
        onAction={() => setShowForm(true)}
      >
        {t('Office team')}
      </SectionLabel>

      {isOwner && showForm && (
        <Panel className="mb-3 border-accent/40">
          <div className="px-4 pt-4 pb-1">
            <p className="text-[16.5px] font-medium text-t-primary">{t('Invite an office employee')}</p>
            <p className="text-[14px] text-t-muted mt-0.5">
              {t('They get an email with a link to set their password. The link works once and expires in 7 days.')}
            </p>
          </div>
          <div className="px-4 py-4 grid grid-cols-1 sm:grid-cols-2 gap-3" style={{ borderTopWidth: 0 }}>
            <div>
              <label htmlFor="inv-name" className="block text-[14px] text-t-muted mb-1.5">{t('Full name')}</label>
              <input id="inv-name" className={inputCls} value={invName} onChange={e => setInvName(e.target.value)} placeholder={t('Maria Lopez')} />
            </div>
            <div>
              <label htmlFor="inv-email" className="block text-[14px] text-t-muted mb-1.5">{t('Work email')}</label>
              <input id="inv-email" className={inputCls} type="email" value={invEmail} onChange={e => setInvEmail(e.target.value)} placeholder="maria@carrier.com" />
            </div>
          </div>
          <div role="radiogroup" aria-label={t('Role')} className="divide-y divide-border">
            {ROLES.map(r => {
              const sel = invRole === r
              return (
                <button key={r} type="button" role="radio" aria-checked={sel} onClick={() => setInvRole(r)}
                  className={cn('w-full text-left flex items-center gap-3 px-4 py-3 transition-colors', sel ? 'bg-accent/[0.07]' : 'hover:bg-raised/60')}>
                  <span className={cn('w-[18px] h-[18px] rounded-full border flex items-center justify-center shrink-0', sel ? 'border-accent' : 'border-border')}>
                    {sel && <span className="w-[9px] h-[9px] rounded-full bg-accent" />}
                  </span>
                  <span className="min-w-0">
                    <span className={cn('block text-[15.5px] font-medium', sel ? 'text-accent' : 'text-t-primary')}>{t(ROLE_INFO[r].label) /* i18n-ok */}</span>
                    <span className="block text-[14px] text-t-muted mt-0.5">{t(ROLE_INFO[r].desc) /* i18n-ok */}</span>
                  </span>
                </button>
              )
            })}
          </div>
          <div className="flex items-center justify-end gap-2 px-4 py-3 bg-raised/30">
            <button onClick={() => setShowForm(false)} className={btn.secondary}>{t('Cancel')}</button>
            <button onClick={sendInvite} disabled={busy === 'invite' || !invName.trim() || !invEmail.trim()} className={btn.primary}>
              {busy === 'invite' ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} {t('Send invite')}
            </button>
          </div>
        </Panel>
      )}

      <Panel>
        {members.map(m => (
          <div key={m.user_id} className="flex items-center gap-3 px-4 py-3 min-h-[60px]">
            <Avatar initials={initials(m.full_name)} size={36} ring={m.role === 'owner' ? tone.accent : undefined} />
            <div className="flex-1 min-w-0">
              <p className="text-[15.5px] font-medium text-t-primary truncate">
                {m.full_name}
                {m.is_you && <span className="ml-2 text-[14px] font-normal text-t-muted">{t('You')}</span>}
              </p>
              <p className="text-[14px] text-t-muted truncate mt-0.5">
                {m.email} · {m.last_login_at ? t('Last active {date}', { date: fmtDate(m.last_login_at) }) : t('Never logged in')}
              </p>
            </div>
            {isOwner && !m.is_you ? (
              <div className="flex items-center gap-1 shrink-0">
                <select value={m.role} disabled={busy === m.user_id} aria-label={t('Role for {name}', { name: m.full_name })}
                  onChange={e => changeRole(m, e.target.value as StaffRole)}
                  className="h-9 rounded-lg border border-transparent bg-transparent px-2 text-[15px] text-t-muted hover:bg-raised/60 focus:bg-raised focus:border-accent/50 focus:outline-none cursor-pointer">
                  {ROLES.map(r => <option key={r} value={r}>{t(ROLE_INFO[r].label) /* i18n-ok */}</option>)}
                </select>
                <button onClick={() => remove(m)} disabled={busy === m.user_id} title={t('Remove from team')} aria-label={t('Remove {name}', { name: m.full_name })}
                  className="p-1.5 rounded-md text-t-subtle hover:text-danger hover:bg-raised transition-colors">
                  {busy === m.user_id ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                </button>
              </div>
            ) : (
              <div className="shrink-0"><RoleDot role={m.role} /></div>
            )}
          </div>
        ))}
      </Panel>
      <p className="text-[14px] text-t-muted px-1 mt-2">
        {members.length === 1 ? t('1 member') : t('{n} members', { n: members.length })}
        {invites.length ? ` · ${t('{n} pending', { n: invites.length })}` : ''}
        {' · '}{t('Drivers are managed on the Drivers page.')}
      </p>

      {invites.length > 0 && (<>
        <SectionLabel>{t('Pending invites')}</SectionLabel>
        <Panel>
          {invites.map(inv => (
            <div key={inv.id} className="flex items-center gap-3 px-4 py-3 min-h-[60px]">
              <span className="w-9 h-9 rounded-full bg-raised flex items-center justify-center shrink-0">
                <Mail size={14} className="text-t-subtle" />
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-[15.5px] font-medium text-t-primary truncate">{inv.full_name}</p>
                <p className="text-[14px] text-t-muted truncate mt-0.5">
                  {inv.email} · {inv.expired
                    ? <span className="text-danger">{t('Expired {date}', { date: fmtDate(inv.expires_at) })}</span>
                    : t('Expires {date}', { date: fmtDate(inv.expires_at) })}
                </p>
              </div>
              <div className="shrink-0"><RoleDot role={inv.role} /></div>
              {isOwner && (
                <div className="flex items-center gap-1 shrink-0 ml-2">
                  <button onClick={() => resend(inv.id)} disabled={busy === inv.id} title={t('Send a new link')}
                    className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md text-[14.5px] text-accent hover:bg-raised transition-colors disabled:opacity-50">
                    {busy === inv.id ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} {t('Resend')}
                  </button>
                  <button onClick={() => revoke(inv)} disabled={busy === inv.id} title={t('Cancel invite')} aria-label={t('Cancel invite for {email}', { email: inv.email })}
                    className="p-1.5 rounded-md text-t-subtle hover:text-danger hover:bg-raised transition-colors">
                    <X size={14} />
                  </button>
                </div>
              )}
            </div>
          ))}
        </Panel>
      </>)}

      <SectionLabel>{t('What each role can do')}</SectionLabel>
      <Panel>
        {ROLES.map(r => (
          <Row key={r} title={<RoleDot role={r} />} subtitle={t(ROLE_INFO[r].desc) /* i18n-ok */} />
        ))}
      </Panel>
      {!isOwner && (
        <p className="text-[14px] text-t-muted px-1 mt-2">{t('Only an owner can invite people or change roles.')}</p>
      )}
    </div>
  )
}
