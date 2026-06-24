/**
 * Driver Loads Screen — Active + History with status pipeline.
 */

import { useEffect, useState, useCallback } from 'react'
import { View, Text, ScrollView, Pressable, RefreshControl, useColorScheme } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import {
  Package, MapPin, ChevronRight, Truck, CheckCircle2,
  ArrowRight, Calendar,
} from 'lucide-react-native'
import { Card, StatusPill, Button, palette, spacing, typography, radius, light, dark } from '@olink/ui'
import { api } from '@olink/shared'
import { STATUS_ORDER, nextDriverAction, type DriverAction } from '../../lib/loadStatus'

interface Load {
  id: string
  load_number: string | null
  status: string
  pickup_location: string | null
  delivery_location: string | null
  pickup_time: string | null
  delivery_time: string | null
  rate: number | null
  miles: number | null
  commodity: string | null
}

function LoadPipeline({ status }: { status: string }) {
  const idx = (STATUS_ORDER as readonly string[]).indexOf(status)
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: spacing.sm }}>
      {STATUS_ORDER.map((s, i) => (
        <View key={s} style={{ flexDirection: 'row', alignItems: 'center', flex: i < STATUS_ORDER.length - 1 ? 1 : 0 }}>
          <View style={{
            width: i === idx ? 10 : 6,
            height: i === idx ? 10 : 6,
            borderRadius: 5,
            backgroundColor: i <= idx ? palette.brand : '#27272a',
            ...(i === idx ? { shadowColor: palette.brand, shadowRadius: 4, shadowOpacity: 0.5, elevation: 3 } : {}),
          }} />
          {i < STATUS_ORDER.length - 1 && (
            <View style={{ flex: 1, height: 2, backgroundColor: i < idx ? palette.brand : '#27272a', marginHorizontal: 1, borderRadius: 1 }} />
          )}
        </View>
      ))}
    </View>
  )
}

function LoadCard({ load, onPress, colors, onAdvance, advancing }: {
  load: Load
  onPress: () => void
  colors: typeof light
  onAdvance: (action: DriverAction) => void
  advancing: boolean
}) {
  const isActive = !['delivered', 'cancelled'].includes(load.status)
  const action = nextDriverAction(load.status)

  return (
    <Card bg={colors.card} variant="outlined" borderColor={colors.border} onPress={onPress}>
      <View style={{ gap: spacing.sm }}>
        {/* Header */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <View style={{
              width: 36, height: 36, borderRadius: radius.sm,
              backgroundColor: isActive ? `${palette.brand}15` : `${palette.success}15`,
              alignItems: 'center', justifyContent: 'center',
            }}>
              {isActive ? <Truck size={16} color={palette.brand} /> : <CheckCircle2 size={16} color={palette.success} />}
            </View>
            <View>
              <Text style={{ ...typography.subhead, fontWeight: '600', color: colors.textPrimary }}>
                {load.load_number || `Load ${load.id.slice(0, 8)}`}
              </Text>
              {load.commodity && (
                <Text style={{ ...typography.caption1, color: colors.textTertiary }}>{load.commodity}</Text>
              )}
            </View>
          </View>
          <StatusPill status={load.status} />
        </View>

        {/* Route */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <MapPin size={12} color={palette.success} />
          <Text style={{ ...typography.footnote, color: colors.textSecondary, flex: 1 }} numberOfLines={1}>
            {load.pickup_location || '—'}
          </Text>
          <ArrowRight size={12} color={colors.textTertiary} />
          <Text style={{ ...typography.footnote, color: colors.textSecondary, flex: 1 }} numberOfLines={1}>
            {load.delivery_location || '—'}
          </Text>
        </View>

        {/* Stats row */}
        <View style={{ flexDirection: 'row', gap: spacing.lg }}>
          {load.rate && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Text style={{ ...typography.caption1, color: colors.textTertiary }}>Rate</Text>
              <Text style={{ ...typography.footnote, fontWeight: '700', color: palette.success }}>${load.rate.toLocaleString()}</Text>
            </View>
          )}
          {load.miles && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Text style={{ ...typography.caption1, color: colors.textTertiary }}>Miles</Text>
              <Text style={{ ...typography.footnote, fontWeight: '600', color: colors.textPrimary }}>{load.miles}</Text>
            </View>
          )}
          {load.pickup_time && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Calendar size={10} color={colors.textTertiary} />
              <Text style={{ ...typography.caption1, color: colors.textTertiary }}>{new Date(load.pickup_time).toLocaleDateString()}</Text>
            </View>
          )}
        </View>

        {/* Pipeline for active loads */}
        {isActive && <LoadPipeline status={load.status} />}

        {/* Status advance action */}
        {isActive && action && (
          <Button
            label={action.label}
            onPress={() => onAdvance(action)}
            loading={advancing}
            size="md"
            fullWidth
            iconRight={<ChevronRight size={16} color={palette.white} />}
            style={{ marginTop: spacing.sm }}
          />
        )}
      </View>
    </Card>
  )
}

