import { colors } from '../constants/theme';
import React from 'react';
import { View, StyleSheet, Pressable } from 'react-native';
import Text from './AppText';
import i18n from '../i18n';
import { Phone } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { Avatar, ListRow } from './ui';
import { statusLabel } from './StatusBadge';
import { timeAgo } from '../lib/format';
import type { Driver } from '../types';
import type { FleetHos } from '../services/operator';

const RING: Record<string, string> = {
  available: colors.success,
  on_load: colors.info,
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
  // Status lives in the ring colour and the first words of the subtitle, so
  // the name keeps the full width (a chip plus Call truncated "Abebe G…").
  const sub = [
    driver.load_status ? statusLabel(driver.load_status) : statusLabel(status),
    driver.last_ping ? i18n.t('home.gpsAgo', 'GPS {{time}} ago', { time: timeAgo(driver.last_ping) }) : i18n.t('home.noGps', 'No GPS yet'),
  ].join(' · ');

  return (
    <ListRow
      leading={<Avatar name={driver.full_name} size={38} ring={RING[status] ?? colors.border} />}
      title={driver.full_name}
      subtitle={sub}
      action={onCall && driver.phone ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Call ${driver.full_name}`}
          hitSlop={8}
          style={({ pressed }) => [s.call, pressed && { opacity: 0.7 }]}
          onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onCall(); }}
        >
          <Phone size={16} color={colors.accent} />
          <Text style={s.callText}>{i18n.t('home.callShort', 'Call')}</Text>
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
  call: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 44, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1, borderColor: colors.accentLine, backgroundColor: colors.accentSoft },
  callText: { fontSize: 15, color: colors.accent, fontWeight: '600' },
  hosRow: { flexDirection: 'row' },
  hos: { fontSize: 14, fontVariant: ['lining-nums'] },
});

export default React.memo(DriverCardInner);
