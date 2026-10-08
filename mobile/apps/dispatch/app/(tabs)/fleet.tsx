import { colors, fonts } from '../../src/constants/theme';
import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { ScrollView, RefreshControl, Linking, StyleSheet } from 'react-native';
import Text from '../../src/components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Users, TruckIcon } from 'lucide-react-native';
import DriverCard from '../../src/components/DriverCard';
import { ListSkeleton } from '../../src/components/LoadingSkeleton';
import ErrorRetry from '../../src/components/ErrorRetry';
import {
  Screen, PageHeader, StatRow, Segmented, Panel, ListRow, IconTile, Notice, EmptyState, SectionLabel, GUTTER,
} from '../../src/components/ui';
import { getDrivers, getTrucks, getFleetHos, type FleetHos } from '../../src/services/operator';
import type { Driver, Truck } from '../../src/types';

type Tab = 'drivers' | 'trucks';

const STATUS_ORDER: Record<string, number> = { on_load: 0, available: 1, off_duty: 2 };

/**
 * Fleet (ADR-0017): three numbers, then drivers or trucks as rows in one
 * panel. Drivers on a load come first; anyone out of hours is called out
 * above the list, because that decides who can take the next load.
 */
export default function FleetScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('drivers');
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [trucks, setTrucks] = useState<Truck[]>([]);
  const [hos, setHos] = useState<FleetHos[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const loaded = useRef(false);

  const fetchData = useCallback(async () => {
    try {
      const [d, t, h] = await Promise.all([getDrivers(), getTrucks(), getFleetHos().catch(() => [] as FleetHos[])]);
      setDrivers(d); setTrucks(t); setHos(h); setError(false);
      loaded.current = true;
    } catch {
      // Keep a list that already loaded; only an empty screen becomes an error.
      if (!loaded.current) setError(true);
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);
  const onRefresh = async () => { setRefreshing(true); await fetchData(); setRefreshing(false); };

  const available = drivers.filter((d) => d.status === 'available' || !d.status).length;
  const onLoad = drivers.filter((d) => d.status === 'on_load').length;
  const withGPS = drivers.filter((d) => d.lat != null).length;
  const hosById = useMemo(() => Object.fromEntries(hos.map((h) => [h.driver_id, h])), [hos]);
  const outOfHours = hos.filter((h) => h.severity === 'violation' || h.severity === 'critical');
  const sorted = useMemo(
    () => [...drivers].sort((a, b) => (STATUS_ORDER[a.status || 'off_duty'] ?? 3) - (STATUS_ORDER[b.status || 'off_duty'] ?? 3)),
    [drivers],
  );

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: 120 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        showsVerticalScrollIndicator={false}
      >
        <PageHeader title="Fleet" subtitle={`${drivers.length} drivers · ${trucks.length} trucks`} />
        <StatRow items={[
          { value: available, label: 'available' },
          { value: onLoad, label: 'on a load', color: onLoad ? colors.accent : undefined },
          { value: withGPS, label: 'reporting GPS' },
        ]} />
        <Segmented
          style={{ marginTop: 20, marginBottom: 14 }}
          value={tab}
          onChange={setTab}
          options={[
            { key: 'drivers', label: `Drivers · ${drivers.length}`, icon: Users },
            { key: 'trucks', label: `Trucks · ${trucks.length}`, icon: TruckIcon },
          ]}
        />

        {loading ? <ListSkeleton count={4} />
          : error ? <ErrorRetry message="Could not load the fleet." onRetry={fetchData} />
          : tab === 'drivers' ? (
            <>
              {outOfHours.length ? (
                <Notice tone="error">
                  {outOfHours.length === 1
                    ? `${outOfHours[0].driver_name} is out of hours or close to it`
                    : `${outOfHours.length} drivers are out of hours or close to it`}
                </Notice>
              ) : null}
              {sorted.length === 0 ? (
                <EmptyState icon={Users} title="No drivers yet" body="Invite drivers from the web dashboard. They appear here once they sign in." />
              ) : (
                <Panel>
                  {sorted.map((d) => (
                    <DriverCard
                      key={d.id}
                      driver={d}
                      hos={hosById[d.id]}
                      onPress={() => router.push(`/driver/${d.id}`)}
                      onCall={d.phone ? () => Linking.openURL(`tel:${d.phone}`) : undefined}
                    />
                  ))}
                </Panel>
              )}
            </>
          ) : trucks.length === 0 ? (
            <EmptyState icon={TruckIcon} title="No trucks yet" body="Add trucks from the web dashboard." />
          ) : (
            <>
              <SectionLabel style={{ marginTop: 0 }}>Units</SectionLabel>
              <Panel>
                {trucks.map((t) => (
                  <ListRow
                    key={t.id}
                    leading={<IconTile icon={TruckIcon} />}
                    title={<Text style={s.unit}>Unit {t.unit_number || '—'}</Text>}
                    trailing={<Text style={s.driver} numberOfLines={1}>{t.current_driver_name || 'Unassigned'}</Text>}
                    subtitle={[[t.year, t.make, t.model].filter(Boolean).join(' '), t.trailer_type].filter(Boolean).join(' · ') || 'No details yet'}
                    trailingSub={t.plate ? <Text style={s.plate}>{t.plate}{t.plate_state ? ` ${t.plate_state}` : ''}</Text> : undefined}
                  />
                ))}
              </Panel>
            </>
          )}
      </ScrollView>
    </Screen>
  );
}

const s = StyleSheet.create({
  unit: { fontFamily: fonts.mono, fontSize: 14.5, color: colors.textPrimary },
  driver: { fontSize: 13.5, color: colors.accent, maxWidth: 150 },
  plate: { fontFamily: fonts.monoRegular, fontSize: 12, color: colors.textTertiary },
});
