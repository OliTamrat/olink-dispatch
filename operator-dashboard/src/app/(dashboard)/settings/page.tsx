'use client'

import { Plus, Eye, EyeOff, X, Loader2, Trash2, Mail, Radio, ChevronRight } from 'lucide-react'
import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { cn } from '@/lib/utils'
import { tone } from '@/lib/palette'
import { api, type Subscription, type RecurringDeduction, type ApiDriver, type EldStatus, type StaffRole } from '@/lib/api'
import { PageHeader, Row, StatusDot, Avatar, btn } from '@/components/ui'
import { ListCard, Chips, EmptyState, ErrorBanner, SkeletonRows } from '@/components/ListKit'
import TeamSettings from '@/components/TeamSettings'
import OtherMailbox from '@/components/OtherMailbox'
import OutlookMailbox from '@/components/OutlookMailbox'
import QuickbooksCard from '@/components/QuickbooksCard'
import TruckstopCard from '@/components/TruckstopCard'
import BrandingCard from '@/components/BrandingCard'
import { t, dateLocale, LANGS, useLang } from '@/lib/i18n'

type Tab = 'account' | 'team' | 'notifications' | 'ai' | 'carrier' | 'connections' | 'billing' | 'deductions'

const TABS: { key: Tab; label: string; blurb: string }[] = [
  { key: 'account',       label: 'Account',       blurb: 'Your name, contact details and password.' },
  { key: 'team',          label: 'Team',          blurb: 'Office staff, their roles and pending invites.' },
  { key: 'billing',       label: 'Billing',       blurb: 'Your plan, billing period and renewal.' },
  { key: 'deductions',    label: 'Deductions',    blurb: 'Fixed weekly charges recovered from every settlement.' },
  { key: 'notifications', label: 'Notifications', blurb: 'Choose which alerts reach you.' },
  { key: 'ai',            label: 'AI pipeline',   blurb: 'What the AI handles on its own.' },
  { key: 'carrier',       label: 'Carrier',       blurb: 'DOT, MC, dispatch email and business details.' },
  { key: 'connections',   label: 'Connections',   blurb: 'The email inbox, ELD and QuickBooks that Dispatch works with.' },
]

const SUB_STATUS: Record<string, { label: string; color: string }> = {
  active:   { label: 'Active',   color: tone.success },
  past_due: { label: 'Past due', color: tone.error },
  canceled: { label: 'Canceled', color: tone.muted },
  trial:    { label: 'Trial',    color: tone.info },
}

const NUM_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six']

function fmtDate(iso: string | null): string {
  if (!iso) return '—'
  try { return new Date(iso).toLocaleDateString(dateLocale(), { year: 'numeric', month: 'short', day: 'numeric' }) }
  catch { return '—' }
}

