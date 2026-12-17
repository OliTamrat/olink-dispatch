'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, BookOpen, Download, FileText, Landmark, Mail, Pencil, Receipt, RotateCcw, Send } from 'lucide-react'
import Modal from '@/components/Modal'
import { Panel, SectionLabel, StatusDot, btn } from '@/components/ui'
import { ListCard } from '@/components/ListKit'
import { cn } from '@/lib/utils'
import { tone } from '@/lib/palette'
import { t, dateLocale } from '@/lib/i18n'
import {
  api,
  type ApiInvoice, type ApiLoad, type BillingSettings, type InvoiceDetail, type InvoiceEdit,
  type InvoiceDocKind, type InvoiceFollowup, type InvoiceMark, type InvoiceStatus, type StaffRole,
} from '@/lib/api'

/**
 * Invoices: made from a delivered load, edited while a draft, emailed to the
 * broker (or to the factoring company as a packet with the load documents),
 * then marked paid, disputed or void.
 *
 * The server owns every number and every rule (which status can follow which,
 * who may do what). These screens show what it returns and its sentence when
 * it says no.
 */

/** Roles the server lets create, edit, send and mark invoices. */
export const MONEY_ROLES: StaffRole[] = ['owner', 'dispatcher', 'accountant']
/** Roles that may change billing settings (numbering, remit-to, factoring). */
export const SETTINGS_ROLES: StaffRole[] = ['owner', 'accountant']

export function invoiceStatusLabel(s: InvoiceStatus): string {
  switch (s) {
    case 'draft': return t('Draft')
    case 'submitted': return t('Sent')
    case 'factored': return t('Factored')
    case 'paid': return t('Paid')
    case 'disputed': return t('Disputed')
    case 'void': return t('Void')
    default: return s
  }
}

const STATUS_COLOR: Record<InvoiceStatus, string> = {
  draft: tone.warning, submitted: tone.accent, factored: tone.info, paid: tone.success, disputed: tone.error, void: tone.muted,
}

export function InvoiceStatusDot({ inv }: { inv: Pick<ApiInvoice, 'status' | 'overdue_days'> }) {
  if (inv.overdue_days > 0 && (inv.status === 'submitted' || inv.status === 'disputed')) {
    return <StatusDot color={tone.error} label={inv.overdue_days === 1 ? t('1 day past due') : t('{n} days past due', { n: inv.overdue_days })} />
  }
  return <StatusDot color={STATUS_COLOR[inv.status]} label={invoiceStatusLabel(inv.status)} />
}

export function fmtMoney(n: number | null | undefined): string {
  if (n == null) return '—'
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)
}

export function fmtDay(iso: string | null | undefined): string | null {
  if (!iso) return null
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric', year: 'numeric' })
}

const inputCls = 'h-10 w-full min-w-0 rounded-lg border border-border bg-bg px-3 text-[15px] text-t-primary placeholder:text-subtle focus:border-accent/60 focus:outline-none disabled:opacity-60'
const areaCls = 'w-full min-w-0 rounded-lg border border-border bg-bg px-3 py-2 text-[15px] text-t-primary placeholder:text-subtle focus:border-accent/60 focus:outline-none'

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

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-[12px] border border-border bg-raised/40 px-3 py-2.5">
      <p className="text-[12px] text-t-subtle">{label}</p>
      <p className="text-[15px] font-medium text-t-primary mt-0.5 break-words">{value}</p>
    </div>
  )
}

