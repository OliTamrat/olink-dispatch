import { textSize, leading, colors } from '../../lib/theme';
import { Tabs } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Navigation, Container, Fuel, Wallet, User } from 'lucide-react-native'
import { useTranslation } from 'react-i18next'

// The app is dark-only (every screen is styled on the dark palette), so the
// tab bar must not follow the OS scheme — a light-mode phone used to get a
// white tab bar under black screens.
// One size token rather than arbitrary per-icon values.
const ICON = 24

export default function TabLayout() {
  const tabInset = Math.max(useSafeAreaInsets().bottom, 10)
  const { t } = useTranslation()
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.textTertiary,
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
        tabBarLabelStyle: { fontSize: textSize.min, lineHeight: leading.min, fontWeight: '500', marginTop: 2 },
      }}
    >
      {/* One family (Lucide), one style (outline), one size token. Selection is
          carried by colour, not by swapping to a filled glyph — mixing filled
          and outline at the same level of a bar is the anti-pattern.

          The picks are the most semantically precise ones available rather than
          the generic defaults that shipped: Navigation because Home IS the live
          GPS map, not a static place; Container because this is freight, not a
          parcel; Wallet because a bare currency glyph says nothing about pay. */}
      <Tabs.Screen name="index"   options={{ title: t('tabs.index', 'Home'), tabBarIcon: ({ color }) => <Navigation size={ICON} color={color} /> }} />
      <Tabs.Screen name="loads"   options={{ title: t('tabs.loads', 'Loads'), tabBarIcon: ({ color }) => <Container  size={ICON} color={color} /> }} />
      <Tabs.Screen name="fuel"    options={{ title: t('tabs.fuel', 'Fuel'), tabBarIcon: ({ color }) => <Fuel       size={ICON} color={color} /> }} />
      <Tabs.Screen name="pay"     options={{ title: t('tabs.pay', 'Pay'), tabBarIcon: ({ color }) => <Wallet     size={ICON} color={color} /> }} />
      <Tabs.Screen name="account" options={{ title: t('tabs.account', 'Account'), tabBarIcon: ({ color }) => <User       size={ICON} color={color} /> }} />
    </Tabs>
  )
}
