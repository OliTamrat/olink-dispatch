'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, BadgeCheck, Ban, ChevronRight, Loader2, ShieldAlert, ShieldCheck, ShieldQuestion, Star } from 'lucide-react'
import Modal from '@/components/Modal'
import { btn } from '@/components/ui'
import { cn } from '@/lib/utils'
import { t, dateLocale } from '@/lib/i18n'
import {
  api,
  type ApiBroker, type BrokerFmcsa, type BrokerInput, type BrokerVerification, type FmcsaStatus,
  type LoadBroker, type StaffRole,
} from '@/lib/api'

/**
 * Brokers: the saved record, its FMCSA check and whether the office trusts it.
 *
 * The FMCSA verdict and its reasons come from the server (services/fmcsa.py),
 * which reads FMCSA's own registry. Nothing here is guessed: with no FMCSA key
 * on the server the check says so, and a broker never checked says "Not
 * checked". Verified and blocked are the office's own call, written to the
 * audit log; a blocked broker's mail is held by the inbox.
 */

/** Roles the server lets save, edit, verify, block and check brokers (OPS). */
export const BROKER_EDITORS: StaffRole[] = ['owner', 'dispatcher']

type Tone = 'ok' | 'warn' | 'bad' | 'muted'
const TONE_CLS: Record<Tone, string> = {
  ok: 'border-success/40 bg-success/10 text-success',
  warn: 'border-warning/40 bg-warning/10 text-warning',
  bad: 'border-danger/40 bg-danger/10 text-danger',
  muted: 'border-border bg-raised/60 text-t-muted',
}

export function fmcsaTone(s: FmcsaStatus | null | undefined): Tone {
  return s === 'ok' ? 'ok' : s === 'warning' ? 'warn' : s === 'bad' || s === 'not_found' ? 'bad' : 'muted'
}

export function fmcsaLabel(s: FmcsaStatus | null | undefined): string {
  switch (s) {
    case 'ok': return t('FMCSA: authorized')
    case 'warning': return t('FMCSA: check this')
    case 'bad': return t('FMCSA: not authorized')
    case 'not_found': return t('FMCSA: no record')
    case 'error': return t('FMCSA didn’t answer')
    case 'not_configured': return t('FMCSA check off')
    default: return t('Not checked')
  }
}

export function verificationLabel(v: BrokerVerification, blocked?: boolean): string {
  if (blocked || v === 'blocked') return t('Blocked')
  return v === 'verified' ? t('Verified') : t('Not verified')
}

/**
 * The server writes FMCSA reasons in English (services/fmcsa.py). These are
 * its fixed sentences, so Spanish readers get them through t(); the two with
 * a number or date in them are matched by shape. Anything else shows as is.
 */
