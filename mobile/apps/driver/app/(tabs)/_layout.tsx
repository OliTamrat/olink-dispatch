import { Tabs } from 'expo-router'
import { Navigation, Container, Fuel, Wallet, User } from 'lucide-react-native'
import { useTranslation } from 'react-i18next'
import { colors } from '../../lib/theme'
import LiquidNotchTabBar from '../../components/LiquidNotchTabBar'

// One size token rather than arbitrary per-icon values.
const ICON = 24

/**
 * Drive · Loads · Fuel · Pay · Me (redesign v5, Liquid Notch bar).
 * The app is dark-only, so the bar is drawn on the dark palette and never
 * follows the OS scheme. Route names are unchanged so deep links keep working.
 */
export default function TabLayout() {
  const { t } = useTranslation()
  return (
    <Tabs
      tabBar={(props) => <LiquidNotchTabBar {...props} />}
      screenOptions={{
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.textTertiary,
        headerShown: false,
      }}
    >
      {/* One family (Lucide), one style (outline), one size token. Navigation
          because Drive IS the live GPS map; Container because this is freight,
          not a parcel; Wallet because a bare currency glyph says nothing about pay. */}
      <Tabs.Screen name="index"   options={{ title: t('tabs.drive', 'Drive'), tabBarIcon: ({ color }) => <Navigation size={ICON} color={color} /> }} />
      <Tabs.Screen name="loads"   options={{ title: t('tabs.loads', 'Loads'), tabBarIcon: ({ color }) => <Container  size={ICON} color={color} /> }} />
      <Tabs.Screen name="fuel"    options={{ title: t('tabs.fuel', 'Fuel'), tabBarIcon: ({ color }) => <Fuel       size={ICON} color={color} /> }} />
      <Tabs.Screen name="pay"     options={{ title: t('tabs.pay', 'Pay'), tabBarIcon: ({ color }) => <Wallet     size={ICON} color={color} /> }} />
      <Tabs.Screen name="account" options={{ title: t('tabs.me', 'Me'), tabBarIcon: ({ color }) => <User       size={ICON} color={color} /> }} />
    </Tabs>
  )
}
