import { toast } from '../../src/components/Toast';
import { colors, fonts } from '../../src/constants/theme';
import React, { useEffect, useState } from 'react';
import { View, StyleSheet, ScrollView, Linking, ActivityIndicator } from 'react-native';
import Text from '../../src/components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Phone, MessageSquare, Send, UserX } from 'lucide-react-native';
import StatusBadge from '../../src/components/StatusBadge';
import { Screen, BackBar, Avatar, Button, SectionLabel, Panel, InfoRow, EmptyState, GUTTER } from '../../src/components/ui';
import { timeAgo } from '../../src/lib/format';
import { getDrivers, inviteDriver } from '../../src/services/operator';
import type { Driver } from '../../src/types';

const RING: Record<string, string> = { available: colors.success, on_load: colors.accent, off_duty: colors.border };

/** A driver's profile: who they are, how to reach them, CDL, and where they are. */
export default function DriverDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const [driver, setDriver] = useState<Driver | null>(null);
  const [loading, setLoading] = useState(true);
  const [inviting, setInviting] = useState(false);

  useEffect(() => {
    getDrivers().then((all) => setDriver(all.find((d) => d.id === id) || null)).catch(() => {}).finally(() => setLoading(false));
  }, [id]);

  const handleInvite = async () => {
    if (!driver) return;
    setInviting(true);
    try {
      await inviteDriver(driver.id);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.success(`App invite sent to ${driver.full_name}.`);
    } catch { toast.error('Could not send the invite. Try again.'); }
    finally { setInviting(false); }
  };

  if (loading) {
    return <Screen><View style={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER }}><BackBar /><ActivityIndicator color={colors.accent} style={{ marginTop: 80 }} /></View></Screen>;
  }
  if (!driver) {
    return (
      <Screen>
        <View style={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER }}>
          <BackBar />
          <EmptyState icon={UserX} title="Driver not found" body="They may have been removed from the fleet." />
        </View>
      </Screen>
    );
  }

  const status = driver.status || 'off_duty';
  const hasGPS = driver.lat != null && driver.lng != null;

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: 60 }} showsVerticalScrollIndicator={false}>
        <BackBar label="Driver" />
        <View style={s.hero}>
          <Avatar name={driver.full_name} size={72} ring={RING[status] ?? colors.border} />
          <Text style={s.name}>{driver.full_name}</Text>
          <View style={s.metaRow}>
            <StatusBadge status={status} />
            {driver.last_ping ? <Text style={s.meta}>GPS {timeAgo(driver.last_ping)} ago</Text> : <Text style={s.meta}>No GPS yet</Text>}
          </View>
        </View>

        <View style={s.actions}>
          {driver.phone ? <Button label="Call" variant="secondary" icon={Phone} style={{ flex: 1 }} onPress={() => Linking.openURL(`tel:${driver.phone}`)} /> : null}
          {driver.phone ? <Button label="Text" variant="secondary" icon={MessageSquare} style={{ flex: 1 }} onPress={() => Linking.openURL(`sms:${driver.phone}`)} /> : null}
          <Button label="Send app invite" variant="ghost" icon={Send} style={{ flex: 1.6 }} loading={inviting} onPress={handleInvite} />
        </View>

        <SectionLabel>Contact</SectionLabel>
        <Panel>
          <InfoRow label="Phone" value={driver.phone || '—'} />
          <InfoRow label="Email" value={driver.email || '—'} />
          <InfoRow label="Language" value={driver.preferred_language === 'es' ? 'Español' : 'English'} />
        </Panel>

        <SectionLabel>License and ELD</SectionLabel>
        <Panel>
          <InfoRow label="CDL" value={driver.cdl_number || '—'} mono />
          <InfoRow label="State" value={driver.cdl_state || '—'} />
          <InfoRow label="Expires" value={driver.cdl_expiry || '—'} />
          <InfoRow label="ELD" value={driver.eld_provider || 'Phone GPS'} />
        </Panel>

        {hasGPS ? (
          <>
            <SectionLabel>Location</SectionLabel>
            <Panel>
              {driver.load_status ? <InfoRow label="Load" value={driver.load_status.replace(/_/g, ' ')} valueColor={colors.accent} /> : null}
              <InfoRow label="Position" value={`${driver.lat!.toFixed(4)}, ${driver.lng!.toFixed(4)}`} mono />
              <InfoRow label="Last update" value={driver.last_ping ? `${timeAgo(driver.last_ping)} ago` : '—'} />
            </Panel>
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const s = StyleSheet.create({
  hero: { alignItems: 'center', gap: 10, marginTop: 12, marginBottom: 20 },
  name: { fontFamily: fonts.display, fontSize: 32, color: colors.textPrimary, textAlign: 'center' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  meta: { fontSize: 12.5, color: colors.textMuted },
  actions: { flexDirection: 'row', gap: 8 },
});
