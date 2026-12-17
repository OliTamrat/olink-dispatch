import { colors, fonts } from '../../src/constants/theme';
import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { View, ScrollView, RefreshControl, Linking, StyleSheet, Pressable, Platform } from 'react-native';
import { DARK_MAP_STYLE } from '../../src/lib/darkMap';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import * as Haptics from 'expo-haptics';
import MapView, { Marker } from 'react-native-maps';
import { Users, TruckIcon, SearchX, LocateFixed, Plus, Container, RotateCcw } from 'lucide-react-native';
import Text from '../../src/components/AppText';
import DriverCard, {
  driverState, roadLoadsByDriver, stateLabel, STATE_COLOR, STATE_ORDER, type DriverState,
} from '../../src/components/DriverCard';
import { laneOf } from '../../src/components/LoadCard';
import { Toolbar, GroupHeader, EmptyState, ErrorRetry, ListSkeleton, matches } from '../../src/components/ListKit';
import { Screen, PageHeader, StatRow, Segmented, Panel, ListRow, IconTile, Notice, Button, IconButton, GUTTER, TAB_SCREEN_BOTTOM } from '../../src/components/ui';
import { toast } from '../../src/components/Toast';
import {
  DriverSheet, TruckSheet, TrailerSheet, FLEET_EDITORS, confirmRemove, daysTo, useEquipmentLabel,
} from '../../src/components/FleetSheets';
import useMyRole from '../../src/hooks/useMyRole';
import { MapSkeleton } from '../../src/components/LoadingSkeleton';
import useLivePoll from '../../src/hooks/useLivePoll';
import {
  getDrivers, getTrucks, getTrailers, getLoads, getFleetHos, removeTruck, restoreTruck, removeTrailer, restoreTrailer,
  restoreDriver, apiError, type FleetHos, type Trailer,
} from '../../src/services/operator';
import type { Driver, Truck, Load } from '../../src/types';

type Tab = 'drivers' | 'trucks' | 'trailers';
type StateChip = 'all' | DriverState;

const initials = (name?: string | null) =>
  (name ?? '').replace(/[^A-Za-zÀ-ÿ ]/g, '').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';

/**
 * Fleet (v5): where everyone is, then drivers or trucks as one list with
 * the same search, counted chips and "Sort and filter" sheet as every list.
 * A driver's state is worked out from the data (a load on the road, how old
 * their last GPS is), not from the status word they last set. Anyone out of
 * hours is called out above the list, because that decides the next load.
 */
