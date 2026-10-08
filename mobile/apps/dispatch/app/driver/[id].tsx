import { toast } from '../../src/components/Toast';
import { initials } from '../../src/lib/initials';
import { colors } from '../../src/constants/theme';
import React, { useEffect, useState } from 'react';
import { View, StyleSheet, ScrollView, Pressable, Linking, ActivityIndicator } from 'react-native';
import Text from '../../src/components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { ArrowLeft, Phone, MessageSquare, Navigation, Send, Shield, TruckIcon, Calendar } from 'lucide-react-native';
import StatusBadge from '../../src/components/StatusBadge';
import { getDrivers, inviteDriver } from '../../src/services/operator';
import type { Driver } from '../../src/types';

export default function DriverDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [driver, setDriver] = useState<Driver | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getDrivers().then((all) => {
      setDriver(all.find((d) => d.id === id) || null);
    }).catch(() => {}).finally(() => setLoading(false));
  }, [id]);

  const handleCall = () => { if (driver?.phone) Linking.openURL(`tel:${driver.phone}`); };
  const handleSMS = () => { if (driver?.phone) Linking.openURL(`sms:${driver.phone}`); };
  const handleInvite = async () => {
    if (!driver) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    try { await inviteDriver(driver.id); toast.success('Sent: ' + `Invite sent to ${driver.full_name}`); }
    catch { toast.error('Failed to send invite'); }
  };

  const driverInitials = driver ? initials(driver.full_name) : '';
  const statusColor = driver?.status === 'available' ? colors.success : driver?.status === 'on_load' ? colors.info : colors.textMuted;
  const hasGPS = driver?.lat != null && driver?.lng != null;

  if (loading) return <View style={[s.root, { paddingTop: insets.top }]}><ActivityIndicator color={colors.brandLight} size="large" style={{ marginTop: 100 }} /></View>;
  if (!driver) return <View style={[s.root, { paddingTop: insets.top }]}><Text style={s.errorText}>Driver not found</Text></View>;

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} hitSlop={12}><ArrowLeft size={24} color={colors.textPrimary} /></Pressable>
        <Text style={s.headerTitle}>Driver</Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
        {/* Profile Hero */}
        <View style={s.hero}>
          <View style={[s.avatar, { borderColor: statusColor }]}>
            <Text style={s.avatarText}>{driverInitials}</Text>
          </View>
          <View style={[s.statusRing, { backgroundColor: statusColor }]} />
          <Text style={s.name}>{driver.full_name}</Text>
          <StatusBadge status={driver.status || 'off_duty'} />
          {hasGPS && (
            <View style={s.gpsBadge}>
              <Navigation size={10} color={colors.success} />
              <Text style={s.gpsText}>GPS Active</Text>
            </View>
          )}
        </View>

        {/* Action Buttons */}
        <View style={s.actionRow}>
          {driver.phone && (
            <Pressable style={({ pressed }) => [s.actionBtn, pressed && { opacity: 0.8 }]} onPress={handleCall}>
              <Phone size={18} color={colors.success} />
              <Text style={s.actionLabel}>Call</Text>
            </Pressable>
          )}
          {driver.phone && (
            <Pressable style={({ pressed }) => [s.actionBtn, pressed && { opacity: 0.8 }]} onPress={handleSMS}>
              <MessageSquare size={18} color={colors.info} />
              <Text style={s.actionLabel}>Message</Text>
            </Pressable>
          )}
          <Pressable style={({ pressed }) => [s.actionBtn, pressed && { opacity: 0.8 }]} onPress={handleInvite}>
            <Send size={18} color={colors.brandLight} />
            <Text style={s.actionLabel}>Invite</Text>
          </Pressable>
        </View>

        {/* Info Cards */}
        <View style={s.infoCard}>
          <Text style={s.cardTitle}>Contact</Text>
          {[
            { label: 'Phone', value: driver.phone || '—' },
            { label: 'Email', value: driver.email || '—' },
            { label: 'Language', value: driver.preferred_language || 'English' },
          ].map((row) => (
            <View key={row.label} style={s.infoRow}>
              <Text style={s.infoLabel}>{row.label}</Text>
              <Text style={s.infoValue}>{row.value}</Text>
            </View>
          ))}
        </View>

        <View style={s.infoCard}>
          <Text style={s.cardTitle}>CDL & Equipment</Text>
          {[
            { label: 'CDL Number', value: driver.cdl_number || '—' },
            { label: 'CDL State', value: driver.cdl_state || '—' },
            { label: 'CDL Expiry', value: driver.cdl_expiry || '—' },
            { label: 'ELD Provider', value: driver.eld_provider || '—' },
          ].map((row) => (
            <View key={row.label} style={s.infoRow}>
              <Text style={s.infoLabel}>{row.label}</Text>
              <Text style={s.infoValue}>{row.value}</Text>
            </View>
          ))}
        </View>

        {hasGPS && (
          <View style={s.infoCard}>
            <Text style={s.cardTitle}>Location</Text>
            <View style={s.infoRow}><Text style={s.infoLabel}>Lat</Text><Text style={s.infoValue}>{driver.lat?.toFixed(4)}</Text></View>
            <View style={s.infoRow}><Text style={s.infoLabel}>Lng</Text><Text style={s.infoValue}>{driver.lng?.toFixed(4)}</Text></View>
            {driver.load_status && <View style={s.infoRow}><Text style={s.infoLabel}>Load Status</Text><Text style={[s.infoValue, { color: colors.brandLight }]}>{driver.load_status.replace(/_/g, ' ')}</Text></View>}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  errorText: { color: colors.error, textAlign: 'center', marginTop: 100, fontSize: 16 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 12 },
  headerTitle: { flex: 1, fontSize: 20, fontWeight: '800', color: colors.textPrimary, textAlign: 'center' },
  scroll: { paddingHorizontal: 20, paddingBottom: 40 },

  hero: { alignItems: 'center', marginBottom: 24, paddingTop: 8, gap: 8 },
  avatar: { width: 80, height: 80, borderRadius: 40, backgroundColor: 'rgba(124,58,237,0.12)', alignItems: 'center', justifyContent: 'center', borderWidth: 3 },
  avatarText: { fontSize: 28, fontWeight: '800', color: colors.brandLight },
  statusRing: { width: 14, height: 14, borderRadius: 7, marginTop: -18, marginLeft: 56, borderWidth: 3, borderColor: colors.bg },
  name: { fontSize: 24, fontWeight: '800', color: colors.textPrimary, letterSpacing: -0.3 },
  gpsBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(16,185,129,0.12)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  gpsText: { fontSize: 12, fontWeight: '600', color: colors.success },

  actionRow: { flexDirection: 'row', gap: 10, marginBottom: 24 },
  actionBtn: { flex: 1, alignItems: 'center', gap: 6, backgroundColor: colors.card, borderRadius: 14, paddingVertical: 14, borderWidth: 0.5, borderColor: colors.border },
  actionLabel: { fontSize: 12, fontWeight: '600', color: colors.textSecondary },

  infoCard: { backgroundColor: colors.card, borderRadius: 16, padding: 16, borderWidth: 0.5, borderColor: colors.border, marginBottom: 12 },
  cardTitle: { fontSize: 15, fontWeight: '800', color: colors.textPrimary, marginBottom: 12, letterSpacing: -0.2 },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, borderBottomWidth: 0.5, borderBottomColor: colors.border },
  infoLabel: { fontSize: 14, color: colors.textMuted },
  infoValue: { fontSize: 14, fontWeight: '600', color: colors.textBody },
});
