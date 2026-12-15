import React, { useEffect, useState } from 'react';
import { View, StyleSheet, Pressable } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Check, Receipt } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import Text from './AppText';
import StatusBadge from './StatusBadge';
import { colors, fonts } from '../constants/theme';
import { Sheet, Field, Button, Notice, Panel, SectionLabel, InfoRow, ListRow } from './ui';
import { money, shortDate } from '../lib/format';
import {
  getInvoice, createInvoice, refillInvoice, sendInvoice, markInvoice, factorInvoice, apiError, type InvoiceMarkInput,
} from '../services/operator';
import type { Invoice, InvoiceBrief, InvoiceDetail, InvoiceDocKind, InvoiceStatus, Load } from '../types';

/**
 * Invoices on the phone: make one from a delivered load, send it to the broker
 * or as a factoring packet with the load documents, and record what happened
 * (sent, factored, paid, disputed, void). Changing single amounts and the PDF
 * are on the web dashboard; here "Refill from the load" picks up the load's
 * charges as they stand. The server owns every number and rule.
 */

/** Roles the server lets create, send and mark invoices. */
export const MONEY_ROLES = ['owner', 'dispatcher', 'accountant'];

const STATUS_COLOR: Record<InvoiceStatus, string> = {
  draft: colors.warning, submitted: colors.accent, factored: colors.info, paid: colors.success, disputed: colors.error, void: colors.textMuted,
};

export function useInvoiceStatus() {
  const { t } = useTranslation();
  const label = (s: InvoiceStatus) => ({
    draft: t('invoice.status.draft', 'Draft'),
    submitted: t('invoice.status.submitted', 'Sent'),
    factored: t('invoice.status.factored', 'Factored'),
    paid: t('invoice.status.paid', 'Paid'),
    disputed: t('invoice.status.disputed', 'Disputed'),
    void: t('invoice.status.void', 'Void'),
  })[s] ?? s;
  const pastDue = (i: Pick<Invoice, 'status' | 'overdue_days'>) => i.overdue_days > 0 && (i.status === 'submitted' || i.status === 'disputed');
  const badge = (i: Pick<Invoice, 'status' | 'overdue_days'>) => (pastDue(i)
    ? <StatusBadge status="late" color={colors.error} label={t('invoice.pastDueDays', { count: i.overdue_days, defaultValue: '{{count}} days past due' })} />
    : <StatusBadge status={i.status} color={STATUS_COLOR[i.status]} label={label(i.status)} />);
  return { label, badge, pastDue };
}

const plain = (v: string) => v.replace(/[$,\s]/g, '');
const badNum = (v: string) => v.trim() !== '' && !(Number(plain(v)) >= 0);
const num = (v: string) => (v.trim() === '' ? null : Number(plain(v)));
const today = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** Whether a load can be billed now: delivered, or cancelled with a truck-order-not-used fee. */
export function billableNow(l: Load): boolean {
  if (l.status === 'delivered') return true;
  return l.status === 'cancelled' && !!l.charges?.tonu_amount;
}

/* ───────────────────────── On the load screen ───────────────────────── */

