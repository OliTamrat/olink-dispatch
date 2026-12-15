import React, { useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import * as Haptics from 'expo-haptics';
import { ShieldAlert, ShieldCheck } from 'lucide-react-native';
import Text from './AppText';
import { colors } from '../constants/theme';
import { SectionLabel, Panel, Button } from './ui';
import { toast } from './Toast';
import { fraudVerdict } from '../services/operator';

export interface FraudFlag {
  code: string;
  severity: 'high' | 'medium';
  text: string;
  detail?: {
    sender?: string; real?: string; looks_like?: string; owner?: string; how?: string; source?: string;
    domain?: string; reply_to?: string; address?: string; files?: string[];
    broker?: string; reasons?: string[]; on?: string;
    changes?: { field: string; label?: string }[];
  };
}
export interface FraudContext {
  source?: string; fraud_flags?: FraudFlag[]; fraud_checked_at?: string; fraud_checked_by?: string;
}

/** A serious warning that nobody has checked by phone yet. */
export function needsFraudCheck(ctx: FraudContext | null | undefined): boolean {
  return (ctx?.fraud_flags ?? []).some((f) => f.severity === 'high') && !ctx?.fraud_checked_at;
}

/** One warning in the reader's language; unknown codes fall back to the server's sentence. */
export function fraudText(f: FraudFlag, t: TFunction): string {
  const d = f.detail ?? {};
  const who = d.source === 'own' ? t('fraud.yourCompany', 'your company') : (d.owner ?? d.looks_like ?? '');
  const vars = { real: d.real ?? d.sender ?? '', known: d.looks_like ?? '', who, defaultValue: f.text };
  switch (f.code) {
    case 'lookalike_domain': return d.how ? t(`fraud.how.${d.how}`, vars) : f.text;
    case 'known_fraud': return t('fraud.knownFraud', { domain: d.domain ?? d.sender ?? '', defaultValue: f.text });
    case 'reply_to_elsewhere': return t('fraud.replyTo', { domain: d.reply_to ?? '', defaultValue: f.text });
    case 'payment_change': return t('fraud.paymentChange', { defaultValue: f.text });
    case 'new_billing_address': return t('fraud.newBilling', { address: d.address ?? '', defaultValue: f.text });
    case 'payment_papers': return t('fraud.papers', { file: d.files?.[0] ?? '', defaultValue: f.text });
    case 'fmcsa_bad': return d.reasons?.length
      ? t('fraud.fmcsaBadReason', { broker: d.broker ?? '', reason: d.reasons[0], defaultValue: f.text })
      : t('fraud.fmcsaBad', { broker: d.broker ?? '', defaultValue: f.text });
    case 'fmcsa_changed': {
      const what = (d.changes ?? []).slice(0, 3)
        .map((c) => t(`fraud.field.${c.field}`, { defaultValue: (c.label ?? c.field).toLowerCase() })).join(', ');
      return t('fraud.fmcsaChanged', { broker: d.broker ?? '', date: d.on ?? '', what, defaultValue: f.text });
    }
  }
  return f.text;
}

export default function FraudCard({ approvalId, ctx, onChecked, onClosed }: {
  approvalId: string;
  ctx: FraudContext;
  onChecked: () => void;
  onClosed: (verdict: 'safe' | 'fraud', blockedDomain: string | null) => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState<'' | 'safe' | 'fraud'>('');
  const flags = ctx.fraud_flags ?? [];
  if (!flags.length) return null;
  const high = flags.some((f) => f.severity === 'high');
  const checked = !!ctx.fraud_checked_at;
  const accent = checked ? colors.success : high ? colors.error : colors.warning;
  const Icon = checked ? ShieldCheck : ShieldAlert;

  const answer = async (verdict: 'safe' | 'fraud') => {
    if (busy) return;
    setBusy(verdict);
    try {
      const r = await fraudVerdict(approvalId, verdict);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (r.closed) onClosed(verdict, r.blocked_domain);
      else { toast.success(t('fraud.checkedToast', 'Marked as checked. You can send the reply now.')); onChecked(); }
    } catch {
      toast.error(t('fraud.failed', 'Couldn’t save that. Try again.'));
    } finally { setBusy(''); }
  };

  return (
    <View>
      <SectionLabel style={{ marginTop: 0 }}>{t('fraud.title', 'Fraud check')}</SectionLabel>
      <Panel style={{ borderLeftWidth: 3, borderLeftColor: accent }}>
        <View style={s.body}>
          <View style={s.head}>
            <Icon size={22} color={accent} />
            <Text style={s.headText}>
              {checked ? t('fraud.checked', 'Checked by phone')
                : high ? t('fraud.scam', 'This could be a scam. Call before you reply or change anything.')
                : t('fraud.checkSender', 'Check this sender before you reply.')}
            </Text>
          </View>
          {flags.map((f, i) => (
            <View key={`${f.code}-${i}`} style={s.row}>
              <View style={[s.dot, { backgroundColor: f.severity === 'high' ? colors.error : colors.warning }]} />
              <Text style={s.rowText}>{fraudText(f, t)}</Text>
            </View>
          ))}
          {!checked && (
            <>
              <Text style={s.hint}>
                {t('fraud.howToCheck', 'Call them on a number you already had, not one from this email. Nothing is sent, and no bank or billing detail should change, until you do.')}
              </Text>
              <View style={{ gap: 10 }}>
                <Button variant="secondary" label={t('fraud.real', 'I called them, it’s real')} onPress={() => answer('safe')} loading={busy === 'safe'} disabled={!!busy} />
                <Button variant="danger" label={t('fraud.fraud', 'It’s fraud')} onPress={() => answer('fraud')} loading={busy === 'fraud'} disabled={!!busy} />
              </View>
            </>
          )}
        </View>
      </Panel>
    </View>
  );
}

const s = StyleSheet.create({
  body: { padding: 16, gap: 12 },
  head: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  headText: { flex: 1, fontSize: 17, lineHeight: 23, fontWeight: '600', color: colors.textPrimary },
  row: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  dot: { width: 7, height: 7, borderRadius: 4, marginTop: 8 },
  rowText: { flex: 1, fontSize: 15, lineHeight: 21, color: colors.textBody },
  hint: { fontSize: 14.5, lineHeight: 20, color: colors.textSecondary },
});
