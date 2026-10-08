import { toast } from '../../src/components/Toast';
import { initials } from '../../src/lib/initials';
import { colors } from '../../src/constants/theme';
import React, { useState, useCallback, useRef } from 'react';
import { View, StyleSheet, ScrollView, Pressable, Dimensions, Linking, Alert } from 'react-native';
import Text from '../../src/components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import MapView, { Marker } from 'react-native-maps';
import { Package, Users, DollarSign, Mail, Bell, Zap, ChevronRight, TruckIcon, FileText, Plus, Navigation, Phone, X, ChevronUp, ChevronDown, Check } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import KPICard from '../../src/components/KPICard';
import ApprovalCard from '../../src/components/ApprovalCard';
import { KPISkeletonRow, ListSkeleton, MapSkeleton } from '../../src/components/LoadingSkeleton';
import ErrorRetry from '../../src/components/ErrorRetry';
import { getStats, getApprovals, getInbox, getDrivers, approveItem, rejectItem, getActivity } from '../../src/services/operator';
import { SwipeableRow } from '../../src/components/SwipeableRow';
import useLivePoll from '../../src/hooks/useLivePoll';
import { getMe } from '../../src/services/auth';
import type { Stats, ApprovalItem, InboxThread, Driver } from '../../src/types';

const { height: SCREEN_H } = Dimensions.get('window');
const STATUS_COLOR: Record<string, string> = { available: colors.success, on_load: colors.info, off_duty: colors.textMuted };

