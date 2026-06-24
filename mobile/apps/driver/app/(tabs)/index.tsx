/**
 * Driver Home Screen — Map IS the home.
 *
 * Shows the driver's live GPS position on a native map, reports location to the
 * backend (/driver/location) on a foreground watch, and surfaces the current
 * active load (/driver/load) in the bottom card.
 *
 * Note: pickup/delivery are stored as text addresses (not geocoded), so the
 * route line is not drawn yet — that needs a geocoding pass (future work).
 */

import { useEffect, useRef, useState } from 'react'
import { View, Text, useColorScheme } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import MapView, { Marker, PROVIDER_DEFAULT } from 'react-native-maps'
import * as Location from 'expo-location'
import * as Haptics from 'expo-haptics'
import { Navigation, Truck, Package, ChevronUp, ChevronRight, MapPin } from 'lucide-react-native'
import { Card, Badge, Button, palette, spacing, typography, radius, light, dark } from '@olink/ui'
import { api } from '@olink/shared'
import { nextDriverAction } from '../../lib/loadStatus'

interface ActiveLoad {
  id: string
  load_number: string | null
  broker_name: string | null
  pickup_location: string | null
  delivery_location: string | null
  status: string
}

const MS_TO_MPH = 2.23694

export default function DriverHomeScreen() {
  const insets = useSafeAreaInsets()
  const scheme = useColorScheme()
  const t = scheme === 'dark' ? dark : light

  const [coords, setCoords] = useState<{ latitude: number; longitude: number } | null>(null)
  const [gpsActive, setGpsActive] = useState(false)
  const [load, setLoad] = useState<ActiveLoad | null>(null)
  const [advancing, setAdvancing] = useState(false)
  const watchRef = useRef<Location.LocationSubscription | null>(null)

  async function advanceLoad() {
    const action = load ? nextDriverAction(load.status) : null
    if (!action) return
    setAdvancing(true)
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    try {
      await api.updateLoadStatus(action.driverStatus)
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      const fresh = await api.getCurrentLoad()
      setLoad(fresh ?? null)
    } catch {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
    } finally {
      setAdvancing(false)
    }
  }

  // Current active load
  useEffect(() => {
    api.getCurrentLoad().then((l) => setLoad(l ?? null)).catch(() => setLoad(null))
  }, [])

  // GPS: request permission, get an initial fix, then watch + report.
  useEffect(() => {
    let mounted = true

    async function start() {
      const { status } = await Location.requestForegroundPermissionsAsync()
      if (status !== 'granted') {
        if (mounted) setGpsActive(false)
        return
      }
      if (mounted) setGpsActive(true)

      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })
      if (!mounted) return
      const c = { latitude: pos.coords.latitude, longitude: pos.coords.longitude }
      setCoords(c)
      report(pos)

      watchRef.current = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.Balanced, distanceInterval: 200, timeInterval: 60_000 },
        (p) => {
          setCoords({ latitude: p.coords.latitude, longitude: p.coords.longitude })
          report(p)
        },
      )
    }

    function report(p: Location.LocationObject) {
      api.reportLocation(p.coords.latitude, p.coords.longitude, {
        heading: p.coords.heading ?? undefined,
        speed_mph: p.coords.speed != null && p.coords.speed >= 0 ? p.coords.speed * MS_TO_MPH : undefined,
      }).catch(() => {})
    }

    start()
    return () => {
      mounted = false
      watchRef.current?.remove()
    }
  }, [])

  const region = coords
    ? { ...coords, latitudeDelta: 0.05, longitudeDelta: 0.05 }
    : { latitude: 39.5, longitude: -98.35, latitudeDelta: 30, longitudeDelta: 30 }

  const onLoad = !!load
  const statusLabel = onLoad ? load!.status.replace(/_/g, ' ') : 'Available'
  const action = load ? nextDriverAction(load.status) : null

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      {/* Live map */}
      <MapView
        provider={PROVIDER_DEFAULT}
        style={{ flex: 1 }}
        region={region}
        showsUserLocation
        showsMyLocationButton={false}
        showsCompass={false}
        toolbarEnabled={false}
        loadingEnabled
        loadingBackgroundColor={t.bg}
      >
        {coords && (
          <Marker coordinate={coords} title="You" pinColor={palette.success} />
        )}
      </MapView>

      {/* Status overlay */}
      <View style={{
        position: 'absolute', top: insets.top + spacing.sm,
        left: spacing.lg, right: spacing.lg,
        flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
      }}>
        <Badge label={statusLabel} variant={onLoad ? 'info' : 'success'} dot />
        <View style={{
          flexDirection: 'row', alignItems: 'center', gap: spacing.xs,
          backgroundColor: `${t.card}E6`, paddingHorizontal: 12, paddingVertical: 6,
          borderRadius: radius.pill,
        }}>
          <Navigation size={12} color={gpsActive ? palette.success : palette.warning} />
          <Text style={{ ...typography.caption1, color: t.textSecondary }}>
            {gpsActive ? 'GPS Active' : 'GPS Off'}
          </Text>
        </View>
      </View>

      {/* Bottom card */}
      <View style={{
        position: 'absolute', bottom: 0, left: 0, right: 0,
        paddingHorizontal: spacing.lg,
        paddingBottom: insets.bottom + 90,
      }}>
        <Card variant="elevated" bg={t.card} padding={16} style={{ gap: spacing.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <View style={{
              width: 48, height: 48, borderRadius: radius.md,
              backgroundColor: `${onLoad ? palette.info : palette.success}15`,
              alignItems: 'center', justifyContent: 'center',
            }}>
              {onLoad ? <Package size={22} color={palette.info} /> : <Truck size={22} color={palette.success} />}
            </View>
            <View style={{ flex: 1 }}>
              {onLoad ? (
                <>
                  <Text style={{ ...typography.headline, color: t.textPrimary }} numberOfLines={1}>
                    {load!.load_number ? `Load ${load!.load_number}` : 'Active load'}
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }}>
                    <MapPin size={11} color={t.textTertiary} />
                    <Text style={{ ...typography.footnote, color: t.textSecondary }} numberOfLines={1}>
                      {load!.pickup_location || '—'} → {load!.delivery_location || '—'}
                    </Text>
                  </View>
                </>
              ) : (
                <>
                  <Text style={{ ...typography.headline, color: t.textPrimary }}>You're available</Text>
                  <Text style={{ ...typography.footnote, color: t.textSecondary, marginTop: 2 }}>
                    Waiting for dispatch to assign a load
                  </Text>
                </>
              )}
            </View>
            <ChevronUp size={18} color={t.textTertiary} />
          </View>

          {/* One-tap status advance */}
          {onLoad && action && (
            <Button
              label={action.label}
              onPress={advanceLoad}
              loading={advancing}
              size="md"
              fullWidth
              iconRight={<ChevronRight size={16} color={palette.white} />}
            />
          )}

          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            {[
              { label: 'Today', value: '0 mi' },
              { label: 'This Week', value: '0 loads' },
              { label: 'Earnings', value: '$0' },
            ].map(s => (
              <View key={s.label} style={{
                flex: 1, backgroundColor: t.surface,
                borderRadius: radius.sm, padding: spacing.sm, alignItems: 'center',
              }}>
                <Text style={{ ...typography.headline, color: t.textPrimary }}>{s.value}</Text>
                <Text style={{ ...typography.caption2, color: t.textTertiary, marginTop: 2 }}>{s.label}</Text>
              </View>
            ))}
          </View>
        </Card>
      </View>
    </View>
  )
}