function Note({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-border bg-raised/60 px-3.5 py-2.5 text-[14px] text-t-muted">{children}</p>
}

/** What a load document is, in the words a factoring company uses. */
export function docKindLabel(k: InvoiceDocKind | undefined): string | null {
  switch (k) {
    case 'ratecon': return t('Rate con')
    case 'bol': return t('BOL')
    case 'pod': return t('POD')
    case 'lumper': return t('Lumper receipt')
    case 'scale': return t('Scale ticket')
    case 'detention': return t('Detention papers')
    case 'damage': return t('Damage photo')
    default: return null
  }
}

const errText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback)
const orNull = (v: string) => (v.trim() ? v.trim() : null)
const numOrNull = (v: string) => (v.trim() === '' ? null : Number(v))
const numStr = (n: number | null | undefined) => (n == null ? '' : String(n))
const today = () => {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Open the invoice PDF in a new tab (it carries the sign-in, so a plain link can't). */
export async function openInvoicePdf(inv: Pick<ApiInvoice, 'id' | 'invoice_number'>, download = false): Promise<void> {
  // Open the tab first, inside the click, so a popup blocker lets it through.
  const tab = download ? null : window.open('', '_blank')
  try {
    const blob = await api.invoicePdf(inv.id)
    const url = URL.createObjectURL(blob)
    if (tab) {
      tab.location.href = url
    } else {
      const a = document.createElement('a')
      a.href = url
      a.download = `Invoice ${inv.invoice_number}.pdf`
      document.body.appendChild(a)
      a.click()
      a.remove()
    }
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  } catch (e) {
    tab?.close()
    throw e
  }
}

// --------------------------------------------------------------------------- //
// One invoice

export function InvoicePanel({ invoiceId, role, onChanged, onOpenSettings }: {
  invoiceId: string
  role: StaffRole | null
  /** Called with the updated invoice after any change, so the list can refresh. */
  onChanged: (inv: ApiInvoice) => void
  /** Opens billing settings, where the factoring company is set up. */
  onOpenSettings?: () => void
}) {
  const [inv, setInv] = useState<InvoiceDetail | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [actionErr, setActionErr] = useState<string | null>(null)
  const [modal, setModal] = useState<null | 'edit' | 'send' | 'packet' | InvoiceMark['status']>(null)
  const [confirmFactor, setConfirmFactor] = useState(false)
  const [factorSetup, setFactorSetup] = useState(false)
  const [factoring, setFactoring] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const canMoney = !!role && MONEY_ROLES.includes(role)
  const [books, setBooks] = useState(false)
  const [booking, setBooking] = useState(false)
  useEffect(() => {
    if (!canMoney) return
    api.accounting.get().then(a => setBooks(a.connected && a.available)).catch(() => setBooks(false))
  }, [canMoney])

  const reload = () => api.invoice(invoiceId)
    .then(d => { setInv(d); setFailed(null) })
    .catch(e => setFailed(errText(e, t('This invoice didn’t load.'))))
  useEffect(() => { setInv(null); setConfirmFactor(false); setFactorSetup(false); setDone(null); reload() }, [invoiceId]) // eslint-disable-line react-hooks/exhaustive-deps

  function changed(next: ApiInvoice) {
    onChanged(next)
    reload()
  }

  /** One tap: the invoice and its packet papers go to the factoring company at the usual fee. */
  async function factorNow() {
    if (!inv) return
    setFactoring(true); setActionErr(null); setDone(null)
    try {
      const n = await api.factorInvoice(inv.id)
      setConfirmFactor(false)
      setDone(t('Sent to {company}: the invoice and {n} documents.', { company: n.factoring_company ?? inv.factoring_company_default ?? '', n: n.sent.documents.length }))
      changed(n)
    } catch (e) {
      setActionErr(errText(e, t('The packet didn’t go. Nothing was sent.')))
    } finally { setFactoring(false) }
  }

  /** The invoice (and a payment recorded here) into the carrier's QuickBooks. */
  async function toBooks() {
    if (!inv) return
    setBooking(true); setActionErr(null); setDone(null)
    try {
      const r = await api.accounting.sendInvoice(inv.id)
      const n = inv.invoice_number
      let text = r.quickbooks.result === 'has_payments'
        ? t('QuickBooks already has a payment on invoice {n}, so it was left as it is there.', { n })
        : r.quickbooks.result === 'updated'
          ? t('Invoice {n} is updated in QuickBooks.', { n })
          : t('Invoice {n} is in QuickBooks now.', { n })
      if (r.quickbooks.payment_recorded) {
        text += ' ' + t('The {amount} payment is recorded there too.', { amount: fmtMoney(r.quickbooks.payment_recorded) })
      }
      setDone(text)
      changed(r.invoice)
    } catch (e) {
      setActionErr(errText(e, t('QuickBooks didn’t take it. Nothing changed there.')))
    } finally { setBooking(false) }
  }

  async function pdf(download: boolean) {
    if (!inv) return
    setBusy(true); setActionErr(null)
    try { await openInvoicePdf(inv, download) } catch (e) { setActionErr(errText(e, t('The PDF didn’t open.'))) } finally { setBusy(false) }
  }

  if (failed && !inv) return <div className="px-5 sm:px-6 py-6"><FormError text={failed} /></div>
  if (!inv) {
    return (
      <div className="px-5 sm:px-6 py-6 space-y-3" aria-hidden>
        <div className="h-5 w-1/2 skeleton rounded" /><div className="h-24 skeleton rounded-xl" /><div className="h-40 skeleton rounded-xl" />
      </div>
    )
  }

  const sendable = inv.status !== 'void' && inv.status !== 'paid'
  const packetDocs = inv.documents.filter(d => d.in_packet)
  const factorable = inv.status === 'draft' || inv.status === 'submitted' || inv.status === 'disputed'
  const canFactor = canMoney && inv.factoring_ready && factorable
  // No factoring company on file yet: the button still shows, and says how to set one up.
  const needsFactorSetup = canMoney && !inv.factoring_ready && factorable
  const canSettings = !!role && SETTINGS_ROLES.includes(role)
  const markable = inv.next.filter(s => s !== 'submitted' || inv.status !== 'draft')

  return (
    <div className="px-5 sm:px-6 pt-5 pb-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[26px] font-semibold tabular-nums text-t-primary">{fmtMoney(inv.total)}</p>
          <p className="text-[14px] text-t-subtle mt-0.5">
            {[inv.bill_to_name, inv.load_number && t('Load #{n}', { n: inv.load_number })].filter(Boolean).join(' · ') || '—'}
          </p>
        </div>
        <InvoiceStatusDot inv={inv} />
      </div>

      {inv.auto_drafted && inv.status === 'draft' && (
        <Note>{t('Olink drafted this invoice when the POD came in. Check the charges, then send it.')}</Note>
      )}
      {sendable && <PrintGaps gaps={inv.print_gaps ?? []} canSettings={canSettings} canEdit={canMoney && inv.editable} onEdit={() => setModal('edit')} />}
      {done && <p role="status" className="rounded-xl border border-success/30 bg-success/[0.08] px-3.5 py-2.5 text-[14px] text-t-primary">{done}</p>}

      <div className="flex flex-wrap gap-2">
        <button type="button" className={btn.secondary} disabled={busy} onClick={() => pdf(false)}>
          <FileText size={15} /> {t('View PDF')}
        </button>
        <button type="button" className={btn.secondary} disabled={busy} onClick={() => pdf(true)}>
          <Download size={15} /> {t('Download')}
        </button>
        {canMoney && inv.editable && (
          <button type="button" className={btn.secondary} onClick={() => setModal('edit')}><Pencil size={15} /> {t('Edit')}</button>
        )}
      </div>
      <FormError text={actionErr} />

      {canMoney && sendable && (
        <section>
          <SectionLabel>{t('Send')}</SectionLabel>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btn.primary} onClick={() => setModal('send')}>
              <Send size={15} /> {inv.status === 'draft' ? t('Send to the broker') : t('Send again')}
            </button>
            {canFactor && (
              <button type="button" className={btn.secondary} onClick={() => { setConfirmFactor(true); setActionErr(null) }} disabled={factoring}>
                <Landmark size={15} /> {t('Send to {company}', { company: inv.factoring_company_default ?? t('factoring') })}
              </button>
            )}
            {needsFactorSetup && (
              <button type="button" className={btn.secondary} aria-expanded={factorSetup} onClick={() => setFactorSetup(v => !v)}>
                <Landmark size={15} /> {t('Send to factoring')}
              </button>
            )}
          </div>
          {needsFactorSetup && factorSetup && (
            <div className="mt-3 rounded-xl border border-border bg-raised/60 px-4 py-3 space-y-2.5" data-testid="factor-setup">
              <p className="text-[14px] text-t-primary">
                {t('Add your factoring company and the email they take packets at. Then this sends the invoice and the load papers to them in one step, and the invoice tells the broker to pay them.')}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {canSettings && onOpenSettings ? (
                  <button type="button" className={btn.primary} onClick={() => { setFactorSetup(false); onOpenSettings() }}>
                    {t('Set up factoring')}
                  </button>
                ) : (
                  <p className="text-[13.5px] text-t-subtle">{t('An owner or accountant can add it in Billing settings.')}</p>
                )}
                <button type="button" className={btn.secondary} onClick={() => setFactorSetup(false)}>{t('Cancel')}</button>
              </div>
            </div>
          )}
          {canFactor && confirmFactor && (
            <div className="mt-3 rounded-xl border border-border bg-raised/60 px-4 py-3 space-y-2.5" data-testid="factor-confirm">
              {!inv.pod_on_file ? (
                <p className="text-[14px] text-t-muted">{t('The POD isn’t on file yet, and factoring companies won’t fund without it. The driver can send it from the app, or you can upload it on the load.')}</p>
              ) : (
                <>
                  <p className="text-[14px] text-t-primary">
                    {t('Invoice {n} goes to {company} at {email}, with these papers:', { n: inv.invoice_number, company: inv.factoring_company_default ?? '', email: inv.factoring_email_default ?? '' })}
                  </p>
                  <ul className="text-[14px] text-t-muted list-disc pl-5">
                    {packetDocs.map(d => <li key={d.id}>{docKindLabel(d.kind) ?? d.file_name}<span className="text-t-subtle"> · {d.file_name}</span></li>)}
                  </ul>
                  {inv.factoring_fee_pct_default != null && (
                    <p className="text-[13.5px] text-t-subtle">{t('Your fee of {pct}% is used to show what you receive.', { pct: inv.factoring_fee_pct_default })}</p>
                  )}
                </>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {inv.pod_on_file && (
                  <button type="button" className={btn.primary} onClick={factorNow} disabled={factoring || !inv.mailbox_connected}>
                    <Send size={15} /> {factoring ? t('Sending…') : t('Send now')}
                  </button>
                )}
                <button type="button" className={btn.secondary} onClick={() => setConfirmFactor(false)} disabled={factoring}>{t('Cancel')}</button>
                <button type="button" className="text-[14px] text-accent hover:underline px-1" onClick={() => { setConfirmFactor(false); setModal('packet') }} disabled={factoring}>
                  <Mail size={13} className="inline -mt-0.5 mr-1" />{t('Choose the papers yourself')}
                </button>
              </div>
            </div>
          )}
          {!inv.mailbox_connected && (
            <p className="text-[13.5px] text-t-subtle mt-2">
              {t('No mailbox is connected, so Olink can’t email it. Download the PDF, send it yourself, then mark it sent.')}{' '}
              <Link href="/settings" className="text-accent hover:underline">{t('Connect a mailbox')}</Link>
            </p>
          )}
        </section>
      )}

      {canMoney && markable.length > 0 && (
        <section>
          <SectionLabel>{t('Record what happened')}</SectionLabel>
          <div className="flex flex-wrap gap-2">
            {markable.map(s => (
              <button key={s} type="button" className={s === 'void' ? btn.danger : btn.secondary} onClick={() => setModal(s as InvoiceMark['status'])}>
                {s === 'submitted' && inv.status === 'paid' ? <><RotateCcw size={15} /> {t('Undo paid')}</> : markLabel(s as InvoiceMark['status'])}
              </button>
            ))}
          </div>
        </section>
      )}
      {canMoney && books && inv.status !== 'draft' && inv.status !== 'void' && (
        <section>
          <SectionLabel>{t('QuickBooks')}</SectionLabel>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={btn.secondary} onClick={toBooks} disabled={booking}>
              <BookOpen size={15} /> {booking ? t('Sending…') : inv.quickbooks_id ? t('Update in QuickBooks') : t('Send to QuickBooks')}
            </button>
            <span className="text-[13.5px] text-t-subtle">
              {inv.quickbooks_payment_id ? t('The invoice and its payment are in QuickBooks.')
                : inv.quickbooks_id ? t('This invoice is in QuickBooks.')
                : t('Not in QuickBooks yet.')}
            </span>
          </div>
        </section>
      )}
      {canMoney && books && inv.status === 'draft' && (
        <section>
          <SectionLabel>{t('QuickBooks')}</SectionLabel>
          <p className="text-[13.5px] text-t-subtle">{t('Send it to the broker first, or mark it sent. Then it can go to QuickBooks from here.')}</p>
        </section>
      )}
      {canMoney && inv.status === 'draft' && (
        <p className="text-[13.5px] text-t-subtle -mt-3">
          {t('Sent it outside Olink?')}{' '}
          <button type="button" className="text-accent hover:underline" onClick={() => setModal('submitted')}>{t('Mark it sent')}</button>
        </p>
      )}

      {(inv.disputed_reason || inv.void_reason || inv.short_paid) && (
        <div className="space-y-2">
          {inv.status === 'disputed' && inv.disputed_reason && <Note>{t('Disputed: {reason}', { reason: inv.disputed_reason })}</Note>}
          {inv.status === 'void' && inv.void_reason && <Note>{t('Voided: {reason}', { reason: inv.void_reason })}</Note>}
          {inv.status === 'paid' && inv.short_paid ? <Note>{t('Paid {short} less than the invoice total.', { short: fmtMoney(inv.short_paid) })}</Note> : null}
        </div>
      )}

      <section>
        <SectionLabel>{t('Charges')}</SectionLabel>
        <Panel>
          {inv.lines.map((l, i) => (
            <div key={i} className="flex items-start justify-between gap-3 px-4 py-3 border-t border-border first:border-t-0">
              <div className="min-w-0">
                <p className="text-[15px] text-t-primary">{l.label}</p>
                {l.detail && <p className="text-[13px] text-t-subtle mt-0.5">{l.detail}</p>}
              </div>
              <span className="text-[15px] tabular-nums text-t-primary shrink-0">{fmtMoney(l.amount)}</span>
            </div>
          ))}
          <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-border bg-raised/50">
            <span className="text-[15px] font-semibold text-t-primary">{t('Total due')}</span>
            <span className="text-[16px] font-semibold tabular-nums text-t-primary">{fmtMoney(inv.total)}</span>
          </div>
          {inv.factoring_company && (
            <div className="px-4 py-3 border-t border-border text-[14px] text-t-muted space-y-1">
              <div className="flex justify-between gap-3">
                <span>{t('Factoring fee ({pct}%)', { pct: inv.factoring_fee_pct ?? 0 })}</span>
                <span className="tabular-nums">{inv.factoring_fee != null ? `−${fmtMoney(inv.factoring_fee)}` : '—'}</span>
              </div>
              <div className="flex justify-between gap-3 text-t-primary font-medium">
                <span>{t('You receive')}</span><span className="tabular-nums">{fmtMoney(inv.net_amount)}</span>
              </div>
            </div>
          )}
        </Panel>
      </section>

      <section>
        <SectionLabel>{t('Details')}</SectionLabel>
        <div className="grid grid-cols-2 gap-2">
          <Fact label={t('Invoice')} value={inv.invoice_number} />
          <Fact label={t('Status')} value={invoiceStatusLabel(inv.status)} />
          <Fact label={t('Bill to')} value={inv.bill_to_name || '—'} />
          <Fact label={t('Billing email')} value={inv.bill_to_email || '—'} />
          <Fact label={t('Reference')} value={inv.reference || '—'} />
          <Fact label={t('Terms')} value={inv.terms_days != null ? t('Net {n}', { n: inv.terms_days }) : '—'} />
          <Fact label={t('Sent')} value={fmtDay(inv.submitted_at) ?? '—'} />
          <Fact label={t('Due')} value={fmtDay(inv.due_at) ?? '—'} />
          {inv.pod_on_file != null && <Fact label={t('POD')} value={inv.pod_on_file ? t('On file') : t('Not yet')} />}
          {inv.sent_to && <Fact label={t('Sent to')} value={inv.sent_to} />}
          {inv.factoring_company && <Fact label={t('Factored with')} value={inv.factoring_company} />}
          {inv.paid_at && <Fact label={t('Paid')} value={fmtDay(inv.paid_at) ?? '—'} />}
          {inv.paid_amount != null && <Fact label={t('Amount paid')} value={fmtMoney(inv.paid_amount)} />}
        </div>
        {inv.route && <p className="text-[13.5px] text-t-subtle mt-2">{inv.route}</p>}
        <Link href={`/loads?open=${encodeURIComponent(inv.load_id)}`} className="inline-block mt-2 text-[14.5px] text-accent hover:underline">{t('Open the load')} ›</Link>
      </section>

      {inv.notes && (
        <section>
          <SectionLabel>{t('Notes on the invoice')}</SectionLabel>
          <p className="text-[14.5px] text-t-muted whitespace-pre-line">{inv.notes}</p>
        </section>
      )}

      <EditInvoiceModal open={modal === 'edit'} inv={inv} onClose={() => setModal(null)} onSaved={n => { setModal(null); changed(n) }} />
      <SendInvoiceModal open={modal === 'send' || modal === 'packet'} packet={modal === 'packet'} inv={inv} onClose={() => setModal(null)} onSent={n => { setModal(null); changed(n) }} />
      {modal && modal !== 'edit' && modal !== 'send' && modal !== 'packet' && (
        <MarkInvoiceModal open status={modal} inv={inv} onClose={() => setModal(null)} onSaved={n => { setModal(null); changed(n) }} />
      )}
    </div>
  )
}

function markLabel(s: InvoiceMark['status']): string {
  switch (s) {
    case 'submitted': return t('Mark sent')
    case 'factored': return t('Mark factored')
    case 'paid': return t('Mark paid')
    case 'disputed': return t('Mark disputed')
    case 'void': return t('Void invoice')
  }
}

// --------------------------------------------------------------------------- //
// Edit

/** Says what the invoice will print blank, before it goes to the broker, and where to fill it in. */
function PrintGaps({ gaps, canSettings, canEdit, onEdit }: { gaps: string[]; canSettings: boolean; canEdit: boolean; onEdit: () => void }) {
  const labels: Record<string, string> = {
    company_address: t('your address'),
    company_mc_dot: t('your MC or USDOT number'),
    company_phone: t('your phone'),
    company_email: t('your email'),
  }
  const company = gaps.filter(g => g in labels).map(g => labels[g])
  const broker = gaps.includes('broker_address')
  if (!company.length && !broker) return null
  return (
    <div className="rounded-xl border border-border bg-raised/60 px-4 py-3 space-y-1.5 text-[14px] text-t-primary" data-testid="print-gaps">
      {company.length > 0 && (
        <p>
          {t('The invoice will print without {missing}.', { missing: company.join(', ') })}{' '}
          {canSettings
            ? <Link href="/settings" className="text-accent hover:underline">{t('Add them in Settings')}</Link>
            : t('An owner or accountant can add them in Settings.')}
        </p>
      )}
      {broker && (
        <p>
          {t('The broker’s billing address is missing.')}{' '}
          {canEdit
            ? <button type="button" className="text-accent hover:underline" onClick={onEdit}>{t('Add it to this invoice')}</button>
            : t('Add it on the broker’s page.')}
        </p>
      )}
    </div>
  )
}

type EditDraft = Record<'bill_to_name' | 'bill_to_email' | 'bill_to_address' | 'reference' | 'terms_days' | 'linehaul' | 'fuel_surcharge' |
  'detention_amount' | 'detention_detail' | 'lumper_amount' | 'tonu_amount' | 'other_amount' | 'other_label' | 'notes', string>

function editDraft(inv: ApiInvoice): EditDraft {
  return {
    bill_to_name: inv.bill_to_name ?? '', bill_to_email: inv.bill_to_email ?? '', bill_to_address: inv.bill_to_address ?? '',
    reference: inv.reference ?? '', terms_days: numStr(inv.terms_days),
    linehaul: numStr(inv.linehaul), fuel_surcharge: numStr(inv.fuel_surcharge),
    detention_amount: numStr(inv.detention_amount), detention_detail: inv.detention_detail ?? '',
    lumper_amount: numStr(inv.lumper_amount), tonu_amount: numStr(inv.tonu_amount),
    other_amount: numStr(inv.other_amount), other_label: inv.other_label ?? '', notes: inv.notes ?? '',
  }
}

export function EditInvoiceModal({ open, inv, onClose, onSaved }: {
  open: boolean; inv: ApiInvoice; onClose: () => void; onSaved: (inv: ApiInvoice) => void
}) {
  const [d, setD] = useState<EditDraft>(() => editDraft(inv))
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { if (open) { setD(editDraft(inv)); setErr(null) } }, [open, inv])
  const set = (k: keyof EditDraft) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setD(p => ({ ...p, [k]: e.target.value }))

  const total = useMemo(() => (['linehaul', 'fuel_surcharge', 'detention_amount', 'lumper_amount', 'tonu_amount', 'other_amount'] as const)
    .reduce((s, k) => s + (Number(d[k]) || 0), 0), [d])

  async function save(body: InvoiceEdit) {
    setSaving(true); setErr(null)
    try { onSaved(await api.editInvoice(inv.id, body)) } catch (e) { setErr(errText(e, t('The invoice wasn’t saved.'))) } finally { setSaving(false) }
  }

  function submit() {
    const money = ['linehaul', 'fuel_surcharge', 'detention_amount', 'lumper_amount', 'tonu_amount', 'other_amount'] as const
    for (const k of money) {
      if (d[k].trim() !== '' && !(Number(d[k]) >= 0)) { setErr(t('Amounts must be numbers of zero or more.')); return }
    }
    if (d.other_amount.trim() && Number(d.other_amount) > 0 && !d.other_label.trim()) { setErr(t('Say what the other charge is for.')); return }
    save({
      bill_to_name: orNull(d.bill_to_name), bill_to_email: orNull(d.bill_to_email), bill_to_address: orNull(d.bill_to_address),
      reference: orNull(d.reference), terms_days: numOrNull(d.terms_days),
      linehaul: numOrNull(d.linehaul), fuel_surcharge: numOrNull(d.fuel_surcharge),
      detention_amount: numOrNull(d.detention_amount), detention_detail: orNull(d.detention_detail),
      lumper_amount: numOrNull(d.lumper_amount), tonu_amount: numOrNull(d.tonu_amount),
      other_amount: numOrNull(d.other_amount), other_label: orNull(d.other_label), notes: orNull(d.notes),
    })
  }

  return (
    <Modal
      open={open} onClose={onClose} width="max-w-2xl"
      title={t('Edit invoice {n}', { n: inv.invoice_number })}
      subtitle={t('Changes show on the PDF. Once it is sent, it can only change if the broker disputes it.')}
      footer={<>
        <button type="button" className={btn.secondary} disabled={saving} onClick={() => save({ from_load: true })}>
          <RotateCcw size={15} /> {t('Refill from the load')}
        </button>
        <button type="button" className={btn.primary} disabled={saving} onClick={submit}>{saving ? t('Saving…') : t('Save')}</button>
      </>}
    >
      <div className="px-6 py-5 space-y-5">
        <FormError text={err} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label={t('Bill to')}><input className={inputCls} value={d.bill_to_name} onChange={set('bill_to_name')} /></Field>
          <Field label={t('Billing email')}><input type="email" className={inputCls} value={d.bill_to_email} onChange={set('bill_to_email')} /></Field>
          <Field label={t('Billing address')} className="sm:col-span-2"><textarea rows={2} className={areaCls} value={d.bill_to_address} onChange={set('bill_to_address')} /></Field>
          <Field label={t('Reference')} hint={t('The broker’s load or PO number')}><input className={inputCls} value={d.reference} onChange={set('reference')} /></Field>
          <Field label={t('Terms (days)')}><input inputMode="numeric" className={inputCls} value={d.terms_days} onChange={set('terms_days')} /></Field>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label={t('Linehaul')}><input inputMode="decimal" className={inputCls} value={d.linehaul} onChange={set('linehaul')} /></Field>
          <Field label={t('Fuel surcharge')}><input inputMode="decimal" className={inputCls} value={d.fuel_surcharge} onChange={set('fuel_surcharge')} /></Field>
          <Field label={t('Detention')}><input inputMode="decimal" className={inputCls} value={d.detention_amount} onChange={set('detention_amount')} /></Field>
          <Field label={t('Detention note')}><input className={inputCls} value={d.detention_detail} onChange={set('detention_detail')} /></Field>
          <Field label={t('Lumper')} hint={t('Only what you or the driver paid at the dock')}><input inputMode="decimal" className={inputCls} value={d.lumper_amount} onChange={set('lumper_amount')} /></Field>
          <Field label={t('Truck order not used')}><input inputMode="decimal" className={inputCls} value={d.tonu_amount} onChange={set('tonu_amount')} /></Field>
          <Field label={t('Other charge')}><input inputMode="decimal" className={inputCls} value={d.other_amount} onChange={set('other_amount')} /></Field>
          <Field label={t('What the other charge is for')}><input className={inputCls} value={d.other_label} onChange={set('other_label')} /></Field>
        </div>
        <Field label={t('Notes on the invoice')}><textarea rows={2} className={areaCls} value={d.notes} onChange={set('notes')} /></Field>
        <p className="text-[15px] text-t-primary">{t('New total')} <span className="font-semibold tabular-nums">{fmtMoney(total)}</span></p>
      </div>
    </Modal>
  )
}

// --------------------------------------------------------------------------- //
// Send

export function SendInvoiceModal({ open, packet, inv, onClose, onSent }: {
  open: boolean; packet: boolean; inv: InvoiceDetail; onClose: () => void; onSent: (inv: ApiInvoice) => void
}) {
  const [to, setTo] = useState('')
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [docs, setDocs] = useState<Set<string>>(new Set())
  const [fee, setFee] = useState('')
  const [sending, setSending] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setTo((packet ? inv.factoring_email_default : inv.bill_to_email) ?? '')
    setSubject(''); setMessage(''); setErr(null)
    // A factoring packet starts with the papers factors fund on (rate con,
    // BOL, POD, lumper, scale, detention); damage photos and other files stay
    // unticked. Everything is still there to tick by hand.
    const hasKinds = inv.documents.some(x => x.in_packet != null)
    setDocs(new Set(inv.documents.filter(x => !packet || !hasKinds || x.in_packet).map(x => x.id)))
    setFee(numStr(inv.factoring_fee_pct ?? inv.factoring_fee_pct_default))
  }, [open, packet, inv])

  async function send() {
    if (!to.trim()) { setErr(t('Who should get it? Add an email address.')); return }
    setSending(true); setErr(null)
    try {
      onSent(await api.sendInvoice(inv.id, {
        to: to.trim(), subject: orNull(subject), message: orNull(message),
        document_ids: Array.from(docs), factoring: packet, factoring_fee_pct: packet ? numOrNull(fee) : undefined,
      }))
    } catch (e) {
      setErr(errText(e, t('It wasn’t sent.')))
    } finally {
      setSending(false)
    }
  }

  const toggle = (id: string) => setDocs(p => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })

  return (
    <Modal
      open={open} onClose={onClose} width="max-w-lg"
      title={packet ? t('Send factoring packet') : t('Send invoice {n}', { n: inv.invoice_number })}
      subtitle={packet
        ? t('The invoice and the documents you pick go to {company}. The invoice tells the broker to pay them.', { company: inv.factoring_company_default ?? '' })
        : t('The invoice PDF and the documents you pick go from your connected mailbox.')}
      footer={<>
        <button type="button" className={btn.secondary} onClick={onClose} disabled={sending}>{t('Cancel')}</button>
        <button type="button" className={btn.primary} onClick={send} disabled={sending || !inv.mailbox_connected}>
          <Send size={15} /> {sending ? t('Sending…') : t('Send')}
        </button>
      </>}
    >
      <div className="px-6 py-5 space-y-4">
        {!inv.mailbox_connected && (
          <Note>{t('No mailbox is connected, so Olink can’t email it. Download the PDF, send it yourself, then mark it sent.')}</Note>
        )}
        <FormError text={err} />
        <Field label={t('To')}><input type="email" className={inputCls} value={to} onChange={e => setTo(e.target.value)} /></Field>
        <Field label={t('Subject')} hint={t('Leave blank to use the invoice and load number')}>
          <input className={inputCls} value={subject} onChange={e => setSubject(e.target.value)} />
        </Field>
        <Field label={t('Message')} hint={t('Leave blank for a short standard note')}>
          <textarea rows={3} className={areaCls} value={message} onChange={e => setMessage(e.target.value)} />
        </Field>
        {packet && (
          <Field label={t('Factoring fee (%)')} hint={t('Used to show what you receive. Leave as is if unsure.')}>
            <input inputMode="decimal" className={inputCls} value={fee} onChange={e => setFee(e.target.value)} />
          </Field>
        )}
        <div>
          <p className="text-[13.5px] font-medium text-t-muted mb-1.5">{t('Attach documents')}</p>
          {inv.documents.length === 0 ? (
            <p className="text-[14px] text-t-subtle">
              {packet
                ? t('This load has no documents yet. Most factoring companies want the rate confirmation and signed POD; add them on the load first.')
                : t('This load has no documents yet. Only the invoice will go.')}
            </p>
          ) : (
            <Panel>
              {inv.documents.map(doc => (
                <label key={doc.id} className="flex items-center gap-3 px-4 py-2.5 border-t border-border first:border-t-0 cursor-pointer">
                  <input type="checkbox" checked={docs.has(doc.id)} onChange={() => toggle(doc.id)} className="h-4 w-4 accent-[rgb(var(--accent))]" />
                  <span className="text-[14.5px] text-t-primary truncate">{doc.file_name}</span>
                  {docKindLabel(doc.kind) && <span className="ml-auto shrink-0 text-[12.5px] text-t-subtle">{docKindLabel(doc.kind)}</span>}
                </label>
              ))}
            </Panel>
          )}
        </div>
      </div>
    </Modal>
  )
}

