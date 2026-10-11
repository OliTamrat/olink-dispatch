import { colors } from '../../src/constants/theme';
import React, { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Navigation, Inbox, Package, Users, Briefcase } from 'lucide-react-native';
import useLivePoll from '../../src/hooks/useLivePoll';
import { getApprovals } from '../../src/services/operator';

/**
 * Map · Inbox · Loads · Fleet · Business (ADR-0020). Inbox carries the live
 * count of drafts waiting on you (approvals merged into it). Find Loads stays
 * a route, opened from Business, until the load board is connected.
 */
export default function TabsLayout() {
  const { t } = useTranslation();
  const tabInset = Math.max(useSafeAreaInsets().bottom, 10);
  const [pending, setPending] = useState(0);
  const poll = useCallback(async () => {
    try { setPending((await getApprovals()).length); } catch { /* keep the last count */ }
  }, []);
  useLivePoll(poll, 30000);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: colors.bg,
          borderTopColor: colors.border,
          borderTopWidth: 0.5,
          // Room for the icon and a full label line above the home indicator:
          // a fixed 86/30 left 48pt and cut the bottom off "Home" and "Approvals".
          height: 64 + tabInset,
          paddingTop: 8,
          paddingBottom: tabInset,
        },
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.textTertiary,
        tabBarLabelStyle: { fontSize: 13, lineHeight: 17, fontWeight: '500' },
        tabBarBadgeStyle: {
          backgroundColor: colors.warning,
          color: colors.bg,
          fontSize: 12,
          fontWeight: '700',
          minWidth: 20,
          height: 20,
          lineHeight: 19,
        },
      }}
    >
      <Tabs.Screen
        name="command"
        options={{ title: t('tabs.map', 'Map'), tabBarIcon: ({ color }) => <Navigation size={25} color={color} strokeWidth={1.9} /> }}
      />
      <Tabs.Screen
        name="inbox"
        options={{
          title: t('tabs.inbox', 'Inbox'),
          tabBarBadge: pending > 0 ? pending : undefined,
          tabBarIcon: ({ color }) => <Inbox size={25} color={color} strokeWidth={1.9} />,
        }}
      />
      <Tabs.Screen
        name="loads"
        options={{ title: t('tabs.loads'), tabBarIcon: ({ color }) => <Package size={25} color={color} strokeWidth={1.9} /> }}
      />
      <Tabs.Screen
        name="fleet"
        options={{ title: t('tabs.fleet'), tabBarIcon: ({ color }) => <Users size={25} color={color} strokeWidth={1.9} /> }}
      />
      <Tabs.Screen
        name="activity"
        options={{ title: t('tabs.business', 'Business'), tabBarIcon: ({ color }) => <Briefcase size={25} color={color} strokeWidth={1.9} /> }}
      />
      <Tabs.Screen name="find-loads" options={{ href: null }} />
    </Tabs>
  );
}
