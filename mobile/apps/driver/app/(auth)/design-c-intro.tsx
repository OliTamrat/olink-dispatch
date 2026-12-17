// Design option C, intro: one page instead of three swipes. Review only.
import { View, StyleSheet, ScrollView, useWindowDimensions } from 'react-native'
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Route, ListChecks, DollarSign } from 'lucide-react-native'
import Text from '../../components/AppText'
import { Screen } from '../../components/ui'
import StackedLogo from '@/components/brand/StackedLogo'
import { GoButton, Card, Eyebrow, display, INTRO } from '@/components/designs/kit'
import { colors } from '../../lib/theme'

const ICON = { stops: Route, status: ListChecks, pay: DollarSign } as const
const TINT = { stops: colors.laneA, status: colors.laneB, pay: colors.laneC } as const

export default function DesignCIntro() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const short = height < 700
  return (
    <Screen>
      <ScrollView contentContainerStyle={[s.inner, { paddingTop: insets.top + (short ? 14 : 24), paddingBottom: insets.bottom + 16 }]}>
        <StackedLogo height={short ? 34 : 38} />
        <Eyebrow style={{ marginTop: short ? 16 : 24 }}>Welcome</Eyebrow>
        <Text style={[display(short ? 30 : 34), { marginTop: 10 }]}>{'Everything for\nthe road, in\none app'}</Text>
        <View style={[s.rows, short && { gap: 10, marginTop: 18 }]}>
          {INTRO.map((x) => {
            const I = ICON[x.key]
            return (
              <Card key={x.key}>
                <View style={[s.row, short && { paddingVertical: 12 }]}>
                  <View style={[s.tile, { backgroundColor: `${TINT[x.key]}22`, borderColor: `${TINT[x.key]}55` }]}><I size={22} color={TINT[x.key]} /></View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.rowTitle}>{x.title}</Text>
                    <Text style={s.rowLine}>{x.sub}</Text>
                  </View>
                </View>
              </Card>
            )
          })}
        </View>
        <View style={{ marginTop: 'auto', paddingTop: 20 }}>
          <GoButton label="Get started" onPress={() => router.replace('/(auth)/design-c')} />
        </View>
      </ScrollView>
    </Screen>
  )
}

const s = StyleSheet.create({
  inner: { flexGrow: 1, paddingHorizontal: 20 },
  rows: { gap: 12, marginTop: 26 },
  row: { flexDirection: 'row', gap: 14, alignItems: 'flex-start', padding: 16 },
  tile: { width: 42, height: 42, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: 15.5, fontWeight: '600', color: colors.textPrimary },
  rowLine: { fontSize: 14, lineHeight: 20, color: colors.textMuted, marginTop: 3 },
})
