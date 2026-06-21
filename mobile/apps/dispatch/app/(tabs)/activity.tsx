import { View, Text, useColorScheme } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Activity } from 'lucide-react-native'
import { typography, spacing, light, dark } from '@olink/ui'

export default function ActivityScreen() {
  const insets = useSafeAreaInsets()
  const scheme = useColorScheme()
  const t = scheme === 'dark' ? dark : light

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top }}>
      <View style={{ paddingHorizontal: spacing.lg, paddingVertical: spacing.lg }}>
        <Text style={{ ...typography.largeTitle, color: t.textPrimary }}>Activity</Text>
      </View>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md }}>
        <Activity size={40} color={t.textTertiary} />
        <Text style={{ ...typography.headline, color: t.textSecondary }}>Inbox, Approvals & Loads</Text>
        <Text style={{ ...typography.footnote, color: t.textTertiary, textAlign: 'center', paddingHorizontal: spacing.xxxl }}>
          View email threads, review AI drafts, manage loads — all in one place
        </Text>
      </View>
    </View>
  )
}
