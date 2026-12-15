import React, { useState } from 'react';
import { View, StyleSheet, Alert, Linking } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import Text from './AppText';
import { colors } from '../constants/theme';
import { SectionLabel, Panel, InfoRow, Button } from './ui';
import { toast } from './Toast';
import { acceptRateCon, voidRateCon, getRateCon } from '../services/operator';

type Severity = 'high' | 'warn' | 'info';
interface Difference { code: string; severity: Severity; on_con?: unknown; agreed?: unknown }
interface Stop { kind?: string; city_state?: string; date?: string }
interface Extracted {
  load_number?: string; total_rate_usd?: number; equipment?: string; payment_terms_days?: number;
  broker_name?: string; broker_mc?: string; stops?: Stop[];
}
interface Agreed { source?: string; answered?: boolean }
export interface RateConContext {
  source?: string; rate_con_id?: string; file_name?: string;
  extracted?: Extracted; agreed?: Agreed | null; differences?: Difference[];
}

const usd = (v: unknown) =>
  typeof v === 'number' ? `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—';
const plain = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : String(v).replace(/_/g, ' '));

export function differenceText(d: Difference, t: TFunction): string {
  const money = d.code === 'rate_lower' || d.code === 'rate_higher';
  const con = money ? usd(d.on_con) : plain(d.on_con);
  const agreed = money ? usd(d.agreed) : plain(d.agreed);
  return t(`ratecon.diff.${d.code}`, { con, agreed, defaultValue: t('ratecon.diff.other', 'Check this line in the PDF.') });
}

const SEV_COLOR: Record<Severity, string> = { high: colors.error, warn: colors.warning, info: colors.textMuted };

export default function RateConCard({ ctx, onDone, locked = false }: { ctx: RateConContext; onDone: () => void; locked?: boolean }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState<'' | 'file' | 'accept' | 'void'>('');
  const [done, setDone] = useState(false);
  const ex = ctx.extracted ?? {};
  const diffs = ctx.differences ?? [];
  const high = diffs.filter((d) => d.severity === 'high').length;
  const id = ctx.rate_con_id;

  const agreedLabel = !ctx.agreed ? t('ratecon.nothingToCompare', 'Nothing to compare with')
    : ctx.agreed.source === 'load' ? t('ratecon.vsLoad', 'Compared with your saved load')
    : ctx.agreed.source === 'counter' ? t('ratecon.vsCounter', 'Compared with your counter offer in this email')
    : t('ratecon.vsOffer', 'Compared with the offer in this email');

  const openFile = async () => {
    if (!id) return;
    setBusy('file');
    try {
      const rc = await getRateCon(id);
      if (rc.file_url) await Linking.openURL(rc.file_url);
      else toast.error(t('ratecon.noFile', 'The file isn’t available. Open it from the email.'));
    } catch {
      toast.error(t('ratecon.noFile', 'The file isn’t available. Open it from the email.'));
    } finally { setBusy(''); }
  };

  const doAccept = async () => {
    if (!id) return;
    setBusy('accept');
    try {
      const r = await acceptRateCon(id, high > 0);
      setDone(true);
      toast.success(r.load_created
        ? t('ratecon.acceptedNew', 'Rate con accepted. A new booked load was made from it.')
        : t('ratecon.accepted', 'Rate con accepted. The load is booked at its rate.'));
      onDone();
    } catch {
      toast.error(t('ratecon.acceptFailed', 'Couldn’t accept the rate con. Try again.'));
    } finally { setBusy(''); }
  };

  const accept = () => {
    if (high === 0) { doAccept(); return; }
    Alert.alert(
      t('ratecon.confirmTitle', 'Accept it with differences?'),
      t('ratecon.confirmBody', 'This rate con doesn’t match what you agreed on {{count}} point(s). Accepting books the load at the rate con’s terms.', { count: high }),
      [{ text: t('ratecon.cancel', 'Cancel'), style: 'cancel' }, { text: t('ratecon.acceptAnyway', 'Accept anyway'), style: 'destructive', onPress: doAccept }],
    );
  };

  const voidIt = async () => {
    if (!id) return;
    setBusy('void');
    try {
      await voidRateCon(id);
      setDone(true);
      toast.info(t('ratecon.voided', 'Marked as not ours. Reject the draft too if no reply is needed.'));
    } catch {
      toast.error(t('ratecon.voidFailed', 'Couldn’t update the rate con. Try again.'));
    } finally { setBusy(''); }
  };

  const stops = (ex.stops ?? []).filter((x) => x.city_state);

  return (
    <View>
      <SectionLabel style={{ marginTop: 0 }}>{t('ratecon.title', 'Rate confirmation')}</SectionLabel>
      <Panel>
        <InfoRow label={t('ratecon.file', 'File')} value={ctx.file_name ?? t('ratecon.attached', 'Attached PDF')} />
        {ex.load_number ? <InfoRow label={t('ratecon.loadNumber', 'Load number')} value={ex.load_number} mono /> : null}
        {ex.total_rate_usd != null ? <InfoRow label={t('ratecon.total', 'Total pay')} value={usd(ex.total_rate_usd)} /> : null}
        {stops.map((x, i) => (
          <InfoRow key={i} label={x.kind === 'delivery' ? t('ratecon.delivery', 'Delivery') : t('ratecon.pickup', 'Pickup')}
            value={`${x.city_state}${x.date ? ` · ${x.date}` : ''}`} />
        ))}
        {ex.payment_terms_days != null ? <InfoRow label={t('ratecon.paysIn', 'Pays in')} value={t('ratecon.days', '{{n}} days', { n: ex.payment_terms_days })} /> : null}
      </Panel>

      <SectionLabel>{agreedLabel}</SectionLabel>
      <Panel style={{ paddingVertical: 4 }}>
        {diffs.length === 0
          ? <Text style={[st.line, { color: colors.success }]}>{t('ratecon.matches', 'Matches what you agreed on rate, dates, cities and equipment.')}</Text>
          : diffs.map((d, i) => (
            <View key={i} style={st.row}>
              <Text style={[st.sev, { color: SEV_COLOR[d.severity] }]}>
                {d.severity === 'high' ? t('ratecon.sevHigh', 'Doesn’t match') : d.severity === 'warn' ? t('ratecon.sevWarn', 'Read this') : t('ratecon.sevInfo', 'Note')}
              </Text>
              <Text style={st.line}>{differenceText(d, t)}</Text>
            </View>
          ))}
      </Panel>

      {id && !done ? (
        <View style={st.actions}>
          <Button style={{ flex: 1 }} variant="secondary" label={t('ratecon.openPdf', 'Open the PDF')} onPress={openFile} loading={busy === 'file'} disabled={!!busy} />
          <Button style={{ flex: 1 }} variant="secondary" label={t('ratecon.accept', 'Accept rate con')} onPress={accept} loading={busy === 'accept'} disabled={!!busy || locked} />
          <Button style={{ flex: 1 }} variant="ghost" label={t('ratecon.notOurs', 'Not ours')} onPress={voidIt} loading={busy === 'void'} disabled={!!busy} />
        </View>
      ) : null}
      <Text style={st.hint}>{t('ratecon.hint', 'Accepting books the load at this rate in Olink. Signing and sending the rate con back to the broker is still yours to do.')}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  row: { paddingHorizontal: 16, paddingVertical: 10, gap: 4 },
  sev: { fontSize: 12.5, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  line: { fontSize: 15, lineHeight: 21, color: colors.textBody, paddingHorizontal: 0 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  hint: { fontSize: 14, lineHeight: 20, color: colors.textTertiary, marginTop: 8 },
});
