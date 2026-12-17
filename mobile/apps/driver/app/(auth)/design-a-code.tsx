// Design option A, code screen. Review only: nothing is sent.
import { useState } from 'react'
import { View, StyleSheet, KeyboardAvoidingView, Platform, ScrollView, Pressable } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Text from '../../components/AppText'
import { Screen, BackBar } from '../../components/ui'
import { CodeBoxes, GoButton, Card, Eyebrow, display, formatUs, useCountdown } from '@/components/designs/kit'
import { colors } from '../../lib/theme'

export default function DesignACode() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { phone = '4045550187', code: pre } = useLocalSearchParams<{ phone: string; code?: string }>()
  const [code, setCode] = useState(pre ?? '')
  const [wait, restart] = useCountdown(30)
  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[s.inner, { paddingTop: insets.top + 6, paddingBottom: insets.bottom + 20 }]}>
          <BackBar />
          <Eyebrow style={{ marginTop: 22 }}>Step 2 of 2</Eyebrow>
          <Text style={[display(30), { marginTop: 10 }]}>Enter the code</Text>
          <Text style={s.sub}>We texted 6 digits to <Text style={s.phone}>{formatUs(phone)}</Text>. Your phone may fill it in for you.</Text>
          <Card style={{ marginTop: 22 }}>
            <View style={{ padding: 16 }}>
              <CodeBoxes code={code} onChange={setCode} />
              <GoButton label="Continue" onPress={() => {}} style={{ marginTop: 14 }} />
            </View>
          </Card>
          <View style={s.row}>
            <Text style={s.muted}>{wait > 0 ? `Text me again in 0:${String(wait).padStart(2, '0')}` : "Didn't get it?"}</Text>
            {wait > 0 ? null : <Pressable accessibilityRole="button" onPress={restart} hitSlop={10}><Text style={s.link}>Text me again</Text></Pressable>}
          </View>
          <Pressable accessibilityRole="button" onPress={() => router.back()} style={s.change}><Text style={s.link}>Wrong number? Change it</Text></Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  )
}

const s = StyleSheet.create({
  inner: { flexGrow: 1, paddingHorizontal: 20 },
  sub: { fontSize: 15.5, lineHeight: 22, color: colors.textMuted, marginTop: 8 },
  phone: { color: colors.textPrimary, fontWeight: '600' },
  row: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginTop: 22, minHeight: 24 },
  muted: { fontSize: 14.5, color: colors.textMuted },
  link: { fontSize: 14.5, fontWeight: '600', color: colors.accent },
  change: { alignSelf: 'center', minHeight: 48, justifyContent: 'center', marginTop: 6 },
})
