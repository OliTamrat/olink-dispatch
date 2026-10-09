import { colors, fonts } from '../../lib/theme';
import { useEffect, useState, useCallback } from 'react'
import { View, StyleSheet, ScrollView, Pressable, RefreshControl } from 'react-native';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import {
  DollarSign, ChevronRight, ChevronDown, ChevronUp,
  Wallet, Truck, HelpCircle, MapPin, ArrowRight,
  Fuel, CreditCard, TrendingUp, Calendar, Clock, Download,
} from 'lucide-react-native'
import { useTranslation } from 'react-i18next'
import { getSettlements, getLoadHistory, getFuelEntries, getDriverProfile, type Settlement, type DriverLoad, type FuelEntry } from '@/lib/api'
import { generateSettlementPdf, shareSettlementPdf } from '@/lib/settlementPdf'
import { toast } from '@/components/Toast'

const DISPATCH_FEE_RATE = 0.09

function fmtDate(d: string | null) {
  if (!d) return '--'
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

export default function PayScreen() {
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const [settlements, setSettlements] = useState<Settlement[]>([])
  const [deliveredLoads, setDeliveredLoads] = useState<DriverLoad[]>([])
  const [fuelEntries, setFuelEntries] = useState<FuelEntry[]>([])
  const [refreshing, setRefreshing] = useState(false)
  const [showBreakdown, setShowBreakdown] = useState(false)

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

  const oldestDate = deliveredLoads.length > 0
    ? deliveredLoads.reduce((o, l) => { const d = l.pickup_time || l.delivery_time; return d && d < o ? d : o }, deliveredLoads[0].pickup_time || new Date().toISOString())
    : null
  const newestDate = deliveredLoads.length > 0
    ? deliveredLoads[0].delivery_time || new Date().toISOString()
    : null

  const now = new Date()
  const daysUntilMon = (8 - now.getDay()) % 7 || 7
  const nextPayout = new Date(now); nextPayout.setDate(now.getDate() + daysUntilMon)

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <ScrollView contentContainerStyle={{ paddingBottom: 100 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.success} />}>

        <View style={s.header}>
          <Text style={s.title}>{t('pay.title')}</Text>
          <Pressable style={s.helpBtn} onPress={() => { Haptics.selectionAsync(); router.push('/account/help') }}>
            <HelpCircle size={20} color={colors.textSecondary} />
            <Text style={s.helpText}>Help</Text>
          </Pressable>
        </View>

        {/* Net earnings hero card — green theme like fuel's amber */}
        <View style={s.heroCard}>
          <View style={s.heroRow}>
            <View style={{ flex: 1 }}>
              <Text style={s.heroLabel}>
                {oldestDate && newestDate ? `${fmtDate(oldestDate)} - ${fmtDate(newestDate)}` : 'No earnings yet'}
              </Text>
              <Text style={s.heroAmount}>
                ${netEarnings > 0 ? netEarnings.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '0.00'}
              </Text>
            </View>
            <View style={s.heroIcon}>
              <TrendingUp size={28} color={colors.success} />
            </View>
          </View>
          <View style={s.heroStats}>
            <View style={s.heroStat}>
              <Text style={s.heroStatVal}>{deliveredLoads.length}</Text>
              <Text style={s.heroStatLabel}>Loads</Text>
            </View>
            <View style={s.heroStatDivider} />
            <View style={s.heroStat}>
              <Text style={s.heroStatVal}>{totalMiles.toLocaleString()}</Text>
              <Text style={s.heroStatLabel}>Miles</Text>
            </View>
            <View style={s.heroStatDivider} />
            <View style={s.heroStat}>
              <Text style={s.heroStatVal}>${ratePerMile.toFixed(2)}</Text>
              <Text style={s.heroStatLabel}>$/Mile</Text>
            </View>
          </View>
          {/* See details toggle */}
          <Pressable style={s.detailsToggle} onPress={() => { Haptics.selectionAsync(); setShowBreakdown(!showBreakdown) }}>
            <Text style={s.detailsToggleText}>{t('pay.seeBreakdown')}</Text>
            {showBreakdown ? <ChevronUp size={16} color={colors.success} /> : <ChevronDown size={16} color={colors.success} />}
          </Pressable>
        </View>

        {/* Breakdown panel */}
        {showBreakdown && (
          <View style={s.breakdownCard}>
            <BreakdownRow label={t('pay.grossEarnings')} value={`$${grossEarnings.toFixed(2)}`} color={colors.textPrimary} />
            <View style={s.breakdownDivider} />
            <BreakdownRow label={t('pay.dispatchFee')} value={`-$${dispatchFee.toFixed(2)}`} color={colors.error} icon={CreditCard} />
            <View style={s.breakdownDivider} />
            <BreakdownRow label={`Fuel (${fuelEntries.length} fill-ups)`} value={`-$${totalFuel.toFixed(2)}`} color={colors.warning} icon={Fuel} />
            <View style={s.breakdownDivider} />
            <View style={[s.breakdownRow, { paddingVertical: 14 }]}>
              <Text style={[s.breakdownLabel, { color: colors.success, fontWeight: '800', fontSize: 16 }]}>{t('pay.netEarnings')}</Text>
              <Text style={[s.breakdownVal, { color: colors.success, fontWeight: '800', fontSize: 20 }]}>
                ${netEarnings > 0 ? netEarnings.toFixed(2) : '0.00'}
              </Text>
            </View>
          </View>
        )}

        {/* Wallet card — matches fuel card visual style */}
        <View style={s.walletSection}>
          <View style={s.walletHeader}>
            <Wallet size={18} color={colors.success} />
            <Text style={s.walletHeaderText}>{t('pay.wallet')}</Text>
          </View>
          <View style={s.walletVisual}>
            <Text style={s.walletType}>BALANCE</Text>
            <Text style={s.walletAmount}>
              ${netEarnings > 0 ? netEarnings.toLocaleString(undefined, { minimumFractionDigits: 2 }) : '0.00'}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
              <Clock size={12} color="rgba(255,255,255,0.6)" />
              <Text style={s.walletPayout}>Next payout {fmtDate(nextPayout.toISOString())}</Text>
            </View>
          </View>
          <Pressable style={s.cashOutBtn}>
            <DollarSign size={16} color={colors.black} />
            <Text style={s.cashOutText}>{t('pay.cashOut')}</Text>
          </Pressable>
        </View>

        {/* Load earnings list */}
        <Text style={s.sectionHeader}>{t('pay.loadEarnings')}</Text>
        {deliveredLoads.length === 0 ? (
          <View style={s.empty}>
            <View style={s.emptyIcon}><Truck size={28} color={colors.textMuted} strokeWidth={1.5} /></View>
            <Text style={s.emptyTitle}>{t('pay.noLoads')}</Text>
            <Text style={s.emptySub}>{t('pay.loadsAppear')}</Text>
          </View>
        ) : (
          <View style={{ paddingHorizontal: 16, gap: 8 }}>
            {deliveredLoads.map(load => (
              <Pressable key={load.id} style={s.loadCard}
                onPress={() => { Haptics.selectionAsync(); router.push(`/load/${load.id}`) }}>
                <View style={s.loadIcon}><Truck size={18} color={colors.success} /></View>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={s.loadNum}>{load.load_number || 'Load'}</Text>
                    {load.miles != null && (
                      <View style={s.milesBadge}><Text style={s.milesBadgeText}>{load.miles} mi</Text></View>
                    )}
                  </View>
                  <View style={s.loadRoute}>
                    <MapPin size={10} color={colors.textSecondary} />
                    <Text style={s.loadRouteText} numberOfLines={1}>{load.pickup_location || '?'}</Text>
                    <ArrowRight size={8} color={colors.textMuted} />
                    <Text style={s.loadRouteText} numberOfLines={1}>{load.delivery_location || '?'}</Text>
                  </View>
                  {load.delivery_time && <Text style={s.loadDate}>{fmtDate(load.delivery_time)}</Text>}
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={s.loadRate}>${(load.rate || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</Text>
                  {load.miles != null && load.rate != null && (
                    <Text style={s.loadRpm}>${(load.rate / load.miles).toFixed(2)}/mi</Text>
                  )}
                </View>
                <ChevronRight size={16} color={colors.textMuted} />
              </Pressable>
            ))}

            {/* Totals */}
            <View style={s.totalCard}>
              <TotalRow label={`Gross (${deliveredLoads.length} loads)`} value={`$${grossEarnings.toFixed(2)}`} />
              <View style={s.totalDivider} />
              <TotalRow label="Dispatch Fee (9%)" value={`-$${dispatchFee.toFixed(2)}`} color={colors.error} icon={CreditCard} />
              <View style={s.totalDivider} />
              <TotalRow label={t('pay.fuelExpenses')} value={`-$${totalFuel.toFixed(2)}`} color={colors.warning} icon={Fuel} />
              <View style={s.totalDivider} />
              <View style={[s.totalRow, { paddingVertical: 14 }]}>
                <Text style={[s.totalLabel, { color: colors.success, fontWeight: '800' }]}>{t('pay.netPay')}</Text>
                <Text style={[s.totalVal, { color: colors.success, fontWeight: '800', fontSize: 20 }]}>
                  ${netEarnings > 0 ? netEarnings.toFixed(2) : '0.00'}
                </Text>
              </View>
            </View>

            {/* Download PDF */}
            <Pressable style={s.pdfBtn} onPress={async () => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
              const profile = await getDriverProfile()
              await generateSettlementPdf(profile?.full_name || 'Driver', deliveredLoads, totalFuel, DISPATCH_FEE_RATE)
            }}>
              <Download size={16} color={colors.brandLight} />
              <Text style={s.pdfBtnText}>{t('pay.downloadEstimate')}</Text>
            </Pressable>
          </View>
        )}

        {/* Settlements */}
        {settlements.length > 0 && (
          <>
            <Text style={[s.sectionHeader, { marginTop: 24 }]}>{t('pay.settlementHistory')}</Text>
            <Text style={s.settlementHint}>{t('pay.tapToDownload')}</Text>
            <View style={{ paddingHorizontal: 16 }}>
              {settlements.map(st => (
                <Pressable key={st.id} style={s.settlementRow} accessibilityLabel="Download settlement PDF"
                  onPress={async () => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
                    try { await shareSettlementPdf(st) } catch { toast.error(t('pay.pdfFailed')) }
                  }}>
                  <View style={s.settlementIcon}><DollarSign size={18} color={colors.success} /></View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.settlementAmount}>${(st.net_pay || 0).toFixed(2)}</Text>
                    <Text style={s.settlementMeta}>{fmtDate(st.period_start)} - {fmtDate(st.period_end)} · {st.loads?.length || 0} loads</Text>
                  </View>
                  <View style={[s.statusPill, { backgroundColor: st.status === 'paid' ? 'rgba(16,185,129,0.12)' : 'rgba(245,158,11,0.12)' }]}>
                    <Text style={[s.statusPillText, { color: st.status === 'paid' ? colors.success : colors.warning }]}>
                      {st.status === 'paid' ? 'Paid' : st.status}
                    </Text>
                  </View>
                  <ChevronRight size={16} color={colors.textMuted} />
                </Pressable>
              ))}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  )
}

function BreakdownRow({ label, value, color, icon: Icon }: { label: string; value: string; color: string; icon?: any }) {
  return (
    <View style={s.breakdownRow}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {Icon && <Icon size={14} color={color} />}
        <Text style={[s.breakdownLabel, { color }]}>{label}</Text>
      </View>
      <Text style={[s.breakdownVal, { color }]}>{value}</Text>
    </View>
  )
}

function TotalRow({ label, value, color, icon: Icon }: { label: string; value: string; color?: string; icon?: any }) {
  return (
    <View style={s.totalRow}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {Icon && <Icon size={13} color={color || colors.textSecondary} />}
        <Text style={[s.totalLabel, color ? { color } : {}]}>{label}</Text>
      </View>
      <Text style={[s.totalVal, color ? { color } : {}]}>{value}</Text>
    </View>
  )
}

const s = StyleSheet.create({
  settlementHint: { color: colors.textMuted, fontSize: 12, paddingHorizontal: 16, marginTop: -4, marginBottom: 8 },
  root: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8 },
  title: { fontSize: 34, fontFamily: fonts.display, color: colors.textPrimary, letterSpacing: -0.2 },
  helpBtn: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  helpText: { fontSize: 15, fontWeight: '600', color: colors.textSecondary },

  // Hero card — green theme
  heroCard: { marginHorizontal: 16, marginTop: 12, backgroundColor: colors.card, borderRadius: 20, padding: 22, borderWidth: 0.5, borderColor: colors.border },
  heroRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 18 },
  heroLabel: { fontSize: 14, color: colors.textSecondary, fontWeight: '600' },
  heroAmount: { fontSize: 42, fontFamily: fonts.display, color: colors.textPrimary, letterSpacing: -0.2, marginTop: 4 },
  heroIcon: { width: 56, height: 56, borderRadius: 18, backgroundColor: 'rgba(16,185,129,0.12)', alignItems: 'center', justifyContent: 'center' },
  heroStats: { flexDirection: 'row', backgroundColor: colors.border, borderRadius: 14, padding: 14 },
  heroStat: { flex: 1, alignItems: 'center' },
  heroStatVal: { fontSize: 18, fontWeight: '700', color: colors.textPrimary },
  heroStatLabel: { fontSize: 12, color: colors.textSecondary, marginTop: 2, fontWeight: '500' },
  heroStatDivider: { width: 1, backgroundColor: '#3F3F46', marginVertical: 2 },
  detailsToggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 16, paddingVertical: 10, backgroundColor: 'rgba(16,185,129,0.08)', borderRadius: 12, borderWidth: 0.5, borderColor: 'rgba(16,185,129,0.15)' },
  detailsToggleText: { fontSize: 15, fontWeight: '700', color: colors.success },

  // Breakdown
  breakdownCard: { marginHorizontal: 16, marginTop: 8, backgroundColor: colors.card, borderRadius: 16, padding: 16, borderWidth: 0.5, borderColor: colors.border },
  breakdownRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10 },
  breakdownLabel: { fontSize: 14, fontWeight: '500' },
  breakdownVal: { fontSize: 15, fontWeight: '700' },
  breakdownDivider: { height: 0.5, backgroundColor: colors.border },

  // Wallet — green card style
  walletSection: { marginHorizontal: 16, marginTop: 24, backgroundColor: colors.card, borderRadius: 18, padding: 18, borderWidth: 0.5, borderColor: colors.border },
  walletHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 14 },
  walletHeaderText: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  walletVisual: { backgroundColor: colors.success, borderRadius: 14, padding: 18 },
  walletType: { fontSize: 10, fontWeight: '700', color: 'rgba(0,0,0,0.4)', letterSpacing: 1.5 },
  walletAmount: { fontSize: 28, fontWeight: '800', color: colors.black, letterSpacing: -0.5, marginTop: 4 },
  walletPayout: { fontSize: 13, color: 'rgba(0,0,0,0.5)' },
  cashOutBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 14, height: 48, borderRadius: 12, backgroundColor: colors.success },
  cashOutText: { fontSize: 16, fontWeight: '800', color: colors.black },

  // Section
  sectionHeader: { fontSize: 20, fontWeight: '800', color: colors.textPrimary, letterSpacing: -0.3, paddingHorizontal: 16, marginTop: 28, marginBottom: 12 },

  // Load cards
  loadCard: { flexDirection: 'row', gap: 12, backgroundColor: colors.card, borderRadius: 16, padding: 16, borderWidth: 0.5, borderColor: colors.border, alignItems: 'center' },
  loadIcon: { width: 42, height: 42, borderRadius: 12, backgroundColor: 'rgba(16,185,129,0.1)', alignItems: 'center', justifyContent: 'center' },
  loadNum: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  milesBadge: { backgroundColor: colors.border, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  milesBadgeText: { fontSize: 10, fontWeight: '600', color: colors.textSecondary },
  loadRate: { fontSize: 18, fontWeight: '800', color: colors.success },
  loadRpm: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  loadRoute: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  loadRouteText: { fontSize: 13, color: colors.textSecondary, flex: 1 },
  loadDate: { fontSize: 12, color: colors.textMuted, marginTop: 3 },

  // Totals
  pdfBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 48, borderRadius: 12, backgroundColor: 'rgba(124,58,237,0.08)', borderWidth: 1, borderColor: 'rgba(124,58,237,0.2)', marginTop: 12 },
  pdfBtnText: { fontSize: 15, fontWeight: '700', color: colors.brandLight },
  totalCard: { backgroundColor: '#1A1A1E', borderRadius: 16, padding: 18, borderWidth: 1, borderColor: colors.border, marginTop: 8 },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8 },
  totalLabel: { fontSize: 14, fontWeight: '600', color: colors.textSecondary },
  totalVal: { fontSize: 15, fontWeight: '700', color: colors.textPrimary },
  totalDivider: { height: 0.5, backgroundColor: colors.border },

  // Empty
  empty: { alignItems: 'center', paddingVertical: 40, gap: 10, marginHorizontal: 16 },
  emptyIcon: { width: 64, height: 64, borderRadius: 20, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  emptyTitle: { fontSize: 17, fontWeight: '600', color: colors.textSecondary },
  emptySub: { fontSize: 14, color: colors.textMuted },

  // Settlements
  settlementRow: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.card, borderRadius: 14, padding: 16, marginBottom: 8, borderWidth: 0.5, borderColor: colors.border },
  settlementIcon: { width: 42, height: 42, borderRadius: 12, backgroundColor: 'rgba(16,185,129,0.1)', alignItems: 'center', justifyContent: 'center' },
  settlementAmount: { fontSize: 17, fontWeight: '700', color: colors.textPrimary },
  settlementMeta: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
  statusPill: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 20 },
  statusPillText: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
})
