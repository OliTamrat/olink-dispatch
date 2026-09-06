import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Clock, AlertTriangle, ShieldCheck } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';

import Text from './AppText';
import { colors } from '../lib/theme';
import type { Hos } from '../lib/api';

/**
 * Hours of Service, on the driver's home screen.
 *
 * A home screen for a US truck driver with no drive-time remaining is a fuel
 * gauge with no needle. The needle has to be real though: HOS is a federal
 * record, and a driver who keeps rolling on an estimated clock gets the
 * out-of-service order, not the app. So when there is no ELD reading this
 * renders the reason instead of a number — never a guess, never a full bar.
 */

const SEVERITY_COLOR: Record<string, string> = {
  ok: colors.success,
  warning: colors.warning,
  critical: colors.error,
  violation: colors.error,
  unknown: colors.textTertiary,
};

function hhmm(mins: number | null): string {
  if (mins === null || mins === undefined) return '—';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function Clock1({ label, mins, limit }: { label: string; mins: number | null; limit: number }) {
  const pct = mins === null ? 0 : Math.max(0, Math.min(1, mins / limit));
  const sev = mins === null ? 'unknown' : mins <= 0 ? 'violation' : mins < 60 ? 'critical' : mins < 120 ? 'warning' : 'ok';
  const color = SEVERITY_COLOR[sev];
  return (
    <View style={s.clock}>
      <View style={s.clockHead}>
        <Text style={s.clockLabel}>{label}</Text>
        <Text style={[s.clockValue, { color }]}>{hhmm(mins)}</Text>
      </View>
      <View style={s.track}>
        <View style={[s.fill, { width: `${pct * 100}%`, backgroundColor: color }]} />
      </View>
    </View>
  );
}

export default function HosClocks({ hos }: { hos: Hos | null }) {
  const { t } = useTranslation();

  if (!hos) {
    return (
      <View style={s.card}>
        <View style={s.head}>
          <Clock size={15} color={colors.textTertiary} />
          <Text style={s.title}>{t('hos.title', 'Hours of Service')}</Text>
        </View>
        <View style={[s.track, { marginTop: 10 }]} />
      </View>
    );
  }

  // No ELD behind the numbers — say so rather than draw empty clocks that read
  // as "no hours left".
  if (hos.source !== 'eld') {
    return (
      <View style={s.card}>
        <View style={s.head}>
          <Clock size={15} color={colors.textTertiary} />
          <Text style={s.title}>{t('hos.title', 'Hours of Service')}</Text>
        </View>
        <Text style={s.reason}>{hos.reason ?? t('hos.unavailable', 'Not available')}</Text>
        <Text style={s.reasonHint}>
          {t('hos.notALog', 'Olink does not estimate your hours. Keep using your ELD or paper log.')}
        </Text>
      </View>
    );
  }

  const violation = hos.severity === 'violation';

  return (
    <View style={[s.card, violation && s.cardViolation]}>
      <View style={s.head}>
        {violation
          ? <AlertTriangle size={15} color={colors.error} />
          : <ShieldCheck size={15} color={SEVERITY_COLOR[hos.severity] ?? colors.success} />}
        <Text style={s.title}>{t('hos.title', 'Hours of Service')}</Text>
        {hos.duty_status ? (
          <Text style={s.duty}>{hos.duty_status.replace('_', ' ')}</Text>
        ) : null}
      </View>

      {violation && (
        <Text style={s.violationText}>
          {t('hos.violation', 'Out of hours — do not drive.')}
        </Text>
      )}

      <View style={s.clocks}>
        <Clock1 label={t('hos.drive', 'Drive')} mins={hos.drive_remaining_min} limit={hos.limits.drive_min} />
        <Clock1 label={t('hos.shift', 'Shift')} mins={hos.shift_remaining_min} limit={hos.limits.shift_min} />
      </View>

      {hos.cycle_remaining_min !== null && (
        <Text style={s.cycle}>
          {t('hos.cycleLeft', '{{time}} left this cycle', { time: hhmm(hos.cycle_remaining_min) })}
        </Text>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: colors.card, borderRadius: 12, borderWidth: 1,
    borderColor: colors.border, padding: 14, marginTop: 12,
  },
  cardViolation: { borderColor: 'rgba(239,68,68,0.45)', backgroundColor: 'rgba(239,68,68,0.06)' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 13, fontWeight: '700', color: colors.textSecondary, letterSpacing: 0.3 },
  duty: {
    marginLeft: 'auto', fontSize: 11, fontWeight: '600', color: colors.textTertiary,
    textTransform: 'capitalize',
  },
  violationText: { fontSize: 13, fontWeight: '700', color: colors.error, marginTop: 8 },
  clocks: { flexDirection: 'row', gap: 14, marginTop: 12 },
  clock: { flex: 1, gap: 6 },
  clockHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  clockLabel: { fontSize: 12, color: colors.textMuted, fontWeight: '600' },
  clockValue: { fontSize: 16, fontWeight: '800', letterSpacing: -0.3 },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.surface, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
  cycle: { fontSize: 12, color: colors.textTertiary, marginTop: 10 },
  reason: { fontSize: 13, color: colors.textMuted, marginTop: 8, lineHeight: 19 },
  reasonHint: { fontSize: 11, color: colors.textTertiary, marginTop: 6, lineHeight: 16 },
});
