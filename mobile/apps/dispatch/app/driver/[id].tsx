import { toast } from '../../src/components/Toast';
import { colors, fonts } from '../../src/constants/theme';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, StyleSheet, ScrollView, Linking, RefreshControl } from 'react-native';
import Text from '../../src/components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import * as Haptics from 'expo-haptics';
import { Phone, MessageSquare, Send, UserX, Truck, Pencil, UserMinus, RotateCcw } from 'lucide-react-native';
import StatusBadge, { statusLabel } from '../../src/components/StatusBadge';
import { Screen, BackBar, Avatar, Button, SectionLabel, Panel, InfoRow, ListRow, IconTile, Notice, EmptyState, GUTTER } from '../../src/components/ui';
import { ErrorRetry, ListSkeleton, cityOf } from '../../src/components/ListKit';
import { money, shortDate } from '../../src/lib/format';
import { getDrivers, getLoads, getFleetHos, inviteDriver, removeDriver, restoreDriver, apiError, type FleetHos } from '../../src/services/operator';
import { DriverSheet, FLEET_EDITORS, confirmRemove } from '../../src/components/FleetSheets';
import useMyRole from '../../src/hooks/useMyRole';
import type { Driver, Load } from '../../src/types';

/** Load statuses that mean the truck is out on a load right now. */
const ROAD = ['dispatched', 'at_pickup', 'picked_up', 'in_transit', 'at_delivery'];
/** A GPS fix older than this gets an "old GPS" mark. */
const OLD_GPS_MIN = 60;
/** Not seen for this long and not on a load: out of contact, not available. */
const OUT_OF_CONTACT_MIN = 12 * 60;

type StateKey = 'on_load' | 'available' | 'off_duty' | 'out_of_contact' | 'no_position';
const STATE_COLOR: Record<StateKey, string> = {
  on_load: colors.accent, available: colors.success, off_duty: colors.textMuted, out_of_contact: colors.warning, no_position: colors.textMuted,
};

