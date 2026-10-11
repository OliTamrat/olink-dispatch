import { textSize, leading, colors, fonts } from '../../lib/theme';
import { useEffect, useState, useCallback } from 'react'
import { View, StyleSheet, ScrollView, RefreshControl } from 'react-native';
import { Screen, PageHeader, IconButton, Eyebrow, StatRow, SectionLabel, Panel, ListRow, InfoRow, Button, EmptyState, Notice, GUTTER } from '../../components/ui';
import StatusBadge from '../../components/StatusBadge';
import { money, dateRange, dateLocale } from '../../lib/format';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { Truck, HelpCircle, Download, Sparkles } from 'lucide-react-native'
import { useTranslation } from 'react-i18next'
import { getSettlements, getPaySummary, getBrief, type Settlement, type PaySummary, type DriverBrief } from '@/lib/api'
import { shareEstimatePdf, shareSettlementPdf } from '@/lib/settlementPdf'
import { toast } from '@/components/Toast'

/** "Monday, Oct 12" from a date-only string, read as a local calendar day. */
function payday(isoDate: string): string {
  return new Date(`${isoDate}T12:00:00`).toLocaleDateString(dateLocale(), { weekday: 'long', month: 'short', day: 'numeric' })
}

export default function PayScreen() {
  const { t, i18n } = useTranslation()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const [settlements, setSettlements] = useState<Settlement[]>([])
  const [summary, setSummary] = useState<PaySummary | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [weekBrief, setWeekBrief] = useState<DriverBrief | null>(null)

  const fetch = useCallback(async (refresh = false) => {
    const lang = i18n.language === 'es' ? 'es' : 'en'
    const [sett, sum, brief] = await Promise.all([getSettlements(), getPaySummary(), getBrief('week', lang, refresh)])
    setSettlements(Array.isArray(sett) ? sett : [])
    setSummary(sum)
    setWeekBrief(brief)
    setLoaded(true)
  }, [i18n.language])

  useEffect(() => { fetch() }, [fetch])
  async function onRefresh() { setRefreshing(true); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); await fetch(true); setRefreshing(false) }

  const usd = (n: number) => money(n, { cents: true })
  const w = summary?.this_week
  const last = summary?.last_week
  // Every figure on this screen comes from the API; the app does no pay maths.
  const change = summary && last && (last.loads > 0 || (w?.loads ?? 0) > 0) ? summary.change : null

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: 110 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
      >
        <PageHeader
          title={t('pay.title')}
          right={<IconButton icon={HelpCircle} label={t('pay.help', 'Help with pay')} onPress={() => router.push('/account/help')} />}
        />

        {/* The one headline number on this screen: this week's estimated pay. */}
        <View style={s.hero}>
          <Eyebrow>
            {summary ? `${t('pay.thisWeek', 'This week')} · ${dateRange(summary.week_start, summary.week_end)}` : t('pay.thisWeek', 'This week')}
          </Eyebrow>
          <Text style={s.heroAmount}>{w ? usd(w.net) : '—'}</Text>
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

        {loaded && !summary ? (
          <Notice>{t('pay.summaryFailed', 'Could not load this week’s pay. Pull down to try again.')}</Notice>
        ) : null}
        {summary?.fee_rate_missing && w && w.gross > 0 ? (
          <Notice tone="info">{t('pay.noFeeRate', 'Your dispatch fee rate is not set yet, so no fee is taken off this estimate.')}</Notice>
        ) : null}

        {w ? (
          <>
            <StatRow items={[
              { value: w.loads, label: t('home.loads', 'Loads') },
              { value: w.miles > 0 ? w.miles.toLocaleString('en-US') : '—', label: t('home.miles', 'Miles') },
              { value: w.miles > 0 ? money(w.gross / w.miles, { cents: true }) : '—', label: t('pay.perMile', 'per mile') },
            ]} />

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
              <InfoRow label={t('pay.netEarnings')} value={usd(w.net)} />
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

        {settlements.length > 0 ? (
          <>
            <SectionLabel>{t('pay.settlementHistory')}</SectionLabel>
            <Panel>
              {settlements.map((st) => (
                <ListRow
                  key={st.id}
                  title={dateRange(st.period_start, st.period_end)}
                  trailing={<Text style={s.amount}>{usd(st.net_pay || 0)}</Text>}
                  subtitle={`${st.loads?.length || 0} ${t('home.loads', 'loads').toLowerCase()} · ${t('pay.tapToDownload')}`}
                  trailingSub={<StatusBadge status={st.status} />}
                  accessibilityLabel={t('pay.downloadStatement', 'Download pay statement')}
                  onPress={async () => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
                    try { await shareSettlementPdf(st) } catch { toast.error(t('pay.pdfFailed')) }
                  }}
                />
              ))}
            </Panel>
          </>
        ) : null}

        <SectionLabel>{t('pay.thisWeeksLoads', 'This week’s loads')}</SectionLabel>
        {!summary || summary.week_loads.length === 0 ? (
          <Panel><EmptyState icon={Truck} title={t('pay.noLoadsThisWeek', 'No loads this week yet')} body={t('pay.loadsAppear')} /></Panel>
        ) : (
          <Panel>
            {summary.week_loads.map((load) => (
              <ListRow
                key={load.id}
                title={`${(load.pickup_location || '?').split(',')[0]} → ${(load.delivery_location || '?').split(',')[0]}`}
                trailing={<Text style={s.amount}>{money(load.rate || 0, { cents: true })}</Text>}
                subtitle={[load.load_number, load.status === 'delivered' ? t('status.delivered') : t('pay.inProgress', 'In progress')].filter(Boolean).join(' · ')}
                trailingSub={load.miles && load.rate ? <Text style={s.rpm}>{money(load.rate / load.miles, { cents: true })}/mi</Text> : undefined}
                onPress={() => { Haptics.selectionAsync(); router.push(`/load/${load.id}`) }}
              />
            ))}
          </Panel>
        )}
      </ScrollView>
    </Screen>
  )
}

const s = StyleSheet.create({
  hero: { gap: 6, marginBottom: 20 },
  heroAmount: { fontFamily: fonts.display, fontSize: 56, lineHeight: 60, color: colors.textPrimary, fontVariant: ['lining-nums'] },
  payday: { fontSize: textSize.body, lineHeight: leading.body, fontWeight: '600', color: colors.textBody },
  change: { fontSize: textSize.body, lineHeight: leading.body, fontWeight: '600', fontVariant: ['lining-nums'] },
  note: { fontSize: textSize.secondary, color: colors.textMuted, lineHeight: leading.secondary },
  weekBrief: { flexDirection: 'row', gap: 10, padding: 14, marginBottom: 18, borderRadius: 16, backgroundColor: colors.accentSoft, borderWidth: 1, borderColor: colors.accentLine },
  weekBriefText: { flex: 1, fontSize: textSize.body, lineHeight: leading.body, color: colors.textPrimary },
  amount: { fontSize: textSize.body, fontWeight: '600', color: colors.textPrimary, fontVariant: ['lining-nums'] },
  rpm: { fontSize: textSize.secondary, color: colors.textMuted, fontVariant: ['lining-nums'] },
})
