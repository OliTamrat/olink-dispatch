import React from 'react'
import {
  Pressable,
  Text,
  StyleSheet,
  ActivityIndicator,
  type ViewStyle,
  type TextStyle,
} from 'react-native'
import * as Haptics from 'expo-haptics'
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
} from 'react-native-reanimated'
import { palette, typography, radius, layout, spacing, shadows } from './theme'

const AnimatedPressable = Animated.createAnimatedComponent(Pressable)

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
  haptic?: boolean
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
  haptic = true,
  style,
}: ButtonProps) {
  const scale = useSharedValue(1)

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }))

  const v = VARIANT_STYLES[variant]
  const s = SIZE_STYLES[size]

  function handlePress() {
    if (haptic) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    onPress()
  }

  return (
    <AnimatedPressable
      onPress={handlePress}
      disabled={disabled || loading}
      onPressIn={() => { scale.value = withSpring(0.97, { damping: 15, stiffness: 300 }) }}
      onPressOut={() => { scale.value = withSpring(1, { damping: 15, stiffness: 300 }) }}
      style={[
        {
          height: s.height,
          paddingHorizontal: s.px,
          backgroundColor: v.bg,
          borderRadius: radius.md,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: spacing.sm,
          opacity: disabled ? 0.4 : 1,
          ...(v.border ? { borderWidth: 1.5, borderColor: v.border } : {}),
          ...(fullWidth ? { width: '100%' } : { alignSelf: 'flex-start' as const }),
          ...shadows.sm,
        },
        animatedStyle,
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
    </AnimatedPressable>
  )
}
