import { colors, fonts } from '../../lib/theme';
import { useEffect, useState, useCallback } from 'react'
import { View, StyleSheet, ScrollView, Pressable, RefreshControl } from 'react-native';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { Package, MapPin, ArrowRight, Calendar, DollarSign, Truck, CheckCircle, ChevronRight, Weight } from 'lucide-react-native'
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
    <View style={[s.root, { paddingTop: insets.top }]}>
      <Text style={s.title}>{t('loads.title')}</Text>

      <View style={s.segment}>
        {(['active', 'history'] as const).map(k => (
          <Pressable key={k} onPress={() => { setTab(k); Haptics.selectionAsync() }}
            style={[s.segBtn, tab === k && s.segActive]}>
            <Text style={[s.segText, tab === k && s.segTextActive]}>
              {k === 'active' ? `Active (${active.length})` : `History (${history.length})`}
            </Text>
          </Pressable>
        ))}
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 100, gap: 12 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brandLight} />}>
        {displayed.length === 0 ? (
          <View style={s.empty}>
            <Package size={44} color={colors.textMuted} strokeWidth={1.5} />
            <Text style={s.emptyTitle}>{tab === 'active' ? t('loads.noActive') : t('loads.noCompleted')}</Text>
            <Text style={s.emptySub}>{tab === 'active' ? t('loads.dispatcherAssign') : t('loads.completedAppear')}</Text>
          </View>
        ) : displayed.map(load => {
          const isActive = isActiveStatus(load.status)
          const meta = STATUS_META[load.status] || { label: load.status, color: colors.textSecondary }
          const pIdx = getPipelineIndex(load.status)

          return (
            <Pressable key={load.id} onPress={() => router.push(`/load/${load.id}`)}
              style={({ pressed }) => [s.card, { opacity: pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] }]}>

              {/* Header */}
              <View style={s.cardHeader}>
                <View style={[s.iconBadge, { backgroundColor: `${meta.color}15` }]}>
                  {isActive ? <Truck size={18} color={meta.color} /> : <CheckCircle size={18} color={colors.success} />}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.loadNum}>{load.load_number || `Load ${load.id.slice(0, 8)}`}</Text>
                  <View style={[s.statusPill, { backgroundColor: `${meta.color}15` }]}>
                    <View style={[s.statusDot, { backgroundColor: meta.color }]} />
                    <Text style={[s.statusText, { color: meta.color }]}>{meta.label}</Text>
                  </View>
                </View>
                {load.rate && <Text style={s.cardRate}>${load.rate.toLocaleString()}</Text>}
                <ChevronRight size={18} color={colors.textMuted} />
              </View>

              {/* Route */}
              <View style={s.routeRow}>
                <MapPin size={12} color={colors.success} />
                <Text style={s.routeText} numberOfLines={1}>{load.pickup_location || 'Pickup'}</Text>
                <ArrowRight size={10} color={colors.textMuted} />
                <Text style={s.routeText} numberOfLines={1}>{load.delivery_location || 'Delivery'}</Text>
              </View>

              {/* Chips */}
              <View style={s.chipRow}>
                {load.miles && <View style={s.chip}><ArrowRight size={9} color={colors.textMuted} /><Text style={s.chipText}>{load.miles} mi</Text></View>}
                {load.commodity && <View style={s.chip}><Package size={9} color={colors.textMuted} /><Text style={s.chipText}>{load.commodity}</Text></View>}
                {load.weight_lbs && <View style={s.chip}><Weight size={9} color={colors.textMuted} /><Text style={s.chipText}>{load.weight_lbs.toLocaleString()} lbs</Text></View>}
                {load.pickup_time && <View style={s.chip}><Calendar size={9} color={colors.textMuted} /><Text style={s.chipText}>{new Date(load.pickup_time).toLocaleDateString()}</Text></View>}
              </View>

              {/* Pipeline */}
              {isActive && (
                <View style={s.pipeline}>
                  {PIPELINE.map((st, i) => (
                    <View key={st} style={{ flexDirection: 'row', alignItems: 'center', flex: i < PIPELINE.length - 1 ? 1 : 0 }}>
                      <View style={{
                        width: i === pIdx ? 10 : 5, height: i === pIdx ? 10 : 5, borderRadius: 5,
                        backgroundColor: i <= pIdx ? colors.brand : colors.border,
                      }} />
                      {i < PIPELINE.length - 1 && <View style={{ flex: 1, height: 2, backgroundColor: i < pIdx ? colors.brand : colors.border, marginHorizontal: 1, borderRadius: 1 }} />}
                    </View>
                  ))}
                </View>
              )}
            </Pressable>
          )
        })}
      </ScrollView>
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  title: { fontSize: 34, fontFamily: fonts.display, color: colors.textPrimary, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 12, letterSpacing: -0.2 },
  segment: { flexDirection: 'row', marginHorizontal: 16, marginBottom: 14, backgroundColor: colors.surface, borderRadius: 12, padding: 3 },
  segBtn: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  segActive: { backgroundColor: colors.border },
  segText: { fontSize: 15, fontWeight: '500', color: colors.textSecondary },
  segTextActive: { color: colors.textPrimary, fontWeight: '600' },
  empty: { alignItems: 'center', justifyContent: 'center', paddingTop: 100, gap: 14 },
  emptyTitle: { fontSize: 18, fontWeight: '600', color: colors.textMuted },
  emptySub: { fontSize: 14, color: colors.textMuted },
  card: { backgroundColor: colors.card, borderRadius: 18, padding: 16, gap: 12, borderWidth: 0.5, borderColor: colors.border },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconBadge: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  loadNum: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 20, marginTop: 4, alignSelf: 'flex-start' },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  cardRate: { fontSize: 18, fontWeight: '800', color: colors.success, marginRight: 4 },
  routeRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  routeText: { fontSize: 13, color: colors.textSecondary, flex: 1 },
  chipRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: colors.border, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  chipText: { fontSize: 11, color: colors.textMuted },
  pipeline: { flexDirection: 'row', alignItems: 'center', paddingTop: 4 },
})
