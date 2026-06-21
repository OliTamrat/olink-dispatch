import React from 'react'
import { View, Text, type ViewStyle } from 'react-native'
import { palette, radius, spacing } from './theme'

type LoadStatus = 'available' | 'assigned' | 'en_route' | 'at_pickup' | 'loaded' | 'in_transit' | 'at_delivery' | 'delivered' | 'off_duty' | 'on_load'

const STATUS_META: Record<string, { label: string; color: string }> = {
  available:   { label: 'Available',    color: palette.success },
  assigned:    { label: 'Assigned',     color: palette.info },
  en_route:    { label: 'En Route',     color: palette.info },
  at_pickup:   { label: 'At Pickup',    color: palette.warning },
  loaded:      { label: 'Loaded',       color: palette.info },
  in_transit:  { label: 'In Transit',   color: palette.info },
  at_delivery: { label: 'At Delivery',  color: palette.success },
  delivered:   { label: 'Delivered',    color: palette.success },
  off_duty:    { label: 'Off Duty',     color: '#52525b' },
  on_load:     { label: 'On Load',      color: palette.info },
  // Approval queue
  pending:     { label: 'Pending',      color: palette.warning },
  approved:    { label: 'Approved',     color: palette.success },
  rejected:    { label: 'Rejected',     color: palette.error },
  // Load search
  recommended: { label: 'Recommended',  color: palette.info },
  premium:     { label: 'Premium',      color: palette.success },
  below_market:{ label: 'Below Market', color: palette.warning },
  new:         { label: 'New',          color: palette.cyan },
  emailed:     { label: 'Emailed',      color: palette.brand },
  booked:      { label: 'Booked',       color: palette.success },
}

interface StatusPillProps {
  status: string
  style?: ViewStyle
}

export function StatusPill({ status, style }: StatusPillProps) {
  const meta = STATUS_META[status] || { label: status.replace(/_/g, ' '), color: '#6B7280' }

  return (
    <View
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
          backgroundColor: `${meta.color}15`,
          borderWidth: 1,
          borderColor: `${meta.color}30`,
          paddingHorizontal: 8,
          paddingVertical: 3,
          borderRadius: radius.pill,
          alignSelf: 'flex-start',
        },
        style,
      ]}
    >
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: meta.color }} />
      <Text
        style={{
          fontSize: 11,
          fontWeight: '700',
          color: meta.color,
          textTransform: 'uppercase',
          letterSpacing: 0.5,
        }}
      >
        {meta.label}
      </Text>
    </View>
  )
}
