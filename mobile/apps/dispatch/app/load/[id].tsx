import { toast } from '../../src/components/Toast';
import { colors, fonts } from '../../src/constants/theme';
import React, { useEffect, useState, useCallback } from 'react';
import { View, StyleSheet, ScrollView, Pressable, Alert, ActivityIndicator } from 'react-native';
import {
  Screen, BackBar, Eyebrow, SectionLabel, Panel, ListRow, InfoRow, Avatar, IconTile, Button, Sheet, Notice, EmptyState, GUTTER,
} from '../../src/components/ui';
import { money } from '../../src/lib/format';
import Text from '../../src/components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { FileText, Users, X, Plus, Package } from 'lucide-react-native';
import * as ImagePicker from 'expo-image-picker';
import StatusBadge from '../../src/components/StatusBadge';
import { getLoad, getDrivers, assignLoad, getLoadDocuments, uploadLoadDocument, deleteLoadDocument } from '../../src/services/operator';
import { getTruckRoute, type TruckRoute } from '../../src/services/routing';
import type { Load, Driver } from '../../src/types';

interface LoadDoc { id: string; file_name: string; content_type: string; file_size_bytes: number; created_at: string; url: string; }

const PIPELINE = ['booked', 'dispatched', 'at_pickup', 'picked_up', 'in_transit', 'at_delivery', 'delivered'];

const EQUIPMENT_LABELS: Record<string, string> = {
  dry_van: 'Dry Van', reefer: 'Reefer', flatbed: 'Flatbed', step_deck: 'Step Deck',
  power_only: 'Power Only', box_truck: 'Box Truck', hotshot: 'Hotshot', other: 'Other',
};

