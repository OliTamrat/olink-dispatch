import { colors } from '../../lib/theme';
import { Tabs } from 'expo-router'
import {
  HomeIcon, LoadsIcon, FuelIcon, PayIcon, AccountIcon,
} from '../../components/TabIcons'

// The app is dark-only (every screen is styled on the dark palette), so the
// tab bar must not follow the OS scheme — a light-mode phone used to get a
// white tab bar under black screens.
export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.brandLight,
        tabBarInactiveTintColor: colors.textTertiary,
        headerShown: false,
        tabBarStyle: {
          backgroundColor: colors.bg,
          borderTopColor: colors.border,
          borderTopWidth: 0.5,
          height: 85,
          paddingTop: 8,
          paddingBottom: 28,
        },
        tabBarLabelStyle: { fontSize: 10, fontWeight: '600', marginTop: 2 },
      }}
    >
      <Tabs.Screen name="index"   options={{ title: 'Home',    tabBarIcon: p => <HomeIcon    {...p} size={24} /> }} />
      <Tabs.Screen name="loads"   options={{ title: 'Loads',   tabBarIcon: p => <LoadsIcon   {...p} size={24} /> }} />
      <Tabs.Screen name="fuel"    options={{ title: 'Fuel',    tabBarIcon: p => <FuelIcon    {...p} size={24} /> }} />
      <Tabs.Screen name="pay"     options={{ title: 'Pay',     tabBarIcon: p => <PayIcon     {...p} size={24} /> }} />
      <Tabs.Screen name="account" options={{ title: 'Account', tabBarIcon: p => <AccountIcon {...p} size={24} /> }} />
    </Tabs>
  )
}
