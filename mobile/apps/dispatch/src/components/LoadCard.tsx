import { colors, fonts } from '../constants/theme';
import { money } from '../lib/format';
import React from 'react';
import { View, StyleSheet, Pressable } from 'react-native';
import Text from './AppText';
import StatusBadge from './StatusBadge';
import { cityOf } from './ListKit';
import i18n from '../i18n';
import type { Load } from '../types';

/** Statuses that mean the truck is out with the load (v5 "On the road"). */
export const ROAD_STATUSES = ['dispatched', 'at_pickup', 'picked_up', 'in_transit', 'at_delivery'] as const;
export const isOnRoad = (status: string | null | undefined) => (ROAD_STATUSES as readonly string[]).includes(status ?? '');

/** "Dallas, TX → Memphis, TN", never a street address. */
export function laneOf(load: Pick<Load, 'pickup_location' | 'delivery_location'>): string {
  return `${cityOf(load.pickup_location)} → ${cityOf(load.delivery_location)}`;
}

/** Rate per mile when both the rate and the miles are known; otherwise null. */
export function ratePerMile(load: Pick<Load, 'rate' | 'miles'>): number | null {
  if (!load.rate || !load.miles || load.miles <= 0) return null;
  return load.rate / load.miles;
}

/** "Dec 13" in the app's language. */
export function shortDay(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(i18n.language === 'es' ? 'es-US' : 'en-US', { month: 'short', day: 'numeric' });
}

interface LoadCardProps {
  load: Load;
  onPress?: () => void;
  /**
   * The row draws its own panel ends when it stands alone. Inside a Panel
   * (the v5 lists), pass `inPanel` and the Panel draws the hairlines.
   */
  first?: boolean;
  last?: boolean;
  inPanel?: boolean;
  /** Show the status word; on the road it tells "at pickup" from "in transit". */
  showStatus?: boolean;
}

function when(load: Load): string | null {
  return shortDay(load.status === 'delivered' ? load.delivery_time || load.pickup_time : load.pickup_time);
}

/**
 * One load (v5): the lane and what it pays, then the load number, who has it,
 * the day and the rate per mile. Broker and commodity live one tap deeper.
 */
function LoadCardInner({ load, onPress, first = true, last = true, inPanel, showStatus }: LoadCardProps) {
  const day = when(load);
  const rpm = ratePerMile(load);
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`${laneOf(load)}${load.rate ? `, ${money(load.rate)}` : ''}`}
      style={({ pressed }) => [
        inPanel ? s.rowBare : s.row,
        !inPanel && first && s.first,
        !inPanel && last && s.last,
        !inPanel && !first && s.divider,
        pressed && onPress ? s.pressed : null,
      ]}
      onPress={onPress}
    >
      <View style={s.line}>
        <Text style={s.route} numberOfLines={1}>{laneOf(load)}</Text>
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
        {rpm != null ? <Text style={s.rpm}>{i18n.t('v5tabs.loads.perMileShort', { v: money(rpm, { cents: true }), defaultValue: '{{v}}/mi' })}</Text> : null}
      </View>
      {showStatus ? <StatusBadge status={load.status} /> : null}
    </Pressable>
  );
}

const s = StyleSheet.create({
  row: {
    backgroundColor: colors.cardFace,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.cardEdge,
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 5,
  },
  rowBare: { paddingHorizontal: 16, paddingVertical: 14, gap: 5 },
  first: { borderTopWidth: 1, borderTopLeftRadius: 16, borderTopRightRadius: 16 },
  last: { borderBottomWidth: 1, borderBottomLeftRadius: 16, borderBottomRightRadius: 16 },
  divider: { borderTopWidth: 1, borderTopColor: colors.lineSoft },
  pressed: { backgroundColor: colors.cardFacePressed },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  route: { flex: 1, fontSize: 17, fontWeight: '600', color: colors.textPrimary },
  rate: { fontSize: 17, fontWeight: '600', color: colors.textPrimary, fontVariant: ['lining-nums'] },
  meta: { flex: 1, fontSize: 15, color: colors.textSecondary },
  number: { fontFamily: fonts.monoRegular, fontSize: 14.5, color: colors.textSecondary },
  driver: { color: colors.textBody, fontWeight: '500' },
  unassigned: { color: colors.warning, fontWeight: '600' },
  rpm: { fontFamily: fonts.monoRegular, fontSize: 13.5, color: colors.textTertiary },
});

export default React.memo(LoadCardInner);
