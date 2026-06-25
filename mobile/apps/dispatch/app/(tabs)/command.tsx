import React, { useState, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, Alert, Dimensions, Linking } from 'react-native';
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
const STATUS_COLOR: Record<string, string> = { available: '#10B981', on_load: '#3B82F6', off_duty: '#71717A' };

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
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const fetchData = useCallback(async () => {
    try {
      const [s, a, i, d, me] = await Promise.all([getStats(), getApprovals(), getInbox(), getDrivers(), getMe()]);
      setStats(s); setApprovals(a); setInbox(i.slice(0, 5)); setDrivers(d); setUserName(me.full_name?.split(' ')[0] || 'Dispatcher');
      setError(false);
    } catch (err: unknown) {
      if (initialLoading) setError(true);
    } finally {
      setInitialLoading(false);
    }
  }, []);

  // Battery-aware live polling — 8s when active, paused when backgrounded
  useLivePoll(fetchData, 8000);

  const handleApprove = async (id: string) => {
    if (actionLoading) return;
    setActionLoading(id);
    try {
      await approveItem(id);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setApprovals((p) => p.filter((a) => a.id !== id));
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || 'Failed to approve. Please try again.';
      Alert.alert('Approve Failed', msg);
    } finally { setActionLoading(null); }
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
      Alert.alert('Reject Failed', msg);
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
            pinColor={STATUS_COLOR[d.status || 'off_duty'] || '#71717A'}
            onPress={() => { setSelectedDriver(d); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}
          />
        ))}
      </MapView>

      {/* Map overlay badges */}
      <View style={[s.mapOverlay, { top: insets.top + 8 }]}>
        <View style={s.mapBadge}>
          <Navigation size={11} color={driversWithGPS.length > 0 ? '#10B981' : '#F59E0B'} />
          <Text style={s.mapBadgeText}>{driversWithGPS.length} driver{driversWithGPS.length !== 1 ? 's' : ''} live</Text>
        </View>
        <Pressable style={s.bellBtn} onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/(tabs)/activity'); }}>
          <Bell size={18} color="#FAFAFA" />
          {(stats?.approvals.pending ?? 0) > 0 && <View style={s.bellDot}><Text style={s.bellDotText}>{stats!.approvals.pending}</Text></View>}
        </Pressable>
      </View>

      {/* No GPS overlay */}
      {driversWithGPS.length === 0 && mapExpanded && (
        <View style={[s.noGpsOverlay, { top: insets.top + 60 }]}>
          <Navigation size={20} color="#52525B" />
          <Text style={s.noGpsText}>No live GPS — drivers report from the driver app</Text>
        </View>
      )}

      {/* ═══ BOTTOM SHEET ═══ */}
      <View style={s.sheet}>
        {/* Handle + expand/collapse */}
        <Pressable style={s.sheetHandle} onPress={() => { setMapExpanded(!mapExpanded); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}>
          <View style={s.handleBar} />
          {mapExpanded ? <ChevronUp size={16} color="#52525B" /> : <ChevronDown size={16} color="#52525B" />}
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
              <Pressable style={s.popupClose} onPress={() => setSelectedDriver(null)} hitSlop={8}><X size={14} color="#A1A1AA" /></Pressable>
              <View style={s.popupRow}>
                <View style={[s.popupAvatar, { borderColor: STATUS_COLOR[selectedDriver.status || 'off_duty'] }]}>
                  <Text style={s.popupInitials}>{selectedDriver.full_name.split(' ').map(w => w[0]).join('').slice(0, 2)}</Text>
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
                  <Pressable style={({ pressed }) => [s.popupBtn, pressed && { opacity: 0.7 }]} onPress={() => Linking.openURL(`tel:${selectedDriver.phone}`)}>
                    <Phone size={14} color="#10B981" /><Text style={s.popupBtnLabel}>Call</Text>
                  </Pressable>
                )}
                <Pressable style={({ pressed }) => [s.popupBtn, { flex: 2, backgroundColor: '#7c3aed' }, pressed && { opacity: 0.85 }]}
                  onPress={() => { setSelectedDriver(null); router.push(`/driver/${selectedDriver.id}`); }}>
                  <Text style={[s.popupBtnLabel, { color: '#fff' }]}>View Profile</Text><ChevronRight size={14} color="#fff" />
                </Pressable>
              </View>
            </View>
          )}

          {/* KPIs */}
          {stats && (
            <>
              <View style={s.kpiRow}>
                <KPICard label="Active Loads" value={stats.loads.active} icon={<Package size={18} color="#3B82F6" />} accentColor="#3B82F6" onPress={() => router.push('/(tabs)/loads')} />
                <KPICard label="Drivers" value={stats.drivers.total} sub={`${stats.drivers.available} avail`} icon={<Users size={18} color="#10B981" />} accentColor="#10B981" onPress={() => router.push('/(tabs)/fleet')} />
              </View>
              <View style={s.kpiRow}>
                <KPICard label="Revenue" value={stats.loads.revenue > 0 ? `$${(stats.loads.revenue / 1000).toFixed(1)}k` : '$0'} sub={`${stats.loads.delivered} delivered`} icon={<DollarSign size={18} color="#7c3aed" />} accentColor="#7c3aed" onPress={() => router.push('/(tabs)/activity')} />
                <KPICard label="Inbox" value={stats.threads.total} sub={`${stats.threads.pending} pending`} icon={<Mail size={18} color="#F59E0B" />} accentColor="#F59E0B" onPress={() => router.push('/(tabs)/activity')} />
              </View>
            </>
          )}

          {/* Approval Queue */}
          <View style={s.section}>
            <View style={s.sectionHeader}>
              <Zap size={16} color="#F59E0B" /><Text style={s.sectionTitle}>Needs Attention</Text>
              {approvals.length > 0 && <View style={s.countBadge}><Text style={s.countText}>{approvals.length}</Text></View>}
            </View>
            {approvals.length === 0 ? (
              <View style={s.emptyCard}><Zap size={24} color="#27272A" /><Text style={s.emptyTitle}>All clear</Text><Text style={s.emptyText}>No pending approvals</Text></View>
            ) : approvals.slice(0, 3).map((item) => (
              <SwipeableRow
                key={item.id}
                borderRadius={16}
                backgroundColor="#1E1E22"
                left={{
                  icon: <Check size={20} color="#fff" />,
                  label: 'Approve',
                  color: '#10B981',
                  onTrigger: () => handleApprove(item.id),
                }}
                right={{
                  icon: <X size={20} color="#fff" />,
                  label: 'Reject',
                  color: '#EF4444',
                  onTrigger: () => handleReject(item.id),
                }}
              >
                <ApprovalCard item={item} onApprove={() => handleApprove(item.id)} onReject={() => handleReject(item.id)} onPress={() => router.push(`/thread/${item.thread_id}`)} />
              </SwipeableRow>
            ))}
          </View>

          {/* AI Activity */}
          {inbox.length > 0 && (
            <View style={s.section}>
              <View style={s.sectionHeader}><Zap size={16} color="#7c3aed" /><Text style={s.sectionTitle}>AI Activity</Text></View>
              {inbox.slice(0, 3).map((thread) => (
                <Pressable key={thread.id} style={({ pressed }) => [s.activityRow, pressed && { opacity: 0.7 }]} onPress={() => router.push(`/thread/${thread.id}`)}>
                  <View style={[s.activityDot, { backgroundColor: thread.status === 'auto_replied' ? 'rgba(16,185,129,0.12)' : 'rgba(245,158,11,0.12)' }]}>
                    <Mail size={12} color={thread.status === 'auto_replied' ? '#10B981' : '#F59E0B'} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.activityText} numberOfLines={1}>{thread.status === 'auto_replied' ? 'Auto-replied to ' : 'Pending: '}{thread.broker_email}</Text>
                    <Text style={s.activitySub} numberOfLines={1}>{thread.subject}</Text>
                  </View>
                  <ChevronRight size={14} color="#52525B" />
                </Pressable>
              ))}
            </View>
          )}

          {/* Quick Actions */}
          <View style={s.section}>
            <Text style={s.sectionTitle}>Quick Actions</Text>
            <View style={s.quickGrid}>
              {[
                { label: 'Create Load', icon: Plus, color: '#7c3aed', route: '/(tabs)/loads' },
                { label: 'Fleet', icon: TruckIcon, color: '#3B82F6', route: '/(tabs)/fleet' },
                { label: 'Payroll', icon: DollarSign, color: '#10B981', route: '/(tabs)/activity?tab=settlements' },
                { label: 'Find Loads', icon: FileText, color: '#F59E0B', route: '/(tabs)/find-loads' },
              ].map((a) => (
                <Pressable key={a.label} style={({ pressed }) => [s.quickItem, pressed && { opacity: 0.8 }]}
                  onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push(a.route as never); }}>
                  <View style={[s.quickIcon, { backgroundColor: `${a.color}15` }]}><a.icon size={20} color={a.color} /></View>
                  <Text style={s.quickLabel}>{a.label}</Text>
                  <ChevronRight size={14} color="#27272A" />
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
  root: { flex: 1, backgroundColor: '#09090B' },

  // Map — full width, Uber style
  map: { width: '100%' },
  mapOverlay: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', zIndex: 10 },
  mapBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(0,0,0,0.8)', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20 },
  mapBadgeText: { fontSize: 12, color: '#E4E4E7', fontWeight: '600' },
  bellBtn: { position: 'relative', backgroundColor: 'rgba(0,0,0,0.8)', width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  bellDot: { position: 'absolute', top: 0, right: 0, backgroundColor: '#EF4444', borderRadius: 10, minWidth: 18, height: 18, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3, borderWidth: 2, borderColor: 'rgba(0,0,0,0.8)' },
  bellDotText: { color: '#fff', fontSize: 9, fontWeight: '800' },
  noGpsOverlay: { position: 'absolute', left: 40, right: 40, alignItems: 'center', gap: 6, zIndex: 5 },
  noGpsText: { fontSize: 13, color: '#71717A', textAlign: 'center' },

  // Bottom sheet
  sheet: { flex: 1, backgroundColor: '#09090B', borderTopLeftRadius: 24, borderTopRightRadius: 24, marginTop: -24 },
  sheetHandle: { alignItems: 'center', paddingVertical: 10, gap: 6 },
  handleBar: { width: 36, height: 4, borderRadius: 2, backgroundColor: '#27272A' },
  sheetScroll: { paddingHorizontal: 20, paddingBottom: 120 },

  greetingRow: { marginBottom: 16 },
  greeting: { fontSize: 14, color: '#A1A1AA', fontWeight: '500' },
  name: { fontSize: 24, fontWeight: '800', color: '#FAFAFA', letterSpacing: -0.5 },

  // Driver popup
  driverPopup: { backgroundColor: '#1E1E22', borderRadius: 16, padding: 14, marginBottom: 14, borderWidth: 0.5, borderColor: '#27272A', position: 'relative' },
  popupClose: { position: 'absolute', top: 8, right: 8, zIndex: 1, width: 24, height: 24, borderRadius: 12, backgroundColor: '#27272A', alignItems: 'center', justifyContent: 'center' },
  popupRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  popupAvatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: 'rgba(124,58,237,0.12)', alignItems: 'center', justifyContent: 'center', borderWidth: 2.5 },
  popupInitials: { fontSize: 16, fontWeight: '800', color: '#a78bfa' },
  popupName: { fontSize: 16, fontWeight: '800', color: '#FAFAFA', letterSpacing: -0.3 },
  popupStatus: { fontSize: 13, fontWeight: '600', textTransform: 'capitalize', marginTop: 2 },
  popupActions: { flexDirection: 'row', gap: 8 },
  popupBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 42, borderRadius: 12, backgroundColor: '#18181B', borderWidth: 0.5, borderColor: '#27272A' },
  popupBtnLabel: { fontSize: 14, fontWeight: '700', color: '#A1A1AA' },

  kpiRow: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  section: { marginTop: 20 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  sectionTitle: { fontSize: 18, fontWeight: '800', color: '#FAFAFA', letterSpacing: -0.3, flex: 1 },
  countBadge: { backgroundColor: '#EF4444', borderRadius: 10, minWidth: 24, height: 24, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  countText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  emptyCard: { backgroundColor: '#1E1E22', borderRadius: 16, padding: 28, alignItems: 'center', borderWidth: 0.5, borderColor: '#27272A', gap: 6 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: '#FAFAFA' },
  emptyText: { fontSize: 13, color: '#52525B' },
  activityRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 0.5, borderBottomColor: '#27272A' },
  activityDot: { width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  activityText: { fontSize: 14, fontWeight: '600', color: '#E4E4E7' },
  activitySub: { fontSize: 12, color: '#52525B', marginTop: 2 },
  quickGrid: { gap: 8, marginTop: 4 },
  quickItem: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#1E1E22', borderRadius: 14, padding: 14, borderWidth: 0.5, borderColor: '#27272A' },
  quickIcon: { width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  quickLabel: { fontSize: 15, fontWeight: '700', color: '#FAFAFA', flex: 1 },
});