export function InvoiceCard({ load, canMoney, onOpen, onCreated }: {
  load: Load; canMoney: boolean; onOpen: (id: string) => void; onCreated: (inv: Invoice) => void;
}) {
  const { t } = useTranslation();
  const { badge } = useInvoiceStatus();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const inv: InvoiceBrief | null | undefined = load.invoice;
  if (load.invoice === undefined) return null; // the list row, before the full load arrives

  const create = async () => {
    setBusy(true); setErr(null);
    try {
      const made = await createInvoice(load.id);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onCreated(made);
    } catch (e) {
      setErr(apiError(e, t('invoice.createFailed', 'Could not make the invoice. Try again.')));
    } finally { setBusy(false); }
  };

  return (
    <>
      <SectionLabel>{t('invoice.title', 'Invoice')}</SectionLabel>
      <Panel>
        {inv ? (
          <ListRow
            leading={<Receipt size={20} color={colors.accent} />}
            title={t('invoice.numberTotal', { n: inv.invoice_number, total: money(inv.total, { cents: true }), defaultValue: 'Invoice {{n}} · {{total}}' })}
            subtitle={inv.paid_at
              ? t('invoice.paidOn', { date: shortDate(inv.paid_at), defaultValue: 'Paid {{date}}' })
              : inv.due_at ? t('invoice.dueOn', { date: shortDate(inv.due_at), defaultValue: 'Due {{date}}' }) : t('invoice.notSent', 'Not sent yet')}
            trailingSub={badge(inv)}
            chevron
            onPress={() => onOpen(inv.id)}
          />
        ) : billableNow(load) ? (
          <View style={s.pad}>
            <Text style={s.body}>
              {load.status === 'cancelled'
                ? t('invoice.billTonu', 'Bill the broker the truck-order-not-used fee.')
                : t('invoice.notBilled', 'Delivered and not billed yet.')}
            </Text>
            {err ? <Notice tone="error">{err}</Notice> : null}
            {canMoney
              ? <Button label={t('invoice.create', 'Create invoice')} icon={Receipt} onPress={create} loading={busy} />
              : <Text style={s.hint}>{t('invoice.whoCan', 'An owner, dispatcher or accountant can make the invoice.')}</Text>}
          </View>
        ) : (
          <View style={s.pad}><Text style={s.hint}>{t('invoice.afterDelivery', 'You can bill this load once it is delivered.')}</Text></View>
        )}
      </Panel>
    </>
  );
}

/* ───────────────────────── One invoice ───────────────────────── */

type Mode = 'view' | 'send' | 'packet' | 'factor' | InvoiceMarkInput['status'];

/** What a load document is, in the words a factoring company uses. */
export function useDocKind() {
  const { t } = useTranslation();
  return (k: InvoiceDocKind | undefined): string | null => {
    switch (k) {
      case 'ratecon': return t('invoice.kind.ratecon', 'Rate con');
      case 'bol': return t('invoice.kind.bol', 'BOL');
      case 'pod': return t('invoice.kind.pod', 'POD');
      case 'lumper': return t('invoice.kind.lumper', 'Lumper receipt');
      case 'scale': return t('invoice.kind.scale', 'Scale ticket');
      case 'detention': return t('invoice.kind.detention', 'Detention papers');
      case 'damage': return t('invoice.kind.damage', 'Damage photo');
      default: return null;
    }
  };
}

