// Design option B, code screen: the same map, the truck near the end of the route. Review only: nothing is sent.
import { useState } from 'react'
import { View, StyleSheet, KeyboardAvoidingView, Platform, ScrollView, Pressable, useWindowDimensions } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ChevronLeft } from 'lucide-react-native'
import Text from '../../components/AppText'
import { Screen } from '../../components/ui'
import Logo3D from '@/components/brand/Logo3D'
import FleetMap, { heroPlan } from '@/components/designs/FleetMap'
import { CodeBoxes, GoButton, Eyebrow, display, formatUs, useCountdown } from '@/components/designs/kit'
import { colors } from '../../lib/theme'

const OVERLAP = 24

export default function DesignBCode() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const short = height < 700
  const [heroH, setHeroH] = useState(0)
  const { phone = '4045550187', code: pre } = useLocalSearchParams<{ phone: string; code?: string }>()
  const [code, setCode] = useState(pre ?? '')
  const [wait, restart] = useCountdown(30)
  const topBar = insets.top + 48
  const plan = heroPlan(heroH, topBar, OVERLAP, 0.46)
  const logo = short ? 52 : 68
  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" bounces={false} contentContainerStyle={{ flexGrow: 1 }}>
          <View style={[s.hero, { minHeight: topBar + logo * 2 }]} onLayout={(e) => setHeroH(Math.round(e.nativeEvent.layout.height))}>
            <FleetMap width={width} height={heroH} routeY={plan.routeY} poolY={plan.logoY} progress={0.86} clear={{ x: width / 2 - logo * 0.8, y: plan.logoY - logo * 0.7, w: logo * 1.6, h: logo * 1.4 }} />
            <View style={[s.topRow, { paddingTop: insets.top + 4 }]}>
              <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} style={s.back}><ChevronLeft size={22} color={colors.textPrimary} /></Pressable>
            </View>
            {heroH ? <View style={[s.logo, { top: plan.logoY - logo / 2 }]}><Logo3D size={logo} words={false} /></View> : null}
          </View>
          <View style={[s.sheet, { paddingBottom: insets.bottom + 16, paddingTop: short ? 20 : 26 }]}>
            <Eyebrow>Step 2 of 2</Eyebrow>
            <Text style={[display(short ? 26 : 30), { marginTop: 8 }]}>Enter the code</Text>
            <Text style={s.sub}>Sent to <Text style={s.phone}>{formatUs(phone)}</Text>. Your phone may fill it in.</Text>
            <CodeBoxes code={code} onChange={setCode} style={{ marginTop: short ? 16 : 20 }} />
            <GoButton label="Continue" onPress={() => {}} style={{ marginTop: 16 }} />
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
  hero: { flex: 1 },
  topRow: { flexDirection: 'row', paddingHorizontal: 14 },
  back: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(18,20,26,0.82)', borderWidth: 1, borderColor: '#26282F', alignItems: 'center', justifyContent: 'center' },
  logo: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  sheet: { marginTop: -OVERLAP, paddingHorizontal: 22, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: '#12141A', borderTopWidth: 1, borderColor: '#26282F' },
  sub: { fontSize: 15, lineHeight: 21, color: colors.textMuted, marginTop: 6 },
  phone: { color: colors.textPrimary, fontWeight: '600' },
  row: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10, marginTop: 14, minHeight: 44 },
  muted: { fontSize: 14.5, color: colors.textMuted },
  link: { fontSize: 14.5, fontWeight: '600', color: colors.accent },
})
