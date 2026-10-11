import React, { useState, useCallback, useRef, useMemo, useEffect } from 'react';
import { View, StyleSheet, Pressable, RefreshControl, Linking } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import * as Haptics from 'expo-haptics';
import MapView, { Marker } from 'react-native-maps';
import BottomSheet, { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { useRouter } from 'expo-router';
import { Plus, LocateFixed, MailCheck, Inbox as InboxIcon, Phone } from 'lucide-react-native';
import Text from '../../src/components/AppText';
import { colors, fonts } from '../../src/constants/theme';
import { Panel, ListRow, Avatar, IconTile, Notice, Button, SectionLabel, GUTTER } from '../../src/components/ui';
import { ListSkeleton } from '../../src/components/LoadingSkeleton';
import ErrorRetry from '../../src/components/ErrorRetry';
import useLivePoll from '../../src/hooks/useLivePoll';
import { getApprovals, getInbox, getDrivers, getCarrier } from '../../src/services/operator';
import { readSummary, intentLabel, cleanSubject } from '../../src/lib/approvalText';
import { timeAgo } from '../../src/lib/format';
import type { ApprovalItem, InboxThread, Driver } from '../../src/types';

/** Pin colour = what the driver is doing (ADR-0020: colour carries meaning). */
const PIN: Record<string, string> = { available: colors.success, on_load: colors.info, off_duty: colors.textTertiary };

const initials = (name?: string | null) =>
  (name ?? '').replace(/[^A-Za-zÀ-ÿ ]/g, '').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';

/**
 * Home is the map (ADR-0020). The fleet fills the screen; three chips say
 * what needs a look; the sheet's first stop is the one decision waiting on
 * you, then who is on the road and what the assistant already handled.
 */
export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useTranslation();
  const mapRef = useRef<MapView>(null);
  const sheetRef = useRef<BottomSheet>(null);
  const [approvals, setApprovals] = useState<ApprovalItem[]>([]);
  const [inbox, setInbox] = useState<InboxThread[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [company, setCompany] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [stale, setStale] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // In a ref, not state: a poll failure after a good load must keep the
  // screen and say it may be old, not blank it.
  const loaded = useRef(false);

  const fetchData = useCallback(async () => {
    try {
      const [a, i, d] = await Promise.all([getApprovals(), getInbox(), getDrivers()]);
      setApprovals(a); setInbox(i); setDrivers(d);
      loaded.current = true;
      setError(false); setStale(false);
    } catch {
      if (!loaded.current) setError(true); else setStale(true);
    } finally { setLoading(false); }
    getCarrier().then((c) => setCompany(c.name || '')).catch(() => {});
  }, []);
  useLivePoll(fetchData, 8000);

  const withGps = useMemo(() => drivers.filter((d) => d.lat != null && d.lng != null), [drivers]);
  const onLoad = drivers.filter((d) => d.status === 'on_load').length;
  // On a load first, then anyone reporting GPS, then the rest.
  const roadList = useMemo(() => {
    const rank = (d: Driver) => (d.status === 'on_load' ? 0 : d.lat != null ? 1 : 2);
    return [...drivers].sort((a, b) => rank(a) - rank(b));
  }, [drivers]);
  const handled = inbox.filter((th) => th.status === 'auto_replied').slice(0, 3);
  const first = approvals[0];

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

  // Nobody on the map → open the sheet halfway so the screen is never an empty map.
  const snapPoints = useMemo(() => ['42%', '62%', '92%'], []);

  // Fit the fleet once, when the first positions arrive; after that the map
  // is the dispatcher's to move (re-fitting on every poll fights the finger).
  const fitted = useRef(false);
  useEffect(() => {
    if (loading || fitted.current) return;
    fitted.current = true;
    if (withGps.length) mapRef.current?.animateToRegion?.(region, 0);
    else sheetRef.current?.snapToIndex(1);
  }, [loading, withGps.length, region]);

  const focus = (d: Driver) => {
    if (d.lat == null || d.lng == null) { router.push(`/driver/${d.id}`); return; }
    Haptics.selectionAsync();
    mapRef.current?.animateToRegion?.({ latitude: d.lat, longitude: d.lng, latitudeDelta: 0.2, longitudeDelta: 0.2 }, 450);
    sheetRef.current?.snapToIndex(0);
  };

  const onRefresh = async () => { setRefreshing(true); await fetchData(); setRefreshing(false); };
  const flags = first ? readSummary(first, t).flags : [];

  return (
    <View style={s.root}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        initialRegion={region}
        userInterfaceStyle="dark"
        pitchEnabled={false}
        rotateEnabled={false}
        mapPadding={{ top: insets.top + 60, right: 0, bottom: 260, left: 0 }}
      >
        {withGps.map((d) => (
          <Marker
            key={d.id}
            coordinate={{ latitude: d.lat!, longitude: d.lng! }}
            onPress={() => router.push(`/driver/${d.id}`)}
            accessibilityLabel={d.full_name}
          >
            <View style={[s.pin, { backgroundColor: PIN[d.status || 'off_duty'] ?? colors.textTertiary }]}>
              <Text style={s.pinText}>{initials(d.full_name)}</Text>
            </View>
          </Marker>
        ))}
      </MapView>

      {/* Floating chips: the three things worth a glance, each a shortcut. */}
      <View style={[s.chips, { top: insets.top + 10 }]}>
        <Chip dot={colors.warning} label={t('home.toApprove', '{{n}} to approve', { n: approvals.length })} onPress={() => router.push('/(tabs)/inbox')} strong={approvals.length > 0} />
        <Chip dot={colors.info} label={t('home.onLoad', '{{n}} on a load', { n: onLoad })} onPress={() => router.push('/(tabs)/fleet')} />
        <Chip dot={withGps.length ? colors.success : colors.textTertiary} label={t('home.onGps', '{{n}} on GPS', { n: withGps.length })} onPress={() => router.push('/(tabs)/fleet')} />
      </View>
      <View style={[s.mapButtons, { top: insets.top + 66 }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('home.newLoad', 'Create a load')} onPress={() => router.push('/(tabs)/loads?create=1')} style={({ pressed }) => [s.roundBtn, s.roundBtnAccent, pressed && { opacity: 0.8 }]}>
          <Plus size={22} color={colors.accentInk} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t('home.fitFleet', 'Show the whole fleet')} onPress={() => { Haptics.selectionAsync(); mapRef.current?.animateToRegion?.(region, 450); }} style={({ pressed }) => [s.roundBtn, pressed && { opacity: 0.8 }]}>
          <LocateFixed size={21} color={colors.textPrimary} />
        </Pressable>
      </View>

      <BottomSheet
        ref={sheetRef}
        index={0}
        snapPoints={snapPoints}
        enableDynamicSizing={false}
        handleIndicatorStyle={s.handle}
        backgroundStyle={s.sheetBg}
        animateOnMount={false}
      >
        <BottomSheetScrollView
          contentContainerStyle={{ paddingHorizontal: GUTTER, paddingBottom: 140 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        >
          {stale ? <Notice>{t('home.stale', 'Can’t reach the server. Showing the last known data.')}</Notice> : null}
          {loading ? <ListSkeleton count={3} />
            : error ? <ErrorRetry message={t('home.loadFailed', 'Could not load your dashboard.')} onRetry={fetchData} />
            : (
              <>
                <View style={s.sheetHead}>
                  <Text style={s.sheetTitle}>
                    {approvals.length ? t('home.needYou', '{{n}} need you', { n: approvals.length }) : t('home.allClear', 'All clear')}
                  </Text>
                  {approvals.length > 1 ? (
                    <Pressable accessibilityRole="link" hitSlop={10} onPress={() => router.push('/(tabs)/inbox')}>
                      <Text style={s.link}>{t('home.seeAll', 'See all')}</Text>
                    </Pressable>
                  ) : null}
                </View>

                {first ? (
                  <View style={{ gap: 12 }}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => router.push(`/approval/${first.id}`)}
                      style={({ pressed }) => [s.card, pressed && { opacity: 0.85 }]}
                    >
                      <View style={s.meta}>
                        <Text style={[s.kind, { color: first.intent === 'load_offer' ? colors.accent : colors.info }]}>{intentLabel(first.intent, t)}</Text>
                        {flags.length ? <><Text style={s.dot}>·</Text><Text style={[s.kind, { color: colors.warning }]}>{t('inbox.newBroker', 'New broker')}</Text></> : null}
                        <Text style={s.age}>{timeAgo(first.created_at)}</Text>
                      </View>
                      <Text style={s.cardTitle} numberOfLines={2}>{cleanSubject(first.subject, t)}</Text>
                      <Text style={s.cardSub} numberOfLines={1}>
                        {first.draft_reply ? t('home.replyDrafted', '{{email}} · reply drafted', { email: first.broker_email }) : first.broker_email}
                      </Text>
                    </Pressable>
                    <Button size="lg" label={t('home.review', 'Review & send')} onPress={() => router.push(`/approval/${first.id}`)} />
                  </View>
                ) : (
                  <View style={s.clear}>
                    <MailCheck size={22} color={colors.success} />
                    <Text style={s.clearText}>{t('home.allClearBody', 'Nothing is waiting on you. New broker emails that need a decision land here.')}</Text>
                  </View>
                )}

                {roadList.length ? (
                  <>
                    <SectionLabel action={t('home.fleet', 'Fleet')} onAction={() => router.push('/(tabs)/fleet')}>
                      {t('home.drivers', 'Drivers')}
                    </SectionLabel>
                    <Panel>
                      {roadList.map((d, i) => (
                        <View key={d.id} style={[s.driverRow, i > 0 && s.rowDivider]}>
                          <Pressable accessibilityRole="button" onPress={() => focus(d)} style={({ pressed }) => [s.driverMain, pressed && { opacity: 0.8 }]}>
                            <Avatar name={d.full_name} size={40} ring={PIN[d.status || 'off_duty']} />
                            <View style={{ flex: 1 }}>
                              <Text style={s.driverName} numberOfLines={1}>{d.full_name}</Text>
                              <Text style={s.driverSub} numberOfLines={1}>
                                {[
                                  d.load_status ? t(`status.${d.load_status}`, d.load_status.replace(/_/g, ' ')) : t(`status.${d.status || 'off_duty'}`, (d.status || 'off duty').replace(/_/g, ' ')),
                                  d.last_ping ? t('home.gpsAgo', 'GPS {{time}} ago', { time: timeAgo(d.last_ping) }) : t('home.noGps', 'No GPS yet'),
                                ].join(' · ')}
                              </Text>
                            </View>
                          </Pressable>
                          {d.phone ? (
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={t('home.call', 'Call {{name}}', { name: d.full_name })}
                              hitSlop={6}
                              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); Linking.openURL(`tel:${d.phone}`); }}
                              style={({ pressed }) => [s.callBtn, pressed && { opacity: 0.7 }]}
                            >
                              <Phone size={18} color={colors.accent} />
                            </Pressable>
                          ) : null}
                        </View>
                      ))}
                    </Panel>
                  </>
                ) : null}

                {handled.length ? (
                  <>
                    <SectionLabel action={t('tabs.inbox', 'Inbox')} onAction={() => router.push('/(tabs)/inbox')}>
                      {t('home.handled', 'Handled for you')}
                    </SectionLabel>
                    <Panel>
                      {handled.map((th) => (
                        <ListRow
                          key={th.id}
                          leading={<IconTile icon={InboxIcon} tone={colors.success} />}
                          title={cleanSubject(th.subject, t)}
                          subtitle={t('home.autoReplied', 'Auto-replied to {{email}}', { email: th.broker_email })}
                          onPress={() => router.push(`/thread/${th.id}`)}
                        />
                      ))}
                    </Panel>
                  </>
                ) : null}
                {company ? <Text style={s.foot}>{company}</Text> : null}
              </>
            )}
        </BottomSheetScrollView>
      </BottomSheet>
    </View>
  );
}

