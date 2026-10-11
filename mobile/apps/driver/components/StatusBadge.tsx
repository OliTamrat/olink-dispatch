import { textSize, colors } from '../lib/theme';
import React from 'react';
import { View, StyleSheet } from 'react-native';
import Text from './AppText';
import i18n from '../lib/i18n';

/**
 * Status as a soft tinted chip: a dot and a plain word on a tint of the same
 * colour (ADR-0017 addendum). Colour carries meaning, never decoration:
 * green = done/paid, amber = waiting on you, coral = late/failed,
 * blue = moving, grey = planned/idle/off. Lilac is kept for "do this next".
 */
const STATUS_COLOR: Record<string, string> = {
  available: colors.success,
  delivered: colors.success,
  auto_replied: colors.success,
  finalized: colors.success,
  paid: colors.success,
  on_load: colors.info,
  picked_up: colors.info,
  in_transit: colors.info,
  loaded: colors.info,
  at_pickup: colors.warning,
  at_delivery: colors.warning,
  awaiting_approval: colors.warning,
  draft: colors.warning,
  escalated: colors.error,
  failed: colors.error,
  late: colors.error,
  dispatched: colors.textMuted,
  booked: colors.textMuted,
  offered: colors.textMuted,
  off_duty: colors.textMuted,
};

export function statusColor(status: string): string {
  return STATUS_COLOR[status] ?? colors.textMuted;
}

export function statusLabel(status: string): string {
  const words = status.replace(/_/g, ' ');
  return i18n.t(`status.${status}`, words.charAt(0).toUpperCase() + words.slice(1));
}

export default function StatusBadge({ status, label, color }: { status: string; label?: string; color?: string }) {
  const c = color ?? statusColor(status);
  return (
    <View style={[s.chip, { backgroundColor: `${c}24`, borderColor: `${c}38` }]}>
      <View style={[s.dot, { backgroundColor: c }]} />
      <Text style={[s.text, { color: c }]} numberOfLines={1}>{label ?? statusLabel(status)}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start',
    paddingHorizontal: 10, minHeight: 26, borderRadius: 13, borderWidth: StyleSheet.hairlineWidth,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  text: { fontSize: textSize.secondary, fontWeight: '600' },
});