// --------------------------------------------------------------------------- //
// Mark

export function MarkInvoiceModal({ open, status, inv, onClose, onSaved }: {
  open: boolean; status: InvoiceMark['status']; inv: InvoiceDetail; onClose: () => void; onSaved: (inv: ApiInvoice) => void
}) {
  const expected = inv.factoring_company && inv.net_amount != null ? inv.net_amount : inv.total
  const [amount, setAmount] = useState(numStr(expected))
  const [day, setDay] = useState(today())
  const [reason, setReason] = useState('')
  const [fee, setFee] = useState(numStr(inv.factoring_fee_pct ?? inv.factoring_fee_pct_default))
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const undo = status === 'submitted' && inv.status === 'paid'

  async function save() {
    const body: InvoiceMark = { status }
    if (status === 'paid') {
      if (amount.trim() === '' || !(Number(amount) >= 0)) { setErr(t('Enter the amount that was paid.')); return }
      body.paid_amount = Number(amount)
      body.paid_at = day ? `${day}T12:00:00` : null
    }
    if (status === 'disputed' || status === 'void') {
      if (!reason.trim()) { setErr(status === 'void' ? t('Say why it is being voided.') : t('Say what the broker disputes.')); return }
      body.reason = reason.trim()
    }
    if (status === 'factored') body.factoring_fee_pct = numOrNull(fee)
    setSaving(true); setErr(null)
    try { onSaved(await api.markInvoice(inv.id, body)) } catch (e) { setErr(errText(e, t('That wasn’t saved.'))) } finally { setSaving(false) }
  }

  const title = undo ? t('Undo paid on invoice {n}', { n: inv.invoice_number })
    : status === 'submitted' ? t('Mark invoice {n} sent', { n: inv.invoice_number })
    : status === 'factored' ? t('Mark invoice {n} factored', { n: inv.invoice_number })
    : status === 'paid' ? t('Mark invoice {n} paid', { n: inv.invoice_number })
    : status === 'disputed' ? t('Mark invoice {n} disputed', { n: inv.invoice_number })
    : t('Void invoice {n}', { n: inv.invoice_number })
  const subtitle = undo ? t('It goes back to sent and waiting for payment.')
    : status === 'submitted' ? t('For an invoice you sent yourself. The due date counts from today.')
    : status === 'factored' ? t('For an invoice your factoring company already has.')
    : status === 'void' ? t('A void invoice stays on record with its number. You can make a new one for the load.')
    : undefined

  return (
    <Modal
      open={open} onClose={onClose} width="max-w-md" title={title} subtitle={subtitle}
      footer={<>
        <button type="button" className={btn.secondary} onClick={onClose} disabled={saving}>{t('Cancel')}</button>
        <button type="button" className={status === 'void' ? btn.danger : btn.primary} onClick={save} disabled={saving}>
          {saving ? t('Saving…') : status === 'void' ? t('Void invoice') : t('Save')}
        </button>
      </>}
    >
      <div className="px-6 py-5 space-y-4">
        <FormError text={err} />
        {status === 'paid' && (
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('Amount paid')} hint={inv.factoring_company ? t('After the factoring fee') : undefined}>
              <input inputMode="decimal" className={inputCls} value={amount} onChange={e => setAmount(e.target.value)} />
            </Field>
            <Field label={t('Paid on')}><input type="date" max={today()} className={inputCls} value={day} onChange={e => setDay(e.target.value)} /></Field>
          </div>
        )}
        {status === 'factored' && (
          <Field label={t('Factoring fee (%)')}><input inputMode="decimal" className={inputCls} value={fee} onChange={e => setFee(e.target.value)} /></Field>
        )}
        {(status === 'disputed' || status === 'void') && (
          <Field label={status === 'void' ? t('Why') : t('What the broker disputes')}>
            <textarea rows={3} className={areaCls} value={reason} onChange={e => setReason(e.target.value)} />
          </Field>
        )}
      </div>
    </Modal>
  )
}

