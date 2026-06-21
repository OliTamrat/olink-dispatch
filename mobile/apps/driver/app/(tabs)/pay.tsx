import { View, Text, useColorScheme } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { DollarSign } from 'lucide-react-native'
import { typography, spacing, light, dark, palette } from '@olink/ui'

export default function PayScreen() {
  const insets = useSafeAreaInsets()
  const scheme = useColorScheme()
  const t = scheme === 'dark' ? dark : light

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top }}>
      <View style={{ paddingHorizontal: spacing.lg, paddingVertical: spacing.lg }}>
        <Text style={{ ...typography.largeTitle, color: t.textPrimary }}>Pay</Text>
      </View>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md }}>
        <Text style={{ fontSize: 48, fontWeight: '700', color: t.textPrimary }}>$0.00</Text>
        <Text style={{ ...typography.footnote, color: t.textTertiary }}>
          Current period earnings
        </Text>
      </View>
    </View>
  )
}
