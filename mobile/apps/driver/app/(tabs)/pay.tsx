/**
 * Driver Pay Screen — Earnings overview + settlement history.
 */

import { useEffect, useState, useCallback } from 'react'
import { View, Text, ScrollView, Pressable, RefreshControl, useColorScheme } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import {
  DollarSign, TrendingUp, FileText, ChevronRight, Calendar, Fuel,
} from 'lucide-react-native'
import { Card, palette, spacing, typography, radius, light, dark } from '@olink/ui'
import { api } from '@olink/shared'

interface Settlement {
  id: string
  period_start: string
  period_end: string
  gross_pay: number
  net_pay: number
  status: string
  loads: any[]
  deductions: any[]
}

function formatDate(d: string) {
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

export default function PayScreen() {
  const insets = useSafeAreaInsets()
  const scheme = useColorScheme()
  const t = scheme === 'dark' ? dark : light
  const router = useRouter()

  const [settlements, setSettlements] = useState<Settlement[]>([])
  const [refreshing, setRefreshing] = useState(false)

  const fetchData = useCallback(async () => {
    try {
      const data = await api.getSettlements()
      setSettlements(Array.isArray(data) ? data : [])
    } catch {}
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  async function onRefresh() {
    setRefreshing(true)
    await fetchData()
    setRefreshing(false)
  }

  const totalEarnings = settlements.reduce((sum, s) => sum + (s.net_pay || 0), 0)
  const currentPeriod = settlements.find(s => s.status === 'draft')
  const pastSettlements = settlements.filter(s => s.status !== 'draft')

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top }}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 100 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.brand} />}
      >
        {/* Header */}
        <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xxl }}>
          <Text style={{ ...typography.largeTitle, color: t.textPrimary }}>Pay</Text>
        </View>

        {/* Big earnings card */}
        <View style={{
          marginHorizontal: spacing.lg, marginBottom: spacing.xxl,
          borderRadius: radius.xl, padding: spacing.xxl,
          overflow: 'hidden',
        }}>
          {/* Gradient background */}
          <View style={{
            position: 'absolute', inset: 0, borderRadius: radius.xl,
            backgroundColor: palette.brand,
          }}>
            <View style={{
              position: 'absolute', inset: 0,
              backgroundColor: 'rgba(0,0,0,0.15)',
              borderRadius: radius.xl,
            }} />
          </View>

          <View style={{ alignItems: 'center', gap: spacing.sm }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: 'rgba(255,255,255,0.7)', letterSpacing: 1, textTransform: 'uppercase' }}>
              Total Earnings
            </Text>
            <Text style={{ fontSize: 48, fontWeight: '800', color: '#fff', letterSpacing: -1 }}>
              ${totalEarnings.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <TrendingUp size={14} color="rgba(255,255,255,0.7)" />
              <Text style={{ fontSize: 13, color: 'rgba(255,255,255,0.7)' }}>
                {settlements.length} settlement{settlements.length !== 1 ? 's' : ''}
              </Text>
            </View>
          </View>
        </View>

        {/* Fuel Log entry point */}
        <View style={{ paddingHorizontal: spacing.lg, marginBottom: spacing.xl }}>
          <Pressable
            onPress={() => router.push('/fuel')}
            style={{
              flexDirection: 'row', alignItems: 'center', gap: spacing.md,
              backgroundColor: t.card, borderRadius: radius.md, padding: spacing.lg,
              borderWidth: 0.5, borderColor: t.border,
            }}
          >
            <View style={{
              width: 40, height: 40, borderRadius: radius.sm,
              backgroundColor: `${palette.brand}12`,
              alignItems: 'center', justifyContent: 'center',
            }}>
              <Fuel size={18} color={palette.brand} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ ...typography.subhead, fontWeight: '600', color: t.textPrimary }}>Fuel Log</Text>
              <Text style={{ ...typography.caption1, color: t.textTertiary }}>Record fill-ups & receipts</Text>
            </View>
            <ChevronRight size={16} color={t.textTertiary} />
          </Pressable>
        </View>

        {/* Current period */}
        {currentPeriod && (
          <View style={{ paddingHorizontal: spacing.lg, marginBottom: spacing.xl }}>
            <Text style={{ ...typography.headline, color: t.textPrimary, marginBottom: spacing.md }}>
              Current Period
            </Text>
            <Card bg={t.card} variant="outlined" borderColor={t.border}>
              <View style={{ gap: spacing.md }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                    <Calendar size={14} color={palette.brand} />
                    <Text style={{ ...typography.subhead, color: t.textSecondary }}>
                      {formatDate(currentPeriod.period_start)} — {formatDate(currentPeriod.period_end)}
                    </Text>
                  </View>
                  <View style={{ backgroundColor: `${palette.warning}15`, paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill }}>
                    <Text style={{ fontSize: 11, fontWeight: '600', color: palette.warning }}>DRAFT</Text>
                  </View>
                </View>

                <View style={{ flexDirection: 'row', gap: spacing.md }}>
                  <View style={{ flex: 1, backgroundColor: t.surface, borderRadius: radius.sm, padding: spacing.md, alignItems: 'center' }}>
                    <Text style={{ fontSize: 22, fontWeight: '700', color: t.textPrimary }}>${currentPeriod.gross_pay.toLocaleString()}</Text>
                    <Text style={{ ...typography.caption2, color: t.textTertiary, marginTop: 2 }}>Gross</Text>
                  </View>
                  <View style={{ flex: 1, backgroundColor: t.surface, borderRadius: radius.sm, padding: spacing.md, alignItems: 'center' }}>
                    <Text style={{ fontSize: 22, fontWeight: '700', color: palette.success }}>${currentPeriod.net_pay.toLocaleString()}</Text>
                    <Text style={{ ...typography.caption2, color: t.textTertiary, marginTop: 2 }}>Net Pay</Text>
                  </View>
                </View>

                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={{ ...typography.caption1, color: t.textTertiary }}>{currentPeriod.loads?.length || 0} loads</Text>
                  <Text style={{ ...typography.caption1, color: t.textTertiary }}>{currentPeriod.deductions?.length || 0} deductions</Text>
                </View>
              </View>
            </Card>
          </View>
        )}

        {/* Settlement history */}
        <View style={{ paddingHorizontal: spacing.lg }}>
          <Text style={{ ...typography.headline, color: t.textPrimary, marginBottom: spacing.md }}>
            Settlement History
          </Text>

          {pastSettlements.length === 0 ? (
            <View style={{ alignItems: 'center', paddingVertical: spacing.xxxl, gap: spacing.md }}>
              <FileText size={32} color={t.textTertiary} />
              <Text style={{ ...typography.subhead, color: t.textTertiary }}>No past settlements</Text>
            </View>
          ) : (
            <View style={{ gap: spacing.sm }}>
              {pastSettlements.map(s => (
                <Pressable
                  key={s.id}
                  style={{
                    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
                    backgroundColor: t.card, borderRadius: radius.md, padding: spacing.lg,
                    borderWidth: 0.5, borderColor: t.border,
                  }}
                >
                  <View style={{
                    width: 40, height: 40, borderRadius: radius.sm,
                    backgroundColor: `${palette.success}12`,
                    alignItems: 'center', justifyContent: 'center',
                  }}>
                    <DollarSign size={18} color={palette.success} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ ...typography.subhead, fontWeight: '600', color: t.textPrimary }}>
                      ${s.net_pay.toLocaleString()}
                    </Text>
                    <Text style={{ ...typography.caption1, color: t.textTertiary }}>
                      {formatDate(s.period_start)} — {formatDate(s.period_end)} · {s.loads?.length || 0} loads
                    </Text>
                  </View>
                  <ChevronRight size={16} color={t.textTertiary} />
                </Pressable>
              ))}
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  )
}
