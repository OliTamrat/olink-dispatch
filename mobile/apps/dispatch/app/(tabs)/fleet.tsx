import { colors, fonts } from '../../src/constants/theme';
import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { View, StyleSheet, FlatList, RefreshControl, Pressable, Linking } from 'react-native';
import Text from '../../src/components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Users, TruckIcon, Navigation, AlertTriangle } from 'lucide-react-native';
import DriverCard from '../../src/components/DriverCard';
import { ListSkeleton } from '../../src/components/LoadingSkeleton';
import ErrorRetry from '../../src/components/ErrorRetry';
import { getDrivers, getTrucks, getFleetHos, type FleetHos } from '../../src/services/operator';
import type { Driver, Truck } from '../../src/types';

type Tab = 'drivers' | 'trucks';

function TruckCard({ truck }: { truck: Truck }) {
  return (
    <View style={s.truckCard}>
      <View style={s.truckRow}>
        <View style={s.truckIcon}><TruckIcon size={18} color={colors.brandLight} /></View>
        <View style={{ flex: 1 }}>
          <Text style={s.truckUnit}>Unit {truck.unit_number || '—'}</Text>
          <Text style={s.truckMeta}>{[truck.year, truck.make, truck.model].filter(Boolean).join(' ') || 'Unknown'}</Text>
        </View>
      </View>
      <View style={s.truckDetails}>
        {truck.vin && <View style={s.truckDetailRow}><Text style={s.truckLabel}>VIN</Text><Text style={s.truckValue}>{truck.vin}</Text></View>}
        {truck.plate && <View style={s.truckDetailRow}><Text style={s.truckLabel}>Plate</Text><Text style={s.truckValue}>{truck.plate} ({truck.plate_state})</Text></View>}
        {truck.trailer_type && <View style={s.truckDetailRow}><Text style={s.truckLabel}>Trailer</Text><Text style={s.truckValue}>{truck.trailer_type}</Text></View>}
        {truck.current_driver_name && (
          <View style={s.truckDetailRow}>
            <Text style={s.truckLabel}>Driver</Text>
            <View style={s.driverChip}><Users size={10} color={colors.brandLight} /><Text style={s.driverChipText}>{truck.current_driver_name}</Text></View>
          </View>
        )}
      </View>
    </View>
  );
}

const MemoTruckCard = React.memo(TruckCard);

