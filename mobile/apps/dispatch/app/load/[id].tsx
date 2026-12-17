import { toast } from '../../src/components/Toast';
import { colors, fonts } from '../../src/constants/theme';
import React, { useEffect, useState, useCallback, useRef } from 'react';
import { View, StyleSheet, ScrollView, Pressable, Alert, ActivityIndicator, RefreshControl, Linking } from 'react-native';
import {
  Screen, BackBar, Eyebrow, SectionLabel, Panel, ListRow, InfoRow, Avatar, IconTile, Button, Sheet, Notice, EmptyState, GUTTER,
} from '../../src/components/ui';
import { ErrorRetry, ListSkeleton, cityOf } from '../../src/components/ListKit';
import { money } from '../../src/lib/format';
import Text from '../../src/components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import * as Haptics from 'expo-haptics';
import { FileText, Users, X, Plus, Package, Phone, MessageSquare, Pencil, ListChecks, Ban, RotateCcw } from 'lucide-react-native';
import * as ImagePicker from 'expo-image-picker';
import StatusBadge from '../../src/components/StatusBadge';
import { getLoad, getDrivers, assignLoad, getLoadDocuments, uploadLoadDocument, deleteLoadDocument, reopenLoad, apiError } from '../../src/services/operator';
import useMyRole from '../../src/hooks/useMyRole';
import {
  LOAD_EDITORS, DESK_ROLES, CHARGE_ROLES, StopsCard, ChargesCard, EditLoadSheet, StopsSheet, StopTimesSheet,
  ChargesSheet, StepSheet, CancelLoadSheet, fmtMoment,
} from '../../src/components/LoadSheets';
import { InvoiceCard, InvoiceSheet, MONEY_ROLES } from '../../src/components/InvoiceSheets';
import { LoadBrokerCard } from '../../src/components/BrokerSheets';
import { getTruckRoute, type TruckRoute } from '../../src/services/routing';
import type { Load, Driver, LoadStop } from '../../src/types';

interface LoadDoc { id: string; file_name: string; content_type: string; file_size_bytes: number; created_at: string; url: string; }

const PIPELINE = ['booked', 'dispatched', 'at_pickup', 'picked_up', 'in_transit', 'at_delivery', 'delivered'];

const EQUIPMENT_LABELS: Record<string, string> = {
  dry_van: 'Dry Van', reefer: 'Reefer', flatbed: 'Flatbed', step_deck: 'Step Deck',
  power_only: 'Power Only', box_truck: 'Box Truck', hotshot: 'Hotshot', other: 'Other',
};

const statusOf = (err: unknown) => (err as { response?: { status?: number } })?.response?.status;

/** A label over a value, two to a row (v5 load detail facts). */
function Facts({ items }: { items: { label: string; value: string; color?: string; onPress?: () => void }[] }) {
  return (
    <View style={s.facts}>
      {items.map((it, i) => {
        const inner = (
          <>
            <Text style={s.factLabel} numberOfLines={1}>{it.label}</Text>
            <Text style={[s.factValue, it.color ? { color: it.color } : null]} numberOfLines={1} adjustsFontSizeToFit>{it.value}</Text>
          </>
        );
        const style = [s.fact, i % 2 === 1 && s.factRight, i >= 2 && s.factTop];
        return it.onPress
          ? <Pressable key={it.label} accessibilityRole="button" onPress={it.onPress} style={style}>{inner}</Pressable>
          : <View key={it.label} style={style}>{inner}</View>;
      })}
    </View>
  );
}

