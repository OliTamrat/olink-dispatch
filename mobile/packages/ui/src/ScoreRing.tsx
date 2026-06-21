import React from 'react'
import { View, Text } from 'react-native'
import { palette } from './theme'

interface ScoreRingProps {
  score: number
  size?: number
  color?: string
  label?: string
}

export function ScoreRing({ score, size = 56, color, label }: ScoreRingProps) {
  const ringColor = color || (
    score >= 75 ? palette.success :
    score >= 50 ? palette.info :
    score >= 25 ? palette.warning :
    palette.error
  )

  return (
    <View style={{
      width: size, height: size,
      borderRadius: size / 2,
      borderWidth: 3,
      borderColor: ringColor,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: `${ringColor}10`,
    }}>
      <Text style={{ fontSize: size * 0.3, fontWeight: '700', color: ringColor }}>
        {Math.round(score)}
      </Text>
      {label && (
        <Text style={{ fontSize: 8, fontWeight: '600', color: '#9CA3AF', textTransform: 'uppercase' }}>
          {label}
        </Text>
      )}
    </View>
  )
}
