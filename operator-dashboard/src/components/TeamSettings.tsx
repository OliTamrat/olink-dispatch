'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, Copy, Loader2, Mail, Plus, RefreshCw, Trash2, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { tone } from '@/lib/palette'
import { api, type InviteCreated, type StaffInvite, type StaffRole, type TeamMember } from '@/lib/api'
import { SectionLabel, Panel, Row, StatusDot, Avatar, btn } from '@/components/ui'

export const ROLE_INFO: Record<StaffRole, { label: string; desc: string }> = {
  owner:          { label: 'Owner',          desc: 'Everything, including team, billing and company settings' },
  dispatcher:     { label: 'Dispatcher',     desc: 'Loads, approvals, broker email, drivers and payroll' },
  driver_manager: { label: 'Driver manager', desc: 'Drivers, load assignment, documents and ELD sync' },
  accountant:     { label: 'Accountant',     desc: 'Settlements, deductions, IFTA and documents' },
  read_only:      { label: 'Read-only',      desc: 'Can view everything, change nothing' },
}
const ROLES = Object.keys(ROLE_INFO) as StaffRole[]

const ROLE_TONE: Record<StaffRole, string> = {
  owner:          tone.accent,
  dispatcher:     tone.success,
  driver_manager: tone.info,
  accountant:     tone.warning,
  read_only:      tone.muted,
}

function fmtDate(iso: string | null): string {
  if (!iso) return '—'
  try { return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) }
  catch { return '—' }
}

function initials(name: string): string {
  return name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase() || '?'
}

function RoleDot({ role }: { role: StaffRole }) {
  return <StatusDot color={ROLE_TONE[role]} label={ROLE_INFO[role].label} />
}

