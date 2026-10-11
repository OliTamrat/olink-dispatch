import { textSize, leading, colors, touch } from '../../lib/theme';
import { useEffect, useState, useCallback, useMemo } from 'react'
import { View, StyleSheet, ScrollView, RefreshControl, Pressable } from 'react-native';
import { Screen, PageHeader, SectionLabel, Panel, ListRow, EmptyState, GUTTER } from '../../components/ui';
import { money, dateLocale } from '../../lib/format';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { Package, ChevronDown, ChevronUp } from 'lucide-react-native'
import { useTranslation } from 'react-i18next'
import { getActiveLoads, getLoadHistory, getBrief, type DriverLoad, type DriverBrief } from '@/lib/api'
import BriefCard from '@/components/BriefCard'
import { STATUS_META } from '@/lib/loadStatus'

/** Monday 00:00 local of the current week — the week a driver is paid on. */
function startOfWeek(now: Date = new Date()): number {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return d.getTime()
}

function city(addr: string | null): string {
  return (addr || '').split(',')[0].trim()
}

function when(iso: string | null): string | null {
  if (!iso) return null
  return new Date(iso).toLocaleString(dateLocale(), { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

export default function LoadsScreen() {
  const { t, i18n } = useTranslation()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const [active, setActive] = useState<DriverLoad[]>([])
  const [history, setHistory] = useState<DriverLoad[]>([])
  const [loaded, setLoaded] = useState(false)
  const [showDone, setShowDone] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [brief, setBrief] = useState<DriverBrief | null>(null)
  const [briefLoading, setBriefLoading] = useState(true)

  const fetch = useCallback(async (refresh = false) => {
    const lang = i18n.language === 'es' ? 'es' : 'en'
    const [act, hist, b] = await Promise.all([getActiveLoads(), getLoadHistory(), getBrief('day', lang, refresh)])
    setActive(act)
    setHistory(hist)
    setBrief(b)
    setBriefLoading(false)
    setLoaded(true)
  }, [i18n.language])

  useEffect(() => { fetch() }, [fetch])
  // Pull to refresh rebuilds the brief too, so it reflects what just changed.
  async function onRefresh() { setRefreshing(true); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); await fetch(true); setRefreshing(false) }

  // Now = under way; Next = assigned, not started. The section says the
  // status, so the rows carry no status chip.
  const now = active.filter((l) => l.status !== 'dispatched')
  const next = active.filter((l) => l.status === 'dispatched')
  const thisWeek = useMemo(() => {
    const from = startOfWeek()
    return history.filter((l) => l.status === 'delivered' && l.delivery_time && Date.parse(l.delivery_time) >= from).length
  }, [history])

  function row(load: DriverLoad, kind: 'now' | 'next' | 'done') {
    const route = `${city(load.pickup_location) || t('loads.pickupTbd', 'Pickup TBD')} → ${city(load.delivery_location) || t('loads.deliveryTbd', 'Delivery TBD')}`
    const facts = [
      kind === 'now' ? STATUS_META[load.status]?.label : null,
      kind === 'done' && load.status === 'cancelled' ? t('status.cancelled', 'Cancelled') : null,
      when(kind === 'done' ? load.delivery_time : load.pickup_time),
      load.miles ? `${load.miles.toLocaleString('en-US')} mi` : null,
    ].filter(Boolean).join(' · ')
    return (
      <ListRow
        key={load.id}
        title={route}
        titleStyle={s.route}
        trailing={load.rate != null ? <Text style={s.pay}>{money(load.rate)}</Text> : undefined}
        subtitle={facts || undefined}
        accessibilityLabel={[load.load_number, route, facts].filter(Boolean).join(', ')}
        onPress={() => router.push(`/load/${load.id}`)}
      />
    )
  }

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: 110 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
      >
        <PageHeader title={t('loads.title')} />
        <BriefCard brief={brief} loading={briefLoading} />

        {loaded && now.length === 0 && next.length === 0 ? (
          <EmptyState icon={Package} title={t('loads.noLoadsAssigned', 'No loads assigned')} body={t('loads.dispatcherAssign')} />
        ) : null}

        {now.length > 0 ? (
          <>
            <SectionLabel style={{ marginTop: 4 }}>{t('loads.now', 'Now')}</SectionLabel>
            <Panel>{now.map((l) => row(l, 'now'))}</Panel>
          </>
        ) : null}

        {next.length > 0 ? (
          <>
            <SectionLabel style={now.length ? undefined : { marginTop: 4 }}>{t('loads.next', 'Next')}</SectionLabel>
            <Panel>{next.map((l) => row(l, 'next'))}</Panel>
          </>
        ) : null}

        {/* Done folds into one line; the week's count is what a driver checks. */}
        {history.length > 0 ? (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: showDone }}
              onPress={() => { Haptics.selectionAsync(); setShowDone((v) => !v) }}
              style={({ pressed }) => [s.fold, pressed && { opacity: 0.75 }]}
            >
              <Text style={s.foldText}>
                {thisWeek > 0
                  ? t('loads.deliveredThisWeek', 'Delivered this week · {{count}}', { count: thisWeek })
                  : t('loads.pastLoads', 'Past loads · {{count}}', { count: history.length })}
              </Text>
              {showDone ? <ChevronUp size={20} color={colors.textMuted} /> : <ChevronDown size={20} color={colors.textMuted} />}
            </Pressable>
            {showDone ? <Panel>{history.map((l) => row(l, 'done'))}</Panel> : null}
          </>
        ) : null}
      </ScrollView>
    </Screen>
  )
}

const s = StyleSheet.create({
  route: { fontSize: textSize.button, lineHeight: leading.button, fontWeight: '600' },
  pay: { fontSize: textSize.body, fontWeight: '600', color: colors.textPrimary, fontVariant: ['lining-nums'] },
  fold: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: touch.cab,
    marginTop: 22, marginBottom: 8, paddingHorizontal: 16, borderRadius: 16, borderWidth: 0.5, borderColor: colors.border, backgroundColor: colors.panel,
  },
  foldText: { fontSize: textSize.body, fontWeight: '600', color: colors.textBody },
})
