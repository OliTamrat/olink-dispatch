/**
 * Fleet Tab — Drivers + Trucks + Map via segment control.
 */

import { useEffect, useState, useCallback } from 'react'
import { View, Text, ScrollView, Pressable, RefreshControl, useColorScheme, Linking } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import {
  Users, Truck, Map, Phone, MessageSquare, Signal,
} from 'lucide-react-native'
import { Card, Badge, StatusPill, SwipeableRow, palette, spacing, typography, radius, light, dark } from '@olink/ui'
import { api } from '@olink/shared'
import { FleetMap } from '../../components/FleetMap'

interface Driver {
  id: string
  full_name: string
  phone: string
  email: string | null
  status: string
  last_ping: string | null
}

interface TruckItem {
  id: string
  unit_number: string
  trailer_type: string | null
  make: string | null
  model: string | null
  year: number | null
  current_driver_id: string | null
}

type Segment = 'drivers' | 'trucks' | 'map'

function DriverRow({ driver, colors }: { driver: Driver; colors: typeof light }) {
  const initials = driver.full_name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()
  const statusColor = driver.status === 'available' ? palette.success : driver.status === 'on_load' ? palette.info : '#52525b'

  const callDriver = () => Linking.openURL(`tel:${driver.phone}`)
  const textDriver = () => Linking.openURL(`sms:${driver.phone}`)

  return (
    <SwipeableRow
      backgroundColor={colors.bg}
      left={{
        icon: <Phone size={20} color="#fff" />,
        label: 'Call',
        color: palette.success,
        onTrigger: callDriver,
      }}
      right={{
        icon: <MessageSquare size={20} color="#fff" />,
        label: 'Text',
        color: palette.info,
        onTrigger: textDriver,
      }}
    >
    <View style={{
      flexDirection: 'row', alignItems: 'center', gap: spacing.md,
      paddingVertical: spacing.md, paddingHorizontal: spacing.lg,
      backgroundColor: colors.bg,
      borderBottomWidth: 0.5, borderBottomColor: colors.border,
    }}>
      {/* Avatar */}
      <View style={{
        width: 44, height: 44, borderRadius: 22,
        borderWidth: 2, borderColor: statusColor,
        alignItems: 'center', justifyContent: 'center',
        backgroundColor: `${statusColor}10`,
      }}>
        <Text style={{ fontSize: 14, fontWeight: '700', color: statusColor }}>{initials}</Text>
      </View>

      {/* Info */}
      <View style={{ flex: 1 }}>
        <Text style={{ ...typography.subhead, fontWeight: '600', color: colors.textPrimary }}>{driver.full_name}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 2 }}>
          <StatusPill status={driver.status} />
          {driver.last_ping && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
              <Signal size={9} color={colors.textTertiary} />
              <Text style={{ ...typography.caption2, color: colors.textTertiary }}>
                {new Date(driver.last_ping).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </Text>
            </View>
          )}
        </View>
      </View>

      {/* Quick actions */}
      <Pressable
        onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); callDriver() }}
        style={{
          width: 36, height: 36, borderRadius: 18,
          backgroundColor: `${palette.success}12`,
          alignItems: 'center', justifyContent: 'center',
        }}
      >
        <Phone size={15} color={palette.success} />
      </Pressable>
      <Pressable
        onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); textDriver() }}
        style={{
          width: 36, height: 36, borderRadius: 18,
          backgroundColor: `${palette.info}12`,
          alignItems: 'center', justifyContent: 'center',
        }}
      >
        <MessageSquare size={15} color={palette.info} />
      </Pressable>
    </View>
    </SwipeableRow>
  )
}

function TruckRow({ truck, drivers, colors }: { truck: TruckItem; drivers: Driver[]; colors: typeof light }) {
  const assignedDriver = truck.current_driver_id ? drivers.find(d => d.id === truck.current_driver_id) : null

  return (
    <View style={{
      flexDirection: 'row', alignItems: 'center', gap: spacing.md,
      paddingVertical: spacing.md, paddingHorizontal: spacing.lg,
      borderBottomWidth: 0.5, borderBottomColor: colors.border,
    }}>
      <View style={{
        width: 44, height: 44, borderRadius: radius.sm,
        backgroundColor: `${palette.cyan}12`,
        alignItems: 'center', justifyContent: 'center',
      }}>
        <Truck size={18} color={palette.cyan} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ ...typography.subhead, fontWeight: '600', color: colors.textPrimary }}>
          Unit {truck.unit_number}
        </Text>
        <Text style={{ ...typography.caption1, color: colors.textTertiary }}>
          {[truck.year, truck.make, truck.model].filter(Boolean).join(' ') || 'No details'}
          {truck.trailer_type ? ` · ${truck.trailer_type.replace(/_/g, ' ')}` : ''}
        </Text>
      </View>
      {assignedDriver ? (
        <Badge label={assignedDriver.full_name.split(' ')[0]} variant="info" size="sm" />
      ) : (
        <Badge label="Unassigned" variant="neutral" size="sm" />
      )}
    </View>
  )
}

