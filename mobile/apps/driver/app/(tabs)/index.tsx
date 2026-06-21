/**
 * Driver Home Screen — Map IS the home.
 *
 * Full-screen map centered on driver location with active load route overlay.
 * Bottom card shows current load status with swipe-to-update actions.
 */

import { useEffect, useState } from 'react'
import { View, Text, Pressable, useColorScheme } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Location from 'expo-location'
import * as Haptics from 'expo-haptics'
import { Navigation, Truck, MapPin, Clock, ChevronUp } from 'lucide-react-native'
import { Card, Badge, StatusPill, Button, palette, spacing, typography, radius, light, dark } from '@olink/ui'

export default function DriverHomeScreen() {
  const insets = useSafeAreaInsets()
  const scheme = useColorScheme()
  const t = scheme === 'dark' ? dark : light

  const [location, setLocation] = useState<Location.LocationObject | null>(null)
  const [permGranted, setPermGranted] = useState(false)

  useEffect(() => {
    async function getLocation() {
      const { status } = await Location.requestForegroundPermissionsAsync()
      if (status !== 'granted') return
      setPermGranted(true)
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })
      setLocation(loc)
    }
    getLocation()
  }, [])

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      {/* Map placeholder — react-native-maps will replace this */}
      <View style={{ flex: 1, backgroundColor: scheme === 'dark' ? '#1a1a2e' : '#e8f4f8', alignItems: 'center', justifyContent: 'center' }}>
        <MapPin size={48} color={t.textTertiary} />
        <Text style={{ ...typography.footnote, color: t.textTertiary, marginTop: spacing.sm }}>
          {location
            ? `${location.coords.latitude.toFixed(4)}, ${location.coords.longitude.toFixed(4)}`
            : permGranted ? 'Getting location...' : 'Location permission needed'
          }
        </Text>
        <Text style={{ ...typography.caption1, color: t.textTertiary, marginTop: spacing.xs }}>
          Map loads after react-native-maps install
        </Text>
      </View>

      {/* Status bar overlay at top */}
      <View style={{
        position: 'absolute', top: insets.top + spacing.sm,
        left: spacing.lg, right: spacing.lg,
        flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
      }}>
        <Badge label="Available" variant="success" dot />
        <View style={{
          flexDirection: 'row', alignItems: 'center', gap: spacing.xs,
          backgroundColor: `${t.card}E6`, paddingHorizontal: 12, paddingVertical: 6,
          borderRadius: radius.pill,
        }}>
          <Navigation size={12} color={palette.success} />
          <Text style={{ ...typography.caption1, color: t.textSecondary }}>GPS Active</Text>
        </View>
      </View>

      {/* Bottom card — Current load or "You're available" */}
      <View style={{
        position: 'absolute', bottom: 0, left: 0, right: 0,
        paddingHorizontal: spacing.lg,
        paddingBottom: insets.bottom + 90, // above tab bar
      }}>
        <Card variant="elevated" bg={t.card} padding="lg" style={{ gap: spacing.md }}>
          {/* No active load state */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <View style={{
              width: 48, height: 48, borderRadius: radius.md,
              backgroundColor: `${palette.success}15`,
              alignItems: 'center', justifyContent: 'center',
            }}>
              <Truck size={22} color={palette.success} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ ...typography.headline, color: t.textPrimary }}>You're available</Text>
              <Text style={{ ...typography.footnote, color: t.textSecondary, marginTop: 2 }}>
                Waiting for dispatch to assign a load
              </Text>
            </View>
            <ChevronUp size={18} color={t.textTertiary} />
          </View>

          {/* Quick stats */}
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