// --------------------------------------------------------------------------- //
// Billing settings

type SettingsDraft = Record<'invoice_prefix' | 'invoice_next_number' | 'invoice_terms_days' | 'remit_to' |
  'factoring_company' | 'factoring_email' | 'factoring_fee_pct' | 'factoring_remit_to', string>

function settingsDraft(s: BillingSettings): SettingsDraft {
  return {
    invoice_prefix: s.invoice_prefix ?? '', invoice_next_number: numStr(s.invoice_next_number),
    invoice_terms_days: numStr(s.invoice_terms_days), remit_to: s.remit_to ?? '',
    factoring_company: s.factoring_company ?? '', factoring_email: s.factoring_email ?? '',
    factoring_fee_pct: numStr(s.factoring_fee_pct), factoring_remit_to: s.factoring_remit_to ?? '',
  }
}

export function BillingSettingsModal({ open, onClose, canEdit, onSaved }: {
  open: boolean; onClose: () => void; canEdit: boolean; onSaved: (s: BillingSettings) => void
}) {
  const [s, setS] = useState<BillingSettings | null>(null)
  const [d, setD] = useState<SettingsDraft | null>(null)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setErr(null)
    api.billingSettings().then(x => { setS(x); setD(settingsDraft(x)) }).catch(e => setErr(errText(e, t('Billing settings didn’t load.'))))
  }, [open])

  const set = (k: keyof SettingsDraft) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setD(p => (p ? { ...p, [k]: e.target.value } : p))

  async function save() {
    if (!d) return
    setSaving(true); setErr(null)
    try {
      const out = await api.saveBillingSettings({
        invoice_prefix: d.invoice_prefix.trim(), invoice_next_number: numOrNull(d.invoice_next_number),
        invoice_terms_days: numOrNull(d.invoice_terms_days), remit_to: orNull(d.remit_to),
        factoring_company: orNull(d.factoring_company), factoring_email: orNull(d.factoring_email),
        factoring_fee_pct: numOrNull(d.factoring_fee_pct), factoring_remit_to: orNull(d.factoring_remit_to),
      })
      setS(out); setD(settingsDraft(out)); onSaved(out)
    } catch (e) {
      setErr(errText(e, t('Billing settings weren’t saved.')))
    } finally {
      setSaving(false)
    }
  }

  const sample = d ? `${d.invoice_prefix.trim()}${d.invoice_next_number || '1001'}` : ''

  return (
    <Modal
      open={open} onClose={onClose} width="max-w-2xl"
      title={t('Invoice settings')}
      subtitle={t('What every new invoice uses: its number, terms, where payment goes and your factoring company.')}
      footer={canEdit ? <>
        <button type="button" className={btn.secondary} onClick={onClose} disabled={saving}>{t('Close')}</button>
        <button type="button" className={btn.primary} onClick={save} disabled={saving || !d}>{saving ? t('Saving…') : t('Save')}</button>
      </> : <button type="button" className={btn.secondary} onClick={onClose}>{t('Close')}</button>}
    >
      <div className="px-6 py-5">
      {!d || !s ? (err ? <FormError text={err} /> : <div className="h-40 skeleton rounded-xl" aria-hidden />) : (
        <fieldset disabled={!canEdit} className="space-y-5 min-w-0">
          {!canEdit && <Note>{t('Only an owner or accountant can change these.')}</Note>}
          <FormError text={err} />
          <div>
            <SectionLabel>{t('Numbering and terms')}</SectionLabel>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label={t('Prefix')} hint={t('Optional, like INV-')}><input className={inputCls} value={d.invoice_prefix} onChange={set('invoice_prefix')} maxLength={12} /></Field>
              <Field label={t('Next number')} hint={t('Next invoice: {n}', { n: sample })}><input inputMode="numeric" className={inputCls} value={d.invoice_next_number} onChange={set('invoice_next_number')} /></Field>
              <Field label={t('Default terms (days)')} hint={t('A broker’s own terms win')}><input inputMode="numeric" className={inputCls} value={d.invoice_terms_days} onChange={set('invoice_terms_days')} /></Field>
            </div>
          </div>
          <div>
            <SectionLabel>{t('Where payment goes')}</SectionLabel>
            <Field label={t('Remit-to address')} hint={t('Blank uses your company address: {a}', { a: s.address || '—' })}>
              <textarea rows={2} className={areaCls} value={d.remit_to} onChange={set('remit_to')} />
            </Field>
          </div>
          <div>
            <SectionLabel>{t('Factoring')}</SectionLabel>
            <p className="text-[13.5px] text-t-subtle mb-3">{t('Leave blank if you don’t factor. When set, a factored invoice tells the broker to pay your factoring company.')}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label={t('Factoring company')}><input className={inputCls} value={d.factoring_company} onChange={set('factoring_company')} /></Field>
              <Field label={t('Their email for packets')}><input type="email" className={inputCls} value={d.factoring_email} onChange={set('factoring_email')} /></Field>
              <Field label={t('Fee (%)')}><input inputMode="decimal" className={inputCls} value={d.factoring_fee_pct} onChange={set('factoring_fee_pct')} /></Field>
              <Field label={t('Their remit-to address')} className="sm:col-span-2"><textarea rows={2} className={areaCls} value={d.factoring_remit_to} onChange={set('factoring_remit_to')} /></Field>
            </div>
          </div>
          {!s.mailbox_connected && <Note>{t('No mailbox is connected, so invoices can be downloaded but not emailed from Olink.')}</Note>}
        </fieldset>
      )}
      </div>
    </Modal>
  )
}

