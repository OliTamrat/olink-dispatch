import { colors, onColor } from '../constants/theme';
import React from 'react';
import { View, StyleSheet, Pressable } from 'react-native';
import Text from './AppText';
import { Phone, Navigation, ChevronRight, Clock } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import type { Driver } from '../types';
import type { FleetHos } from '../services/operator';

const STATUS_COLORS: Record<string, string> = {
  available: colors.success,
  on_load: colors.info,
  off_duty: colors.textMuted,
};

const HOS_COLOR: Record<string, string> = {
  ok: colors.success,
  warning: colors.warning,
  critical: colors.error,
  violation: colors.error,
  unknown: colors.textTertiary,
};

interface DriverCardProps {
  driver: Driver;
  /** HOS clocks, when an ELD is reporting. Absent means no reading — not zero. */
  hos?: FleetHos;
  onPress?: () => void;
  onCall?: () => void;
}

function DriverCardInner({ driver, hos, onPress, onCall }: DriverCardProps) {
  const initials = driver.full_name
    .split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const statusColor = STATUS_COLORS[driver.status || 'off_duty'] || colors.textMuted;
  const hasGPS = driver.lat != null && driver.lng != null;
  const pingMins = driver.last_ping
    ? Math.round((Date.now() - new Date(driver.last_ping).getTime()) / 60000)
    : null;

  return (
    <Pressable
      style={({ pressed }) => [s.card, pressed && onPress && { opacity: 0.9 }]}
      onPress={onPress}
    >
      <View style={s.row}>
        {/* Avatar with status ring */}
        <View style={s.avatarWrap}>
          <View style={[s.avatar, { borderColor: statusColor }]}>
            <Text style={s.initials}>{initials}</Text>
          </View>
          <View style={[s.statusDot, { backgroundColor: statusColor }]} />
        </View>

        {/* Info */}
        <View style={s.info}>
          <Text style={s.name}>{driver.full_name}</Text>
          <View style={s.metaRow}>
            <Text style={[s.statusText, { color: statusColor }]}>
              {(driver.status || 'off duty').replace(/_/g, ' ')}
            </Text>
            {/* Drive time left. Only rendered from a real ELD reading; a driver
                with no reading shows nothing rather than a reassuring zero. */}
            {hos?.source === 'eld' && hos.drive_remaining_min != null && (
              <View style={[s.hosBadge, {
                backgroundColor: `${HOS_COLOR[hos.severity] ?? colors.textMuted}1F`,
              }]}>
                <Clock size={9} color={HOS_COLOR[hos.severity] ?? colors.textMuted} />
                <Text style={[s.hosText, { color: HOS_COLOR[hos.severity] ?? colors.textMuted }]}>
                  {Math.floor(hos.drive_remaining_min / 60)}h {hos.drive_remaining_min % 60}m
                </Text>
              </View>
            )}
            {hasGPS && pingMins != null && (
              <View style={s.gpsBadge}>
                <Navigation size={9} color={pingMins < 15 ? colors.success : colors.warning} />
                <Text style={[s.gpsText, { color: pingMins < 15 ? colors.success : colors.warning }]}>
                  {pingMins < 1 ? 'now' : `${pingMins}m`}
                </Text>
              </View>
            )}
          </View>
          {driver.load_status && (
            <Text style={s.loadStatus}>
              Load: {driver.load_status.replace(/_/g, ' ')}
            </Text>
          )}
        </View>

        {/* Actions */}
        {onCall && driver.phone ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Call ${driver.full_name}`}
            style={({ pressed }) => [s.callBtn, pressed && { opacity: 0.7 }]}
            onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onCall(); }}
          >
            <Phone size={16} color={onColor(colors.success)} />
          </Pressable>
        ) : null}
        {onPress ? <ChevronRight size={16} color={colors.textTertiary} /> : null}
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: 16,
    padding: 14,
    borderWidth: 0.5,
    borderColor: colors.border,
    marginBottom: 10,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatarWrap: { position: 'relative' },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(124,58,237,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
  },
  initials: { fontSize: 16, fontWeight: '800', color: colors.brandLight },
  statusDot: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2.5,
    borderColor: colors.card,
  },
  info: { flex: 1, gap: 2 },
  name: { fontSize: 16, fontWeight: '700', color: colors.textPrimary, letterSpacing: -0.2 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  statusText: { fontSize: 13, fontWeight: '600', textTransform: 'capitalize' },
  hosBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 3,
    paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6,
  },
  hosText: { fontSize: 10, fontWeight: '700' },
  gpsBadge: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  gpsText: { fontSize: 11, fontWeight: '600' },
  loadStatus: { fontSize: 12, color: colors.textMuted, textTransform: 'capitalize' },
  callBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.success,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default React.memo(DriverCardInner);