const minutesAgo = (iso: string | null | undefined) => {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : Math.max(0, Math.floor((Date.now() - ms) / 60000));
};
const ago = (min: number) => (min < 60 ? `${min}m` : min < 48 * 60 ? `${Math.floor(min / 60)}h` : `${Math.floor(min / 1440)}d`);
const laneOf = (l: Load) => `${cityOf(l.pickup_location)} → ${cityOf(l.delivery_location)}`;
const hm = (min: number | null) => (min == null ? '—' : `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`);
const dayOf = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00`);

/**
 * What a driver is really doing, from the facts held (same order of truth as
 * the web console): a load on the road wins, then whether we can see them at
 * all, then the ELD duty status, then the stored status word.
 */
function stateOf(d: Driver, loads: Load[], hos: FleetHos | null) {
  const gpsMin = minutesAgo(d.last_ping);
  const current = loads.find((l) => l.driver_id === d.id && ROAD.includes(l.status)) ?? null;
  const eld = hos && hos.source === 'eld' ? hos.duty_status : null;
  let key: StateKey;
  if (current || d.status === 'on_load') key = 'on_load';
  else if (gpsMin === null) key = 'no_position';
  else if (gpsMin > OUT_OF_CONTACT_MIN && !(eld === 'driving' || eld === 'on_duty')) key = 'out_of_contact';
  else if (eld === 'off_duty' || eld === 'sleeper' || d.status === 'off_duty') key = 'off_duty';
  else key = 'available';
  return { key, gpsMin, oldGps: gpsMin !== null && gpsMin > OLD_GPS_MIN, current, eld };
}

/** A driver's profile: what they are doing now, their load, how to reach them, CDL and position. */
export default function DriverDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useTranslation();
  const [driver, setDriver] = useState<Driver | null>(null);
  const [loads, setLoads] = useState<Load[]>([]);
  const [hos, setHos] = useState<FleetHos | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [stale, setStale] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const role = useMyRole();
  const canEdit = FLEET_EDITORS.includes(role ?? '');
  const loaded = useRef(false);

  const fetchData = useCallback(async () => {
    try {
      const [all, ls] = await Promise.all([getDrivers(true), getLoads().catch(() => null)]);
      setDriver(all.find((d) => d.id === id) || null);
      if (ls) setLoads(ls);
      loaded.current = true;
      setFailed(false); setStale(false);
    } catch {
      if (loaded.current) setStale(true); else setFailed(true);
    } finally { setLoading(false); }
    // Hours come from a connected ELD or not at all; never block the screen on them.
    getFleetHos().then((h) => setHos(h.find((x) => x.driver_id === id) ?? null)).catch(() => {});
  }, [id]);

  useEffect(() => { fetchData(); }, [fetchData]);
  const onRefresh = async () => { setRefreshing(true); await fetchData(); setRefreshing(false); };

  const handleInvite = async () => {
    if (!driver) return;
    setInviting(true);
    try {
      await inviteDriver(driver.id);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.success(t('v5more.driver.invited', { name: driver.full_name, defaultValue: 'App invite sent to {{name}}.' }));
    } catch { toast.error(t('v5more.driver.inviteFailed', 'Could not send the invite. Try again.')); }
    finally { setInviting(false); }
  };

  const handleRemove = () => {
    if (!driver) return;
    confirmRemove({
      title: t('fleetManage.removeDriverQ', { name: driver.full_name, defaultValue: 'Remove {{name}}?' }),
      body: t('fleetManage.removeDriverBody', 'They come off the fleet and out of every list, can no longer sign in to the driver app, and come off their truck. Their past loads and pay stay on file, and you can restore them later.'),
      confirm: t('fleetManage.remove', 'Remove'),
      cancel: t('common.cancel', 'Cancel'),
      fallback: t('fleetManage.removeFailed', 'Couldn’t remove them. Try again.'),
      run: () => removeDriver(driver.id),
      onDone: () => {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        toast.success(t('fleetManage.removedDriver', { name: driver.full_name, defaultValue: 'Removed {{name}}.' }));
        router.back();
      },
      onError: (m) => toast.error(m),
    });
  };

  const handleRestore = async () => {
    if (!driver) return;
    setRestoring(true);
    try {
      const d = await restoreDriver(driver.id);
      setDriver(d);
      toast.success(t('fleetManage.restoredDriver', { name: d.full_name, defaultValue: 'Restored {{name}}.' }));
      fetchData();
    } catch (e) { toast.error(apiError(e, t('fleetManage.restoreFailed', 'Couldn’t restore them. Try again.'))); }
    finally { setRestoring(false); }
  };

  const wrap = (body: React.ReactNode) => (
    <Screen><View style={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER }}><BackBar label={t('v5more.driver.back', 'Driver')} />{body}</View></Screen>
  );
  if (loading) return wrap(<View style={{ marginTop: 16 }}><ListSkeleton count={4} /></View>);
  if (failed) return wrap(<ErrorRetry message={t('v5more.driver.loadFailed', 'Could not load this driver.')} onRetry={() => { setLoading(true); fetchData(); }} />);
  if (!driver) {
    return wrap(<EmptyState icon={UserX} title={t('v5more.driver.notFound', 'Driver not found')} body={t('v5more.driver.notFoundBody', 'They may have been removed from the fleet.')} />);
  }

  const st = stateOf(driver, loads, hos);
  const stateLabel = {
    on_load: t('v5more.driverState.on_load', 'On a load'),
    available: t('v5more.driverState.available', 'Available'),
    off_duty: t('v5more.driverState.off_duty', 'Off duty'),
    out_of_contact: t('v5more.driverState.out_of_contact', 'Out of contact'),
    no_position: t('v5more.driverState.no_position', 'No position on file'),
  }[st.key];
  const dutyLabel = st.eld === 'driving' ? t('v5more.duty.driving', 'Driving')
    : st.eld === 'on_duty' ? t('v5more.duty.on_duty', 'On duty')
    : st.eld === 'sleeper' ? t('v5more.duty.sleeper', 'Sleeper')
    : st.eld === 'off_duty' ? t('v5more.duty.off_duty', 'Off duty') : null;
  const hasGPS = driver.lat != null && driver.lng != null;
  const eldOn = !!hos && hos.source === 'eld';
  const theirs = loads.filter((l) => l.driver_id === driver.id);
  const recent = theirs
    .filter((l) => l.id !== st.current?.id)
    .sort((a, b) => (b.delivery_time ?? b.created_at).localeCompare(a.delivery_time ?? a.created_at))
    .slice(0, 5);
  const delivered = theirs.filter((l) => l.status === 'delivered');
  const cdlDays = driver.cdl_expiry ? Math.ceil((dayOf(driver.cdl_expiry).getTime() - Date.now()) / 86400000) : null;
  const cdlText = driver.cdl_expiry ? dayOf(driver.cdl_expiry).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—';
  const agoText = st.gpsMin === null ? '—' : t('v5more.driver.agoShort', { time: ago(st.gpsMin), defaultValue: '{{time}} ago' });
  const gpsText = st.gpsMin === null ? t('v5more.driver.noGps', 'No GPS yet') : t('v5more.driver.gpsAgo', { time: ago(st.gpsMin), defaultValue: 'GPS {{time}} ago' });

  const loadRow = (l: Load) => (
    <ListRow
      key={l.id}
      leading={<IconTile icon={Truck} />}
      title={laneOf(l)}
      trailing={l.rate ? money(l.rate) : undefined}
      subtitle={[l.broker_name, shortDate(l.status === 'delivered' ? l.delivery_time : l.pickup_time)].filter(Boolean).join(' · ') || (l.load_number ?? '')}
      trailingSub={<StatusBadge status={l.status} />}
      chevron
      accessibilityLabel={laneOf(l)}
      onPress={() => router.push(`/load/${l.id}`)}
    />
  );

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: insets.bottom + 60 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        showsVerticalScrollIndicator={false}
      >
        <BackBar label={t('v5more.driver.back', 'Driver')} />
        {stale ? <Notice>{t('v5more.common.stale', 'Can’t reach the server. Showing the last data.')}</Notice> : null}
        <View style={s.hero}>
          <Avatar name={driver.full_name} size={72} ring={STATE_COLOR[st.key]} />
          <Text style={s.name}>{driver.full_name}</Text>
          <View style={s.metaRow}>
            <StatusBadge status={st.key} label={stateLabel} color={STATE_COLOR[st.key]} />
            <Text style={[s.meta, st.oldGps && { color: colors.warning }]}>{gpsText}</Text>
          </View>
        </View>

        {driver.archived_at ? (
          <>
            <Notice tone="info">{t('fleetManage.removedNote', 'Removed from the fleet. They can’t sign in to the driver app until you restore them.')}</Notice>
            {canEdit ? <Button label={t('fleetManage.restore', 'Restore')} icon={RotateCcw} loading={restoring} onPress={handleRestore} /> : null}
          </>
        ) : null}

        {!driver.archived_at ? <View style={s.actions}>
          {driver.phone ? <Button label={t('v5more.driver.call', 'Call')} variant="secondary" icon={Phone} style={s.halfBtn} onPress={() => Linking.openURL(`tel:${driver.phone}`)} /> : null}
          {driver.phone ? <Button label={t('v5more.driver.text', 'Text')} variant="secondary" icon={MessageSquare} style={s.halfBtn} onPress={() => Linking.openURL(`sms:${driver.phone}`)} /> : null}
          <Button label={t('v5more.driver.invite', 'Send app invite')} variant="ghost" icon={Send} style={s.fullBtn} loading={inviting} onPress={handleInvite} />
        </View> : null}

        <SectionLabel>{t('v5more.driver.now', 'Right now')}</SectionLabel>
        <Panel>
          {st.current ? loadRow(st.current) : (
            <InfoRow label={t('v5more.driver.currentLoad', 'Current load')} value={t('v5more.driver.noCurrent', 'Not on a load')} valueColor={colors.textMuted} />
          )}
          <InfoRow label={t('v5more.driver.state', 'State')} value={stateLabel} valueColor={STATE_COLOR[st.key]} />
          <InfoRow label={t('v5more.driver.lastGps', 'Last GPS')} value={agoText} valueColor={st.oldGps ? colors.warning : undefined} />
          {dutyLabel ? <InfoRow label={t('v5more.driver.duty', 'ELD duty')} value={dutyLabel} /> : null}
          {eldOn ? <InfoRow label={t('v5more.driver.driveLeft', 'Drive time left')} value={hm(hos!.drive_remaining_min)} mono /> : null}
          {eldOn ? <InfoRow label={t('v5more.driver.shiftLeft', 'Shift time left')} value={hm(hos!.shift_remaining_min)} mono /> : null}
          {driver.status && driver.status !== st.key ? <InfoRow label={t('v5more.driver.stored', 'Status on file')} value={statusLabel(driver.status)} valueColor={colors.textMuted} /> : null}
        </Panel>
        {st.key === 'out_of_contact' ? <Text style={s.foot}>{t('v5more.driver.outNote', 'No GPS for over 12 hours and not on a load. Check in before you send them a load.')}</Text> : null}
        {!eldOn ? <Text style={s.foot}>{t('v5more.driver.noEld', 'Hours of service show here once an ELD is connected for this driver.')}</Text> : null}

        <SectionLabel>{t('v5more.driver.loads', 'Loads')}</SectionLabel>
        {recent.length ? (
          <Panel>{recent.map(loadRow)}</Panel>
        ) : (
          <Panel><EmptyState icon={Truck} title={t('v5more.driver.noLoads', 'No other loads yet')} body={t('v5more.driver.noLoadsBody', 'Loads assigned to this driver show up here.')} /></Panel>
        )}
        {theirs.length ? (
          <Text style={s.foot}>{t('v5more.driver.loadTotals', { n: theirs.length, d: delivered.length, defaultValue: '{{n}} on file · {{d}} delivered' })}</Text>
        ) : null}

        <SectionLabel>{t('v5more.driver.contact', 'Contact')}</SectionLabel>
        <Panel>
          <InfoRow label={t('v5more.driver.phone', 'Phone')} value={driver.phone || '—'} />
          <InfoRow label={t('v5more.driver.email', 'Email')} value={driver.email || '—'} />
          <InfoRow label={t('v5more.driver.language', 'Language')} value={driver.preferred_language === 'es' ? 'Español' : 'English'} />
        </Panel>

        <SectionLabel>{t('v5more.driver.license', 'License and ELD')}</SectionLabel>
        <Panel>
          <InfoRow label={t('v5more.driver.cdl', 'CDL')} value={driver.cdl_number || '—'} mono />
          <InfoRow label={t('v5more.driver.cdlState', 'State')} value={driver.cdl_state || '—'} />
          <InfoRow
            label={t('v5more.driver.expires', 'Expires')}
            value={cdlDays !== null && cdlDays <= 90
              ? (cdlDays < 0
                ? t('v5more.driver.expired', { date: cdlText, defaultValue: '{{date}} · expired' })
                : t('v5more.driver.expiresIn', { date: cdlText, n: cdlDays, defaultValue: '{{date}} · {{n}} days' }))
              : cdlText}
            valueColor={cdlDays !== null && cdlDays <= 30 ? colors.error : cdlDays !== null && cdlDays <= 90 ? colors.warning : undefined}
          />
          <InfoRow label={t('v5more.driver.eld', 'ELD')} value={driver.eld_provider || t('v5more.driver.phoneGps', 'Phone GPS')} />
          {driver.medical_card_expiry ? <InfoRow label={t('fleetManage.medicalExpires', 'Medical card expires')} value={dayOf(driver.medical_card_expiry).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} /> : null}
          <InfoRow
            label={t('fleetManage.driverApp', 'Driver app')}
            value={driver.has_app_account ? t('fleetManage.appYes', 'Invited or signed in') : t('fleetManage.appNo', 'Not invited yet')}
            valueColor={driver.has_app_account ? undefined : colors.textMuted}
          />
        </Panel>

        {driver.notes ? (
          <>
            <SectionLabel>{t('fleetManage.notes', 'Notes')}</SectionLabel>
            <Panel><Text style={s.notes}>{driver.notes}</Text></Panel>
          </>
        ) : null}

        {hasGPS ? (
          <>
            <SectionLabel>{t('v5more.driver.location', 'Location')}</SectionLabel>
            <Panel>
              <InfoRow label={t('v5more.driver.position', 'Position')} value={`${driver.lat!.toFixed(4)}, ${driver.lng!.toFixed(4)}`} mono />
              <InfoRow label={t('v5more.driver.lastUpdate', 'Last update')} value={agoText} valueColor={st.oldGps ? colors.warning : undefined} />
            </Panel>
          </>
        ) : null}

        {canEdit && !driver.archived_at ? (
          <View style={[s.actions, { marginTop: 28 }]}>
            <Button label={t('fleetManage.edit', 'Edit')} variant="secondary" icon={Pencil} style={{ flex: 1 }} onPress={() => setEditing(true)} />
            <Button label={t('fleetManage.remove', 'Remove')} variant="danger" icon={UserMinus} style={{ flex: 1 }} onPress={handleRemove} />
          </View>
        ) : null}
      </ScrollView>
      <DriverSheet
        visible={editing}
        onClose={() => setEditing(false)}
        driver={driver}
        role={role}
        onSaved={(d, note) => { setEditing(false); setDriver((cur) => (cur ? { ...cur, ...d } : d)); if (note) toast.success(note); fetchData(); }}
      />
    </Screen>
  );
}

const s = StyleSheet.create({
  hero: { alignItems: 'center', gap: 10, marginTop: 12, marginBottom: 20 },
  name: { fontFamily: fonts.display, fontSize: 32, color: colors.textPrimary, textAlign: 'center' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  meta: { fontSize: 13.5, color: colors.textMuted },
  // Call and Text side by side, the invite on its own row, so every label stays on one line.
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  halfBtn: { flexGrow: 1, flexBasis: '40%' },
  fullBtn: { flexBasis: '100%' },
  notes: { fontSize: 15, color: colors.textBody, lineHeight: 21, padding: 14 },
  foot: { fontSize: 13, color: colors.textTertiary, marginTop: 8, paddingHorizontal: 4, lineHeight: 17 },
});