function fmtMoney(n: number): string {
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

// Spanish takes the number as a word too; index 1 is handled by its own sentence.
const NUM_WORDS_ES = ['cero', 'un', 'dos', 'tres', 'cuatro', 'cinco', 'seis']

type LoadState = 'loading' | 'ok' | 'error'

// ── Local primitives ────────────────────────────────────────────────────────

function Toggle({ on, onToggle, label, disabled }: { on: boolean; onToggle: () => void; label?: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={onToggle} disabled={disabled}
      className={cn(
        'relative inline-flex h-[26px] w-[44px] shrink-0 cursor-pointer rounded-full p-[3px] transition-colors duration-200',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-50',
        on ? 'bg-accent' : 'bg-border'
      )}>
      <span className={cn(
        'pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200',
        on ? 'translate-x-[18px]' : 'translate-x-0'
      )} />
    </button>
  )
}

const inputBox = 'w-full h-11 rounded-xl border border-border bg-bg/40 px-3 text-[15.5px] text-t-primary placeholder:text-subtle outline-none focus:border-accent/60 transition-colors'

/** One form field as in the v5 Settings design: label and hint stacked above a bordered input. */
function Field({ label, value, onChange, type = 'text', placeholder, readOnly, hint, id, wide }: {
  label: string; value: string; onChange?: (v: string) => void
  type?: string; placeholder?: string; readOnly?: boolean; hint?: string; id?: string
  /** Spans both columns of the field grid. */
  wide?: boolean
}) {
  const [showPwd, setShowPwd] = useState(false)
  const inputType = type === 'password' ? (showPwd ? 'text' : 'password') : type
  const fid = id ?? `f-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
  return (
    <div className={cn('min-w-0', wide && 'sm:col-span-2')}>
      <label htmlFor={fid} className="block text-[14px] font-medium text-t-muted">{label}</label>
      {hint && <p className="text-[13px] text-t-subtle mt-0.5 leading-snug">{hint}</p>}
      <div className="relative mt-1.5">
        <input
          id={fid}
          type={inputType}
          value={value}
          onChange={e => onChange?.(e.target.value)}
          placeholder={placeholder}
          readOnly={readOnly}
          disabled={readOnly}
          className={cn(inputBox, readOnly && 'bg-transparent text-t-muted cursor-default', type === 'password' && 'pr-10')}
        />
        {type === 'password' && (
          <button type="button" onClick={() => setShowPwd(v => !v)} aria-label={showPwd ? t('Hide password') : t('Show password')}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-t-subtle hover:text-t-primary transition-colors">
            {showPwd ? <EyeOff size={14} /> : <Eye size={14} />}
          </button>
        )}
      </div>
    </div>
  )
}

/** Two columns of fields on wide screens, one on a phone. */
function FieldGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3.5 px-4 md:px-5 py-4">{children}</div>
}

/** The short line under a card header that says what the card is for. */
function CardNote({ children }: { children: React.ReactNode }) {
  return <p className="px-4 md:px-5 pt-3.5 text-[14px] text-t-subtle leading-snug">{children}</p>
}

/** Label/value row with read-only content on the right. */
function InfoRow({ label, children, hint }: { label: string; children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 md:px-5 py-3 min-h-[52px]">
      <div className="min-w-0">
        <p className="text-[15px] text-t-muted">{label}</p>
        {hint && <p className="text-[13.5px] text-t-subtle mt-0.5">{hint}</p>}
      </div>
      <div className="shrink-0 ml-auto text-right text-[15.5px] text-t-primary">{children}</div>
    </div>
  )
}

/** Footer strip for a card's actions. */
function CardFooter({ children, note }: { children?: React.ReactNode; note?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 md:px-5 py-3 bg-raised/30 border-t border-border">
      <div className="text-[14px] text-t-muted flex-1 min-w-[200px] leading-snug">{note}</div>
      {children && <div className="flex items-center gap-2 ml-auto">{children}</div>}
    </div>
  )
}

/** A one-line note with a coloured dot, used for non-error banners. */
function Note({ color, children, onClose }: { color: string; children: React.ReactNode; onClose?: () => void }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-border bg-card/70 px-4 py-3 mb-4">
      <span className="w-[7px] h-[7px] rounded-full mt-[7px] shrink-0" style={{ background: color }} />
      <p className="flex-1 text-[15px] text-t-muted leading-relaxed">{children}</p>
      {onClose && (
        <button type="button" onClick={onClose} aria-label={t('Dismiss')} className="text-t-subtle hover:text-t-primary mt-0.5">
          <X size={14} />
        </button>
      )}
    </div>
  )
}

/** Hairlines between a card's rows. */
function Rows({ children }: { children: React.ReactNode }) {
  return <div className="divide-y divide-border">{children}</div>
}

const rowPad = 'md:px-5'

// ── Page ────────────────────────────────────────────────────────────────────

export default function SettingsPage() {
  const [tab, setTab]         = useState<Tab>('account')
  const { lang, setLang }     = useLang()

  // Role (owner-only areas: billing, carrier profile, connections)
  const [myRole, setMyRole] = useState<StaffRole | null>(null)
  const [roleKnown, setRoleKnown] = useState(false)
  // Accounts created before roles existed report no role; they are owners.
  const isOwner = !roleKnown || myRole === null || myRole === 'owner'

  // ── Recurring deductions ──
  const [deds, setDeds]             = useState<RecurringDeduction[]>([])
  const [dedDrivers, setDedDrivers] = useState<ApiDriver[]>([])
  const [dedLoading, setDedLoading] = useState(false)
  const [dedLoaded, setDedLoaded]   = useState(false)
  const [dedLoadFailed, setDedLoadFailed] = useState(false)
  const [dedError, setDedError]     = useState<string | null>(null)
  const [dedBusy, setDedBusy]       = useState<string | null>(null)
  const [newLabel, setNewLabel]     = useState('')
  const [newAmount, setNewAmount]   = useState('')
  const [newScope, setNewScope]     = useState<string>('')   // '' = all drivers

  // Account form
  const [meState, setMeState] = useState<LoadState>('loading')
  const [name,  setName]  = useState('')
  const [phone, setPhone] = useState('')
  const [userEmail, setUserEmail] = useState('')
  const [showPwdForm, setShowPwdForm] = useState(false)
  const [curPwd, setCurPwd] = useState('')
  const [newPwd, setNewPwd] = useState('')
  const [cfmPwd, setCfmPwd] = useState('')
  const [profileSaving, setProfileSaving] = useState(false)
  const [profileMsg, setProfileMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pwdSaving, setPwdSaving] = useState(false)
  const [pwdMsg, setPwdMsg] = useState<{ ok: boolean; text: string } | null>(null)

  // Carrier form — loaded from API
  const [carrierName,    setCarrierName]    = useState('')
  const [dotNumber,      setDotNumber]      = useState('')
  const [mcNumber,       setMcNumber]       = useState('')
  const [dispatchEmail,  setDispatchEmail]  = useState('')
  const [bizAddress,     setBizAddress]     = useState('')
  const [bizPhone,       setBizPhone]       = useState('')
  const [bizEmail,       setBizEmail]       = useState('')
  const [carrierId,      setCarrierId]      = useState('')
  const [gmailConnected, setGmailConnected] = useState(false)
  const [emailProvider,  setEmailProvider]  = useState('gmail')
  // Each mailbox card reloads when the other one connects or disconnects.
  const [outlookVersion, setOutlookVersion] = useState(0)
  const [imapVersion,    setImapVersion]    = useState(0)
  // Outlook or an IMAP mailbox is in use instead of Gmail.
  const otherMailbox = emailProvider === 'imap' || emailProvider === 'outlook'
  const [gmailSwitching, setGmailSwitching] = useState(false)
  const [gmailSwitchError, setGmailSwitchError] = useState<string | null>(null)
  const [gmailStarting, setGmailStarting] = useState(false)
  // Back from Google's sign-in: ?gmail=connected|cancelled|not_owner|no_refresh|address_in_use|failed
  const [gmailOutcome, setGmailOutcome] = useState<string | null>(null)
  const [carrierState,   setCarrierState]   = useState<LoadState>('loading')
  const [carrierSaving,  setCarrierSaving]  = useState(false)
  const [carrierSaved,   setCarrierSaved]   = useState(false)
  const [carrierSaveErr, setCarrierSaveErr] = useState<string | null>(null)
  const carrierLoading = carrierState === 'loading'

  // ELD (read-only summary; connecting happens on the ELD page)
  const [eld, setEld]           = useState<EldStatus | null>(null)
  const [eldState, setEldState] = useState<LoadState>('loading')

  // Billing
  const [sub, setSub]               = useState<Subscription | null>(null)
  const [subState, setSubState]     = useState<LoadState>('loading')
  const [plans, setPlans]           = useState<import('@/lib/api').Plan[]>([])
  const [billingInterval, setBillingInterval] = useState<'monthly' | 'yearly'>('monthly')
  const [checkoutBusy, setCheckoutBusy] = useState(false)
  const [billingBanner, setBillingBanner] = useState<'success' | 'cancelled' | null>(null)

  const loadSubscription = useCallback(() => {
    setSubState('loading')
    api.subscription.get()
      .then((s) => { setSub(s); if (s.interval === 'yearly') setBillingInterval('yearly'); setSubState('ok') })
      .catch(() => setSubState('error'))
    api.plans().then((r) => setPlans(r.plans)).catch(() => {})
  }, [])

  useEffect(() => {
    loadSubscription()

    // Reflect the Stripe redirect result (?billing=success|cancelled) then clean the URL.
    const params = new URLSearchParams(window.location.search)
    // Deep link from the trial banner and the reminder email: /settings?tab=billing
    const want = params.get('tab')
    if (want && TABS.some(x => x.key === want)) setTab(want as Tab)
    const g = params.get('gmail')
    if (g) {
      setGmailOutcome(g)
      setTab('connections')
      params.delete('gmail')
      const qs = params.toString()
      window.history.replaceState({}, '', window.location.pathname + (qs ? `?${qs}` : ''))
    }
    const b = params.get('billing')
    if (b === 'success' || b === 'cancelled') {
      setBillingBanner(b)
      setTab('billing')
      params.delete('billing')
      const qs = params.toString()
      window.history.replaceState({}, '', window.location.pathname + (qs ? `?${qs}` : ''))
    }
  }, [loadSubscription])

  async function startCheckout(tier?: string) {
    setCheckoutBusy(true)
    try {
      const { url } = await api.subscription.checkout(billingInterval, tier)
      if (url) { window.location.href = url; return }
    } catch { /* surfaced by disabled state / banner */ }
    finally { setCheckoutBusy(false) }
  }

  const loadCarrier = useCallback(() => {
    setCarrierState('loading')
    api.carrier.get().then(c => {
      setCarrierId(c.id)
      setCarrierName(c.name ?? '')
      setDotNumber(c.dot_number ?? '')
      setMcNumber(c.mc_number ?? '')
      setDispatchEmail(c.email_address ?? '')
      setBizAddress(c.address ?? '')
      setBizPhone(c.contact_phone ?? '')
      setBizEmail(c.contact_email ?? '')
      setGmailConnected(c.gmail_connected)
      setEmailProvider(c.email_provider || 'gmail')
      setCarrierState('ok')
    }).catch(() => setCarrierState('error'))
  }, [])

  // Gmail's sign-in is kept while Outlook or IMAP is in use, so going back
  // needs no new Google sign-in.
  async function switchBackToGmail() {
    setGmailSwitching(true); setGmailSwitchError(null)
    try {
      const s = await api.mailbox.useGmail()
      setEmailProvider(s.provider)
      setOutlookVersion(v => v + 1)
      setImapVersion(v => v + 1)
    } catch (e) {
      setGmailSwitchError(e instanceof Error && e.message ? e.message : t('Dispatch is still using the other mailbox. Try again in a moment.'))
    } finally { setGmailSwitching(false) }
  }

  // Connect or reconnect Gmail. The address comes from the API so the sign-in
  // is tied to this signed-in owner; the browser then goes to Google.
  async function connectGmail() {
    setGmailStarting(true); setGmailSwitchError(null)
    try {
      const { url } = await api.mailbox.gmailStart({
        email: dispatchEmail || undefined,
        back_to: window.location.origin,
      })
      window.location.href = url
    } catch (e) {
      setGmailSwitchError(e instanceof Error && e.message ? e.message : t('Couldn’t start the Google sign-in. Try again in a moment.'))
      setGmailStarting(false)
    }
  }

  const loadMe = useCallback(() => {
    setMeState('loading')
    api.me().then(u => {
      setName(u.full_name ?? '')
      setPhone(u.phone ?? '')
      setUserEmail(u.email ?? '')
      setMyRole(u.role ?? null)
      setRoleKnown(true)
      setMeState('ok')
    }).catch(() => setMeState('error'))
  }, [])

  const loadEld = useCallback(() => {
    setEldState('loading')
    api.eld.status()
      .then(s => { setEld(s); setEldState('ok') })
      .catch(() => { setEld(null); setEldState('error') })
  }, [])

  useEffect(() => { loadCarrier(); loadMe(); loadEld() }, [loadCarrier, loadMe, loadEld])

  async function saveProfile() {
    setProfileSaving(true)
    setProfileMsg(null)
    try {
      const r = await api.updateMe({ full_name: name, phone })
      setName(r.full_name)
      setPhone(r.phone ?? '')
      setProfileMsg({ ok: true, text: r.changed.length ? t('Saved') : t('Nothing to change') })
    } catch (e) {
      setProfileMsg({ ok: false, text: e instanceof Error ? e.message : t('Could not save') })
    } finally {
      setProfileSaving(false)
    }
  }

  async function changePassword() {
    setPwdMsg(null)
    if (newPwd.length < 8) { setPwdMsg({ ok: false, text: t('Use at least 8 characters') }); return }
    if (newPwd !== cfmPwd) { setPwdMsg({ ok: false, text: t('The new passwords do not match') }); return }
    setPwdSaving(true)
    try {
      await api.changePassword(curPwd, newPwd)
      setShowPwdForm(false)
      setCurPwd(''); setNewPwd(''); setCfmPwd('')
      setPwdMsg({ ok: true, text: t('Password updated') })
    } catch (e) {
      setPwdMsg({ ok: false, text: e instanceof Error ? e.message : t('Could not update the password') })
    } finally {
      setPwdSaving(false)
    }
  }

  async function saveCarrier() {
    setCarrierSaving(true)
    setCarrierSaveErr(null)
    try {
      await api.carrier.update({
        name: carrierName, dot_number: dotNumber, mc_number: mcNumber, email_address: dispatchEmail,
        address: bizAddress, contact_phone: bizPhone, contact_email: bizEmail,
      })
      setCarrierSaved(true)
      setTimeout(() => setCarrierSaved(false), 2000)
    } catch (e) {
      setCarrierSaveErr(e instanceof Error ? e.message : t('Could not save'))
    } finally {
      setCarrierSaving(false)
    }
  }

  useEffect(() => {
    if (tab !== 'deductions' || dedLoaded || dedLoading) return
    setDedLoading(true)
    Promise.all([api.recurringDeductions.list(), api.drivers()])
      .then(([d, drv]) => { setDeds(d); setDedDrivers(drv); setDedError(null); setDedLoadFailed(false) })
      .catch(() => setDedLoadFailed(true))
      .finally(() => { setDedLoading(false); setDedLoaded(true) })
  }, [tab, dedLoaded, dedLoading])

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

  const current = TABS.find(x => x.key === tab) ?? TABS[0]
  const ownerNote = t('Only an owner can change this.')
  const initials = name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase() || '?'
  const activeTotal = deds.filter(d => d.active).reduce((sum, d) => sum + d.amount, 0)

  const carrierError = (
    <ErrorBanner
      title={t('Your company details didn’t load')}
      body={t('Nothing was changed. Try again in a moment.')}
      onRetry={loadCarrier}
    />
  )

  return (
    <div className="h-[calc(100vh-56px)] overflow-y-auto">
      <div className="px-4 sm:px-8 py-7 max-w-[1400px]">
        <PageHeader
          eyebrow={carrierName || t('Settings')}
          title={t('Settings')}
          subtitle={t('Your account, your team, billing and how the AI works for you.')}
        />

        <div className="grid grid-cols-1 lg:grid-cols-[200px_minmax(0,1fr)] gap-x-10">
          {/* Section index: chips that scroll sideways on a phone, a quiet list on wide screens */}
          <nav aria-label={t('Settings sections')} className="min-w-0">
            <div className="lg:hidden">
              <Chips
                label={t('Settings sections')}
                value={tab}
                onChange={k => setTab(k as Tab)}
                items={TABS.map(x => ({ key: x.key, label: t(x.label) /* i18n-ok: every tab label is in settings.json */ }))}
              />
            </div>
            <div className="hidden lg:block lg:sticky lg:top-0">
              <p className="eyebrow px-1 mb-2 mt-1">{t('Sections')}</p>
              <div className="flex flex-col gap-1">
                {TABS.map(x => {
                  const active = tab === x.key
                  return (
                    <button key={x.key} type="button" onClick={() => setTab(x.key)}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'relative text-left rounded-lg px-3 py-2 text-[15.5px] transition-colors whitespace-nowrap',
                        active ? 'bg-raised/70 text-accent font-medium shadow-[inset_2px_0_0_rgb(var(--accent))]' : 'text-t-muted hover:text-t-primary hover:bg-raised/50'
                      )}>
                      {t(x.label) /* i18n-ok: every tab label is in settings.json */}
                    </button>
                  )
                })}
              </div>
            </div>
          </nav>

          <div className="min-w-0 max-w-[780px]">
            <div className="mt-6 lg:mt-0 mb-5 px-1">
              <h2 className="font-display text-[27px] leading-tight text-t-primary">{t(current.label) /* i18n-ok */}</h2>
              <p className="text-[15px] text-t-subtle mt-1">{t(current.blurb) /* i18n-ok: every blurb is in settings.json */}</p>
            </div>

            <div className="flex flex-col gap-4">

            {/* ── Account ── */}
            {tab === 'account' && (<>
              {meState === 'error' && (
                <ErrorBanner
                  title={t('Your profile didn’t load')}
                  body={t('Nothing was changed. Try again in a moment.')}
                  onRetry={loadMe}
                />
              )}
              <ListCard title={t('Profile')}>
                {meState === 'loading' ? <SkeletonRows n={3} /> : meState === 'error' ? (
                  <EmptyState title={t('Profile unavailable')} body={t('Your details will show here once they load.')} />
                ) : (<>
                  <Row
                    className={rowPad}
                    leading={<Avatar initials={initials} ring={tone.accent} size={44} />}
                    title={<span className="text-[16.5px]">{name || '—'}</span>}
                    subtitle={userEmail}
                  />
                  <div className="border-t border-border">
                    <FieldGrid>
                      <Field label={t('Full name')} value={name} onChange={setName} placeholder={t('Your name')} />
                      <Field label={t('Phone number')} value={phone} onChange={setPhone} placeholder="+1 (555) ..." />
                      <Field label={t('Email')} value={userEmail} readOnly hint={t('Contact support to change your login email')} wide />
                    </FieldGrid>
                  </div>
                  <CardFooter note={profileMsg ? <StatusDot color={profileMsg.ok ? tone.success : tone.error} label={profileMsg.text} /> : undefined}>
                    <button type="button" onClick={saveProfile} disabled={profileSaving || !name.trim()} className={btn.primary}>
                      {profileSaving ? t('Saving…') : t('Save changes')}
                    </button>
                  </CardFooter>
                </>)}
              </ListCard>

              <ListCard title={t('Security')}>
                {!showPwdForm ? (
                  <Row
                    className={rowPad}
                    title={t('Password')}
                    subtitle={pwdMsg?.ok ? <StatusDot color={tone.success} label={pwdMsg.text} /> : t('Change your login password')}
                    trailing={
                      <button type="button" onClick={() => { setShowPwdForm(true); setPwdMsg(null) }} className="text-[15px] font-normal text-accent hover:underline">
                        {t('Change ›')}
                      </button>
                    }
                  />
                ) : (<>
                  <FieldGrid>
                    <Field label={t('Current password')} value={curPwd} onChange={setCurPwd} type="password" wide />
                    <Field label={t('New password')} value={newPwd} onChange={setNewPwd} type="password" placeholder={t('At least 8 characters')} />
                    <Field label={t('Confirm new password')} value={cfmPwd} onChange={setCfmPwd} type="password" />
                  </FieldGrid>
                  <CardFooter note={pwdMsg && !pwdMsg.ok ? <StatusDot color={tone.error} label={pwdMsg.text} /> : undefined}>
                    <button type="button" onClick={() => { setShowPwdForm(false); setPwdMsg(null); setCurPwd(''); setNewPwd(''); setCfmPwd('') }}
                      className={btn.secondary}>
                      {t('Cancel')}
                    </button>
                    <button type="button" onClick={changePassword} disabled={pwdSaving || !curPwd || !newPwd || !cfmPwd} className={btn.primary}>
                      {pwdSaving ? t('Updating…') : t('Update password')}
                    </button>
                  </CardFooter>
                </>)}
              </ListCard>

              <ListCard title={t('Language')}>
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 md:px-5 py-3 min-h-[52px]">
                  <p className="text-[15px] text-t-muted min-w-0 flex-1">
                    {t('Screens in this browser. Emails to brokers always go out in English.')}
                  </p>
                  <div className="inline-flex gap-1 p-1 rounded-full border border-border bg-bg/40" role="group" aria-label={t('Language')}>
                    {LANGS.map(({ key, label }) => (
                      <button key={key} type="button" lang={key} onClick={() => setLang(key)} aria-pressed={lang === key}
                        className={cn(
                          'px-3.5 py-1.5 rounded-full text-[14.5px] transition-colors',
                          lang === key ? 'bg-raised text-t-primary font-medium' : 'text-t-muted hover:text-t-primary'
                        )}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </ListCard>
            </>)}

            {/* ── Team ── */}
            {tab === 'team' && <TeamSettings />}

            {/* ── Billing ── */}
            {tab === 'billing' && (<>
              {billingBanner && (
                <Note color={billingBanner === 'success' ? tone.success : tone.muted} onClose={() => setBillingBanner(null)}>
                  {billingBanner === 'success'
                    ? t('Payment received. Your subscription is active.')
                    : t('Checkout was cancelled. No charge was made.')}
                </Note>
              )}

              {subState === 'error' && (
                <ErrorBanner
                  title={t('Billing is unavailable')}
                  body={t('We could not load your subscription. Try again in a moment.')}
                  onRetry={loadSubscription}
                />
              )}

              {subState === 'loading' ? (
                <ListCard title={t('Current plan')}><SkeletonRows n={4} /></ListCard>
              ) : !sub ? (
                subState === 'error' ? null : (
                  <ListCard title={t('Current plan')}>
                    <EmptyState title={t('Billing is unavailable')} body={t('We could not load your subscription. Try again in a moment.')} />
                  </ListCard>
                )
              ) : (<>
                {sub.needs_renewal && (
                  <Note color={tone.error}>{t('Your subscription is past due. Renew below to restore full access.')}</Note>
                )}

                <ListCard title={t('Current plan')}>
                  <div className="px-4 md:px-5 py-5 border-b border-border">
                    <p className="font-display text-[34px] md:text-[40px] leading-none text-t-primary">{sub.plan?.name ?? (sub.tier.charAt(0).toUpperCase() + sub.tier.slice(1))}</p>
                    {sub.plan && <p className="text-[15px] text-t-muted mt-2">{sub.plan.truck_range} · {sub.plan.blurb}</p>}
                  </div>
                  <Rows>
                    <InfoRow label={t('Status')}>
                      {(() => {
                        const s = SUB_STATUS[sub.tier === 'trial' ? 'trial' : sub.status] ?? SUB_STATUS.active
                        return <StatusDot color={s.color} label={t(s.label) /* i18n-ok: labels are in common.json */} />
                      })()}
                    </InfoRow>
                    <InfoRow
                      label={sub.status === 'past_due' ? t('Expired') : t('Renews')}
                      hint={sub.days_remaining != null && sub.status === 'active' ? (sub.days_remaining === 1 ? t('1 day left') : t('{n} days left', { n: sub.days_remaining })) : undefined}
                    >
                      {fmtDate(sub.current_period_end)}
                    </InfoRow>
                    <InfoRow
                      label={t('Billing')}
                      hint={(() => {
                        const free = sub.plan
                          ? Math.round((sub.plan.monthly_price * 12 - sub.plan.yearly_price) / sub.plan.monthly_price)
                          : 2
                        if (free <= 0) return undefined
                        const n = (lang === 'es' ? NUM_WORDS_ES[free] : NUM_WORDS[free]) ?? free
                        return billingInterval === 'yearly'
                          ? <span className="text-accent">{free === 1 ? t('Yearly billing, you save about one month') : t('Yearly billing, you save about {n} months', { n })}</span>
                          : (free === 1 ? t('Pay yearly and save about one month') : t('Pay yearly and save about {n} months', { n }))
                      })()}
                    >
                      <div className="inline-flex gap-1 p-1 rounded-full border border-border bg-bg/40" role="group" aria-label={t('Billing period')}>
                        {(['monthly', 'yearly'] as const).map((opt) => (
                          <button key={opt} type="button" onClick={() => setBillingInterval(opt)} aria-pressed={billingInterval === opt}
                            className={cn(
                              'px-3.5 py-1.5 rounded-full text-[14.5px] transition-colors',
                              billingInterval === opt ? 'bg-raised text-t-primary font-medium' : 'text-t-muted hover:text-t-primary'
                            )}>
                            {opt === 'monthly' ? t('Monthly') : t('Yearly')}
                          </button>
                        ))}
                      </div>
                    </InfoRow>
                    {sub.plan && (
                      <InfoRow label={t('Price')} hint={billingInterval === 'yearly' ? t('Billed ${price} a year', { price: sub.plan.yearly_price.toLocaleString('en-US') }) : t('Billed monthly')}>
                        <span className="font-display text-[27px] leading-none tabular-nums">
                          ${billingInterval === 'monthly' ? sub.plan.monthly_price : Math.round(sub.plan.yearly_price / 12)}
                        </span>
                        <span className="text-[14.5px] text-t-muted"> {t('/mo')}</span>
                      </InfoRow>
                    )}
                  </Rows>
                  <CardFooter note={
                    !sub.billing_enabled ? t('Online billing is being finalized. Contact support to activate a plan.')
                    : !isOwner ? ownerNote : undefined
                  }>
                    <button
                      type="button"
                      onClick={() => startCheckout()}
                      disabled={checkoutBusy || !sub.billing_enabled || !isOwner}
                      className={btn.primary}
                    >
                      {checkoutBusy && <Loader2 size={14} className="animate-spin" />}
                      {checkoutBusy ? t('Starting checkout…')
                        : sub.needs_renewal ? t('Renew subscription')
                        : sub.tier === 'trial' ? t('Choose a plan')
                        : billingInterval === 'yearly' ? t('Manage billing · Annual') : t('Manage billing · Monthly')}
                    </button>
                  </CardFooter>
                </ListCard>

                {plans.length > 0 && (
                  <ListCard title={t('Change plan')} count={plans.length}>
                    <Rows>
                      {plans.map((p) => {
                        const isCurrent = p.id === sub.tier
                        const price = billingInterval === 'yearly' ? Math.round(p.yearly_price / 12) : p.monthly_price
                        return (
                          <Row
                            key={p.id}
                            className={cn('min-h-[60px]', rowPad)}
                            title={p.name}
                            subtitle={`${p.truck_range} · ${p.blurb}`}
                            trailing={<span><span className="font-display text-[19.5px]">${price}</span><span className="text-[13.5px] text-t-muted font-normal"> {t('/mo')}</span></span>}
                            trailingSub={isCurrent
                              ? <StatusDot color={tone.success} label={t('Current plan')} />
                              : (
                                <button
                                  type="button"
                                  onClick={() => startCheckout(p.id)}
                                  disabled={checkoutBusy || !sub.billing_enabled || !isOwner}
                                  className="text-[14.5px] text-accent hover:underline disabled:opacity-40 disabled:no-underline"
                                >
                                  {t('Select ›')}
                                </button>
                              )}
                          />
                        )
                      })}
                    </Rows>
                  </ListCard>
                )}
              </>)}
            </>)}

            {/* ── Recurring deductions ── */}
            {tab === 'deductions' && (<>
              <p className="text-[15px] text-t-muted leading-relaxed px-1">
                {t('These are the real amounts your settlements use. The dispatch fee comes off gross first at each driver’s own rate, then actual fleet-card fuel, then the charges below. Nothing on a settlement is estimated — if a charge is not listed here, it is not deducted.')}
              </p>

              {dedLoadFailed && (
                <ErrorBanner
                  title={t('Deductions didn’t load')}
                  body={t('Nothing was changed. Try again in a moment.')}
                  onRetry={() => { setDedLoadFailed(false); setDedLoaded(false) }}
                />
              )}
              {dedError && (
                <ErrorBanner title={t('That change didn’t save')} body={dedError} />
              )}

              <ListCard
                title={t('Charges')}
                count={dedLoading || dedLoadFailed ? undefined : deds.length}
              >
                {dedLoading ? <SkeletonRows n={3} /> : dedLoadFailed ? (
                  <EmptyState title={t('Deductions unavailable')} body={t('Your charges will show here once they load.')} />
                ) : deds.length === 0 ? (
                  <EmptyState
                    title={t('No recurring deductions yet')}
                    body={t('Settlements will apply only the dispatch fee and fuel until you add some.')}
                  />
                ) : (
                  <div>
                    {/* desktop column headers */}
                    <div className="hidden md:grid grid-cols-[minmax(0,1fr)_160px_128px_64px_40px] items-center gap-3 px-5 py-2.5 border-b border-border">
                      <span className="eyebrow">{t('Charge')}</span>
                      <span className="eyebrow">{t('Applies to')}</span>
                      <span className="eyebrow text-right">{t('Amount')}</span>
                      <span className="eyebrow text-center">{t('Active')}</span>
                      <span />
                    </div>
                    <div className="divide-y divide-border">
                      {deds.map(d => {
                        const drv = dedDrivers.find(x => x.id === d.driver_id)
                        const busy = dedBusy === d.id
                        const scope = d.scope === 'driver'
                          ? <span className="text-t-primary">{drv?.full_name ?? t('One driver')}</span>
                          : <span className="text-t-muted">{t('All drivers')}</span>
                        return (
                          <div key={d.id} className={cn('px-4 md:px-5 py-2.5 md:py-1.5', !d.active && 'opacity-70')}>
                            <div className="grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_160px_128px_64px_40px] items-center gap-x-3 gap-y-1.5">
                              <input
                                defaultValue={d.label}
                                onBlur={e => {
                                  const v = e.target.value.trim()
                                  if (v && v !== d.label) saveDeduction(d.id, { label: v })
                                }}
                                aria-label={t('Charge name for {label}', { label: d.label })}
                                className="w-full h-9 bg-transparent text-[15.5px] text-t-primary outline-none rounded-lg px-2 -ml-2 border border-transparent hover:bg-raised/60 focus:bg-raised focus:border-accent/50"
                              />
                              <div className="hidden md:block text-[15px] truncate">{scope}</div>
                              <div className="hidden md:flex items-center justify-end whitespace-nowrap">
                                <span className="text-t-subtle">$</span>
                                <AmountInput key={d.amount} d={d} onSave={v => saveDeduction(d.id, { amount: v })} />
                              </div>
                              <div className="hidden md:flex justify-center">
                                <Toggle on={d.active} label={t('{label} active', { label: d.label })} onToggle={() => saveDeduction(d.id, { active: !d.active })} />
                              </div>
                              <div className="flex justify-end">
                                <button
                                  type="button"
                                  onClick={() => removeDeduction(d.id)}
                                  disabled={busy}
                                  aria-label={t('Remove {label}', { label: d.label })}
                                  className="p-1.5 rounded-md text-t-subtle hover:text-danger hover:bg-raised transition-colors disabled:opacity-40"
                                >
                                  {busy ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                                </button>
                              </div>
                              {/* phone: second line with who it applies to, the amount and the switch */}
                              <div className="md:hidden col-span-2 flex items-center gap-3 text-[14px]">
                                <span className="flex-1 min-w-0 truncate">{scope}</span>
                                <span className="flex items-center whitespace-nowrap">
                                  <span className="text-t-subtle">$</span>
                                  <AmountInput key={d.amount} d={d} onSave={v => saveDeduction(d.id, { amount: v })} />
                                </span>
                                <Toggle on={d.active} label={t('{label} active', { label: d.label })} onToggle={() => saveDeduction(d.id, { active: !d.active })} />
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                    <CardFooter note={t('Only active charges count toward the total.')}>
                      <span className="text-[14px] text-t-muted">{t('Total per settlement')}</span>
                      <span className="font-display text-[22px] text-t-primary tabular-nums">${fmtMoney(activeTotal)}</span>
                    </CardFooter>
                  </div>
                )}
              </ListCard>

              <ListCard title={t('Add a charge')}>
                <div className="px-4 md:px-5 py-4">
                  <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_128px_192px] gap-3">
                    <div>
                      <label htmlFor="ded-label" className="block text-[14px] font-medium text-t-muted mb-1.5">{t('Charge name')}</label>
                      <input
                        id="ded-label" value={newLabel} onChange={e => setNewLabel(e.target.value)}
                        placeholder={t('Trailer rental')} className={inputBox}
                      />
                    </div>
                    <div>
                      <label htmlFor="ded-amount" className="block text-[14px] font-medium text-t-muted mb-1.5">{t('Amount ($)')}</label>
                      <input
                        id="ded-amount" type="number" min="0" step="0.01"
                        value={newAmount} onChange={e => setNewAmount(e.target.value)}
                        placeholder="0.00" className={cn(inputBox, 'tabular-nums')}
                      />
                    </div>
                    <div>
                      <label htmlFor="ded-scope" className="block text-[14px] font-medium text-t-muted mb-1.5">{t('Applies to')}</label>
                      <select
                        id="ded-scope" value={newScope} onChange={e => setNewScope(e.target.value)}
                        className={inputBox}
                      >
                        <option value="">{t('All drivers')}</option>
                        {dedDrivers.map(d => (
                          <option key={d.id} value={d.id}>{d.full_name}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
                <CardFooter note={t('Applies from the next settlement onward. A charge set for one driver replaces the all-drivers charge with the same name.')}>
                  <button
                    type="button" onClick={addDeduction}
                    disabled={!newLabel.trim() || newAmount === '' || dedBusy === 'new'}
                    className={btn.primary}
                  >
                    {dedBusy === 'new' ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                    {t('Add charge')}
                  </button>
                </CardFooter>
              </ListCard>
            </>)}

            {/* ── Notifications ── */}
            {tab === 'notifications' && (<>
              <ListCard title={t('Alerts')}>
                <Rows>
                  <Row
                    className={rowPad}
                    title={t('Approval alerts')}
                    subtitle={bizEmail
                      ? t('Emailed to {email} whenever a draft is waiting for your review', { email: bizEmail })
                      : t('Emailed to your carrier contact address whenever a draft is waiting for your review')}
                    trailingSub={<StatusDot color={tone.success} label={t('On')} />}
                  />
                  <Row
                    className={rowPad}
                    title={t('Live updates')}
                    subtitle={t('Approvals, inbox and the fleet map refresh on their own while the dashboard is open')}
                    trailingSub={<StatusDot color={tone.success} label={t('On')} />}
                  />
                </Rows>
                <CardFooter note={t('Alerts go to the contact email on the Carrier tab. Change that address to change where they arrive.')}>
                  <button type="button" onClick={() => setTab('carrier')} className="text-[14.5px] text-accent hover:underline inline-flex items-center gap-1">
                    {t('Carrier')} <ChevronRight size={14} />
                  </button>
                </CardFooter>
              </ListCard>
            </>)}

            {/* ── AI Pipeline ── */}
            {tab === 'ai' && (<>
              <ListCard title={t('Automatic replies')}>
                <Row
                  className={rowPad}
                  title={t('Routine broker emails are answered for you')}
                  subtitle={t('The three kinds marked Auto-send below are answered right away. The AI never agrees to a rate.')}
                  trailingSub={<StatusDot color={tone.success} label={t('On')} />}
                />
              </ListCard>

              <ListCard title={t('Auto-reply allowlist')}>
                <Rows>
                  {[
                    { label: 'Info request', on: true },
                    { label: 'Check call',   on: true },
                    { label: 'Doc request',  on: true },
                    { label: 'Load offer',   on: false },
                    { label: 'Rate confirm', on: false },
                  ].map(i => (
                    <Row key={i.label}
                      className={rowPad}
                      title={t(i.label) /* i18n-ok: every label is in settings.json */}
                      subtitle={i.on ? t('Sent without manual review') : t('Always goes to the approval queue')}
                      trailingSub={<StatusDot color={i.on ? tone.success : tone.muted} label={i.on ? t('Auto-send') : t('Needs approval')} />}
                    />
                  ))}
                </Rows>
              </ListCard>

              <ListCard title={t('Model')}>
                <InfoRow label={t('AI model')} hint={t('Classifier and reply agent')}>Gemini 2.5 Flash</InfoRow>
              </ListCard>
            </>)}

            {/* ── Carrier ── */}
            {tab === 'carrier' && (<>
              {carrierState === 'error' && carrierError}
              {carrierSaveErr && <ErrorBanner title={t('That change didn’t save')} body={carrierSaveErr} />}
              {carrierState === 'loading' ? (<>
                <ListCard title={t('Company')}><SkeletonRows n={4} /></ListCard>
                <ListCard title={t('Business information')}><SkeletonRows n={3} /></ListCard>
              </>) : carrierState === 'error' ? (
                <ListCard title={t('Company')}>
                  <EmptyState title={t('Company details unavailable')} body={t('Your company details will show here once they load.')} />
                </ListCard>
              ) : (<>
                <ListCard title={t('Company')}>
                  <FieldGrid>
                    <Field label={t('Company name')} value={carrierName} onChange={setCarrierName} readOnly={!isOwner} wide />
                    <Field label={t('DOT number')} value={dotNumber} onChange={setDotNumber} readOnly={!isOwner} />
                    <Field label={t('MC number')} value={mcNumber} onChange={setMcNumber} readOnly={!isOwner} />
                    <Field label={t('Dispatch email')} value={dispatchEmail} onChange={setDispatchEmail} readOnly={!isOwner} wide
                      hint={t('The Gmail inbox where broker emails arrive. Must match your Gmail connection.')} />
                  </FieldGrid>
                </ListCard>

                <ListCard title={t('Business information')}>
                  <CardNote>{t('Printed on pay stubs and settlement statements.')}</CardNote>
                  <FieldGrid>
                    <Field label={t('Business address')} value={bizAddress} onChange={setBizAddress} readOnly={!isOwner} wide
                      placeholder="123 Main St, Suite 4, Columbus, OH 43215" />
                    <Field label={t('Business phone')} value={bizPhone} onChange={setBizPhone} readOnly={!isOwner} placeholder="+1 (555) 555-0100" />
                    <Field label={t('Business email')} value={bizEmail} onChange={setBizEmail} readOnly={!isOwner} placeholder="office@yourcompany.com" />
                  </FieldGrid>
                  <CardFooter note={!isOwner ? ownerNote : carrierSaved ? <StatusDot color={tone.success} label={t('Saved')} /> : t('Saves the company and business details together.')}>
                    <button type="button" onClick={saveCarrier} disabled={carrierSaving || !isOwner} className={btn.primary}>
                      {carrierSaving && <Loader2 size={14} className="animate-spin" />}
                      {carrierSaving ? t('Saving…') : carrierSaved ? t('Saved') : t('Save changes')}
                    </button>
                  </CardFooter>
                </ListCard>

                <BrandingCard isOwner={isOwner} ownerNote={ownerNote} />
              </>)}
            </>)}

            {/* ── Connections ── */}
            {tab === 'connections' && (<>
              {gmailOutcome && (
                <Note color={gmailOutcome === 'connected' ? tone.success : gmailOutcome === 'cancelled' ? tone.muted : tone.error} onClose={() => setGmailOutcome(null)}>
                  {gmailOutcome === 'connected' ? t('Gmail is connected. Dispatch is reading the inbox now.')
                    : gmailOutcome === 'cancelled' ? t('The Google sign-in was cancelled. Nothing changed.')
                    : gmailOutcome === 'not_owner' ? t('Only the account owner can connect Gmail. Nothing changed.')
                    : gmailOutcome === 'no_refresh' ? t('Google didn’t give Dispatch lasting access. Remove Olink Dispatch from your Google account’s third-party access, then connect again.')
                    : gmailOutcome === 'address_in_use' ? t('That Gmail address is already connected to another carrier in Dispatch. Nothing changed. Connect a different Gmail, or contact support if it is yours.')
                    : t('Gmail couldn’t be connected. Nothing changed. Try again in a moment.')}
                </Note>
              )}
              {carrierState === 'error' && carrierError}
              <ListCard title={t('Email')}>
                <Row
                  className={cn('min-h-[64px]', rowPad)}
                  leading={<span className="w-9 h-9 rounded-lg bg-raised flex items-center justify-center shrink-0"><Mail size={16} className="text-t-muted" /></span>}
                  title="Gmail"
                  subtitle={carrierLoading ? t('Checking…')
                    : carrierState === 'error' ? t('Couldn’t check the Gmail connection')
                    : otherMailbox
                      ? t('Not in use while another mailbox is connected')
                    : gmailConnected
                      ? (dispatchEmail
                        ? t('Watching {email} for broker emails', { email: dispatchEmail })
                        : t('Watching your dispatch inbox for broker emails'))
                      : t('Connect Gmail so the AI agent can process broker emails automatically')}
                  trailingSub={carrierState !== 'ok' ? undefined : (
                    otherMailbox
                      ? <StatusDot color={tone.muted} label={t('Not in use')} />
                      : <StatusDot color={gmailConnected ? tone.success : tone.error} label={gmailConnected ? t('Connected') : t('Not connected')} />
                  )}
                />
                {(!isOwner || carrierState === 'ok') && <CardFooter note={!isOwner ? ownerNote : carrierState === 'ok' && otherMailbox ? undefined : carrierState === 'ok' && gmailConnected ? t('Reconnect only if you changed your Google password or revoked access.') : undefined}>
                  {isOwner && carrierState === 'ok' && (otherMailbox && gmailConnected ? (<>
                    {gmailSwitchError && <span role="alert" className="text-[14px] text-danger mr-auto">{gmailSwitchError}</span>}
                    <button type="button" className={btn.secondary} disabled={gmailSwitching} onClick={switchBackToGmail}>
                      {gmailSwitching && <Loader2 size={14} className="animate-spin" />}
                      {t('Switch back to Gmail')}
                    </button>
                  </>) : (
<>
                    {gmailSwitchError && <span role="alert" className="text-[14px] text-danger mr-auto">{gmailSwitchError}</span>}
                    <button
                      type="button"
                      disabled={gmailStarting || !carrierId}
                      onClick={connectGmail}
                      className={gmailConnected ? btn.secondary : btn.primary}
                    >
                      {gmailStarting && <Loader2 size={14} className="animate-spin" />}
                      {otherMailbox ? t('Switch back to Gmail') : gmailConnected ? t('Reconnect Gmail') : t('Connect Gmail')}
                    </button>
                  </>))}
                </CardFooter>}
              </ListCard>
              <p className="text-[14px] text-t-subtle px-1 -mt-1 leading-relaxed">
                {t('Required permissions: read, send, and modify Gmail messages. Olink Dispatch only reads broker-related emails — it does not access personal messages.')}
              </p>

              <OutlookMailbox
                isOwner={isOwner}
                ownerNote={ownerNote}
                version={outlookVersion}
                onChange={s => { setEmailProvider(s.provider); setImapVersion(v => v + 1) }}
              />

              <OtherMailbox
                isOwner={isOwner}
                ownerNote={ownerNote}
                version={imapVersion}
                onChange={s => { setEmailProvider(s.provider); setOutlookVersion(v => v + 1) }}
              />

              <QuickbooksCard canConnect={isOwner || myRole === 'accountant'} />

              <TruckstopCard isOwner={isOwner} ownerNote={ownerNote} />

              {eldState === 'error' && (
                <ErrorBanner
                  title={t('The ELD status didn’t load')}
                  body={t('Nothing was changed. Try again in a moment.')}
                  onRetry={loadEld}
                />
              )}
              <ListCard
                title={t('ELD')}
                right={<Link href="/eld" className="text-[14.5px] text-accent hover:underline">{t('Open ELD')} ›</Link>}
              >
                <Row
                  className={cn('min-h-[64px]', rowPad)}
                  href="/eld"
                  leading={<span className="w-9 h-9 rounded-lg bg-raised flex items-center justify-center shrink-0"><Radio size={16} className="text-t-muted" /></span>}
                  title={eld?.provider ? `ELD · ${eld.provider}` : 'ELD'}
                  subtitle={eldState === 'loading' ? t('Checking…')
                    : eldState === 'error' ? t('Couldn’t check the ELD connection')
                    : eld?.connected
                      ? (eld.last_sync ? t('Last synced {date}', { date: fmtDate(eld.last_sync) }) : t('Connected, not synced yet'))
                      : t('Driver location comes from the driver app until an ELD is connected')}
                  trailingSub={eldState !== 'ok' ? undefined : (
                    <StatusDot color={eld?.connected ? tone.success : tone.muted} label={eld?.connected ? t('Connected') : t('Not connected')} />
                  )}
                />
              </ListCard>
            </>)}

            </div>
            <div className="h-10" />
          </div>
        </div>
      </div>
    </div>
  )
}

/** The amount of a charge, saved when the field loses focus. */
function AmountInput({ d, onSave }: { d: RecurringDeduction; onSave: (v: number) => void }) {
  return (
    <input
      type="number" min="0" step="0.01"
      defaultValue={d.amount}
      onBlur={e => {
        const v = Number(e.target.value)
        if (Number.isFinite(v) && v >= 0 && v !== d.amount) onSave(v)
      }}
      aria-label={t('Amount for {label}', { label: d.label })}
      className="w-24 h-9 bg-transparent text-t-primary text-right tabular-nums outline-none rounded-lg px-2 border border-transparent hover:bg-raised/60 focus:bg-raised focus:border-accent/50"
    />
  )
}
