// Design option C, code screen: big boxes, the button where the thumb is. Review only: nothing is sent.
import { useState } from 'react'
import { View, StyleSheet, KeyboardAvoidingView, Platform, ScrollView, Pressable } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ChevronLeft, MessageSquareText } from 'lucide-react-native'
import Text from '../../components/AppText'
import { Screen } from '../../components/ui'
import { CodeBoxes, GoButton, Eyebrow, display, formatUs, useCountdown } from '@/components/designs/kit'
import { colors, fonts } from '../../lib/theme'

export default function DesignCCode() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { phone = '4045550187', code: pre } = useLocalSearchParams<{ phone: string; code?: string }>()
  const [code, setCode] = useState(pre ?? '')
  const [wait, restart] = useCountdown(30)
  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[s.inner, { paddingTop: insets.top + 6, paddingBottom: insets.bottom + 16 }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} style={s.back}><ChevronLeft size={22} color={colors.textPrimary} /></Pressable>
          <View style={s.mid}>
            <View style={s.icon}><MessageSquareText size={30} color={colors.accent} /></View>
            <Eyebrow center>Step 2 of 2</Eyebrow>
            <Text style={[display(30), { textAlign: 'center', marginTop: 10 }]}>Check your texts</Text>
            <Text style={s.sub}>Enter the 6-digit code we sent to</Text>
            <Pressable accessibilityRole="button" accessibilityHint="Change the number" onPress={() => router.back()} style={s.pill}>
              <Text style={s.pillText}>{formatUs(phone)}</Text><Text style={s.pillEdit}>Edit</Text>
            </Pressable>
            <CodeBoxes code={code} onChange={setCode} size="xl" style={{ marginTop: 26, alignSelf: 'stretch' }} />
          </View>
          <GoButton label="Continue" onPress={() => {}} />
          <Pressable accessibilityRole="button" disabled={wait > 0} onPress={restart} style={s.again}>
            <Text style={[s.againText, wait > 0 && { color: colors.textMuted, fontWeight: '500' }]}>{wait > 0 ? `Text me again in 0:${String(wait).padStart(2, '0')}` : 'Text me again'}</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  )
}

const s = StyleSheet.create({
  inner: { flexGrow: 1, paddingHorizontal: 20 },
  back: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.06)', alignItems: 'center', justifyContent: 'center' },
  mid: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 20 },
  icon: { width: 68, height: 68, borderRadius: 20, backgroundColor: colors.accentSoft, borderWidth: 1, borderColor: colors.accentLine, alignItems: 'center', justifyContent: 'center', marginBottom: 18 },
  sub: { fontSize: 15.5, lineHeight: 22, color: colors.textMuted, textAlign: 'center', marginTop: 8 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10, minHeight: 44, paddingHorizontal: 16, borderRadius: 22, backgroundColor: '#14161D', borderWidth: 1, borderColor: '#26282F' },
  pillText: { fontFamily: fonts.mono, fontSize: 15.5, color: colors.textPrimary },
  pillEdit: { fontSize: 14.5, fontWeight: '600', color: colors.accent },
  again: { minHeight: 52, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  againText: { fontSize: 14.5, fontWeight: '600', color: colors.accent },
})
