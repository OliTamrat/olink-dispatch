// Design option B, intro: the fleet map stays put behind all three pages; page one shows the 3D logo,
// the others a card. The words and the button sit low, at the thumb. Review only.
import { useRef, useState } from 'react'
import { View, StyleSheet, FlatList, useWindowDimensions } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Check } from 'lucide-react-native'
import Text from '../../components/AppText'
import { Screen } from '../../components/ui'
import Logo3D from '@/components/brand/Logo3D'
import FleetMap, { heroPlan } from '@/components/designs/FleetMap'
import { GoButton, QuietButton, Eyebrow, Chip, display, INTRO } from '@/components/designs/kit'
import { colors, fonts } from '../../lib/theme'

function StatusArt() {
  const steps = ['Dispatched', 'At pickup', 'Loaded', 'Delivered']
  const lane = [colors.laneA, colors.laneB, colors.laneB, colors.laneC]
  return (
    <View style={art.card}>
        {steps.map((t, n) => (
          <View key={t} style={art.step}>
            <View style={[art.dot, n < 3 ? { backgroundColor: lane[n] } : { borderWidth: 2, borderColor: lane[n] }]}>
              {n < 3 ? <Check size={14} color={colors.accentInk} strokeWidth={3} /> : null}
            </View>
            {n < 3 ? <View style={[art.bar, { backgroundColor: lane[n] }]} /> : null}
            <Text style={[art.stepText, n === 3 && { color: colors.textMuted }]}>{t}</Text>
          </View>
        ))}
    </View>
  )
}

function PayArt() {
  const bars = [0.42, 0.58, 0.5, 0.74, 0.66, 0.9]
  return (
    <View style={art.card}>
        <Text style={art.payLabel}>THIS WEEK</Text>
        <Text style={art.pay}>$2,840</Text>
        <View style={{ marginTop: 8 }}><Chip label="Paid Friday" tone="good" /></View>
        <View style={art.bars}>
          {bars.map((b, n) => <View key={n} style={[art.payBar, { height: 64 * b, backgroundColor: n === bars.length - 1 ? colors.laneC : n % 2 ? colors.laneB : colors.laneA, opacity: n === bars.length - 1 ? 1 : 0.55 }]} />)}
        </View>
    </View>
  )
}

export default function DesignBIntro() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const short = height < 700
  const { p } = useLocalSearchParams<{ p?: string }>()
  const start = Math.min(INTRO.length - 1, Number(p || 0))
  const [i, setI] = useState(start)
  const [listH, setListH] = useState(0)
  const [artH, setArtH] = useState(0)
  const list = useRef<FlatList>(null)
  const last = i === INTRO.length - 1
  const plan = heroPlan(artH, insets.top + 44, 0, 0.62)
  const logo = short ? 64 : 88
  return (
    <Screen style={{ paddingBottom: insets.bottom }}>
      {artH ? <View style={{ position: 'absolute', left: 0, right: 0, top: 0, height: artH }}><FleetMap width={width} height={artH} routeY={plan.routeY} poolY={plan.logoY} clear={{ x: width / 2 - logo * 0.95, y: plan.logoY - logo * 0.86 - 6, w: logo * 1.9, h: logo * 1.72 + 12 }} /></View> : null}
      <FlatList ref={list} data={INTRO} horizontal pagingEnabled showsHorizontalScrollIndicator={false} bounces={false}
        style={{ flex: 1 }}
        onLayout={(e) => setListH(Math.round(e.nativeEvent.layout.height))}
        keyExtractor={(x) => x.key}
        initialScrollIndex={start}
        onMomentumScrollEnd={(e) => setI(Math.round(e.nativeEvent.contentOffset.x / width))}
        getItemLayout={(_, n) => ({ length: width, offset: width * n, index: n })}
        renderItem={({ item, index }) => (
          <View style={{ width, height: listH }}>
            <View style={{ flex: 1 }} onLayout={index === start ? (e) => setArtH(Math.round(e.nativeEvent.layout.height)) : undefined}>
              {artH ? (
                <View style={[s.art, { top: item.key === 'stops' ? plan.logoY - logo * 0.86 : 0, bottom: item.key === 'stops' ? undefined : artH - plan.routeY + 30, paddingTop: item.key === 'stops' ? 0 : insets.top + 44 }]}>
                  {item.key === 'stops' ? <Logo3D size={logo} /> : item.key === 'status' ? <StatusArt /> : <PayArt />}
                </View>
              ) : null}
            </View>
            <View style={s.text}>
              <Eyebrow>{`${index + 1} of ${INTRO.length}`}</Eyebrow>
              <Text style={[display(width < 380 ? 26 : short ? 28 : 30), { marginTop: 10 }]}>{item.title}</Text>
              <Text style={s.sub}>{item.sub}</Text>
            </View>
          </View>
        )}
      />
      <View style={[s.top, { top: insets.top }]} pointerEvents="box-none">
        {!last ? <QuietButton label="Skip" onPress={() => router.replace('/(auth)/design-b')} textStyle={{ color: colors.textSecondary }} /> : null}
      </View>
      <View style={s.bottom}>
        <View style={s.dots}>{INTRO.map((x, n) => <View key={x.key} style={[s.dot, n === i && s.dotOn]} />)}</View>
        <GoButton label={last ? 'Get started' : 'Next'} onPress={() => last ? router.replace('/(auth)/design-b') : list.current?.scrollToIndex({ index: i + 1 })} />
      </View>
    </Screen>
  )
}

const art = StyleSheet.create({
  card: { width: 250, padding: 18, borderRadius: 20, backgroundColor: '#14161D', borderWidth: 1, borderColor: '#26282F', shadowColor: colors.laneB, shadowOpacity: 0.22, shadowRadius: 36 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 40 },
  dot: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  bar: { position: 'absolute', left: 11, top: 32, width: 2, height: 16, opacity: 0.6 },
  stepText: { fontSize: 15.5, fontWeight: '600', color: colors.textPrimary },
  payLabel: { fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1.3, color: colors.textMuted },
  pay: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 30, letterSpacing: -1, color: colors.textPrimary, marginTop: 2 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, height: 70, marginTop: 10 },
  payBar: { flex: 1, borderRadius: 6 },
})

const s = StyleSheet.create({
  top: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', paddingRight: 12, minHeight: 44 },
  art: { position: 'absolute', left: 0, right: 0, alignItems: 'center', justifyContent: 'center' },
  text: { paddingHorizontal: 24, paddingTop: 4 },
  sub: { fontSize: 15.5, lineHeight: 22, color: colors.textMuted, marginTop: 8 },
  bottom: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 14, gap: 18 },
  dots: { flexDirection: 'row', justifyContent: 'flex-start', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.line2 },
  dotOn: { width: 22, backgroundColor: colors.accent },
})
