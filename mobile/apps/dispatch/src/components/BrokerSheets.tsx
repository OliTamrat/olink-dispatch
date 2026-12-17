import React, { useEffect, useState } from 'react';
import { View, StyleSheet, Pressable, Switch } from 'react-native';
import * as Haptics from 'expo-haptics';
import { ShieldCheck, ShieldAlert, ShieldQuestion, BadgeCheck, Ban, Star, ChevronRight } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import Text from './AppText';
import { colors } from '../constants/theme';
import { Sheet, Field, Button, Notice } from './ui';
import { createBroker, editBroker, apiError } from '../services/operator';
import type { Broker, BrokerFmcsa, BrokerInput, BrokerVerification, FmcsaStatus, LoadBroker } from '../types';

/**
 * Brokers on the phone: the saved record, its FMCSA check and whether the
 * office trusts it. The verdict and its reasons come from the server, which
 * reads FMCSA's own registry; nothing here is guessed. Verified and blocked
 * are the office's own call, and the server writes them to the audit log.
 */

/** Roles the server lets save, edit, verify, block and check brokers. */
export const BROKER_EDITORS = ['owner', 'dispatcher'];

type Tone = 'ok' | 'warn' | 'bad' | 'muted';
const TONE: Record<Tone, { fg: string; bg: string }> = {
  ok: { fg: colors.success, bg: colors.successSoft },
  warn: { fg: colors.warning, bg: colors.warningSoft },
  bad: { fg: colors.error, bg: colors.errorSoft },
  muted: { fg: colors.textMuted, bg: colors.panel },
};

export const fmcsaTone = (s: FmcsaStatus | null | undefined): Tone =>
  s === 'ok' ? 'ok' : s === 'warning' ? 'warn' : s === 'bad' || s === 'not_found' ? 'bad' : 'muted';

export function fmcsaLabel(t: TFunction, s: FmcsaStatus | null | undefined): string {
  switch (s) {
    case 'ok': return t('broker.fmcsa.ok', 'FMCSA: authorized');
    case 'warning': return t('broker.fmcsa.warning', 'FMCSA: check this');
    case 'bad': return t('broker.fmcsa.bad', 'FMCSA: not authorized');
    case 'not_found': return t('broker.fmcsa.notFound', 'FMCSA: no record');
    case 'error': return t('broker.fmcsa.error', 'FMCSA didn’t answer');
    case 'not_configured': return t('broker.fmcsa.off', 'FMCSA check off');
    default: return t('broker.fmcsa.none', 'Not checked');
  }
}

/**
 * The server writes FMCSA reasons in English (services/fmcsa.py). These are
 * its fixed sentences, keyed for Spanish; the two with a number or a date are
 * matched by shape. Anything else shows as written.
 */
const REASON_KEYS: Record<string, string> = {
  'FMCSA says it is not allowed to operate.': 'notAllowed',
  'Its USDOT registration is inactive.': 'inactive',
  'It has carrier authority but no active broker authority. A carrier selling you a load it booked is a double-brokering sign.': 'carrierOnly',
  'It has no active broker authority.': 'noAuthority',
  "FMCSA didn't say whether it holds broker authority.": 'authorityUnknown',
  "FMCSA didn't say whether it is allowed to operate.": 'operateUnknown',
  'No broker bond is on file.': 'noBond',
  'Allowed to operate, with active broker authority.': 'allowed',
  'Enter an MC or DOT number to check.': 'needNumber',
  "FMCSA checks aren't switched on for this account yet.": 'notOn',
  "FMCSA didn't answer. Try again in a few minutes.": 'noAnswer',
};
export function reasonText(t: TFunction, r: string): string {
  const key = REASON_KEYS[r];
  if (key) return t(`broker.reason.${key}`, r);
  let m = /^FMCSA has no record for (.+)\.$/.exec(r);
  if (m) return t('broker.reason.noRecord', { searched: m[1], defaultValue: 'FMCSA has no record for {{searched}}.' });
  m = /^It has an out-of-service order from (.+)\.$/.exec(r);
  if (m) return t('broker.reason.oosFrom', { date: m[1], defaultValue: 'It has an out-of-service order from {{date}}.' });
  if (r === 'It has an out-of-service order.') return t('broker.reason.oos', r);
  return r;
}

