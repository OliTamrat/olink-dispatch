import React, { useState, useCallback, useRef, useMemo } from 'react';
import { View, StyleSheet, ScrollView, Pressable, Alert, RefreshControl } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import MapView, { Marker } from 'react-native-maps';
import { useRouter } from 'expo-router';
import { Plus, Search, Wallet, MailCheck, Navigation, Inbox } from 'lucide-react-native';
import Text from '../../src/components/AppText';
import { colors, fonts } from '../../src/constants/theme';
import {
  Screen, PageHeader, SectionLabel, Panel, ListRow, StatRow, IconButton, IconTile, Avatar, Notice, EmptyState, GUTTER,
} from '../../src/components/ui';
import ApprovalCard from '../../src/components/ApprovalCard';
import StatusBadge from '../../src/components/StatusBadge';
import { KPISkeletonRow, ListSkeleton } from '../../src/components/LoadingSkeleton';
import ErrorRetry from '../../src/components/ErrorRetry';
import { toast } from '../../src/components/Toast';
import useLivePoll from '../../src/hooks/useLivePoll';
import { getStats, getApprovals, getInbox, getDrivers, getCarrier, approveItem, rejectItem, counterOffer } from '../../src/services/operator';
import { getMe } from '../../src/services/auth';
import { compactMoney, timeAgo } from '../../src/lib/format';
import type { Stats, ApprovalItem, InboxThread, Driver } from '../../src/types';

const PIN: Record<string, string> = { available: colors.success, on_load: colors.accent, off_duty: colors.textMuted };

const detail = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || fallback;

/**
 * Home (ADR-0017): who you are and what day it is, three numbers, the one
 * decision waiting on you with its actions, then the fleet on the road.
 */
