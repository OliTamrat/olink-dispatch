import React, { useState } from 'react'
import { View, TextInput, Text, type ViewStyle, type TextInputProps } from 'react-native'
import { radius, spacing, layout } from './theme'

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

  return (
    <View style={containerStyle}>
      {label && (
        <Text style={{
          fontSize: 13, fontWeight: '600',
          color: error ? '#EF4444' : '#374151',
          marginBottom: 6, letterSpacing: 0.2,
        }}>
          {label}
        </Text>
      )}
      <View style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          height: layout.inputHeight,
          borderRadius: radius.md,
          borderWidth: 1.5,
          borderColor: focused ? '#7c3aed' : error ? '#EF4444' : '#E5E7EB',
          backgroundColor: '#F9FAFB',
          paddingHorizontal: spacing.lg,
          gap: spacing.sm,
        },
        style,
      ]}>
        {icon}
        <TextInput
          {...props}
          onFocus={(e) => { setFocused(true); props.onFocus?.(e) }}
          onBlur={(e) => { setFocused(false); props.onBlur?.(e) }}
          placeholderTextColor="#9CA3AF"
          style={{
            flex: 1,
            fontSize: 16,
            color: '#111827',
            paddingVertical: 0,
          }}
        />
        {iconRight}
      </View>
      {error && <Text style={{ fontSize: 12, color: '#EF4444', marginTop: 4 }}>{error}</Text>}
      {hint && !error && <Text style={{ fontSize: 12, color: '#9CA3AF', marginTop: 4 }}>{hint}</Text>}
    </View>
  )
}
