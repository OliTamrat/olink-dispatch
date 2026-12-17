import { toast } from '../../src/components/Toast';
import { colors } from '../../src/constants/theme';
import { useTranslation } from 'react-i18next';
import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { View, StyleSheet, ScrollView, RefreshControl, Pressable } from 'react-native';
import Text from '../../src/components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Plus, Package, SearchX } from 'lucide-react-native';
import { Screen, PageHeader, IconButton, Segmented, Sheet, FormSection, Field, Button, Panel, Notice, GUTTER, TAB_SCREEN_BOTTOM } from '../../src/components/ui';
import { Toolbar, GroupHeader, EmptyState, ErrorRetry, ListSkeleton, optionsFrom, matches, inWindow } from '../../src/components/ListKit';
import Insights from '../../src/components/LoadsInsights';
import BriefCard from '../../src/components/BriefCard';
import { money } from '../../src/lib/format';
import LoadCard, { isOnRoad, laneOf, ratePerMile } from '../../src/components/LoadCard';
import { statusColor } from '../../src/components/StatusBadge';
import useLivePoll from '../../src/hooks/useLivePoll';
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

/** The status chips: "road" stands for every on-the-road status. */
type Chip = 'all' | 'offered' | 'booked' | 'road' | 'delivered' | 'cancelled';
const chipOf = (l: Load): Chip => (isOnRoad(l.status) ? 'road' : (['offered', 'booked', 'delivered', 'cancelled'].includes(l.status) ? l.status as Chip : 'all'));
/** Groups, in the order a dispatcher reads them. */
type Group = 'road' | 'needs' | 'booked' | 'offered' | 'delivered' | 'cancelled';
const GROUPS: Group[] = ['road', 'needs', 'booked', 'offered', 'delivered', 'cancelled'];
const groupOf = (l: Load): Group | null => {
  if (isOnRoad(l.status)) return 'road';
  if (l.status === 'booked') return l.driver_id ? 'booked' : 'needs';
  if (l.status === 'offered' || l.status === 'delivered' || l.status === 'cancelled') return l.status;
  return null;
};
const NO_DRIVER = '__none';
/** In the "All" view, delivered and cancelled show this many before "Show all". */
const FOLD = 5;

const ts = (iso: string | null | undefined, fallback: number) => {
  const n = iso ? new Date(iso).getTime() : NaN;
  return Number.isNaN(n) ? fallback : n;
};

