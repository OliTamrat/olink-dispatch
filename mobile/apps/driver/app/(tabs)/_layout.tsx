import { Tabs } from 'expo-router'
import { useColorScheme } from '@/components/useColorScheme'
import { MapPin, Package, Fuel, DollarSign, User } from 'lucide-react-native'

export default function TabLayout() {
  const colorScheme = useColorScheme()
  const isDark = colorScheme === 'dark'

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: isDark ? '#a78bfa' : '#7c3aed',
        tabBarInactiveTintColor: isDark ? '#52525b' : '#9CA3AF',
        headerShown: false,
        tabBarStyle: {
          backgroundColor: isDark ? '#09090B' : '#FFFFFF',
          borderTopColor: isDark ? '#27272A' : '#E5E7EB',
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
