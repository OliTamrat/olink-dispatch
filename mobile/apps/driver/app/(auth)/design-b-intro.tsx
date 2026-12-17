// Design option B, intro: one picture per page in the lane colours, a short promise under it. Review only.
import { useRef, useState } from 'react'
import { View, StyleSheet, FlatList, useWindowDimensions } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Check } from 'lucide-react-native'
import Text from '../../components/AppText'
import { Screen } from '../../components/ui'
import StackedLogo from '@/components/brand/StackedLogo'
import { GoButton, QuietButton, RouteArt, Eyebrow, Chip, display, INTRO } from '@/components/designs/kit'
import { colors, fonts } from '../../lib/theme'

function StatusArt({ h }: { h: number }) {
  const steps = ['Dispatched', 'At pickup', 'Loaded', 'Delivered']
  const lane = [colors.laneA, colors.laneB, colors.laneB, colors.laneC]
  return (
    <View style={[art.wrap, { height: h }]}>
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
    </View>
  )
}

function PayArt({ h }: { h: number }) {
  const bars = [0.42, 0.58, 0.5, 0.74, 0.66, 0.9]
  return (
    <View style={[art.wrap, { height: h }]}>
      <View style={art.card}>
        <Text style={art.payLabel}>THIS WEEK</Text>
        <Text style={art.pay}>$2,840</Text>
        <View style={{ marginTop: 8 }}><Chip label="Paid Friday" tone="good" /></View>
        <View style={art.bars}>
          {bars.map((b, n) => <View key={n} style={[art.payBar, { height: 64 * b, backgroundColor: n === bars.length - 1 ? colors.laneC : n % 2 ? colors.laneB : colors.laneA, opacity: n === bars.length - 1 ? 1 : 0.55 }]} />)}
        </View>
      </View>
    </View>
  )
}

export default function DesignBIntro() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const short = height < 700
  const artH = Math.round(Math.min(Math.max(height * 0.4, 230), 360))
  const { p } = useLocalSearchParams<{ p?: string }>()
  const start = Math.min(INTRO.length - 1, Number(p || 0))
  const [i, setI] = useState(start)
  const list = useRef<FlatList>(null)
  const last = i === INTRO.length - 1
  return (
    <Screen style={{ paddingBottom: insets.bottom }}>
      <FlatList ref={list} data={INTRO} horizontal pagingEnabled showsHorizontalScrollIndicator={false} bounces={false}
        keyExtractor={(x) => x.key}
        initialScrollIndex={start}
        onMomentumScrollEnd={(e) => setI(Math.round(e.nativeEvent.contentOffset.x / width))}
        getItemLayout={(_, n) => ({ length: width, offset: width * n, index: n })}
        renderItem={({ item, index }) => (
          <View style={{ width }}>
            <View style={{ height: artH, paddingTop: insets.top }}>
              {item.key === 'stops' ? <RouteArt height={artH - insets.top} /> : item.key === 'status' ? <StatusArt h={artH - insets.top} /> : <PayArt h={artH - insets.top} />}
            </View>
            <View style={s.text}>
              <Eyebrow>{`${index + 1} of ${INTRO.length}`}</Eyebrow>
              <Text style={[display(short ? 28 : 30), { marginTop: 10 }]}>{item.title}</Text>
              <Text style={s.sub}>{item.sub}</Text>
            </View>
          </View>
        )}
      />
      <View style={[s.top, { top: insets.top }]} pointerEvents="box-none">
        <StackedLogo height={32} />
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
  wrap: { alignItems: 'center', justifyContent: 'center', paddingTop: 40 },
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
  top: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 24, paddingRight: 12, minHeight: 56 },
  text: { paddingHorizontal: 24, paddingTop: 6 },
  sub: { fontSize: 15.5, lineHeight: 22, color: colors.textMuted, marginTop: 8 },
  bottom: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 14, gap: 18 },
  dots: { flexDirection: 'row', justifyContent: 'flex-start', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.line2 },
  dotOn: { width: 22, backgroundColor: colors.accent },
})
