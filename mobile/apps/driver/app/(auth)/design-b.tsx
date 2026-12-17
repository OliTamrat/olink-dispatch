// Design option B, "Night route": the route and the promise up top, the sign-in on a sheet. Review only.
import { useState } from 'react'
import { View, StyleSheet, KeyboardAvoidingView, Platform, ScrollView, useWindowDimensions } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Text from '../../components/AppText'
import { Screen } from '../../components/ui'
import StackedLogo from '@/components/brand/StackedLogo'
import { PhoneField, GoButton, Legal, RouteArt, LaneText, LangSwitch, display } from '@/components/designs/kit'
import { colors } from '../../lib/theme'

export default function DesignB() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const short = height < 700
  const hero = Math.round(Math.min(Math.max(height * 0.45, 280), 400))
  const size = short ? 30 : 34
  const pre = useLocalSearchParams<{ phone?: string }>()
  const [phone, setPhone] = useState(pre.phone ?? '')
  const [error, setError] = useState<string | null>(null)
  const send = () => {
    if (phone.length < 10) return setError('Enter your 10-digit mobile number.')
    router.push({ pathname: '/(auth)/design-b-code', params: { phone } })
  }
  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" bounces={false} contentContainerStyle={{ flexGrow: 1 }}>
          <View style={{ height: hero }}>
            <RouteArt height={hero} style={StyleSheet.absoluteFill} />
            <View style={[s.heroIn, { paddingTop: insets.top + (short ? 8 : 14) }]}>
              <View style={s.top}><StackedLogo height={short ? 34 : 38} /><LangSwitch /></View>
              <View>
                <LaneText lines={['Your loads.']} size={size} />
                <Text style={display(size)}>{'Your route.\nYour pay.'}</Text>
              </View>
            </View>
          </View>
          <View style={[s.sheet, { paddingBottom: insets.bottom + 18 }]}>
            <Text style={display(22)}>Sign in</Text>
            <Text style={s.sub}>We'll text a code to your phone. No password.</Text>
            <PhoneField value={phone} onChange={(d) => { setPhone(d); setError(null) }} error={error} onSubmit={send} style={{ marginTop: short ? 14 : 18 }} />
            <GoButton label="Text me a code" onPress={send} style={{ marginTop: 14 }} />
            <Legal style={{ marginTop: 14 }} />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  )
}

const s = StyleSheet.create({
  heroIn: { flex: 1, paddingHorizontal: 20, paddingBottom: 44, justifyContent: 'space-between' },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheet: { flex: 1, marginTop: -24, paddingHorizontal: 20, paddingTop: 22, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: '#12141A', borderTopWidth: 1, borderColor: '#26282F' },
  sub: { fontSize: 15, lineHeight: 21, color: colors.textMuted, marginTop: 4 },
})
