// Intro, "Night route": page one shows Design's 3D logo, the others a small card. The words and the
// button sit low, at the thumb.
import { useRef, useState } from 'react'
import { View, StyleSheet, FlatList, useWindowDimensions } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useTranslation } from 'react-i18next'
import { Check } from 'lucide-react-native'
import Text from '../../components/AppText'
import { Screen } from '../../components/ui'
import Logo3D from '@/components/brand/Logo3D'
import { GoButton, QuietButton, Eyebrow, Chip, display, SHEET } from '@/components/auth/kit'
import { colors, fonts } from '../../lib/theme'

const PAGES = ['stops', 'status', 'pay'] as const

function StatusArt() {
  const { t } = useTranslation()
  const steps = [t('intro.dispatched', 'Dispatched'), t('intro.atPickup', 'At pickup'), t('intro.loaded', 'Loaded'), t('intro.delivered', 'Delivered')]
  const lane = [colors.laneA, colors.laneB, colors.laneB, colors.laneC]
  return (
    <View style={art.card} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {steps.map((label, n) => (
        <View key={n} style={art.step}>
          <View style={[art.dot, n < 3 ? { backgroundColor: lane[n] } : { borderWidth: 2, borderColor: lane[n] }]}>
            {n < 3 ? <Check size={14} color={colors.accentInk} strokeWidth={3} /> : null}
          </View>
          {n < 3 ? <View style={[art.bar, { backgroundColor: lane[n] }]} /> : null}
          <Text style={[art.stepText, n === 3 && { color: colors.textMuted }]} numberOfLines={1}>{label}</Text>
        </View>
      ))}
    </View>
  )
}

function PayArt() {
  const { t } = useTranslation()
  const bars = [0.42, 0.58, 0.5, 0.74, 0.66, 0.9]
  return (
    <View style={art.card} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Text style={art.payLabel}>{t('intro.thisWeek', 'This week').toUpperCase()}</Text>
      <Text style={art.pay}>$2,840</Text>
      <View style={{ marginTop: 8 }}><Chip label={t('intro.paidFriday', 'Paid Friday')} tone="good" /></View>
      <View style={art.bars}>
        {bars.map((b, n) => <View key={n} style={[art.payBar, { height: 64 * b, backgroundColor: n === bars.length - 1 ? colors.laneC : n % 2 ? colors.laneB : colors.laneA, opacity: n === bars.length - 1 ? 1 : 0.55 }]} />)}
      </View>
    </View>
  )
}

export default function OnboardingScreen() {
  const { t } = useTranslation()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  // Read on every render, so rotation and split view keep the pages whole.
  const { width, height } = useWindowDimensions()
  const short = height < 700
  // ?p=1 opens a later page (used by the screen check).
  const { p } = useLocalSearchParams<{ p?: string }>()
  const start = Math.max(0, Math.min(PAGES.length - 1, Number(p) || 0))
  const [i, setI] = useState(start)
  const [listH, setListH] = useState(0)
  const list = useRef<FlatList>(null)
  const last = i === PAGES.length - 1
  const logo = short ? 64 : 88

  async function handleComplete() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)
    await AsyncStorage.setItem('olink_onboarding_complete', 'true')
    router.replace('/(auth)')
  }

  function handleNext() {
    if (last) return handleComplete()
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    list.current?.scrollToIndex({ index: i + 1 })
  }

  return (
    <Screen style={{ paddingBottom: insets.bottom }}>
      <FlatList ref={list} data={PAGES} horizontal pagingEnabled showsHorizontalScrollIndicator={false} bounces={false}
        style={{ flex: 1 }}
        onLayout={(e) => setListH(Math.round(e.nativeEvent.layout.height))}
        keyExtractor={(x) => x}
        initialScrollIndex={start}
        onMomentumScrollEnd={(e) => setI(Math.round(e.nativeEvent.contentOffset.x / width))}
        getItemLayout={(_, n) => ({ length: width, offset: width * n, index: n })}
        renderItem={({ item, index }) => (
          <View style={{ width, height: listH }}>
            <View style={{ flex: 1 }}>
              {listH ? (
                <View style={[s.art, { top: insets.top + 44, bottom: 0 }]}>
                  {item === 'stops' ? <Logo3D size={logo} /> : item === 'status' ? <StatusArt /> : <PayArt />}
                </View>
              ) : null}
            </View>
            <View style={s.text}>
              <Eyebrow>{t('intro.count', '{{i}} of {{n}}', { i: index + 1, n: PAGES.length })}</Eyebrow>
              <Text style={[display(width < 380 ? 26 : short ? 28 : 30), { marginTop: 10 }]} accessibilityRole="header">{t(`intro.${item}Title`)}</Text>
              <Text style={s.sub}>{t(`intro.${item}Sub`)}</Text>
            </View>
          </View>
        )}
      />
      <View style={[s.top, { top: insets.top }]} pointerEvents="box-none">
        {!last ? <QuietButton label={t('onboarding.skip')} onPress={handleComplete} textStyle={{ color: colors.textSecondary, fontSize: 15.5 }} style={{ paddingHorizontal: 12 }} /> : null}
      </View>
      <View style={s.bottom}>
        <View style={s.dots}>{PAGES.map((x, n) => <View key={x} style={[s.dot, n === i && s.dotOn]} />)}</View>
        <GoButton label={last ? t('onboarding.getStarted') : t('onboarding.next')} onPress={handleNext} />
      </View>
    </Screen>
  )
}

const art = StyleSheet.create({
  card: { width: 250, padding: 18, borderRadius: 20, backgroundColor: '#14161D', borderWidth: 1, borderColor: SHEET.line, shadowColor: colors.laneB, shadowOpacity: 0.22, shadowRadius: 36 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 40 },
  dot: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  bar: { position: 'absolute', left: 11, top: 32, width: 2, height: 16, opacity: 0.6 },
  stepText: { flex: 1, fontSize: 15.5, fontWeight: '600', color: colors.textPrimary },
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
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.line2 },
  dotOn: { width: 22, backgroundColor: colors.accent },
})
