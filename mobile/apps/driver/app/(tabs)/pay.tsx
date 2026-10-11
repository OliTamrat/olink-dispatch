import { textSize, leading, colors, fonts } from '../../lib/theme';
import { useEffect, useState, useCallback } from 'react'
import { View, StyleSheet, ScrollView, RefreshControl } from 'react-native';
import { Screen, PageHeader, IconButton, Eyebrow, StatRow, SectionLabel, Panel, ListRow, InfoRow, Button, EmptyState, GUTTER } from '../../components/ui';
import StatusBadge from '../../components/StatusBadge';
import { money, dateRange, dateLocale } from '../../lib/format';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { Truck, HelpCircle, Download } from 'lucide-react-native'
import { useTranslation } from 'react-i18next'
import { getSettlements, getLoadHistory, getFuelEntries, getDriverProfile, type Settlement, type DriverLoad, type FuelEntry } from '@/lib/api'
import { generateSettlementPdf, shareSettlementPdf } from '@/lib/settlementPdf'
import { toast } from '@/components/Toast'

const DISPATCH_FEE_RATE = 0.09

function fmtDate(d: string | null) {
  if (!d) return '--'
  return new Date(d).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' })
}

export default function PayScreen() {
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const [settlements, setSettlements] = useState<Settlement[]>([])
  const [deliveredLoads, setDeliveredLoads] = useState<DriverLoad[]>([])
  const [fuelEntries, setFuelEntries] = useState<FuelEntry[]>([])
  const [refreshing, setRefreshing] = useState(false)

  const fetch = useCallback(async () => {
    try {
      const [sett, hist, fuel] = await Promise.all([getSettlements(), getLoadHistory(), getFuelEntries()])
      setSettlements(Array.isArray(sett) ? sett : [])
      setDeliveredLoads(hist)
      setFuelEntries(fuel)
    } catch {}
  }, [])

  useEffect(() => { fetch() }, [fetch])
  async function onRefresh() { setRefreshing(true); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); await fetch(); setRefreshing(false) }

  const grossEarnings = deliveredLoads.reduce((sum, l) => sum + (l.rate || 0), 0)
  const dispatchFee = grossEarnings * DISPATCH_FEE_RATE
  const totalFuel = fuelEntries.reduce((sum, e) => sum + (e.amount || 0), 0)
  const netEarnings = grossEarnings - dispatchFee - totalFuel
  const totalMiles = deliveredLoads.reduce((sum, l) => sum + (l.miles || 0), 0)
  const ratePerMile = totalMiles > 0 ? grossEarnings / totalMiles : 0

  // The period the estimate covers: earliest pickup to latest delivery, one date
  // when it is a single day (was "May 19 – May 19").
  const loadDates = deliveredLoads.flatMap((l) => [l.pickup_time, l.delivery_time]).filter((d): d is string => !!d).sort()
  const period = loadDates.length === 0 ? null
    : fmtDate(loadDates[0]) === fmtDate(loadDates[loadDates.length - 1]) ? fmtDate(loadDates[0])
    : `${fmtDate(loadDates[0])} – ${fmtDate(loadDates[loadDates.length - 1])}`

  const now = new Date()
  const daysUntilMon = (8 - now.getDay()) % 7 || 7
  const nextPayout = new Date(now); nextPayout.setDate(now.getDate() + daysUntilMon)

  const usd = (n: number) => money(Math.max(0, n), { cents: true })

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

        <View style={s.hero}>
          <Eyebrow>{period ?? t('pay.noEarnings', 'No earnings yet')}</Eyebrow>
          <Text style={s.heroAmount}>{usd(netEarnings)}</Text>
          <Text style={s.heroSub}>
            {t('pay.estimateNote', 'Estimated net after the dispatch fee and fuel.')} {t('pay.nextPayout', { date: fmtDate(nextPayout.toISOString()) })}.
          </Text>
        </View>
        <StatRow items={[
          { value: deliveredLoads.length, label: t('home.loads', 'Loads') },
          { value: totalMiles > 0 ? totalMiles.toLocaleString('en-US') : '—', label: t('home.miles', 'Miles') },
          { value: totalMiles > 0 ? money(ratePerMile, { cents: true }) : '—', label: t('pay.perMile', 'per mile') },
        ]} />

        <SectionLabel>{t('pay.seeBreakdown')}</SectionLabel>
        <Panel>
          <InfoRow label={t('pay.grossEarnings')} value={usd(grossEarnings)} />
          <InfoRow label={t('pay.dispatchFee')} value={dispatchFee > 0 ? `-${usd(dispatchFee)}` : usd(0)} valueColor={colors.textMuted} />
          <InfoRow label={`${t('pay.fuelExpenses')} · ${fuelEntries.length}`} value={totalFuel > 0 ? `-${usd(totalFuel)}` : usd(0)} valueColor={colors.textMuted} />
          <InfoRow label={t('pay.netEarnings')} value={usd(netEarnings)} />
        </Panel>
        {deliveredLoads.length > 0 ? (
          <Button
            style={{ marginTop: 12 }}
            variant="ghost"
            icon={Download}
            label={t('pay.downloadEstimate')}
            onPress={async () => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
              const profile = await getDriverProfile()
              await generateSettlementPdf(profile?.full_name || 'Driver', deliveredLoads, totalFuel, DISPATCH_FEE_RATE)
            }}
          />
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

        <SectionLabel>{t('pay.loadEarnings')}</SectionLabel>
        {deliveredLoads.length === 0 ? (
          <Panel><EmptyState icon={Truck} title={t('pay.noLoads')} body={t('pay.loadsAppear')} /></Panel>
        ) : (
          <Panel>
            {deliveredLoads.map((load) => (
              <ListRow
                key={load.id}
                title={<Text style={s.num}>{load.load_number || t('loads.load', 'Load')}</Text>}
                trailing={<Text style={s.amount}>{money(load.rate || 0, { cents: true })}</Text>}
                subtitle={`${load.pickup_location || '?'} → ${load.delivery_location || '?'}`}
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
  heroAmount: { fontFamily: fonts.display, fontSize: 52, lineHeight: 56, color: colors.textPrimary, fontVariant: ['lining-nums'] },
  heroSub: { fontSize: textSize.secondary, color: colors.textMuted, lineHeight: leading.secondary },
  amount: { fontSize: textSize.body, fontWeight: '600', color: colors.textPrimary, fontVariant: ['lining-nums'] },
  num: { fontFamily: fonts.mono, fontSize: textSize.body, color: colors.textPrimary },
  rpm: { fontSize: textSize.secondary, color: colors.textMuted, fontVariant: ['lining-nums'] },
})