export default function FleetScreen() {
  const insets = useSafeAreaInsets()
  const scheme = useColorScheme()
  const t = scheme === 'dark' ? dark : light

  const [segment, setSegment] = useState<Segment>('drivers')
  const [drivers, setDrivers] = useState<Driver[]>([])
  const [trucks, setTrucks] = useState<TruckItem[]>([])
  const [refreshing, setRefreshing] = useState(false)

  const fetchData = useCallback(async () => {
    const [d, tr] = await Promise.all([
      api.getDrivers().catch(() => []),
      api.getTrucks().catch(() => []),
    ])
    setDrivers(Array.isArray(d) ? d : [])
    setTrucks(Array.isArray(tr) ? tr : [])
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  async function onRefresh() {
    setRefreshing(true)
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    await fetchData()
    setRefreshing(false)
  }

  const available = drivers.filter(d => d.status === 'available').length
  const onLoad = drivers.filter(d => d.status === 'on_load').length

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top }}>
      {/* Header */}
      <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.md }}>
        <Text style={{ ...typography.largeTitle, color: t.textPrimary }}>Fleet</Text>
        <Text style={{ ...typography.footnote, color: t.textTertiary, marginTop: 2 }}>
          {drivers.length} drivers · {available} available · {onLoad} on load
        </Text>
      </View>

      {/* Segment control */}
      <View style={{
        flexDirection: 'row', marginHorizontal: spacing.lg, marginBottom: spacing.md,
        backgroundColor: t.surface, borderRadius: radius.md, padding: 3,
      }}>
        {([
          { key: 'drivers' as Segment, label: 'Drivers', icon: Users },
          { key: 'trucks' as Segment, label: 'Trucks', icon: Truck },
          { key: 'map' as Segment, label: 'Map', icon: Map },
        ]).map(item => (
          <Pressable
            key={item.key}
            onPress={() => { setSegment(item.key); Haptics.selectionAsync() }}
            style={{
              flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
              gap: 4, paddingVertical: 8, borderRadius: radius.sm,
              backgroundColor: segment === item.key ? t.card : 'transparent',
              ...(segment === item.key ? { shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 2, elevation: 1 } : {}),
            }}
          >
            <item.icon size={14} color={segment === item.key ? t.textPrimary : t.textTertiary} />
            <Text style={{
              ...typography.subhead, fontWeight: segment === item.key ? '600' : '400',
              color: segment === item.key ? t.textPrimary : t.textTertiary,
            }}>
              {item.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {/* Content */}
      <ScrollView
        contentContainerStyle={{ paddingBottom: 100 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.brand} />}
      >
        {segment === 'drivers' && (
          drivers.length === 0 ? (
            <View style={{ alignItems: 'center', paddingTop: 80, gap: spacing.md }}>
              <Users size={40} color={t.textTertiary} />
              <Text style={{ ...typography.headline, color: t.textSecondary }}>No drivers</Text>
            </View>
          ) : (
            drivers
              .sort((a, b) => {
                const order = { on_load: 0, available: 1, off_duty: 2 }
                return (order[a.status as keyof typeof order] ?? 3) - (order[b.status as keyof typeof order] ?? 3)
              })
              .map(d => <DriverRow key={d.id} driver={d} colors={t} />)
          )
        )}

        {segment === 'trucks' && (
          trucks.length === 0 ? (
            <View style={{ alignItems: 'center', paddingTop: 80, gap: spacing.md }}>
              <Truck size={40} color={t.textTertiary} />
              <Text style={{ ...typography.headline, color: t.textSecondary }}>No trucks</Text>
            </View>
          ) : (
            trucks.map(tr => <TruckRow key={tr.id} truck={tr} drivers={drivers} colors={t} />)
          )
        )}

        {segment === 'map' && (
          <View style={{
            marginHorizontal: spacing.lg, marginTop: spacing.md,
            borderRadius: radius.lg, borderWidth: 0.5, borderColor: t.border,
            overflow: 'hidden',
          }}>
            <FleetMap drivers={drivers} height={400} borderRadius={radius.lg} />
          </View>
        )}
      </ScrollView>
    </View>
  )
}
