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
  Bell, CheckSquare, Mail, Truck,
  AlertTriangle, Zap, DollarSign, MapPin, Activity,
} from 'lucide-react-native'
import { Card, Badge, CountBadge, StatusPill, palette, spacing, typography, radius, light, dark } from '@olink/ui'
import { api, useAuthStore, useLivePoll, type ActivityItem } from '@olink/shared'
import { FleetMap } from '../../components/FleetMap'

/** Maps an activity `kind` to its feed icon + accent colour. */
const ACTIVITY_VISUAL: Record<string, { icon: typeof Zap; color: string }> = {
  approval: { icon: CheckSquare, color: palette.success },
  rate: { icon: DollarSign, color: palette.warning },
  ai: { icon: Zap, color: palette.brand },
  load: { icon: Truck, color: palette.cyan },
  email: { icon: Mail, color: palette.info },
  driver: { icon: MapPin, color: palette.info },
  event: { icon: Activity, color: palette.brand },
}

function relTime(iso: string | null): string {
  if (!iso) return ''
  const diffMs = Date.now() - new Date(iso).getTime()
  if (Number.isNaN(diffMs)) return ''
  const m = Math.floor(diffMs / 60000)
  if (m < 1) return 'now'
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  const d = Math.floor(h / 24)
  return `${d}d ago`
}

export default function CommandScreen() {
  const insets = useSafeAreaInsets()
  const scheme = useColorScheme()
  const t = scheme === 'dark' ? dark : light
  const router = useRouter()
  const carrierName = useAuthStore((s) => s.carrierName)

  const [refreshing, setRefreshing] = useState(false)
  const [approvals, setApprovals] = useState<any[]>([])
  const [drivers, setDrivers] = useState<any[]>([])
  const [activity, setActivity] = useState<ActivityItem[]>([])

  async function fetchData() {
    try {
      const [appData, driverData, activityData] = await Promise.all([
        api.getApprovals().catch(() => []),
        api.getDrivers().catch(() => []),
        api.getActivity(12).catch(() => []),
      ])
      setApprovals(Array.isArray(appData) ? appData : [])
      setDrivers(Array.isArray(driverData) ? driverData : [])
      setActivity(Array.isArray(activityData) ? activityData : [])
    } catch {}
  }

  // Keep mission control live — auto-refresh, paused while backgrounded.
  useLivePoll(fetchData, 8000)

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
            <Pressable
              onPress={() => { Haptics.selectionAsync(); router.push('/(tabs)/activity') }}
              style={{
                width: 40, height: 40, borderRadius: 20,
                backgroundColor: t.card, alignItems: 'center', justifyContent: 'center',
              }}
            >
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

        {/* Live Fleet Map */}
        <View style={{ marginHorizontal: spacing.lg, marginBottom: spacing.lg, borderWidth: 0.5, borderColor: t.border, borderRadius: radius.lg, overflow: 'hidden' }}>
          <FleetMap drivers={drivers} height={180} borderRadius={radius.lg} />
        </View>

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
                <Card key={item.id} bg={t.card} variant="outlined" borderColor={t.border} onPress={() => { Haptics.selectionAsync(); router.push('/(tabs)/activity') }}>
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

        {/* Activity Feed — live, from the audit log */}
        <View style={{ paddingHorizontal: spacing.lg }}>
          <Text style={{ ...typography.headline, color: t.textPrimary, marginBottom: spacing.md }}>
            Recent Activity
          </Text>
          {activity.length === 0 ? (
            <View style={{ alignItems: 'center', paddingVertical: spacing.xl, gap: spacing.sm }}>
              <Activity size={22} color={t.textTertiary} />
              <Text style={{ ...typography.subhead, color: t.textTertiary }}>No activity yet</Text>
            </View>
          ) : (
            <View style={{ gap: spacing.xs }}>
              {activity.map((item) => {
                const v = ACTIVITY_VISUAL[item.kind] ?? ACTIVITY_VISUAL.event
                const Icon = v.icon
                return (
                  <View key={item.id} style={{
                    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
                    paddingVertical: spacing.md,
                    borderBottomWidth: 0.5, borderBottomColor: t.border,
                  }}>
                    <Icon size={14} color={v.color} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ ...typography.subhead, color: t.textPrimary }} numberOfLines={1}>
                        {item.label}
                      </Text>
                      {item.detail && (
                        <Text style={{ ...typography.caption1, color: t.textTertiary }} numberOfLines={1}>
                          {item.detail}
                        </Text>
                      )}
                    </View>
                    <Text style={{ ...typography.caption1, color: t.textTertiary }}>{relTime(item.created_at)}</Text>
                  </View>
                )
              })}
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  )
}
