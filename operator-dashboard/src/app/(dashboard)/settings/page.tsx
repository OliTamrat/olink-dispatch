'use client'

import { Bell, Lock, Users, Zap, Globe, Check, User, Shield, Plus, Mail, Eye, EyeOff, X, Link2, Link2Off, Loader2, CreditCard, RefreshCw, Receipt, Trash2, AlertTriangle } from 'lucide-react'
import { useState, useEffect } from 'react'
import { cn } from '@/lib/utils'
import { api, type Subscription, type RecurringDeduction, type ApiDriver } from '@/lib/api'

type Tab = 'account' | 'notifications' | 'ai' | 'carrier' | 'billing' | 'deductions'

const TABS: { key: Tab; label: string; icon: React.ElementType }[] = [
  { key: 'account',       label: 'Account',       icon: User       },
  { key: 'billing',       label: 'Billing',        icon: CreditCard },
  { key: 'deductions',    label: 'Deductions',     icon: Receipt    },
  { key: 'notifications', label: 'Notifications',  icon: Bell       },
  { key: 'ai',            label: 'AI Pipeline',    icon: Zap        },
  { key: 'carrier',       label: 'Carrier',        icon: Globe      },
]

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  active:   { label: 'Active',   cls: 'bg-available/10 text-available border-available/30' },
  past_due: { label: 'Past due', cls: 'bg-critical/10 text-critical border-critical/30' },
  canceled: { label: 'Canceled', cls: 'bg-raised text-t-subtle border-border' },
  trial:    { label: 'Trial',    cls: 'bg-cyan/10 text-cyan border-cyan/30' },
}

function fmtDate(iso: string | null): string {
  if (!iso) return '—'
  try { return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) }
  catch { return '—' }
}

function Toggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={onToggle}
      className={cn(
        'relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none',
        on ? 'bg-cyan' : 'bg-border'
      )}>
      <span className={cn(
        'pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200',
        on ? 'translate-x-5' : 'translate-x-0'
      )} />
    </button>
  )
}