export default function CommandScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [stats, setStats] = useState<Stats | null>(null);
  const [approvals, setApprovals] = useState<ApprovalItem[]>([]);
  const [inbox, setInbox] = useState<InboxThread[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [userName, setUserName] = useState('');
  const [selectedDriver, setSelectedDriver] = useState<Driver | null>(null);
  const [mapExpanded, setMapExpanded] = useState(true);
  const [initialLoading, setInitialLoading] = useState(true);
  const [error, setError] = useState(false);
  const [stale, setStale] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  // Tracked in a ref, not state: fetchData is memoised with [] so it would
  // capture initialLoading === true forever, and every 8s poll failure then
  // replaced the whole dashboard — map, KPIs, queue — with an error page,
  // restoring it on the next success. On patchy LTE mission control strobed.
  const hasLoadedOnce = useRef(false);

  const fetchData = useCallback(async () => {
    try {
      const [s, a, i, d, me] = await Promise.all([getStats(), getApprovals(), getInbox(), getDrivers(), getMe()]);
      setStats(s); setApprovals(a); setInbox(i.slice(0, 5)); setDrivers(d); setUserName(me.full_name?.split(' ')[0] || 'Dispatcher');
      hasLoadedOnce.current = true;
      setError(false);
      setStale(false);
    } catch {
      // Only blank the screen if there has never been anything on it.
      // Otherwise keep the last good data and say it may be out of date.
      if (!hasLoadedOnce.current) setError(true);
      else setStale(true);
    } finally {
      setInitialLoading(false);
    }
  }, []);

  // Battery-aware live polling — 8s when active, paused when backgrounded
  useLivePoll(fetchData, 8000);

  const handleApprove = async (id: string) => {
    if (actionLoading) return;
    setActionLoading(id);
    const item = approvals.find((a) => a.id === id);
    try {
      await approveItem(id);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setApprovals((p) => p.filter((a) => a.id !== id));
      // Success was previously silent while failure toasted, which inverted the
      // emotional weight of the one action that sends mail on the fleet's
      // behalf. Name the recipient so the dispatcher knows what went out.
      toast.success(item?.broker_email ? `Reply sent to ${item.broker_email}` : 'Reply sent');
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || 'Failed to approve. Please try again.';
      toast.error('Approve Failed: ' + msg);
    } finally { setActionLoading(null); }
  };

  /**
   * Approving sends an email to a broker on the carrier's behalf. It is not
   * undoable, and a swipe can happen in a pocket or a moving truck, so it asks
   * first. The reassurance in the body is the product's actual guarantee:
   * LoadAgent never drafts a reply that accepts a dollar figure.
   */
  const confirmApprove = (id: string) => {
    const item = approvals.find((a) => a.id === id);
    Alert.alert(
      'Send this reply?',
      `${item?.broker_email ? `Goes to ${item.broker_email}.` : ''} This never commits to a rate.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Send', style: 'default', onPress: () => handleApprove(id) },
      ],
    );
  };
  const handleReject = async (id: string) => {
    if (actionLoading) return;
    setActionLoading(id);
    try {
      await rejectItem(id);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      setApprovals((p) => p.filter((a) => a.id !== id));
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || 'Failed to reject. Please try again.';
      toast.error('Reject Failed: ' + msg);
    } finally { setActionLoading(null); }
  };

  const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

  const driversWithGPS = drivers.filter((d) => d.lat != null && d.lng != null);
  const centerLat = driversWithGPS.length > 0 ? driversWithGPS.reduce((sum, d) => sum + d.lat!, 0) / driversWithGPS.length : 39.084;
  const centerLng = driversWithGPS.length > 0 ? driversWithGPS.reduce((sum, d) => sum + d.lng!, 0) / driversWithGPS.length : -77.153;

  const mapHeight = mapExpanded ? SCREEN_H * 0.42 : SCREEN_H * 0.18;

  return (
    <View style={s.root}>
      {/* ═══ FULL-WIDTH MAP — Uber style ═══ */}
      {initialLoading ? (
        <View style={{ paddingHorizontal: 20, paddingTop: insets.top + 16 }}>
          <MapSkeleton height={200} />
          <View style={{ marginTop: 16 }}><KPISkeletonRow /><KPISkeletonRow /></View>
          <ListSkeleton count={2} />
        </View>
      ) : error ? (
        <View style={{ paddingTop: insets.top + 40 }}>
          <ErrorRetry message="Could not load dashboard data." onRetry={fetchData} />
        </View>
      ) : (
      <>
      <MapView
        style={[s.map, { height: mapHeight + insets.top }]}
        initialRegion={{ latitude: centerLat, longitude: centerLng, latitudeDelta: 2.5, longitudeDelta: 2.5 }}
        userInterfaceStyle="dark"
        showsUserLocation
        showsMyLocationButton={false}
      >
        {driversWithGPS.map((d) => (
          <Marker key={d.id}
            coordinate={{ latitude: d.lat!, longitude: d.lng! }}
            title={d.full_name}
            description={(d.status || 'off duty').replace(/_/g, ' ')}
            pinColor={STATUS_COLOR[d.status || 'off_duty'] || colors.textMuted}
            onPress={() => { setSelectedDriver(d); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}
          />
        ))}
      </MapView>

      {/* Map overlay badges */}
      <View style={[s.mapOverlay, { top: insets.top + 8 }]}>
        <View style={s.mapBadge}>
          <Navigation size={11} color={driversWithGPS.length > 0 ? colors.success : colors.warning} />
          <Text style={s.mapBadgeText}>{driversWithGPS.length} driver{driversWithGPS.length !== 1 ? 's' : ''} live</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Notifications and inbox" style={s.bellBtn} onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/(tabs)/activity'); }}>
          <Bell size={18} color={colors.textPrimary} />
          {(stats?.approvals.pending ?? 0) > 0 && <View style={s.bellDot}><Text style={s.bellDotText}>{stats!.approvals.pending}</Text></View>}
        </Pressable>
      </View>

      {/* No GPS overlay */}
      {driversWithGPS.length === 0 && mapExpanded && (
        <View style={[s.noGpsOverlay, { top: insets.top + 60 }]}>
          <Navigation size={20} color={colors.textTertiary} />
          <Text style={s.noGpsText}>No live GPS — drivers report from the driver app</Text>
        </View>
      )}

      {/* ═══ BOTTOM SHEET ═══ */}
      <View style={s.sheet}>
        {/* Handle + expand/collapse */}
        <Pressable accessibilityRole="button" accessibilityLabel={mapExpanded ? 'Collapse map' : 'Expand map'} accessibilityState={{ expanded: mapExpanded }} style={s.sheetHandle} onPress={() => { setMapExpanded(!mapExpanded); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}>
          <View style={s.handleBar} />
          {mapExpanded ? <ChevronUp size={16} color={colors.textTertiary} /> : <ChevronDown size={16} color={colors.textTertiary} />}
        </Pressable>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.sheetScroll}>
          {/* Greeting */}
          <View style={s.greetingRow}>
            <View>
              <Text style={s.greeting}>{greeting()},</Text>
              <Text style={s.name}>{userName}</Text>
            </View>
          </View>

          {/* Selected driver popup */}
          {selectedDriver && (
            <View style={s.driverPopup}>
              <Pressable accessibilityRole="button" accessibilityLabel="Close driver details" style={s.popupClose} onPress={() => setSelectedDriver(null)} hitSlop={8}><X size={14} color={colors.textSecondary} /></Pressable>
              <View style={s.popupRow}>
                <View style={[s.popupAvatar, { borderColor: STATUS_COLOR[selectedDriver.status || 'off_duty'] }]}>
                  <Text style={s.popupInitials}>{initials(selectedDriver.full_name)}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.popupName}>{selectedDriver.full_name}</Text>
                  <Text style={[s.popupStatus, { color: STATUS_COLOR[selectedDriver.status || 'off_duty'] }]}>
                    {(selectedDriver.status || 'off duty').replace(/_/g, ' ')}
                    {selectedDriver.load_status ? ` · ${selectedDriver.load_status.replace(/_/g, ' ')}` : ''}
                  </Text>
                </View>
              </View>
              <View style={s.popupActions}>
                {selectedDriver.phone && (
                  <Pressable accessibilityRole="button" accessibilityLabel={`Call ${selectedDriver.full_name}`} style={({ pressed }) => [s.popupBtn, pressed && { opacity: 0.7 }]} onPress={() => Linking.openURL(`tel:${selectedDriver.phone}`)}>
                    <Phone size={14} color={colors.success} /><Text style={s.popupBtnLabel}>Call</Text>
                  </Pressable>
                )}
                <Pressable accessibilityRole="button" accessibilityLabel={`View ${selectedDriver.full_name}'s profile`} style={({ pressed }) => [s.popupBtn, { flex: 2, backgroundColor: colors.brand }, pressed && { opacity: 0.85 }]}
                  onPress={() => { setSelectedDriver(null); router.push(`/driver/${selectedDriver.id}`); }}>
                  <Text style={[s.popupBtnLabel, { color: colors.white }]}>View Profile</Text><ChevronRight size={14} color={colors.white} />
                </Pressable>
              </View>
            </View>
          )}

          {/* Last poll failed but there is data on screen — say it may be old
              rather than replacing the dashboard. */}
          {stale && (
            <View style={s.staleBar}>
              <Text style={s.staleText}>Can&apos;t reach server — showing last known data</Text>
            </View>
          )}

          {/* KPIs */}
          {stats && (
            <>
              <View style={s.kpiRow}>
                <KPICard label="Active Loads" value={stats.loads.active} icon={<Package size={18} color={colors.info} />} accentColor={colors.info} onPress={() => router.push('/(tabs)/loads')} />
                <KPICard label="Drivers" value={stats.drivers.total} sub={`${stats.drivers.available} avail`} icon={<Users size={18} color={colors.success} />} accentColor={colors.success} onPress={() => router.push('/(tabs)/fleet')} />
              </View>
              <View style={s.kpiRow}>
                <KPICard label="Revenue" value={stats.loads.revenue > 0 ? `$${(stats.loads.revenue / 1000).toFixed(1)}k` : '$0'} sub={`${stats.loads.delivered} delivered`} icon={<DollarSign size={18} color={colors.brandLight} />} accentColor={colors.brand} onPress={() => router.push('/(tabs)/activity')} />
                <KPICard label="Inbox" value={stats.threads.total} sub={`${stats.threads.pending} pending`} icon={<Mail size={18} color={colors.warning} />} accentColor={colors.warning} onPress={() => router.push('/(tabs)/activity')} />
              </View>
            </>
          )}

          {/* Approval Queue */}
          <View style={s.section}>
            <View style={s.sectionHeader}>
              <Zap size={16} color={colors.warning} /><Text style={s.sectionTitle}>Needs Attention</Text>
              {approvals.length > 0 && <View style={s.countBadge}><Text style={s.countText}>{approvals.length}</Text></View>}
            </View>
            {approvals.length === 0 ? (
              <View style={s.emptyCard}><Zap size={24} color={colors.border} /><Text style={s.emptyTitle}>All clear</Text><Text style={s.emptyText}>No pending approvals</Text></View>
            ) : approvals.slice(0, 3).map((item) => (
              <SwipeableRow
                key={item.id}
                borderRadius={16}
                backgroundColor={colors.card}
                left={{
                  icon: <Check size={20} color={colors.white} />,
                  label: 'Approve',
                  color: colors.success,
                  onTrigger: () => confirmApprove(item.id),
                }}
                right={{
                  icon: <X size={20} color={colors.white} />,
                  label: 'Reject',
                  color: colors.error,
                  onTrigger: () => handleReject(item.id),
                }}
              >
                <ApprovalCard item={item} onApprove={() => confirmApprove(item.id)} onReject={() => handleReject(item.id)} onPress={() => router.push(`/thread/${item.thread_id}`)} />
              </SwipeableRow>
            ))}
            {/* The badge counts the whole queue; only three fit here. Without
                this the other six were unreachable from the screen whose job
                they are. */}
            {approvals.length > 3 && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`View all ${approvals.length} approvals`}
                onPress={() => router.push('/(tabs)/activity?tab=approvals')}
                style={({ pressed }) => [s.viewAllRow, pressed && { opacity: 0.7 }]}
              >
                <Text style={s.viewAllText}>View all {approvals.length}</Text>
                <ChevronRight size={15} color={colors.brandLight} />
              </Pressable>
            )}
          </View>

          {/* AI Activity */}
          {inbox.length > 0 && (
            <View style={s.section}>
              <View style={s.sectionHeader}><Zap size={16} color={colors.brandLight} /><Text style={s.sectionTitle}>AI Activity</Text></View>
              {inbox.slice(0, 3).map((thread) => (
                <Pressable key={thread.id} accessibilityRole="button" accessibilityLabel={`Open thread with ${thread.broker_email}`} style={({ pressed }) => [s.activityRow, pressed && { opacity: 0.7 }]} onPress={() => router.push(`/thread/${thread.id}`)}>
                  <View style={[s.activityDot, { backgroundColor: thread.status === 'auto_replied' ? 'rgba(16,185,129,0.12)' : 'rgba(245,158,11,0.12)' }]}>
                    <Mail size={12} color={thread.status === 'auto_replied' ? colors.success : colors.warning} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.activityText} numberOfLines={1}>{thread.status === 'auto_replied' ? 'Auto-replied to ' : 'Pending: '}{thread.broker_email}</Text>
                    <Text style={s.activitySub} numberOfLines={1}>{thread.subject}</Text>
                  </View>
                  <ChevronRight size={14} color={colors.textTertiary} />
                </Pressable>
              ))}
            </View>
          )}

          {/* Quick Actions */}
          <View style={s.section}>
            <Text style={s.sectionTitle}>Quick Actions</Text>
            <View style={s.quickGrid}>
              {[
                { label: 'Create Load', icon: Plus, color: colors.brandLight, route: '/(tabs)/loads' },
                { label: 'Fleet', icon: TruckIcon, color: colors.info, route: '/(tabs)/fleet' },
                { label: 'Payroll', icon: DollarSign, color: colors.success, route: '/(tabs)/activity?tab=settlements' },
                { label: 'Find Loads', icon: FileText, color: colors.warning, route: '/(tabs)/find-loads' },
              ].map((a) => (
                <Pressable key={a.label} accessibilityRole="button" accessibilityLabel={a.label} style={({ pressed }) => [s.quickItem, pressed && { opacity: 0.8 }]}
                  onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push(a.route as never); }}>
                  <View style={[s.quickIcon, { backgroundColor: `${a.color}15` }]}><a.icon size={20} color={a.color} /></View>
                  <Text style={s.quickLabel}>{a.label}</Text>
                  <ChevronRight size={14} color={colors.border} />
                </Pressable>
              ))}
            </View>
          </View>
        </ScrollView>
      </View>
      </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },

  // Map — full width, Uber style
  map: { width: '100%' },
  mapOverlay: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', zIndex: 10 },
  mapBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(0,0,0,0.8)', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20 },
  mapBadgeText: { fontSize: 12, color: colors.textBody, fontWeight: '600' },
  bellBtn: { position: 'relative', backgroundColor: 'rgba(0,0,0,0.8)', width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  bellDot: { position: 'absolute', top: 0, right: 0, backgroundColor: colors.errorStrong, borderRadius: 10, minWidth: 18, height: 18, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3, borderWidth: 2, borderColor: 'rgba(0,0,0,0.8)' },
  bellDotText: { color: colors.white, fontSize: 9, fontWeight: '800' },
  noGpsOverlay: { position: 'absolute', left: 40, right: 40, alignItems: 'center', gap: 6, zIndex: 5 },
  noGpsText: { fontSize: 13, color: colors.textMuted, textAlign: 'center' },

  // Bottom sheet
  sheet: { flex: 1, backgroundColor: colors.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, marginTop: -24 },
  sheetHandle: { alignItems: 'center', paddingVertical: 10, gap: 6 },
  handleBar: { width: 36, height: 4, borderRadius: 2, backgroundColor: colors.border },
  sheetScroll: { paddingHorizontal: 20, paddingBottom: 120 },

  greetingRow: { marginBottom: 16 },
  greeting: { fontSize: 14, color: colors.textSecondary, fontWeight: '500' },
  name: { fontSize: 24, fontWeight: '800', color: colors.textPrimary, letterSpacing: -0.5 },

  // Driver popup
  driverPopup: { backgroundColor: colors.card, borderRadius: 16, padding: 14, marginBottom: 14, borderWidth: 0.5, borderColor: colors.border, position: 'relative' },
  popupClose: { position: 'absolute', top: 8, right: 8, zIndex: 1, width: 24, height: 24, borderRadius: 12, backgroundColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  popupRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  popupAvatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: 'rgba(124,58,237,0.12)', alignItems: 'center', justifyContent: 'center', borderWidth: 2.5 },
  popupInitials: { fontSize: 16, fontWeight: '800', color: colors.brandLight },
  popupName: { fontSize: 16, fontWeight: '800', color: colors.textPrimary, letterSpacing: -0.3 },
  popupStatus: { fontSize: 13, fontWeight: '600', textTransform: 'capitalize', marginTop: 2 },
  popupActions: { flexDirection: 'row', gap: 8 },
  popupBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 42, borderRadius: 12, backgroundColor: colors.surface, borderWidth: 0.5, borderColor: colors.border },
  popupBtnLabel: { fontSize: 14, fontWeight: '700', color: colors.textSecondary },

  kpiRow: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  viewAllRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4,
    paddingVertical: 12, marginTop: 4,
  },
  viewAllText: { fontSize: 13, fontWeight: '700', color: colors.brandLight },
  staleBar: {
    backgroundColor: 'rgba(245,158,11,0.10)',
    borderWidth: 1, borderColor: 'rgba(245,158,11,0.30)',
    borderRadius: 8, paddingVertical: 8, paddingHorizontal: 12, marginBottom: 12,
  },
  staleText: { fontSize: 12, fontWeight: '600', color: colors.warning },
  section: { marginTop: 20 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  sectionTitle: { fontSize: 18, fontWeight: '800', color: colors.textPrimary, letterSpacing: -0.3, flex: 1 },
  countBadge: { backgroundColor: colors.errorStrong, borderRadius: 10, minWidth: 24, height: 24, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  countText: { color: colors.white, fontSize: 12, fontWeight: '800' },
  emptyCard: { backgroundColor: colors.card, borderRadius: 16, padding: 28, alignItems: 'center', borderWidth: 0.5, borderColor: colors.border, gap: 6 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  emptyText: { fontSize: 13, color: colors.textTertiary },
  activityRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 0.5, borderBottomColor: colors.border },
  activityDot: { width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  activityText: { fontSize: 14, fontWeight: '600', color: colors.textBody },
  activitySub: { fontSize: 12, color: colors.textTertiary, marginTop: 2 },
  quickGrid: { gap: 8, marginTop: 4 },
  quickItem: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.card, borderRadius: 14, padding: 14, borderWidth: 0.5, borderColor: colors.border },
  quickIcon: { width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  quickLabel: { fontSize: 15, fontWeight: '700', color: colors.textPrimary, flex: 1 },
});
