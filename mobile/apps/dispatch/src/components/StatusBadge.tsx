import { colors } from '../constants/theme';
import React from 'react';
import { View, StyleSheet } from 'react-native';
import Text from './AppText';

/**
 * Status as a small dot and a plain word (Blue Hour, ADR-0017): the colour
 * carries the state, the word stays calm. No filled pill, no capitals.
 */
const STATUS_COLOR: Record<string, string> = {
  available: colors.success,
  on_load: colors.brandLight,
  off_duty: colors.textMuted,
  dispatched: colors.info,
  at_pickup: colors.warning,
  picked_up: colors.brandLight,
  in_transit: colors.brandLight,
  at_delivery: colors.warning,
  delivered: colors.success,
  booked: colors.info,
  offered: colors.textMuted,
  awaiting_approval: colors.warning,
  auto_replied: colors.success,
  escalated: colors.error,
  draft: colors.textMuted,
  finalized: colors.success,
  paid: colors.success,
};

export function statusLabel(status: string): string {
  const words = status.replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export default function StatusBadge({ status }: { status: string }) {
  const color = STATUS_COLOR[status] ?? colors.textMuted;
  return (
    <View style={s.row}>
      <View style={[s.dot, { backgroundColor: color }]} />
      <Text style={[s.text, { color }]} numberOfLines={1}>{statusLabel(status)}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  dot: { width: 7, height: 7, borderRadius: 3.5 },
  text: { fontSize: 12.5, fontWeight: '500' },
});
