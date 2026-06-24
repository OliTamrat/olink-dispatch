/**
 * FleetMap — renders live driver positions on a native map.
 *
 * Backed by react-native-maps. Driver coordinates come from the
 * /operator/drivers endpoint (lat/lng/status/last_ping joined from
 * driver_current_location). Drivers without a GPS ping are simply not plotted.
 *
 * iOS uses Apple Maps (no API key). Android uses Google Maps and requires
 * android.config.googleMaps.apiKey in app.json.
 */

import { View, Text, useColorScheme } from 'react-native'
import MapView, { Marker, PROVIDER_DEFAULT, type Region } from 'react-native-maps'
import { palette, typography, spacing, light, dark } from '@olink/ui'

export interface FleetDriver {
  id: string
  full_name: string
  status: string
  lat?: number | null
  lng?: number | null
  last_ping?: string | null
}

// Center of the continental US — fallback when no driver has shared a location.
const US_CENTER: Region = {
  latitude: 39.5,
  longitude: -98.35,
  latitudeDelta: 35,
  longitudeDelta: 40,
}

function statusColor(status: string): string {
  if (status === 'available') return palette.success
  if (status === 'on_load') return palette.info
  return '#71717a'
}

function hasCoords(d: FleetDriver): d is FleetDriver & { lat: number; lng: number } {
  return typeof d.lat === 'number' && typeof d.lng === 'number'
}

/** Compute a region that frames every located driver, with padding. */
function regionForDrivers(drivers: FleetDriver[]): Region {
  const pts = drivers.filter(hasCoords)
  if (pts.length === 0) return US_CENTER

  const lats = pts.map((d) => d.lat)
  const lngs = pts.map((d) => d.lng)
  const minLat = Math.min(...lats)
  const maxLat = Math.max(...lats)
  const minLng = Math.min(...lngs)
  const maxLng = Math.max(...lngs)

  return {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLng + maxLng) / 2,
    latitudeDelta: Math.max((maxLat - minLat) * 1.5, 0.5),
    longitudeDelta: Math.max((maxLng - minLng) * 1.5, 0.5),
  }
}

interface FleetMapProps {
  drivers: FleetDriver[]
  height: number
  borderRadius?: number
}

export function FleetMap({ drivers, height, borderRadius = 0 }: FleetMapProps) {
  const scheme = useColorScheme()
  const t = scheme === 'dark' ? dark : light
  const located = drivers.filter(hasCoords)

  return (
    <View style={{ height, borderRadius, overflow: 'hidden', backgroundColor: t.surface }}>
      <MapView
        provider={PROVIDER_DEFAULT}
        style={{ flex: 1 }}
        initialRegion={regionForDrivers(drivers)}
        showsCompass={false}
        toolbarEnabled={false}
        loadingEnabled
        loadingBackgroundColor={t.surface}
      >
        {located.map((d) => (
          <Marker
            key={d.id}
            coordinate={{ latitude: d.lat, longitude: d.lng }}
            title={d.full_name}
            description={d.status.replace(/_/g, ' ')}
            pinColor={statusColor(d.status)}
          />
        ))}
      </MapView>

      {located.length === 0 && (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            bottom: spacing.md,
            left: spacing.md,
            right: spacing.md,
            alignItems: 'center',
          }}
        >
          <Text style={{ ...typography.caption1, color: t.textTertiary, textAlign: 'center' }}>
            No GPS pings yet — drivers appear here once they share location
          </Text>
        </View>
      )}
    </View>
  )
}