const FIXED_REASONS = [
  'FMCSA says it is not allowed to operate.',
  'Its USDOT registration is inactive.',
  'It has carrier authority but no active broker authority. A carrier selling you a load it booked is a double-brokering sign.',
  'It has no active broker authority.',
  'FMCSA didn’t say whether it holds broker authority.',
  'FMCSA didn’t say whether it is allowed to operate.',
  'No broker bond is on file.',
  'Allowed to operate, with active broker authority.',
  'Enter an MC or DOT number to check.',
  'FMCSA checks aren’t switched on for this account yet.',
  'FMCSA didn’t answer. Try again in a few minutes.',
]
export function reasonText(r: string): string {
  const plain = r.replace(/'/g, '’')
  if (FIXED_REASONS.includes(plain)) return t(plain) // i18n-ok: every FIXED_REASONS line is in brokers.json
  let m = /^FMCSA has no record for (.+)\.$/.exec(r)
  if (m) return t('FMCSA has no record for {searched}.', { searched: m[1] })
  m = /^It has an out-of-service order from (.+)\.$/.exec(r)
  if (m) return t('It has an out-of-service order from {date}.', { date: m[1] })
  if (r === 'It has an out-of-service order.') return t('It has an out-of-service order.')
  return r
}

function Pill({ tone, icon, children }: { tone: Tone; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 h-[24px] px-2.5 rounded-full border text-[12.5px] font-medium whitespace-nowrap', TONE_CLS[tone])}>
      {icon}{children}
    </span>
  )
}

export function FmcsaPill({ status }: { status: FmcsaStatus | null | undefined }) {
  const tone = fmcsaTone(status)
  const Icon = tone === 'ok' ? ShieldCheck : tone === 'muted' ? ShieldQuestion : ShieldAlert
  return <Pill tone={tone} icon={<Icon size={13} />}>{fmcsaLabel(status)}</Pill>
}

export function VerificationPill({ v, blocked }: { v: BrokerVerification; blocked?: boolean }) {
  if (blocked || v === 'blocked') return <Pill tone="bad" icon={<Ban size={13} />}>{t('Blocked')}</Pill>
  if (v === 'verified') return <Pill tone="ok" icon={<BadgeCheck size={13} />}>{t('Verified')}</Pill>
  return <Pill tone="muted">{t('Not verified')}</Pill>
}

export function PreferredPill() {
  return <Pill tone="muted" icon={<Star size={12} />}>{t('Preferred')}</Pill>
}

const when = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString(dateLocale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : null

const authority = (v: string | null) => (v === 'A' ? t('Active') : v === 'I' ? t('Inactive') : v === 'N' ? t('None') : t('Unknown'))
const yesNo = (v: boolean | null) => (v === true ? t('Yes') : v === false ? t('No') : t('Unknown'))

/**
 * The FMCSA answer: verdict, the reasons in the server's words, and the
 * registry facts behind it. `ready` false means the server has no FMCSA key.
 */
export function FmcsaPanel({ fmcsa, ready, hasNumber, canCheck, checking, onCheck }: {
  fmcsa: BrokerFmcsa | null
  ready: boolean
  hasNumber: boolean
  canCheck: boolean
  checking: boolean
  onCheck: () => void
}) {
  const note = !ready
    ? t('FMCSA checks need a free FMCSA web key on the server. Until it is added, checks can’t run.')
    : !hasNumber
      ? t('Add an MC or DOT number to check this broker with FMCSA.')
      : null
  return (
    <div className="rounded-[14px] border border-border px-4 py-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <FmcsaPill status={fmcsa?.status} />
        {canCheck && ready && hasNumber && (
          <button type="button" onClick={onCheck} disabled={checking} className={cn(btn.secondary, 'h-[34px] px-3.5 text-[14px]')}>
            {checking ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
            {fmcsa ? t('Check again') : t('Check with FMCSA')}
          </button>
        )}
      </div>
      {fmcsa && (
        <>
          <ul className="mt-2.5 space-y-1">
            {fmcsa.reasons.map((r, i) => <li key={i} className="text-[14px] text-t-muted">{reasonText(r)}</li>)}
          </ul>
          {(fmcsa.legal_name || fmcsa.dot_number) && (
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[13.5px]">
              {fmcsa.legal_name && <><dt className="text-t-subtle">{t('Legal name')}</dt><dd className="text-t-primary truncate">{fmcsa.legal_name}</dd></>}
              {fmcsa.dot_number && <><dt className="text-t-subtle">USDOT</dt><dd className="text-t-primary tabular-nums">{fmcsa.dot_number}</dd></>}
              <dt className="text-t-subtle">{t('Broker authority')}</dt><dd className="text-t-primary">{authority(fmcsa.broker_authority)}</dd>
              <dt className="text-t-subtle">{t('Allowed to operate')}</dt><dd className="text-t-primary">{yesNo(fmcsa.allowed_to_operate)}</dd>
              <dt className="text-t-subtle">{t('Bond on file')}</dt><dd className="text-t-primary">{yesNo(fmcsa.bond_on_file)}</dd>
              {(fmcsa.city || fmcsa.state) && <><dt className="text-t-subtle">{t('Based in')}</dt><dd className="text-t-primary">{[fmcsa.city, fmcsa.state].filter(Boolean).join(', ')}</dd></>}
            </dl>
          )}
          {fmcsa.checked_at && (
            <p className="mt-2.5 text-[12.5px] text-t-subtle">
              {t('Checked {when}', { when: when(fmcsa.checked_at) ?? '' })}{fmcsa.searched ? ` · ${fmcsa.searched}` : ''}
            </p>
          )}
        </>
      )}
      {note && <p className="mt-2.5 text-[13.5px] text-t-subtle">{note}</p>}
    </div>
  )
}

// --------------------------------------------------------------------------- //
// Forms                                                                        //
// --------------------------------------------------------------------------- //

const inputCls = 'h-10 w-full min-w-0 rounded-lg border border-border bg-bg px-3 text-[15px] text-t-primary placeholder:text-subtle focus:border-accent/60 focus:outline-none disabled:opacity-60'

function Field({ label, hint, children, className }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn('block min-w-0', className)}>
      <span className="block text-[13.5px] font-medium text-t-muted mb-1.5">{label}</span>
      {children}
      {hint && <span className="block text-[12.5px] text-t-subtle mt-1">{hint}</span>}
    </label>
  )
}

function FormError({ text }: { text: string | null }) {
  if (!text) return null
  return (
    <div role="alert" className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/[0.08] px-3.5 py-2.5 text-[14px] text-danger">
      <AlertTriangle size={15} className="mt-0.5 shrink-0" />
      <span>{text}</span>
    </div>
  )
}

type Draft = {
  company_name: string; mc_number: string; dot_number: string; contact_name: string
  email: string; phone: string; billing_email: string; billing_address: string
  payment_terms: string; domains: string; is_preferred: boolean; notes: string
}

function draftOf(b?: Partial<ApiBroker> | null): Draft {
  return {
    company_name: b?.company_name ?? '',
    mc_number: b?.mc_number ?? '',
    dot_number: b?.dot_number ?? '',
    contact_name: b?.contact_name ?? '',
    email: b?.email ?? '',
    phone: b?.phone ?? '',
    billing_email: b?.billing_email ?? '',
    billing_address: b?.billing_address ?? '',
    payment_terms: b?.payment_terms != null ? String(b.payment_terms) : '',
    domains: (b?.domains ?? []).join(', '),
    is_preferred: !!b?.is_preferred,
    notes: b?.notes ?? '',
  }
}

const orNull = (v: string) => (v.trim() ? v.trim() : null)

/**
 * Save a new broker (from a name seen on loads, or from scratch) or edit a
 * saved one. The server validates every field and adds the email's domain to
 * the broker's domains on its own (never a free mail domain).
 */
export function BrokerFormModal({ open, onClose, broker, seed, ready, onSaved }: {
  open: boolean
  onClose: () => void
  /** Edit this saved broker. */
  broker?: ApiBroker | null
  /** New broker, prefilled from a name and email seen on loads. */
  seed?: { company_name?: string | null; email?: string | null } | null
  ready: boolean
  onSaved: (b: ApiBroker) => void
}) {
  const [d, setD] = useState<Draft>(draftOf(broker))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!open) return
    setD(broker ? draftOf(broker) : draftOf({ company_name: seed?.company_name ?? '', email: seed?.email ?? '' }))
    setError(null)
  }, [open, broker, seed])
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD(p => ({ ...p, [k]: v }))

  async function save() {
    if (!d.company_name.trim()) { setError(t('Broker name is required.')); return }
    const terms = d.payment_terms.trim() === '' ? null : Number(d.payment_terms)
    if (terms !== null && (!Number.isInteger(terms) || terms < 0 || terms > 180)) {
      setError(t('Payment terms should be a number of days, 0 to 180.')); return
    }
    const body: BrokerInput = {
      company_name: d.company_name.trim(),
      mc_number: orNull(d.mc_number),
      dot_number: orNull(d.dot_number),
      contact_name: orNull(d.contact_name),
      email: orNull(d.email),
      phone: orNull(d.phone),
      billing_email: orNull(d.billing_email),
      billing_address: orNull(d.billing_address),
      payment_terms: terms,
      domains: d.domains.split(/[\s,;]+/).map(x => x.trim()).filter(Boolean),
      is_preferred: d.is_preferred,
      notes: orNull(d.notes),
    }
    setBusy(true); setError(null)
    try {
      const saved = broker ? await api.editBroker(broker.id, body) : await api.createBroker({ ...body, check_fmcsa: true })
      onSaved(saved)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={broker ? t('Edit broker') : t('Save broker')}
      subtitle={broker ? undefined : t('Saved brokers get their loads linked, an FMCSA check and days to pay.')}
      width="max-w-xl"
      footer={<>
        <button type="button" onClick={onClose} className={btn.secondary}>{t('Cancel')}</button>
        <button type="button" onClick={save} disabled={busy} className={btn.primary}>{busy ? t('Saving…') : broker ? t('Save changes') : t('Save broker')}</button>
      </>}
    >
      <div className="px-6 py-5 space-y-4">
        <FormError text={error} />
        <Field label={t('Company name')}>
          <input className={inputCls} value={d.company_name} onChange={e => set('company_name', e.target.value)} placeholder="Example Logistics" autoFocus />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('MC number')} hint={!broker && ready ? t('Checked with FMCSA when you save.') : undefined}>
            <input className={inputCls} inputMode="numeric" value={d.mc_number} onChange={e => set('mc_number', e.target.value)} placeholder="MC-123456" />
          </Field>
          <Field label={t('USDOT number')}>
            <input className={inputCls} inputMode="numeric" value={d.dot_number} onChange={e => set('dot_number', e.target.value)} placeholder="1234567" />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('Contact name')}>
            <input className={inputCls} value={d.contact_name} onChange={e => set('contact_name', e.target.value)} />
          </Field>
          <Field label={t('Phone')}>
            <input className={inputCls} type="tel" value={d.phone} onChange={e => set('phone', e.target.value)} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('Load email')}>
            <input className={inputCls} type="email" value={d.email} onChange={e => set('email', e.target.value)} placeholder="loads@example.com" />
          </Field>
          <Field label={t('Billing email')} hint={t('Invoices go here.')}>
            <input className={inputCls} type="email" value={d.billing_email} onChange={e => set('billing_email', e.target.value)} placeholder="ap@example.com" />
          </Field>
        </div>
        <Field label={t('Billing address')}>
          <input className={inputCls} value={d.billing_address} onChange={e => set('billing_address', e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('Payment terms (days)')} hint={t('Used for the due date on invoices.')}>
            <input className={inputCls} inputMode="numeric" value={d.payment_terms} onChange={e => set('payment_terms', e.target.value)} placeholder="30" />
          </Field>
          <Field label={t('Email domains')} hint={t('Mail from these domains counts as this broker.')}>
            <input className={inputCls} value={d.domains} onChange={e => set('domains', e.target.value)} placeholder="example.com" />
          </Field>
        </div>
        <Field label={t('Notes')}>
          <textarea className={cn(inputCls, 'h-20 py-2 resize-y')} value={d.notes} onChange={e => set('notes', e.target.value)} />
        </Field>
        <label className="flex items-center gap-2.5 text-[15px] text-t-muted">
          <input type="checkbox" checked={d.is_preferred} onChange={e => set('is_preferred', e.target.checked)} className="w-4 h-4 accent-[rgb(var(--accent))]" />
          {t('Preferred broker')}
        </label>
      </div>
    </Modal>
  )
}

