import { colors, fonts } from '../constants/theme';
import { money } from '../lib/format';
import React from 'react';
import { View, StyleSheet, Pressable } from 'react-native';
import Text from './AppText';
import StatusBadge from './StatusBadge';
import i18n from '../i18n';
import type { Load } from '../types';

interface LoadCardProps {
  load: Load;
  onPress?: () => void;
  /** Position in the list, so the rows read as one panel with rounded ends. */
  first?: boolean;
  last?: boolean;
  /** Only when the list mixes statuses — a section that already says "On the road" doesn't repeat it per row. */
  showStatus?: boolean;
}

/** "Baltimore, MD 21230" → "Baltimore, MD"; a street address keeps its city and state. */
function place(loc: string | null | undefined): string {
  const parts = (loc ?? '').split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 3) return `${parts[parts.length - 2]}, ${parts[parts.length - 1].split(/\s+/)[0]}`;
  if (parts.length === 2) return `${parts[0]}, ${parts[1].split(/\s+/)[0]}`;
  return parts[0] || '?';
}

function when(load: Load): string | null {
  const iso = load.status === 'delivered' ? load.delivery_time || load.pickup_time : load.pickup_time;
  if (!iso) return null;
  return new Date(iso).toLocaleDateString(i18n.language === 'es' ? 'es-US' : 'en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

/**
 * One load in two lines (ADR-0020): where it goes and what it pays, then the
 * load number, who has it and the day. Broker and commodity live one tap deeper.
 */
function LoadCardInner({ load, onPress, first = true, last = true, showStatus }: LoadCardProps) {
  const day = when(load);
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
        <Text style={s.route} numberOfLines={1}>{place(load.pickup_location)} → {place(load.delivery_location)}</Text>
        {load.rate ? <Text style={s.rate}>{money(load.rate)}</Text> : null}
      </View>
      <View style={s.line}>
        <Text style={s.meta} numberOfLines={1}>
          {load.load_number ? <Text style={s.number}>{load.load_number}</Text> : i18n.t('loadsScreen.manual', 'Manual load')}
          {'  ·  '}
          {load.driver_name
            ? <Text style={s.driver}>{load.driver_name}</Text>
            : <Text style={s.unassigned}>{i18n.t('loadsScreen.noDriver', 'No driver')}</Text>}
          {day ? `  ·  ${day}` : ''}
        </Text>
        {showStatus ? <StatusBadge status={load.status} /> : null}
      </View>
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
    paddingVertical: 14,
    gap: 5,
  },
  first: { borderTopWidth: 0.5, borderTopLeftRadius: 16, borderTopRightRadius: 16 },
  last: { borderBottomWidth: 0.5, borderBottomLeftRadius: 16, borderBottomRightRadius: 16 },
  divider: { borderTopWidth: 0.5, borderTopColor: colors.border },
  pressed: { backgroundColor: colors.panelPressed },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  route: { flex: 1, fontSize: 17, fontWeight: '600', color: colors.textPrimary },
  rate: { fontSize: 17, fontWeight: '600', color: colors.textPrimary, fontVariant: ['lining-nums'] },
  meta: { flex: 1, fontSize: 15, color: colors.textSecondary },
  number: { fontFamily: fonts.monoRegular, fontSize: 14.5, color: colors.textSecondary },
  driver: { color: colors.textBody, fontWeight: '500' },
  unassigned: { color: colors.warning, fontWeight: '600' },
});

export default React.memo(LoadCardInner);
