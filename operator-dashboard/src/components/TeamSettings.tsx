'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, Copy, Loader2, Mail, Plus, RefreshCw, Trash2, Users, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { api, type InviteCreated, type StaffInvite, type StaffRole, type TeamMember } from '@/lib/api'

export const ROLE_INFO: Record<StaffRole, { label: string; desc: string }> = {
  owner:          { label: 'Owner',          desc: 'Everything, including team, billing and company settings' },
  dispatcher:     { label: 'Dispatcher',     desc: 'Loads, approvals, broker email, drivers and payroll' },
  driver_manager: { label: 'Driver manager', desc: 'Drivers, load assignment, documents and ELD sync' },
  accountant:     { label: 'Accountant',     desc: 'Settlements, deductions, IFTA and documents' },
  read_only:      { label: 'Read-only',      desc: 'Can view everything, change nothing' },
}
const ROLES = Object.keys(ROLE_INFO) as StaffRole[]

const ROLE_BADGE: Record<StaffRole, string> = {
  owner:          'bg-cyan/10 text-cyan border-cyan/30',
  dispatcher:     'bg-available/10 text-available border-available/30',
  driver_manager: 'bg-raised text-t-primary border-border',
  accountant:     'bg-raised text-t-primary border-border',
  read_only:      'bg-raised text-t-subtle border-border',
}

function fmtDate(iso: string | null): string {
  if (!iso) return '—'
  try { return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) }
  catch { return '—' }
}

function initials(name: string): string {
  return name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase() || '?'
}

function RoleBadge({ role }: { role: StaffRole }) {
  return (
    <span className={cn('text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded border whitespace-nowrap', ROLE_BADGE[role])}>
      {ROLE_INFO[role].label}
    </span>
  )
}

function Panel({ title, subtitle, action, children }: {
  title: string; subtitle?: string; action?: React.ReactNode; children: React.ReactNode
}) {
  return (
    <div className="rounded-lg border border-border bg-card shadow-sm">
      <div className="border-b border-border px-6 py-4 flex items-center justify-between gap-4">
        <div>
          <h2 className="text-[15px] font-semibold text-t-primary">{title}</h2>
          {subtitle && <p className="text-xs text-t-subtle mt-0.5">{subtitle}</p>}
        </div>
        {action}
      </div>
      <div>{children}</div>
    </div>
  )
}