function Card({ title, subtitle, children, action }: {
  title: string; subtitle?: string; children: React.ReactNode; action?: React.ReactNode
}) {
  return (
    <div className="rounded-lg border border-border bg-card shadow-sm">
      <div className="border-b border-border px-6 py-4 flex items-center justify-between">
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

function Field({ label, value, onChange, type = 'text', placeholder, disabled, note }: {
  label: string; value: string; onChange?: (v: string) => void
  type?: string; placeholder?: string; disabled?: boolean; note?: string
}) {
  const [showPwd, setShowPwd] = useState(false)
  const inputType = type === 'password' ? (showPwd ? 'text' : 'password') : type
  return (
    <div>
      <label className="block text-xs font-medium text-t-muted mb-1.5">{label}</label>
      <div className="relative">
        <input
          type={inputType}
          value={value}
          onChange={e => onChange?.(e.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          className={cn(
            'w-full rounded-md border border-border bg-surface px-3 py-2 text-[13px] text-t-primary placeholder-t-subtle',
            'focus:border-cyan focus:outline-none transition-colors',
            disabled && 'opacity-50 cursor-not-allowed bg-raised',
            type === 'password' && 'pr-10'
          )}
        />
        {type === 'password' && (
          <button type="button" onClick={() => setShowPwd(v => !v)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-t-subtle hover:text-t-primary transition-colors">
            {showPwd ? <EyeOff size={14} /> : <Eye size={14} />}
          </button>
        )}
      </div>
      {note && <p className="text-xs text-t-subtle mt-1">{note}</p>}
    </div>
  )
}

const INITIAL_TEAM = [
  { id: '1', name: 'Mesfin Tebbeno', role: 'driver',   phone: '+1 (717) 330-3104', status: 'available' },
  { id: '2', name: 'Sisay Beyene',   role: 'driver',   phone: '+1 (202) 345-1588', status: 'available' },
  { id: '3', name: 'Getu Michael',   role: 'driver',   phone: '+1 (301) 258-9700', status: 'available' },
  { id: '4', name: 'Ayele Kassaye',  role: 'operator', phone: '+1 (202) 945-8518', status: 'active'    },
]

const STATUS_COLOR: Record<string, string> = {
  'on-load':   '#3B82F6',
  'available': '#10B981',
  'idle':      '#F59E0B',
  'active':    '#8B5CF6',
}

export default function SettingsPage() {
  const [tab, setTab]         = useState<Tab>('account')

  // ── Recurring deductions ──
  const [deds, setDeds]             = useState<RecurringDeduction[]>([])
  const [dedDrivers, setDedDrivers] = useState<ApiDriver[]>([])
  const [dedLoading, setDedLoading] = useState(false)
  const [dedError, setDedError]     = useState<string | null>(null)
  const [dedBusy, setDedBusy]       = useState<string | null>(null)
  const [newLabel, setNewLabel]     = useState('')
  const [newAmount, setNewAmount]   = useState('')
  const [newScope, setNewScope]     = useState<string>('')   // '' = all drivers
  const [notifs, setNotifs]   = useState({ email: true, approvals: true, idleAlert: false, dailyDigest: true })
  const [autoReply, setAutoReply] = useState(true)

  // Account form
  const [name,  setName]  = useState('')
  const [phone, setPhone] = useState('')
  const [userEmail, setUserEmail] = useState('')
  const [showPwdForm, setShowPwdForm] = useState(false)
  const [curPwd, setCurPwd] = useState('')
  const [newPwd, setNewPwd] = useState('')
  const [cfmPwd, setCfmPwd] = useState('')

  // Team
  const [team, setTeam]           = useState(INITIAL_TEAM)
  const [showAddMember, setShowAddMember] = useState(false)
  const [newName,  setNewName]  = useState('')
  const [newRole,  setNewRole]  = useState<'driver' | 'operator'>('driver')
  const [newPhone, setNewPhone] = useState('')

  // Carrier form — loaded from API
  const [carrierName,    setCarrierName]    = useState('')
  const [dotNumber,      setDotNumber]      = useState('')
  const [mcNumber,       setMcNumber]       = useState('')
  const [dispatchEmail,  setDispatchEmail]  = useState('')
  const [carrierId,      setCarrierId]      = useState('')
  const [gmailConnected, setGmailConnected] = useState(false)
  const [carrierLoading, setCarrierLoading] = useState(true)
  const [carrierSaving,  setCarrierSaving]  = useState(false)
  const [carrierSaved,   setCarrierSaved]   = useState(false)

  // Billing
  const [sub, setSub]               = useState<Subscription | null>(null)
  const [subLoading, setSubLoading] = useState(true)
  const [plans, setPlans]           = useState<import('@/lib/api').Plan[]>([])
  const [billingInterval, setBillingInterval] = useState<'monthly' | 'yearly'>('monthly')
  const [checkoutBusy, setCheckoutBusy] = useState(false)
  const [billingBanner, setBillingBanner] = useState<'success' | 'cancelled' | null>(null)

  useEffect(() => {
    api.subscription.get()
      .then((s) => { setSub(s); if (s.interval === 'yearly') setBillingInterval('yearly') })
      .catch(() => {})
      .finally(() => setSubLoading(false))
    api.plans().then((r) => setPlans(r.plans)).catch(() => {})

    // Reflect the Stripe redirect result (?billing=success|cancelled) then clean the URL.
    const params = new URLSearchParams(window.location.search)
    const b = params.get('billing')
    if (b === 'success' || b === 'cancelled') {
      setBillingBanner(b)
      setTab('billing')
      params.delete('billing')
      const qs = params.toString()
      window.history.replaceState({}, '', window.location.pathname + (qs ? `?${qs}` : ''))
    }
  }, [])

  async function startCheckout(tier?: string) {
    setCheckoutBusy(true)
    try {
      const { url } = await api.subscription.checkout(billingInterval, tier)
      if (url) { window.location.href = url; return }
    } catch { /* surfaced by disabled state / banner */ }
    finally { setCheckoutBusy(false) }
  }

  useEffect(() => {
    api.carrier.get().then(c => {
      setCarrierId(c.id)
      setCarrierName(c.name ?? '')
      setDotNumber(c.dot_number ?? '')
      setMcNumber(c.mc_number ?? '')
      setDispatchEmail(c.email_address ?? '')
      setGmailConnected(c.gmail_connected)
    }).catch(() => {}).finally(() => setCarrierLoading(false))

    api.me().then(u => {
      setName(u.full_name ?? '')
      setUserEmail(u.email ?? '')
    }).catch(() => {})
  }, [])

  async function saveCarrier() {
    setCarrierSaving(true)
    try {
      await api.carrier.update({ name: carrierName, dot_number: dotNumber, mc_number: mcNumber, email_address: dispatchEmail })
      setCarrierSaved(true)
      setTimeout(() => setCarrierSaved(false), 2000)
    } catch { /* ignore */ } finally {
      setCarrierSaving(false)
    }
  }

  function addMember() {
    if (!newName.trim()) return
    setTeam(t => [...t, {
      id: String(Date.now()), name: newName.trim(), role: newRole,
      phone: newPhone.trim() || '—', status: newRole === 'driver' ? 'available' : 'active',
    }])
    setNewName(''); setNewPhone(''); setShowAddMember(false)
  }

  useEffect(() => {
    if (tab !== 'deductions' || deds.length > 0 || dedLoading) return
    setDedLoading(true)
    Promise.all([api.recurringDeductions.list(), api.drivers()])
      .then(([d, drv]) => { setDeds(d); setDedDrivers(drv); setDedError(null) })
      .catch(e => setDedError((e as Error).message))
      .finally(() => setDedLoading(false))
  }, [tab, deds.length, dedLoading])

  async function addDeduction() {
    const label = newLabel.trim()
    const amount = Number(newAmount)
    if (!label || !Number.isFinite(amount) || amount < 0) return
    setDedBusy('new')
    try {
      const created = await api.recurringDeductions.create({
        label, amount, driver_id: newScope || null,
      })
      setDeds(d => [...d, created].sort((a, b) => a.label.localeCompare(b.label)))
      setNewLabel(''); setNewAmount(''); setNewScope('')
      setDedError(null)
    } catch (e) { setDedError((e as Error).message) }
    finally { setDedBusy(null) }
  }

  async function saveDeduction(id: string, patch: { label?: string; amount?: number; active?: boolean }) {
    setDedBusy(id)
    try {
      const updated = await api.recurringDeductions.update(id, patch)
      setDeds(d => d.map(x => (x.id === id ? updated : x)))
      setDedError(null)
    } catch (e) { setDedError((e as Error).message) }
    finally { setDedBusy(null) }
  }

  async function removeDeduction(id: string) {
    setDedBusy(id)
    try {
      await api.recurringDeductions.remove(id)
      setDeds(d => d.filter(x => x.id !== id))
      setDedError(null)
    } catch (e) { setDedError((e as Error).message) }
    finally { setDedBusy(null) }
  }

  return (
    <div className="h-[calc(100vh-48px)] overflow-y-auto bg-bg">
      {/* Page header */}
      <div className="border-b border-border bg-surface px-6 py-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-cyan/10 flex items-center justify-center shrink-0">
            <Shield size={16} className="text-cyan" />
          </div>
          <div>
            <h1 className="text-[16px] font-semibold text-t-primary">Settings</h1>
            <p className="text-xs text-t-subtle mt-0.5">Manage your account, notifications, and AI preferences</p>
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-6 py-6">
        <div className="flex gap-6">
          {/* Left tab nav */}
          <nav className="w-44 shrink-0">
            <div className="flex flex-col gap-0.5">
              {TABS.map(t => {
                const Icon = t.icon
                return (
                  <button key={t.key} type="button" onClick={() => setTab(t.key)}
                    className={cn(
                      'flex items-center gap-2.5 px-3 py-2 rounded-md text-[13px] font-medium transition-colors text-left',
                      tab === t.key ? 'bg-cyan/10 text-cyan' : 'text-t-muted hover:bg-raised hover:text-t-primary'
                    )}>
                    <Icon size={14} />
                    {t.label}
                  </button>
                )
              })}
            </div>
          </nav>

          {/* Content */}
          <div className="flex-1 min-w-0 space-y-4">

            {/* ── Account ── */}
            {tab === 'account' && (<>
              {/* Profile card */}
              <Card title="Profile" subtitle="Update your name and contact details">
                <div className="px-6 py-5 space-y-4">
                  <div className="flex items-center gap-4 pb-2">
                    <div className="w-12 h-12 rounded-full bg-cyan/20 border-2 border-cyan/30 flex items-center justify-center text-[15px] font-bold text-cyan shrink-0">
                      {name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase() || '?'}
                    </div>
                    <div>
                      <p className="text-[14px] font-semibold text-t-primary">{name || '—'}</p>
                      <p className="text-xs text-t-subtle">{userEmail}</p>
                    </div>
                  </div>
                  <Field label="Full name"    value={name}  onChange={setName}  placeholder="Your name" />
                  <Field label="Email"        value={userEmail} disabled note="Contact support to change your login email" />
                  <Field label="Phone number" value={phone} onChange={setPhone} placeholder="+1 (555) ..." />
                  <div className="pt-1">
                    <button className="px-4 py-2 bg-cyan text-black text-[13px] font-semibold rounded-md hover:opacity-90 transition-opacity">
                      Save changes
                    </button>
                  </div>
                </div>
              </Card>

              {/* Password card */}
              <Card title="Password" subtitle="Change your login password">
                <div className="px-6 py-5">
                  {!showPwdForm ? (
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-lg bg-raised border border-border flex items-center justify-center">
                          <Lock size={14} className="text-t-subtle" />
                        </div>
                        <div>
                          <p className="text-[13px] font-medium text-t-primary">Password</p>
                          <p className="text-xs text-t-subtle mt-0.5">Last changed 30 days ago</p>
                        </div>
                      </div>
                      <button onClick={() => setShowPwdForm(true)}
                        className="text-xs font-medium text-cyan border border-cyan/30 hover:bg-cyan/10 rounded-md px-3 py-1.5 transition-colors">
                        Change
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <Field label="Current password"     value={curPwd} onChange={setCurPwd} type="password" />
                      <Field label="New password"         value={newPwd} onChange={setNewPwd} type="password" placeholder="At least 8 characters" />
                      <Field label="Confirm new password" value={cfmPwd} onChange={setCfmPwd} type="password" />
                      <div className="flex gap-2 pt-1">
                        <button className="px-4 py-2 bg-cyan text-black text-[13px] font-semibold rounded-md hover:opacity-90 transition-opacity">
                          Update password
                        </button>
                        <button onClick={() => { setShowPwdForm(false); setCurPwd(''); setNewPwd(''); setCfmPwd('') }}
                          className="px-4 py-2 border border-border text-t-muted text-[13px] rounded-md hover:bg-raised transition-colors">
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </Card>

              {/* Team members card */}
              <Card
                title="Team members"
                subtitle={`${team.filter(m => m.role === 'operator').length} operators · ${team.filter(m => m.role === 'driver').length} drivers`}
                action={
                  <button onClick={() => setShowAddMember(v => !v)}
                    className="flex items-center gap-1.5 text-xs font-semibold text-black bg-cyan hover:opacity-90 transition-opacity rounded-md px-3 py-1.5">
                    <Plus size={12} /> Add member
                  </button>
                }
              >
                {/* Add member form */}
                {showAddMember && (
                  <div className="px-6 py-4 bg-raised border-b border-border space-y-3">
                    <p className="text-[12px] font-semibold text-t-primary">New team member</p>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Full name" value={newName} onChange={setNewName} placeholder="Name" />
                      <Field label="Phone" value={newPhone} onChange={setNewPhone} placeholder="+1 (555) ..." />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-t-muted mb-1.5">Role</label>
                      <div className="flex gap-2">
                        {(['driver', 'operator'] as const).map(r => (
                          <button key={r} type="button" onClick={() => setNewRole(r)}
                            className={cn(
                              'px-3 py-1.5 rounded-md text-xs font-medium border transition-colors capitalize',
                              newRole === r ? 'bg-cyan/10 border-cyan/40 text-cyan' : 'border-border text-t-muted hover:bg-raised'
                            )}>
                            {r}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button onClick={addMember}
                        className="px-4 py-1.5 bg-cyan text-black text-xs font-semibold rounded-md hover:opacity-90 transition-opacity">
                        Add
                      </button>
                      <button onClick={() => setShowAddMember(false)}
                        className="px-4 py-1.5 border border-border text-t-muted text-xs rounded-md hover:bg-raised transition-colors">
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {/* Member list */}
                <div className="divide-y divide-border/50">
                  {team.map(m => (
                    <div key={m.id} className="flex items-center gap-3 px-6 py-3 hover:bg-raised transition-colors group">
                      <div className="w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0"
                        style={{ background: `${STATUS_COLOR[m.status]}18`, color: STATUS_COLOR[m.status], border: `1.5px solid ${STATUS_COLOR[m.status]}40` }}>
                        {m.name.split(' ').map(n => n[0]).join('').slice(0, 2)}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[13px] font-medium text-t-primary truncate">{m.name}</p>
                        <div className="flex items-center gap-2 mt-0.5">
                          <span className="text-[10px] font-semibold uppercase tracking-wide"
                            style={{ color: STATUS_COLOR[m.status] }}>
                            {m.role}
                          </span>
                          <span className="text-[10px] text-t-subtle">·</span>
                          <span className="text-[11px] text-t-subtle">{m.phone}</span>
                        </div>
                      </div>
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded shrink-0"
                        style={{ color: STATUS_COLOR[m.status], background: `${STATUS_COLOR[m.status]}18` }}>
                        {m.status.replace('-', ' ')}
                      </span>
                      <button onClick={() => setTeam(t => t.filter(x => x.id !== m.id))}
                        className="opacity-0 group-hover:opacity-100 transition-opacity text-t-subtle hover:text-critical ml-2 shrink-0">
                        <X size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              </Card>
            </>)}

            {/* ── Billing ── */}
            {tab === 'billing' && (<>
              {billingBanner && (
                <div className={cn(
                  'flex items-center gap-2.5 px-4 py-3 rounded-lg border text-[13px]',
                  billingBanner === 'success'
                    ? 'bg-available/10 border-available/30 text-available'
                    : 'bg-raised border-border text-t-muted'
                )}>
                  {billingBanner === 'success'
                    ? <><Check size={15} /> Payment received — your subscription is active.</>
                    : <><X size={15} /> Checkout was cancelled. No charge was made.</>}
                </div>
              )}

              <Card title="Subscription" subtitle="Your current plan and billing period">
                {subLoading ? (
                  <div className="flex items-center justify-center py-10">
                    <Loader2 size={20} className="animate-spin text-t-subtle" />
                  </div>
                ) : !sub ? (
                  <div className="px-6 py-5 text-[13px] text-t-subtle">Unable to load subscription.</div>
                ) : (
                  <div className="px-6 py-5 space-y-5">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2.5">
                          <p className="text-[16px] font-bold text-t-primary">{sub.plan?.name ?? sub.tier}</p>
                          {(() => {
                            const badge = STATUS_BADGE[sub.tier === 'trial' ? 'trial' : sub.status] ?? STATUS_BADGE.active
                            return (
                              <span className={cn('text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border', badge.cls)}>
                                {badge.label}
                              </span>
                            )
                          })()}
                        </div>
                        {sub.plan && <p className="text-xs text-t-subtle mt-1">{sub.plan.truck_range} · {sub.plan.blurb}</p>}
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-xs text-t-subtle">
                          {sub.status === 'past_due' ? 'Expired' : 'Renews'}
                        </p>
                        <p className="text-[13px] font-semibold text-t-primary">{fmtDate(sub.current_period_end)}</p>
                        {sub.days_remaining != null && sub.status === 'active' && (
                          <p className="text-[11px] text-t-subtle mt-0.5">{sub.days_remaining} days left</p>
                        )}
                      </div>
                    </div>

                    {sub.needs_renewal && (
                      <div className="flex items-center gap-2.5 px-4 py-3 rounded-lg bg-critical/10 border border-critical/30 text-[13px] text-critical">
                        <RefreshCw size={15} /> Your subscription is past due. Renew below to restore full access.
                      </div>
                    )}

                    {/* Interval toggle + price */}
                    {sub.plan && (
                      <div>
                        <div className="inline-flex rounded-lg border border-border p-1 bg-raised">
                          {(['monthly', 'yearly'] as const).map((opt) => (
                            <button key={opt} onClick={() => setBillingInterval(opt)}
                              className={cn(
                                'px-4 py-1.5 rounded-md text-[13px] font-semibold capitalize transition-colors',
                                billingInterval === opt ? 'bg-cyan text-black' : 'text-t-subtle hover:text-t-primary'
                              )}>
                              {opt}
                            </button>
                          ))}
                        </div>
                        <div className="mt-3 text-[13px] text-t-primary">
                          {billingInterval === 'monthly' ? (
                            <span className="font-bold text-lg">${sub.plan.monthly_price}<span className="text-t-subtle text-sm font-normal">/mo</span></span>
                          ) : (
                            <span className="font-bold text-lg">
                              ${Math.round(sub.plan.yearly_price / 12)}<span className="text-t-subtle text-sm font-normal">/mo</span>
                              <span className="text-t-subtle text-xs font-normal"> · billed ${sub.plan.yearly_price}/yr</span>
                            </span>
                          )}
                          {billingInterval === 'yearly' && (() => {
                            const free = Math.round((sub.plan.monthly_price * 12 - sub.plan.yearly_price) / sub.plan.monthly_price)
                            return free > 0 ? <span className="ml-2 text-xs text-cyan font-semibold">Save ~{free} months</span> : null
                          })()}
                        </div>
                      </div>
                    )}

                    <div className="flex items-center gap-3 pt-1">
                      <button
                        onClick={() => startCheckout()}
                        disabled={checkoutBusy || !sub.billing_enabled}
                        className="flex items-center gap-2 px-4 py-2 bg-cyan text-black text-[13px] font-semibold rounded-md hover:opacity-90 transition-opacity disabled:opacity-50"
                      >
                        <CreditCard size={14} />
                        {checkoutBusy ? 'Starting checkout…'
                          : sub.needs_renewal ? 'Renew subscription'
                          : sub.tier === 'trial' ? 'Choose a plan'
                          : `Manage billing · ${billingInterval === 'yearly' ? 'Annual' : 'Monthly'}`}
                      </button>
                      {!sub.billing_enabled && (
                        <p className="text-xs text-t-subtle">Online billing is being finalized — contact support to activate a plan.</p>
                      )}
                    </div>
                  </div>
                )}
              </Card>

              {/* Change plan */}
              {sub && plans.length > 0 && (
                <Card title="Plans" subtitle="Upgrade or switch your plan at any time">
                  <div className="divide-y divide-border/50">
                    {plans.map((p) => {
                      const current = p.id === sub.tier
                      const price = billingInterval === 'yearly' ? Math.round(p.yearly_price / 12) : p.monthly_price
                      return (
                        <div key={p.id} className="flex items-start justify-between gap-4 px-6 py-4">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <p className="text-[14px] font-semibold text-t-primary">{p.name}</p>
                              {current && <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-cyan/10 text-cyan border border-cyan/30">Current</span>}
                            </div>
                            <p className="text-xs text-t-subtle mt-0.5">{p.truck_range} · {p.blurb}</p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-[14px] font-bold text-t-primary">${price}<span className="text-t-subtle text-xs font-normal">/mo</span></p>
                            <button
                              onClick={() => startCheckout(p.id)}
                              disabled={checkoutBusy || !sub.billing_enabled || current}
                              className="mt-1.5 text-xs font-semibold text-cyan border border-cyan/30 hover:bg-cyan/10 rounded-md px-3 py-1 transition-colors disabled:opacity-40 disabled:hover:bg-transparent"
                            >
                              {current ? 'Selected' : 'Select'}
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </Card>
              )}
            </>)}

            {/* ── Notifications ── */}
            {/* ── Recurring deductions ── */}
            {tab === 'deductions' && (<>
              <Card
                title="Recurring deductions"
                subtitle="Fixed weekly charges recovered from every settlement"
              >
                <div className="px-6 py-5 space-y-4">
                  <p className="text-[13px] text-t-muted leading-relaxed">
                    These are the real amounts your settlements use. The dispatch fee comes
                    off gross first at each driver&apos;s own rate, then actual fleet-card fuel,
                    then the charges below. Nothing on a settlement is estimated &mdash; if a
                    charge is not listed here, it is not deducted.
                  </p>

                  {dedError && (
                    <div className="flex items-start gap-2 rounded-md border border-critical/30 bg-critical/10 px-3 py-2.5">
                      <AlertTriangle size={14} className="text-critical mt-0.5 shrink-0" />
                      <p className="text-[13px] text-critical">{dedError}</p>
                    </div>
                  )}

                  {dedLoading ? (
                    <div className="flex items-center gap-2 py-6 text-t-muted text-[13px]">
                      <Loader2 size={14} className="animate-spin" /> Loading deductions&hellip;
                    </div>
                  ) : deds.length === 0 ? (
                    <div className="rounded-md border border-dashed border-border px-4 py-8 text-center">
                      <Receipt size={20} className="mx-auto text-t-subtle mb-2" />
                      <p className="text-[13px] text-t-muted">No recurring deductions yet.</p>
                      <p className="text-xs text-t-subtle mt-1">
                        Settlements will apply only the dispatch fee and fuel until you add some.
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-md border border-border overflow-hidden">
                      <table className="w-full text-[13px]">
                        <thead>
                          <tr className="bg-raised text-t-subtle text-xs">
                            <th className="text-left font-medium px-3 py-2">Charge</th>
                            <th className="text-left font-medium px-3 py-2 w-32">Applies to</th>
                            <th className="text-right font-medium px-3 py-2 w-28">Amount</th>
                            <th className="text-center font-medium px-3 py-2 w-20">Active</th>
                            <th className="w-10" />
                          </tr>
                        </thead>
                        <tbody>
                          {deds.map(d => {
                            const drv = dedDrivers.find(x => x.id === d.driver_id)
                            const busy = dedBusy === d.id
                            return (
                              <tr key={d.id} className="border-t border-border">
                                <td className="px-3 py-2">
                                  <input
                                    defaultValue={d.label}
                                    onBlur={e => {
                                      const v = e.target.value.trim()
                                      if (v && v !== d.label) saveDeduction(d.id, { label: v })
                                    }}
                                    aria-label={`Charge name for ${d.label}`}
                                    className="w-full bg-transparent text-t-primary outline-none focus:bg-raised rounded px-1.5 py-1"
                                  />
                                </td>
                                <td className="px-3 py-2">
                                  <span className={cn(
                                    'inline-block px-2 py-0.5 rounded text-xs border',
                                    d.scope === 'driver'
                                      ? 'bg-cyan/10 text-cyan border-cyan/30'
                                      : 'bg-raised text-t-muted border-border'
                                  )}>
                                    {d.scope === 'driver' ? (drv?.full_name ?? 'One driver') : 'All drivers'}
                                  </span>
                                </td>
                                <td className="px-3 py-2 text-right">
                                  <span className="text-t-subtle">$</span>
                                  <input
                                    type="number" min="0" step="0.01"
                                    defaultValue={d.amount}
                                    onBlur={e => {
                                      const v = Number(e.target.value)
                                      if (Number.isFinite(v) && v >= 0 && v !== d.amount) {
                                        saveDeduction(d.id, { amount: v })
                                      }
                                    }}
                                    aria-label={`Amount for ${d.label}`}
                                    className="w-20 bg-transparent text-t-primary text-right outline-none focus:bg-raised rounded px-1.5 py-1"
                                  />
                                </td>
                                <td className="px-3 py-2 text-center">
                                  <Toggle on={d.active} onToggle={() => saveDeduction(d.id, { active: !d.active })} />
                                </td>
                                <td className="px-3 py-2 text-right">
                                  <button
                                    type="button"
                                    onClick={() => removeDeduction(d.id)}
                                    disabled={busy}
                                    aria-label={`Remove ${d.label}`}
                                    className="text-t-subtle hover:text-critical transition-colors disabled:opacity-40"
                                  >
                                    {busy ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                                  </button>
                                </td>
                              </tr>
                            )
                          })}
                          <tr className="border-t border-border bg-raised/50">
                            <td className="px-3 py-2 text-t-muted font-medium">Total per settlement</td>
                            <td />
                            <td className="px-3 py-2 text-right text-t-primary font-semibold">
                              ${deds.filter(d => d.active).reduce((t, d) => t + d.amount, 0).toFixed(2)}
                            </td>
                            <td colSpan={2} />
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </Card>

              <Card title="Add a charge" subtitle="Applies from the next settlement onward">
                <div className="px-6 py-5">
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="flex-1 min-w-[180px]">
                      <label htmlFor="ded-label" className="block text-xs text-t-muted mb-1.5">Charge name</label>
                      <input
                        id="ded-label" value={newLabel} onChange={e => setNewLabel(e.target.value)}
                        placeholder="Trailer rental"
                        className="w-full bg-raised border border-border rounded-md px-3 py-2 text-[13px] text-t-primary outline-none focus:border-cyan"
                      />
                    </div>
                    <div className="w-32">
                      <label htmlFor="ded-amount" className="block text-xs text-t-muted mb-1.5">Amount ($)</label>
                      <input
                        id="ded-amount" type="number" min="0" step="0.01"
                        value={newAmount} onChange={e => setNewAmount(e.target.value)}
                        placeholder="0.00"
                        className="w-full bg-raised border border-border rounded-md px-3 py-2 text-[13px] text-t-primary outline-none focus:border-cyan"
                      />
                    </div>
                    <div className="w-48">
                      <label htmlFor="ded-scope" className="block text-xs text-t-muted mb-1.5">Applies to</label>
                      <select
                        id="ded-scope" value={newScope} onChange={e => setNewScope(e.target.value)}
                        className="w-full bg-raised border border-border rounded-md px-3 py-2 text-[13px] text-t-primary outline-none focus:border-cyan"
                      >
                        <option value="">All drivers</option>
                        {dedDrivers.map(d => (
                          <option key={d.id} value={d.id}>{d.full_name}</option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button" onClick={addDeduction}
                      disabled={!newLabel.trim() || newAmount === '' || dedBusy === 'new'}
                      className="flex items-center gap-1.5 bg-cyan text-black rounded-md px-4 py-2 text-[13px] font-medium disabled:opacity-40 hover:bg-cyan/90 transition-colors"
                    >
                      {dedBusy === 'new' ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                      Add
                    </button>
                  </div>
                  <p className="text-xs text-t-subtle mt-3">
                    A charge set for one driver replaces the all-drivers charge with the same
                    name, so you can put a single driver on different terms.
                  </p>
                </div>
              </Card>
            </>)}

            {tab === 'notifications' && (
              <Card title="Notifications" subtitle="Choose what alerts you receive">
                <div className="divide-y divide-border/50">
                  {([
                    { key: 'approvals',   label: 'Approval queue alerts',  sub: 'Notify when an AI draft needs your review before sending' },
                    { key: 'email',       label: 'New email notifications', sub: 'Alert when new broker threads arrive in the inbox' },
                    { key: 'idleAlert',   label: 'Driver idle alerts',      sub: 'Warn when a driver has not sent a GPS ping in over 1 hour' },
                    { key: 'dailyDigest', label: 'Daily digest',            sub: 'Morning summary email at 7 AM with loads, drivers, and stats' },
                  ] as { key: keyof typeof notifs; label: string; sub: string }[]).map(n => (
                    <div key={n.key} className="flex items-start justify-between gap-4 px-6 py-4">
                      <div className="flex-1 min-w-0">
                        <p className="text-[13px] font-medium text-t-primary">{n.label}</p>
                        <p className="text-xs text-t-subtle mt-0.5 leading-relaxed">{n.sub}</p>
                      </div>
                      <Toggle on={notifs[n.key]} onToggle={() => setNotifs(v => ({ ...v, [n.key]: !v[n.key] }))} />
                    </div>
                  ))}
                </div>
              </Card>
            )}

            {/* ── AI Pipeline ── */}
            {tab === 'ai' && (
              <Card title="AI Pipeline" subtitle="Control what the AI handles automatically">
                <div className="divide-y divide-border/50">
                  <div className="flex items-start justify-between gap-4 px-6 py-4">
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-cyan/10 border border-cyan/20 flex items-center justify-center shrink-0">
                        <Zap size={14} className="text-cyan" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[13px] font-medium text-t-primary">Auto-reply for info requests</p>
                        <p className="text-xs text-t-subtle mt-0.5">AI sends replies without approval for check-calls, info requests, and doc requests</p>
                      </div>
                    </div>
                    <Toggle on={autoReply} onToggle={() => setAutoReply(v => !v)} />
                  </div>

                  <div className="px-6 py-4">
                    <div className="flex items-center gap-3 mb-3">
                      <div className="w-8 h-8 rounded-lg bg-raised border border-border flex items-center justify-center shrink-0">
                        <Check size={14} className="text-t-subtle" />
                      </div>
                      <div>
                        <p className="text-[13px] font-medium text-t-primary">Auto-reply allowlist</p>
                        <p className="text-xs text-t-subtle mt-0.5">Intents that can be auto-sent without manual review</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 pl-11">
                      {[
                        { label: 'Info Request', on: true },
                        { label: 'Check Call',   on: true },
                        { label: 'Doc Request',  on: true },
                        { label: 'Load Offer',   on: false },
                        { label: 'Rate Confirm', on: false },
                      ].map(i => (
                        <span key={i.label} className={cn(
                          'text-xs px-2.5 py-1 rounded-full border font-medium',
                          i.on ? 'bg-available/10 border-available/30 text-available' : 'bg-raised border-border text-t-subtle'
                        )}>
                          {i.on ? '✓ ' : ''}{i.label}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 px-6 py-4">
                    <div className="w-8 h-8 rounded-lg bg-ai/10 border border-ai/20 flex items-center justify-center shrink-0">
                      <Globe size={14} className="text-ai" />
                    </div>
                    <div>
                      <p className="text-[13px] font-medium text-t-primary">AI model</p>
                      <p className="text-xs text-t-subtle mt-0.5">Gemini 2.5 Flash · Classifier + ReplyAgent</p>
                    </div>
                  </div>
                </div>
              </Card>
            )}

            {/* ── Carrier ── */}
            {tab === 'carrier' && (<>
              <Card title="Carrier details" subtitle="Your DOT, MC, and dispatch email">
                {carrierLoading ? (
                  <div className="flex items-center justify-center py-10">
                    <Loader2 size={20} className="animate-spin text-t-subtle" />
                  </div>
                ) : (
                  <div className="px-6 py-5 space-y-4">
                    <Field label="Carrier / Company name" value={carrierName} onChange={setCarrierName} />
                    <div className="grid grid-cols-2 gap-4">
                      <Field label="DOT number" value={dotNumber} onChange={setDotNumber} />
                      <Field label="MC number"  value={mcNumber}  onChange={setMcNumber}  />
                    </div>
                    <Field label="Dispatch email" value={dispatchEmail} onChange={setDispatchEmail}
                      note="The Gmail inbox where broker emails arrive. Must match your Gmail OAuth connection." />
                    <div className="pt-1">
                      <button onClick={saveCarrier} disabled={carrierSaving}
                        className="px-4 py-2 bg-cyan text-black text-[13px] font-semibold rounded-md hover:opacity-90 transition-opacity disabled:opacity-50">
                        {carrierSaving ? 'Saving…' : carrierSaved ? 'Saved!' : 'Save changes'}
                      </button>
                    </div>
                  </div>
                )}
              </Card>

              <Card title="Gmail connection" subtitle="Connect your dispatch inbox so the AI can read and reply to broker emails">
                <div className="px-6 py-5 space-y-4">
                  <div className="flex items-center gap-4 p-4 rounded-lg bg-raised border border-border">
                    <div className={cn(
                      'w-10 h-10 rounded-full flex items-center justify-center shrink-0',
                      gmailConnected ? 'bg-available/10 border border-available/30' : 'bg-critical/10 border border-critical/30'
                    )}>
                      {gmailConnected
                        ? <Link2 size={16} className="text-available" />
                        : <Link2Off size={16} className="text-critical" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-semibold text-t-primary">
                        {gmailConnected ? 'Gmail connected' : 'Gmail not connected'}
                      </p>
                      <p className="text-xs text-t-subtle mt-0.5">
                        {gmailConnected
                          ? `Watching ${dispatchEmail || 'your dispatch inbox'} for broker emails`
                          : 'Connect Gmail so the AI agent can process broker emails automatically'}
                      </p>
                    </div>
                    {gmailConnected && (
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-available/10 text-available border border-available/20 shrink-0">
                        Active
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-3">
                    <a
                      href={carrierId ? `/api/proxy/gmail/auth?carrier_id=${carrierId}&email=${encodeURIComponent(dispatchEmail)}` : '#'}
                      className={cn(
                        'flex items-center gap-2 px-4 py-2 rounded-md text-[13px] font-semibold transition-colors',
                        gmailConnected
                          ? 'border border-border text-t-muted hover:bg-raised hover:text-t-primary'
                          : 'bg-cyan text-black hover:opacity-90'
                      )}
                    >
                      <Mail size={14} />
                      {gmailConnected ? 'Reconnect Gmail' : 'Connect Gmail'}
                    </a>
                    {gmailConnected && (
                      <p className="text-xs text-t-subtle">Reconnect only if you changed your Google password or revoked access.</p>
                    )}
                  </div>

                  <div className="text-xs text-t-subtle bg-raised rounded-md px-4 py-3 border border-border">
                    <strong className="text-t-muted">Required permissions:</strong> Read, send, and modify Gmail messages.
                    Olink Dispatch only reads broker-related emails — it does not access personal messages.
                  </div>
                </div>
              </Card>
            </>)}

          </div>
        </div>
      </div>
    </div>
  )
}
