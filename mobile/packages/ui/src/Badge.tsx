import React from 'react'
import { View, Text, type ViewStyle } from 'react-native'
import { palette, radius, spacing } from './theme'

type BadgeVariant = 'success' | 'warning' | 'error' | 'info' | 'brand' | 'neutral'

interface BadgeProps {
  label: string
  variant?: BadgeVariant
  dot?: boolean
  size?: 'sm' | 'md'
  style?: ViewStyle
}

const VARIANT_STYLES: Record<BadgeVariant, { bg: string; text: string; dot: string }> = {
  success: { bg: palette.successMuted, text: '#065F46', dot: palette.success },
  warning: { bg: palette.warningMuted, text: '#92400E', dot: palette.warning },
  error:   { bg: palette.errorMuted,   text: '#991B1B', dot: palette.error },
  info:    { bg: palette.infoMuted,    text: '#1E40AF', dot: palette.info },
  brand:   { bg: palette.brandMuted,   text: palette.brandDark, dot: palette.brand },
  neutral: { bg: '#F3F4F6',           text: '#374151', dot: '#6B7280' },
}

export function Badge({ label, variant = 'neutral', dot = false, size = 'sm', style }: BadgeProps) {
  const v = VARIANT_STYLES[variant]
  const isSmall = size === 'sm'

  return (
    <View
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
          backgroundColor: v.bg,
          paddingHorizontal: isSmall ? 8 : 10,
          paddingVertical: isSmall ? 2 : 4,
          borderRadius: radius.pill,
          alignSelf: 'flex-start',
        },
        style,
      ]}
    >
      {dot && (
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: v.dot }} />
      )}
      <Text
        style={{
          fontSize: isSmall ? 11 : 13,
          fontWeight: '600',
          color: v.text,
          textTransform: 'uppercase',
          letterSpacing: 0.5,
        }}
      >
        {label}
      </Text>
    </View>
  )
}

/** Notification count badge (red circle with number) */
export function CountBadge({ count, style }: { count: number; style?: ViewStyle }) {
  if (count <= 0) return null
  return (
    <View
      style={[
        {
          minWidth: 18,
          height: 18,
          borderRadius: 9,
          backgroundColor: palette.error,
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: 4,
        },
        style,
      ]}
    >
      <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>
        {count > 99 ? '99+' : count}
      </Text>
    </View>
  )
}