export default function FleetScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('drivers');
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [trucks, setTrucks] = useState<Truck[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [error, setError] = useState(false);

  const fetchData = useCallback(async () => {
    try {
      const [d, t, h] = await Promise.all([getDrivers(), getTrucks(), getFleetHos().catch(() => [])]);
      setHos(h);
      setDrivers(d); setTrucks(t); setError(false);
    } catch {
      if (initialLoading) setError(true);
    } finally { setInitialLoading(false); }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);
  const onRefresh = async () => { setRefreshing(true); await fetchData(); setRefreshing(false); };

  const available = drivers.filter((d) => d.status === 'available' || !d.status).length;
  const onLoad = drivers.filter((d) => d.status === 'on_load').length;
  const withGPS = drivers.filter((d) => d.lat != null).length;

  // HOS by driver id. A dispatcher deciding who takes the next load needs to
  // know who legally can before anything else about them.
  const [hos, setHos] = useState<FleetHos[]>([]);
  const hosById = useMemo(
    () => Object.fromEntries(hos.map((h) => [h.driver_id, h])),
    [hos],
  );
  const outOfHours = useMemo(
    () => hos.filter((h) => h.severity === 'violation' || h.severity === 'critical'),
    [hos],
  );

  const renderDriver = useCallback(({ item }: { item: Driver }) => (
    <DriverCard driver={item}
      hos={hosById[item.id]}
      onPress={() => router.push(`/driver/${item.id}`)}
      onCall={item.phone ? () => Linking.openURL(`tel:${item.phone}`) : undefined} />
  ), [hosById]);

  const renderTruck = useCallback(({ item }: { item: Truck }) => (
    <MemoTruckCard truck={item} />
  ), []);

  const Header = (
    <>
      <View style={s.header}>
        <Text style={s.title}>Fleet</Text>
        <View style={s.statsRow}>
          {[
            { label: 'Available', value: available, color: colors.success, Icon: Users },
            { label: 'On Load', value: onLoad, color: colors.info, Icon: TruckIcon },
            { label: 'GPS Active', value: withGPS, color: colors.warning, Icon: Navigation },
          ].map((c) => (
            <View key={c.label} style={s.statCard}>
              <View style={[s.statIcon, { backgroundColor: `${c.color}18` }]}>
                <c.Icon size={14} color={c.color} />
              </View>
              <Text style={s.statValue}>{c.value}</Text>
              <Text style={s.statLabel}>{c.label}</Text>
            </View>
          ))}
        </View>
      </View>
      <View style={s.segmentWrap}>
        {(['drivers', 'trucks'] as const).map((t) => (
          <Pressable key={t} style={[s.segment, tab === t && s.segmentActive]}
            onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); setTab(t); }}>
            {t === 'drivers' ? <Users size={15} color={tab === t ? colors.white : colors.textMuted} /> : <TruckIcon size={15} color={tab === t ? colors.white : colors.textMuted} />}
            <Text style={[s.segmentText, tab === t && s.segmentTextActive]}>
              {t === 'drivers' ? `Drivers (${drivers.length})` : `Trucks (${trucks.length})`}
            </Text>
          </Pressable>
        ))}
      </View>
    </>
  );

  if (initialLoading) return <View style={[s.root, { paddingTop: insets.top }]}>{Header}<View style={{ paddingHorizontal: 20 }}><ListSkeleton count={4} /></View></View>;
  if (error) return <View style={[s.root, { paddingTop: insets.top }]}>{Header}<ErrorRetry message="Could not load fleet data." onRetry={fetchData} /></View>;

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      {tab === 'drivers' ? (
        <FlatList
          data={drivers}
          renderItem={renderDriver}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={
            <>
              {Header}
              {outOfHours.length > 0 && (
                <View style={s.hosAlert}>
                  <AlertTriangle size={14} color={colors.error} />
                  <Text style={s.hosAlertText}>
                    {outOfHours.length === 1
                      ? `${outOfHours[0].driver_name} is out of hours or close to it`
                      : `${outOfHours.length} drivers are out of hours or close to it`}
                  </Text>
                </View>
              )}
            </>
          }
          ListEmptyComponent={<View style={s.empty}><Users size={28} color={colors.border} /><Text style={s.emptyTitle}>No drivers</Text></View>}
          contentContainerStyle={s.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brandLight} />}
          showsVerticalScrollIndicator={false}
          initialNumToRender={10}
          windowSize={5}
        />
      ) : (
        <FlatList
          data={trucks}
          renderItem={renderTruck}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={Header}
          ListEmptyComponent={<View style={s.empty}><TruckIcon size={28} color={colors.border} /><Text style={s.emptyTitle}>No trucks</Text></View>}
          contentContainerStyle={s.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brandLight} />}
          showsVerticalScrollIndicator={false}
          initialNumToRender={10}
          windowSize={5}
        />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { paddingHorizontal: 20, marginTop: 8, marginBottom: 12 },
  title: { fontSize: 28, fontFamily: fonts.display, color: colors.textPrimary, letterSpacing: -0.2 },
  statsRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  statCard: { flex: 1, alignItems: 'center', backgroundColor: colors.card, borderRadius: 14, paddingVertical: 14, gap: 4, borderWidth: 0.5, borderColor: colors.border },
  statIcon: { width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  statValue: { fontSize: 22, fontWeight: '800', color: colors.textPrimary, letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
  statLabel: { fontSize: 11, fontWeight: '600', color: colors.textSecondary, letterSpacing: 0.2 },
  segmentWrap: { flexDirection: 'row', marginHorizontal: 20, backgroundColor: colors.surface, borderRadius: 12, padding: 3, marginBottom: 12, borderWidth: 0.5, borderColor: colors.border },
  segment: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: 10 },
  segmentActive: { backgroundColor: colors.brand },
  segmentText: { fontSize: 13, fontWeight: '700', color: colors.textMuted },
  segmentTextActive: { color: colors.white },
  list: { paddingHorizontal: 20, paddingBottom: 120 },
  hosAlert: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: 'rgba(239,68,68,0.08)', borderWidth: 1,
    borderColor: 'rgba(239,68,68,0.30)', borderRadius: 10,
    paddingVertical: 10, paddingHorizontal: 12, marginBottom: 12,
  },
  hosAlertText: { flex: 1, fontSize: 13, fontWeight: '600', color: colors.error },
  empty: { alignItems: 'center', paddingVertical: 60, gap: 8 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  truckCard: { backgroundColor: colors.card, borderRadius: 16, padding: 16, borderWidth: 0.5, borderColor: colors.border, marginBottom: 10 },
  truckRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 },
  truckIcon: { width: 42, height: 42, borderRadius: 13, backgroundColor: 'rgba(124,58,237,0.12)', alignItems: 'center', justifyContent: 'center' },
  truckUnit: { fontSize: 16, fontWeight: '800', color: colors.textPrimary, letterSpacing: -0.2 },
  truckMeta: { fontSize: 13, color: colors.textMuted, marginTop: 2 },
  truckDetails: { borderTopWidth: 0.5, borderTopColor: colors.border, paddingTop: 10, gap: 6 },
  truckDetailRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  truckLabel: { fontSize: 13, color: colors.textTertiary },
  truckValue: { fontSize: 13, fontWeight: '600', color: colors.textBody },
  driverChip: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(124,58,237,0.1)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  driverChipText: { fontSize: 12, fontWeight: '600', color: colors.brandLight },
});
