import { toast } from '../../src/components/Toast';
import { initials } from '../../src/lib/initials';
import { colors, fonts } from '../../src/constants/theme';
import React, { useEffect, useState, useCallback } from 'react';
import { View, StyleSheet, ScrollView, Pressable, Alert, ActivityIndicator } from 'react-native';
import Text from '../../src/components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import {
  ArrowLeft,
  MapPin,
  ArrowRight,
  DollarSign,
  User,
  Calendar,
  Package,
  FileText,
  Users,
  ChevronRight,
  TruckIcon,
  Clock,
  Fuel,
  AlertTriangle,
  Route,
  Plus,
  X,
} from 'lucide-react-native';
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

  if (loading) {
    return <View style={[s.root, { paddingTop: insets.top }]}><ActivityIndicator color={colors.brandLight} size="large" style={{ marginTop: 100 }} /></View>;
  }

  if (!load) {
    return <View style={[s.root, { paddingTop: insets.top }]}><Text style={s.errorText}>Load not found</Text></View>;
  }

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      {/* Header */}
      <View style={s.header}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <ArrowLeft size={24} color={colors.textPrimary} />
        </Pressable>
        <Text style={s.headerTitle}>{load.load_number || 'Load Detail'}</Text>
        <StatusBadge status={load.status} />
      </View>

      <ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
        {/* Rate + Broker hero */}
        <View style={s.hero}>
          {load.rate && <Text style={s.heroRate}>${load.rate.toLocaleString()}</Text>}
          {load.broker_name && <Text style={s.heroBroker}>{load.broker_name}</Text>}
          {load.broker_email && <Text style={s.heroBrokerEmail}>{load.broker_email}</Text>}
        </View>

        {/* Pipeline */}
        <View style={s.pipelineWrap}>
          <View style={s.pipeline}>
            {PIPELINE.map((st, i) => (
              <View key={st} style={{ flexDirection: 'row', alignItems: 'center', flex: i < PIPELINE.length - 1 ? 1 : 0 }}>
                <View style={{
                  width: i === pIdx ? 14 : 6, height: i === pIdx ? 14 : 6, borderRadius: 7,
                  backgroundColor: i <= pIdx ? colors.brand : colors.border,
                  ...(i === pIdx ? { shadowColor: colors.brand, shadowOpacity: 0.6, shadowRadius: 8, elevation: 4 } : {}),
                }} />
                {i < PIPELINE.length - 1 && <View style={{ flex: 1, height: 2.5, backgroundColor: i < pIdx ? colors.brand : colors.border, marginHorizontal: 2, borderRadius: 2 }} />}
              </View>
            ))}
          </View>
          <View style={s.pipeLabels}>
            {['Booked', 'Dispatched', 'Pickup', 'Loaded', 'Transit', 'Delivery', 'Done'].map((l, i) => (
              <Text key={l} style={[s.pipeLabel, i <= pIdx && s.pipeLabelActive]}>{l}</Text>
            ))}
          </View>
        </View>

        {/* Route Card */}
        <View style={s.routeCard}>
          <View style={s.routeRow}>
            <View style={[s.routeDot, { backgroundColor: 'rgba(16,185,129,0.12)' }]}>
              <MapPin size={15} color={colors.success} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.routeLabel}>PICKUP</Text>
              <Text style={s.routeAddr}>{load.pickup_location}</Text>
              <Text style={s.routeDate}>{formatDate(load.pickup_time)}</Text>
            </View>
          </View>
          <View style={s.routeConnector}>
            <View style={s.routeLine} />
          </View>
          <View style={s.routeRow}>
            <View style={[s.routeDot, { backgroundColor: 'rgba(239,68,68,0.12)' }]}>
              <MapPin size={15} color={colors.error} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.routeLabel}>DELIVERY</Text>
              <Text style={s.routeAddr}>{load.delivery_location}</Text>
              <Text style={s.routeDate}>{formatDate(load.delivery_time)}</Text>
            </View>
          </View>
        </View>

        {/* ═══ TRIMBLE TRUCK ROUTE INTELLIGENCE ═══ */}
        {routeLoading && (
          <View style={s.routeIntelCard}>
            <ActivityIndicator size="small" color={colors.brandLight} />
            <Text style={s.routeIntelLoading}>Calculating truck-legal route...</Text>
          </View>
        )}
        {routeError && !routeLoading && !truckRoute && (
          <View style={s.routeIntelCard}>
            <View style={s.routeIntelHeader}>
              <View style={s.routeIntelIcon}><AlertTriangle size={16} color={colors.warning} /></View>
              <Text style={[s.routeIntelTitle, { color: colors.warning }]}>Route Unavailable</Text>
            </View>
            <Text style={s.routeIntelFooter}>{routeError}</Text>
          </View>
        )}
        {truckRoute && (
          <View style={s.routeIntelCard}>
            <View style={s.routeIntelHeader}>
              <View style={s.routeIntelIcon}><TruckIcon size={16} color={colors.brandLight} /></View>
              <Text style={s.routeIntelTitle}>Truck Route Intelligence</Text>
              <View style={s.trimbleBadge}><Text style={s.trimbleBadgeText}>{truckRoute.provider}</Text></View>
            </View>
            <View style={s.routeIntelGrid}>
              <View style={s.routeIntelItem}>
                <Route size={14} color={colors.info} />
                <Text style={s.routeIntelValue}>{truckRoute.totalMiles} mi</Text>
                <Text style={s.routeIntelLabel}>Distance</Text>
              </View>
              <View style={s.routeIntelItem}>
                <Clock size={14} color={colors.warning} />
                <Text style={s.routeIntelValue}>{truckRoute.totalTime}</Text>
                <Text style={s.routeIntelLabel}>Drive Time</Text>
              </View>
              <View style={s.routeIntelItem}>
                <Fuel size={14} color={colors.error} />
                <Text style={s.routeIntelValue}>
                  {truckRoute.fuelCost != null ? `$${truckRoute.fuelCost}` : '—'}
                </Text>
                <Text style={s.routeIntelLabel}>Fuel Est.</Text>
              </View>
              <View style={s.routeIntelItem}>
                <DollarSign size={14} color={colors.success} />
                <Text style={s.routeIntelValue}>
                  {truckRoute.ratePerMile ? `$${truckRoute.ratePerMile.toFixed(2)}` : '—'}
                </Text>
                <Text style={s.routeIntelLabel}>Rate/Mile</Text>
              </View>
            </View>
            {truckRoute.tollCost != null && truckRoute.tollCost > 0 && (
              <View style={s.routeIntelToll}>
                <AlertTriangle size={12} color={colors.warning} />
                <Text style={s.routeIntelTollText}>Tolls: ${truckRoute.tollCost}</Text>
              </View>
            )}
            <Text style={s.routeIntelFooter}>Truck-legal route · Avoids low bridges & weight restrictions</Text>
          </View>
        )}

        {/* Details Grid */}
        <View style={s.detailGrid}>
          {[
            {
              label: 'Equipment',
              value: load.equipment_type
                ? (EQUIPMENT_LABELS[load.equipment_type] ?? load.equipment_type)
                  + (load.equipment_type === 'reefer' && load.temperature_f != null ? ` · ${load.temperature_f}°F` : '')
                : '—',
              icon: TruckIcon, color: colors.brandLight,
            },
            {
              label: 'Miles',
              value: load.miles
                ? `${load.miles.toLocaleString()} mi${load.rate ? ` · $${(load.rate / load.miles).toFixed(2)}/mi` : ''}`
                : '—',
              icon: Route, color: colors.success,
            },
            { label: 'Commodity', value: load.commodity || '—', icon: Package, color: colors.brandLight },
            { label: 'Weight', value: load.weight_lbs ? `${load.weight_lbs.toLocaleString()} lbs` : '—', icon: Package, color: colors.info },
            { label: 'PU #', value: load.pickup_number || '—', icon: FileText, color: colors.warning },
            { label: 'DEL #', value: load.delivery_number || '—', icon: FileText, color: colors.error },
            { label: 'Created', value: new Date(load.created_at).toLocaleDateString(), icon: Calendar, color: colors.warning },
            { label: 'Driver', value: load.driver_name || 'Unassigned', icon: User, color: load.driver_name ? colors.success : colors.error },
          ].map((d) => (
            <View key={d.label} style={s.detailItem}>
              <View style={[s.detailIcon, { backgroundColor: `${d.color}15` }]}>
                <d.icon size={14} color={d.color} />
              </View>
              <Text style={s.detailLabel}>{d.label}</Text>
              <Text style={s.detailValue} numberOfLines={1}>{d.value}</Text>
            </View>
          ))}
        </View>

        {/* Instructions */}
        {load.driver_instructions && (
          <View style={s.instructionCard}>
            <FileText size={14} color={colors.warning} />
            <View style={{ flex: 1 }}>
              <Text style={s.instructionLabel}>Driver Instructions</Text>
              <Text style={s.instructionText}>{load.driver_instructions}</Text>
            </View>
          </View>
        )}

        {load.special_requirements && (
          <View style={s.instructionCard}>
            <FileText size={14} color={colors.error} />
            <View style={{ flex: 1 }}>
              <Text style={s.instructionLabel}>Special Requirements</Text>
              <Text style={s.instructionText}>{load.special_requirements}</Text>
            </View>
          </View>
        )}

        {/* Documents */}
        <View style={s.docsSection}>
          <View style={s.docsHeader}>
            <Text style={s.docsTitle}>Documents</Text>
            <Pressable style={({ pressed }) => [s.uploadBtn, (pressed || uploading) && { opacity: 0.7 }]} onPress={handleUploadDoc} disabled={uploading}>
              <Plus size={14} color={colors.white} />
              <Text style={s.uploadBtnText}>{uploading ? 'Uploading...' : 'Upload'}</Text>
            </Pressable>
          </View>
          {documents.length === 0 ? (
            <Text style={s.noDocsText}>No documents yet. Upload rate confirmations, BOLs, or photos.</Text>
          ) : documents.map((doc) => (
            <View key={doc.id} style={s.docRow}>
              <FileText size={14} color={colors.brandLight} />
              <View style={{ flex: 1 }}>
                <Text style={s.docName} numberOfLines={1}>{doc.file_name}</Text>
                <Text style={s.docMeta}>{(doc.file_size_bytes / 1024).toFixed(0)} KB · {new Date(doc.created_at).toLocaleDateString()}</Text>
              </View>
              <Pressable onPress={() => handleDeleteDoc(doc.id)} hitSlop={8}>
                <X size={16} color={colors.error} />
              </Pressable>
            </View>
          ))}
        </View>

        {/* Assign Driver */}
        {!load.driver_id && (
          <Pressable
            style={({ pressed }) => [s.assignBtn, pressed && { opacity: 0.85 }]}
            onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); setShowAssign(!showAssign); }}
          >
            <Users size={18} color={colors.white} />
            <Text style={s.assignBtnText}>Assign Driver</Text>
          </Pressable>
        )}

        {showAssign && (
          <View style={s.driverList}>
            {drivers.filter((d) => d.status === 'available' || !d.status).map((d) => (
              <Pressable
                key={d.id}
                style={({ pressed }) => [s.driverOption, pressed && { opacity: 0.8 }]}
                onPress={() => handleAssign(d.id)}
              >
                <View style={s.driverAvatar}>
                  <Text style={s.driverInitials}>
                    {initials(d.full_name)}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.driverName}>{d.full_name}</Text>
                  <Text style={s.driverPhone}>{d.phone || 'No phone'}</Text>
                </View>
                <ChevronRight size={16} color={colors.textTertiary} />
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  errorText: { color: colors.error, textAlign: 'center', marginTop: 100, fontSize: 16 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 12 },
  headerTitle: { flex: 1, fontSize: 20, fontWeight: '800', color: colors.textPrimary, letterSpacing: -0.3 },
  scroll: { paddingHorizontal: 20, paddingBottom: 40 },

  hero: { alignItems: 'center', marginBottom: 20, paddingVertical: 8 },
  heroRate: { fontSize: 40, fontFamily: fonts.display, color: colors.success, letterSpacing: -0.2 },
  heroBroker: { fontSize: 16, fontWeight: '700', color: colors.textPrimary, marginTop: 4 },
  heroBrokerEmail: { fontSize: 13, color: colors.textMuted, marginTop: 2 },

  pipelineWrap: { marginBottom: 20 },
  pipeline: { flexDirection: 'row', alignItems: 'center' },
  pipeLabels: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  pipeLabel: { fontSize: 8, color: colors.textTertiary, fontWeight: '600', letterSpacing: 0.3 },
  pipeLabelActive: { color: colors.brandLight },

  routeCard: { backgroundColor: colors.card, borderRadius: 16, padding: 16, borderWidth: 0.5, borderColor: colors.border, marginBottom: 16 },
  routeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  routeDot: { width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  routeLabel: { fontSize: 10, fontWeight: '700', color: colors.textMuted, letterSpacing: 1 },
  routeAddr: { fontSize: 15, fontWeight: '600', color: colors.textPrimary, marginTop: 2 },
  routeDate: { fontSize: 12, color: colors.textTertiary, marginTop: 2 },
  routeConnector: { marginLeft: 17, paddingVertical: 4 },
  routeLine: { width: 2, height: 20, backgroundColor: colors.border, borderRadius: 1 },

  detailGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 16 },
  detailItem: { width: '47%' as unknown as number, backgroundColor: colors.card, borderRadius: 14, padding: 14, borderWidth: 0.5, borderColor: colors.border, flexGrow: 1 },
  detailIcon: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  detailLabel: { fontSize: 11, color: colors.textMuted, fontWeight: '600', letterSpacing: 0.3 },
  detailValue: { fontSize: 15, fontWeight: '700', color: colors.textPrimary, marginTop: 2 },

  instructionCard: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, backgroundColor: colors.card, borderRadius: 14, padding: 14, borderWidth: 0.5, borderColor: colors.border, marginBottom: 10 },
  instructionLabel: { fontSize: 12, fontWeight: '700', color: colors.textSecondary, marginBottom: 4 },
  instructionText: { fontSize: 14, color: colors.textBody, lineHeight: 20 },

  assignBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: colors.brand, borderRadius: 14, height: 52, marginTop: 8, marginBottom: 8 },
  assignBtnText: { fontSize: 16, fontWeight: '800', color: colors.white },

  driverList: { gap: 6 },
  driverOption: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.card, borderRadius: 14, padding: 14, borderWidth: 0.5, borderColor: colors.border },
  driverAvatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(124,58,237,0.12)', alignItems: 'center', justifyContent: 'center' },
  driverInitials: { fontSize: 15, fontWeight: '800', color: colors.brandLight },
  driverName: { fontSize: 15, fontWeight: '700', color: colors.textPrimary },
  driverPhone: { fontSize: 12, color: colors.textTertiary, marginTop: 1 },

  // Documents
  docsSection: { marginBottom: 16 },
  docsHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  docsTitle: { fontSize: 16, fontWeight: '800', color: colors.textPrimary, letterSpacing: -0.2 },
  uploadBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: colors.brand, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10 },
  uploadBtnText: { fontSize: 13, fontWeight: '700', color: colors.white },
  noDocsText: { fontSize: 13, color: colors.textTertiary, lineHeight: 18 },
  docRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.card, borderRadius: 12, padding: 12, borderWidth: 0.5, borderColor: colors.border, marginBottom: 6 },
  docName: { fontSize: 14, fontWeight: '600', color: colors.textBody },
  docMeta: { fontSize: 11, color: colors.textTertiary, marginTop: 2 },

  // Trimble route intelligence
  routeIntelCard: { backgroundColor: colors.card, borderRadius: 16, padding: 16, borderWidth: 0.5, borderColor: '#7c3aed30', marginBottom: 16 },
  routeIntelLoading: { fontSize: 13, color: colors.textMuted, marginTop: 8, textAlign: 'center' },
  routeIntelHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 14 },
  routeIntelIcon: { width: 32, height: 32, borderRadius: 10, backgroundColor: 'rgba(124,58,237,0.12)', alignItems: 'center', justifyContent: 'center' },
  routeIntelTitle: { fontSize: 15, fontWeight: '800', color: colors.textPrimary, flex: 1, letterSpacing: -0.2 },
  trimbleBadge: { backgroundColor: 'rgba(124,58,237,0.15)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  trimbleBadgeText: { fontSize: 10, fontWeight: '700', color: colors.brandLight, letterSpacing: 0.5 },
  routeIntelGrid: { flexDirection: 'row', gap: 8 },
  routeIntelItem: { flex: 1, backgroundColor: colors.bg, borderRadius: 12, padding: 12, alignItems: 'center', gap: 4 },
  routeIntelValue: { fontSize: 16, fontWeight: '800', color: colors.textPrimary, letterSpacing: -0.3 },
  routeIntelLabel: { fontSize: 10, fontWeight: '600', color: colors.textTertiary, letterSpacing: 0.3 },
  routeIntelToll: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10, backgroundColor: 'rgba(245,158,11,0.08)', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  routeIntelTollText: { fontSize: 12, fontWeight: '600', color: colors.warning },
  routeIntelFooter: { fontSize: 11, color: colors.textTertiary, marginTop: 10, textAlign: 'center', fontWeight: '500' },
});
