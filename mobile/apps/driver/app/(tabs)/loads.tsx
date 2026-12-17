import { textSize, leading, colors, touch } from '../../lib/theme';
import { useEffect, useState, useCallback, useMemo, useRef } from 'react'
import { View, StyleSheet, ScrollView, RefreshControl, Pressable } from 'react-native';
import { Screen, PageHeader, Panel, ListRow, GUTTER, TAB_SCREEN_BOTTOM } from '../../components/ui';
import { money } from '../../lib/format';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { Package, ChevronDown, ChevronUp } from 'lucide-react-native'
import { useTranslation } from 'react-i18next'
import { getActiveLoads, getLoadHistory, getBrief, type DriverLoad, type DriverBrief } from '@/lib/api'
import BriefCard from '@/components/BriefCard'
import { STATUS_META } from '@/lib/loadStatus'
import { cityLine } from '@/lib/stops'
import {
  Toolbar, GroupHeader, ListSkeleton, ErrorRetry, StaleNotice, NoMatches, EmptyState,
  matches, inWindow, optionsFrom, perMile, weekStart, dayLabel, toTime, reachable,
} from '@/components/ListKit'

type Kind = 'now' | 'next' | 'done' | 'cancelled'

function kindOf(l: DriverLoad): Kind {
  if (l.status === 'cancelled') return 'cancelled'
  if (l.status === 'delivered') return 'done'
  return l.status === 'dispatched' ? 'next' : 'now'
}

const finished = (l: DriverLoad) => kindOf(l) === 'done' || kindOf(l) === 'cancelled'

/** The date a load is thought of by: delivery once finished, pickup before. */
function whenOf(l: DriverLoad): string | null {
  return finished(l) ? (l.delivery_time || l.pickup_time) : (l.pickup_time || l.delivery_time)
}

/** The fold names the full count once the delivered list is longer than this. */
const FOLD_AFTER = 5

