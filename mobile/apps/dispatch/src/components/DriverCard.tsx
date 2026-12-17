import { colors } from '../constants/theme';
import React from 'react';
import { View, StyleSheet, Pressable } from 'react-native';
import Text from './AppText';
import i18n from '../i18n';
import { Phone } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { Avatar, ListRow } from './ui';
import { statusLabel } from './StatusBadge';
import { isOnRoad, laneOf } from './LoadCard';
import { timeAgo } from '../lib/format';
import type { Driver, Load } from '../types';
import type { FleetHos } from '../services/operator';

/**
 * What a driver is really doing (v5), worked out from the data rather than
 * the stored status word, which drivers forget to change:
 * - on_load: a load on the road carries their driver_id
 * - no_position: they have never sent a GPS ping
 * - out_of_contact: last GPS older than 12 hours and not driving a load
 * - off_duty: they set themselves off duty
 * - available: everyone else
 */
export type DriverState = 'on_load' | 'available' | 'off_duty' | 'out_of_contact' | 'no_position';

export const STATE_ORDER: DriverState[] = ['on_load', 'available', 'off_duty', 'out_of_contact', 'no_position'];

const HOUR = 3_600_000;
export const OUT_OF_CONTACT_MS = 12 * HOUR;
export const OLD_GPS_MS = HOUR;

export function gpsAgeMs(d: Pick<Driver, 'last_ping'>, now = Date.now()): number | null {
  if (!d.last_ping) return null;
  const t = new Date(d.last_ping).getTime();
  return Number.isNaN(t) ? null : Math.max(0, now - t);
}

/** Map of driver_id → the load they have on the road. */
export function roadLoadsByDriver(loads: Load[]): Record<string, Load> {
  const out: Record<string, Load> = {};
  for (const l of loads) if (l.driver_id && isOnRoad(l.status) && !out[l.driver_id]) out[l.driver_id] = l;
  return out;
}

export function driverState(d: Driver, roadLoad: Load | undefined, now = Date.now()): DriverState {
  if (roadLoad) return 'on_load';
  const age = gpsAgeMs(d, now);
  if (age == null) return 'no_position';
  if (age > OUT_OF_CONTACT_MS) return 'out_of_contact';
  if (d.status === 'off_duty') return 'off_duty';
  return 'available';
}

export const STATE_COLOR: Record<DriverState, string> = {
  on_load: colors.info,
  available: colors.success,
  off_duty: colors.textTertiary,
  out_of_contact: colors.warning,
  no_position: colors.textTertiary,
};

export function stateLabel(st: DriverState): string {
  switch (st) {
    case 'on_load': return i18n.t('v5tabs.fleet.stOnLoad', 'On a load');
    case 'available': return i18n.t('v5tabs.fleet.stAvailable', 'Available');
    case 'off_duty': return i18n.t('v5tabs.fleet.stOffDuty', 'Off duty');
    case 'out_of_contact': return i18n.t('v5tabs.fleet.stOut', 'Out of contact');
    default: return i18n.t('v5tabs.fleet.stNoPos', 'No position');
  }
}

const HOS_COLOR: Record<string, string> = {
  ok: colors.textMuted,
  warning: colors.warning,
  critical: colors.error,
  violation: colors.error,
};

interface DriverCardProps {
  driver: Driver;
  /** Their real state; worked out by the screen with driverState(). */
  state?: DriverState;
  /** The load they have on the road, when there is one. */
  load?: Load;
  /** Unit number of the truck they are assigned to, when known. */
  truckUnit?: string | null;
  /** HOS clocks, when an ELD is reporting. Absent means no reading — not zero. */
  hos?: FleetHos;
  onPress?: () => void;
  onCall?: () => void;
}

/**
 * One driver as a row inside a Panel (v5): initials ringed in the colour of
 * what they are really doing, the load they are on, how fresh their GPS is
 * (amber once it is over an hour old), and drive time left when an ELD reports it.
 */
function DriverCardInner({ driver, state, load, truckUnit, hos, onPress, onCall }: DriverCardProps) {
  const st: DriverState = state ?? driverState(driver, load);
  const age = gpsAgeMs(driver);
  const oldGps = age != null && age > OLD_GPS_MS;
  const hosText = hos?.source === 'eld' && hos.drive_remaining_min != null
    ? i18n.t('v5tabs.fleet.driveLeft', { h: Math.floor(hos.drive_remaining_min / 60), m: hos.drive_remaining_min % 60, defaultValue: '{{h}}h {{m}}m drive left' })
    : null;
  const what = st === 'on_load' && load
    ? `${statusLabel(load.status)} · ${laneOf(load)}`
    : stateLabel(st);
  const gps = driver.last_ping
    ? i18n.t('home.gpsAgo', 'GPS {{time}} ago', { time: timeAgo(driver.last_ping) })
    : i18n.t('home.noGps', 'No GPS yet');

  return (
    <ListRow
      leading={<Avatar name={driver.full_name} size={38} ring={STATE_COLOR[st]} />}
      title={driver.full_name}
      subtitle={what}
      action={onCall && driver.phone ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={i18n.t('home.call', 'Call {{name}}', { name: driver.full_name })}
          hitSlop={8}
          style={({ pressed }) => [s.call, pressed && { opacity: 0.7 }]}
          onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onCall(); }}
        >
          <Phone size={16} color={colors.accent} />
          <Text style={s.callText}>{i18n.t('home.callShort', 'Call')}</Text>
        </Pressable>
      ) : undefined}
      onPress={onPress}
      accessibilityLabel={`${driver.full_name}, ${stateLabel(st)}`}
    >
      <View style={s.meta}>
        <Text style={[s.metaText, oldGps && { color: colors.warning }]} numberOfLines={1}>{gps}</Text>
        {truckUnit ? <Text style={s.metaText} numberOfLines={1}>{i18n.t('v5tabs.fleet.unit', { n: truckUnit, defaultValue: 'Unit {{n}}' })}</Text> : null}
        {hosText ? <Text style={[s.metaText, { color: HOS_COLOR[hos!.severity] ?? colors.textMuted }]} numberOfLines={1}>{hosText}</Text> : null}
      </View>
    </ListRow>
  );
}

const s = StyleSheet.create({
  call: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1, borderColor: colors.accentLine, backgroundColor: colors.accentSoft },
  callText: { fontSize: 15, color: colors.accent, fontWeight: '600' },
  meta: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 2 },
  metaText: { fontSize: 14, color: colors.textTertiary, fontVariant: ['lining-nums'] },
});

export default React.memo(DriverCardInner);
