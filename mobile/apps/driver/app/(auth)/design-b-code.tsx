// Design option B, code screen: the truck moves along the route. Review only: nothing is sent.
import { useState } from 'react'
import { View, StyleSheet, KeyboardAvoidingView, Platform, ScrollView, Pressable, useWindowDimensions } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ChevronLeft } from 'lucide-react-native'
import Text from '../../components/AppText'
import { Screen } from '../../components/ui'
import { CodeBoxes, GoButton, RouteArt, Eyebrow, display, formatUs, useCountdown } from '@/components/designs/kit'
import { colors } from '../../lib/theme'

export default function DesignBCode() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const hero = Math.round(Math.min(Math.max(height * 0.3, 200), 270))
  const { phone = '4045550187', code: pre } = useLocalSearchParams<{ phone: string; code?: string }>()
  const [code, setCode] = useState(pre ?? '')
  const [wait, restart] = useCountdown(30)
  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" bounces={false} contentContainerStyle={{ flexGrow: 1 }}>
          <View style={{ height: hero }}>
            <RouteArt height={hero} progress={0.86} style={StyleSheet.absoluteFill} />
            <View style={[s.heroIn, { paddingTop: insets.top + 6 }]}>
              <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} style={s.back}><ChevronLeft size={22} color={colors.textPrimary} /></Pressable>
              <View><Eyebrow>Step 2 of 2</Eyebrow><Text style={[display(30), { marginTop: 8 }]}>Almost there</Text></View>
            </View>
          </View>
          <View style={[s.sheet, { paddingBottom: insets.bottom + 18 }]}>
            <Text style={display(22)}>Enter the code</Text>
            <Text style={s.sub}>Sent to <Text style={s.phone}>{formatUs(phone)}</Text>. Your phone may fill it in.</Text>
            <CodeBoxes code={code} onChange={setCode} style={{ marginTop: 20 }} />
            <GoButton label="Continue" onPress={() => {}} style={{ marginTop: 18 }} />
            <View style={s.row}>
              {wait > 0 ? <Text style={s.muted}>{`Text me again in 0:${String(wait).padStart(2, '0')}`}</Text>
                : <Pressable accessibilityRole="button" onPress={restart} hitSlop={10}><Text style={s.link}>Text me again</Text></Pressable>}
              <Text style={s.muted}>·</Text>
              <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={10}><Text style={s.link}>Change number</Text></Pressable>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  )
}

const s = StyleSheet.create({
  heroIn: { flex: 1, paddingHorizontal: 20, paddingBottom: 38, justifyContent: 'space-between' },
  back: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' },
  sheet: { flex: 1, marginTop: -24, paddingHorizontal: 24, paddingTop: 24, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: '#12141A', borderTopWidth: 1, borderColor: '#26282F' },
  sub: { fontSize: 15, lineHeight: 21, color: colors.textMuted, marginTop: 6 },
  phone: { color: colors.textPrimary, fontWeight: '600' },
  row: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10, marginTop: 20, minHeight: 44 },
  muted: { fontSize: 14.5, color: colors.textMuted },
  link: { fontSize: 14.5, fontWeight: '600', color: colors.accent },
})