export default function LoadsScreen() {
  const { t, i18n } = useTranslation()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const [active, setActive] = useState<DriverLoad[]>([])
  const [history, setHistory] = useState<DriverLoad[]>([])
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const [showDone, setShowDone] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [brief, setBrief] = useState<DriverBrief | null>(null)
  const [briefLoading, setBriefLoading] = useState(true)
  const hasData = useRef(false)

  const [q, setQ] = useState('')
  const [chip, setChip] = useState('all')
  const [win, setWin] = useState('')
  const [broker, setBroker] = useState('')
  const [sort, setSort] = useState('soonest')

  const fetch = useCallback(async (refresh = false) => {
    const lang = i18n.language === 'es' ? 'es' : 'en'
    const [ok, act, hist, b] = await Promise.all([reachable(), getActiveLoads(), getLoadHistory(), getBrief('day', lang, refresh)])
    // With no signal the list calls answer [], which would wipe the screen;
    // keep what is there and say the refresh failed.
    if (ok || !hasData.current) {
      setActive(act)
      setHistory(hist)
      if (act.length || hist.length) hasData.current = true
    }
    if (b || ok) setBrief(b)
    setFailed(!ok)
    setBriefLoading(false)
    setLoaded(true)
  }, [i18n.language])

  useEffect(() => { fetch() }, [fetch])
  // Pull to refresh rebuilds the brief too, so it reflects what just changed.
  async function onRefresh() { setRefreshing(true); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); await fetch(true); setRefreshing(false) }
  const retry = () => { Haptics.selectionAsync(); fetch(true) }

  // One list, de-duplicated (a load can sit in both answers for a moment).
  const all = useMemo(() => {
    const seen = new Set<string>()
    const out: DriverLoad[] = []
    for (const l of [...active, ...history]) { if (!seen.has(l.id)) { seen.add(l.id); out.push(l) } }
    return out
  }, [active, history])

  const counts = useMemo(() => {
    const c = { now: 0, next: 0, done: 0, cancelled: 0 }
    for (const l of all) c[kindOf(l)]++
    return c
  }, [all])

  const thisWeek = useMemo(() => {
    const from = weekStart(Date.now())
    return all.filter((l) => l.status === 'delivered' && l.delivery_time && toTime(l.delivery_time) >= from).length
  }, [all])

  const shown = useMemo(() => {
    const rows = all.filter((l) =>
      (chip === 'all' || kindOf(l) === chip)
      && (!win || inWindow(whenOf(l), win))
      && (!broker || l.broker_name === broker)
      && matches(q, l.load_number, l.pickup_location, l.delivery_location, l.broker_name, l.commodity))
    const time = (l: DriverLoad) => { const v = toTime(whenOf(l)); return Number.isNaN(v) ? 0 : v }
    const rpm = (l: DriverLoad) => (l.rate != null && l.miles ? l.rate / l.miles : -1)
    const by: Record<string, (a: DriverLoad, b: DriverLoad) => number> = {
      // Next up first: open loads soonest pickup first, finished ones newest first.
      soonest: (a, b) => (finished(a) && finished(b) ? time(b) - time(a) : time(a) - time(b)),
      newest: (a, b) => time(b) - time(a),
      rate: (a, b) => (b.rate ?? -1) - (a.rate ?? -1),
      rpm: (a, b) => rpm(b) - rpm(a),
    }
    return [...rows].sort(by[sort] ?? by.soonest)
  }, [all, chip, win, broker, q, sort])

  const groups: { kind: Kind; label: string; color: string; rows: DriverLoad[] }[] = [
    { kind: 'now', label: t('loads.now', 'Now'), color: colors.info, rows: shown.filter((l) => kindOf(l) === 'now') },
    { kind: 'next', label: t('loads.next', 'Next'), color: colors.textMuted, rows: shown.filter((l) => kindOf(l) === 'next') },
    { kind: 'done', label: t('status.delivered', 'Delivered'), color: colors.success, rows: shown.filter((l) => kindOf(l) === 'done') },
    { kind: 'cancelled', label: t('status.cancelled', 'Cancelled'), color: colors.error, rows: shown.filter((l) => kindOf(l) === 'cancelled') },
  ]

  const clear = () => { setQ(''); setChip('all'); setWin(''); setBroker(''); setSort('soonest') }
  // The delivered group folds in the plain "All" view, as it always has: the
  // week's count is what a driver checks; the list is one tap down.
  const foldDone = chip === 'all' && !q && !win && !broker

  function row(load: DriverLoad) {
    const kind = kindOf(load)
    const route = `${load.pickup_location ? cityLine(load.pickup_location) : t('loads.pickupTbd', 'Pickup TBD')} → ${load.delivery_location ? cityLine(load.delivery_location) : t('loads.deliveryTbd', 'Delivery TBD')}`
    const when = toTime(whenOf(load))
    const facts = [
      kind === 'now' ? STATUS_META[load.status]?.label : null,
      load.load_number ? `#${load.load_number}` : null,
      Number.isNaN(when) ? null : dayLabel(when),
      load.miles ? `${load.miles.toLocaleString('en-US')} mi` : null,
    ].filter(Boolean).join(' · ')
    const rpm = perMile(load.rate, load.miles)
    return (
      <ListRow
        key={load.id}
        title={route}
        titleStyle={s.route}
        trailing={load.rate != null ? <Text style={s.pay}>{money(load.rate)}</Text> : undefined}
        subtitle={facts || undefined}
        trailingSub={rpm ? <Text style={s.rpm}>{rpm}</Text> : undefined}
        accessibilityLabel={[load.load_number, route, facts, load.rate != null ? money(load.rate) : null].filter(Boolean).join(', ')}
        onPress={() => { Haptics.selectionAsync(); router.push(`/load/${load.id}`) }}
        chevron
      />
    )
  }

  const windowOptions = [
    { value: '', label: t('v5.list.anyTime', 'Any time') },
    { value: 'next7', label: t('v5.list.next7', 'Next 7 days') },
    { value: 'past7', label: t('v5.list.past7', 'Last 7 days') },
    { value: 'past30', label: t('v5.list.past30', 'Last 30 days') },
  ]

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: TAB_SCREEN_BOTTOM }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        keyboardShouldPersistTaps="handled"
      >
        <PageHeader
          title={t('loads.title')}
          subtitle={loaded && all.length
            ? t('v5.loads.subtitle', '{{now}} under way · {{next}} next · {{week}} delivered this week', { now: counts.now, next: counts.next, week: thisWeek })
            : undefined}
        />
        <BriefCard brief={brief} loading={briefLoading} />
        <View style={{ height: 14 }} />

        {failed && loaded && all.length > 0 ? <StaleNotice onRetry={retry} /> : null}

        {!loaded ? (
          <ListSkeleton count={4} />
        ) : failed && all.length === 0 ? (
          <Panel><ErrorRetry onRetry={retry} title={t('v5.loads.errorTitle', 'Could not load your loads')} /></Panel>
        ) : all.length === 0 ? (
          <Panel><EmptyState icon={Package} title={t('loads.noLoadsAssigned', 'No loads assigned')} body={t('loads.dispatcherAssign')} /></Panel>
        ) : (
          <>
            <Toolbar
              search={{ value: q, onChange: setQ, placeholder: t('v5.loads.search', 'Search city, load # or broker') }}
              chips={{
                value: chip,
                onChange: setChip,
                items: [
                  { key: 'all', label: t('v5.list.all', 'All'), count: all.length },
                  { key: 'now', label: t('loads.now', 'Now'), count: counts.now },
                  { key: 'next', label: t('loads.next', 'Next'), count: counts.next },
                  { key: 'done', label: t('status.delivered', 'Delivered'), count: counts.done },
                  ...(counts.cancelled ? [{ key: 'cancelled', label: t('status.cancelled', 'Cancelled'), count: counts.cancelled }] : []),
                ],
              }}
              sort={{
                value: sort,
                onChange: setSort,
                options: [
                  { value: 'soonest', label: t('v5.loads.sortSoonest', 'Next up first') },
                  { value: 'newest', label: t('v5.list.newest', 'Newest first') },
                  { value: 'rate', label: t('v5.loads.sortRate', 'Highest rate') },
                  { value: 'rpm', label: t('v5.loads.sortRpm', 'Highest rate per mile') },
                ],
              }}
              filters={[
                { key: 'win', label: t('v5.list.date', 'Date'), value: win, onChange: setWin, options: windowOptions },
                ...(all.some((l) => l.broker_name) ? [{
                  key: 'broker', label: t('v5.loads.broker', 'Broker'), value: broker, onChange: setBroker,
                  options: optionsFrom(all, (l) => l.broker_name, t('v5.loads.anyBroker', 'Any broker')),
                }] : []),
              ]}
              onClear={clear}
              shown={shown.length}
              total={all.length}
            />

            {shown.length === 0 ? (
              <Panel><NoMatches onClear={clear} /></Panel>
            ) : groups.filter((g) => g.rows.length).map((g, gi) => {
              const foldable = g.kind === 'done' && foldDone
              const rows = foldable && !showDone ? [] : g.rows
              return (
                <View key={g.kind}>
                  <GroupHeader
                    first={gi === 0}
                    label={g.label}
                    count={g.rows.length}
                    color={g.color}
                    trailing={g.kind === 'done' && thisWeek > 0 ? t('v5.loads.thisWeek', '{{n}} this week', { n: thisWeek }) : undefined}
                  />
                  {rows.length ? <Panel>{rows.map(row)}</Panel> : null}
                  {foldable ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ expanded: showDone }}
                      onPress={() => { Haptics.selectionAsync(); setShowDone((v) => !v) }}
                      style={({ pressed }) => [s.fold, showDone && { marginTop: 8 }, pressed && { opacity: 0.75 }]}
                    >
                      <Text style={s.foldText}>
                        {showDone
                          ? t('v5.loads.hideDelivered', 'Hide delivered loads')
                          : g.rows.length > FOLD_AFTER
                            ? t('v5.loads.showDeliveredMany', 'Show all {{n}} delivered loads', { n: g.rows.length })
                            : t('v5.loads.showDelivered', 'Show delivered loads')}
                      </Text>
                      {showDone ? <ChevronUp size={20} color={colors.textMuted} /> : <ChevronDown size={20} color={colors.textMuted} />}
                    </Pressable>
                  ) : null}
                </View>
              )
            })}
          </>
        )}
      </ScrollView>
    </Screen>
  )
}

const s = StyleSheet.create({
  route: { fontSize: textSize.body, lineHeight: leading.body, fontWeight: '600' },
  pay: { fontSize: textSize.body, fontWeight: '600', color: colors.textPrimary, fontVariant: ['lining-nums'] },
  rpm: { fontSize: textSize.secondary, color: colors.textMuted, fontVariant: ['lining-nums'] },
  fold: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: touch.cab,
    paddingHorizontal: 16, borderRadius: 16, borderWidth: 1, borderColor: colors.cardEdge, backgroundColor: colors.cardFace,
  },
  foldText: { fontSize: textSize.body, fontWeight: '600', color: colors.textBody },
})