/** Block a broker: the reason is required and goes in the audit log. */
export function BlockBrokerModal({ open, broker, onClose, onSaved }: {
  open: boolean
  broker: ApiBroker | null
  onClose: () => void
  onSaved: (b: ApiBroker) => void
}) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { if (open) { setReason(''); setError(null) } }, [open])

  async function go() {
    if (!broker) return
    if (!reason.trim()) { setError(t('Say why, so the team knows later.')); return }
    setBusy(true); setError(null)
    try { onSaved(await api.editBroker(broker.id, { verification_status: 'blocked', block_reason: reason.trim() })) }
    catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('Block {name}?', { name: broker?.company_name ?? '' })}
      width="max-w-md"
      footer={<>
        <button type="button" onClick={onClose} className={btn.secondary}>{t('Cancel')}</button>
        <button type="button" onClick={go} disabled={busy} className={btn.danger}>{busy ? t('Blocking…') : t('Block broker')}</button>
      </>}
    >
      <div className="px-6 py-5 space-y-3">
        <FormError text={error} />
        <p className="text-[15px] text-t-muted">{t('Olink stops answering this broker’s mail on its own, and every reply to them waits for someone in the office to approve it. Their past loads and invoices stay.')}</p>
        <Field label={t('Reason')}>
          <input className={inputCls} value={reason} onChange={e => setReason(e.target.value)} placeholder={t('Failed FMCSA check, late payment…')} autoFocus />
        </Field>
      </div>
    </Modal>
  )
}

