import React, { useCallback, useEffect, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';
import Text from './AppText';
import { colors } from '../constants/theme';
import { Sheet, Field, Button, Notice, Panel, SectionLabel, ListRow } from './ui';
import { money, shortDate } from '../lib/format';
import { getInvoiceFollowups, sendInvoiceFollowup, skipInvoiceFollowup, apiError } from '../services/operator';
import type { InvoiceFollowup } from '../types';

/**
 * Payment follow-ups on the phone: Olink drafts a polite reminder for each
 * invoice that is past due. Nothing goes out until someone reviews it and
 * taps Send; Skip drops that one reminder.
 */
export default function PaymentFollowups({ canMoney, onOpenInvoice, refreshKey }: {
  canMoney: boolean;
  onOpenInvoice: (invoiceId: string) => void;
  refreshKey?: number;
}) {
  const { t } = useTranslation();
  const [items, setItems] = useState<InvoiceFollowup[]>([]);
  const [open, setOpen] = useState<InvoiceFollowup | null>(null);
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!canMoney) return;
    getInvoiceFollowups().then((f) => setItems(f.filter((x) => x.status === 'pending'))).catch(() => setItems([]));
  }, [canMoney]);
  useEffect(load, [load, refreshKey]);

  const stepLabel = (n: number) => (n >= 3
    ? t('invoice.followThird', 'Third reminder')
    : n === 2 ? t('invoice.followSecond', 'Second reminder')
    : t('invoice.followFirst', 'First reminder'));

  const review = (f: InvoiceFollowup) => {
    setOpen(f); setTo(f.to ?? ''); setSubject(f.subject); setBody(f.body); setErr(null);
  };

  const send = async () => {
    if (!open) return;
    setSaving(true); setErr(null);
    try {
      const sent = await sendInvoiceFollowup(open.id, { to: to.trim(), subject, body });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setNote(t('invoice.followSent', {
        n: open.invoice_number, to: sent.to ?? to.trim(), defaultValue: 'Reminder for invoice {{n}} sent to {{to}}.',
      }));
      setOpen(null);
      load();
    } catch (e) {
      setErr(apiError(e, t('invoice.followFailed', 'The reminder didn’t go. Nothing was sent.')));
    } finally { setSaving(false); }
  };

  const skip = async (f: InvoiceFollowup) => {
    setErr(null);
    try {
      await skipInvoiceFollowup(f.id);
      setItems((cur) => cur.filter((x) => x.id !== f.id));
      if (open?.id === f.id) setOpen(null);
    } catch (e) {
      setNote(apiError(e, t('invoice.followSkipFailed', 'That didn’t save. Try again.')));
    }
  };

  if (!canMoney || (items.length === 0 && !note)) return null;

  return (
    <View style={{ marginBottom: 14 }} accessibilityLabel={t('invoice.followTitle', 'Payment follow-ups')}>
      <SectionLabel>{t('invoice.followTitle', 'Payment follow-ups')}</SectionLabel>
      {note ? <Notice tone="info">{note}</Notice> : null}
      {items.length ? (
        <>
          <Text style={s.hint}>{t('invoice.followHint', 'Polite reminders for invoices past due. Nothing goes out until you send it.')}</Text>
          <Panel>
            {items.map((f) => (
              <ListRow
                key={f.id}
                title={t('invoice.followRow', {
                  step: stepLabel(f.step), n: f.invoice_number, defaultValue: '{{step}} for invoice {{n}}',
                })}
                subtitle={[
                  f.bill_to_name,
                  t('invoice.pastDueDays', { count: f.overdue_days, defaultValue: '{{count}} days past due' }),
                  f.due_at ? t('invoice.dueOn', { date: shortDate(f.due_at), defaultValue: 'Due {{date}}' }) : null,
                ].filter(Boolean).join(' · ')}
                trailing={f.total != null ? money(f.total) : undefined}
                chevron
                accessibilityLabel={`${stepLabel(f.step)} ${f.invoice_number}`}
                onPress={() => review(f)}
              />
            ))}
          </Panel>
        </>
      ) : null}

      <Sheet
        visible={!!open}
        onClose={() => setOpen(null)}
        eyebrow={open?.bill_to_name || undefined}
        title={open ? t('invoice.followRow', { step: stepLabel(open.step), n: open.invoice_number, defaultValue: '{{step}} for invoice {{n}}' }) : ''}
        footer={
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button label={t('invoice.followSkip', 'Skip')} variant="secondary" onPress={() => open && skip(open)} style={{ flex: 1 }} disabled={saving} />
            <Button label={t('invoice.send', 'Send')} onPress={send} loading={saving} disabled={saving || !to.trim() || !body.trim()} style={{ flex: 1 }} />
          </View>
        }
      >
        {err ? <Notice tone="error">{err}</Notice> : null}
        <Text style={s.hint}>{t('invoice.followSendHint', 'It goes from your connected mailbox with the invoice PDF attached. Change anything you like first.')}</Text>
        <Field label={t('invoice.to', 'To')} value={to} onChangeText={setTo} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
        <Field label={t('invoice.followSubject', 'Subject')} value={subject} onChangeText={setSubject} />
        <Field label={t('invoice.followMessage', 'Message')} value={body} onChangeText={setBody} multiline />
        {open ? (
          <Button label={t('invoice.followOpen', 'Open the invoice')} variant="ghost" onPress={() => { const id = open.invoice_id; setOpen(null); onOpenInvoice(id); }} />
        ) : null}
      </Sheet>
    </View>
  );
}

const s = StyleSheet.create({
  hint: { fontSize: 13, color: colors.textTertiary, marginBottom: 8 },
});
