import { textSize, leading, colors, fonts } from '../../lib/theme';
import { useEffect, useState, useCallback, useMemo, useRef } from 'react'
import { View, StyleSheet, ScrollView, RefreshControl } from 'react-native';
import { Screen, PageHeader, IconButton, Eyebrow, StatRow, SectionLabel, Panel, ListRow, InfoRow, Button, EmptyState, Notice, Sheet, GUTTER, TAB_SCREEN_BOTTOM } from '../../components/ui';
import StatusBadge, { statusLabel } from '../../components/StatusBadge';
import { money, dateRange, dateLocale } from '../../lib/format';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { Truck, HelpCircle, Download, Sparkles, FileText } from 'lucide-react-native'
import { useTranslation } from 'react-i18next'
import { getSettlements, getPaySummary, getBrief, type Settlement, type PaySummary, type DriverBrief } from '@/lib/api'
import { shareEstimatePdf, shareSettlementPdf } from '@/lib/settlementPdf'
import { toast } from '@/components/Toast'
import { cityLine } from '@/lib/stops'
import {
  Toolbar, GroupHeader, ListSkeleton, ErrorRetry, StaleNotice, NoMatches, CountChips,
  matches, inWindow, perMile, monthLabel, dayLabel, toTime, reachable,
} from '@/components/ListKit'

/** "Monday, Oct 12" from a date-only string, read as a local calendar day. */
function payday(isoDate: string): string {
  return new Date(`${isoDate}T12:00:00`).toLocaleDateString(dateLocale(), { weekday: 'long', month: 'short', day: 'numeric' })
}

/** A settlement's load line, as the office files it (lib/payStatement.ts). */
type SettlementLine = { route?: string; pickDate?: string | null; delDate?: string | null; amount?: number }
type SettlementDeduction = { label?: string; amount?: number }