export default function FleetScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useTranslation();
  const mapRef = useRef<MapView>(null);
  // Android: the page scroll steals vertical drags from the map, so pause it while a finger is on the map.
  const [pageScroll, setPageScroll] = useState(true);
  const holdMap = Platform.OS === 'android' ? { onTouchStart: () => setPageScroll(false), onTouchEnd: () => setPageScroll(true), onTouchCancel: () => setPageScroll(true) } : {};
  const [tab, setTab] = useState<Tab>('drivers');
  const [allDrivers, setAllDrivers] = useState<Driver[]>([]);
  const [allTrucks, setAllTrucks] = useState<Truck[]>([]);
  const [allTrailers, setAllTrailers] = useState<Trailer[]>([]);
  const role = useMyRole();
  const canEdit = FLEET_EDITORS.includes(role ?? '');
  const eq = useEquipmentLabel();
  // Add and edit sheets: 'new' adds, an object edits.
  const [driverSheet, setDriverSheet] = useState(false);
  const [truckSheet, setTruckSheet] = useState<Truck | 'new' | null>(null);
  const [trailerSheet, setTrailerSheet] = useState<Trailer | 'new' | null>(null);
  const [showRemoved, setShowRemoved] = useState(false);
  // Removed people and equipment stay on file (history, pay); they leave every list but this one.
  const drivers = useMemo(() => allDrivers.filter((d) => !d.archived_at), [allDrivers]);
  const trucks = useMemo(() => allTrucks.filter((tr) => !tr.archived_at), [allTrucks]);
  const trailers = useMemo(() => allTrailers.filter((tl) => !tl.archived_at), [allTrailers]);
  const removed = useMemo(() => ({
    drivers: allDrivers.filter((d) => d.archived_at),
    trucks: allTrucks.filter((tr) => tr.archived_at),
    trailers: allTrailers.filter((tl) => tl.archived_at),
  }), [allDrivers, allTrucks, allTrailers]);
  const [loads, setLoads] = useState<Load[]>([]);
  const [hos, setHos] = useState<FleetHos[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [stale, setStale] = useState(false);
  const loaded = useRef(false);
  // Driver list controls
  const [q, setQ] = useState('');
  const [chip, setChip] = useState<StateChip>('all');
  const [hosFilter, setHosFilter] = useState('');
  const [sort, setSort] = useState('state');
  // Truck list controls
  const [tq, setTq] = useState('');
  const [tchip, setTchip] = useState<'all' | 'assigned' | 'unassigned'>('all');
  const [tsort, setTsort] = useState('unit');

  const fetchData = useCallback(async () => {
    try {
      const [d, tr, l, h, tl] = await Promise.all([
        getDrivers(true), getTrucks(true), getLoads(), getFleetHos().catch(() => [] as FleetHos[]),
        // Trailers are new; a server without them yet must not blank the whole fleet.
        getTrailers(true).catch(() => [] as Trailer[]),
      ]);
      setAllDrivers(d); setAllTrucks(tr); setLoads(l); setHos(h); setAllTrailers(tl);
      loaded.current = true;
      setError(false); setStale(false);
    } catch {
      // Keep a list that already loaded; only an empty screen becomes an error.
      if (!loaded.current) setError(true); else setStale(true);
    } finally { setLoading(false); }
  }, []);
  useLivePoll(fetchData, 30000);
  const onRefresh = async () => { setRefreshing(true); await fetchData(); setRefreshing(false); };

  const byDriver = useMemo(() => roadLoadsByDriver(loads), [loads]);
  const hosById = useMemo(() => Object.fromEntries(hos.map((h) => [h.driver_id, h])), [hos]);
  const truckByDriver = useMemo(() => {
    const m: Record<string, Truck> = {};
    for (const tr of trucks) if (tr.current_driver_id) m[tr.current_driver_id] = tr;
    return m;
  }, [trucks]);
  const states = useMemo(() => {
    const now = Date.now();
    return Object.fromEntries(drivers.map((d) => [d.id, driverState(d, byDriver[d.id], now)])) as Record<string, DriverState>;
  }, [drivers, byDriver]);
  const counts = useMemo(() => {
    const c: Record<DriverState, number> = { on_load: 0, available: 0, off_duty: 0, out_of_contact: 0, no_position: 0 };
    for (const d of drivers) c[states[d.id]] += 1;
    return c;
  }, [drivers, states]);
  const outOfHours = hos.filter((h) => h.severity === 'violation' || h.severity === 'critical');
  const withGps = useMemo(() => drivers.filter((d) => d.lat != null && d.lng != null), [drivers]);

  /* ── map ── */
  const region = useMemo(() => {
    if (!withGps.length) return { latitude: 38.9, longitude: -77.0, latitudeDelta: 3, longitudeDelta: 3 };
    const lats = withGps.map((d) => d.lat!), lngs = withGps.map((d) => d.lng!);
    const span = (xs: number[]) => Math.max(0.2, (Math.max(...xs) - Math.min(...xs)) * 1.6);
    return {
      latitude: (Math.max(...lats) + Math.min(...lats)) / 2,
      longitude: (Math.max(...lngs) + Math.min(...lngs)) / 2,
      latitudeDelta: span(lats), longitudeDelta: span(lngs),
    };
  }, [withGps]);
  // Fit the fleet once, when the first positions arrive; after that the map
  // is the dispatcher's to move (re-fitting on every poll fights the finger).
  const fitted = useRef(false);
  useEffect(() => {
    if (loading || fitted.current || !withGps.length) return;
    fitted.current = true;
    mapRef.current?.animateToRegion?.(region, 0);
  }, [loading, withGps.length, region]);

  /* ── drivers ── */
  const shownDrivers = useMemo(() => drivers.filter((d) => {
    const h = hosById[d.id];
    const load = byDriver[d.id];
    if (chip !== 'all' && states[d.id] !== chip) return false;
    if (hosFilter === 'low' && !(h && (h.severity === 'violation' || h.severity === 'critical' || h.severity === 'warning'))) return false;
    if (hosFilter === 'eld' && h?.source !== 'eld') return false;
    if (hosFilter === 'noeld' && h?.source === 'eld') return false;
    return matches(q, d.full_name, d.phone, d.email, truckByDriver[d.id]?.unit_number, load ? laneOf(load) : null, load?.load_number);
  }), [drivers, chip, states, hosFilter, q, hosById, byDriver, truckByDriver]);

  const driverGroups = useMemo(() => {
    const ping = (d: Driver) => (d.last_ping ? new Date(d.last_ping).getTime() : 0);
    const drive = (d: Driver) => hosById[d.id]?.drive_remaining_min ?? Number.MAX_SAFE_INTEGER;
    const cmp = (a: Driver, b: Driver) => {
      if (sort === 'gps') return ping(b) - ping(a);
      if (sort === 'drive') return drive(a) - drive(b);
      return a.full_name.localeCompare(b.full_name);
    };
    if (sort === 'name') return [{ key: 'all' as const, rows: [...shownDrivers].sort(cmp) }];
    // Grouped by state; out of contact and no position always last.
    return STATE_ORDER
      .map((st) => ({ key: st, rows: shownDrivers.filter((d) => states[d.id] === st).sort(cmp) }))
      .filter((g) => g.rows.length);
  }, [shownDrivers, states, sort, hosById]);

  /* ── trucks ── */
  const truckCounts = useMemo(() => ({
    all: trucks.length,
    assigned: trucks.filter((tr) => tr.current_driver_id || tr.current_driver_name).length,
    unassigned: trucks.filter((tr) => !tr.current_driver_id && !tr.current_driver_name).length,
  }), [trucks]);
  const shownTrucks = useMemo(() => trucks
    .filter((tr) => {
      const assigned = !!(tr.current_driver_id || tr.current_driver_name);
      if (tchip === 'assigned' && !assigned) return false;
      if (tchip === 'unassigned' && assigned) return false;
      return matches(tq, tr.unit_number, tr.current_driver_name, tr.make, tr.model, tr.plate, tr.vin, tr.trailer_type);
    })
    .sort((a, b) => (tsort === 'driver'
      ? (a.current_driver_name ?? '￿').localeCompare(b.current_driver_name ?? '￿')
      : (a.unit_number ?? '').localeCompare(b.unit_number ?? '', undefined, { numeric: true }))),
  [trucks, tchip, tq, tsort]);

  /* ── trailers ── */
  const [lq, setLq] = useState('');
  const shownTrailers = useMemo(() => trailers
    .filter((tl) => matches(lq, tl.unit_number, tl.current_truck_unit, tl.make, tl.plate, tl.vin, eq(tl.trailer_type)))
    .sort((a, b) => a.unit_number.localeCompare(b.unit_number, undefined, { numeric: true })), [trailers, lq, eq]);

  /** The nearer of registration and inspection, when it's due within 30 days or past. */
  const dueFlag = (reg?: string | null, insp?: string | null) => {
    const ds = [
      { d: daysTo(reg), what: t('fleetManage.registration', 'Registration') },
      { d: daysTo(insp), what: t('fleetManage.inspection', 'Inspection') },
    ].filter((x) => x.d != null && x.d <= 30).sort((a, b) => a.d! - b.d!);
    if (!ds.length) return null;
    const x = ds[0];
    return {
      color: x.d! < 0 ? colors.error : colors.warning,
      text: x.d! < 0
        ? t('fleetManage.overdue', { what: x.what, defaultValue: '{{what}} overdue' })
        : t('fleetManage.dueIn', { what: x.what, n: x.d, defaultValue: '{{what}} due in {{n}} days' }),
    };
  };

  const dueOf = (tr: Truck) => dueFlag(tr.registration_expiry, tr.inspection_due);

  const onAdd = () => {
    if (tab === 'drivers') setDriverSheet(true);
    else if (tab === 'trucks') setTruckSheet('new');
    else setTrailerSheet('new');
  };

  const askRemoveTruck = (tr: Truck) => confirmRemove({
    title: t('fleetManage.removeTruckQ', { n: tr.unit_number, defaultValue: 'Remove unit {{n}}?' }),
    body: t('fleetManage.removeTruckBody', 'It leaves the fleet lists and its driver and trailer come off it. Past loads keep it on file, and you can restore it later.'),
    confirm: t('fleetManage.remove', 'Remove'), cancel: t('common.cancel', 'Cancel'),
    fallback: t('fleetManage.removeFailed2', 'Couldn’t remove it. Try again.'),
    run: () => removeTruck(tr.id),
    onDone: () => { setTruckSheet(null); toast.success(t('fleetManage.removedUnit', { n: tr.unit_number, defaultValue: 'Removed unit {{n}}.' })); fetchData(); },
    onError: (m) => toast.error(m),
  });
  const askRemoveTrailer = (tl: Trailer) => confirmRemove({
    title: t('fleetManage.removeTrailerQ', { n: tl.unit_number, defaultValue: 'Remove trailer {{n}}?' }),
    body: t('fleetManage.removeTrailerBody', 'It leaves the fleet lists and comes off its truck. You can restore it later.'),
    confirm: t('fleetManage.remove', 'Remove'), cancel: t('common.cancel', 'Cancel'),
    fallback: t('fleetManage.removeFailed2', 'Couldn’t remove it. Try again.'),
    run: () => removeTrailer(tl.id),
    onDone: () => { setTrailerSheet(null); toast.success(t('fleetManage.removedTrailer', { n: tl.unit_number, defaultValue: 'Removed trailer {{n}}.' })); fetchData(); },
    onError: (m) => toast.error(m),
  });
  const restore = async (run: () => Promise<unknown>, done: string) => {
    try { await run(); toast.success(done); fetchData(); }
    catch (e) { toast.error(apiError(e, t('fleetManage.restoreFailed2', 'Couldn’t restore it. Try again.'))); }
  };

  type RemovedRow = { id: string; title: string; sub: string; onPress?: () => void; onRestore: () => void };
  const removedRows: RemovedRow[] = tab === 'drivers'
    ? removed.drivers.map((d) => ({
      id: d.id, title: d.full_name, sub: d.phone ?? '',
      onPress: () => router.push(`/driver/${d.id}`),
      onRestore: () => restore(() => restoreDriver(d.id), t('fleetManage.restoredDriver', { name: d.full_name, defaultValue: 'Restored {{name}}.' })),
    }))
    : tab === 'trucks'
      ? removed.trucks.map((tr) => ({
        id: tr.id, title: t('v5tabs.fleet.unit', { n: tr.unit_number || '—', defaultValue: 'Unit {{n}}' }),
        sub: [tr.year, tr.make, tr.model].filter(Boolean).join(' '),
        onRestore: () => restore(() => restoreTruck(tr.id), t('fleetManage.restoredUnit', { n: tr.unit_number, defaultValue: 'Restored unit {{n}}.' })),
      }))
      : removed.trailers.map((tl) => ({
        id: tl.id, title: t('fleetManage.trailerN', { n: tl.unit_number, defaultValue: 'Trailer {{n}}' }),
        sub: [eq(tl.trailer_type), tl.length_ft ? `${tl.length_ft} ft` : null].filter(Boolean).join(' · '),
        onRestore: () => restore(() => restoreTrailer(tl.id), t('fleetManage.restoredTrailer', { n: tl.unit_number, defaultValue: 'Restored trailer {{n}}.' })),
      }));

  const clearDrivers = () => { setQ(''); setChip('all'); setHosFilter(''); };
  const clearTrucks = () => { setTq(''); setTchip('all'); };
  const driversNarrowed = !!(q || hosFilter || chip !== 'all');
  const trucksNarrowed = !!(tq || tchip !== 'all');

  const stateChips = [
    { key: 'all', label: t('v5tabs.fleet.chipAll', 'All'), count: drivers.length },
    ...STATE_ORDER
      .filter((st) => st === 'on_load' || st === 'available' || counts[st] > 0)
      .map((st) => ({ key: st, label: stateLabel(st), count: counts[st] })),
  ];

  const noMatch = (onClear: () => void) => (
    <EmptyState
      icon={SearchX}
      title={t('v5tabs.fleet.noMatch', 'Nothing matches')}
      body={t('v5tabs.fleet.noMatchBody', 'Try another name, or clear the filters.')}
      action={<Button label={t('list.clearFilters', 'Clear filters')} variant="secondary" onPress={onClear} style={{ marginTop: 12, paddingHorizontal: 22 }} />}
    />
  );

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: TAB_SCREEN_BOTTOM }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        scrollEnabled={pageScroll}
      >
        <PageHeader
          title={t('tabs.fleet', 'Fleet')}
          subtitle={loading || error ? undefined : t('v5tabs.fleet.subtitle', { d: drivers.length, tr: trucks.length, defaultValue: '{{d}} drivers · {{tr}} trucks' })}
          right={canEdit && !loading && !error ? (
            <IconButton
              icon={Plus}
              onPress={onAdd}
              label={tab === 'drivers' ? t('fleetManage.addDriver', 'Add driver') : tab === 'trucks' ? t('fleetManage.addTruck', 'Add truck') : t('fleetManage.addTrailer', 'Add trailer')}
            />
          ) : undefined}
        />

        {loading ? <MapSkeleton height={220} /> : error ? null : (
          <View style={s.mapWrap} {...holdMap}>
            <MapView
              ref={mapRef}
              style={StyleSheet.absoluteFill}
              initialRegion={region}
              userInterfaceStyle="dark"
              customMapStyle={Platform.OS === 'android' ? DARK_MAP_STYLE : undefined}
              pitchEnabled={false}
              rotateEnabled={false}
            >
              {withGps.map((d) => (
                <Marker
                  key={d.id}
                  coordinate={{ latitude: d.lat!, longitude: d.lng! }}
                  onPress={() => router.push(`/driver/${d.id}`)}
                  accessibilityLabel={`${d.full_name}, ${stateLabel(states[d.id] ?? 'available')}`}
                >
                  <View style={[s.pin, { backgroundColor: STATE_COLOR[states[d.id] ?? 'available'] }]}>
                    <Text style={s.pinText}>{initials(d.full_name)}</Text>
                  </View>
                </Marker>
              ))}
            </MapView>
            {withGps.length ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('home.fitFleet', 'Show the whole fleet')}
                onPress={() => { Haptics.selectionAsync(); mapRef.current?.animateToRegion?.(region, 450); }}
                style={({ pressed }) => [s.fitBtn, pressed && { opacity: 0.8 }]}
              >
                <LocateFixed size={19} color={colors.textPrimary} />
              </Pressable>
            ) : (
              <View style={s.mapEmpty} pointerEvents="none">
                <Text style={s.mapEmptyText}>{t('v5tabs.fleet.noPositions', 'No driver is sending a position yet.')}</Text>
              </View>
            )}
          </View>
        )}

        {loading || error ? null : (
          <View style={{ marginTop: 18 }}>
            <StatRow items={[
              { value: counts.available, label: t('v5tabs.fleet.statAvailable', 'available'), color: colors.success, onPress: () => { setTab('drivers'); setChip('available'); } },
              { value: counts.on_load, label: t('v5tabs.fleet.statOnLoad', 'on a load'), color: colors.info, onPress: () => { setTab('drivers'); setChip('on_load'); } },
              { value: counts.out_of_contact, label: t('v5tabs.fleet.statOut', 'out of contact'), color: counts.out_of_contact ? colors.warning : undefined, onPress: () => { setTab('drivers'); setChip('out_of_contact'); } },
            ]} />
          </View>
        )}

        <Segmented
          style={{ marginTop: 20, marginBottom: 14 }}
          value={tab}
          onChange={(k) => { setTab(k); setShowRemoved(false); }}
          options={[
            { key: 'drivers', label: t('v5tabs.fleet.tabDrivers', { n: drivers.length, defaultValue: 'Drivers · {{n}}' }) },
            { key: 'trucks', label: t('v5tabs.fleet.tabTrucks', { n: trucks.length, defaultValue: 'Trucks · {{n}}' }) },
            { key: 'trailers', label: t('fleetManage.tabTrailers', { n: trailers.length, defaultValue: 'Trailers · {{n}}' }) },
          ]}
        />

        {tab === 'drivers' ? (
          <Toolbar
            search={{ value: q, onChange: setQ, placeholder: t('v5tabs.fleet.searchDrivers', 'Search name, phone, truck or lane') }}
            chips={{ items: stateChips, value: chip, onChange: (k) => setChip(k as StateChip) }}
            filters={[{
              key: 'hos', label: t('v5tabs.fleet.hours', 'Hours of service'), value: hosFilter, onChange: setHosFilter, options: [
                { value: '', label: t('v5tabs.fleet.hosAny', 'Everyone') },
                { value: 'low', label: t('v5tabs.fleet.hosLow', 'Low on hours or out') },
                { value: 'eld', label: t('v5tabs.fleet.hosEld', 'ELD reporting') },
                { value: 'noeld', label: t('v5tabs.fleet.hosNoEld', 'No ELD reading') },
              ],
            }]}
            sort={{
              value: sort, onChange: setSort, options: [
                { value: 'state', label: t('v5tabs.fleet.sortState', 'By state (on a load first)') },
                { value: 'name', label: t('v5tabs.fleet.sortName', 'Name, A to Z') },
                { value: 'gps', label: t('v5tabs.fleet.sortGps', 'Latest GPS first') },
                { value: 'drive', label: t('v5tabs.fleet.sortDrive', 'Least drive time left first') },
              ],
            }}
            onClear={driversNarrowed ? clearDrivers : undefined}
            shown={loading || error ? undefined : shownDrivers.length}
            total={loading || error ? undefined : drivers.length}
          />
        ) : tab === 'trailers' ? (
          <Toolbar
            search={{ value: lq, onChange: setLq, placeholder: t('fleetManage.searchTrailers', 'Search unit, truck, plate or VIN') }}
            onClear={lq ? () => setLq('') : undefined}
            shown={loading || error ? undefined : shownTrailers.length}
            total={loading || error ? undefined : trailers.length}
          />
        ) : (
          <Toolbar
            search={{ value: tq, onChange: setTq, placeholder: t('v5tabs.fleet.searchTrucks', 'Search unit, driver, plate or VIN') }}
            chips={{
              value: tchip,
              onChange: (k) => setTchip(k as 'all' | 'assigned' | 'unassigned'),
              items: [
                { key: 'all', label: t('v5tabs.fleet.chipAll', 'All'), count: truckCounts.all },
                { key: 'assigned', label: t('v5tabs.fleet.assigned', 'Assigned'), count: truckCounts.assigned },
                { key: 'unassigned', label: t('common.unassigned', 'Unassigned'), count: truckCounts.unassigned },
              ],
            }}
            sort={{
              value: tsort, onChange: setTsort, options: [
                { value: 'unit', label: t('v5tabs.fleet.sortUnit', 'Unit number') },
                { value: 'driver', label: t('v5tabs.fleet.sortDriver', 'Driver, A to Z') },
              ],
            }}
            onClear={trucksNarrowed ? clearTrucks : undefined}
            shown={loading || error ? undefined : shownTrucks.length}
            total={loading || error ? undefined : trucks.length}
          />
        )}

        {stale ? <Notice>{t('common.staleList', 'Can’t reach the server. Showing the last list.')}</Notice> : null}

        {loading ? <ListSkeleton count={4} />
          : error ? <ErrorRetry message={t('v5tabs.fleet.loadFailed', 'Could not load the fleet.')} onRetry={fetchData} />
          : tab === 'drivers' ? (
            <>
              {outOfHours.length ? (
                <Notice tone="error">
                  {outOfHours.length === 1
                    ? t('v5tabs.fleet.outOfHoursOne', { name: outOfHours[0].driver_name, defaultValue: '{{name}} is out of hours or close to it' })
                    : t('v5tabs.fleet.outOfHoursMany', { n: outOfHours.length, defaultValue: '{{n}} drivers are out of hours or close to it' })}
                </Notice>
              ) : null}
              {drivers.length === 0 ? (
                <EmptyState icon={Users} title={t('v5tabs.fleet.noDrivers', 'No drivers yet')} body={canEdit ? t('fleetManage.noDriversBodyEdit', 'Tap + to add your first driver. They get a text with the driver app link.') : t('fleetManage.noDriversBodyView', 'Drivers appear here once the owner or a dispatcher adds them.')} />
              ) : shownDrivers.length === 0 ? noMatch(clearDrivers) : (
                driverGroups.map((g) => (
                  <View key={g.key}>
                    {g.key !== 'all' ? <GroupHeader label={stateLabel(g.key)} count={g.rows.length} color={STATE_COLOR[g.key]} /> : <View style={{ height: 4 }} />}
                    <Panel>
                      {g.rows.map((d) => (
                        <DriverCard
                          key={d.id}
                          driver={d}
                          state={states[d.id]}
                          load={byDriver[d.id]}
                          truckUnit={truckByDriver[d.id]?.unit_number}
                          hos={hosById[d.id]}
                          onPress={() => router.push(`/driver/${d.id}`)}
                          onCall={d.phone ? () => Linking.openURL(`tel:${d.phone}`) : undefined}
                        />
                      ))}
                    </Panel>
                  </View>
                ))
              )}
            </>
          ) : tab === 'trailers' ? (
            trailers.length === 0 ? (
              <EmptyState icon={Container} title={t('fleetManage.noTrailers', 'No trailers yet')} body={canEdit ? t('fleetManage.noTrailersBodyEdit', 'Tap + to add a trailer and hook it to a truck.') : t('fleetManage.noTrailersBodyView', 'Trailers appear here once the owner or a dispatcher adds them.')} />
            ) : shownTrailers.length === 0 ? noMatch(() => setLq('')) : (
              <>
                <GroupHeader label={t('fleetManage.trailers', 'Trailers')} count={shownTrailers.length} />
                <Panel>
                  {shownTrailers.map((tl) => {
                    const due = dueFlag(tl.registration_expiry, tl.inspection_due);
                    return (
                      <ListRow
                        key={tl.id}
                        leading={<IconTile icon={Container} />}
                        title={<Text style={s.unit}>{t('fleetManage.trailerN', { n: tl.unit_number, defaultValue: 'Trailer {{n}}' })}</Text>}
                        trailing={<Text style={[s.driver, !tl.current_truck_unit && { color: colors.textTertiary }]} numberOfLines={1}>{tl.current_truck_unit ? t('v5tabs.fleet.unit', { n: tl.current_truck_unit, defaultValue: 'Unit {{n}}' }) : t('fleetManage.notHooked', 'Not hooked')}</Text>}
                        subtitle={due ? <Text style={{ color: due.color, fontSize: 13.5 }} numberOfLines={1}>{due.text}</Text> : ([eq(tl.trailer_type), tl.length_ft ? `${tl.length_ft} ft` : null, tl.make].filter(Boolean).join(' · ') || t('v5tabs.fleet.noDetails', 'No details yet'))}
                        trailingSub={tl.plate ? <Text style={s.plate}>{tl.plate}{tl.plate_state ? ` ${tl.plate_state}` : ''}</Text> : undefined}
                        onPress={canEdit ? () => setTrailerSheet(tl) : undefined}
                        chevron={canEdit}
                      />
                    );
                  })}
                </Panel>
              </>
            )
          ) : trucks.length === 0 ? (
            <EmptyState icon={TruckIcon} title={t('v5tabs.fleet.noTrucks', 'No trucks yet')} body={canEdit ? t('fleetManage.noTrucksBodyEdit', 'Tap + to add a truck and give it a driver.') : t('fleetManage.noTrucksBodyView', 'Trucks appear here once the owner or a dispatcher adds them.')} />
          ) : shownTrucks.length === 0 ? noMatch(clearTrucks) : (
            <>
              <GroupHeader label={t('v5tabs.fleet.units', 'Units')} count={shownTrucks.length} />
              <Panel>
                {shownTrucks.map((tr) => (
                  <ListRow
                    key={tr.id}
                    leading={<IconTile icon={TruckIcon} />}
                    title={<Text style={s.unit}>{t('v5tabs.fleet.unit', { n: tr.unit_number || '—', defaultValue: 'Unit {{n}}' })}</Text>}
                    trailing={<Text style={[s.driver, !tr.current_driver_name && { color: colors.textTertiary }]} numberOfLines={1}>{tr.current_driver_name || t('common.unassigned', 'Unassigned')}</Text>}
                    subtitle={dueOf(tr)
                      ? <Text style={{ color: dueOf(tr)!.color, fontSize: 13.5 }} numberOfLines={1}>{dueOf(tr)!.text}</Text>
                      : ([[tr.year, tr.make, tr.model].filter(Boolean).join(' '), tr.trailer_type].filter(Boolean).join(' · ') || t('v5tabs.fleet.noDetails', 'No details yet'))}
                    trailingSub={tr.plate ? <Text style={s.plate}>{tr.plate}{tr.plate_state ? ` ${tr.plate_state}` : ''}</Text> : undefined}
                    // A truck has no screen of its own: editors get its edit sheet, everyone else its driver.
                    onPress={canEdit ? () => setTruckSheet(tr) : tr.current_driver_id ? () => router.push(`/driver/${tr.current_driver_id}`) : undefined}
                    chevron={canEdit || !!tr.current_driver_id}
                  />
                ))}
              </Panel>
            </>
          )}

        {!loading && !error && removedRows.length ? (
          <View style={{ marginTop: 22 }}>
            <Button
              variant="ghost"
              label={showRemoved
                ? t('fleetManage.hideRemoved', 'Hide removed')
                : t('fleetManage.showRemoved', { n: removedRows.length, defaultValue: 'Show removed · {{n}}' })}
              onPress={() => setShowRemoved((v) => !v)}
            />
            {showRemoved ? (
              <>
                <GroupHeader label={t('fleetManage.removed', 'Removed')} count={removedRows.length} />
                <Panel>
                  {removedRows.map((r) => (
                    <ListRow
                      key={r.id}
                      title={<Text style={{ fontSize: 15.5, color: colors.textSecondary }}>{r.title}</Text>}
                      subtitle={r.sub || undefined}
                      onPress={r.onPress}
                      trailing={canEdit ? <Button label={t('fleetManage.restore', 'Restore')} variant="secondary" icon={RotateCcw} onPress={r.onRestore} style={{ paddingHorizontal: 12 }} /> : undefined}
                    />
                  ))}
                </Panel>
              </>
            ) : null}
          </View>
        ) : null}
      </ScrollView>

      <DriverSheet
        visible={driverSheet}
        onClose={() => setDriverSheet(false)}
        role={role}
        onSaved={(d, note) => { setDriverSheet(false); if (note) toast.success(note); fetchData(); router.push(`/driver/${d.id}`); }}
      />
      <TruckSheet
        visible={truckSheet != null}
        onClose={() => setTruckSheet(null)}
        truck={truckSheet === 'new' ? null : truckSheet}
        drivers={drivers}
        onSaved={(_tr, note) => { setTruckSheet(null); if (note) toast.success(note); fetchData(); }}
        onRemove={truckSheet && truckSheet !== 'new' ? () => askRemoveTruck(truckSheet) : undefined}
      />
      <TrailerSheet
        visible={trailerSheet != null}
        onClose={() => setTrailerSheet(null)}
        trailer={trailerSheet === 'new' ? null : trailerSheet}
        trucks={trucks}
        onSaved={(_tl, note) => { setTrailerSheet(null); if (note) toast.success(note); fetchData(); }}
        onRemove={trailerSheet && trailerSheet !== 'new' ? () => askRemoveTrailer(trailerSheet) : undefined}
      />
    </Screen>
  );
}

const s = StyleSheet.create({
  mapWrap: { height: 220, borderRadius: 22, overflow: 'hidden', borderWidth: 0.5, borderColor: colors.border, backgroundColor: colors.surface },
  pin: { minWidth: 36, height: 36, borderRadius: 18, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: colors.bg },
  pinText: { fontSize: 13, fontWeight: '700', color: colors.bg },
  fitBtn: { position: 'absolute', right: 10, top: 10, width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.tabSurface, borderWidth: 0.5, borderColor: colors.border },
  mapEmpty: { position: 'absolute', left: 12, right: 12, bottom: 12, padding: 10, borderRadius: 12, backgroundColor: colors.tabSurface },
  mapEmptyText: { fontSize: 14, color: colors.textSecondary, textAlign: 'center' },
  unit: { fontFamily: fonts.mono, fontSize: 15.5, color: colors.textPrimary },
  driver: { fontSize: 14.5, color: colors.textBody, maxWidth: 150 },
  plate: { fontFamily: fonts.monoRegular, fontSize: 13, color: colors.textTertiary },
});