export function InvoiceSheet({ invoiceId, onClose, canMoney, onChanged }: {
  invoiceId: string | null; onClose: () => void; canMoney: boolean; onChanged: (inv: Invoice) => void;
}) {
  const { t } = useTranslation();
  const { label, badge } = useInvoiceStatus();
  const kindOf = useDocKind();
  const [sentNote, setSentNote] = useState<string | null>(null);
  const [inv, setInv] = useState<InvoiceDetail | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('view');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // send
  const [to, setTo] = useState('');
  const [message, setMessage] = useState('');
  const [docs, setDocs] = useState<Set<string>>(new Set());
  // mark
  const [amount, setAmount] = useState('');
  const [day, setDay] = useState(today());
  const [reason, setReason] = useState('');

  const reload = (id: string) => getInvoice(id)
    .then((d) => { setInv(d); setLoadErr(null); })
    .catch((e) => setLoadErr(apiError(e, t('invoice.loadFailed', 'Could not load this invoice.'))));

  useEffect(() => {
    setMode('view'); setErr(null); setInv(null); setLoadErr(null); setSentNote(null);
    if (invoiceId) reload(invoiceId);
  }, [invoiceId]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = (m: Mode) => {
    if (!inv) return;
    setErr(null);
    if (m === 'send' || m === 'packet') {
      setTo((m === 'packet' ? inv.factoring_email_default : inv.bill_to_email) ?? '');
      setMessage('');
      // A factoring packet starts with the papers factors fund on; damage
      // photos and other files stay unticked but can still be picked.
      const hasKinds = inv.documents.some((d) => d.in_packet != null);
      setDocs(new Set(inv.documents.filter((d) => m !== 'packet' || !hasKinds || d.in_packet).map((d) => d.id)));
    }
    if (m === 'paid') {
      const expected = inv.factoring_company && inv.net_amount != null ? inv.net_amount : inv.total;
      setAmount(String(expected)); setDay(today());
    }
    if (m === 'disputed' || m === 'void') setReason('');
    setMode(m);
  };

  const done = (next: Invoice) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onChanged(next);
    setMode('view');
    if (invoiceId) reload(invoiceId);
  };

  const run = async (fn: () => Promise<Invoice>, fallback: string) => {
    setSaving(true); setErr(null);
    try { done(await fn()); } catch (e) { setErr(apiError(e, fallback)); } finally { setSaving(false); }
  };

  const send = () => {
    if (!inv) return;
    if (!to.trim()) return setErr(t('invoice.needTo', 'Who should get it? Add an email address.'));
    run(() => sendInvoice(inv.id, {
      to: to.trim(), message: message.trim() || null, document_ids: Array.from(docs), factoring: mode === 'packet',
    }), t('invoice.sendFailed', 'It wasn’t sent. Try again.'));
  };

  const factor = async () => {
    if (!inv) return;
    setSaving(true); setErr(null); setSentNote(null);
    try {
      const next = await factorInvoice(inv.id);
      setSentNote(t('invoice.factorSent', {
        company: next.factoring_company ?? inv.factoring_company_default ?? '', count: next.sent.documents.length,
        defaultValue: 'Sent to {{company}}: the invoice and {{count}} documents.',
      }));
      done(next);
    } catch (e) {
      setErr(apiError(e, t('invoice.factorFailed', 'The packet didn’t go. Nothing was sent.')));
    } finally { setSaving(false); }
  };

  const mark = () => {
    if (!inv || mode === 'view' || mode === 'send' || mode === 'packet' || mode === 'factor') return;
    const body: InvoiceMarkInput = { status: mode };
    if (mode === 'paid') {
      if (amount.trim() === '' || badNum(amount)) return setErr(t('invoice.needAmount', 'Enter the amount that was paid.'));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day.trim())) return setErr(t('invoice.badDate', 'Use a date like 2026-12-01.'));
      body.paid_amount = num(amount);
      body.paid_at = `${day.trim()}T12:00:00`;
    }
    if (mode === 'disputed' || mode === 'void') {
      if (!reason.trim()) return setErr(mode === 'void' ? t('invoice.needVoidReason', 'Say why it is being voided.') : t('invoice.needDispute', 'Say what the broker disputes.'));
      body.reason = reason.trim();
    }
    run(() => markInvoice(inv.id, body), t('invoice.markFailed', 'That wasn’t saved. Try again.'));
  };

  const markLabel = (m: InvoiceMarkInput['status']) => ({
    submitted: inv?.status === 'paid' ? t('invoice.undoPaid', 'Undo paid') : t('invoice.markSent', 'Mark sent'),
    factored: t('invoice.markFactored', 'Mark factored'),
    paid: t('invoice.markPaid', 'Mark paid'),
    disputed: t('invoice.markDisputed', 'Mark disputed'),
    void: t('invoice.void', 'Void invoice'),
  })[m];

  const title = !inv ? t('invoice.title', 'Invoice')
    : mode === 'send' ? t('invoice.sendTitle', { n: inv.invoice_number, defaultValue: 'Send invoice {{n}}' })
    : mode === 'packet' ? t('invoice.packet', 'Send factoring packet')
    : mode === 'factor' ? t('invoice.factorTo', { company: inv.factoring_company_default ?? '', defaultValue: 'Send to {{company}}' })
    : mode === 'view' ? t('invoice.numbered', { n: inv.invoice_number, defaultValue: 'Invoice {{n}}' })
    : markLabel(mode);

  const footer = !inv || !canMoney ? undefined
    : mode === 'view' ? undefined
    : (
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button label={t('common.cancel', 'Cancel')} variant="secondary" onPress={() => { setMode('view'); setErr(null); }} style={{ flex: 1 }} />
        <Button
          label={mode === 'factor' ? t('invoice.sendNow', 'Send now') : mode === 'send' || mode === 'packet' ? t('invoice.send', 'Send') : mode === 'void' ? t('invoice.void', 'Void invoice') : t('common.save', 'Save')}
          variant={mode === 'void' ? 'danger' : 'primary'}
          onPress={mode === 'factor' ? factor : mode === 'send' || mode === 'packet' ? send : mark}
          loading={saving}
          disabled={(mode === 'send' || mode === 'packet' || mode === 'factor') && !inv.mailbox_connected || (mode === 'factor' && !inv.pod_on_file)}
          style={{ flex: 1.4 }}
        />
      </View>
    );

  const sendable = inv && inv.status !== 'void' && inv.status !== 'paid';
  const canFactor = !!inv && canMoney && inv.factoring_ready && ['draft', 'submitted', 'disputed'].includes(inv.status);
  const marks = inv ? inv.next.filter((n) => n !== 'draft') as InvoiceMarkInput['status'][] : [];
  const noMailbox = t('invoice.noMailbox', 'No mailbox is connected, so Olink can’t email it. Send the PDF from the web dashboard yourself, then mark it sent.');

  return (
    <Sheet visible={!!invoiceId} onClose={onClose} eyebrow={inv?.bill_to_name || undefined} title={title} footer={footer}>
      {loadErr ? <Notice tone="error">{loadErr}</Notice> : null}
      {!inv ? (loadErr ? null : <Text style={s.hint}>{t('common.loading', 'Loading…')}</Text>) : mode === 'view' ? (
        <View style={{ gap: 4 }}>
          <View style={s.head}>
            <Text style={s.total}>{money(inv.total, { cents: true })}</Text>
            {badge(inv)}
          </View>
          {sentNote ? <Notice tone="info">{sentNote}</Notice> : null}
          {inv.auto_drafted && inv.status === 'draft' ? (
            <Notice tone="info">{t('invoice.autoDrafted', 'Olink drafted this invoice when the POD came in. Check the charges, then send it.')}</Notice>
          ) : null}
          {inv.status === 'disputed' && inv.disputed_reason ? <Notice tone="warning">{t('invoice.disputedBecause', { reason: inv.disputed_reason, defaultValue: 'Disputed: {{reason}}' })}</Notice> : null}
          {inv.status === 'void' && inv.void_reason ? <Notice tone="info">{t('invoice.voidedBecause', { reason: inv.void_reason, defaultValue: 'Voided: {{reason}}' })}</Notice> : null}
          {inv.status === 'paid' && inv.short_paid ? <Notice tone="warning">{t('invoice.shortPaid', { amt: money(inv.short_paid, { cents: true }), defaultValue: 'Paid {{amt}} less than the invoice total.' })}</Notice> : null}

          <SectionLabel>{t('invoice.charges', 'Charges')}</SectionLabel>
          <Panel>
            {inv.lines.map((l, i) => (
              <View key={i} style={s.line}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.lineLabel}>{l.label}</Text>
                  {l.detail ? <Text style={s.lineSub}>{l.detail}</Text> : null}
                </View>
                <Text style={s.lineValue}>{money(l.amount, { cents: true })}</Text>
              </View>
            ))}
            <View style={s.line}>
              <Text style={[s.lineLabel, { flex: 1, color: colors.textPrimary, fontWeight: '700' }]}>{t('invoice.totalDue', 'Total due')}</Text>
              <Text style={[s.lineValue, { fontWeight: '700' }]}>{money(inv.total, { cents: true })}</Text>
            </View>
            {inv.factoring_company && inv.net_amount != null ? (
              <InfoRow label={t('invoice.youReceive', { pct: inv.factoring_fee_pct ?? 0, defaultValue: 'You receive (after {{pct}}% fee)' })} value={money(inv.net_amount, { cents: true })} />
            ) : null}
          </Panel>

          <SectionLabel>{t('invoice.details', 'Details')}</SectionLabel>
          <Panel>
            <InfoRow label={t('invoice.status.label', 'Status')} value={label(inv.status)} />
            <InfoRow label={t('invoice.billTo', 'Bill to')} value={inv.bill_to_name || '—'} />
            {inv.load_number ? <InfoRow label={t('invoice.load', 'Load')} value={inv.load_number} mono /> : null}
            <InfoRow label={t('invoice.terms', 'Terms')} value={inv.terms_days != null ? t('invoice.net', { n: inv.terms_days, defaultValue: 'Net {{n}}' }) : '—'} />
            <InfoRow label={t('invoice.sent', 'Sent')} value={inv.submitted_at ? shortDate(inv.submitted_at) : '—'} />
            {inv.sent_to ? <InfoRow label={t('invoice.sentTo', 'Sent to')} value={inv.sent_to} /> : null}
            <InfoRow label={t('invoice.due', 'Due')} value={inv.due_at ? shortDate(inv.due_at) : '—'} />
            {inv.pod_on_file != null ? <InfoRow label={t('invoice.kind.pod', 'POD')} value={inv.pod_on_file ? t('invoice.onFile', 'On file') : t('invoice.notYet', 'Not yet')} /> : null}
            {inv.factoring_company ? <InfoRow label={t('invoice.factoredWith', 'Factored with')} value={inv.factoring_company} /> : null}
            {inv.paid_at ? <InfoRow label={t('invoice.paid', 'Paid')} value={`${shortDate(inv.paid_at)} · ${money(inv.paid_amount, { cents: true })}`} /> : null}
          </Panel>

          {canMoney && sendable ? (
            <View style={{ gap: 10, marginTop: 14 }}>
              {!inv.mailbox_connected ? <Notice tone="info">{noMailbox}</Notice> : null}
              <Button label={inv.status === 'draft' ? t('invoice.sendBroker', 'Send to the broker') : t('invoice.sendAgain', 'Send again')} onPress={() => open('send')} disabled={!inv.mailbox_connected} />
              {canFactor ? <Button label={t('invoice.factorTo', { company: inv.factoring_company_default ?? '', defaultValue: 'Send to {{company}}' })} variant="secondary" onPress={() => open('factor')} disabled={!inv.mailbox_connected} /> : null}
              {canFactor ? <Button label={t('invoice.choosePapers', 'Choose the papers yourself')} variant="ghost" onPress={() => open('packet')} disabled={!inv.mailbox_connected} /> : null}
            </View>
          ) : null}
          {canMoney && marks.length ? (
            <View style={s.marks}>
              {marks.map((m) => (
                <Button key={m} label={markLabel(m)} variant={m === 'void' ? 'danger' : 'secondary'} onPress={() => open(m)} style={s.markBtn} />
              ))}
              {inv.editable ? (
                <Button label={t('invoice.refill', 'Refill from the load')} variant="secondary" loading={saving}
                  onPress={() => run(() => refillInvoice(inv.id), t('invoice.refillFailed', 'Could not refill the invoice. Try again.'))} style={s.markBtn} />
              ) : null}
            </View>
          ) : null}
          {err ? <View style={{ marginTop: 10 }}><Notice tone="error">{err}</Notice></View> : null}
          {canMoney && inv.editable ? <Text style={[s.hint, { marginTop: 10 }]}>{t('invoice.editOnWeb', 'To change single amounts or get the PDF, open Billing on the web dashboard.')}</Text> : null}
        </View>
      ) : mode === 'factor' ? (
        <View style={{ gap: 10 }}>
          {err ? <Notice tone="error">{err}</Notice> : null}
          {!inv.mailbox_connected ? <Notice tone="info">{noMailbox}</Notice> : null}
          {!inv.pod_on_file ? (
            <Notice tone="warning">{t('invoice.noPod', 'The POD isn’t on file yet, and factoring companies won’t fund without it. The driver can send it from the app, or you can upload it on the load.')}</Notice>
          ) : (
            <>
              <Text style={s.body}>
                {t('invoice.factorConfirm', {
                  n: inv.invoice_number, company: inv.factoring_company_default ?? '', email: inv.factoring_email_default ?? '',
                  defaultValue: 'Invoice {{n}} goes to {{company}} at {{email}}, with these papers:',
                })}
              </Text>
              <Panel>
                {inv.documents.filter((d) => d.in_packet).map((d) => (
                  <InfoRow key={d.id} label={kindOf(d.kind) ?? d.file_name} value={d.file_name} />
                ))}
              </Panel>
              {inv.factoring_fee_pct_default != null ? (
                <Text style={s.hint}>{t('invoice.feeNote', { pct: inv.factoring_fee_pct_default, defaultValue: 'Your fee of {{pct}}% is used to show what you receive.' })}</Text>
              ) : null}
            </>
          )}
        </View>
      ) : mode === 'send' || mode === 'packet' ? (
        <>
          {err ? <Notice tone="error">{err}</Notice> : null}
          {!inv.mailbox_connected ? <Notice tone="info">{noMailbox}</Notice> : null}
          <Text style={s.hint}>
            {mode === 'packet'
              ? t('invoice.packetHint', { company: inv.factoring_company_default ?? '', defaultValue: 'The invoice and the documents you pick go to {{company}}. The invoice tells the broker to pay them.' })
              : t('invoice.sendHint', 'The invoice PDF and the documents you pick go from your connected mailbox.')}
          </Text>
          <Field label={t('invoice.to', 'To')} value={to} onChangeText={setTo} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
          <Field label={t('invoice.message', 'Message (optional)')} value={message} onChangeText={setMessage} multiline />
          <Text style={s.pickLabel}>{t('invoice.attach', 'Attach documents')}</Text>
          {inv.documents.length === 0 ? (
            <Text style={s.hint}>
              {mode === 'packet'
                ? t('invoice.noDocsPacket', 'This load has no documents yet. Most factoring companies want the rate confirmation and signed POD; add them on the load first.')
                : t('invoice.noDocs', 'This load has no documents yet. Only the invoice will go.')}
            </Text>
          ) : (
            <Panel>
              {inv.documents.map((d) => {
                const on = docs.has(d.id);
                return (
                  <Pressable
                    key={d.id}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    onPress={() => setDocs((p) => { const n = new Set(p); if (n.has(d.id)) n.delete(d.id); else n.add(d.id); return n; })}
                    style={s.doc}
                  >
                    <View style={[s.box, on && s.boxOn]}>{on ? <Check size={13} color={colors.accentInk} /> : null}</View>
                    <Text style={s.docName} numberOfLines={1}>{d.file_name}</Text>
                    {kindOf(d.kind) ? <Text style={s.hint}>{kindOf(d.kind)}</Text> : null}
                  </Pressable>
                );
              })}
            </Panel>
          )}
        </>
      ) : (
        <>
          {err ? <Notice tone="error">{err}</Notice> : null}
          {mode === 'paid' ? (
            <>
              <Field label={inv.factoring_company ? t('invoice.amountAfterFee', 'Amount paid (after the factoring fee)') : t('invoice.amountPaid', 'Amount paid')}
                prefix="$" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
              <Field label={t('invoice.paidOnDate', 'Paid on (YYYY-MM-DD)')} value={day} onChangeText={setDay} autoCapitalize="none" autoCorrect={false} />
            </>
          ) : mode === 'disputed' || mode === 'void' ? (
            <Field label={mode === 'void' ? t('invoice.why', 'Why') : t('invoice.whatDisputed', 'What the broker disputes')} value={reason} onChangeText={setReason} multiline />
          ) : (
            <Text style={s.body}>
              {mode === 'submitted' && inv.status === 'paid' ? t('invoice.undoHint', 'It goes back to sent and waiting for payment.')
                : mode === 'submitted' ? t('invoice.markSentHint', 'For an invoice you sent yourself. The due date counts from today.')
                : t('invoice.markFactoredHint', 'For an invoice your factoring company already has.')}
            </Text>
          )}
          {mode === 'void' ? <Text style={s.hint}>{t('invoice.voidHint', 'A void invoice stays on record with its number. You can make a new one for the load.')}</Text> : null}
        </>
      )}
    </Sheet>
  );
}

const s = StyleSheet.create({
  pad: { padding: 16, gap: 10 },
  body: { fontSize: 15, color: colors.textSecondary },
  hint: { fontSize: 13, color: colors.textTertiary },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 6 },
  total: { fontFamily: fonts.display, fontSize: 30, color: colors.textPrimary },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  lineLabel: { fontSize: 15, color: colors.textSecondary },
  lineSub: { fontSize: 12.5, color: colors.textTertiary, marginTop: 2 },
  lineValue: { fontSize: 15.5, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  marks: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  markBtn: { flexGrow: 1 },
  pickLabel: { fontSize: 13.5, fontWeight: '600', color: colors.textMuted, marginBottom: 8, marginTop: 4 },
  doc: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  box: { width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, borderColor: colors.textTertiary, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  docName: { flex: 1, fontSize: 15, color: colors.textPrimary },
});