export default function PayScreen() {
  const { t, i18n } = useTranslation()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const [settlements, setSettlements] = useState<Settlement[]>([])
  const [summary, setSummary] = useState<PaySummary | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [weekBrief, setWeekBrief] = useState<DriverBrief | null>(null)
  const [open, setOpen] = useState<Settlement | null>(null)
  const [sharing, setSharing] = useState(false)
  const hasStatements = useRef(false)

  const [weekChip, setWeekChip] = useState('all')
  const [q, setQ] = useState('')
  const [chip, setChip] = useState('all')
  const [win, setWin] = useState('')
  const [sort, setSort] = useState('newest')

  const fetch = useCallback(async (refresh = false) => {
    const lang = i18n.language === 'es' ? 'es' : 'en'
    const [ok, sett, sum, brief] = await Promise.all([reachable(), getSettlements(), getPaySummary(), getBrief('week', lang, refresh)])
    // No signal reads as "no statements" from the API; keep the last list.
    if (ok || !hasStatements.current) {
      const list = Array.isArray(sett) ? sett : []
      setSettlements(list)
      if (list.length) hasStatements.current = true
    }
    if (sum || ok) setSummary(sum)
    if (brief || ok) setWeekBrief(brief)
    setFailed(!ok)
    setLoaded(true)
  }, [i18n.language])

  useEffect(() => { fetch() }, [fetch])
  async function onRefresh() { setRefreshing(true); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); await fetch(true); setRefreshing(false) }
  const retry = () => { Haptics.selectionAsync(); fetch(true) }

  const usd = (n: number) => money(n, { cents: true })
  const w = summary?.this_week
  const last = summary?.last_week
  // Every figure on this screen comes from the API; the app does no pay maths.
  const change = summary && last && (last.loads > 0 || (w?.loads ?? 0) > 0) ? summary.change : null

  // ── This week's loads (short: chips only) ──
  const weekLoads = summary?.week_loads ?? []
  const weekDelivered = weekLoads.filter((l) => l.status === 'delivered').length
  const weekShown = weekLoads.filter((l) => weekChip === 'all' || (weekChip === 'delivered' ? l.status === 'delivered' : l.status !== 'delivered'))

  // ── Pay statements (grow every week: search, sort, filter) ──
  const statusCounts = useMemo(() => {
    const c = new Map<string, number>()
    for (const st of settlements) c.set(st.status, (c.get(st.status) ?? 0) + 1)
    return Array.from(c.entries())
  }, [settlements])

  const shown = useMemo(() => {
    const rows = settlements.filter((st) =>
      (chip === 'all' || st.status === chip)
      && (!win || inWindow(st.period_end, win))
      && matches(q, dateRange(st.period_start, st.period_end), statusLabel(st.status), st.truck_unit,
        ...((st.loads ?? []) as SettlementLine[]).map((l) => l.route)))
    const time = (st: Settlement) => { const v = toTime(st.period_end?.slice(0, 10)); return Number.isNaN(v) ? 0 : v }
    const by: Record<string, (a: Settlement, b: Settlement) => number> = {
      newest: (a, b) => time(b) - time(a),
      oldest: (a, b) => time(a) - time(b),
      net: (a, b) => (b.net_pay || 0) - (a.net_pay || 0),
    }
    return [...rows].sort(by[sort] ?? by.newest)
  }, [settlements, chip, win, q, sort])

  const groups = useMemo(() => {
    if (sort === 'net') return [{ key: 'all', label: t('v5.pay.allStatements', 'All statements'), items: shown }]
    const out: { key: string; label: string; items: Settlement[] }[] = []
    const at = new Map<string, number>()
    for (const st of shown) {
      const tm = toTime(st.period_end?.slice(0, 10))
      const d = new Date(Number.isNaN(tm) ? 0 : tm)
      const k = Number.isNaN(tm) ? 'none' : `${d.getFullYear()}-${d.getMonth()}`
      let i = at.get(k)
      if (i === undefined) { i = out.length; at.set(k, i); out.push({ key: k, label: Number.isNaN(tm) ? '—' : monthLabel(tm), items: [] }) }
      out[i].items.push(st)
    }
    return out
  }, [shown, sort, t])

  const clear = () => { setQ(''); setChip('all'); setWin(''); setSort('newest') }

  async function download(st: Settlement) {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    setSharing(true)
    try { await shareSettlementPdf(st) } catch { toast.error(t('pay.pdfFailed')) }
    setSharing(false)
  }

  const openLines = ((open?.loads ?? []) as SettlementLine[]).filter((l) => l.route || l.amount)
  const openDeductions = ((open?.deductions ?? []) as SettlementDeduction[]).filter((d) => (d.amount ?? 0) > 0)

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: TAB_SCREEN_BOTTOM }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        keyboardShouldPersistTaps="handled"
      >
        <PageHeader
          title={t('pay.title')}
          right={<IconButton icon={HelpCircle} label={t('pay.help', 'Help with pay')} onPress={() => router.push('/account/help')} />}
        />

        {failed && loaded && (summary || settlements.length > 0) ? <StaleNotice onRetry={retry} /> : null}

        {/* The one headline number on this screen: this week's estimated pay. */}
        <View style={s.hero}>
          <Eyebrow>
            {summary ? `${t('pay.thisWeek', 'This week')} · ${dateRange(summary.week_start, summary.week_end)}` : t('pay.thisWeek', 'This week')}
          </Eyebrow>
          {!loaded ? <View style={s.heroSk} /> : <Text style={s.heroAmount} numberOfLines={1} adjustsFontSizeToFit>{w ? usd(w.net) : '—'}</Text>}
          {summary ? <Text style={s.payday}>{t('pay.paysOn', 'Pays {{date}}', { date: payday(summary.pays_on) })}</Text> : null}
          {change !== null ? (
            <Text style={[s.change, { color: change > 0 ? colors.success : colors.textMuted }]}>
              {change === 0
                ? t('pay.sameAsLastWeek', 'Same as last week')
                : t(change > 0 ? 'pay.upVsLastWeek' : 'pay.downVsLastWeek', change > 0 ? '▲ {{amount}} vs last week' : '▼ {{amount}} vs last week', { amount: money(Math.abs(change)) })}
            </Text>
          ) : null}
          <Text style={s.note}>{t('pay.estimateFinal', 'An estimate. Your carrier’s settlement is final.')}</Text>
        </View>

        {/* The week in one line, from the same brief service (numbers from the API). */}
        {weekBrief ? (
          <View style={s.weekBrief}>
            <Sparkles size={16} color={colors.accent} style={{ marginTop: 3 }} />
            <Text style={s.weekBriefText}>{weekBrief.text}</Text>
          </View>
        ) : null}

        {loaded && !summary && !failed ? (
          <Notice>{t('pay.summaryFailed', 'Could not load this week’s pay. Pull down to try again.')}</Notice>
        ) : null}
        {summary?.fee_rate_missing && w && w.gross > 0 ? (
          <Notice tone="info">{t('pay.noFeeRate', 'Your dispatch fee rate is not set yet, so no fee is taken off this estimate.')}</Notice>
        ) : null}

        {!loaded ? (
          <ListSkeleton count={3} />
        ) : failed && !summary && settlements.length === 0 ? (
          <Panel><ErrorRetry onRetry={retry} title={t('v5.pay.errorTitle', 'Could not load your pay')} /></Panel>
        ) : (
          <>
            {w ? (
              <StatRow items={[
                { value: w.loads, label: t('home.loads', 'Loads') },
                { value: w.miles > 0 ? w.miles.toLocaleString('en-US') : '—', label: t('home.miles', 'Miles') },
                { value: w.miles > 0 ? money(w.gross / w.miles, { cents: true }) : '—', label: t('pay.perMile', 'per mile') },
              ]} />
            ) : null}

            {/* Each load of the week; a tap opens the load it came from. */}
            {summary ? (
              <>
                <GroupHeader label={t('pay.thisWeeksLoads', 'This week’s loads')} count={weekLoads.length} />
                {weekLoads.length > 0 ? (
                  <View style={{ marginBottom: 10 }}>
                    <CountChips
                      value={weekChip}
                      onChange={setWeekChip}
                      items={[
                        { key: 'all', label: t('v5.list.all', 'All'), count: weekLoads.length },
                        { key: 'delivered', label: t('status.delivered', 'Delivered'), count: weekDelivered },
                        { key: 'open', label: t('pay.inProgress', 'In progress'), count: weekLoads.length - weekDelivered },
                      ]}
                    />
                  </View>
                ) : null}
                {weekLoads.length === 0 ? (
                  <Panel><EmptyState icon={Truck} title={t('pay.noLoadsThisWeek', 'No loads this week yet')} body={t('pay.loadsAppear')} /></Panel>
                ) : weekShown.length === 0 ? (
                  <Panel><NoMatches onClear={() => setWeekChip('all')} /></Panel>
                ) : (
                  <Panel>
                    {weekShown.map((load) => {
                      const rpm = perMile(load.rate, load.miles)
                      const when = toTime(load.status === 'delivered' ? load.delivery_time : load.pickup_time)
                      return (
                        <ListRow
                          key={load.id}
                          title={`${cityLine(load.pickup_location)} → ${cityLine(load.delivery_location)}`}
                          trailing={<Text style={s.amount}>{money(load.rate || 0, { cents: true })}</Text>}
                          subtitle={[
                            load.load_number ? `#${load.load_number}` : null,
                            load.status === 'delivered' ? t('status.delivered') : t('pay.inProgress', 'In progress'),
                            Number.isNaN(when) ? null : dayLabel(when),
                          ].filter(Boolean).join(' · ')}
                          trailingSub={rpm ? <Text style={s.rpm}>{rpm}</Text> : undefined}
                          onPress={() => { Haptics.selectionAsync(); router.push(`/load/${load.id}`) }}
                          chevron
                        />
                      )
                    })}
                  </Panel>
                )}
              </>
            ) : null}

            {w ? (
              <>
                <SectionLabel>{t('pay.seeBreakdown')}</SectionLabel>
                <Panel>
                  <InfoRow label={t('pay.grossEarnings')} value={usd(w.gross)} />
                  {w.dispatch_fee_rate !== null ? (
                    <InfoRow label={t('pay.dispatchFeeRate', 'Dispatch fee ({{rate}}%)', { rate: w.dispatch_fee_rate })} value={`-${usd(w.dispatch_fee)}`} valueColor={colors.textMuted} />
                  ) : null}
                  <InfoRow label={`${t('pay.fleetFuel', 'Fuel, fleet card')} · ${w.fuel_count}`} value={w.fuel > 0 ? `-${usd(w.fuel)}` : usd(0)} valueColor={colors.textMuted} />
                  {w.other_deductions > 0 ? (
                    <InfoRow label={t('pay.otherDeductions', 'Other deductions')} value={`-${usd(w.other_deductions)}`} valueColor={colors.textMuted} />
                  ) : null}
                  <View style={s.total}><InfoRow label={t('v5.pay.youGet', 'You get')} value={<Text style={s.totalValue}>{usd(w.net)}</Text>} /></View>
                </Panel>
                {summary && summary.week_loads.length > 0 ? (
                  <Button
                    style={{ marginTop: 12 }}
                    variant="ghost"
                    icon={Download}
                    label={t('pay.downloadEstimate')}
                    onPress={async () => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
                      try { await shareEstimatePdf(summary) } catch { toast.error(t('pay.pdfFailed')) }
                    }}
                  />
                ) : null}
              </>
            ) : null}

            <SectionLabel>{t('v5.pay.statements', 'Pay statements')}</SectionLabel>
            {settlements.length === 0 ? (
              <Panel>
                <EmptyState icon={FileText} title={t('v5.pay.noStatements', 'No pay statements yet')} body={t('v5.pay.noStatementsBody', 'Your carrier’s settlements show up here once they issue one.')} />
              </Panel>
            ) : (
              <>
                <Toolbar
                  search={settlements.length > 4 ? { value: q, onChange: setQ, placeholder: t('v5.pay.search', 'Search dates or a city') } : undefined}
                  chips={{
                    value: chip,
                    onChange: setChip,
                    items: [
                      { key: 'all', label: t('v5.list.all', 'All'), count: settlements.length },
                      ...statusCounts.map(([k, n]) => ({ key: k, label: statusLabel(k), count: n })),
                    ],
                  }}
                  sort={{
                    value: sort,
                    onChange: setSort,
                    options: [
                      { value: 'newest', label: t('v5.list.newest', 'Newest first') },
                      { value: 'oldest', label: t('v5.list.oldest', 'Oldest first') },
                      { value: 'net', label: t('v5.pay.sortNet', 'Highest net pay') },
                    ],
                  }}
                  filters={[{
                    key: 'win', label: t('v5.list.date', 'Date'), value: win, onChange: setWin,
                    options: [
                      { value: '', label: t('v5.list.anyTime', 'Any time') },
                      { value: 'past30', label: t('v5.list.past30', 'Last 30 days') },
                      { value: 'past90', label: t('v5.list.past90', 'Last 90 days') },
                    ],
                  }]}
                  onClear={clear}
                  shown={shown.length}
                  total={settlements.length}
                />
                {shown.length === 0 ? (
                  <Panel><NoMatches onClear={clear} /></Panel>
                ) : groups.map((g, gi) => (
                  <View key={g.key}>
                    <GroupHeader
                      first={gi === 0}
                      label={g.label}
                      count={g.items.length}
                      trailing={usd(g.items.reduce((sum, st) => sum + (st.net_pay || 0), 0))}
                    />
                    <Panel>
                      {g.items.map((st) => (
                        <ListRow
                          key={st.id}
                          title={dateRange(st.period_start, st.period_end)}
                          trailing={<Text style={s.amount}>{usd(st.net_pay || 0)}</Text>}
                          subtitle={t('v5.pay.loadsCount', '{{count}} loads', { count: st.loads?.length || 0 })}
                          trailingSub={<StatusBadge status={st.status} />}
                          accessibilityLabel={`${dateRange(st.period_start, st.period_end)}, ${usd(st.net_pay || 0)}, ${statusLabel(st.status)}`}
                          onPress={() => { Haptics.selectionAsync(); setOpen(st) }}
                          chevron
                        />
                      ))}
                    </Panel>
                  </View>
                ))}
              </>
            )}
          </>
        )}
      </ScrollView>

      {/* A statement's own lines; the PDF is the official copy. */}
      <Sheet
        visible={open !== null}
        eyebrow={t('v5.pay.statement', 'Pay statement')}
        title={open ? dateRange(open.period_start, open.period_end) : ''}
        onClose={() => setOpen(null)}
        footer={open ? (
          <Button size="lg" icon={Download} label={t('pay.downloadStatement', 'Download pay statement')} loading={sharing} onPress={() => download(open)} />
        ) : undefined}
      >
        {open ? (
          <>
            <View style={{ marginBottom: 4 }}><StatusBadge status={open.status} /></View>
            <SectionLabel>{t('v5.pay.loadsHauled', 'Loads')}</SectionLabel>
            {openLines.length === 0 ? (
              <Panel><Text style={s.sheetNote}>{t('v5.pay.noLines', 'This statement lists no loads.')}</Text></Panel>
            ) : (
              <Panel>
                {openLines.map((l, i) => (
                  <ListRow
                    key={i}
                    title={l.route || t('loads.load', 'Load')}
                    trailing={<Text style={s.amount}>{usd(Number(l.amount) || 0)}</Text>}
                    subtitle={[l.pickDate ? dayLabel(toTime(l.pickDate.slice(0, 10))) : null, l.delDate ? dayLabel(toTime(l.delDate.slice(0, 10))) : null].filter(Boolean).join(' → ') || undefined}
                  />
                ))}
              </Panel>
            )}
            <SectionLabel>{t('pay.seeBreakdown')}</SectionLabel>
            <Panel>
              <InfoRow label={t('pay.grossEarnings')} value={usd(open.gross_pay || 0)} />
              {openDeductions.map((d, i) => (
                <InfoRow key={i} label={d.label || t('pay.otherDeductions', 'Other deductions')} value={`-${usd(Number(d.amount) || 0)}`} valueColor={colors.textMuted} />
              ))}
              <View style={s.total}><InfoRow label={t('pay.netPay', 'Net Pay')} value={<Text style={s.totalValue}>{usd(open.net_pay || 0)}</Text>} /></View>
            </Panel>
            {open.notes ? <Text style={s.sheetNote}>{open.notes}</Text> : null}
          </>
        ) : null}
      </Sheet>
    </Screen>
  )
}

