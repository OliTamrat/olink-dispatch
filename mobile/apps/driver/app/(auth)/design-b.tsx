// Design option B, "Night route" (Oli's pick, reworked Dec 17): the live fleet map fills the top, Design's
// 3D logo floats in the middle, and the sign-in sits on a sheet at the thumb. Review only.
import { useState } from 'react'
import { View, StyleSheet, KeyboardAvoidingView, Platform, ScrollView, useWindowDimensions, type LayoutChangeEvent } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Text from '../../components/AppText'
import { Screen } from '../../components/ui'
import Logo3D from '@/components/brand/Logo3D'
import FleetMap, { heroPlan } from '@/components/designs/FleetMap'
import { PhoneField, GoButton, Legal, LaneText, LangSwitch, display } from '@/components/designs/kit'
import { colors } from '../../lib/theme'

export default function DesignB() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const short = height < 700
  const [heroH, setHeroH] = useState(0)
  const pre = useLocalSearchParams<{ phone?: string }>()
  const [phone, setPhone] = useState(pre.phone ?? '')
  const [error, setError] = useState<string | null>(null)
  const send = () => {
    if (phone.length < 10) return setError('Enter your 10-digit mobile number.')
    router.push({ pathname: '/(auth)/design-b-code', params: { phone } })
  }
  const topBar = insets.top + 44
  const plan = heroPlan(heroH, topBar, OVERLAP)
  const logo = short ? 60 : 84
  const t = short ? 26 : 30
  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" bounces={false} contentContainerStyle={{ flexGrow: 1 }}>
          <View style={[s.hero, { minHeight: topBar + logo * 2.4 }]} onLayout={(e: LayoutChangeEvent) => setHeroH(Math.round(e.nativeEvent.layout.height))}>
            <FleetMap width={width} height={heroH} routeY={plan.routeY} poolY={plan.logoY} clear={{ x: width / 2 - logo * 0.95, y: plan.logoY - logo * 0.86 - 6, w: logo * 1.9, h: logo * 1.72 + 12 }} />
            <View style={[s.topRow, { paddingTop: insets.top }]}><LangSwitch /></View>
            {heroH ? <View style={[s.logo, { top: plan.logoY - logo * 0.86 }]}><Logo3D size={logo} /></View> : null}
          </View>
          <View style={[s.sheet, { paddingBottom: insets.bottom + 16, paddingTop: short ? 20 : 26 }]}>
            <LaneText lines={['Your loads.']} size={t} />
            <Text style={display(t)}>Your route. Your pay.</Text>
            <Text style={s.sub}>Sign in with your mobile number. We'll text you a code, no password.</Text>
            <PhoneField value={phone} onChange={(d) => { setPhone(d); setError(null) }} error={error} onSubmit={send} style={{ marginTop: short ? 14 : 20 }} />
            <GoButton label="Text me a code" onPress={send} style={{ marginTop: 14 }} />
            <Legal style={{ marginTop: 12 }} />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  )
}

const OVERLAP = 24

const s = StyleSheet.create({
  hero: { flex: 1 },
  topRow: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 14 },
  logo: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  sheet: { marginTop: -OVERLAP, paddingHorizontal: 20, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: '#12141A', borderTopWidth: 1, borderColor: '#26282F' },
  sub: { fontSize: 15, lineHeight: 21, color: colors.textMuted, marginTop: 6 },
})
