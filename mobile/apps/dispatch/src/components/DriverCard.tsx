import { colors } from '../constants/theme';
import React from 'react';
import { View, StyleSheet, Pressable } from 'react-native';
import Text from './AppText';
import { Phone } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { Avatar, ListRow } from './ui';
import StatusBadge from './StatusBadge';
import { timeAgo } from '../lib/format';
import type { Driver } from '../types';
import type { FleetHos } from '../services/operator';

const RING: Record<string, string> = {
  available: colors.success,
  on_load: colors.accent,
  off_duty: colors.border,
};

const HOS_COLOR: Record<string, string> = {
  ok: colors.textMuted,
  warning: colors.warning,
  critical: colors.error,
  violation: colors.error,
};

interface DriverCardProps {
  driver: Driver;
  /** HOS clocks, when an ELD is reporting. Absent means no reading — not zero. */
  hos?: FleetHos;
  onPress?: () => void;
  onCall?: () => void;
}

/**
 * One driver as a row inside a Panel (Blue Hour, ADR-0017): initials ringed in
 * their status colour, what they are doing, how fresh their GPS is, and drive
 * time left when an ELD reports it. Calling is a small outlined button.
 */
function DriverCardInner({ driver, hos, onPress, onCall }: DriverCardProps) {
  const status = driver.status || 'off_duty';
  const hosText = hos?.source === 'eld' && hos.drive_remaining_min != null
    ? `${Math.floor(hos.drive_remaining_min / 60)}h ${hos.drive_remaining_min % 60}m drive left`
    : null;
  const sub = [
    driver.load_status ? driver.load_status.replace(/_/g, ' ') : null,
    driver.last_ping ? `GPS ${timeAgo(driver.last_ping)} ago` : 'No GPS yet',
  ].filter(Boolean).join(' · ');

  return (
    <ListRow
      leading={<Avatar name={driver.full_name} size={38} ring={RING[status] ?? colors.border} />}
      title={driver.full_name}
      trailing={<StatusBadge status={status} />}
      subtitle={sub}
      trailingSub={onCall && driver.phone ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Call ${driver.full_name}`}
          hitSlop={8}
          style={({ pressed }) => [s.call, pressed && { opacity: 0.7 }]}
          onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onCall(); }}
        >
          <Phone size={13} color={colors.accent} />
          <Text style={s.callText}>Call</Text>
        </Pressable>
      ) : undefined}
      onPress={onPress}
      accessibilityLabel={`${driver.full_name}, ${status.replace(/_/g, ' ')}`}
    >
      {hosText ? (
        <View style={s.hosRow}>
          <Text style={[s.hos, { color: HOS_COLOR[hos!.severity] ?? colors.textMuted }]}>{hosText}</Text>
        </View>
      ) : null}
    </ListRow>
  );
}

const s = StyleSheet.create({
  call: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 0.5, borderColor: colors.accentLine },
  callText: { fontSize: 12, color: colors.accent, fontWeight: '500' },
  hosRow: { flexDirection: 'row' },
  hos: { fontSize: 12, fontVariant: ['tabular-nums'] },
});

export default React.memo(DriverCardInner);