const inputCls = 'w-full h-10 rounded-lg border border-border bg-bg/40 px-3 text-[14px] text-t-primary placeholder:text-t-subtle focus:border-accent/60 focus:outline-none transition-colors'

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
          <span className="flex-1 text-[13.5px] text-t-muted">{error}</span>
          <button onClick={() => setError(null)} aria-label="Dismiss" className="text-t-subtle hover:text-t-primary mt-0.5"><X size={14} /></button>
        </div>
      )}

      {lastInvite && (
        <div className="rounded-xl border border-border bg-card/70 px-4 py-3.5 mt-5 space-y-3">
          <div className="flex items-start gap-3">
            <span className="w-[7px] h-[7px] rounded-full mt-[7px] shrink-0" style={{ background: lastInvite.email_sent ? tone.success : tone.warning }} />
            <p className="flex-1 text-[13.5px] text-t-muted leading-relaxed">
              {lastInvite.email_sent
                ? <>Invite emailed to <span className="text-t-primary font-medium">{lastInvite.email}</span>. The link works once and expires on {fmtDate(lastInvite.expires_at)}.</>
                : <>The invite for <span className="text-t-primary font-medium">{lastInvite.email}</span> was created, but the email could not be sent. Copy the link below and send it to them yourself.</>}
            </p>
            <button onClick={() => setLastInvite(null)} className="text-t-subtle hover:text-t-primary mt-0.5" aria-label="Dismiss"><X size={14} /></button>
          </div>
          <div className="flex items-center gap-2 pl-[19px]">
            <input readOnly value={lastInvite.invite_url} className={cn(inputCls, 'font-mono text-[11.5px]')} onFocus={e => e.currentTarget.select()} />
            <button onClick={copyLink} className={cn(btn.secondary, 'shrink-0')}>
              {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy link'}
            </button>
          </div>
        </div>
      )}

      <SectionLabel
        action={isOwner && !showForm ? 'Invite employee' : undefined}
        onAction={() => setShowForm(true)}
      >
        Office team
      </SectionLabel>

      {isOwner && showForm && (
        <Panel className="mb-3 border-accent/40">
          <div className="px-4 pt-4 pb-1">
            <p className="text-[15px] font-medium text-t-primary">Invite an office employee</p>
            <p className="text-[12.5px] text-t-muted mt-0.5">
              They get an email with a link to set their password. The link works once and expires in 7 days.
            </p>
          </div>
          <div className="px-4 py-4 grid grid-cols-1 sm:grid-cols-2 gap-3" style={{ borderTopWidth: 0 }}>
            <div>
              <label htmlFor="inv-name" className="block text-[12.5px] text-t-muted mb-1.5">Full name</label>
              <input id="inv-name" className={inputCls} value={invName} onChange={e => setInvName(e.target.value)} placeholder="Maria Lopez" />
            </div>
            <div>
              <label htmlFor="inv-email" className="block text-[12.5px] text-t-muted mb-1.5">Work email</label>
              <input id="inv-email" className={inputCls} type="email" value={invEmail} onChange={e => setInvEmail(e.target.value)} placeholder="maria@carrier.com" />
            </div>
          </div>
          <div role="radiogroup" aria-label="Role" className="divide-y divide-border">
            {ROLES.map(r => {
              const sel = invRole === r
              return (
                <button key={r} type="button" role="radio" aria-checked={sel} onClick={() => setInvRole(r)}
                  className={cn('w-full text-left flex items-center gap-3 px-4 py-3 transition-colors', sel ? 'bg-accent/[0.07]' : 'hover:bg-raised/60')}>
                  <span className={cn('w-[18px] h-[18px] rounded-full border flex items-center justify-center shrink-0', sel ? 'border-accent' : 'border-border')}>
                    {sel && <span className="w-[9px] h-[9px] rounded-full bg-accent" />}
                  </span>
                  <span className="min-w-0">
                    <span className={cn('block text-[14px] font-medium', sel ? 'text-accent' : 'text-t-primary')}>{ROLE_INFO[r].label}</span>
                    <span className="block text-[12.5px] text-t-muted mt-0.5">{ROLE_INFO[r].desc}</span>
                  </span>
                </button>
              )
            })}
          </div>
          <div className="flex items-center justify-end gap-2 px-4 py-3 bg-raised/30">
            <button onClick={() => setShowForm(false)} className={btn.secondary}>Cancel</button>
            <button onClick={sendInvite} disabled={busy === 'invite' || !invName.trim() || !invEmail.trim()} className={btn.primary}>
              {busy === 'invite' ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Send invite
            </button>
          </div>
        </Panel>
      )}

      <Panel>
        {members.map(m => (
          <div key={m.user_id} className="flex items-center gap-3 px-4 py-3 min-h-[60px]">
            <Avatar initials={initials(m.full_name)} size={36} ring={m.role === 'owner' ? tone.accent : undefined} />
            <div className="flex-1 min-w-0">
              <p className="text-[14px] font-medium text-t-primary truncate">
                {m.full_name}
                {m.is_you && <span className="ml-2 text-[12.5px] font-normal text-t-muted">You</span>}
              </p>
              <p className="text-[12.5px] text-t-muted truncate mt-0.5">
                {m.email} · {m.last_login_at ? `Last active ${fmtDate(m.last_login_at)}` : 'Never logged in'}
              </p>
            </div>
            {isOwner && !m.is_you ? (
              <div className="flex items-center gap-1 shrink-0">
                <select value={m.role} disabled={busy === m.user_id} aria-label={`Role for ${m.full_name}`}
                  onChange={e => changeRole(m, e.target.value as StaffRole)}
                  className="h-9 rounded-lg border border-transparent bg-transparent px-2 text-[13.5px] text-t-muted hover:bg-raised/60 focus:bg-raised focus:border-accent/50 focus:outline-none cursor-pointer">
                  {ROLES.map(r => <option key={r} value={r}>{ROLE_INFO[r].label}</option>)}
                </select>
                <button onClick={() => remove(m)} disabled={busy === m.user_id} title="Remove from team" aria-label={`Remove ${m.full_name}`}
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
      <p className="text-[12.5px] text-t-muted px-1 mt-2">
        {members.length} {members.length === 1 ? 'member' : 'members'}{invites.length ? ` · ${invites.length} pending` : ''} · Drivers are managed on the Drivers page.
      </p>

      {invites.length > 0 && (<>
        <SectionLabel>Pending invites</SectionLabel>
        <Panel>
          {invites.map(inv => (
            <div key={inv.id} className="flex items-center gap-3 px-4 py-3 min-h-[60px]">
              <span className="w-9 h-9 rounded-full bg-raised flex items-center justify-center shrink-0">
                <Mail size={14} className="text-t-subtle" />
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-[14px] font-medium text-t-primary truncate">{inv.full_name}</p>
                <p className="text-[12.5px] text-t-muted truncate mt-0.5">
                  {inv.email} · {inv.expired
                    ? <span className="text-danger">Expired {fmtDate(inv.expires_at)}</span>
                    : `Expires ${fmtDate(inv.expires_at)}`}
                </p>
              </div>
              <div className="shrink-0"><RoleDot role={inv.role} /></div>
              {isOwner && (
                <div className="flex items-center gap-1 shrink-0 ml-2">
                  <button onClick={() => resend(inv.id)} disabled={busy === inv.id} title="Send a new link"
                    className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md text-[13px] text-accent hover:bg-raised transition-colors disabled:opacity-50">
                    {busy === inv.id ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Resend
                  </button>
                  <button onClick={() => revoke(inv)} disabled={busy === inv.id} title="Cancel invite" aria-label={`Cancel invite for ${inv.email}`}
                    className="p-1.5 rounded-md text-t-subtle hover:text-danger hover:bg-raised transition-colors">
                    <X size={14} />
                  </button>
                </div>
              )}
            </div>
          ))}
        </Panel>
      </>)}

      <SectionLabel>What each role can do</SectionLabel>
      <Panel>
        {ROLES.map(r => (
          <Row key={r} title={<RoleDot role={r} />} subtitle={ROLE_INFO[r].desc} />
        ))}
      </Panel>
      {!isOwner && (
        <p className="text-[12.5px] text-t-muted px-1 mt-2">Only an owner can invite people or change roles.</p>
      )}
    </div>
  )
}
