import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Clock, AlertTriangle, ShieldCheck, Coffee } from 'lucide-react-native';
import Svg, { Circle } from 'react-native-svg';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';

import Text from './AppText';
import { textSize, leading, colors, fonts } from '../lib/theme';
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
  // Plenty of hours is the normal state, so it reads as calm, not as good news.
  ok: colors.accent,
  warning: colors.warning,
  critical: colors.error,
  violation: colors.error,
  unknown: colors.textTertiary,
};

/**
 * The API's reasons are English sentences; map the three it sends to keys so
 * Spanish drivers read them in Spanish. Anything else is shown as sent.
 */
function reasonText(reason: string | null | undefined, t: TFunction): string {
  if (!reason) return t('hos.unavailable', 'Not available');
  if (reason.startsWith('No ELD connected')) return t('hos.noEld', 'No ELD connected. Your dispatch office can connect one.');
  if (reason.startsWith('No HOS reading yet')) return t('hos.noReading', 'No HOS reading yet. Waiting for the first ELD sync.');
  const old = reason.match(/^Last ELD reading is (\d+)h old/);
  if (old) return t('hos.stale', 'Last ELD reading is {{hours}}h old. Clocks may be out of date.', { hours: old[1] });
  return reason;
}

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
        <Text style={[s.clockValue, sev !== 'ok' && sev !== 'unknown' && { color }]}>{hhmm(mins)}</Text>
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
        <Text style={s.reason}>{reasonText(hos.reason, t)}</Text>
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
          <Text style={s.duty}>{t(`hos.duty.${hos.duty_status}`, hos.duty_status.replace(/_/g, ' '))}</Text>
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
  card: { backgroundColor: colors.cardFace, borderRadius: 16, borderWidth: 1, borderColor: colors.cardEdge, padding: 16, marginTop: 12 },
  cardViolation: { borderColor: 'rgba(240,140,127,0.45)', backgroundColor: colors.errorSoft },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontFamily: fonts.mono, fontSize: textSize.min, letterSpacing: 1.5, textTransform: 'uppercase', color: colors.textMuted },
  duty: { marginLeft: 'auto', fontSize: textSize.secondary, color: colors.textMuted, textTransform: 'capitalize' },
  violationText: { fontSize: textSize.body, fontWeight: '600', color: colors.error, marginTop: 10 },
  clocks: { flexDirection: 'row', gap: 16, marginTop: 12 },
  clock: { flex: 1, gap: 8 },
  clockHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  clockLabel: { fontSize: textSize.secondary, color: colors.textMuted },
  clockValue: { fontFamily: fonts.display, fontSize: 24, color: colors.textPrimary, fontVariant: ['lining-nums'] },
  track: { height: 5, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden' },
  fill: { height: 5, borderRadius: 3 },
  cycle: { fontSize: textSize.secondary, color: colors.textMuted, marginTop: 12 },
  reason: { fontSize: textSize.secondary, color: colors.textBody, marginTop: 8, lineHeight: leading.secondary },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  lineText: { flex: 1, fontSize: textSize.body, lineHeight: leading.body, fontWeight: '500' },
  lineMuted: { flex: 1, fontSize: textSize.secondary, lineHeight: leading.secondary, color: colors.textMuted },
  reasonHint: { fontSize: textSize.min, color: colors.textMuted, marginTop: 6, lineHeight: leading.min },
  strip: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingLeft: 8, paddingRight: 6, borderRadius: 16, backgroundColor: colors.tabSurface, borderWidth: 1, borderColor: colors.line2 },
  stripText: { flexShrink: 1, fontSize: textSize.min, color: colors.textMuted },
  stripValue: { fontSize: textSize.secondary, fontWeight: '700', color: colors.textPrimary, fontVariant: ['lining-nums'] },
  stripBreak: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 10, borderRadius: 12, backgroundColor: colors.panelPressed },
  stripBreakText: { fontSize: textSize.min, fontWeight: '600', color: colors.textMuted },
});

/**
 * HOS in one line, for Home's half sheet: "Drive 6h 12m left · Shift 9h 40m left".
 * Coloured only when it needs attention. Without an ELD reading it says so in
 * plain words — never a number.
 */
export function HosLine({ hos }: { hos: Hos | null }) {
  const { t } = useTranslation();
  if (!hos) return null;
  if (hos.source !== 'eld') {
    return (
      <View style={s.line}>
        <Clock size={18} color={colors.textMuted} />
        <Text style={s.lineMuted} numberOfLines={2}>{reasonText(hos.reason, t)}</Text>
      </View>
    );
  }
  const violation = hos.severity === 'violation';
  const color = violation || hos.severity === 'critical' ? colors.error : hos.severity === 'warning' ? colors.warning : colors.textBody;
  const text = violation
    ? t('hos.violation', 'Out of hours — do not drive.')
    : [
        hos.drive_remaining_min !== null ? t('hos.driveLeft', 'Drive {{time}} left', { time: hhmm(hos.drive_remaining_min) }) : null,
        hos.shift_remaining_min !== null ? t('hos.shiftLeft', 'Shift {{time}} left', { time: hhmm(hos.shift_remaining_min) }) : null,
      ].filter(Boolean).join(' · ') || t('hos.unavailable', 'Not available');
  return (
    <View style={s.line}>
      {violation ? <AlertTriangle size={18} color={colors.error} /> : <Clock size={18} color={color} />}
      <Text style={[s.lineText, { color }]} numberOfLines={2}>{text}</Text>
    </View>
  );
}

/**
 * The hours strip over the Drive map (v5): a ring of drive time left and,
 * when the ELD reports it, the time to the next required break. Shown only
 * with a real ELD reading; without one, nothing floats over the map and the
 * sheet's HosLine says why.
 */
export function HosStrip({ hos }: { hos: Hos | null }) {
  const { t } = useTranslation();
  if (!hos || hos.source !== 'eld' || hos.drive_remaining_min === null) return null;
  const mins = hos.drive_remaining_min;
  const pct = Math.max(0, Math.min(1, mins / (hos.limits.drive_min || 660)));
  const sev = mins <= 0 ? 'violation' : mins < 60 ? 'critical' : mins < 120 ? 'warning' : 'ok';
  const color = SEVERITY_COLOR[sev];
  const R = 12.5;
  const C = 2 * Math.PI * R;
  return (
    <View style={s.strip} accessibilityRole="summary" accessibilityLabel={t('hos.driveLeft', 'Drive {{time}} left', { time: hhmm(mins) })}>
      <Svg width={32} height={32} viewBox="0 0 32 32">
        <Circle cx={16} cy={16} r={R} fill="none" stroke={colors.border} strokeWidth={4} />
        <Circle
          cx={16} cy={16} r={R} fill="none" stroke={color} strokeWidth={4} strokeLinecap="round"
          strokeDasharray={`${C}`} strokeDashoffset={C * (1 - pct)} transform="rotate(-90 16 16)"
        />
      </Svg>
      <Text style={s.stripText} numberOfLines={1}>
        <Text style={[s.stripValue, sev !== 'ok' && { color }]}>{hhmm(mins)}</Text>
        {' '}{t('v5.drive.driveLeft', 'drive left')}
      </Text>
      {hos.break_remaining_min !== null && hos.break_remaining_min > 0 ? (
        <View style={s.stripBreak}>
          <Coffee size={15} color={colors.textMuted} />
          <Text style={s.stripBreakText} numberOfLines={1}>{t('v5.drive.breakIn', 'Break in {{time}}', { time: hhmm(hos.break_remaining_min) })}</Text>
        </View>
      ) : null}
    </View>
  );
}