export default function LoadsScreen() {
  const { t, i18n } = useTranslation();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ create?: string }>();
  const [loads, setLoads] = useState<Load[]>([]);
  const [period, setPeriod] = useState<'today' | 'week' | 'month'>('week');
  const [insights, setInsights] = useState<LoadsInsights | null>(null);
  const [brief, setBrief] = useState<Brief | null>(null);
  const [chip, setChip] = useState<Chip>('all');
  const [q, setQ] = useState('');
  const [driver, setDriver] = useState('');
  const [broker, setBroker] = useState('');
  const [lane, setLane] = useState('');
  const [when, setWhen] = useState('');
  const [sort, setSort] = useState('smart');
  const [refreshing, setRefreshing] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [error, setError] = useState(false);
  const [stale, setStale] = useState(false);
  const loaded = useRef(false);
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

  const ratePerMileForm = useMemo(() => {
    const r = parseFloat(rate); const m = parseInt(miles, 10);
    if (!r || !m || m <= 0) return null;
    return (r / m).toFixed(2);
  }, [rate, miles]);

  // A refresh that fails after a good load keeps the list and says it may be old.
  const fetchData = useCallback(async () => {
    try {
      setLoads(await getLoads());
      loaded.current = true;
      setError(false); setStale(false);
    } catch {
      if (!loaded.current) setError(true); else setStale(true);
    } finally { setInitialLoading(false); }
  }, []);
  useLivePoll(fetchData, 30000);

  // Figures come from the server per period; a failure just hides the card.
  useEffect(() => {
    let live = true;
    setInsights(null);
    setBrief(null);
    getLoadsInsights(period).then((d) => { if (live) setInsights(d); }).catch(() => {});
    getBrief(period, i18n.language).then((b) => { if (live) setBrief(b); }).catch(() => {});
    return () => { live = false; };
  }, [period, i18n.language]);

  // Command's "Create a load" opens this screen with the form already up.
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

  /* ── counts (all loads, so the chips and the header always agree) ── */
  const counts = useMemo(() => {
    const c: Record<Chip, number> = { all: loads.length, offered: 0, booked: 0, road: 0, delivered: 0, cancelled: 0 };
    for (const l of loads) { const k = chipOf(l); if (k !== 'all') c[k] += 1; }
    return c;
  }, [loads]);
  const needsDriver = useMemo(() => loads.filter((l) => l.status === 'booked' && !l.driver_id).length, [loads]);

  /* ── filter options from the loads themselves ── */
  const driverOptions = useMemo(() => {
    const o = optionsFrom(loads, (l) => l.driver_name, t('v5tabs.loads.allDrivers', 'All drivers'));
    return [o[0], { value: NO_DRIVER, label: t('loadsScreen.noDriver', 'No driver') }, ...o.slice(1)];
  }, [loads, t]);
  const brokerOptions = useMemo(() => optionsFrom(loads, (l) => l.broker_name, t('v5tabs.loads.allBrokers', 'All brokers')), [loads, t]);
  const laneOptions = useMemo(() => optionsFrom(loads, (l) => laneOf(l), t('v5tabs.loads.allLanes', 'All lanes')), [loads, t]);

  const shown = useMemo(() => loads.filter((l) =>
    (chip === 'all' || chipOf(l) === chip)
    && (!driver || (driver === NO_DRIVER ? !l.driver_id : l.driver_name === driver))
    && (!broker || l.broker_name === broker)
    && (!lane || laneOf(l) === lane)
    && inWindow(l.pickup_time, when)
    && matches(q, laneOf(l), l.pickup_location, l.delivery_location, l.broker_name, l.load_number, l.driver_name, l.commodity),
  ), [loads, chip, driver, broker, lane, when, q]);

  const grouped = useMemo(() => {
    const far = Number.MAX_SAFE_INTEGER;
    const cmp = (g: Group) => (a: Load, b: Load) => {
      switch (sort) {
        case 'pickupSoon': return ts(a.pickup_time, far) - ts(b.pickup_time, far);
        case 'pickupLate': return ts(b.pickup_time, 0) - ts(a.pickup_time, 0);
        case 'rate': return (b.rate ?? -1) - (a.rate ?? -1);
        case 'rpm': return (ratePerMile(b) ?? -1) - (ratePerMile(a) ?? -1);
        case 'newest': return ts(b.created_at, 0) - ts(a.created_at, 0);
        default:
          // Delivered newest first; cancelled newest first; the rest by pickup soonest.
          if (g === 'delivered') return ts(b.delivery_time || b.pickup_time, 0) - ts(a.delivery_time || a.pickup_time, 0);
          if (g === 'cancelled') return ts(b.created_at, 0) - ts(a.created_at, 0);
          return ts(a.pickup_time, far) - ts(b.pickup_time, far);
      }
    };
    return GROUPS
      .map((g) => ({ g, rows: shown.filter((l) => groupOf(l) === g).sort(cmp(g)) }))
      .filter((x) => x.rows.length);
  }, [shown, sort]);

  const label: Record<Group, string> = {
    road: t('loadsScreen.onRoad', 'On the road'),
    needs: t('loadsScreen.needsDriver', 'Needs a driver'),
    booked: t('loadsScreen.booked', 'Booked'),
    offered: t('v5tabs.loads.groupOffered', 'Offered'),
    delivered: t('loadsScreen.delivered', 'Delivered'),
    cancelled: t('v5tabs.loads.groupCancelled', 'Cancelled'),
  };
  const tone: Record<Group, string> = {
    road: colors.info, needs: colors.warning, booked: statusColor('booked'),
    offered: statusColor('offered'), delivered: colors.success, cancelled: colors.textTertiary,
  };

  const clear = () => { setQ(''); setDriver(''); setBroker(''); setLane(''); setWhen(''); setChip('all'); };
  const narrowed = !!(q || driver || broker || lane || when || chip !== 'all');

  const chips = [
    { key: 'all', label: t('v5tabs.loads.chipAll', 'All'), count: counts.all },
    { key: 'offered', label: t('v5tabs.loads.chipOffered', 'Offered'), count: counts.offered },
    { key: 'booked', label: t('v5tabs.loads.chipBooked', 'Booked'), count: counts.booked },
    { key: 'road', label: t('v5tabs.loads.chipRoad', 'On the road'), count: counts.road },
    { key: 'delivered', label: t('v5tabs.loads.chipDelivered', 'Delivered'), count: counts.delivered },
    ...(counts.cancelled ? [{ key: 'cancelled', label: t('v5tabs.loads.chipCancelled', 'Cancelled'), count: counts.cancelled }] : []),
  ];

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: TAB_SCREEN_BOTTOM }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <PageHeader
          title={t('loads.title')}
          subtitle={initialLoading || error ? undefined : t('v5tabs.loads.subtitle', { n: counts.all, road: counts.road, needs: needsDriver, defaultValue: '{{n}} loads · {{road}} on the road · {{needs}} need a driver' })}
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

        <View style={{ marginTop: 22 }}>
          <Toolbar
            search={{ value: q, onChange: setQ, placeholder: t('loadsScreen.search', 'Search city, load # or driver') }}
            chips={{ items: chips, value: chip, onChange: (k) => setChip(k as Chip) }}
            filters={[
              { key: 'driver', label: t('v5tabs.loads.driver', 'Driver'), value: driver, onChange: setDriver, options: driverOptions },
              { key: 'broker', label: t('v5tabs.loads.broker', 'Broker'), value: broker, onChange: setBroker, options: brokerOptions },
              { key: 'lane', label: t('v5tabs.loads.lane', 'Lane'), value: lane, onChange: setLane, options: laneOptions },
              {
                key: 'when', label: t('v5tabs.loads.pickupDate', 'Pickup date'), value: when, onChange: setWhen, options: [
                  { value: '', label: t('v5tabs.loads.anyDate', 'Any date') },
                  { value: 'today', label: t('v5tabs.loads.today', 'Today') },
                  { value: 'next7', label: t('v5tabs.loads.next7', 'Next 7 days') },
                  { value: 'past7', label: t('v5tabs.loads.past7', 'Last 7 days') },
                  { value: 'past30', label: t('v5tabs.loads.past30', 'Last 30 days') },
                ],
              },
            ]}
            sort={{
              value: sort, onChange: setSort, options: [
                { value: 'smart', label: t('v5tabs.loads.sortSmart', 'By status (on the road first)') },
                { value: 'pickupSoon', label: t('v5tabs.loads.sortPickupSoon', 'Pickup, soonest first') },
                { value: 'pickupLate', label: t('v5tabs.loads.sortPickupLate', 'Pickup, latest first') },
                { value: 'rate', label: t('v5tabs.loads.sortRate', 'Rate, highest first') },
                { value: 'rpm', label: t('v5tabs.loads.sortRpm', 'Rate per mile, highest first') },
                { value: 'newest', label: t('v5tabs.loads.sortNewest', 'Newest added') },
              ],
            }}
            onClear={narrowed ? clear : undefined}
            shown={initialLoading || error ? undefined : shown.length}
            total={initialLoading || error ? undefined : counts.all}
          />
        </View>
        {stale ? <Notice>{t('common.staleList', 'Can’t reach the server. Showing the last list.')}</Notice> : null}

        {initialLoading ? <ListSkeleton count={4} />
          : error ? <ErrorRetry message={t('loadsScreen.loadFailed', 'Could not load your loads.')} onRetry={fetchData} />
          : loads.length === 0 ? (
            <EmptyState icon={Package} title={t('loads.empty')} body={t('loads.emptyHint')} />
          ) : shown.length === 0 ? (
            <EmptyState
              icon={SearchX}
              title={t('loadsScreen.noMatch', 'No loads match')}
              body={t('loadsScreen.noMatchBody', 'Try a city, a load number or a driver’s name.')}
              action={<Button label={t('list.clearFilters', 'Clear filters')} variant="secondary" onPress={clear} style={{ marginTop: 12, paddingHorizontal: 22 }} />}
            />
          ) : (
            grouped.map(({ g, rows }) => {
              const folded = chip === 'all' && (g === 'delivered' || g === 'cancelled') && rows.length > FOLD;
              const list = folded ? rows.slice(0, FOLD) : rows;
              return (
                <View key={g}>
                  <GroupHeader label={label[g]} count={rows.length} color={tone[g]} />
                  <Panel>
                    {list.map((item) => (
                      <LoadCard key={item.id} load={item} inPanel showStatus={g === 'road'} onPress={() => router.push(`/load/${item.id}`)} />
                    ))}
                  </Panel>
                  {folded ? (
                    <Pressable
                      accessibilityRole="button"
                      hitSlop={6}
                      onPress={() => { Haptics.selectionAsync(); setChip(g as Chip); }}
                      style={({ pressed }) => [s.more, pressed && { opacity: 0.7 }]}
                    >
                      <Text style={s.moreText}>{t('v5tabs.loads.showAll', { n: rows.length, what: label[g].toLowerCase(), defaultValue: 'Show all {{n}} {{what}}' })}</Text>
                    </Pressable>
                  ) : null}
                </View>
              );
            })
          )}
      </ScrollView>

      <Sheet
        visible={showCreate}
        eyebrow={t('v5tabs.loads.newLoad', 'New load')}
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
          <Field style={{ flex: 1 }} label={t('loads.fields.commodity')} placeholder={t('placeholders.commodity')} value={commodity} onChangeText={setCommodity} />
          <Field style={{ flex: 1 }} label={t('loads.fields.weight')} placeholder="42000" value={weightLbs} onChangeText={setWeightLbs} keyboardType="numeric" />
        </View>

        <FormSection title={t('loads.sections.rate')} />
        <View style={s.two}>
          <Field style={{ flex: 1 }} label={t('loads.fields.rate')} prefix="$" placeholder="2500" value={rate} onChangeText={setRate} keyboardType="numeric" />
          <Field style={{ flex: 1 }} label={t('loads.fields.miles')} placeholder="850" value={miles} onChangeText={setMiles} keyboardType="numeric" />
        </View>
        {ratePerMileForm ? <Text style={s.rpm}>{t('v5tabs.loads.perMileForm', { v: money(Number(ratePerMileForm), { cents: true }), defaultValue: '{{v}} per mile' })}</Text> : null}

        <FormSection title={t('loads.sections.references')} />
        <Field label={t('loads.fields.broker')} placeholder="NFI Industries" value={brokerName} onChangeText={setBrokerName} />
        <Field label={t('loads.fields.loadNumber')} placeholder="NFI-10042" value={loadNumber} onChangeText={setLoadNumber} autoCapitalize="characters" />
        <View style={s.two}>
          <Field style={{ flex: 1 }} label={t('loads.fields.puNumber')} placeholder={t('placeholders.pickupRef')} value={pickupNumber} onChangeText={setPickupNumber} autoCapitalize="characters" />
          <Field style={{ flex: 1 }} label={t('loads.fields.delNumber')} placeholder={t('placeholders.deliveryRef')} value={deliveryNumber} onChangeText={setDeliveryNumber} autoCapitalize="characters" />
        </View>
      </Sheet>
    </Screen>
  );
}

const s = StyleSheet.create({
  more: { alignSelf: 'center', paddingVertical: 12, paddingHorizontal: 16 },
  moreText: { fontSize: 15, fontWeight: '600', color: colors.accent },
  fieldLabel: { fontSize: 13.5, color: colors.textMuted, marginTop: 12, marginBottom: 6 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 999, borderWidth: 0.5, borderColor: colors.border },
  chipOn: { backgroundColor: colors.accentSoft, borderColor: colors.accentLine },
  chipText: { fontSize: 14, color: colors.textMuted, fontWeight: '500' },
  chipTextOn: { color: colors.accent },
  two: { flexDirection: 'row', gap: 10 },
  rpm: { marginTop: 8, fontSize: 14, color: colors.textSecondary, fontVariant: ['lining-nums'] },
});