export default function LoadsScreen() {
  const insets = useSafeAreaInsets()
  const scheme = useColorScheme()
  const t = scheme === 'dark' ? dark : light

  const [loads, setLoads] = useState<Load[]>([])
  const [refreshing, setRefreshing] = useState(false)
  const [tab, setTab] = useState<'active' | 'history'>('active')
  const [advancingId, setAdvancingId] = useState<string | null>(null)

  const fetchLoads = useCallback(async () => {
    try {
      const data = await api.getDriverLoads()
      setLoads(Array.isArray(data) ? data : [])
    } catch {}
  }, [])

  useEffect(() => { fetchLoads() }, [fetchLoads])

  async function handleAdvance(load: Load, action: DriverAction) {
    setAdvancingId(load.id)
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    // Optimistically reflect the new stage; revert from server truth on error.
    if (action.resultingStatus) {
      const next = action.resultingStatus
      setLoads(prev => prev.map(l => (l.id === load.id ? { ...l, status: next } : l)))
    }
    try {
      await api.updateLoadStatus(action.driverStatus)
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    } catch {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
    } finally {
      await fetchLoads()
      setAdvancingId(null)
    }
  }

  async function onRefresh() {
    setRefreshing(true)
    await fetchLoads()
    setRefreshing(false)
  }

  const active = loads.filter(l => !['delivered', 'cancelled'].includes(l.status))
  const history = loads.filter(l => ['delivered', 'cancelled'].includes(l.status))
  const displayed = tab === 'active' ? active : history

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top }}>
      {/* Header */}
      <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.md }}>
        <Text style={{ ...typography.largeTitle, color: t.textPrimary }}>Loads</Text>
      </View>

      {/* Tabs */}
      <View style={{
        flexDirection: 'row', marginHorizontal: spacing.lg, marginBottom: spacing.md,
        backgroundColor: t.surface, borderRadius: radius.md, padding: 3,
      }}>
        {(['active', 'history'] as const).map(key => (
          <Pressable
            key={key}
            onPress={() => setTab(key)}
            style={{
              flex: 1, paddingVertical: 8, borderRadius: radius.sm,
              backgroundColor: tab === key ? t.card : 'transparent',
              alignItems: 'center',
              ...(tab === key ? { shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 2, elevation: 1 } : {}),
            }}
          >
            <Text style={{
              ...typography.subhead, fontWeight: tab === key ? '600' : '400',
              color: tab === key ? t.textPrimary : t.textTertiary,
            }}>
              {key === 'active' ? `Active (${active.length})` : `History (${history.length})`}
            </Text>
          </Pressable>
        ))}
      </View>

      {/* List */}
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: 100, gap: spacing.sm }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.brand} />}
      >
        {displayed.length === 0 ? (
          <View style={{ alignItems: 'center', justifyContent: 'center', paddingTop: 80, gap: spacing.md }}>
            <Package size={40} color={t.textTertiary} />
            <Text style={{ ...typography.headline, color: t.textSecondary }}>
              {tab === 'active' ? 'No active loads' : 'No completed loads'}
            </Text>
            <Text style={{ ...typography.footnote, color: t.textTertiary, textAlign: 'center' }}>
              {tab === 'active' ? 'Your dispatcher will assign loads to you' : 'Completed loads will appear here'}
            </Text>
          </View>
        ) : (
          displayed.map(load => (
            <LoadCard
              key={load.id}
              load={load}
              colors={t}
              onPress={() => {}}
              onAdvance={(action) => handleAdvance(load, action)}
              advancing={advancingId === load.id}
            />
          ))
        )}
      </ScrollView>
    </View>
  )
}
