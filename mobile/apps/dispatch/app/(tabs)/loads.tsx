import { toast } from '../../src/components/Toast';
import { colors } from '../../src/constants/theme';
import { useTranslation } from 'react-i18next';
import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { View, StyleSheet, FlatList, RefreshControl, Pressable, TextInput } from 'react-native';
import Text from '../../src/components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Search, Plus, X, Package } from 'lucide-react-native';
import { Screen, PageHeader, IconButton, Chips, EmptyState, Sheet, FormSection, Field, Button, GUTTER } from '../../src/components/ui';
import { money } from '../../src/lib/format';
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
  const params = useLocalSearchParams<{ create?: string }>();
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
  // Home's "Create a load" opens this screen with the form already up.
  useEffect(() => { if (params.create) { setShowCreate(true); router.setParams({ create: undefined }); } }, [params.create]);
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

  const delivered = loads.filter((l) => l.status === 'delivered').length;
  const ListHeader = (
    <View style={{ paddingTop: insets.top + 8 }}>
      <PageHeader
        title={t('loads.title')}
        subtitle={`${t('loads.total', { count: loads.length })}${delivered ? ` · ${delivered} delivered` : ''}`}
        right={<IconButton icon={Plus} label={t('loads.createLoad')} onPress={() => setShowCreate(true)} />}
      />
      <View style={s.search}>
        <Search size={16} color={colors.textTertiary} />
        <TextInput
          style={s.searchInput}
          placeholder={t('loads.searchPlaceholder')}
          placeholderTextColor={colors.textTertiary}
          value={search}
          onChangeText={setSearch}
          accessibilityLabel={t('loads.searchPlaceholder')}
        />
        {search ? <Pressable accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={8} onPress={() => setSearch('')}><X size={14} color={colors.textTertiary} /></Pressable> : null}
      </View>
      <View style={{ marginBottom: 14 }}>
        <Chips options={FILTERS.map((f) => ({ key: f, label: t(`loads.filters.${f}`) }))} value={filter} onChange={setFilter} />
      </View>
    </View>
  );

  return (
    <Screen>
      {initialLoading ? (
        <View style={{ paddingHorizontal: GUTTER }}>{ListHeader}<ListSkeleton count={4} /></View>
      ) : error ? (
        <View style={{ paddingHorizontal: GUTTER }}>{ListHeader}<ErrorRetry message="Could not load your loads." onRetry={fetchData} /></View>
      ) : (
        <FlatList
          data={filtered}
          renderItem={renderLoad}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={ListHeader}
          ListEmptyComponent={<EmptyState icon={Package} title={t('loads.empty')} body={t('loads.emptyHint')} />}
          contentContainerStyle={{ paddingHorizontal: GUTTER, paddingBottom: 120 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
          showsVerticalScrollIndicator={false}
          initialNumToRender={12}
          maxToRenderPerBatch={12}
          windowSize={5}
        />
      )}

      <Sheet
        visible={showCreate}
        eyebrow="New load"
        title={t('loads.createLoad')}
        onClose={() => setShowCreate(false)}
        footer={<Button size="lg" label={t('loads.createLoad')} loading={creating} onPress={handleCreate} />}
      >
        <FormSection title={t('loads.sections.route')} />
        <Field label={t('loads.fields.pickup')} placeholder="Baltimore, MD" value={pickup} onChangeText={setPickup} />
        <Field label={t('loads.fields.delivery')} placeholder="Columbus, OH" value={delivery} onChangeText={setDelivery} />

        <FormSection title={t('loads.sections.equipment')} />
        <Text style={s.fieldLabel}>{t('loads.fields.equipment')}</Text>
        <View style={s.chipWrap}>
          {EQUIPMENT_TYPES.map((e) => {
            const on = equipment === e.value;
            return (
              <Pressable
                key={e.value}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                style={[s.chip, on && s.chipOn]}
                onPress={() => { Haptics.selectionAsync(); setEquipment(on ? '' : e.value); }}
              >
                <Text style={[s.chipText, on && s.chipTextOn]}>{e.label}</Text>
              </Pressable>
            );
          })}
        </View>
        {equipment === 'reefer' ? (
          <Field label={t('loads.fields.temp')} placeholder="-10" value={tempF} onChangeText={setTempF} keyboardType="numbers-and-punctuation" />
        ) : null}
        <View style={s.two}>
          <Field style={{ flex: 1 }} label={t('loads.fields.commodity')} placeholder="Dry goods" value={commodity} onChangeText={setCommodity} />
          <Field style={{ flex: 1 }} label={t('loads.fields.weight')} placeholder="42000" value={weightLbs} onChangeText={setWeightLbs} keyboardType="numeric" />
        </View>

        <FormSection title={t('loads.sections.rate')} />
        <View style={s.two}>
          <Field style={{ flex: 1 }} label={t('loads.fields.rate')} prefix="$" placeholder="2500" value={rate} onChangeText={setRate} keyboardType="numeric" />
          <Field style={{ flex: 1 }} label={t('loads.fields.miles')} placeholder="850" value={miles} onChangeText={setMiles} keyboardType="numeric" />
        </View>
        {ratePerMile ? <Text style={s.rpm}>{money(Number(ratePerMile), { cents: true })} per mile</Text> : null}

        <FormSection title={t('loads.sections.references')} />
        <Field label={t('loads.fields.broker')} placeholder="NFI Industries" value={brokerName} onChangeText={setBrokerName} />
        <Field label={t('loads.fields.loadNumber')} placeholder="NFI-10042" value={loadNumber} onChangeText={setLoadNumber} autoCapitalize="characters" />
        <View style={s.two}>
          <Field style={{ flex: 1 }} label={t('loads.fields.puNumber')} placeholder="Pickup ref" value={pickupNumber} onChangeText={setPickupNumber} autoCapitalize="characters" />
          <Field style={{ flex: 1 }} label={t('loads.fields.delNumber')} placeholder="Delivery ref" value={deliveryNumber} onChangeText={setDeliveryNumber} autoCapitalize="characters" />
        </View>
      </Sheet>
    </Screen>
  );
}

const s = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.panel, borderRadius: 12, borderWidth: 0.5, borderColor: colors.border, paddingHorizontal: 12, marginBottom: 12 },
  searchInput: { flex: 1, paddingVertical: 11, fontSize: 15, color: colors.textPrimary },
  fieldLabel: { fontSize: 12.5, color: colors.textMuted, marginTop: 12, marginBottom: 6 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 999, borderWidth: 0.5, borderColor: colors.border },
  chipOn: { backgroundColor: colors.accentSoft, borderColor: colors.accentLine },
  chipText: { fontSize: 13, color: colors.textMuted, fontWeight: '500' },
  chipTextOn: { color: colors.accent },
  two: { flexDirection: 'row', gap: 10 },
  rpm: { marginTop: 8, fontSize: 13, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
});