export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [stats, setStats] = useState<Stats | null>(null);
  const [approvals, setApprovals] = useState<ApprovalItem[]>([]);
  const [inbox, setInbox] = useState<InboxThread[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [firstName, setFirstName] = useState('');
  const [company, setCompany] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [stale, setStale] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  // In a ref, not state: fetchData is memoised once, and a poll failure after a
  // good load must keep the screen and say it may be old, not blank it.
  const loaded = useRef(false);

  const fetchData = useCallback(async () => {
    try {
      const [st, a, i, d, me] = await Promise.all([getStats(), getApprovals(), getInbox(), getDrivers(), getMe()]);
      setStats(st); setApprovals(a); setInbox(i); setDrivers(d);
      setFirstName(me.full_name?.trim().split(/\s+/)[0] || '');
      loaded.current = true;
      setError(false); setStale(false);
    } catch {
      if (!loaded.current) setError(true); else setStale(true);
    } finally { setLoading(false); }
    getCarrier().then((c) => setCompany(c.name || '')).catch(() => {});
  }, []);
  useLivePoll(fetchData, 8000);

  const approve = (item: ApprovalItem) => {
    Alert.alert('Send this reply?', `Goes to ${item.broker_email}. It never commits to a rate.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Send', onPress: async () => {
          if (busyId) return;
          setBusyId(item.id);
          try {
            await approveItem(item.id);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            setApprovals((p) => p.filter((a) => a.id !== item.id));
            toast.success(`Reply sent to ${item.broker_email}`);
          } catch (err) { toast.error(detail(err, 'Could not send the reply. Try again.')); }
          finally { setBusyId(null); }
        },
      },
    ]);
  };
  const reject = async (item: ApprovalItem) => {
    if (busyId) return;
    setBusyId(item.id);
    try {
      await rejectItem(item.id);
      setApprovals((p) => p.filter((a) => a.id !== item.id));
      toast.info('Draft rejected. Nothing was sent.');
    } catch (err) { toast.error(detail(err, 'Could not reject the draft. Try again.')); }
    finally { setBusyId(null); }
  };
  const counter = async (item: ApprovalItem, rate: number) => {
    if (busyId) return;
    setBusyId(item.id);
    try {
      await counterOffer(item.id, rate);
      toast.success(`Counter drafted at $${rate.toLocaleString('en-US')}. Review it before sending.`);
      fetchData();
    } catch (err) { toast.error(detail(err, 'Could not draft the counter offer.')); }
    finally { setBusyId(null); }
  };

  const now = new Date();
  const hour = now.getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const eyebrow = [now.toLocaleDateString('en-US', { weekday: 'long' }), company].filter(Boolean).join(' · ');

  const onRoad = useMemo(
    () => drivers.filter((d) => d.status === 'on_load').length,
    [drivers],
  );
  // Drivers worth a glance: on a load first, then anyone reporting GPS.
  const roadList = useMemo(() => {
    const rank = (d: Driver) => (d.status === 'on_load' ? 0 : d.lat != null ? 1 : 2);
    return [...drivers].sort((a, b) => rank(a) - rank(b)).slice(0, 4);
  }, [drivers]);
  const withGps = drivers.filter((d) => d.lat != null && d.lng != null);
  const center = withGps.length
    ? { latitude: withGps.reduce((s, d) => s + d.lat!, 0) / withGps.length, longitude: withGps.reduce((s, d) => s + d.lng!, 0) / withGps.length }
    : { latitude: 35.2, longitude: -80.8 };
  const handled = inbox.filter((t) => t.status === 'auto_replied').slice(0, 3);
  const [first, ...rest] = approvals;

  const onRefresh = async () => { setRefreshing(true); await fetchData(); setRefreshing(false); };

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: 120 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        showsVerticalScrollIndicator={false}
      >
        <PageHeader
          eyebrow={eyebrow}
          title={firstName ? `${greeting}, ${firstName}` : greeting}
          right={<IconButton icon={Plus} label="Create a load" onPress={() => router.push('/(tabs)/loads?create=1')} />}
        />

        {loading ? (
          <><KPISkeletonRow /><ListSkeleton count={3} /></>
        ) : error ? (
          <ErrorRetry message="Could not load your dashboard." onRetry={fetchData} />
        ) : (
          <>
            {stale ? <Notice>Can&apos;t reach the server. Showing the last known data.</Notice> : null}

            <StatRow items={[
              { value: onRoad, label: 'on the road', onPress: () => router.push('/(tabs)/fleet') },
              { value: approvals.length, label: 'to approve', color: approvals.length ? colors.warning : undefined, onPress: () => router.push('/(tabs)/approvals') },
              { value: compactMoney(stats?.loads.revenue), label: `${stats?.loads.delivered ?? 0} delivered`, onPress: () => router.push('/(tabs)/loads') },
            ]} />

            <SectionLabel
              action={rest.length ? `${rest.length} more` : undefined}
              onAction={() => router.push('/(tabs)/approvals')}
            >
              Needs you
            </SectionLabel>
            {first ? (
              <ApprovalCard
                item={first}
                highlight
                busy={busyId === first.id}
                onApprove={() => approve(first)}
                onReject={() => reject(first)}
                onCounter={(r) => counter(first, r)}
                onPress={() => router.push(`/thread/${first.thread_id}`)}
              />
            ) : (
              <Panel>
                <EmptyState icon={MailCheck} title="All clear" body="Nothing is waiting on you. New broker emails that need a decision land here." />
              </Panel>
            )}

            <SectionLabel action="Fleet" onAction={() => router.push('/(tabs)/fleet')}>On the road</SectionLabel>
            <View style={s.mapWrap}>
              <MapView
                style={StyleSheet.absoluteFill}
                initialRegion={{ ...center, latitudeDelta: 4, longitudeDelta: 4 }}
                userInterfaceStyle="dark"
                pitchEnabled={false}
                rotateEnabled={false}
              >
                {withGps.map((d) => (
                  <Marker
                    key={d.id}
                    coordinate={{ latitude: d.lat!, longitude: d.lng! }}
                    title={d.full_name}
                    description={(d.load_status || d.status || 'off duty').replace(/_/g, ' ')}
                    pinColor={PIN[d.status || 'off_duty'] ?? colors.textMuted}
                    onCalloutPress={() => router.push(`/driver/${d.id}`)}
                  />
                ))}
              </MapView>
              <View style={s.mapBadge}>
                <Navigation size={11} color={withGps.length ? colors.success : colors.warning} />
                <Text style={s.mapBadgeText}>{withGps.length} reporting GPS</Text>
              </View>
            </View>
            {roadList.length ? (
              <Panel style={{ marginTop: 10 }}>
                {roadList.map((d) => (
                  <ListRow
                    key={d.id}
                    leading={<Avatar name={d.full_name} />}
                    title={d.full_name}
                    subtitle={[
                      d.load_status ? d.load_status.replace(/_/g, ' ') : null,
                      d.last_ping ? `GPS ${timeAgo(d.last_ping)} ago` : 'No GPS yet',
                    ].filter(Boolean).join(' · ')}
                    trailing={<StatusBadge status={d.status || 'off_duty'} />}
                    onPress={() => router.push(`/driver/${d.id}`)}
                  />
                ))}
              </Panel>
            ) : null}

            {handled.length ? (
              <>
                <SectionLabel action="Inbox" onAction={() => router.push('/(tabs)/activity?tab=inbox')}>Handled for you</SectionLabel>
                <Panel>
                  {handled.map((t) => (
                    <ListRow
                      key={t.id}
                      leading={<IconTile icon={Inbox} tone={colors.success} />}
                      title={t.subject}
                      subtitle={`Auto-replied to ${t.broker_email}`}
                      trailing={<Text style={s.time}>{timeAgo(t.created_at)}</Text>}
                      onPress={() => router.push(`/thread/${t.id}`)}
                    />
                  ))}
                </Panel>
              </>
            ) : null}

            <SectionLabel>Shortcuts</SectionLabel>
            <Panel>
              <ListRow leading={<IconTile icon={Search} />} title="Find loads" subtitle="Search the load board with AI" chevron onPress={() => router.push('/(tabs)/find-loads')} />
              <ListRow leading={<IconTile icon={Wallet} />} title="Payroll" subtitle="Driver settlements and office pay" chevron onPress={() => router.push('/(tabs)/activity?tab=settlements')} />
              <ListRow leading={<IconTile icon={Plus} />} title="Create a load" subtitle="Add a load you booked by phone" chevron onPress={() => router.push('/(tabs)/loads?create=1')} />
            </Panel>
            <Text style={s.foot}>Updated live · {stats?.loads.active ?? 0} active loads</Text>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const s = StyleSheet.create({
  mapWrap: { height: 190, borderRadius: 16, overflow: 'hidden', borderWidth: 0.5, borderColor: colors.border, backgroundColor: colors.surface },
  mapBadge: { position: 'absolute', left: 10, top: 10, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(10,11,14,0.82)', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999 },
  mapBadgeText: { fontSize: 12, color: colors.textBody },
  time: { fontSize: 12, color: colors.textTertiary, fontFamily: fonts.monoRegular },
  foot: { fontSize: 12, color: colors.textTertiary, textAlign: 'center', marginTop: 24 },
});
