import { colors } from '../../lib/theme';
import { Tabs } from 'expo-router'
import { MapPin, Package, Fuel, DollarSign, User } from 'lucide-react-native'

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
        tabBarLabelStyle: { fontSize: 10, fontWeight: '600' },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: ({ color }) => <MapPin size={22} color={color} /> }} />
      <Tabs.Screen name="loads" options={{ title: 'Loads', tabBarIcon: ({ color }) => <Package size={22} color={color} /> }} />
      <Tabs.Screen name="fuel" options={{ title: 'Fuel', tabBarIcon: ({ color }) => <Fuel size={22} color={color} /> }} />
      <Tabs.Screen name="pay" options={{ title: 'Pay', tabBarIcon: ({ color }) => <DollarSign size={22} color={color} /> }} />
      <Tabs.Screen name="account" options={{ title: 'Account', tabBarIcon: ({ color }) => <User size={22} color={color} /> }} />
    </Tabs>
  )
}
