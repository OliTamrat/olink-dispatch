import { toast } from '../../src/components/Toast';
import { colors, fonts } from '../../src/constants/theme';
import { useTranslation } from 'react-i18next';
import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { View, StyleSheet, ScrollView, RefreshControl, Pressable, TextInput } from 'react-native';
import Text from '../../src/components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Search, Plus, X, Package, ChevronDown, ChevronUp } from 'lucide-react-native';
import { Screen, PageHeader, IconButton, Segmented, EmptyState, Sheet, FormSection, Field, Button, GUTTER } from '../../src/components/ui';
import Insights from '../../src/components/LoadsInsights';
import BriefCard from '../../src/components/BriefCard';
import { money } from '../../src/lib/format';
import LoadCard from '../../src/components/LoadCard';
import { ListSkeleton } from '../../src/components/LoadingSkeleton';
import ErrorRetry from '../../src/components/ErrorRetry';
import { getLoads, createLoad, getLoadsInsights, getBrief, type LoadsInsights, type Brief } from '../../src/services/operator';
import type { Load } from '../../src/types';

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
  const { t, i18n } = useTranslation();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ create?: string }>();
  const [loads, setLoads] = useState<Load[]>([]);
  const [period, setPeriod] = useState<'today' | 'week' | 'month'>('week');
  const [insights, setInsights] = useState<LoadsInsights | null>(null);
  const [brief, setBrief] = useState<Brief | null>(null);
  const [open, setOpen] = useState<'offered' | 'delivered' | null>(null);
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
      setLoads(await getLoads());
      setError(false);
    } catch {
      if (initialLoading) setError(true);
    } finally { setInitialLoading(false); }
  }, []);
  // Figures come from the server per period; a failure just hides the card.
  useEffect(() => {
    let live = true;
    setInsights(null);
    setBrief(null);
    getLoadsInsights(period).then((d) => { if (live) setInsights(d); }).catch(() => {});
    getBrief(period, i18n.language).then((b) => { if (live) setBrief(b); }).catch(() => {});
    return () => { live = false; };
  }, [period, i18n.language]);

  useEffect(() => { fetchData(); }, [fetchData]);
  // Home's "Create a load" opens this screen with the form already up.
  useEffect(() => { if (params.create) { setShowCreate(true); router.setParams({ create: undefined }); } }, [params.create]);
  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([
      fetchData(),
      getLoadsInsights(period).then(setInsights).catch(() => {}),
      getBrief(period, i18n.language, true).then(setBrief).catch(() => {}),
    ]);
    setRefreshing(false);
  };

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

  const groups = useMemo(() => {
    const byStatus = (st: string[]) => loads.filter((l) => st.includes(l.status));
    return {
      needsDriver: loads.filter((l) => l.status === 'booked' && !l.driver_id),
      booked: loads.filter((l) => l.status === 'booked' && l.driver_id),
      onRoad: byStatus(['dispatched', 'at_pickup', 'picked_up', 'in_transit', 'at_delivery']),
      offered: byStatus(['offered']),
      delivered: byStatus(['delivered']),
    };
  }, [loads]);

  const list = (items: Load[], showStatus = false) => (
    <View>
      {items.map((item, i) => (
        <LoadCard key={item.id} load={item} showStatus={showStatus} first={i === 0} last={i === items.length - 1} onPress={() => router.push(`/load/${item.id}`)} />
      ))}
    </View>
  );

  const section = (key: string, label: string, items: Load[], tone?: string) => items.length ? (
    <View key={key} style={{ marginTop: 22 }}>
      <Text style={[s.section, tone ? { color: tone } : null]}>{label} · {items.length}</Text>
      {list(items)}
    </View>
  ) : null;

  const fold = (key: 'offered' | 'delivered', label: string, items: Load[]) => items.length ? (
    <View key={key} style={{ marginTop: 14 }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open === key }} onPress={() => { Haptics.selectionAsync(); setOpen(open === key ? null : key); }} style={({ pressed }) => [s.fold, pressed && { opacity: 0.8 }]}>
        <Text style={s.foldText}>{label} · {items.length}</Text>
        {open === key ? <ChevronUp size={20} color={colors.textTertiary} /> : <ChevronDown size={20} color={colors.textTertiary} />}
      </Pressable>
      {open === key ? <View style={{ marginTop: 10 }}>{list(items)}</View> : null}
    </View>
  ) : null;

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: 120 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <PageHeader
          title={t('loads.title')}
          right={<IconButton icon={Plus} label={t('loads.createLoad')} onPress={() => setShowCreate(true)} />}
        />
        <Segmented
          value={period}
          onChange={setPeriod}
          options={[
            { key: 'today', label: t('loadsScreen.today', 'Today') },
            { key: 'week', label: t('loadsScreen.week', 'Week') },
            { key: 'month', label: t('loadsScreen.month', 'Month') },
          ]}
        />
        <BriefCard brief={brief} period={period} />
        <Insights data={insights} period={period} />

        <View style={[s.search, { marginTop: 22 }]}>
          <Search size={18} color={colors.textTertiary} />
          <TextInput
            style={s.searchInput}
            placeholder={t('loadsScreen.search', 'Search city, load # or driver')}
            placeholderTextColor={colors.textTertiary}
            value={search}
            onChangeText={setSearch}
            accessibilityLabel={t('loadsScreen.search', 'Search city, load # or driver')}
          />
          {search ? <Pressable accessibilityRole="button" accessibilityLabel={t('loadsScreen.clear', 'Clear search')} hitSlop={10} onPress={() => setSearch('')}><X size={18} color={colors.textTertiary} /></Pressable> : null}
        </View>

        {initialLoading ? <View style={{ marginTop: 16 }}><ListSkeleton count={4} /></View>
          : error ? <ErrorRetry message={t('loadsScreen.loadFailed', 'Could not load your loads.')} onRetry={fetchData} />
          : search ? (
            filtered.length ? <View style={{ marginTop: 16 }}>{list(filtered, true)}</View>
              : <EmptyState icon={Package} title={t('loadsScreen.noMatch', 'No loads match')} body={t('loadsScreen.noMatchBody', 'Try a city, a load number or a driver’s name.')} />
          ) : loads.length === 0 ? (
            <EmptyState icon={Package} title={t('loads.empty')} body={t('loads.emptyHint')} />
          ) : (
            <>
              {section('needs', t('loadsScreen.needsDriver', 'Needs a driver'), groups.needsDriver, colors.warning)}
              {section('road', t('loadsScreen.onRoad', 'On the road'), groups.onRoad)}
              {section('booked', t('loadsScreen.booked', 'Booked'), groups.booked)}
              <View style={{ height: 8 }} />
              {fold('offered', t('loadsScreen.offered', 'Offers not booked yet'), groups.offered)}
              {fold('delivered', t('loadsScreen.delivered', 'Delivered'), groups.delivered)}
            </>
          )}
      </ScrollView>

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
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.panel, borderRadius: 14, borderWidth: 0.5, borderColor: colors.border, paddingHorizontal: 14 },
  searchInput: { flex: 1, paddingVertical: 14, fontSize: 17, color: colors.textPrimary },
  section: { fontFamily: fonts.mono, fontSize: 13, letterSpacing: 1.5, textTransform: 'uppercase', color: colors.textMuted, marginBottom: 10, paddingHorizontal: 4 },
  fold: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 52, paddingHorizontal: 16, borderRadius: 14, borderWidth: 0.5, borderColor: colors.border, backgroundColor: colors.panel },
  foldText: { fontSize: 17, fontWeight: '600', color: colors.textPrimary },
  fieldLabel: { fontSize: 13.5, color: colors.textMuted, marginTop: 12, marginBottom: 6 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 999, borderWidth: 0.5, borderColor: colors.border },
  chipOn: { backgroundColor: colors.accentSoft, borderColor: colors.accentLine },
  chipText: { fontSize: 14, color: colors.textMuted, fontWeight: '500' },
  chipTextOn: { color: colors.accent },
  two: { flexDirection: 'row', gap: 10 },
  rpm: { marginTop: 8, fontSize: 14, color: colors.textSecondary, fontVariant: ['lining-nums'] },
});
