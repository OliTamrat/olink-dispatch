/**
 * Tab bar icons, drawn rather than borrowed.
 *
 * The bar used five default Lucide outlines at a single weight — the same
 * icons every template ships, and at 22px in a moving truck the only signal
 * that a tab was selected was a colour shift on a thin stroke.
 *
 * Every one of these has two states: a stroked outline when inactive and a
 * SOLID silhouette when active. That is what Apple Maps and the rideshare apps
 * do, and it is the reason their bars read at a glance — a filled shape is
 * legible in peripheral vision where a 1.8px stroke is not. Knockouts inside
 * the filled state are painted in the bar's own background so the shape stays
 * readable instead of becoming a blob.
 *
 * Silhouettes stay conventional on purpose. A driver glancing down at speed
 * should not have to decode a clever icon; the character comes from the weight
 * and the fill, not from novelty.
 */
import type { ColorValue } from 'react-native'
import Svg, { Circle, Path, Rect } from 'react-native-svg'

import { colors } from '../lib/theme'

export interface TabIconProps {
  /** react-navigation types this as ColorValue, which is wider than string. */
  color: ColorValue
  focused: boolean
  size?: number
}

const STROKE = 1.9

/** Home — the map screen, so a pin. Solid teardrop with a punched centre. */
export function HomeIcon({ color, focused, size = 24 }: TabIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M12 21.5s6.6-6.3 6.6-11.2a6.6 6.6 0 1 0-13.2 0C5.4 15.2 12 21.5 12 21.5z"
        fill={focused ? color : 'none'}
        stroke={color}
        strokeWidth={STROKE}
        strokeLinejoin="round"
      />
      <Circle
        cx={12}
        cy={10.2}
        r={2.5}
        fill={focused ? colors.bg : 'none'}
        stroke={focused ? 'none' : color}
        strokeWidth={STROKE}
      />
    </Svg>
  )
}

/** Loads — a crate seen in three-quarter view, not a flat parcel. */
export function LoadsIcon({ color, focused, size = 24 }: TabIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M12 2.9 20.4 7.5v9L12 21.1 3.6 16.5v-9z"
        fill={focused ? color : 'none'}
        stroke={color}
        strokeWidth={STROKE}
        strokeLinejoin="round"
      />
      {/* Edges that give it depth. In the filled state they are cut out of the
          silhouette so it reads as a box rather than a hexagon. */}
      <Path
        d="M3.6 7.5 12 12.1l8.4-4.6M12 12.1v9"
        fill="none"
        stroke={focused ? colors.bg : color}
        strokeWidth={STROKE}
        strokeLinejoin="round"
      />
    </Svg>
  )
}

/** Fuel — a pump with its hose arm, the shape drivers already look for. */
export function FuelIcon({ color, focused, size = 24 }: TabIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M4.2 20.8V5.2a2 2 0 0 1 2-2h5.2a2 2 0 0 1 2 2v15.6"
        fill={focused ? color : 'none'}
        stroke={color}
        strokeWidth={STROKE}
        strokeLinejoin="round"
      />
      <Path d="M2.8 20.8h12" stroke={color} strokeWidth={STROKE} strokeLinecap="round" />
      {/* Gauge window — knocked out when filled */}
      <Rect
        x={6.4}
        y={6}
        width={4.8}
        height={3.6}
        rx={0.9}
        fill={focused ? colors.bg : 'none'}
        stroke={focused ? 'none' : color}
        strokeWidth={STROKE}
      />
      <Path
        d="M13.4 9h2.4a1.9 1.9 0 0 1 1.9 1.9v5.4a1.7 1.7 0 0 0 3.4 0V9.6l-2.5-2.4"
        fill="none"
        stroke={color}
        strokeWidth={STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  )
}

/** Pay — a banknote. A bare dollar glyph is the most generic mark there is. */
export function PayIcon({ color, focused, size = 24 }: TabIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect
        x={2.4}
        y={5.6}
        width={19.2}
        height={12.8}
        rx={2.4}
        fill={focused ? color : 'none'}
        stroke={color}
        strokeWidth={STROKE}
      />
      <Circle
        cx={12}
        cy={12}
        r={2.7}
        fill={focused ? colors.bg : 'none'}
        stroke={focused ? 'none' : color}
        strokeWidth={STROKE}
      />
      <Path
        d="M5.6 12h.1M18.3 12h.1"
        stroke={focused ? colors.bg : color}
        strokeWidth={STROKE}
        strokeLinecap="round"
      />
    </Svg>
  )
}

/** Account — head and shoulders. */
export function AccountIcon({ color, focused, size = 24 }: TabIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle
        cx={12}
        cy={8}
        r={3.7}
        fill={focused ? color : 'none'}
        stroke={color}
        strokeWidth={STROKE}
      />
      <Path
        d="M4.6 20.4a7.4 7.4 0 0 1 14.8 0"
        fill={focused ? color : 'none'}
        stroke={color}
        strokeWidth={STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  )
}
