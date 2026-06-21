import React from 'react'
import {
  Pressable,
  Text,
  ActivityIndicator,
  type ViewStyle,
} from 'react-native'
import { palette, radius, layout, spacing, shadows } from './theme'

type Variant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'destructive'
type Size = 'sm' | 'md' | 'lg'

interface ButtonProps {
  label: string
  onPress: () => void
  variant?: Variant
  size?: Size
  icon?: React.ReactNode
  iconRight?: React.ReactNode
  loading?: boolean
  disabled?: boolean
  fullWidth?: boolean
  style?: ViewStyle
}

const VARIANT_STYLES: Record<Variant, { bg: string; text: string; border?: string }> = {
  primary:     { bg: palette.brand,  text: palette.white },
  secondary:   { bg: '#F3F4F6',      text: '#111827' },
  outline:     { bg: 'transparent',  text: palette.brand, border: palette.brand },
  ghost:       { bg: 'transparent',  text: palette.brand },
  destructive: { bg: palette.error,  text: palette.white },
}

const SIZE_STYLES: Record<Size, { height: number; px: number; fontSize: number }> = {
  sm: { height: 36, px: 14, fontSize: 14 },
  md: { height: layout.buttonHeightSm, px: 18, fontSize: 15 },
  lg: { height: layout.buttonHeight, px: 24, fontSize: 17 },
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  icon,
  iconRight,
  loading = false,
  disabled = false,
  fullWidth = false,
  style,
}: ButtonProps) {
  const v = VARIANT_STYLES[variant]
  const s = SIZE_STYLES[size]

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        {
          height: s.height,
          paddingHorizontal: s.px,
          backgroundColor: v.bg,
          borderRadius: radius.md,
          flexDirection: 'row' as const,
          alignItems: 'center' as const,
          justifyContent: 'center' as const,
          gap: spacing.sm,
          opacity: disabled ? 0.4 : pressed ? 0.85 : 1,
          ...(v.border ? { borderWidth: 1.5, borderColor: v.border } : {}),
          ...(fullWidth ? { width: '100%' as any } : { alignSelf: 'flex-start' as const }),
          ...shadows.sm,
          transform: [{ scale: pressed ? 0.97 : 1 }],
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={v.text} />
      ) : (
        <>
          {icon}
          <Text style={{ color: v.text, fontSize: s.fontSize, fontWeight: '600' }}>
            {label}
          </Text>
          {iconRight}
        </>
      )}
    </Pressable>
  )
}
