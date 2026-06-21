import React from 'react'
import { View, Pressable, type ViewStyle } from 'react-native'
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
} from 'react-native-reanimated'
import { radius, spacing, shadows } from './theme'

const AnimatedPressable = Animated.createAnimatedComponent(Pressable)

interface CardProps {
  children: React.ReactNode
  onPress?: () => void
  variant?: 'default' | 'elevated' | 'outlined' | 'filled'
  padding?: keyof typeof spacing | number
  style?: ViewStyle
  bg?: string
  borderColor?: string
}

export function Card({
  children,
  onPress,
  variant = 'default',
  padding = 'lg',
  style,
  bg,
  borderColor,
}: CardProps) {
  const scale = useSharedValue(1)

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }))

  const pad = typeof padding === 'number' ? padding : spacing[padding]

  const variantStyle: ViewStyle = {
    default:  { ...shadows.sm },
    elevated: { ...shadows.lg },
    outlined: { borderWidth: 1, borderColor: borderColor || '#E5E7EB' },
    filled:   {},
  }[variant]

  const Container = onPress ? AnimatedPressable : View

  const containerProps = onPress
    ? {
        onPress,
        onPressIn: () => { scale.value = withSpring(0.98, { damping: 15, stiffness: 300 }) },
        onPressOut: () => { scale.value = withSpring(1, { damping: 15, stiffness: 300 }) },
      }
    : {}

  return (
    <Container
      {...containerProps}
      style={[
        {
          borderRadius: radius.lg,
          padding: pad,
          backgroundColor: bg || '#FFFFFF',
          overflow: 'hidden' as const,
          ...variantStyle,
        },
        onPress ? animatedStyle : undefined,
        style,
      ]}
    >
      {children}
    </Container>
  )
}