export function Pill({ tone, icon: I, label }: { tone: Tone; icon?: typeof ShieldCheck; label: string }) {
  const c = TONE[tone];
  return (
    <View style={[s.pill, { backgroundColor: c.bg }]}>
      {I ? <I size={12} color={c.fg} /> : null}
      <Text style={[s.pillText, { color: c.fg }]} numberOfLines={1}>{label}</Text>
    </View>
  );
}

export function FmcsaPill({ status }: { status: FmcsaStatus | null | undefined }) {
  const { t } = useTranslation();
  const tone = fmcsaTone(status);
  const I = tone === 'ok' ? ShieldCheck : tone === 'muted' ? ShieldQuestion : ShieldAlert;
  return <Pill tone={tone} icon={I} label={fmcsaLabel(t, status)} />;
}

export function VerifyPill({ v, blocked }: { v: BrokerVerification; blocked?: boolean }) {
  const { t } = useTranslation();
  if (blocked || v === 'blocked') return <Pill tone="bad" icon={Ban} label={t('broker.blocked', 'Blocked')} />;
  if (v === 'verified') return <Pill tone="ok" icon={BadgeCheck} label={t('broker.verified', 'Verified')} />;
  return <Pill tone="muted" label={t('broker.notVerified', 'Not verified')} />;
}

export function PreferredPill() {
  const { t } = useTranslation();
  return <Pill tone="muted" icon={Star} label={t('broker.preferred', 'Preferred')} />;
}

