import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  View, Text, StyleSheet, FlatList, RefreshControl, Pressable, TextInput,
  Modal, Alert, ActivityIndicator, ScrollView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Search, Plus, X, MapPin, DollarSign, Package } from 'lucide-react-native';
import LoadCard from '../../src/components/LoadCard';
import { ListSkeleton } from '../../src/components/LoadingSkeleton';
import ErrorRetry from '../../src/components/ErrorRetry';
import { getLoads, createLoad } from '../../src/services/operator';
import type { Load } from '../../src/types';

const FILTERS = ['all', 'booked', 'dispatched', 'in_transit', 'delivered'];

const EQUIPMENT_TYPES = [
  { value: 'dry_van', label: 'Dry Van' },
  { value: 'reefer', label: 'Reefer' },
  { value: 'flatbed', label: 'Flatbed' },
  { value: 'step_deck', label: 'Step Deck' },
  { value: 'power_only', label: 'Power Only' },
  { value: 'box_truck', label: 'Box Truck' },
  { value: 'hotshot', label: 'Hotshot' },
];

export default function LoadsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [loads, setLoads] = useState<Load[]>([]);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [error, setError] = useState(false);
  const [pickup, setPickup] = useState('');
  const [delivery, setDelivery] = useState('');
  const [rate, setRate] = useState('');
  const [commodity, setCommodity] = useState('');
  const [brokerName, setBrokerName] = useState('');
  const [equipment, setEquipment] = useState('');
  const [miles, setMiles] = useState('');
  const [weightLbs, setWeightLbs] = useState('');
  const [tempF, setTempF] = useState('');
  const [loadNumber, setLoadNumber] = useState('');
  const [pickupNumber, setPickupNumber] = useState('');
  const [deliveryNumber, setDeliveryNumber] = useState('');

  const ratePerMile = useMemo(() => {
    const r = parseFloat(rate); const m = parseInt(miles, 10);
    if (!r || !m || m <= 0) return null;
    return (r / m).toFixed(2);
  }, [rate, miles]);

  const fetchData = useCallback(async () => {
    try {
      setLoads(await getLoads(filter === 'all' ? undefined : filter));
      setError(false);
    } catch {
      if (initialLoading) setError(true);
    } finally { setInitialLoading(false); }
  }, [filter]);

  useEffect(() => { fetchData(); }, [fetchData]);
  const onRefresh = async () => { setRefreshing(true); await fetchData(); setRefreshing(false); };

  const filtered = useMemo(() => {
    if (!search) return loads;
    const s = search.toLowerCase();
    return loads.filter((l) =>
      l.pickup_location.toLowerCase().includes(s) || l.delivery_location.toLowerCase().includes(s) ||
      l.broker_name?.toLowerCase().includes(s) || l.load_number?.toLowerCase().includes(s) || l.driver_name?.toLowerCase().includes(s)
    );
  }, [loads, search]);

  const handleCreate = async () => {
    if (!pickup.trim() || !delivery.trim()) { Alert.alert('Error', 'Pickup and delivery locations are required.'); return; }
    if (rate) {
      const parsed = parseFloat(rate);
      if (isNaN(parsed) || parsed <= 0) { Alert.alert('Invalid Rate', 'Please enter a valid rate greater than 0.'); return; }
      if (parsed > 100000) { Alert.alert('Invalid Rate', 'Rate seems too high. Please check the amount.'); return; }
    }
    setCreating(true);
    try {
      await createLoad({
        pickup_location: pickup.trim(),
        delivery_location: delivery.trim(),
        rate: rate ? parseFloat(rate) : undefined,
        commodity: commodity.trim() || undefined,
        broker_name: brokerName.trim() || undefined,
        equipment_type: equipment || undefined,
        miles: miles ? parseInt(miles, 10) : undefined,
        weight_lbs: weightLbs ? parseInt(weightLbs, 10) : undefined,
        temperature_f: equipment === 'reefer' && tempF ? parseInt(tempF, 10) : undefined,
        load_number: loadNumber.trim() || undefined,
        pickup_number: pickupNumber.trim() || undefined,
        delivery_number: deliveryNumber.trim() || undefined,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setShowCreate(false);
      setPickup(''); setDelivery(''); setRate(''); setCommodity(''); setBrokerName('');
      setEquipment(''); setMiles(''); setWeightLbs(''); setTempF('');
      setLoadNumber(''); setPickupNumber(''); setDeliveryNumber('');
      fetchData();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || 'Failed to create load.';
      Alert.alert('Error', msg);
    } finally { setCreating(false); }
  };

  const renderLoad = useCallback(({ item }: { item: Load }) => (
    <LoadCard load={item} onPress={() => router.push(`/load/${item.id}`)} />
  ), []);

  const ListHeader = (
    <>
      <View style={s.header}>
        <View><Text style={s.title}>Loads</Text><Text style={s.subtitle}>{loads.length} total</Text></View>
        <Pressable style={({ pressed }) => [s.addBtn, pressed && { opacity: 0.8 }]} onPress={() => setShowCreate(true)}>
          <Plus size={20} color="#fff" />
        </Pressable>
      </View>
      <View style={s.searchWrap}>
        <Search size={16} color="#82828E" />
        <TextInput style={s.searchInput} placeholder="Search loads..." placeholderTextColor="#82828E" value={search} onChangeText={setSearch} />
        {search ? <Pressable onPress={() => setSearch('')}><X size={14} color="#82828E" /></Pressable> : null}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.filterScroll} contentContainerStyle={s.filterContent}>
        {FILTERS.map((f) => (
          <Pressable key={f} style={[s.filterChip, filter === f && s.filterActive]} onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); setFilter(f); }}>
            <Text style={[s.filterText, filter === f && s.filterTextActive]}>{f === 'all' ? 'All' : f.replace(/_/g, ' ')}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </>
  );

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      {initialLoading ? (
        <View style={{ paddingHorizontal: 20, paddingTop: 16 }}>{ListHeader}<ListSkeleton count={4} /></View>
      ) : error ? (
        <View style={{ paddingHorizontal: 20, paddingTop: 16 }}>{ListHeader}<ErrorRetry message="Could not load data." onRetry={fetchData} /></View>
      ) : (
        <FlatList
          data={filtered}
          renderItem={renderLoad}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={ListHeader}
          ListEmptyComponent={
            <View style={s.empty}><Package size={28} color="#27272A" /><Text style={s.emptyTitle}>No loads found</Text><Text style={s.emptyText}>Try adjusting your filters</Text></View>
          }
          contentContainerStyle={s.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#7c3aed" />}
          showsVerticalScrollIndicator={false}
          initialNumToRender={10}
          maxToRenderPerBatch={10}
          windowSize={5}
        />
      )}

      <Modal visible={showCreate} animationType="slide" transparent>
        <View style={s.modalOverlay}>
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Create Load</Text>
              <Pressable onPress={() => setShowCreate(false)} hitSlop={12}><X size={22} color="#FAFAFA" /></Pressable>
            </View>
            <ScrollView style={s.modalScroll}>
              <Text style={s.sectionTitle}>Route</Text>
              {[
                { label: 'Pickup Location *', icon: MapPin, color: '#10B981', value: pickup, set: setPickup, placeholder: 'Baltimore, MD' },
                { label: 'Delivery Location *', icon: MapPin, color: '#EF4444', value: delivery, set: setDelivery, placeholder: 'Columbus, OH' },
              ].map((f) => (
                <View key={f.label}>
                  <Text style={s.inputLabel}>{f.label}</Text>
                  <View style={s.inputRow}>
                    <f.icon size={14} color={f.color} />
                    <TextInput style={s.modalInput} placeholder={f.placeholder} placeholderTextColor="#82828E" value={f.value} onChangeText={f.set} />
                  </View>
                </View>
              ))}

              <Text style={s.sectionTitle}>Equipment &amp; Freight</Text>
              <Text style={s.inputLabel}>Equipment</Text>
              <View style={s.chipRow}>
                {EQUIPMENT_TYPES.map((t) => (
                  <Pressable
                    key={t.value}
                    accessibilityRole="button"
                    accessibilityState={{ selected: equipment === t.value }}
                    style={[s.chip, equipment === t.value && s.chipActive]}
                    onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); setEquipment(equipment === t.value ? '' : t.value); }}
                  >
                    <Text style={[s.chipText, equipment === t.value && s.chipTextActive]}>{t.label}</Text>
                  </Pressable>
                ))}
              </View>
              {equipment === 'reefer' && (
                <>
                  <Text style={s.inputLabel}>Temp (°F)</Text>
                  <TextInput style={s.inputFull} placeholder="-10" placeholderTextColor="#82828E" value={tempF} onChangeText={setTempF} keyboardType="numbers-and-punctuation" />
                </>
              )}
              <View style={s.row2}>
                <View style={{ flex: 1 }}>
                  <Text style={s.inputLabel}>Commodity</Text>
                  <TextInput style={s.inputFull} placeholder="Dry goods" placeholderTextColor="#82828E" value={commodity} onChangeText={setCommodity} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.inputLabel}>Weight (lbs)</Text>
                  <TextInput style={s.inputFull} placeholder="42000" placeholderTextColor="#82828E" value={weightLbs} onChangeText={setWeightLbs} keyboardType="numeric" />
                </View>
              </View>

              <Text style={s.sectionTitle}>Rate</Text>
              <View style={s.row2}>
                <View style={{ flex: 1 }}>
                  <Text style={s.inputLabel}>Rate ($)</Text>
                  <View style={s.inputRow}>
                    <DollarSign size={14} color="#10B981" />
                    <TextInput style={s.modalInput} placeholder="2500" placeholderTextColor="#82828E" value={rate} onChangeText={setRate} keyboardType="numeric" />
                  </View>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.inputLabel}>Miles</Text>
                  <TextInput style={s.inputFull} placeholder="850" placeholderTextColor="#82828E" value={miles} onChangeText={setMiles} keyboardType="numeric" />
                </View>
              </View>
              {ratePerMile && (
                <View style={s.rpmBadge}><Text style={s.rpmText}>${ratePerMile}/mi</Text></View>
              )}

              <Text style={s.sectionTitle}>Broker &amp; References</Text>
              <Text style={s.inputLabel}>Broker</Text>
              <TextInput style={s.inputFull} placeholder="NFI Industries" placeholderTextColor="#82828E" value={brokerName} onChangeText={setBrokerName} />
              <Text style={s.inputLabel}>Load # (Broker Ref)</Text>
              <TextInput style={s.inputFull} placeholder="NFI-10042" placeholderTextColor="#82828E" value={loadNumber} onChangeText={setLoadNumber} autoCapitalize="characters" />
              <View style={s.row2}>
                <View style={{ flex: 1 }}>
                  <Text style={s.inputLabel}>PU #</Text>
                  <TextInput style={s.inputFull} placeholder="Pickup ref" placeholderTextColor="#82828E" value={pickupNumber} onChangeText={setPickupNumber} autoCapitalize="characters" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.inputLabel}>DEL #</Text>
                  <TextInput style={s.inputFull} placeholder="Delivery ref" placeholderTextColor="#82828E" value={deliveryNumber} onChangeText={setDeliveryNumber} autoCapitalize="characters" />
                </View>
              </View>
              <View style={{ height: 8 }} />
            </ScrollView>
            <Pressable style={({ pressed }) => [s.createBtn, (pressed || creating) && { opacity: 0.7 }]} onPress={handleCreate} disabled={creating}>
              {creating ? <ActivityIndicator color="#fff" /> : <Text style={s.createBtnText}>Create Load</Text>}
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#09090B' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, marginTop: 8, marginBottom: 16 },
  title: { fontSize: 28, fontWeight: '800', color: '#FAFAFA', letterSpacing: -0.5 },
  subtitle: { fontSize: 13, color: '#94949F', marginTop: 2 },
  addBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: '#7c3aed', alignItems: 'center', justifyContent: 'center' },
  searchWrap: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#1E1E22', borderRadius: 12, paddingHorizontal: 12, marginHorizontal: 20, borderWidth: 0.5, borderColor: '#27272A', gap: 8, marginBottom: 12 },
  searchInput: { flex: 1, paddingVertical: 12, fontSize: 15, color: '#FAFAFA' },
  filterScroll: { flexGrow: 0, marginBottom: 12, minHeight: 52 },
  filterContent: { paddingHorizontal: 20, paddingRight: 40, gap: 8, alignItems: 'center' },
  filterChip: { paddingHorizontal: 18, paddingVertical: 12, borderRadius: 12, backgroundColor: '#1E1E22', borderWidth: 0.5, borderColor: '#27272A' },
  filterActive: { backgroundColor: '#7c3aed', borderColor: '#7c3aed' },
  filterText: { fontSize: 13, fontWeight: '600', color: '#A1A1AA', textTransform: 'capitalize' },
  filterTextActive: { color: '#fff' },
  list: { paddingHorizontal: 20, paddingBottom: 120 },
  empty: { alignItems: 'center', paddingVertical: 60, gap: 6 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: '#FAFAFA' },
  emptyText: { fontSize: 13, color: '#82828E' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.8)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: '#18181B', borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '85%', paddingBottom: 40 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 20, borderBottomWidth: 0.5, borderBottomColor: '#27272A' },
  modalTitle: { fontSize: 20, fontWeight: '800', color: '#FAFAFA' },
  modalScroll: { padding: 20 },
  inputLabel: { fontSize: 12, fontWeight: '700', color: '#94949F', marginBottom: 6, marginTop: 14, letterSpacing: 0.3 },
  sectionTitle: { fontSize: 11, fontWeight: '800', color: '#a78bfa', letterSpacing: 1.2, textTransform: 'uppercase', marginTop: 18, borderBottomWidth: 0.5, borderBottomColor: '#27272A', paddingBottom: 6 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10, backgroundColor: '#1E1E22', borderWidth: 0.5, borderColor: '#27272A' },
  chipActive: { backgroundColor: '#7c3aed', borderColor: '#7c3aed' },
  chipText: { fontSize: 13, fontWeight: '600', color: '#A1A1AA' },
  chipTextActive: { color: '#fff' },
  row2: { flexDirection: 'row', gap: 10 },
  rpmBadge: { alignSelf: 'flex-start', backgroundColor: 'rgba(16,185,129,0.12)', borderWidth: 0.5, borderColor: 'rgba(16,185,129,0.3)', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5, marginTop: 10 },
  rpmText: { fontSize: 13, fontWeight: '800', color: '#10B981', fontVariant: ['tabular-nums'] },
  inputRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#1E1E22', borderRadius: 12, paddingHorizontal: 12, borderWidth: 0.5, borderColor: '#27272A', gap: 8 },
  modalInput: { flex: 1, paddingVertical: 13, fontSize: 15, color: '#FAFAFA' },
  inputFull: { backgroundColor: '#1E1E22', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13, fontSize: 15, color: '#FAFAFA', borderWidth: 0.5, borderColor: '#27272A' },
  createBtn: { backgroundColor: '#7c3aed', borderRadius: 14, height: 52, marginHorizontal: 20, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  createBtnText: { fontSize: 17, fontWeight: '800', color: '#fff' },
});