/**
 * Verify a broker. Verified matters beyond the badge: mail from the broker's
 * domains that passes the sender checks counts as theirs, so Olink may answer
 * routine questions on its own (services/broker_verify.py), as far as the
 * carrier's auto-reply settings allow.
 */
export function VerifyBrokerModal({ open, broker, onClose, onSaved }: {
  open: boolean
  broker: ApiBroker | null
  onClose: () => void
  onSaved: (b: ApiBroker) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { if (open) setError(null) }, [open])
  const domains = broker?.domains ?? []

  async function go() {
    if (!broker) return
    setBusy(true); setError(null)
    try { onSaved(await api.editBroker(broker.id, { verification_status: 'verified' })) }
    catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('Mark {name} verified?', { name: broker?.company_name ?? '' })}
      width="max-w-md"
      footer={<>
        <button type="button" onClick={onClose} className={btn.secondary}>{t('Cancel')}</button>
        <button type="button" onClick={go} disabled={busy} className={btn.primary}>{busy ? t('Saving…') : t('Mark verified')}</button>
      </>}
    >
      <div className="px-6 py-5 space-y-3">
        <FormError text={error} />
        {broker?.fmcsa && broker.fmcsa.status !== 'ok' && (
          <p className="text-[14.5px] text-warning">{fmcsaLabel(broker.fmcsa.status)}. {reasonText(broker.fmcsa.reasons[0] ?? '')}</p>
        )}
        <p className="text-[15px] text-t-muted">
          {domains.length
            ? t('Mail from {domains} that passes the sender checks will count as this broker, and Olink may answer their routine questions on its own when your auto-reply settings allow it.', { domains: domains.join(', ') })
            : t('This broker has no email domain saved, so only the badge changes until you add one.')}
        </p>
      </div>
    </Modal>
  )
}

