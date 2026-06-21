import { View, Text, Pressable, useColorScheme, Alert } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import {
  User, Phone, Truck, Globe, Bell, Shield, HelpCircle, LogOut, ChevronRight,
} from 'lucide-react-native'
import { typography, spacing, radius, light, dark, palette } from '@olink/ui'
import { api, useAuthStore } from '@olink/shared'

const MENU = [
  { icon: User,       label: 'Profile',              section: 'account' },
  { icon: Truck,      label: 'Truck Assignment',     section: 'account' },
  { icon: Phone,      label: 'Contact Info',         section: 'account' },
  { icon: Globe,      label: 'Language',             section: 'preferences', value: 'English' },
  { icon: Bell,       label: 'Notifications',        section: 'preferences' },
  { icon: Shield,     label: 'GPS Privacy',          section: 'preferences' },
  { icon: HelpCircle, label: 'Help & Support',       section: 'support' },
]

export default function AccountScreen() {
  const insets = useSafeAreaInsets()
  const scheme = useColorScheme()
  const t = scheme === 'dark' ? dark : light
  const router = useRouter()
  const clearAuth = useAuthStore((s) => s.clearAuth)

  async function handleLogout() {
    Alert.alert('Sign Out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: async () => {
          await api.logout()
          clearAuth()
          router.replace('/(auth)/login')
        },
      },
    ])
  }

  let lastSection = ''

  return (
    <View style={{ flex: 1, backgroundColor: t.surface, paddingTop: insets.top }}>
      <View style={{ paddingHorizontal: spacing.lg, paddingVertical: spacing.lg }}>
        <Text style={{ ...typography.largeTitle, color: t.textPrimary }}>Account</Text>
      </View>

      {/* Avatar card */}
      <View style={{
        marginHorizontal: spacing.lg, marginBottom: spacing.lg,
        backgroundColor: t.card, borderRadius: radius.lg,
        padding: spacing.lg, flexDirection: 'row', alignItems: 'center', gap: spacing.md,
      }}>
        <View style={{
          width: 56, height: 56, borderRadius: 28,
          backgroundColor: `${palette.brand}15`,
          alignItems: 'center', justifyContent: 'center',
        }}>
          <Text style={{ fontSize: 22, fontWeight: '700', color: palette.brand }}>OD</Text>
        </View>
        <View>
          <Text style={{ ...typography.headline, color: t.textPrimary }}>Olink Driver</Text>
          <Text style={{ ...typography.footnote, color: t.textSecondary }}>+1 (202) 555-0100</Text>
        </View>
      </View>

      {/* Menu items */}
      <View style={{ marginHorizontal: spacing.lg }}>
        {MENU.map((item, i) => {
          const showHeader = item.section !== lastSection
          lastSection = item.section
          return (
            <View key={item.label}>
              {showHeader && i > 0 && <View style={{ height: spacing.lg }} />}
              <Pressable
                style={{
                  flexDirection: 'row', alignItems: 'center', gap: spacing.md,
                  backgroundColor: t.card, paddingHorizontal: spacing.lg, paddingVertical: 14,
                  borderTopWidth: i > 0 && !showHeader ? 0.5 : 0,
                  borderTopColor: t.separator,
                  ...(showHeader ? { borderTopLeftRadius: radius.md, borderTopRightRadius: radius.md } : {}),
                  ...(i === MENU.length - 1 || MENU[i + 1]?.section !== item.section
                    ? { borderBottomLeftRadius: radius.md, borderBottomRightRadius: radius.md }
                    : {}),
                }}
              >
                <item.icon size={18} color={t.textSecondary} />
                <Text style={{ ...typography.body, color: t.textPrimary, flex: 1 }}>{item.label}</Text>
                {item.value && <Text style={{ ...typography.subhead, color: t.textTertiary }}>{item.value}</Text>}
                <ChevronRight size={16} color={t.textTertiary} />
              </Pressable>
            </View>
          )
        })}
      </View>

      {/* Sign out */}
      <Pressable
        onPress={handleLogout}
        style={{
          flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
          gap: spacing.sm, marginHorizontal: spacing.lg, marginTop: spacing.xxl,
          backgroundColor: t.card, borderRadius: radius.md,
          paddingVertical: 14,
        }}
      >
        <LogOut size={16} color={palette.error} />
        <Text style={{ ...typography.body, color: palette.error, fontWeight: '600' }}>Sign Out</Text>
      </Pressable>

      <Text style={{ ...typography.caption1, color: t.textTertiary, textAlign: 'center', marginTop: spacing.lg }}>
        Olink Driver v1.0.0
      </Text>
    </View>
  )
}
