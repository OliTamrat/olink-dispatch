import { View, Text, useColorScheme } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Package } from 'lucide-react-native'
import { typography, spacing, light, dark } from '@olink/ui'

export default function LoadsScreen() {
  const insets = useSafeAreaInsets()
  const scheme = useColorScheme()
  const t = scheme === 'dark' ? dark : light

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top }}>
      <View style={{ paddingHorizontal: spacing.lg, paddingVertical: spacing.lg }}>
        <Text style={{ ...typography.largeTitle, color: t.textPrimary }}>Loads</Text>
      </View>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md }}>
        <Package size={40} color={t.textTertiary} />
        <Text style={{ ...typography.headline, color: t.textSecondary }}>No loads assigned</Text>
        <Text style={{ ...typography.footnote, color: t.textTertiary }}>
          Your dispatcher will assign loads to you
        </Text>
      </View>
    </View>
  )
}