// --------------------------------------------------------------------------- //
// On a load                                                                    //
// --------------------------------------------------------------------------- //

/** The saved broker on the load panel: trust status, FMCSA verdict, terms. */
export function LoadBrokerPanel({ broker }: { broker: LoadBroker }) {
  const blocked = broker.is_blocked || broker.verification_status === 'blocked'
  return (
    <Link
      href={`/brokers?broker=${encodeURIComponent(broker.id)}`}
      className="flex items-start gap-3 px-4 py-3.5 hover:bg-raised/60 transition-colors"
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <VerificationPill v={broker.verification_status} blocked={blocked} />
          <FmcsaPill status={broker.fmcsa_status} />
          {broker.is_preferred && <PreferredPill />}
        </div>
        {blocked && broker.block_reason && <p className="mt-2 text-[14px] text-danger">{broker.block_reason}</p>}
        {!blocked && broker.fmcsa_status && broker.fmcsa_status !== 'ok' && broker.fmcsa_reasons[0] && (
          <p className="mt-2 text-[14px] text-warning">{reasonText(broker.fmcsa_reasons[0])}</p>
        )}
        <p className="mt-1.5 text-[13.5px] text-t-subtle">
          {[broker.mc_number ? `MC ${broker.mc_number}` : null,
            broker.payment_terms != null ? t('Pays in {n} days', { n: broker.payment_terms }) : null].filter(Boolean).join(' · ') || t('Saved broker')}
        </p>
      </div>
      <ChevronRight size={15} className="text-t-subtle mt-1 shrink-0" />
    </Link>
  )
}