function Chip({ dot, label, onPress, strong }: { dot: string; label: string; onPress: () => void; strong?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => { Haptics.selectionAsync(); onPress(); }}
      style={({ pressed }) => [s.chip, strong && { borderColor: 'rgba(232,194,106,0.45)' }, pressed && { opacity: 0.8 }]}
    >
      <View style={[s.chipDot, { backgroundColor: dot }]} />
      <Text style={s.chipText} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  pin: { minWidth: 40, height: 40, borderRadius: 20, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: colors.bg },
  pinText: { fontSize: 14, fontWeight: '700', color: colors.bg },
  chips: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 14, borderRadius: 22, backgroundColor: 'rgba(10,11,14,0.9)', borderWidth: 1, borderColor: colors.border },
  chipDot: { width: 8, height: 8, borderRadius: 4 },
  chipText: { fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  mapButtons: { position: 'absolute', right: 12, gap: 10 },
  roundBtn: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(10,11,14,0.9)', borderWidth: 1, borderColor: colors.border },
  roundBtnAccent: { backgroundColor: colors.accent, borderColor: colors.accent },
  handle: { backgroundColor: colors.textTertiary, width: 40, height: 5 },
  sheetBg: { backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 0.5, borderColor: colors.border },
  sheetHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingTop: 4, marginBottom: 12 },
  sheetTitle: { fontFamily: fonts.display, fontSize: 30, lineHeight: 34, color: colors.textPrimary },
  link: { fontSize: 16, fontWeight: '600', color: colors.accent },
  card: { backgroundColor: colors.card, borderRadius: 18, borderWidth: 0.5, borderColor: colors.border, padding: 16, gap: 6 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  kind: { fontSize: 14, fontWeight: '600' },
  dot: { fontSize: 14, color: colors.textTertiary },
  age: { marginLeft: 'auto', fontSize: 14, color: colors.textSecondary },
  cardTitle: { fontSize: 18, fontWeight: '600', lineHeight: 24, color: colors.textPrimary },
  cardSub: { fontSize: 15, color: colors.textSecondary },
  clear: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 16, backgroundColor: colors.successSoft },
  clearText: { flex: 1, fontSize: 15, lineHeight: 21, color: colors.textBody },
  driverRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingRight: 14 },
  rowDivider: { borderTopWidth: 0.5, borderTopColor: colors.border },
  driverMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingLeft: 16 },
  driverName: { fontSize: 17, fontWeight: '600', color: colors.textPrimary },
  driverSub: { fontSize: 15, color: colors.textSecondary, marginTop: 2 },
  callBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.accentLine, backgroundColor: colors.accentSoft },
  foot: { fontSize: 13, color: colors.textTertiary, textAlign: 'center', marginTop: 24 },
});
