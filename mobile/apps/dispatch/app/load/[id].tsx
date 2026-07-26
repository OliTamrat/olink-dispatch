import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Alert,
  ActivityIndicator,
} from 'react-native';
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
import { getTruckRoute, type TrimbleRoute } from '../../src/services/trimble';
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
  const [truckRoute, setTruckRoute] = useState<TrimbleRoute | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState(false);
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
          setRouteError(false);
          getTruckRoute(l.pickup_location, l.delivery_location, l.rate)
            .then((route) => {
              setTruckRoute(route);
              if (!route) setRouteError(true);
            })
            .finally(() => setRouteLoading(false));
        }
      })
      .catch(() => Alert.alert('Error', 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id]);

  const handleUploadDoc = async () => {
    if (!load) return;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 0.8,
    });
    if (result.canceled || !result.assets[0]) return;
    const asset = result.assets[0];
    setUploading(true);
    try {
      await uploadLoadDocument(load.id, asset.uri, asset.fileName || 'document.jpg', asset.mimeType || 'image/jpeg');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      fetchDocs(load.id);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || 'Upload failed.';
      Alert.alert('Upload Error', msg);
    } finally { setUploading(false); }
  };

  const handleDeleteDoc = (docId: string) => {
    if (!load) return;
    Alert.alert('Delete Document', 'Are you sure?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        try { await deleteLoadDocument(load.id, docId); fetchDocs(load.id); } catch { Alert.alert('Error', 'Failed to delete'); }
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
      Alert.alert('Error', 'Failed to assign');
    }
  };

  const formatDate = (iso: string | null) => {
    if (!iso) return '—';
    return new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  };

  const pIdx = load ? PIPELINE.indexOf(load.status) : -1;

  if (loading) {
    return <View style={[s.root, { paddingTop: insets.top }]}><ActivityIndicator color="#7c3aed" size="large" style={{ marginTop: 100 }} /></View>;
  }

  if (!load) {
    return <View style={[s.root, { paddingTop: insets.top }]}><Text style={s.errorText}>Load not found</Text></View>;
  }

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      {/* Header */}
      <View style={s.header}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <ArrowLeft size={24} color="#FAFAFA" />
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
                  backgroundColor: i <= pIdx ? '#7c3aed' : '#27272A',
                  ...(i === pIdx ? { shadowColor: '#7c3aed', shadowOpacity: 0.6, shadowRadius: 8, elevation: 4 } : {}),
                }} />
                {i < PIPELINE.length - 1 && <View style={{ flex: 1, height: 2.5, backgroundColor: i < pIdx ? '#7c3aed' : '#27272A', marginHorizontal: 2, borderRadius: 2 }} />}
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
              <MapPin size={15} color="#10B981" />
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
              <MapPin size={15} color="#EF4444" />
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
            <ActivityIndicator size="small" color="#7c3aed" />
            <Text style={s.routeIntelLoading}>Calculating truck-legal route...</Text>
          </View>
        )}
        {routeError && !routeLoading && !truckRoute && (
          <View style={s.routeIntelCard}>
            <View style={s.routeIntelHeader}>
              <View style={s.routeIntelIcon}><AlertTriangle size={16} color="#F59E0B" /></View>
              <Text style={[s.routeIntelTitle, { color: '#F59E0B' }]}>Route Unavailable</Text>
            </View>
            <Text style={s.routeIntelFooter}>Could not calculate truck route. Trimble API key may not be configured or addresses may not be recognized.</Text>
          </View>
        )}
        {truckRoute && (
          <View style={s.routeIntelCard}>
            <View style={s.routeIntelHeader}>
              <View style={s.routeIntelIcon}><TruckIcon size={16} color="#7c3aed" /></View>
              <Text style={s.routeIntelTitle}>Truck Route Intelligence</Text>
              <View style={s.trimbleBadge}><Text style={s.trimbleBadgeText}>Trimble</Text></View>
            </View>
            <View style={s.routeIntelGrid}>
              <View style={s.routeIntelItem}>
                <Route size={14} color="#3B82F6" />
                <Text style={s.routeIntelValue}>{truckRoute.totalMiles} mi</Text>
                <Text style={s.routeIntelLabel}>Distance</Text>
              </View>
              <View style={s.routeIntelItem}>
                <Clock size={14} color="#F59E0B" />
                <Text style={s.routeIntelValue}>{truckRoute.totalTime}</Text>
                <Text style={s.routeIntelLabel}>Drive Time</Text>
              </View>
              <View style={s.routeIntelItem}>
                <Fuel size={14} color="#EF4444" />
                <Text style={s.routeIntelValue}>${truckRoute.fuelCost}</Text>
                <Text style={s.routeIntelLabel}>Fuel Est.</Text>
              </View>
              <View style={s.routeIntelItem}>
                <DollarSign size={14} color="#10B981" />
                <Text style={s.routeIntelValue}>
                  {truckRoute.ratePerMile ? `$${truckRoute.ratePerMile.toFixed(2)}` : '—'}
                </Text>
                <Text style={s.routeIntelLabel}>Rate/Mile</Text>
              </View>
            </View>
            {truckRoute.tollCost > 0 && (
              <View style={s.routeIntelToll}>
                <AlertTriangle size={12} color="#F59E0B" />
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
              icon: TruckIcon, color: '#a78bfa',
            },
            {
              label: 'Miles',
              value: load.miles
                ? `${load.miles.toLocaleString()} mi${load.rate ? ` · $${(load.rate / load.miles).toFixed(2)}/mi` : ''}`
                : '—',
              icon: Route, color: '#10B981',
            },
            { label: 'Commodity', value: load.commodity || '—', icon: Package, color: '#7c3aed' },
            { label: 'Weight', value: load.weight_lbs ? `${load.weight_lbs.toLocaleString()} lbs` : '—', icon: Package, color: '#3B82F6' },
            { label: 'PU #', value: load.pickup_number || '—', icon: FileText, color: '#F59E0B' },
            { label: 'DEL #', value: load.delivery_number || '—', icon: FileText, color: '#EF4444' },
            { label: 'Created', value: new Date(load.created_at).toLocaleDateString(), icon: Calendar, color: '#F59E0B' },
            { label: 'Driver', value: load.driver_name || 'Unassigned', icon: User, color: load.driver_name ? '#10B981' : '#EF4444' },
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
            <FileText size={14} color="#F59E0B" />
            <View style={{ flex: 1 }}>
              <Text style={s.instructionLabel}>Driver Instructions</Text>
              <Text style={s.instructionText}>{load.driver_instructions}</Text>
            </View>
          </View>
        )}

        {load.special_requirements && (
          <View style={s.instructionCard}>
            <FileText size={14} color="#EF4444" />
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
              <Plus size={14} color="#fff" />
              <Text style={s.uploadBtnText}>{uploading ? 'Uploading...' : 'Upload'}</Text>
            </Pressable>
          </View>
          {documents.length === 0 ? (
            <Text style={s.noDocsText}>No documents yet. Upload rate confirmations, BOLs, or photos.</Text>
          ) : documents.map((doc) => (
            <View key={doc.id} style={s.docRow}>
              <FileText size={14} color="#a78bfa" />
              <View style={{ flex: 1 }}>
                <Text style={s.docName} numberOfLines={1}>{doc.file_name}</Text>
                <Text style={s.docMeta}>{(doc.file_size_bytes / 1024).toFixed(0)} KB · {new Date(doc.created_at).toLocaleDateString()}</Text>
              </View>
              <Pressable onPress={() => handleDeleteDoc(doc.id)} hitSlop={8}>
                <X size={16} color="#EF4444" />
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
            <Users size={18} color="#fff" />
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
                    {d.full_name.split(' ').map((w) => w[0]).join('').slice(0, 2)}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.driverName}>{d.full_name}</Text>
                  <Text style={s.driverPhone}>{d.phone || 'No phone'}</Text>
                </View>
                <ChevronRight size={16} color="#82828E" />
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#09090B' },
  errorText: { color: '#EF4444', textAlign: 'center', marginTop: 100, fontSize: 16 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 12 },
  headerTitle: { flex: 1, fontSize: 20, fontWeight: '800', color: '#FAFAFA', letterSpacing: -0.3 },
  scroll: { paddingHorizontal: 20, paddingBottom: 40 },

  hero: { alignItems: 'center', marginBottom: 20, paddingVertical: 8 },
  heroRate: { fontSize: 40, fontWeight: '800', color: '#10B981', letterSpacing: -1 },
  heroBroker: { fontSize: 16, fontWeight: '700', color: '#FAFAFA', marginTop: 4 },
  heroBrokerEmail: { fontSize: 13, color: '#94949F', marginTop: 2 },

  pipelineWrap: { marginBottom: 20 },
  pipeline: { flexDirection: 'row', alignItems: 'center' },
  pipeLabels: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  pipeLabel: { fontSize: 8, color: '#82828E', fontWeight: '600', letterSpacing: 0.3 },
  pipeLabelActive: { color: '#a78bfa' },

  routeCard: { backgroundColor: '#1E1E22', borderRadius: 16, padding: 16, borderWidth: 0.5, borderColor: '#27272A', marginBottom: 16 },
  routeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  routeDot: { width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  routeLabel: { fontSize: 10, fontWeight: '700', color: '#94949F', letterSpacing: 1 },
  routeAddr: { fontSize: 15, fontWeight: '600', color: '#FAFAFA', marginTop: 2 },
  routeDate: { fontSize: 12, color: '#82828E', marginTop: 2 },
  routeConnector: { marginLeft: 17, paddingVertical: 4 },
  routeLine: { width: 2, height: 20, backgroundColor: '#27272A', borderRadius: 1 },

  detailGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 16 },
  detailItem: { width: '47%' as unknown as number, backgroundColor: '#1E1E22', borderRadius: 14, padding: 14, borderWidth: 0.5, borderColor: '#27272A', flexGrow: 1 },
  detailIcon: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  detailLabel: { fontSize: 11, color: '#94949F', fontWeight: '600', letterSpacing: 0.3 },
  detailValue: { fontSize: 15, fontWeight: '700', color: '#FAFAFA', marginTop: 2 },

  instructionCard: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, backgroundColor: '#1E1E22', borderRadius: 14, padding: 14, borderWidth: 0.5, borderColor: '#27272A', marginBottom: 10 },
  instructionLabel: { fontSize: 12, fontWeight: '700', color: '#A1A1AA', marginBottom: 4 },
  instructionText: { fontSize: 14, color: '#E4E4E7', lineHeight: 20 },

  assignBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#7c3aed', borderRadius: 14, height: 52, marginTop: 8, marginBottom: 8 },
  assignBtnText: { fontSize: 16, fontWeight: '800', color: '#fff' },

  driverList: { gap: 6 },
  driverOption: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#1E1E22', borderRadius: 14, padding: 14, borderWidth: 0.5, borderColor: '#27272A' },
  driverAvatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(124,58,237,0.12)', alignItems: 'center', justifyContent: 'center' },
  driverInitials: { fontSize: 15, fontWeight: '800', color: '#a78bfa' },
  driverName: { fontSize: 15, fontWeight: '700', color: '#FAFAFA' },
  driverPhone: { fontSize: 12, color: '#82828E', marginTop: 1 },

  // Documents
  docsSection: { marginBottom: 16 },
  docsHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  docsTitle: { fontSize: 16, fontWeight: '800', color: '#FAFAFA', letterSpacing: -0.2 },
  uploadBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#7c3aed', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10 },
  uploadBtnText: { fontSize: 13, fontWeight: '700', color: '#fff' },
  noDocsText: { fontSize: 13, color: '#82828E', lineHeight: 18 },
  docRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#1E1E22', borderRadius: 12, padding: 12, borderWidth: 0.5, borderColor: '#27272A', marginBottom: 6 },
  docName: { fontSize: 14, fontWeight: '600', color: '#E4E4E7' },
  docMeta: { fontSize: 11, color: '#82828E', marginTop: 2 },

  // Trimble route intelligence
  routeIntelCard: { backgroundColor: '#1E1E22', borderRadius: 16, padding: 16, borderWidth: 0.5, borderColor: '#7c3aed30', marginBottom: 16 },
  routeIntelLoading: { fontSize: 13, color: '#94949F', marginTop: 8, textAlign: 'center' },
  routeIntelHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 14 },
  routeIntelIcon: { width: 32, height: 32, borderRadius: 10, backgroundColor: 'rgba(124,58,237,0.12)', alignItems: 'center', justifyContent: 'center' },
  routeIntelTitle: { fontSize: 15, fontWeight: '800', color: '#FAFAFA', flex: 1, letterSpacing: -0.2 },
  trimbleBadge: { backgroundColor: 'rgba(124,58,237,0.15)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  trimbleBadgeText: { fontSize: 10, fontWeight: '700', color: '#a78bfa', letterSpacing: 0.5 },
  routeIntelGrid: { flexDirection: 'row', gap: 8 },
  routeIntelItem: { flex: 1, backgroundColor: '#09090B', borderRadius: 12, padding: 12, alignItems: 'center', gap: 4 },
  routeIntelValue: { fontSize: 16, fontWeight: '800', color: '#FAFAFA', letterSpacing: -0.3 },
  routeIntelLabel: { fontSize: 10, fontWeight: '600', color: '#82828E', letterSpacing: 0.3 },
  routeIntelToll: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10, backgroundColor: 'rgba(245,158,11,0.08)', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  routeIntelTollText: { fontSize: 12, fontWeight: '600', color: '#F59E0B' },
  routeIntelFooter: { fontSize: 11, color: '#82828E', marginTop: 10, textAlign: 'center', fontWeight: '500' },
});