const inputCls = 'w-full rounded-md border border-border bg-surface px-3 py-2 text-[13px] text-t-primary placeholder-t-subtle focus:border-cyan focus:outline-none transition-colors'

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
      const t = await api.team.get()
      setMembers(t.members); setInvites(t.invites); setMyRole(t.my_role); setError(null)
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
    if (!window.confirm(`Cancel the invite for ${inv.email}? The link will stop working.`)) return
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
    if (!window.confirm(`Remove ${m.full_name} from the team? They lose access immediately.`)) return
    run(m.user_id, async () => { await api.team.remove(m.user_id); await load() })
  }

  async function copyLink() {
    if (!lastInvite) return
    try { await navigator.clipboard.writeText(lastInvite.invite_url); setCopied(true) } catch { /* ignore */ }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-t-subtle">
        <Loader2 size={18} className="animate-spin" />
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {error && (
        <div className="flex items-start gap-2 rounded-md border border-critical/30 bg-critical/10 px-4 py-3 text-[13px] text-critical">
          <span className="flex-1">{error}</span>
          <button onClick={() => setError(null)} aria-label="Dismiss"><X size={14} /></button>
        </div>
      )}

      {lastInvite && (
        <div className="rounded-lg border border-available/30 bg-available/10 px-4 py-3 space-y-2">
          <div className="flex items-start gap-2">
            <Mail size={14} className="text-available mt-0.5 shrink-0" />
            <p className="flex-1 text-[13px] text-t-primary">
              {lastInvite.email_sent
                ? <>Invite emailed to <strong>{lastInvite.email}</strong>. The link works once and expires on {fmtDate(lastInvite.expires_at)}.</>
                : <>The invite for <strong>{lastInvite.email}</strong> was created, but the email could not be sent. Copy the link below and send it to them yourself.</>}
            </p>
            <button onClick={() => setLastInvite(null)} className="text-t-subtle hover:text-t-primary" aria-label="Dismiss"><X size={14} /></button>
          </div>
          <div className="flex items-center gap-2">
            <input readOnly value={lastInvite.invite_url} className={cn(inputCls, 'font-mono text-[11px]')} onFocus={e => e.currentTarget.select()} />
            <button onClick={copyLink}
              className="flex items-center gap-1.5 shrink-0 text-xs font-medium text-cyan border border-cyan/30 hover:bg-cyan/10 rounded-md px-3 py-2 transition-colors">
              {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? 'Copied' : 'Copy link'}
            </button>
          </div>
        </div>
      )}

      <Panel
        title="Office team"
        subtitle={`${members.length} ${members.length === 1 ? 'member' : 'members'}${invites.length ? ` · ${invites.length} pending` : ''} · Drivers are managed on the Drivers page`}
        action={isOwner ? (
          <button onClick={() => setShowForm(v => !v)}
            className="flex items-center gap-1.5 text-xs font-semibold text-accent-ink bg-cyan hover:opacity-90 transition-opacity rounded-md px-3 py-1.5 shrink-0">
            <Plus size={12} /> Invite employee
          </button>
        ) : undefined}
      >
        {isOwner && showForm && (
          <div className="px-6 py-4 bg-raised border-b border-border space-y-3">
            <p className="text-[12px] font-semibold text-t-primary">Invite an office employee</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-t-muted mb-1.5">Full name</label>
                <input className={inputCls} value={invName} onChange={e => setInvName(e.target.value)} placeholder="Maria Lopez" />
              </div>
              <div>
                <label className="block text-xs font-medium text-t-muted mb-1.5">Work email</label>
                <input className={inputCls} type="email" value={invEmail} onChange={e => setInvEmail(e.target.value)} placeholder="maria@carrier.com" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-t-muted mb-1.5">Role</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {ROLES.map(r => (
                  <button key={r} type="button" onClick={() => setInvRole(r)}
                    className={cn(
                      'text-left rounded-md border px-3 py-2 transition-colors',
                      invRole === r ? 'bg-cyan/10 border-cyan/40' : 'border-border hover:bg-surface'
                    )}>
                    <p className={cn('text-[12px] font-semibold', invRole === r ? 'text-cyan' : 'text-t-primary')}>{ROLE_INFO[r].label}</p>
                    <p className="text-[11px] text-t-subtle mt-0.5">{ROLE_INFO[r].desc}</p>
                  </button>
                ))}
              </div>
            </div>
            <p className="text-[11px] text-t-subtle">
              They get an email with a link to set their password. The link works once and expires in 7 days.
            </p>
            <div className="flex gap-2">
              <button onClick={sendInvite} disabled={busy === 'invite' || !invName.trim() || !invEmail.trim()}
                className="flex items-center gap-1.5 px-4 py-1.5 bg-cyan text-accent-ink text-xs font-semibold rounded-md hover:opacity-90 transition-opacity disabled:opacity-40">
                {busy === 'invite' && <Loader2 size={12} className="animate-spin" />} Send invite
              </button>
              <button onClick={() => setShowForm(false)}
                className="px-4 py-1.5 border border-border text-t-muted text-xs rounded-md hover:bg-surface transition-colors">
                Cancel
              </button>
            </div>
          </div>
        )}

        <div className="divide-y divide-border/50">
          {members.map(m => (
            <div key={m.user_id} className="flex items-center gap-3 px-6 py-3">
              <div className="w-8 h-8 rounded-full bg-cyan/15 border border-cyan/30 flex items-center justify-center text-[11px] font-bold text-cyan shrink-0">
                {initials(m.full_name)}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[13px] font-medium text-t-primary truncate">
                  {m.full_name}
                  {m.is_you && <span className="ml-2 text-[10px] font-semibold text-t-subtle uppercase">You</span>}
                </p>
                <p className="text-[11px] text-t-subtle truncate">
                  {m.email} · {m.last_login_at ? `Last active ${fmtDate(m.last_login_at)}` : 'Never logged in'}
                </p>
              </div>
              {isOwner && !m.is_you ? (
                <>
                  <select value={m.role} disabled={busy === m.user_id}
                    onChange={e => changeRole(m, e.target.value as StaffRole)}
                    className="rounded-md border border-border bg-surface px-2 py-1 text-[12px] text-t-primary focus:border-cyan focus:outline-none">
                    {ROLES.map(r => <option key={r} value={r}>{ROLE_INFO[r].label}</option>)}
                  </select>
                  <button onClick={() => remove(m)} disabled={busy === m.user_id} title="Remove from team"
                    className="text-t-subtle hover:text-critical transition-colors p-1 shrink-0">
                    {busy === m.user_id ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                  </button>
                </>
              ) : (
                <RoleBadge role={m.role} />
              )}
            </div>
          ))}
        </div>
      </Panel>

      {invites.length > 0 && (
        <Panel title="Pending invites" subtitle="Waiting for the employee to accept">
          <div className="divide-y divide-border/50">
            {invites.map(inv => (
              <div key={inv.id} className="flex items-center gap-3 px-6 py-3">
                <div className="w-8 h-8 rounded-full bg-raised border border-border flex items-center justify-center shrink-0">
                  <Mail size={13} className="text-t-subtle" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-medium text-t-primary truncate">{inv.full_name}</p>
                  <p className="text-[11px] text-t-subtle truncate">
                    {inv.email} · {inv.expired
                      ? <span className="text-critical">Expired {fmtDate(inv.expires_at)}</span>
                      : `Expires ${fmtDate(inv.expires_at)}`}
                  </p>
                </div>
                <RoleBadge role={inv.role} />
                {isOwner && (
                  <>
                    <button onClick={() => resend(inv.id)} disabled={busy === inv.id} title="Send a new link"
                      className="flex items-center gap-1 text-xs font-medium text-cyan border border-cyan/30 hover:bg-cyan/10 rounded-md px-2.5 py-1 transition-colors">
                      {busy === inv.id ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />} Resend
                    </button>
                    <button onClick={() => revoke(inv)} disabled={busy === inv.id} title="Cancel invite"
                      className="text-t-subtle hover:text-critical transition-colors p-1 shrink-0">
                      <X size={14} />
                    </button>
                  </>
                )}
              </div>
            ))}
          </div>
        </Panel>
      )}

      <Panel title="What each role can do">
        <div className="divide-y divide-border/50">
          {ROLES.map(r => (
            <div key={r} className="flex items-center gap-3 px-6 py-2.5">
              <div className="w-28 shrink-0"><RoleBadge role={r} /></div>
              <p className="text-[12px] text-t-muted">{ROLE_INFO[r].desc}</p>
            </div>
          ))}
        </div>
        {!isOwner && (
          <div className="flex items-center gap-2 px-6 py-3 border-t border-border text-[12px] text-t-subtle">
            <Users size={13} /> Only an owner can invite people or change roles.
          </div>
        )}
      </Panel>
    </div>
  )
}
