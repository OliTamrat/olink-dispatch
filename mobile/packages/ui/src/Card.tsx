import React from 'react'
import { View, Pressable, type ViewStyle } from 'react-native'
import { radius, spacing, shadows } from './theme'

interface CardProps {
  children: React.ReactNode
  onPress?: () => void
  variant?: 'default' | 'elevated' | 'outlined' | 'filled'
  padding?: number
  style?: ViewStyle
  bg?: string
  borderColor?: string
}

export function Card({
  children,
  onPress,
  variant = 'default',
  padding = 16,
  style,
  bg,
  borderColor,
}: CardProps) {
  const variantStyle: ViewStyle = {
    default:  { ...shadows.sm },
    elevated: { ...shadows.lg },
    outlined: { borderWidth: 1, borderColor: borderColor || '#E5E7EB' },
    filled:   {},
  }[variant]

  const content = (
    <View
      style={[
        {
          borderRadius: radius.lg,
          padding,
          backgroundColor: bg || '#FFFFFF',
          overflow: 'hidden',
          ...variantStyle,
        },
        style,
      ]}
    >
      {children}
    </View>
  )

  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        style={({ pressed }) => ({ opacity: pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] })}
      >
        {content}
      </Pressable>
    )
  }

  return content
}
