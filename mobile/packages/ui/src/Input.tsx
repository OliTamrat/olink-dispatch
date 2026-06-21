import React, { useState } from 'react'
import { View, TextInput, Text, Pressable, type ViewStyle, type TextInputProps } from 'react-native'
import Animated, { useSharedValue, useAnimatedStyle, withTiming } from 'react-native-reanimated'
import { radius, spacing, layout, typography } from './theme'

interface InputProps extends Omit<TextInputProps, 'style'> {
  label?: string
  icon?: React.ReactNode
  iconRight?: React.ReactNode
  error?: string
  hint?: string
  style?: ViewStyle
  containerStyle?: ViewStyle
}

export function Input({
  label,
  icon,
  iconRight,
  error,
  hint,
  style,
  containerStyle,
  ...props
}: InputProps) {
  const [focused, setFocused] = useState(false)
  const borderColor = useSharedValue('#E5E7EB')

  const animatedBorder = useAnimatedStyle(() => ({
    borderColor: borderColor.value,
  }))

  function handleFocus(e: any) {
    setFocused(true)
    borderColor.value = withTiming('#7c3aed', { duration: 150 })
    props.onFocus?.(e)
  }

  function handleBlur(e: any) {
    setFocused(false)
    borderColor.value = withTiming(error ? '#EF4444' : '#E5E7EB', { duration: 150 })
    props.onBlur?.(e)
  }

  return (
    <View style={containerStyle}>
      {label && (
        <Text
          style={{
            fontSize: 13,
            fontWeight: '600',
            color: error ? '#EF4444' : '#374151',
            marginBottom: 6,
            letterSpacing: 0.2,
          }}
        >
          {label}
        </Text>
      )}
      <Animated.View
        style={[
          {
            flexDirection: 'row',
            alignItems: 'center',
            height: layout.inputHeight,
            borderRadius: radius.md,
            borderWidth: 1.5,
            backgroundColor: '#F9FAFB',
            paddingHorizontal: spacing.lg,
            gap: spacing.sm,
          },
          animatedBorder,
          style,
        ]}
      >
        {icon}
        <TextInput
          {...props}
          onFocus={handleFocus}
          onBlur={handleBlur}
          placeholderTextColor="#9CA3AF"
          style={{
            flex: 1,
            fontSize: 16,
            color: '#111827',
            paddingVertical: 0,
          }}
        />
        {iconRight}
      </Animated.View>
      {error && (
        <Text style={{ fontSize: 12, color: '#EF4444', marginTop: 4 }}>{error}</Text>
      )}
      {hint && !error && (
        <Text style={{ fontSize: 12, color: '#9CA3AF', marginTop: 4 }}>{hint}</Text>
      )}
    </View>
  )
}