export default function LoadDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useTranslation();
  const [load, setLoad] = useState<Load | null>(null);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [stale, setStale] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [showAssign, setShowAssign] = useState(false);
  const [truckRoute, setTruckRoute] = useState<TruckRoute | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [documents, setDocuments] = useState<LoadDoc[]>([]);
  const [uploading, setUploading] = useState(false);
  const loaded = useRef(false);
  const routed = useRef(false);
  const role = useMyRole();
  const [sheet, setSheet] = useState<null | 'edit' | 'stops' | 'times' | 'charges' | 'step' | 'cancel'>(null);
  const [timesStop, setTimesStop] = useState<LoadStop | null>(null);
  const [reopening, setReopening] = useState(false);
  const [invoiceId, setInvoiceId] = useState<string | null>(null);

  const fetchDocs = useCallback(async (loadId: string) => {
    try { setDocuments(await getLoadDocuments(loadId)); } catch { /* docs are optional, don't block load detail */ }
  }, []);

  const fetchData = useCallback(async () => {
    if (!id) return;
    try {
      const [l, d] = await Promise.all([getLoad(id), getDrivers()]);
      setLoad(l);
      setDrivers(d);
      setFailed(false); setStale(false);
      loaded.current = true;
      fetchDocs(id);
      if (!routed.current && l.pickup_location && l.delivery_location) {
        routed.current = true;
        setRouteLoading(true);
        setRouteError(null);
        getTruckRoute(l.pickup_location, l.delivery_location, l.rate)
          .then(({ route, reason }) => {
            setTruckRoute(route);
            setRouteError(route ? null : reason ?? t('v5more.load.routeUnavailable', 'Route unavailable.'));
          })
          .finally(() => setRouteLoading(false));
      }
    } catch (err) {
      if (statusOf(err) === 404) { setLoad(null); setFailed(false); }
      else if (loaded.current) setStale(true);
      else setFailed(true);
    } finally { setLoading(false); }
  }, [id, fetchDocs, t]);

  useEffect(() => { fetchData(); }, [fetchData]);
  const onRefresh = async () => { setRefreshing(true); await fetchData(); setRefreshing(false); };

  /**
   * Upload a document from the camera or the photo library.
   *
   * This offered the library only, so a dispatcher photographing a paper rate
   * confirmation had to leave the app, take the picture, come back and find it.
   * The driver app has always used the camera; the two now behave the same.
   */
  const uploadFrom = async (source: 'camera' | 'library') => {
    if (!load) return;
    let result;
    if (source === 'camera') {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted') {
        toast.error(t('v5more.load.cameraNeeded', 'Camera access is needed to photograph documents.'));
        return;
      }
      result = await ImagePicker.launchCameraAsync({ quality: 0.8 });
    } else {
      result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.8,
      });
    }
    if (result.canceled || !result.assets[0]) return;
    const asset = result.assets[0];
    setUploading(true);
    try {
      await uploadLoadDocument(load.id, asset.uri, asset.fileName || 'document.jpg', asset.mimeType || 'image/jpeg');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      fetchDocs(load.id);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || t('v5more.load.uploadFailed', 'Upload failed.');
      toast.error(msg);
    } finally { setUploading(false); }
  };

  const handleUploadDoc = () => {
    Alert.alert(t('v5more.load.addDoc', 'Add document'), t('v5more.load.addDocBody', 'Take a photo or choose an existing one'), [
      { text: t('v5more.load.takePhoto', 'Take photo'), onPress: () => uploadFrom('camera') },
      { text: t('v5more.load.chooseExisting', 'Choose existing'), onPress: () => uploadFrom('library') },
      { text: t('v5more.common.cancel', 'Cancel'), style: 'cancel' },
    ]);
  };

  const handleDeleteDoc = (docId: string) => {
    if (!load) return;
    Alert.alert(t('v5more.load.deleteDoc', 'Delete document?'), t('v5more.load.deleteDocBody', 'This removes it from the load for everyone.'), [
      { text: t('v5more.common.cancel', 'Cancel'), style: 'cancel' },
      { text: t('v5more.common.delete', 'Delete'), style: 'destructive', onPress: async () => {
        try { await deleteLoadDocument(load.id, docId); fetchDocs(load.id); } catch { toast.error(t('v5more.load.deleteFailed', 'Could not delete the document.')); }
      }},
    ]);
  };

  const handleAssign = async (driverId: string) => {
    if (!load) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    try {
      await assignLoad(load.id, driverId);
      const updated = await getLoad(load.id);
      setLoad(updated);
      setShowAssign(false);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {
      toast.error(t('v5more.load.assignFailed', 'Could not assign the driver. Try again.'));
    }
  };

  /** Every change route returns the whole load; show it and close the sheet. */
  const onChanged = (updated: Load) => {
    setLoad(updated);
    setSheet(null);
    setTimesStop(null);
    toast.success(t('loadManage.saved', 'Saved'));
  };

  const handleReopen = () => {
    if (!load) return;
    Alert.alert(t('loadManage.reopenTitle', 'Reopen this load?'), t('loadManage.reopenBody', 'It goes back to booked, or to dispatched if its driver is still free.'), [
      { text: t('v5more.common.cancel', 'Cancel'), style: 'cancel' },
      { text: t('loadManage.reopen', 'Reopen load'), onPress: async () => {
        setReopening(true);
        try {
          setLoad(await reopenLoad(load.id));
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.success(t('loadManage.reopened', 'Load reopened'));
        } catch (e) {
          toast.error(apiError(e, t('loadManage.reopenFailed', 'Could not reopen the load. Try again.')));
        } finally { setReopening(false); }
      }},
    ]);
  };

  const formatDate = (iso: string | null) => {
    if (!iso) return t('v5more.load.noTime', 'No time set');
    return new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  };

  const STEP_LABELS = [
    t('v5more.load.step.booked', 'Booked'), t('v5more.load.step.dispatched', 'Dispatched'), t('v5more.load.step.at_pickup', 'At pickup'),
    t('v5more.load.step.picked_up', 'Loaded'), t('v5more.load.step.in_transit', 'In transit'), t('v5more.load.step.at_delivery', 'At delivery'),
    t('v5more.load.step.delivered', 'Delivered'),
  ];

  const wrap = (body: React.ReactNode) => (
    <Screen><View style={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER }}><BackBar label={t('v5more.load.back', 'Load')} />{body}</View></Screen>
  );
  if (loading) return wrap(<View style={{ marginTop: 16, gap: 12 }}><ListSkeleton count={2} /><ListSkeleton count={4} /></View>);
  if (failed) return wrap(<ErrorRetry message={t('v5more.load.loadFailed', 'Could not load this load.')} onRetry={() => { setLoading(true); fetchData(); }} />);
  if (!load) {
    return wrap(<EmptyState icon={Package} title={t('v5more.load.notFound', 'Load not found')} body={t('v5more.load.notFoundBody', 'It may have been deleted, or you no longer have access to it.')} />);
  }

  const pIdx = PIPELINE.indexOf(load.status);
  const equipment = load.equipment_type
    ? (EQUIPMENT_LABELS[load.equipment_type] ?? load.equipment_type)
      + (load.equipment_type === 'reefer' && load.temperature_f != null ? ` · ${load.temperature_f}°F` : '')
    : '—';
  const available = drivers.filter((d) => (d.status === 'available' || !d.status) && d.id !== load.driver_id);
  const driver = load.driver_id ? drivers.find((d) => d.id === load.driver_id) ?? null : null;
  const driverName = load.driver_name || driver?.full_name || null;
  const title = load.load_number
    ? t('v5more.load.title', { n: load.load_number, defaultValue: 'Load {{n}}' })
    : `${cityOf(load.pickup_location)} → ${cityOf(load.delivery_location)}`;
  const rpm = load.miles && load.rate ? load.rate / load.miles : truckRoute?.ratePerMile ?? null;
  const cancelled = load.status === 'cancelled';
  const canEdit = !!role && LOAD_EDITORS.includes(role);
  const canDesk = !!role && DESK_ROLES.includes(role);
  const canCharge = !!role && CHARGE_ROLES.includes(role);
  const canMoney = !!role && MONEY_ROLES.includes(role);

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: insets.bottom + 60 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        showsVerticalScrollIndicator={false}
      >
        <BackBar label={t('v5more.load.back', 'Load')} right={<StatusBadge status={load.status} />} />
        {stale ? <Notice>{t('v5more.common.stale', 'Can’t reach the server. Showing the last data.')}</Notice> : null}

        <View style={s.hero}>
          <View style={s.links}>
            <Eyebrow>{load.broker_name || t('v5more.load.noBroker', 'No broker on file')}</Eyebrow>
            {driverName && load.driver_id ? (
              <Pressable accessibilityRole="link" hitSlop={8} onPress={() => router.push(`/driver/${load.driver_id}`)}>
                <Eyebrow style={{ color: colors.accent }}>· {driverName}</Eyebrow>
              </Pressable>
            ) : null}
          </View>
          <Text style={s.title} numberOfLines={2}>{title}</Text>
          <View style={s.lane}>
            <Text style={s.city} numberOfLines={1}>{cityOf(load.pickup_location)}</Text>
            <View style={s.laneLine} />
            <Text style={[s.city, { textAlign: 'right' }]} numberOfLines={1}>{cityOf(load.delivery_location)}</Text>
          </View>
        </View>

        {pIdx >= 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.steps}
            accessibilityLabel={t('v5more.load.stepOf', { step: STEP_LABELS[pIdx], i: pIdx + 1, n: PIPELINE.length, defaultValue: '{{step}} · step {{i}} of {{n}}' })}>
            {PIPELINE.map((stp, i) => (
              <View key={stp} style={[s.step, i < pIdx && s.stepDone, i === pIdx && s.stepNow]}>
                <Text style={[s.stepText, i < pIdx && { color: colors.success }, i === pIdx && { color: colors.warning }]}>{STEP_LABELS[i]}</Text>
              </View>
            ))}
          </ScrollView>
        ) : null}

        {cancelled ? (
          <View style={{ marginTop: 4 }}>
            <Notice tone="error">
              {load.cancelled_at
                ? t('loadManage.cancelledOn', { when: fmtMoment(load.cancelled_at), defaultValue: 'Cancelled {{when}}' })
                : t('loadManage.cancelled', 'Cancelled')}
              {load.cancel_reason ? ` · ${load.cancel_reason}` : ''}
            </Notice>
          </View>
        ) : null}

        {canEdit || canDesk ? (
          <View style={[s.actions, { flexWrap: 'wrap', marginTop: 12 }]}>
            {canEdit && !cancelled ? <Button label={t('loadManage.edit', 'Edit')} variant="secondary" icon={Pencil} style={s.manageBtn} onPress={() => setSheet('edit')} /> : null}
            {canDesk && !cancelled ? <Button label={t('loadManage.changeStep', 'Change step')} variant="secondary" icon={ListChecks} style={s.manageBtn} onPress={() => setSheet('step')} /> : null}
            {canEdit && !cancelled && load.status !== 'delivered' ? <Button label={t('loadManage.cancelLoad', 'Cancel load')} variant="danger" icon={Ban} style={s.manageBtn} onPress={() => setSheet('cancel')} /> : null}
            {canEdit && cancelled ? <Button label={t('loadManage.reopen', 'Reopen load')} variant="secondary" icon={RotateCcw} loading={reopening} style={s.manageBtn} onPress={handleReopen} /> : null}
          </View>
        ) : null}

        {load.stops && load.stops.length ? (
          <View style={{ marginTop: 2 }}>
            <StopsCard load={load} canDesk={canDesk} canEdit={canEdit}
              onEdit={() => setSheet('stops')} onTimes={(st) => { setTimesStop(st); setSheet('times'); }} />
          </View>
        ) : (
        <Panel style={{ marginTop: 14 }}>
          <View style={s.stops}>
            {[
              { n: 1, city: cityOf(load.pickup_location), what: t('v5more.load.pickup', 'Pickup'), when: formatDate(load.pickup_time), addr: load.pickup_location, done: pIdx >= 3, num: load.pickup_number },
              { n: 2, city: cityOf(load.delivery_location), what: t('v5more.load.delivery', 'Delivery'), when: formatDate(load.delivery_time), addr: load.delivery_location, done: pIdx >= 6, num: load.delivery_number },
            ].map((st, i) => (
              <View key={st.n} style={[s.stop, i === 0 && s.stopFirst]}>
                {i === 0 ? <View style={[s.stopLine, st.done && { backgroundColor: colors.success }]} /> : null}
                <View style={[s.stopNum, st.done && s.stopNumDone]}><Text style={[s.stopNumText, st.done && { color: colors.success }]}>{st.n}</Text></View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.stopCity}>{st.city}</Text>
                  <Text style={s.stopSub}>{st.what} · {st.when}</Text>
                  {st.addr && st.addr !== st.city ? <Text style={s.stopAddr} numberOfLines={2}>{st.addr}</Text> : null}
                  {st.num ? <Text style={s.stopAddr}>{t('v5more.load.ref', { n: st.num, defaultValue: 'Ref {{n}}' })}</Text> : null}
                </View>
              </View>
            ))}
          </View>
        </Panel>
        )}

        <View style={{ marginTop: 12 }}>
          <Panel>
            <Facts items={[
              { label: t('v5more.load.rate', 'Rate'), value: load.rate ? money(load.rate) : t('v5more.load.noRate', 'No rate'), color: load.rate ? undefined : colors.warning },
              { label: t('v5more.load.perMile', 'Per mile'), value: rpm ? money(rpm, { cents: true }) : '—' },
              { label: t('v5more.load.miles', 'Miles'), value: load.miles ? `${load.miles.toLocaleString('en-US')} mi` : truckRoute ? `${truckRoute.totalMiles} mi` : '—' },
              { label: t('v5more.load.equipment', 'Equipment'), value: equipment },
            ]} />
          </Panel>
        </View>

        <ChargesCard load={load} canCharge={canCharge} onEdit={() => setSheet('charges')} />
        <InvoiceCard load={load} canMoney={canMoney} onOpen={setInvoiceId}
          onCreated={(inv) => { setInvoiceId(inv.id); fetchData(); }} />

        <SectionLabel>{t('v5more.load.driver', 'Driver')}</SectionLabel>
        <Panel>
          {load.driver_id && driverName ? (
            <ListRow
              leading={<Avatar name={driverName} />}
              title={driverName}
              subtitle={driver?.phone || t('v5more.load.noPhone', 'No phone on file')}
              chevron
              accessibilityLabel={driverName}
              onPress={() => router.push(`/driver/${load.driver_id}`)}
            />
          ) : (
            <InfoRow label={t('v5more.load.driver', 'Driver')} value={t('v5more.load.unassigned', 'Unassigned')} valueColor={colors.warning} />
          )}
        </Panel>
        <View style={s.actions}>
          {driver?.phone ? <Button label={t('v5more.driver.call', 'Call')} variant="secondary" icon={Phone} style={{ flex: 1 }} onPress={() => Linking.openURL(`tel:${driver.phone}`)} /> : null}
          {driver?.phone ? <Button label={t('v5more.driver.text', 'Text')} variant="secondary" icon={MessageSquare} style={{ flex: 1 }} onPress={() => Linking.openURL(`sms:${driver.phone}`)} /> : null}
          {cancelled ? null : <Button
            label={load.driver_id ? t('v5more.load.reassign', 'Reassign') : t('v5more.load.assign', 'Assign a driver')}
            variant={load.driver_id ? 'secondary' : 'primary'}
            icon={Users}
            style={{ flex: load.driver_id ? 1 : undefined, width: load.driver_id ? undefined : '100%' }}
            onPress={() => setShowAssign(true)}
          />}
        </View>

        {routeLoading ? (
          <Panel style={{ marginTop: 22 }}><View style={s.routeLoading}><ActivityIndicator size="small" color={colors.accent} /><Text style={s.muted}>{t('v5more.load.routing', 'Working out a truck-legal route…')}</Text></View></Panel>
        ) : truckRoute ? (
          <>
            <SectionLabel>{t('v5more.load.truckRoute', { provider: truckRoute.provider, defaultValue: 'Truck route · {{provider}}' })}</SectionLabel>
            <Panel>
              <InfoRow label={t('v5more.load.distance', 'Distance')} value={`${truckRoute.totalMiles} mi`} />
              <InfoRow label={t('v5more.load.driveTime', 'Drive time')} value={truckRoute.totalTime} />
              <InfoRow label={t('v5more.load.fuel', 'Fuel estimate')} value={truckRoute.fuelCost != null ? money(truckRoute.fuelCost) : '—'} />
              <InfoRow label={t('v5more.load.perMile', 'Per mile')} value={truckRoute.ratePerMile ? money(truckRoute.ratePerMile, { cents: true }) : '—'} />
              {truckRoute.tollCost ? <InfoRow label={t('v5more.load.tolls', 'Tolls')} value={money(truckRoute.tollCost)} valueColor={colors.warning} /> : null}
            </Panel>
            <Text style={s.foot}>{t('v5more.load.routeNote', 'Avoids low bridges and weight-restricted roads.')}</Text>
          </>
        ) : routeError ? (
          <View style={{ marginTop: 22 }}><Notice>{routeError}</Notice></View>
        ) : null}

        {load.broker ? (
          <>
            <SectionLabel>{t('broker.one', 'Broker')}</SectionLabel>
            <LoadBrokerCard broker={load.broker} onOpen={() => router.push({ pathname: '/brokers', params: { broker: load.broker!.id } })} />
          </>
        ) : null}

        <SectionLabel>{t('v5more.load.details', 'Details')}</SectionLabel>
        <Panel>
          <InfoRow label={t('v5more.load.broker', 'Broker')} value={load.broker_name || '—'} />
          {load.broker_email ? <InfoRow label={t('v5more.load.brokerEmail', 'Broker email')} value={load.broker_email} /> : null}
          <InfoRow label={t('v5more.load.commodity', 'Commodity')} value={load.commodity || '—'} />
          <InfoRow label={t('v5more.load.weight', 'Weight')} value={load.weight_lbs ? `${load.weight_lbs.toLocaleString('en-US')} lbs` : '—'} />
          <InfoRow label={t('v5more.load.pickupNo', 'Pickup #')} value={load.pickup_number || '—'} mono />
          <InfoRow label={t('v5more.load.deliveryNo', 'Delivery #')} value={load.delivery_number || '—'} mono />
          <InfoRow label={t('v5more.load.created', 'Created')} value={new Date(load.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} />
        </Panel>

        {load.driver_instructions ? (
          <>
            <SectionLabel>{t('v5more.load.instructions', 'Driver instructions')}</SectionLabel>
            <Panel><Text style={s.note}>{load.driver_instructions}</Text></Panel>
          </>
        ) : null}
        {load.special_requirements ? (
          <>
            <SectionLabel>{t('v5more.load.requirements', 'Special requirements')}</SectionLabel>
            <Panel><Text style={s.note}>{load.special_requirements}</Text></Panel>
          </>
        ) : null}

        <SectionLabel action={uploading ? undefined : t('v5more.load.upload', 'Upload')} onAction={handleUploadDoc}>
          {uploading ? t('v5more.load.docsUploading', 'Documents · uploading…') : t('v5more.load.docsN', { n: documents.length, defaultValue: 'Documents · {{n}}' })}
        </SectionLabel>
        <Panel>
          {documents.length === 0 ? (
            <EmptyState icon={FileText} title={t('v5more.load.noDocs', 'No documents yet')} body={t('v5more.load.noDocsBody', 'Add the rate confirmation, BOL or photos.')} />
          ) : documents.map((doc) => (
            <ListRow
              key={doc.id}
              leading={<IconTile icon={FileText} />}
              title={doc.file_name}
              subtitle={`${(doc.file_size_bytes / 1024).toFixed(0)} KB · ${new Date(doc.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`}
              trailing={(
                <Pressable accessibilityRole="button" accessibilityLabel={t('v5more.load.deleteNamed', { name: doc.file_name, defaultValue: 'Delete {{name}}' })} hitSlop={10} onPress={() => handleDeleteDoc(doc.id)}>
                  <X size={16} color={colors.textMuted} />
                </Pressable>
              )}
            />
          ))}
        </Panel>
      </ScrollView>

      <Sheet
        visible={showAssign}
        eyebrow={load.load_number || t('v5more.load.back', 'Load')}
        title={load.driver_id ? t('v5more.load.reassignTitle', 'Reassign the load') : t('v5more.load.assign', 'Assign a driver')}
        onClose={() => setShowAssign(false)}
      >
        {available.length === 0 ? (
          <EmptyState icon={Users} title={t('v5more.load.noneAvailable', 'No one is available')} body={t('v5more.load.noneAvailableBody', 'Every driver is on a load or off duty right now.')} />
        ) : (
          <Panel style={{ marginTop: 4 }}>
            {available.map((d) => (
              <ListRow
                key={d.id}
                leading={<Avatar name={d.full_name} />}
                title={d.full_name}
                subtitle={d.phone || t('v5more.load.noPhone', 'No phone on file')}
                trailing={<Plus size={16} color={colors.accent} />}
                onPress={() => handleAssign(d.id)}
              />
            ))}
          </Panel>
        )}
      </Sheet>

      <EditLoadSheet visible={sheet === 'edit'} onClose={() => setSheet(null)} load={load} onSaved={onChanged} />
      <StopsSheet visible={sheet === 'stops'} onClose={() => setSheet(null)} load={load} onSaved={onChanged} />
      <StopTimesSheet visible={sheet === 'times'} onClose={() => { setSheet(null); setTimesStop(null); }} load={load} stop={timesStop} onSaved={onChanged} />
      <ChargesSheet visible={sheet === 'charges'} onClose={() => setSheet(null)} load={load} onSaved={onChanged} />
      <StepSheet visible={sheet === 'step'} onClose={() => setSheet(null)} load={load} onSaved={onChanged} />
      <CancelLoadSheet visible={sheet === 'cancel'} onClose={() => setSheet(null)} load={load} onSaved={onChanged} />
      <InvoiceSheet invoiceId={invoiceId} onClose={() => setInvoiceId(null)} canMoney={canMoney} onChanged={() => fetchData()} />
    </Screen>
  );
}