/** The FMCSA answer: verdict, the reasons, and the registry facts behind it. */
export function FmcsaFacts({ fmcsa }: { fmcsa: BrokerFmcsa }) {
  const { t } = useTranslation();
  const auth = (v: string | null) => (v === 'A' ? t('broker.active', 'Active') : v === 'I' ? t('broker.inactive', 'Inactive') : v === 'N' ? t('broker.noneAuth', 'None') : t('broker.unknown', 'Unknown'));
  const yn = (v: boolean | null) => (v === true ? t('broker.yes', 'Yes') : v === false ? t('broker.no', 'No') : t('broker.unknown', 'Unknown'));
  const rows: [string, string][] = [
    ...(fmcsa.legal_name ? [[t('broker.legalName', 'Legal name'), fmcsa.legal_name] as [string, string]] : []),
    ...(fmcsa.dot_number ? [['USDOT', fmcsa.dot_number] as [string, string]] : []),
    [t('broker.authority', 'Broker authority'), auth(fmcsa.broker_authority)],
    [t('broker.allowed', 'Allowed to operate'), yn(fmcsa.allowed_to_operate)],
    [t('broker.bond', 'Bond on file'), yn(fmcsa.bond_on_file)],
  ];
  return (
    <View style={{ gap: 6, marginTop: 10 }}>
      {fmcsa.reasons.map((r, i) => <Text key={i} style={s.reason}>{reasonText(t, r)}</Text>)}
      {fmcsa.legal_name || fmcsa.dot_number ? (
        <View style={{ marginTop: 6, gap: 4 }}>
          {rows.map(([k, v]) => (
            <View key={k} style={s.factRow}>
              <Text style={s.factLabel}>{k}</Text>
              <Text style={s.factValue} numberOfLines={1}>{v}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/* ───────────────────────── On the load screen ───────────────────────── */

/** The saved broker behind a load: trust status, FMCSA verdict, terms. */
export function LoadBrokerCard({ broker, onOpen }: { broker: LoadBroker; onOpen: () => void }) {
  const { t } = useTranslation();
  const blocked = broker.is_blocked || broker.verification_status === 'blocked';
  const warn = !blocked && broker.fmcsa_status && broker.fmcsa_status !== 'ok' ? broker.fmcsa_reasons[0] : null;
  const facts = [
    broker.mc_number ? `MC ${broker.mc_number}` : null,
    broker.payment_terms != null ? t('broker.paysIn', { n: broker.payment_terms, defaultValue: 'Pays in {{n}} days' }) : null,
  ].filter(Boolean).join(' · ');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('broker.openBroker', { name: broker.company_name, defaultValue: 'Open {{name}}' })}
      onPress={() => { Haptics.selectionAsync(); onOpen(); }}
      style={({ pressed }) => [s.loadCard, pressed && { backgroundColor: colors.panelPressed }]}
    >
      <View style={{ flex: 1, gap: 6 }}>
        <View style={s.pills}>
          <VerifyPill v={broker.verification_status} blocked={blocked} />
          <FmcsaPill status={broker.fmcsa_status} />
          {broker.is_preferred ? <PreferredPill /> : null}
        </View>
        {blocked && broker.block_reason ? <Text style={[s.reason, { color: colors.error }]}>{broker.block_reason}</Text> : null}
        {warn ? <Text style={[s.reason, { color: colors.warning }]}>{reasonText(t, warn)}</Text> : null}
        <Text style={s.sub}>{facts || t('broker.saved', 'Saved broker')}</Text>
      </View>
      <ChevronRight size={16} color={colors.textTertiary} />
    </Pressable>
  );
}

/* ───────────────────────── Save and edit ───────────────────────── */

const orNull = (v: string) => (v.trim() ? v.trim() : null);

/**
 * Save a broker (from a name seen on loads, or from scratch) or edit a saved
 * one. The server checks every field, adds the email's domain on its own and
 * runs the FMCSA check when a new broker has an MC or DOT number.
 */
export function BrokerFormSheet({ visible, broker, seed, onClose, onSaved }: {
  visible: boolean;
  broker?: Broker | null;
  seed?: { company_name?: string | null; email?: string | null } | null;
  onClose: () => void;
  onSaved: (b: Broker, isNew: boolean) => void;
}) {
  const { t } = useTranslation();
  const [f, setF] = useState({
    company_name: '', mc_number: '', dot_number: '', contact_name: '', email: '', phone: '',
    billing_email: '', payment_terms: '', notes: '', is_preferred: false,
  });
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!visible) return;
    setErr(null); setSaving(false);
    setF({
      company_name: broker?.company_name ?? seed?.company_name ?? '',
      mc_number: broker?.mc_number ?? '',
      dot_number: broker?.dot_number ?? '',
      contact_name: broker?.contact_name ?? '',
      email: broker?.email ?? seed?.email ?? '',
      phone: broker?.phone ?? '',
      billing_email: broker?.billing_email ?? '',
      payment_terms: broker?.payment_terms != null ? String(broker.payment_terms) : '',
      notes: broker?.notes ?? '',
      is_preferred: !!broker?.is_preferred,
    });
  }, [visible, broker, seed]);
  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }));

  const save = async () => {
    if (!f.company_name.trim()) return setErr(t('broker.needName', 'Enter the broker’s name.'));
    const terms = f.payment_terms.trim() === '' ? null : Number(f.payment_terms);
    if (terms !== null && (!Number.isInteger(terms) || terms < 0 || terms > 180)) {
      return setErr(t('broker.badTerms', 'Payment terms should be a number of days, 0 to 180.'));
    }
    const body: BrokerInput = {
      company_name: f.company_name.trim(),
      mc_number: orNull(f.mc_number),
      dot_number: orNull(f.dot_number),
      contact_name: orNull(f.contact_name),
      email: orNull(f.email),
      phone: orNull(f.phone),
      billing_email: orNull(f.billing_email),
      payment_terms: terms,
      notes: orNull(f.notes),
      is_preferred: f.is_preferred,
    };
    setSaving(true); setErr(null);
    try {
      const saved = broker ? await editBroker(broker.id, body) : await createBroker({ ...body, check_fmcsa: true });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onSaved(saved, !broker);
    } catch (e) {
      setErr(apiError(e, t('broker.saveFailed', 'Couldn’t save the broker. Try again.')));
    } finally { setSaving(false); }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={broker ? t('broker.edit', 'Edit broker') : t('broker.save', 'Save broker')}
      footer={<Button label={broker ? t('broker.saveChanges', 'Save changes') : t('broker.save', 'Save broker')} onPress={save} loading={saving} />}
    >
      {err ? <Notice tone="error">{err}</Notice> : null}
      <Field label={t('broker.companyName', 'Company name')} value={f.company_name} onChangeText={set('company_name')} autoCapitalize="words" />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Field style={{ flex: 1 }} label={t('broker.mc', 'MC number')} value={f.mc_number} onChangeText={set('mc_number')} keyboardType="number-pad" />
        <Field style={{ flex: 1 }} label={t('broker.dot', 'USDOT number')} value={f.dot_number} onChangeText={set('dot_number')} keyboardType="number-pad" />
      </View>
      {!broker ? <Text style={s.hint}>{t('broker.checkedOnSave', 'Checked with FMCSA when you save.')}</Text> : null}
      <Field label={t('broker.contact', 'Contact name')} value={f.contact_name} onChangeText={set('contact_name')} autoCapitalize="words" />
      <Field label={t('broker.loadEmail', 'Load email')} value={f.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" />
      <Field label={t('broker.phone', 'Phone')} value={f.phone} onChangeText={set('phone')} keyboardType="phone-pad" />
      <Field label={t('broker.billingEmail', 'Billing email')} value={f.billing_email} onChangeText={set('billing_email')} keyboardType="email-address" autoCapitalize="none" />
      <Field label={t('broker.terms', 'Payment terms (days)')} value={f.payment_terms} onChangeText={set('payment_terms')} keyboardType="number-pad" />
      <Field label={t('broker.notes', 'Notes')} value={f.notes} onChangeText={set('notes')} multiline />
      <View style={s.switchRow}>
        <Text style={s.switchLabel}>{t('broker.preferredBroker', 'Preferred broker')}</Text>
        <Switch
          value={f.is_preferred}
          onValueChange={(v) => setF((p) => ({ ...p, is_preferred: v }))}
          trackColor={{ true: colors.accent, false: colors.border }}
          accessibilityLabel={t('broker.preferredBroker', 'Preferred broker')}
        />
      </View>
    </Sheet>
  );
}

