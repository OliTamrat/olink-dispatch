import { colors } from '../../src/constants/theme';
import React, { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Tabs } from 'expo-router';
import { Layers, Inbox, Truck, Map, ChartColumn } from 'lucide-react-native';
import useLivePoll from '../../src/hooks/useLivePoll';
import { getApprovals } from '../../src/services/operator';
import SpotlightTabBar from '../../src/components/SpotlightTabBar';

const ICON = 24;
const STROKE = 1.9;

/**
 * Command · Inbox · Loads · Fleet · Business (redesign v5, Spotlight bar).
 * Inbox carries the live count of drafts waiting on you (approvals merged
 * into it). Find Loads stays a route, opened from Business, until the load
 * board is connected. Route names are unchanged so deep links keep working.
 */
export default function TabsLayout() {
  const { t } = useTranslation();
  const [pending, setPending] = useState(0);
  const poll = useCallback(async () => {
    try { setPending((await getApprovals()).length); } catch { /* keep the last count */ }
  }, []);
  useLivePoll(poll, 30000);

  return (
    <Tabs
      tabBar={(props) => <SpotlightTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.textTertiary,
      }}
    >
      <Tabs.Screen
        name="command"
        options={{ title: t('tabs.commandCenter', 'Command'), tabBarIcon: ({ color }) => <Layers size={ICON} color={color} strokeWidth={STROKE} /> }}
      />
      <Tabs.Screen
        name="inbox"
        options={{
          title: t('tabs.inbox', 'Inbox'),
          tabBarBadge: pending > 0 ? pending : undefined,
          tabBarIcon: ({ color }) => <Inbox size={ICON} color={color} strokeWidth={STROKE} />,
        }}
      />
      <Tabs.Screen
        name="loads"
        options={{ title: t('tabs.loads'), tabBarIcon: ({ color }) => <Truck size={ICON} color={color} strokeWidth={STROKE} /> }}
      />
      <Tabs.Screen
        name="fleet"
        options={{ title: t('tabs.fleet'), tabBarIcon: ({ color }) => <Map size={ICON} color={color} strokeWidth={STROKE} /> }}
      />
      <Tabs.Screen
        name="activity"
        options={{ title: t('tabs.business', 'Business'), tabBarIcon: ({ color }) => <ChartColumn size={ICON} color={color} strokeWidth={STROKE} /> }}
      />
      <Tabs.Screen name="find-loads" options={{ href: null }} />
    </Tabs>
  );
}
