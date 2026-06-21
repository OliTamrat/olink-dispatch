import { View, Text, useColorScheme } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Search } from 'lucide-react-native'
import { Input, typography, spacing, light, dark, palette } from '@olink/ui'

export default function FindLoadsScreen() {
  const insets = useSafeAreaInsets()
  const scheme = useColorScheme()
  const t = scheme === 'dark' ? dark : light

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top }}>
      <View style={{ paddingHorizontal: spacing.lg, paddingVertical: spacing.lg }}>
        <Text style={{ ...typography.largeTitle, color: t.textPrimary }}>Find Loads</Text>
        <Input
          placeholder="Reefer loads from Chicago, $3+ per mile..."
          icon={<Search size={18} color="#9CA3AF" />}
          containerStyle={{ marginTop: spacing.lg }}
        />
      </View>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md }}>
        <Search size={40} color={t.textTertiary} />
        <Text style={{ ...typography.headline, color: t.textSecondary }}>AI Load Finder</Text>
        <Text style={{ ...typography.footnote, color: t.textTertiary, textAlign: 'center', paddingHorizontal: spacing.xxxl }}>
          Search load boards using natural language. AI ranks by profitability and drafts broker emails.
        </Text>
      </View>
    </View>
  )
}