/** Block a broker: the reason is required and goes in the audit log. */
export function BlockSheet({ broker, onClose, onSaved }: { broker: Broker | null; onClose: () => void; onSaved: (b: Broker) => void }) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (broker) { setReason(''); setErr(null); setSaving(false); } }, [broker]);
  if (!broker) return null;
  const go = async () => {
    if (!reason.trim()) return setErr(t('broker.needReason', 'Say why, so the team knows later.'));
    setSaving(true); setErr(null);
    try { onSaved(await editBroker(broker.id, { verification_status: 'blocked', block_reason: reason.trim() })); }
    catch (e) { setErr(apiError(e, t('broker.saveFailed', 'Couldn’t save the broker. Try again.'))); }
    finally { setSaving(false); }
  };
  return (
    <Sheet
      visible
      onClose={onClose}
      title={t('broker.blockQ', { name: broker.company_name, defaultValue: 'Block {{name}}?' })}
      footer={<Button label={t('broker.block', 'Block broker')} variant="danger" onPress={go} loading={saving} />}
    >
      {err ? <Notice tone="error">{err}</Notice> : null}
      <Text style={s.body}>{t('broker.blockBody', 'Olink stops answering this broker’s mail on its own, and every reply to them waits for someone in the office to approve it. Their past loads and invoices stay.')}</Text>
      <Field label={t('broker.reasonLabel', 'Reason')} value={reason} onChangeText={setReason} />
    </Sheet>
  );
}

const s = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 3, minHeight: 26, borderRadius: 12, alignSelf: 'flex-start' },
  pillText: { fontSize: 13, fontWeight: '600' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  reason: { fontSize: 14, color: colors.textMuted, lineHeight: 19 },
  factRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  factLabel: { fontSize: 13.5, color: colors.textTertiary },
  factValue: { fontSize: 13.5, color: colors.textBody, flexShrink: 1, textAlign: 'right' },
  loadCard: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 14 },
  sub: { fontSize: 13.5, color: colors.textTertiary },
  hint: { fontSize: 13, color: colors.textTertiary, marginTop: -4, marginBottom: 8, lineHeight: 18 },
  body: { fontSize: 15, color: colors.textSecondary, lineHeight: 21, marginBottom: 12 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 },
  switchLabel: { fontSize: 15, color: colors.textBody },
});
