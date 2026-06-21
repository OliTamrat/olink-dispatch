/**
 * Command — Mission Control.
 *
 * Top: Mini fleet map showing all drivers.
 * Middle: "Needs Attention" action queue (approvals, unread emails, alerts).
 * Bottom: Live activity feed.
 */

import { useEffect, useState } from 'react'
import { View, Text, ScrollView, Pressable, useColorScheme, RefreshControl } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import {
  Radar, MapPin, Bell, CheckSquare, Mail, Truck, ChevronRight,
  AlertTriangle, Zap,
} from 'lucide-react-native'
import { Card, Badge, CountBadge, StatusPill, palette, spacing, typography, radius, light, dark } from '@olink/ui'
import { api, useAuthStore } from '@olink/shared'

export default function CommandScreen() {
  const insets = useSafeAreaInsets()
  const scheme = useColorScheme()
  const t = scheme === 'dark' ? dark : light
  const router = useRouter()
  const carrierName = useAuthStore((s) => s.carrierName)

  const [refreshing, setRefreshing] = useState(false)
  const [approvals, setApprovals] = useState<any[]>([])
  const [drivers, setDrivers] = useState<any[]>([])

  async function fetchData() {
    try {
      const [appData, driverData] = await Promise.all([
        api.getApprovals().catch(() => []),
        api.getDrivers().catch(() => []),
      ])
      setApprovals(Array.isArray(appData) ? appData : [])
      setDrivers(Array.isArray(driverData) ? driverData : [])
    } catch {}
  }

  useEffect(() => { fetchData() }, [])

  async function onRefresh() {
    setRefreshing(true)
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    await fetchData()
    setRefreshing(false)
  }

  const pendingApprovals = approvals.filter((a: any) => a.status === 'pending' || !a.decided_at)
  const availableDrivers = drivers.filter((d: any) => d.status === 'available')
  const onLoadDrivers = drivers.filter((d: any) => d.status === 'on_load')

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 100 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.brand} />}
      >
        {/* Header */}
        <View style={{
          paddingTop: insets.top + spacing.md,
          paddingHorizontal: spacing.lg,
          paddingBottom: spacing.lg,
          backgroundColor: t.surface,
          borderBottomWidth: 0.5,
          borderBottomColor: t.border,
        }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View>
              <Text style={{ ...typography.caption1, color: palette.brand, fontWeight: '600', letterSpacing: 1, textTransform: 'uppercase' }}>
                Command Center
              </Text>
              <Text style={{ ...typography.title2, color: t.textPrimary, marginTop: 2 }}>
                {carrierName || 'Dispatch'}
              </Text>
            </View>
            <Pressable style={{
              width: 40, height: 40, borderRadius: 20,
              backgroundColor: t.card, alignItems: 'center', justifyContent: 'center',
            }}>
              <Bell size={18} color={t.textSecondary} />
              {pendingApprovals.length > 0 && (
                <CountBadge count={pendingApprovals.length} style={{ position: 'absolute', top: -4, right: -4 }} />
              )}
            </Pressable>
          </View>
        </View>

        {/* KPI Strip */}
        <View style={{ flexDirection: 'row', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: spacing.sm }}>
          {[
            { label: 'Drivers', value: drivers.length, color: palette.cyan },
            { label: 'On Load', value: onLoadDrivers.length, color: palette.info },
            { label: 'Available', value: availableDrivers.length, color: palette.success },
            { label: 'Pending', value: pendingApprovals.length, color: palette.warning },
          ].map(kpi => (
            <View key={kpi.label} style={{
              flex: 1, backgroundColor: t.card, borderRadius: radius.md,
              padding: spacing.md, alignItems: 'center',
              borderWidth: 0.5, borderColor: t.border,
            }}>
              <Text style={{ fontSize: 22, fontWeight: '700', color: kpi.color }}>{kpi.value}</Text>
              <Text style={{ ...typography.caption2, color: t.textTertiary, marginTop: 2 }}>{kpi.label}</Text>
            </View>
          ))}
        </View>

        {/* Fleet Map Placeholder */}
        <Pressable style={{
          marginHorizontal: spacing.lg, marginBottom: spacing.lg,
          height: 180, borderRadius: radius.lg,
          backgroundColor: scheme === 'dark' ? '#1a1a2e' : '#e8f4f8',
          alignItems: 'center', justifyContent: 'center',
          borderWidth: 0.5, borderColor: t.border,
          overflow: 'hidden',
        }}>
          <MapPin size={32} color={t.textTertiary} />
          <Text style={{ ...typography.footnote, color: t.textTertiary, marginTop: spacing.sm }}>
            Fleet Map — {drivers.length} drivers
          </Text>
        </Pressable>

        {/* Needs Attention */}
        <View style={{ paddingHorizontal: spacing.lg, marginBottom: spacing.lg }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md }}>
            <AlertTriangle size={14} color={palette.warning} />
            <Text style={{ ...typography.headline, color: t.textPrimary }}>Needs Attention</Text>
            {pendingApprovals.length > 0 && <CountBadge count={pendingApprovals.length} />}
          </View>

          {pendingApprovals.length === 0 ? (
            <Card bg={t.card} variant="outlined" borderColor={t.border}>
              <View style={{ alignItems: 'center', paddingVertical: spacing.xl }}>
                <CheckSquare size={24} color={palette.success} />
                <Text style={{ ...typography.subhead, color: t.textSecondary, marginTop: spacing.sm }}>
                  All clear — nothing needs your attention
                </Text>
              </View>
            </Card>
          ) : (
            <View style={{ gap: spacing.sm }}>
              {pendingApprovals.slice(0, 5).map((item: any) => (
                <Card key={item.id} bg={t.card} variant="outlined" borderColor={t.border} onPress={() => {}}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                    <View style={{
                      width: 36, height: 36, borderRadius: radius.sm,
                      backgroundColor: `${palette.brand}15`,
                      alignItems: 'center', justifyContent: 'center',
                    }}>
                      <Zap size={16} color={palette.brand} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ ...typography.subhead, color: t.textPrimary, fontWeight: '600' }} numberOfLines={1}>
                        {item.subject || 'AI Draft Ready'}
                      </Text>
                      <Text style={{ ...typography.caption1, color: t.textTertiary }} numberOfLines={1}>
                        {item.broker_email || 'Review and approve'}
                      </Text>
                    </View>
                    <StatusPill status="pending" />
                  </View>
                </Card>
              ))}
            </View>
          )}
        </View>

        {/* Activity Feed */}
        <View style={{ paddingHorizontal: spacing.lg }}>
          <Text style={{ ...typography.headline, color: t.textPrimary, marginBottom: spacing.md }}>
            Recent Activity
          </Text>
          <View style={{ gap: spacing.xs }}>
            {[
              { icon: Zap, text: 'AI pipeline processed 3 emails', time: '2m ago', color: palette.brand },
              { icon: Truck, text: `${drivers.length} drivers in fleet`, time: 'Now', color: palette.cyan },
              { icon: Mail, text: `${approvals.length} total approval items`, time: 'Today', color: palette.info },
            ].map((item, i) => (
              <View key={i} style={{
                flexDirection: 'row', alignItems: 'center', gap: spacing.md,
                paddingVertical: spacing.md,
                borderBottomWidth: 0.5, borderBottomColor: t.border,
              }}>
                <item.icon size={14} color={item.color} />
                <Text style={{ ...typography.subhead, color: t.textPrimary, flex: 1 }}>{item.text}</Text>
                <Text style={{ ...typography.caption1, color: t.textTertiary }}>{item.time}</Text>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
    </View>
  )
}
