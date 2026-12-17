// Design option A, intro. Kit "why" cards, three pages. Review only.
import { useRef, useState } from 'react'
import { View, StyleSheet, FlatList, ScrollView, useWindowDimensions } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { MapPin, Navigation, Radio, CheckCircle2, Camera, History, Wallet, Fuel, FileText, Route, ListChecks, DollarSign } from 'lucide-react-native'
import Text from '../../components/AppText'
import { Screen } from '../../components/ui'
import StackedLogo from '@/components/brand/StackedLogo'
import { GoButton, QuietButton, Card, Eyebrow, display, INTRO } from '@/components/designs/kit'
import { colors } from '../../lib/theme'

const ICON: Record<string, any> = { pin: MapPin, nav: Navigation, eye: Radio, check: CheckCircle2, cam: Camera, hist: History, wallet: Wallet, fuel: Fuel, pdf: FileText, stops: Route, status: ListChecks, pay: DollarSign }

export default function DesignAIntro() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const short = height < 700
  const { p } = useLocalSearchParams<{ p?: string }>()
  const start = Math.min(INTRO.length - 1, Number(p || 0))
  const [i, setI] = useState(start)
  const list = useRef<FlatList>(null)
  const last = i === INTRO.length - 1
  return (
    <Screen style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}>
      <View style={s.top}>
        <StackedLogo height={36} />
        {!last ? <QuietButton label="Skip" onPress={() => router.replace('/(auth)/design-a')} textStyle={{ color: colors.textSecondary }} /> : <View />}
      </View>
      <FlatList ref={list} data={INTRO} horizontal pagingEnabled showsHorizontalScrollIndicator={false} bounces={false}
        keyExtractor={(x) => x.key}
        initialScrollIndex={start}
        onMomentumScrollEnd={(e) => setI(Math.round(e.nativeEvent.contentOffset.x / width))}
        getItemLayout={(_, n) => ({ length: width, offset: width * n, index: n })}
        renderItem={({ item, index }) => {
          const Big = ICON[item.key]
          return (
            <ScrollView style={{ width }} contentContainerStyle={[s.slide, short && { paddingTop: 4 }]} showsVerticalScrollIndicator={false}>
              <View style={[s.pic, short && s.picShort]}><Big size={short ? 30 : 40} color={colors.accent} strokeWidth={1.8} /></View>
              <Eyebrow center>{`${index + 1} of ${INTRO.length}`}</Eyebrow>
              <Text style={[display(short ? 26 : 28), { textAlign: 'center', marginTop: 10 }]}>{item.title}</Text>
              <Text style={s.sub}>{item.sub}</Text>
              <View style={{ gap: short ? 8 : 10, marginTop: short ? 16 : 24 }}>
                {item.rows.map((r: { key: string; title: string; line: string }) => {
                  const I = ICON[r.key]
                  return (
                    <Card key={r.key} radius={16}>
                      <View style={[s.row, short && { paddingVertical: 10 }]}>
                        <View style={s.rowIcon}><I size={19} color={colors.accent} /></View>
                        <View style={{ flex: 1 }}>
                          <Text style={s.rowTitle} numberOfLines={1}>{r.title}</Text>
                          <Text style={s.rowLine} numberOfLines={1}>{r.line}</Text>
                        </View>
                      </View>
                    </Card>
                  )
                })}
              </View>
            </ScrollView>
          )
        }}
      />
      <View style={s.bottom}>
        <View style={s.dots}>{INTRO.map((x, n) => <View key={x.key} style={[s.dot, n === i && s.dotOn]} />)}</View>
        <GoButton label={last ? 'Get started' : 'Next'} onPress={() => last ? router.replace('/(auth)/design-a') : list.current?.scrollToIndex({ index: i + 1 })} />
      </View>
    </Screen>
  )
}

const s = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 24, paddingRight: 12, minHeight: 56 },
  slide: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 16, alignItems: 'stretch' },
  pic: { width: 88, height: 88, borderRadius: 24, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginBottom: 20, borderWidth: 1, borderColor: colors.accentLine },
  picShort: { width: 64, height: 64, borderRadius: 20, marginBottom: 14 },
  sub: { fontSize: 15.5, lineHeight: 22, color: colors.textMuted, textAlign: 'center', marginTop: 8 },
  row: { flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 12, paddingHorizontal: 14 },
  rowIcon: { width: 36, height: 36, borderRadius: 11, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: 15.5, fontWeight: '600', color: colors.textPrimary },
  rowLine: { fontSize: 13.5, color: colors.textMuted, marginTop: 2 },
  bottom: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 14, gap: 18 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.line2 },
  dotOn: { width: 22, backgroundColor: colors.accent },
})
