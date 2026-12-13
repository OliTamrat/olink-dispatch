'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, Copy, Loader2, Mail, Plus, RefreshCw, Trash2, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { tone } from '@/lib/palette'
import { api, type InviteCreated, type StaffInvite, type StaffRole, type TeamMember } from '@/lib/api'
import { Row, StatusDot, Avatar, btn } from '@/components/ui'
import { ListCard, Toolbar, GroupHeader, EmptyState, ErrorBanner, SkeletonRows, matches } from '@/components/ListKit'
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

const inputCls = 'w-full h-11 rounded-xl border border-border bg-bg/40 px-3 text-[15.5px] text-t-primary placeholder:text-subtle focus:border-accent/60 focus:outline-none transition-colors'

/** Past this many people the team list gets search, a role filter, a sort and role groups. */
const LONG_LIST = 8

type TeamSort = 'role' | 'name' | 'active'

export default function TeamSettings() {
  const [members, setMembers] = useState<TeamMember[]>([])
  const [invites, setInvites] = useState<StaffInvite[]>([])
  const [myRole,  setMyRole]  = useState<StaffRole | null>(null)
  const [loading, setLoading] = useState(true)
  const [loaded,  setLoaded]  = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [error,   setError]   = useState<string | null>(null)
  const [busy,    setBusy]    = useState<string | null>(null)

  const [showForm, setShowForm] = useState(false)
  const [invName,  setInvName]  = useState('')
  const [invEmail, setInvEmail] = useState('')
  const [invRole,  setInvRole]  = useState<StaffRole>('dispatcher')

  // Only used once the team is long enough to need them.
  const [search,     setSearch]     = useState('')
  const [roleFilter, setRoleFilter] = useState('')
  const [sort,       setSort]       = useState<TeamSort>('role')

  // The link is only returned when an invite is created or resent — show it once.
  const [lastInvite, setLastInvite] = useState<InviteCreated | null>(null)
  const [copied, setCopied] = useState(false)

  const isOwner = myRole === 'owner'

  const load = useCallback(async () => {
    try {
      const team = await api.team.get()
      setMembers(team.members); setInvites(team.invites); setMyRole(team.my_role)
      setLoaded(true); setLoadFailed(false)
    } catch {
      // A refresh that fails keeps the last list on screen and says so.
      setLoadFailed(true)
    }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { load() }, [load])

  function retry() {
    if (!loaded) setLoading(true)
    load()
  }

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

  const long = members.length > LONG_LIST
  const shown = useMemo(() => {
    if (!long) return members
    const list = members.filter(m => (!roleFilter || m.role === roleFilter) && matches(search, m.full_name, m.email, m.phone))
    const byName = (a: TeamMember, b: TeamMember) => a.full_name.localeCompare(b.full_name)
    const lastSeen = (m: TeamMember) => (m.last_login_at ? new Date(m.last_login_at).getTime() || 0 : 0)
    if (sort === 'name') return [...list].sort(byName)
    if (sort === 'active') return [...list].sort((a, b) => lastSeen(b) - lastSeen(a) || byName(a, b))
    return [...list].sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || byName(a, b))
  }, [members, long, roleFilter, search, sort])
  const narrowed = !!search || !!roleFilter
  function clearFilters() { setSearch(''); setRoleFilter('') }

  if (loading) {
    return (
      <div className="flex flex-col gap-4">
        <ListCard title={t('Office team')}><SkeletonRows n={3} /></ListCard>
        <ListCard title={t('What each role can do')}><SkeletonRows n={3} /></ListCard>
      </div>
    )
  }

  if (loadFailed && !loaded) {
    return (
      <div className="flex flex-col gap-4">
        <ErrorBanner
          title={t('Your team didn’t load')}
          body={t('Nothing was changed. Try again in a moment.')}
          onRetry={retry}
        />
        <ListCard title={t('Office team')}>
          <EmptyState title={t('Team unavailable')} body={t('Your office staff will show here once they load.')} />
        </ListCard>
      </div>
    )
  }

  function memberRow(m: TeamMember) {
    return (
      <div key={m.user_id} className="flex items-center gap-3 px-4 md:px-5 py-3 min-h-[60px]">
        <Avatar initials={initials(m.full_name)} size={36} ring={m.role === 'owner' ? tone.accent : undefined} />
        <div className="flex-1 min-w-0">
          <p className="text-[15.5px] font-medium text-t-primary truncate">
            {m.full_name}
            {m.is_you && <span className="ml-2 text-[14px] font-normal text-t-muted">{t('You')}</span>}
          </p>
          <p className="text-[14px] text-t-subtle truncate mt-0.5">
            <span className="hidden sm:inline">{m.email} · </span>
            {m.last_login_at ? t('Last active {date}', { date: fmtDate(m.last_login_at) }) : t('Never logged in')}
          </p>
          <p className="sm:hidden text-[13.5px] text-t-subtle truncate">{m.email}</p>
        </div>
        {isOwner && !m.is_you ? (
          <div className="flex items-center gap-1 shrink-0">
            <select value={m.role} disabled={busy === m.user_id} aria-label={t('Role for {name}', { name: m.full_name })}
              onChange={e => changeRole(m, e.target.value as StaffRole)}
              className="h-9 max-w-[140px] sm:max-w-none rounded-lg border border-transparent bg-transparent px-2 text-[15px] text-t-muted hover:bg-raised/60 focus:bg-raised focus:border-accent/50 focus:outline-none cursor-pointer">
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
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {loadFailed && (
        <ErrorBanner
          title={t('Your team didn’t refresh')}
          body={t('The server didn’t answer. What you see may be out of date.')}
          onRetry={retry}
        />
      )}
      {error && <ErrorBanner title={t('That change didn’t save')} body={error} />}

      {lastInvite && (
        <div className="rounded-2xl border border-border bg-card/70 px-4 py-3.5 space-y-3">
          <div className="flex items-start gap-3">
            <span className="w-[7px] h-[7px] rounded-full mt-[7px] shrink-0" style={{ background: lastInvite.email_sent ? tone.success : tone.warning }} />
            <p className="flex-1 text-[15px] text-t-muted leading-relaxed">
              {lastInvite.email_sent
                ? withEmail(t('Invite emailed to {email}. The link works once and expires on {date}.', { date: fmtDate(lastInvite.expires_at) }), lastInvite.email)
                : withEmail(t('The invite for {email} was created, but the email could not be sent. Copy the link below and send it to them yourself.'), lastInvite.email)}
            </p>
            <button onClick={() => setLastInvite(null)} className="text-t-subtle hover:text-t-primary mt-0.5" aria-label={t('Dismiss')}><X size={14} /></button>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:pl-[19px]">
            <input readOnly value={lastInvite.invite_url} className={cn(inputCls, 'font-mono text-[13px] min-w-0')} onFocus={e => e.currentTarget.select()} />
            <button onClick={copyLink} className={cn(btn.secondary, 'shrink-0')}>
              {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? t('Copied') : t('Copy link')}
            </button>
          </div>
        </div>
      )}

      {isOwner && showForm && (
        <ListCard title={t('Invite an office employee')} className="border-accent/40">
          <p className="px-4 md:px-5 pt-3.5 text-[14px] text-t-subtle leading-snug">
            {t('They get an email with a link to set their password. The link works once and expires in 7 days.')}
          </p>
          <div className="px-4 md:px-5 py-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="inv-name" className="block text-[14px] font-medium text-t-muted mb-1.5">{t('Full name')}</label>
              <input id="inv-name" className={inputCls} value={invName} onChange={e => setInvName(e.target.value)} placeholder={t('Maria Lopez')} />
            </div>
            <div>
              <label htmlFor="inv-email" className="block text-[14px] font-medium text-t-muted mb-1.5">{t('Work email')}</label>
              <input id="inv-email" className={inputCls} type="email" value={invEmail} onChange={e => setInvEmail(e.target.value)} placeholder="maria@carrier.com" />
            </div>
          </div>
          <div className="px-4 md:px-5 pb-2"><span className="eyebrow">{t('Role')}</span></div>
          <div role="radiogroup" aria-label={t('Role')} className="divide-y divide-border border-t border-border">
            {ROLES.map(r => {
              const sel = invRole === r
              return (
                <button key={r} type="button" role="radio" aria-checked={sel} onClick={() => setInvRole(r)}
                  className={cn('w-full text-left flex items-center gap-3 px-4 md:px-5 py-3 transition-colors', sel ? 'bg-accent/[0.07]' : 'hover:bg-raised/60')}>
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
          <div className="flex items-center justify-end gap-2 px-4 md:px-5 py-3 bg-raised/30 border-t border-border">
            <button onClick={() => setShowForm(false)} className={btn.secondary}>{t('Cancel')}</button>
            <button onClick={sendInvite} disabled={busy === 'invite' || !invName.trim() || !invEmail.trim()} className={btn.primary}>
              {busy === 'invite' ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} {t('Send invite')}
            </button>
          </div>
        </ListCard>
      )}

      {long && (
        <Toolbar
          search={{ value: search, onChange: setSearch, placeholder: t('Search name or email') }}
          filters={[{
            key: 'role', label: t('Role'), value: roleFilter, onChange: setRoleFilter,
            options: [{ value: '', label: t('All roles') }, ...ROLES.map(r => ({ value: r, label: t(ROLE_INFO[r].label) /* i18n-ok */ }))],
          }]}
          sort={{
            value: sort, onChange: v => setSort(v as TeamSort),
            options: [
              { value: 'role', label: t('By role') },
              { value: 'name', label: t('Name A–Z') },
              { value: 'active', label: t('Last active') },
            ],
          }}
          onClear={clearFilters}
          shown={shown.length}
          total={members.length}
        />
      )}

      <ListCard
        title={t('Office team')}
        count={members.length}
        right={isOwner && !showForm
          ? <button type="button" onClick={() => setShowForm(true)} className="text-[14.5px] text-accent hover:underline inline-flex items-center gap-1"><Plus size={14} /> {t('Invite employee')}</button>
          : undefined}
      >
        {members.length === 0 ? (
          <EmptyState title={t('No office staff yet')} body={t('Invite the people who work in the office. Drivers are managed on the Drivers page.')} />
        ) : shown.length === 0 ? (
          <EmptyState title={t('No one matches')} body={t('Try another name, or clear the filters.')} onClear={clearFilters} />
        ) : long && sort === 'role' ? (
          ROLES.filter(r => shown.some(m => m.role === r)).map(r => {
            const group = shown.filter(m => m.role === r)
            return (
              <div key={r}>
                <GroupHeader label={t(ROLE_INFO[r].label) /* i18n-ok */} count={group.length} color={ROLE_TONE[r]} />
                <div className="divide-y divide-border border-t border-border">{group.map(memberRow)}</div>
              </div>
            )
          })
        ) : (
          <div className="divide-y divide-border">{shown.map(memberRow)}</div>
        )}
        <div className="px-4 md:px-5 py-3 border-t border-border bg-raised/30 text-[14px] text-t-subtle">
          {members.length === 1 ? t('1 member') : t('{n} members', { n: members.length })}
          {invites.length ? ` · ${t('{n} pending', { n: invites.length })}` : ''}
          {' · '}{t('Drivers are managed on the Drivers page.')}
        </div>
      </ListCard>

      {invites.length > 0 && (
        <ListCard title={t('Pending invites')} count={invites.length}>
          <div className="divide-y divide-border">
            {invites.map(inv => (
              <div key={inv.id} className="flex items-center gap-3 px-4 md:px-5 py-3 min-h-[60px]">
                <span className="w-9 h-9 rounded-full bg-raised flex items-center justify-center shrink-0">
                  <Mail size={14} className="text-t-subtle" />
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-[15.5px] font-medium text-t-primary truncate">{inv.full_name}</p>
                  <p className="text-[14px] text-t-subtle truncate mt-0.5">
                    <span className="hidden sm:inline">{inv.email} · </span>{inv.expired
                      ? <span className="text-danger">{t('Expired {date}', { date: fmtDate(inv.expires_at) })}</span>
                      : t('Expires {date}', { date: fmtDate(inv.expires_at) })}
                  </p>
                  <p className="sm:hidden text-[13.5px] text-t-subtle truncate">{inv.email}</p>
                  <div className="sm:hidden mt-1"><RoleDot role={inv.role} /></div>
                </div>
                <div className="hidden sm:block shrink-0"><RoleDot role={inv.role} /></div>
                {isOwner && (
                  <div className="flex items-center gap-1 shrink-0 sm:ml-2">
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
          </div>
        </ListCard>
      )}

      <ListCard title={t('What each role can do')}>
        <div className="divide-y divide-border">
          {ROLES.map(r => (
            <Row key={r} className="md:px-5" title={<RoleDot role={r} />} subtitle={t(ROLE_INFO[r].desc) /* i18n-ok */} />
          ))}
        </div>
        {!isOwner && (
          <div className="px-4 md:px-5 py-3 border-t border-border bg-raised/30 text-[14px] text-t-subtle">
            {t('Only an owner can invite people or change roles.')}
          </div>
        )}
      </ListCard>
    </div>
  )
}