const s = StyleSheet.create({
  hero: { gap: 6, marginTop: 10, marginBottom: 14 },
  links: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  title: { fontFamily: fonts.display, fontSize: 34, lineHeight: 38, color: colors.textPrimary, letterSpacing: -0.6 },
  lane: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 6 },
  city: { fontSize: 17, fontWeight: '700', color: colors.textBody, maxWidth: '42%' },
  laneLine: { flex: 1, height: 3, borderRadius: 2, backgroundColor: colors.laneB },
  steps: { gap: 6, paddingRight: 8 },
  step: { minHeight: 32, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 16, borderWidth: 1, borderColor: colors.border, justifyContent: 'center' },
  stepDone: { borderColor: colors.successSoft, backgroundColor: colors.successSoft },
  stepNow: { borderColor: colors.warning, backgroundColor: colors.warningSoft },
  stepText: { fontSize: 13.5, fontWeight: '600', color: colors.textMuted },
  stops: { padding: 16 },
  stop: { flexDirection: 'row', gap: 12 },
  stopFirst: { paddingBottom: 18 },
  stopLine: { position: 'absolute', left: 14, top: 30, bottom: 0, width: 2, backgroundColor: colors.line2 },
  stopNum: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card },
  stopNumDone: { backgroundColor: colors.successSoft },
  stopNumText: { fontFamily: fonts.mono, fontSize: 13, color: colors.textSecondary },
  stopCity: { fontSize: 16.5, fontWeight: '700', color: colors.textPrimary },
  stopSub: { fontSize: 14, color: colors.textSecondary, marginTop: 2 },
  stopAddr: { fontSize: 13, color: colors.textTertiary, marginTop: 2 },
  facts: { flexDirection: 'row', flexWrap: 'wrap' },
  fact: { width: '50%', paddingHorizontal: 16, paddingVertical: 13, gap: 3 },
  factRight: { borderLeftWidth: 1, borderLeftColor: colors.border },
  factTop: { borderTopWidth: 1, borderTopColor: colors.border },
  factLabel: { fontSize: 13, color: colors.textTertiary },
  factValue: { fontSize: 18, fontWeight: '700', color: colors.textPrimary, fontVariant: ['lining-nums'] },
  actions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  // Two to a row so each label stays on one line; a third takes the full row.
  manageBtn: { flexGrow: 1, flexBasis: '45%' },
  routeLoading: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 16 },
  muted: { fontSize: 14.5, color: colors.textMuted },
  foot: { fontSize: 13, color: colors.textTertiary, marginTop: 8, paddingHorizontal: 4 },
  note: { fontSize: 15, color: colors.textBody, lineHeight: 20, padding: 16 },
});