export default function LoadDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [load, setLoad] = useState<Load | null>(null);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAssign, setShowAssign] = useState(false);
  const [truckRoute, setTruckRoute] = useState<TruckRoute | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [documents, setDocuments] = useState<LoadDoc[]>([]);
  const [uploading, setUploading] = useState(false);

  const fetchDocs = useCallback(async (loadId: string) => {
    try { setDocuments(await getLoadDocuments(loadId)); } catch { /* docs are optional, don't block load detail */ }
  }, []);

  useEffect(() => {
    if (!id) return;
    Promise.all([getLoad(id), getDrivers()])
      .then(([l, d]) => {
        setLoad(l);
        setDrivers(d);
        fetchDocs(id);
        if (l.pickup_location && l.delivery_location) {
          setRouteLoading(true);
          setRouteError(null);
          getTruckRoute(l.pickup_location, l.delivery_location, l.rate)
            .then(({ route, reason }) => {
              setTruckRoute(route);
              setRouteError(route ? null : reason ?? 'Route unavailable.');
            })
            .finally(() => setRouteLoading(false));
        }
      })
      .catch(() => toast.error('Failed to load'))
      .finally(() => setLoading(false));
  }, [id]);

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
        toast.error('Camera access is needed to photograph documents.');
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
      const msg = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || 'Upload failed.';
      toast.error(msg);
    } finally { setUploading(false); }
  };

  const handleUploadDoc = () => {
    Alert.alert('Add Document', 'Take a photo or choose an existing one', [
      { text: 'Take Photo', onPress: () => uploadFrom('camera') },
      { text: 'Choose Existing', onPress: () => uploadFrom('library') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const handleDeleteDoc = (docId: string) => {
    if (!load) return;
    Alert.alert('Delete Document', 'Are you sure?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        try { await deleteLoadDocument(load.id, docId); fetchDocs(load.id); } catch { toast.error('Failed to delete'); }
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
      toast.error('Failed to assign');
    }
  };

  const formatDate = (iso: string | null) => {
    if (!iso) return '—';
    return new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  };

  const pIdx = load ? PIPELINE.indexOf(load.status) : -1;

  const STEP_LABELS = ['Booked', 'Dispatched', 'At pickup', 'Loaded', 'In transit', 'At delivery', 'Delivered'];

  if (loading) {
    return <Screen><View style={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER }}><BackBar /><ActivityIndicator color={colors.accent} style={{ marginTop: 80 }} /></View></Screen>;
  }
  if (!load) {
    return (
      <Screen>
        <View style={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER }}>
          <BackBar />
          <EmptyState icon={Package} title="Load not found" body="It may have been deleted, or you no longer have access to it." />
        </View>
      </Screen>
    );
  }

  const equipment = load.equipment_type
    ? (EQUIPMENT_LABELS[load.equipment_type] ?? load.equipment_type)
      + (load.equipment_type === 'reefer' && load.temperature_f != null ? ` · ${load.temperature_f}°F` : '')
    : '—';
  const available = drivers.filter((d) => d.status === 'available' || !d.status);

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: 60 }} showsVerticalScrollIndicator={false}>
        <BackBar label={load.load_number || 'Load'} right={<StatusBadge status={load.status} />} />

        <View style={s.hero}>
          <Eyebrow>{load.broker_name || 'No broker on file'}</Eyebrow>
          <Text style={s.rate}>{load.rate ? money(load.rate) : 'No rate'}</Text>
          <Text style={s.lane} numberOfLines={2}>{load.pickup_location}  →  {load.delivery_location}</Text>
          {load.miles && load.rate ? <Text style={s.rpm}>{load.miles.toLocaleString('en-US')} mi · {money(load.rate / load.miles, { cents: true })} per mile</Text> : null}
        </View>

        {pIdx >= 0 ? (
          <View style={s.progress} accessibilityLabel={`Step ${pIdx + 1} of ${PIPELINE.length}: ${STEP_LABELS[pIdx]}`}>
            <View style={s.track}>
              {PIPELINE.map((st, i) => (
                <View key={st} style={[s.seg, i <= pIdx && s.segOn]} />
              ))}
            </View>
            <Text style={s.progressText}>{STEP_LABELS[pIdx]} · step {pIdx + 1} of {PIPELINE.length}</Text>
          </View>
        ) : null}

        <SectionLabel>Route</SectionLabel>
        <Panel>
          <ListRow leading={<View style={[s.stop, { backgroundColor: colors.success }]} />} title={load.pickup_location} subtitle={`Pickup · ${formatDate(load.pickup_time)}`} />
          <ListRow leading={<View style={[s.stop, { backgroundColor: colors.warning }]} />} title={load.delivery_location} subtitle={`Delivery · ${formatDate(load.delivery_time)}`} />
        </Panel>

        {routeLoading ? (
          <Panel style={{ marginTop: 10 }}><View style={s.routeLoading}><ActivityIndicator size="small" color={colors.accent} /><Text style={s.muted}>Working out a truck-legal route…</Text></View></Panel>
        ) : truckRoute ? (
          <>
            <SectionLabel>Truck route · {truckRoute.provider}</SectionLabel>
            <Panel>
              <InfoRow label="Distance" value={`${truckRoute.totalMiles} mi`} />
              <InfoRow label="Drive time" value={truckRoute.totalTime} />
              <InfoRow label="Fuel estimate" value={truckRoute.fuelCost != null ? money(truckRoute.fuelCost) : '—'} />
              <InfoRow label="Rate per mile" value={truckRoute.ratePerMile ? money(truckRoute.ratePerMile, { cents: true }) : '—'} />
              {truckRoute.tollCost ? <InfoRow label="Tolls" value={money(truckRoute.tollCost)} valueColor={colors.warning} /> : null}
            </Panel>
            <Text style={s.foot}>Avoids low bridges and weight-restricted roads.</Text>
          </>
        ) : routeError ? (
          <View style={{ marginTop: 10 }}><Notice>{routeError}</Notice></View>
        ) : null}

        <SectionLabel>Details</SectionLabel>
        <Panel>
          <InfoRow label="Driver" value={load.driver_name || 'Unassigned'} valueColor={load.driver_name ? colors.textPrimary : colors.warning} />
          <InfoRow label="Equipment" value={equipment} />
          <InfoRow label="Commodity" value={load.commodity || '—'} />
          <InfoRow label="Weight" value={load.weight_lbs ? `${load.weight_lbs.toLocaleString('en-US')} lbs` : '—'} />
          <InfoRow label="Pickup #" value={load.pickup_number || '—'} mono />
          <InfoRow label="Delivery #" value={load.delivery_number || '—'} mono />
          {load.broker_email ? <InfoRow label="Broker email" value={load.broker_email} /> : null}
          <InfoRow label="Created" value={new Date(load.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} />
        </Panel>

        {load.driver_instructions ? (
          <>
            <SectionLabel>Driver instructions</SectionLabel>
            <Panel><Text style={s.note}>{load.driver_instructions}</Text></Panel>
          </>
        ) : null}
        {load.special_requirements ? (
          <>
            <SectionLabel>Special requirements</SectionLabel>
            <Panel><Text style={s.note}>{load.special_requirements}</Text></Panel>
          </>
        ) : null}

        <SectionLabel action={uploading ? undefined : 'Upload'} onAction={handleUploadDoc}>
          {uploading ? 'Documents · uploading…' : 'Documents'}
        </SectionLabel>
        <Panel>
          {documents.length === 0 ? (
            <Text style={[s.note, { color: colors.textMuted }]}>No documents yet. Add the rate confirmation, BOL or photos.</Text>
          ) : documents.map((doc) => (
            <ListRow
              key={doc.id}
              leading={<IconTile icon={FileText} />}
              title={doc.file_name}
              subtitle={`${(doc.file_size_bytes / 1024).toFixed(0)} KB · ${new Date(doc.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`}
              trailing={(
                <Pressable accessibilityRole="button" accessibilityLabel={`Delete ${doc.file_name}`} hitSlop={10} onPress={() => handleDeleteDoc(doc.id)}>
                  <X size={16} color={colors.textMuted} />
                </Pressable>
              )}
            />
          ))}
        </Panel>

        {!load.driver_id ? (
          <Button size="lg" icon={Users} label="Assign a driver" onPress={() => setShowAssign(true)} style={{ marginTop: 22 }} />
        ) : null}
      </ScrollView>

      <Sheet visible={showAssign} eyebrow={load.load_number || 'Load'} title="Assign a driver" onClose={() => setShowAssign(false)}>
        {available.length === 0 ? (
          <EmptyState icon={Users} title="No one is available" body="Every driver is on a load or off duty right now." />
        ) : (
          <Panel style={{ marginTop: 4 }}>
            {available.map((d) => (
              <ListRow
                key={d.id}
                leading={<Avatar name={d.full_name} />}
                title={d.full_name}
                subtitle={d.phone || 'No phone on file'}
                trailing={<Plus size={16} color={colors.accent} />}
                onPress={() => handleAssign(d.id)}
              />
            ))}
          </Panel>
        )}
      </Sheet>
    </Screen>
  );
}

const s = StyleSheet.create({
  hero: { alignItems: 'flex-start', gap: 6, marginTop: 10, marginBottom: 18 },
  rate: { fontFamily: fonts.display, fontSize: 46, lineHeight: 50, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  lane: { fontSize: 16, color: colors.textBody, fontWeight: '500' },
  rpm: { fontSize: 13, color: colors.textMuted, fontVariant: ['tabular-nums'] },
  progress: { gap: 8 },
  track: { flexDirection: 'row', gap: 4 },
  seg: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.border },
  segOn: { backgroundColor: colors.accent },
  progressText: { fontSize: 12.5, color: colors.textMuted },
  stop: { width: 10, height: 10, borderRadius: 5, marginHorizontal: 4 },
  routeLoading: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 16 },
  muted: { fontSize: 13.5, color: colors.textMuted },
  foot: { fontSize: 12, color: colors.textTertiary, marginTop: 8, paddingHorizontal: 4 },
  note: { fontSize: 14, color: colors.textBody, lineHeight: 20, padding: 16 },
});