const s = StyleSheet.create({
  hero: { gap: 6, marginBottom: 20 },
  heroAmount: { fontFamily: fonts.display, fontSize: 56, lineHeight: 60, color: colors.textPrimary, fontVariant: ['lining-nums'] },
  heroSk: { height: 56, width: '60%', borderRadius: 12, backgroundColor: colors.panelPressed },
  payday: { fontSize: textSize.body, lineHeight: leading.body, fontWeight: '600', color: colors.textBody },
  change: { fontSize: textSize.body, lineHeight: leading.body, fontWeight: '600', fontVariant: ['lining-nums'] },
  note: { fontSize: textSize.secondary, color: colors.textMuted, lineHeight: leading.secondary },
  weekBrief: { flexDirection: 'row', gap: 10, padding: 14, marginBottom: 18, borderRadius: 16, backgroundColor: colors.accentSoft, borderWidth: 1, borderColor: colors.accentLine },
  weekBriefText: { flex: 1, fontSize: textSize.body, lineHeight: leading.body, color: colors.textPrimary },
  amount: { fontSize: textSize.body, fontWeight: '600', color: colors.textPrimary, fontVariant: ['lining-nums'] },
  rpm: { fontSize: textSize.secondary, color: colors.textMuted, fontVariant: ['lining-nums'] },
  total: { backgroundColor: colors.accentSoft },
  totalValue: { fontSize: textSize.button, fontWeight: '700', color: colors.textPrimary, fontVariant: ['lining-nums'] },
  sheetNote: { fontSize: textSize.secondary, color: colors.textMuted, lineHeight: leading.secondary, padding: 16 },
})
