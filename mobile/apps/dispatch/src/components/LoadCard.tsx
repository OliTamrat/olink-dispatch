import { colors, fonts } from '../constants/theme';
import { money } from '../lib/format';
import React from 'react';
import { View, StyleSheet, Pressable } from 'react-native';
import Text from './AppText';
import StatusBadge from './StatusBadge';
import type { Load } from '../types';

interface LoadCardProps {
  load: Load;
  onPress?: () => void;
  /** Position in the list, so the rows read as one panel with rounded ends. */
  first?: boolean;
  last?: boolean;
}

/**
 * One load as a compact row (Blue Hour, ADR-0017): number and rate, then the
 * route and status, then who has it. About three loads fit where one card did.
 */
function LoadCardInner({ load, onPress, first = true, last = true }: LoadCardProps) {
  const route = [load.pickup_location, load.delivery_location].filter(Boolean).join('  →  ');
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => [
        s.row,
        first && s.first,
        last && s.last,
        !first && s.divider,
        pressed && onPress ? s.pressed : null,
      ]}
      onPress={onPress}
    >
      <View style={s.line}>
        <Text style={s.number} numberOfLines={1}>{load.load_number || 'Manual load'}</Text>
        {load.rate ? <Text style={s.rate}>{money(load.rate)}</Text> : null}
      </View>
      <View style={s.line}>
        <Text style={s.route} numberOfLines={1}>{route}</Text>
        <StatusBadge status={load.status} />
      </View>
      <Text style={s.meta} numberOfLines={1}>
        {load.driver_name
          ? <Text style={s.driver}>{load.driver_name}</Text>
          : <Text style={s.unassigned}>Unassigned</Text>}
        {load.broker_name ? `  ·  ${load.broker_name}` : ''}
        {load.commodity ? `  ·  ${load.commodity}` : ''}
      </Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  row: {
    backgroundColor: colors.panel,
    borderLeftWidth: 0.5,
    borderRightWidth: 0.5,
    borderColor: colors.border,
    paddingHorizontal: 16,
    paddingVertical: 13,
    gap: 4,
  },
  first: { borderTopWidth: 0.5, borderTopLeftRadius: 16, borderTopRightRadius: 16 },
  last: { borderBottomWidth: 0.5, borderBottomLeftRadius: 16, borderBottomRightRadius: 16, marginBottom: 12 },
  divider: { borderTopWidth: 0.5, borderTopColor: colors.border },
  pressed: { backgroundColor: colors.panelPressed },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  number: { flex: 1, fontFamily: fonts.mono, fontSize: 14.5, color: colors.textPrimary, letterSpacing: 0.3 },
  rate: { fontSize: 15.5, fontWeight: '600', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  route: { flex: 1, fontSize: 13.5, color: colors.textSecondary },
  meta: { fontSize: 12.5, color: colors.textTertiary },
  driver: { color: colors.brandLight, fontWeight: '500' },
  unassigned: { color: colors.warning, fontWeight: '500' },
});

export default React.memo(LoadCardInner);
