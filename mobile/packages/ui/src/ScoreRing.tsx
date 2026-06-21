import React from 'react'
import { View, Text } from 'react-native'
import Svg, { Circle } from 'react-native-svg'
import { palette, typography } from './theme'

interface ScoreRingProps {
  score: number        // 0-100
  size?: number        // diameter
  strokeWidth?: number
  color?: string
  label?: string       // e.g., "Score"
}

export function ScoreRing({
  score,
  size = 56,
  strokeWidth = 4,
  color,
  label,
}: ScoreRingProps) {
  const r = (size - strokeWidth) / 2
  const circ = 2 * Math.PI * r
  const dash = (Math.max(0, Math.min(score, 100)) / 100) * circ
  const cx = size / 2
  const cy = size / 2

  const ringColor = color || (
    score >= 75 ? palette.success :
    score >= 50 ? palette.info :
    score >= 25 ? palette.warning :
    palette.error
  )

  return (
    <View style={{ alignItems: 'center', justifyContent: 'center', width: size, height: size }}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        {/* Background ring */}
        <Circle
          cx={cx} cy={cy} r={r}
          fill="none" stroke="#27272a" strokeWidth={strokeWidth}
          opacity={0.2}
        />
        {/* Score ring */}
        <Circle
          cx={cx} cy={cy} r={r}
          fill="none" stroke={ringColor} strokeWidth={strokeWidth}
          strokeDasharray={`${dash} ${circ}`}
          strokeLinecap="round"
          rotation={-90}
          origin={`${cx}, ${cy}`}
        />
      </Svg>
      <View style={{ alignItems: 'center' }}>
        <Text style={{ fontSize: size * 0.3, fontWeight: '700', color: ringColor }}>
          {Math.round(score)}
        </Text>
        {label && (
          <Text style={{ fontSize: 8, fontWeight: '600', color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: 0.5 }}>
            {label}
          </Text>
        )}
      </View>
    </View>
  )
}