// --------------------------------------------------------------------------- //
// On the load panel

/** Whether a load can be billed now: delivered, or cancelled with a truck-order-not-used fee. */
export function billableNow(l: ApiLoad): boolean {
  if (l.status === 'delivered') return true
  return l.status === 'cancelled' && !!l.charges?.tonu_amount
}

export function LoadInvoiceSection({ load, role, onCreated }: {
  load: ApiLoad; role: StaffRole | null; onCreated: (inv: ApiInvoice) => void
}) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const canMoney = !!role && MONEY_ROLES.includes(role)
  const inv = load.invoice

  async function create() {
    setBusy(true); setErr(null)
    try { onCreated(await api.createInvoice(load.id)) } catch (e) { setErr(errText(e, t('The invoice wasn’t made.'))) } finally { setBusy(false) }
  }

  return (
    <section>
      <SectionLabel>{t('Invoice')}</SectionLabel>
      <Panel>
        {inv ? (
          <Link href={`/billing?invoice=${encodeURIComponent(inv.id)}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-raised/70 transition-colors">
            <div className="min-w-0">
              <p className="text-[15px] text-t-primary">{t('Invoice {n}', { n: inv.invoice_number })} · <span className="tabular-nums">{fmtMoney(inv.total)}</span></p>
              <p className="text-[13px] text-t-subtle mt-0.5">
                {inv.paid_at ? t('Paid {date}', { date: fmtDay(inv.paid_at) ?? '' }) : inv.due_at ? t('Due {date}', { date: fmtDay(inv.due_at) ?? '' }) : t('Not sent yet')}
              </p>
            </div>
            <InvoiceStatusDot inv={inv} />
          </Link>
        ) : billableNow(load) ? (
          <div className="px-4 py-3 space-y-2">
            <p className="text-[14.5px] text-t-muted">
              {load.status === 'cancelled' ? t('Bill the broker the truck-order-not-used fee.') : t('Delivered and not billed yet.')}
            </p>
            {canMoney
              ? <button type="button" className={btn.primary} disabled={busy} onClick={create}><Receipt size={15} /> {busy ? t('Making…') : t('Create invoice')}</button>
              : <p className="text-[13.5px] text-t-subtle">{t('An owner, dispatcher or accountant can make the invoice.')}</p>}
            <FormError text={err} />
          </div>
        ) : (
          <p className="px-4 py-3 text-[14.5px] text-t-subtle">{t('You can bill this load once it is delivered.')}</p>
        )}
      </Panel>
    </section>
  )
}

// --------------------------------------------------------------------------- //
// Payment follow-ups

function stepLabel(step: number): string {
  return step === 1 ? t('First reminder') : step === 2 ? t('Second reminder') : t('Third reminder')
}

/**
 * Polite payment reminders Olink drafted for invoices past their due date
 * (1, 7 and 14 days late). Nothing goes out until someone reads it and
 * presses Send; Skip drops this one and a later step is still drafted if the
 * invoice stays unpaid. Shows nothing when there is nothing to review.
 */
export function PaymentFollowups({ canMoney, onOpenInvoice, refreshKey }: {
  canMoney: boolean
  onOpenInvoice: (invoiceId: string) => void
  /** Changes when the page reloads, so the list reloads too. */
  refreshKey?: number
}) {
  const [items, setItems] = useState<InvoiceFollowup[] | null>(null)
  const [open, setOpen] = useState<InvoiceFollowup | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  useEffect(() => {
    api.invoiceFollowups().then(d => setItems(Array.isArray(d?.followups) ? d.followups : [])).catch(() => setItems([]))
  }, [refreshKey])

  if (!items || items.length === 0) return done
    ? <p role="status" className="mt-7 rounded-xl border border-success/30 bg-success/[0.08] px-3.5 py-2.5 text-[14px] text-t-primary">{done}</p>
    : null

  async function skip(f: InvoiceFollowup) {
    setBusy(f.id); setErr(null); setDone(null)
    try {
      await api.skipFollowup(f.id)
      setItems(p => (p ?? []).filter(x => x.id !== f.id))
    } catch (e) { setErr(errText(e, t('That didn’t save. Try again.'))) } finally { setBusy(null) }
  }

  return (
    <div className="mt-7">
      {done && <p role="status" className="mb-3 rounded-xl border border-success/30 bg-success/[0.08] px-3.5 py-2.5 text-[14px] text-t-primary">{done}</p>}
      <FormError text={err} />
      <ListCard title={t('Payment follow-ups')} count={items.length} ariaLabel={t('Payment follow-ups')}>
        <p className="px-4 md:px-5 pt-3 text-[14px] text-t-subtle">
          {t('Polite reminders for invoices past due. Nothing goes out until you send it.')}
        </p>
        <div className="divide-y divide-border">
          {items.map(f => (
            <div key={f.id} className="flex flex-wrap items-center justify-between gap-3 px-4 md:px-5 py-3">
              <button type="button" className="min-w-0 text-left" onClick={() => onOpenInvoice(f.invoice_id)}>
                <p className="text-[15px] font-medium text-t-primary truncate">
                  {t('Invoice {n}', { n: f.invoice_number })}{f.bill_to_name ? ` · ${f.bill_to_name}` : ''}
                </p>
                <p className="text-[13.5px] text-t-subtle mt-0.5">
                  {[fmtMoney(f.total),
                    f.overdue_days === 1 ? t('1 day past due') : t('{n} days past due', { n: f.overdue_days }),
                    stepLabel(f.step)].join(' · ')}
                </p>
              </button>
              {canMoney && (
                <div className="flex items-center gap-2 shrink-0">
                  <button type="button" className={btn.secondary} disabled={busy === f.id} onClick={() => skip(f)}>{t('Skip')}</button>
                  <button type="button" className={btn.primary} disabled={busy === f.id} onClick={() => { setErr(null); setDone(null); setOpen(f) }}>
                    <Mail size={15} /> {t('Review')}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </ListCard>
      {open && (
        <FollowupModal f={open} onClose={() => setOpen(null)} onSent={(sent) => {
          setOpen(null)
          setItems(p => (p ?? []).filter(x => x.id !== sent.id))
          setDone(t('Reminder for invoice {n} sent to {to}.', { n: sent.invoice_number, to: sent.to ?? '' }))
        }} />
      )}
    </div>
  )
}

function FollowupModal({ f, onClose, onSent }: { f: InvoiceFollowup; onClose: () => void; onSent: (f: InvoiceFollowup) => void }) {
  const [to, setTo] = useState(f.to ?? '')
  const [subject, setSubject] = useState(f.subject)
  const [body, setBody] = useState(f.body)
  const [sending, setSending] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  async function send() {
    setSending(true); setErr(null)
    try {
      onSent(await api.sendFollowup(f.id, { to: to.trim(), subject: subject.trim(), body }))
    } catch (e) { setErr(errText(e, t('The reminder didn’t go. Nothing was sent.'))) } finally { setSending(false) }
  }

  return (
    <Modal
      open onClose={onClose} width="max-w-lg"
      title={t('{step} for invoice {n}', { step: stepLabel(f.step), n: f.invoice_number })}
      subtitle={t('It goes from your connected mailbox with the invoice PDF attached. Change anything you like first.')}
      footer={<>
        <button type="button" className={btn.secondary} onClick={onClose} disabled={sending}>{t('Cancel')}</button>
        <button type="button" className={btn.primary} onClick={send} disabled={sending || !to.trim()}>
          <Send size={15} /> {sending ? t('Sending…') : t('Send')}
        </button>
      </>}
    >
      <div className="px-6 py-5 space-y-4">
        <FormError text={err} />
        <Field label={t('To')}><input type="email" className={inputCls} value={to} onChange={e => setTo(e.target.value)} /></Field>
        <Field label={t('Subject')}><input className={inputCls} value={subject} onChange={e => setSubject(e.target.value)} /></Field>
        <Field label={t('Message')}><textarea rows={9} className={areaCls} value={body} onChange={e => setBody(e.target.value)} /></Field>
      </div>
    </Modal>
  )
}
