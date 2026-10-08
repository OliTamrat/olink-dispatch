import { toast } from '../../src/components/Toast';
import { colors, fonts } from '../../src/constants/theme';
import { useTranslation } from 'react-i18next';
import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { View, StyleSheet, FlatList, RefreshControl, Pressable, TextInput, Modal, ActivityIndicator, ScrollView, KeyboardAvoidingView, Platform } from 'react-native';
import Text from '../../src/components/AppText';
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
  const { t } = useTranslation();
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
    if (!pickup.trim() || !delivery.trim()) { toast.error(t('loads.validation.locationsRequired')); return; }
    if (rate) {
      const parsed = parseFloat(rate);
      if (isNaN(parsed) || parsed <= 0) { toast.error(t('loads.validation.invalidRate')); return; }
      if (parsed > 100000) { toast.error(t('loads.validation.rateTooHigh')); return; }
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
      toast.success(t('loads.created'));
      setShowCreate(false);
      setPickup(''); setDelivery(''); setRate(''); setCommodity(''); setBrokerName('');
      setEquipment(''); setMiles(''); setWeightLbs(''); setTempF('');
      setLoadNumber(''); setPickupNumber(''); setDeliveryNumber('');
      fetchData();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || t('loads.validation.createFailed');
      toast.error(msg);
    } finally { setCreating(false); }
  };

  const renderLoad = useCallback(({ item, index }: { item: Load; index: number }) => (
    <LoadCard
      load={item}
      first={index === 0}
      last={index === filtered.length - 1}
      onPress={() => router.push(`/load/${item.id}`)}
    />
  ), [filtered.length]);

  const ListHeader = (
    <>
      <View style={s.header}>
        <View><Text style={s.title}>{t('loads.title')}</Text><Text style={s.subtitle}>{t('loads.total', { count: loads.length })}</Text></View>
        <Pressable style={({ pressed }) => [s.addBtn, pressed && { opacity: 0.8 }]} onPress={() => setShowCreate(true)}>
          <Plus size={20} color={colors.white} />
        </Pressable>
      </View>
      <View style={s.searchWrap}>
        <Search size={16} color={colors.textTertiary} />
        <TextInput style={s.searchInput} placeholder={t('loads.searchPlaceholder')} placeholderTextColor={colors.textTertiary} value={search} onChangeText={setSearch} />
        {search ? <Pressable onPress={() => setSearch('')}><X size={14} color={colors.textTertiary} /></Pressable> : null}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.filterScroll} contentContainerStyle={s.filterContent}>
        {FILTERS.map((f) => (
          <Pressable key={f} style={[s.filterChip, filter === f && s.filterActive]} onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); setFilter(f); }}>
            <Text style={[s.filterText, filter === f && s.filterTextActive]}>{t(`loads.filters.${f}`)}</Text>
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
            <View style={s.empty}><Package size={28} color={colors.border} /><Text style={s.emptyTitle}>{t('loads.empty')}</Text><Text style={s.emptyText}>{t('loads.emptyHint')}</Text></View>
          }
          contentContainerStyle={s.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brandLight} />}
          showsVerticalScrollIndicator={false}
          initialNumToRender={10}
          maxToRenderPerBatch={10}
          windowSize={5}
        />
      )}

      <Modal visible={showCreate} animationType="slide" transparent>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={s.modalOverlay}
        >
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>{t('loads.createLoad')}</Text>
              <Pressable onPress={() => setShowCreate(false)} hitSlop={12}><X size={22} color={colors.textPrimary} /></Pressable>
            </View>
            <ScrollView style={s.modalScroll}>
              <Text style={s.sectionTitle}>{t('loads.sections.route')}</Text>
              {[
                { label: t('loads.fields.pickup'), icon: MapPin, color: colors.success, value: pickup, set: setPickup, placeholder: 'Baltimore, MD' },
                { label: t('loads.fields.delivery'), icon: MapPin, color: colors.error, value: delivery, set: setDelivery, placeholder: 'Columbus, OH' },
              ].map((f) => (
                <View key={f.label}>
                  <Text style={s.inputLabel}>{f.label}</Text>
                  <View style={s.inputRow}>
                    <f.icon size={14} color={f.color} />
                    <TextInput style={s.modalInput} placeholder={f.placeholder} placeholderTextColor={colors.textTertiary} value={f.value} onChangeText={f.set} />
                  </View>
                </View>
              ))}

              <Text style={s.sectionTitle}>{t('loads.sections.equipment')}</Text>
              <Text style={s.inputLabel}>{t('loads.fields.equipment')}</Text>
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
                  <Text style={s.inputLabel}>{t('loads.fields.temp')}</Text>
                  <TextInput style={s.inputFull} placeholder="-10" placeholderTextColor={colors.textTertiary} value={tempF} onChangeText={setTempF} keyboardType="numbers-and-punctuation" />
                </>
              )}
              <View style={s.row2}>
                <View style={{ flex: 1 }}>
                  <Text style={s.inputLabel}>{t('loads.fields.commodity')}</Text>
                  <TextInput style={s.inputFull} placeholder="Dry goods" placeholderTextColor={colors.textTertiary} value={commodity} onChangeText={setCommodity} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.inputLabel}>{t('loads.fields.weight')}</Text>
                  <TextInput style={s.inputFull} placeholder="42000" placeholderTextColor={colors.textTertiary} value={weightLbs} onChangeText={setWeightLbs} keyboardType="numeric" />
                </View>
              </View>

              <Text style={s.sectionTitle}>{t('loads.sections.rate')}</Text>
              <View style={s.row2}>
                <View style={{ flex: 1 }}>
                  <Text style={s.inputLabel}>{t('loads.fields.rate')}</Text>
                  <View style={s.inputRow}>
                    <DollarSign size={14} color={colors.success} />
                    <TextInput style={s.modalInput} placeholder="2500" placeholderTextColor={colors.textTertiary} value={rate} onChangeText={setRate} keyboardType="numeric" />
                  </View>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.inputLabel}>{t('loads.fields.miles')}</Text>
                  <TextInput style={s.inputFull} placeholder="850" placeholderTextColor={colors.textTertiary} value={miles} onChangeText={setMiles} keyboardType="numeric" />
                </View>
              </View>
              {ratePerMile && (
                <View style={s.rpmBadge}><Text style={s.rpmText}>${ratePerMile}/mi</Text></View>
              )}

              <Text style={s.sectionTitle}>{t('loads.sections.references')}</Text>
              <Text style={s.inputLabel}>{t('loads.fields.broker')}</Text>
              <TextInput style={s.inputFull} placeholder="NFI Industries" placeholderTextColor={colors.textTertiary} value={brokerName} onChangeText={setBrokerName} />
              <Text style={s.inputLabel}>{t('loads.fields.loadNumber')}</Text>
              <TextInput style={s.inputFull} placeholder="NFI-10042" placeholderTextColor={colors.textTertiary} value={loadNumber} onChangeText={setLoadNumber} autoCapitalize="characters" />
              <View style={s.row2}>
                <View style={{ flex: 1 }}>
                  <Text style={s.inputLabel}>{t('loads.fields.puNumber')}</Text>
                  <TextInput style={s.inputFull} placeholder="Pickup ref" placeholderTextColor={colors.textTertiary} value={pickupNumber} onChangeText={setPickupNumber} autoCapitalize="characters" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.inputLabel}>{t('loads.fields.delNumber')}</Text>
                  <TextInput style={s.inputFull} placeholder="Delivery ref" placeholderTextColor={colors.textTertiary} value={deliveryNumber} onChangeText={setDeliveryNumber} autoCapitalize="characters" />
                </View>
              </View>
              <View style={{ height: 8 }} />
            </ScrollView>
            <Pressable style={({ pressed }) => [s.createBtn, (pressed || creating) && { opacity: 0.7 }]} onPress={handleCreate} disabled={creating}>
              {creating ? <ActivityIndicator color={colors.white} /> : <Text style={s.createBtnText}>{t('loads.createLoad')}</Text>}
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, marginTop: 8, marginBottom: 16 },
  title: { fontSize: 28, fontFamily: fonts.display, color: colors.textPrimary, letterSpacing: -0.2 },
  subtitle: { fontSize: 13, color: colors.textMuted, marginTop: 2 },
  addBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center' },
  searchWrap: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderRadius: 12, paddingHorizontal: 12, marginHorizontal: 20, borderWidth: 0.5, borderColor: colors.border, gap: 8, marginBottom: 12 },
  searchInput: { flex: 1, paddingVertical: 12, fontSize: 15, color: colors.textPrimary },
  filterScroll: { flexGrow: 0, marginBottom: 12, minHeight: 52 },
  filterContent: { paddingHorizontal: 20, paddingRight: 40, gap: 8, alignItems: 'center' },
  filterChip: { paddingHorizontal: 18, paddingVertical: 12, borderRadius: 12, backgroundColor: colors.card, borderWidth: 0.5, borderColor: colors.border },
  filterActive: { backgroundColor: colors.brand, borderColor: colors.brand },
  filterText: { fontSize: 13, fontWeight: '600', color: colors.textSecondary, textTransform: 'capitalize' },
  filterTextActive: { color: colors.white },
  list: { paddingHorizontal: 20, paddingBottom: 120 },
  empty: { alignItems: 'center', paddingVertical: 60, gap: 6 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  emptyText: { fontSize: 13, color: colors.textTertiary },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.8)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '85%', paddingBottom: 40 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 20, borderBottomWidth: 0.5, borderBottomColor: colors.border },
  modalTitle: { fontSize: 20, fontWeight: '800', color: colors.textPrimary },
  modalScroll: { padding: 20 },
  inputLabel: { fontSize: 12, fontWeight: '700', color: colors.textMuted, marginBottom: 6, marginTop: 14, letterSpacing: 0.3 },
  sectionTitle: { fontSize: 11, fontWeight: '800', color: colors.brandLight, letterSpacing: 1.2, textTransform: 'uppercase', marginTop: 18, borderBottomWidth: 0.5, borderBottomColor: colors.border, paddingBottom: 6 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10, backgroundColor: colors.card, borderWidth: 0.5, borderColor: colors.border },
  chipActive: { backgroundColor: colors.brand, borderColor: colors.brand },
  chipText: { fontSize: 13, fontWeight: '600', color: colors.textSecondary },
  chipTextActive: { color: colors.white },
  row2: { flexDirection: 'row', gap: 10 },
  rpmBadge: { alignSelf: 'flex-start', backgroundColor: 'rgba(16,185,129,0.12)', borderWidth: 0.5, borderColor: 'rgba(16,185,129,0.3)', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5, marginTop: 10 },
  rpmText: { fontSize: 13, fontWeight: '800', color: colors.success, fontVariant: ['tabular-nums'] },
  inputRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderRadius: 12, paddingHorizontal: 12, borderWidth: 0.5, borderColor: colors.border, gap: 8 },
  modalInput: { flex: 1, paddingVertical: 13, fontSize: 15, color: colors.textPrimary },
  inputFull: { backgroundColor: colors.card, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13, fontSize: 15, color: colors.textPrimary, borderWidth: 0.5, borderColor: colors.border },
  createBtn: { backgroundColor: colors.brand, borderRadius: 14, height: 52, marginHorizontal: 20, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  createBtnText: { fontSize: 17, fontWeight: '800', color: colors.white },
});
