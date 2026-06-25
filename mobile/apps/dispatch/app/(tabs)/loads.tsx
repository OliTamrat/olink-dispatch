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
      await createLoad({ pickup_location: pickup.trim(), delivery_location: delivery.trim(), rate: rate ? parseFloat(rate) : undefined, commodity: commodity.trim() || undefined, broker_name: brokerName.trim() || undefined });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setShowCreate(false); setPickup(''); setDelivery(''); setRate(''); setCommodity(''); setBrokerName('');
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
        <Search size={16} color="#52525B" />
        <TextInput style={s.searchInput} placeholder="Search loads..." placeholderTextColor="#52525B" value={search} onChangeText={setSearch} />
        {search ? <Pressable onPress={() => setSearch('')}><X size={14} color="#52525B" /></Pressable> : null}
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
              {[
                { label: 'Pickup Location *', icon: MapPin, color: '#10B981', value: pickup, set: setPickup, placeholder: 'Baltimore, MD' },
                { label: 'Delivery Location *', icon: MapPin, color: '#EF4444', value: delivery, set: setDelivery, placeholder: 'Columbus, OH' },
                { label: 'Rate ($)', icon: DollarSign, color: '#10B981', value: rate, set: setRate, placeholder: '2500', keyboard: 'numeric' as const },
              ].map((f) => (
                <View key={f.label}>
                  <Text style={s.inputLabel}>{f.label}</Text>
                  <View style={s.inputRow}>
                    <f.icon size={14} color={f.color} />
                    <TextInput style={s.modalInput} placeholder={f.placeholder} placeholderTextColor="#52525B" value={f.value} onChangeText={f.set} keyboardType={f.keyboard} />
                  </View>
                </View>
              ))}
              <Text style={s.inputLabel}>Commodity</Text>
              <TextInput style={s.inputFull} placeholder="Dry goods" placeholderTextColor="#52525B" value={commodity} onChangeText={setCommodity} />
              <Text style={s.inputLabel}>Broker</Text>
              <TextInput style={s.inputFull} placeholder="NFI Industries" placeholderTextColor="#52525B" value={brokerName} onChangeText={setBrokerName} />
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
  subtitle: { fontSize: 13, color: '#71717A', marginTop: 2 },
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
  emptyText: { fontSize: 13, color: '#52525B' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.8)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: '#18181B', borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '85%', paddingBottom: 40 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 20, borderBottomWidth: 0.5, borderBottomColor: '#27272A' },
  modalTitle: { fontSize: 20, fontWeight: '800', color: '#FAFAFA' },
  modalScroll: { padding: 20 },
  inputLabel: { fontSize: 12, fontWeight: '700', color: '#71717A', marginBottom: 6, marginTop: 14, letterSpacing: 0.3 },
  inputRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#1E1E22', borderRadius: 12, paddingHorizontal: 12, borderWidth: 0.5, borderColor: '#27272A', gap: 8 },
  modalInput: { flex: 1, paddingVertical: 13, fontSize: 15, color: '#FAFAFA' },
  inputFull: { backgroundColor: '#1E1E22', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13, fontSize: 15, color: '#FAFAFA', borderWidth: 0.5, borderColor: '#27272A' },
  createBtn: { backgroundColor: '#7c3aed', borderRadius: 14, height: 52, marginHorizontal: 20, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  createBtnText: { fontSize: 17, fontWeight: '800', color: '#fff' },
});
