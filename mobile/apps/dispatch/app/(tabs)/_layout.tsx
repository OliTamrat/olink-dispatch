import { colors } from '../../src/constants/theme';
import React, { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Home, CheckCircle2, Package, Users, MoreHorizontal } from 'lucide-react-native';
import useLivePoll from '../../src/hooks/useLivePoll';
import { getApprovals } from '../../src/services/operator';

/**
 * Home · Approvals · Loads · Fleet · More (ADR-0017). Approvals is the screen
 * that earns money, so it has its own tab and a live count. Find Loads stays
 * a route (opened from Home) until the load board is connected.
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
        tabBarLabelStyle: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
        tabBarBadgeStyle: {
          backgroundColor: colors.accent,
          color: colors.accentInk,
          fontSize: 11,
          fontWeight: '700',
          minWidth: 17,
          height: 17,
          lineHeight: 16,
        },
      }}
    >
      <Tabs.Screen
        name="command"
        options={{ title: t('tabs.home'), tabBarIcon: ({ color, size }) => <Home size={size - 2} color={color} strokeWidth={1.8} /> }}
      />
      <Tabs.Screen
        name="approvals"
        options={{
          title: t('tabs.approvals'),
          tabBarBadge: pending > 0 ? pending : undefined,
          tabBarIcon: ({ color, size }) => <CheckCircle2 size={size - 2} color={color} strokeWidth={1.8} />,
        }}
      />
      <Tabs.Screen
        name="loads"
        options={{ title: t('tabs.loads'), tabBarIcon: ({ color, size }) => <Package size={size - 2} color={color} strokeWidth={1.8} /> }}
      />
      <Tabs.Screen
        name="fleet"
        options={{ title: t('tabs.fleet'), tabBarIcon: ({ color, size }) => <Users size={size - 2} color={color} strokeWidth={1.8} /> }}
      />
      <Tabs.Screen
        name="activity"
        options={{ title: t('tabs.more'), tabBarIcon: ({ color, size }) => <MoreHorizontal size={size - 2} color={color} strokeWidth={1.8} /> }}
      />
      <Tabs.Screen name="find-loads" options={{ href: null }} />
    </Tabs>
  );
}
