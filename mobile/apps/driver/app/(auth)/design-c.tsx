// Design option C, "Big type, thumb reach": the promise set large, the sign-in in one card at the bottom. Review only.
import { useState } from 'react'
import { View, StyleSheet, KeyboardAvoidingView, Platform, ScrollView, useWindowDimensions } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Defs, LinearGradient, Stop, Path } from 'react-native-svg'
import Text from '../../components/AppText'
import { Screen } from '../../components/ui'
import { Mark, PhoneField, GoButton, Legal, Card, LaneText, LangSwitch, display } from '@/components/designs/kit'
import { colors, fonts } from '../../lib/theme'

/** The Driver app's Neon Wave line. Decorative. */
function Wave() {
  return (
    <Svg width="100%" height={24} viewBox="0 0 300 24" preserveAspectRatio="none" accessibilityElementsHidden>
      <Defs><LinearGradient id="w" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor={colors.laneA} /><Stop offset="0.55" stopColor={colors.laneB} /><Stop offset="1" stopColor={colors.laneC} /></LinearGradient></Defs>
      <Path d="M0 16 C 40 16, 60 5, 100 9 S 170 21, 200 12 S 260 3, 300 10" stroke="url(#w)" strokeWidth={2.5} fill="none" />
    </Svg>
  )
}

export default function DesignC() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { height, width } = useWindowDimensions()
  const short = height < 700
  const size = Math.min(44, Math.round(width * (short ? 0.1 : 0.112)))
  const pre = useLocalSearchParams<{ phone?: string }>()
  const [phone, setPhone] = useState(pre.phone ?? '')
  const [error, setError] = useState<string | null>(null)
  const send = () => {
    if (phone.length < 10) return setError('Enter your 10-digit mobile number.')
    router.push({ pathname: '/(auth)/design-c-code', params: { phone } })
  }
  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[s.inner, { paddingTop: insets.top + (short ? 8 : 16), paddingBottom: insets.bottom + 16 }]}>
          <View style={s.brandRow}>
            <View style={s.brand}>
              <Mark size={36} />
              <View>
                <Text style={s.word}>Olink</Text>
                <Text style={s.tag}>DRIVER</Text>
              </View>
            </View>
            <LangSwitch />
          </View>
          <View style={s.headWrap}>
            <Text style={display(size)}>{'Your loads.\nYour route.'}</Text>
            <LaneText lines={['Your pay.']} size={size} />
            <View style={{ marginTop: 10, marginRight: 60 }}><Wave /></View>
          </View>
          <Card radius={22}>
            <View style={{ padding: 16 }}>
              <PhoneField value={phone} onChange={(d) => { setPhone(d); setError(null) }} error={error} onSubmit={send} label="Sign in with your mobile number" />
              <GoButton label="Text me a code" onPress={send} style={{ marginTop: 12 }} />
            </View>
          </Card>
          <Legal style={{ marginTop: 14, paddingHorizontal: 8 }} />
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  )
}

const s = StyleSheet.create({
  inner: { flexGrow: 1, paddingHorizontal: 20 },
  brandRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  word: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 19, lineHeight: 21, color: colors.textPrimary, letterSpacing: -0.4 },
  tag: { fontFamily: fonts.mono, fontSize: 11.5, letterSpacing: 2.2, color: colors.accent },
  headWrap: { flex: 1, justifyContent: 'center', paddingHorizontal: 2, paddingVertical: 20 },
})
