import { textSize, colors, fonts } from '../../lib/theme';
import { useEffect, useState, useCallback } from 'react'
import { View, StyleSheet, ScrollView, RefreshControl } from 'react-native';
import { Screen, PageHeader, Segmented, Panel, ListRow, EmptyState, GUTTER } from '../../components/ui';
import { money, shortDate } from '../../lib/format';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { Package } from 'lucide-react-native'
import { useTranslation } from 'react-i18next'
import { getCurrentLoad, getLoadHistory, type DriverLoad } from '@/lib/api'
import { PIPELINE, STATUS_META, getPipelineIndex, isActiveStatus } from '@/lib/loadStatus'

export default function LoadsScreen() {
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const [active, setActive] = useState<DriverLoad[]>([])
  const [history, setHistory] = useState<DriverLoad[]>([])
  const [tab, setTab] = useState<'active' | 'history'>('active')
  const [refreshing, setRefreshing] = useState(false)

  const fetch = useCallback(async () => {
    try {
      const [load, hist] = await Promise.all([getCurrentLoad(), getLoadHistory()])
      setActive(load ? [load] : [])
      setHistory(hist)
    } catch {}
  }, [])

  useEffect(() => { fetch() }, [fetch])
  async function onRefresh() { setRefreshing(true); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); await fetch(); setRefreshing(false) }

  const displayed = tab === 'active' ? active : history

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: 110 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
      >
        <PageHeader title={t('loads.title')} />
        <Segmented
          style={{ marginBottom: 16 }}
          value={tab}
          onChange={setTab}
          options={[
            { key: 'active', label: `${t('loads.active', 'Active')} · ${active.length}` },
            { key: 'history', label: `${t('loads.history', 'History')} · ${history.length}` },
          ]}
        />
        {displayed.length === 0 ? (
          <EmptyState
            icon={Package}
            title={tab === 'active' ? t('loads.noActive') : t('loads.noCompleted')}
            body={tab === 'active' ? t('loads.dispatcherAssign') : t('loads.completedAppear')}
          />
        ) : (
          <Panel>
            {displayed.map((load) => {
              const meta = STATUS_META[load.status] || { label: load.status, color: colors.textSecondary }
              const pIdx = getPipelineIndex(load.status)
              const live = isActiveStatus(load.status)
              const facts = [
                load.miles ? `${load.miles} mi` : null,
                load.commodity,
                load.pickup_time ? shortDate(load.pickup_time) : null,
              ].filter(Boolean).join(' · ')
              return (
                <ListRow
                  key={load.id}
                  title={<Text style={s.num}>{load.load_number || `Load ${load.id.slice(0, 8)}`}</Text>}
                  trailing={load.rate ? <Text style={s.rate}>{money(load.rate)}</Text> : undefined}
                  subtitle={`${(load.pickup_location || 'Pickup')} → ${(load.delivery_location || 'Delivery')}`}
                  trailingSub={(
                    <View style={s.status}>
                      <View style={[s.dot, { backgroundColor: meta.color }]} />
                      <Text style={[s.statusText, { color: meta.color }]}>{meta.label}</Text>
                    </View>
                  )}
                  onPress={() => router.push(`/load/${load.id}`)}
                >
                  {facts ? <Text style={s.facts} numberOfLines={1}>{facts}</Text> : null}
                  {live && pIdx >= 0 ? (
                    <View style={s.track}>{PIPELINE.map((st, i) => <View key={st} style={[s.seg, i <= pIdx && s.segOn]} />)}</View>
                  ) : null}
                </ListRow>
              )
            })}
          </Panel>
        )}
      </ScrollView>
    </Screen>
  )
}

const s = StyleSheet.create({
  num: { fontFamily: fonts.mono, fontSize: textSize.body, color: colors.textPrimary },
  rate: { fontSize: textSize.body, fontWeight: '600', color: colors.textPrimary, fontVariant: ['lining-nums'] },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 3.5 },
  statusText: { fontSize: textSize.secondary, fontWeight: '500' },
  facts: { fontSize: textSize.secondary, color: colors.textMuted, marginTop: 2 },
  track: { flexDirection: 'row', gap: 3, marginTop: 8 },
  seg: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.border },
  segOn: { backgroundColor: colors.accent },
})
