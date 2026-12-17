/**
 * The fleet map from the Dispatch dashboard, as a backdrop: the same basemap (states, interstates,
 * cities, shields), the same route, stop and driver styles, with one load running Atlanta to Charlotte.
 * The done part of the route draws in and the truck's ring pulses; Reduce Motion shows it still.
 * Decorative only: hidden from screen readers.
 */
import React, { useEffect } from 'react'
import { View, StyleSheet, type StyleProp, type ViewStyle } from 'react-native'
import Animated, { Easing, useAnimatedProps, useReducedMotion, useSharedValue, withDelay, withRepeat, withTiming } from 'react-native-reanimated'
import Svg, { Circle, Defs, G, LinearGradient, Path, RadialGradient, Rect, Stop, Text as SvgText } from 'react-native-svg'
import {
  MAP_W, MAP_H, LAND, STATE_LINES, INTERSTATES, HIGHWAYS, ROUTE, ROUTE_LEN, ROUTE_START, ROUTE_END,
  ROUTE_PROGRESS, ROUTE_MID, TRUCK, CITIES, SHIELDS, STATE_LABELS, OTHER_DRIVERS,
} from './fleetMapArt'
import { colors, fonts } from '../../lib/theme'

const STOPS = [{ x: ROUTE_START[0], y: ROUTE_START[1], t: 'P' }, { x: ROUTE_END[0], y: ROUTE_END[1], t: 'D' }]
const APath = Animated.createAnimatedComponent(Path)
const ACircle = Animated.createAnimatedComponent(Circle)

// Dashboard fleet-map tokens, dark mode (fleet-map.css)
const M = {
  water: colors.bg,
  land: '#161920', // raised at 0.62 over bg
  line: 'rgba(158,153,145,0.38)',
  road: '#58547C', // accent 38% into raised
  ink: '#B4AEA5',
  route: colors.accent,
  card: '#12141A',
  good: colors.success,
}

/**
 * Hero layout for the Night route screens: the logo in the upper half of the space under the top bar,
 * the route in the lower half, both clear of the sheet that overlaps the hero's bottom edge.
 */
export function heroPlan(h: number, topBar: number, overlap: number, split = 0.5) {
  const usable = Math.max(0, h - overlap - topBar)
  const mid = topBar + usable * split
  return { logoY: topBar + (mid - topBar) / 2, routeY: mid + (h - overlap - mid) / 2 }
}

/**
 * Fills its parent (width x height). The map is scaled to the width and slid so the middle of the route
 * lands at routeY, as long as the map still covers the whole area. poolY dims the map a little behind the logo.
 * clear is a box in screen pixels (the logo) where no city name, shield or state label is drawn.
 */
export default function FleetMap({ width, height, routeY, poolY, progress = ROUTE_PROGRESS, clear, style }: {
  width: number
  height: number
  routeY: number
  poolY?: number
  progress?: number
  clear?: { x: number; y: number; w: number; h: number }
  style?: StyleProp<ViewStyle>
}) {
  const still = useReducedMotion()
  const done = ROUTE_LEN * progress
  const draw = useSharedValue(still ? 1 : 0)
  const pulse = useSharedValue(0)
  useEffect(() => {
    if (still) return
    draw.value = withDelay(350, withTiming(1, { duration: 1500, easing: Easing.bezier(0.65, 0, 0.35, 1) }))
    pulse.value = withDelay(1800, withRepeat(withTiming(1, { duration: 1800, easing: Easing.out(Easing.quad) }), -1, false))
  }, [still])
  const doneProps = useAnimatedProps(() => ({ strokeDashoffset: done * (1 - draw.value) }))
  const ringProps = useAnimatedProps(() => ({ r: 9 + pulse.value * 16, opacity: 0.45 * (1 - pulse.value) }))

  const k = Math.max(width / MAP_W, height / MAP_H)
  const top = Math.min(0, Math.max(height - MAP_H * k, routeY - ROUTE_MID[1] * k))
  const left = (width - MAP_W * k) / 2
  // true when a box in map units (x0..x1, y0..y1) touches the clear box
  const hits = (x0: number, y0: number, x1: number, y1: number) => !!clear &&
    left + x1 * k > clear.x && left + x0 * k < clear.x + clear.w && top + y1 * k > clear.y && top + y0 * k < clear.y + clear.h
  if (!width || !height) return null
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }, style]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg style={{ position: 'absolute', top, left }} width={MAP_W * k} height={MAP_H * k} viewBox={`0 0 ${MAP_W} ${MAP_H}`}>
        <Rect width={MAP_W} height={MAP_H} fill={M.water} />
        <Path d={LAND} fill={M.land} />
        <Path d={STATE_LINES} fill="none" stroke={M.line} strokeWidth={1} strokeLinejoin="round" />
        <Path d={HIGHWAYS} fill="none" stroke={M.road} strokeOpacity={0.35} strokeWidth={0.7} strokeLinecap="round" />
        <Path d={INTERSTATES} fill="none" stroke={M.road} strokeOpacity={0.9} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
        {STATE_LABELS.filter(([x, y]) => !hits(x - 12, y - 10, x + 12, y + 3)).map(([x, y, ab]) => (
          <SvgText key={ab} x={x} y={y} textAnchor="middle" fill={M.ink} fontFamily={fonts.mono} fontSize={10.5} letterSpacing={1.3}>{ab}</SvgText>
        ))}
        {CITIES.filter(([x, y, name, , dx]) => !hits(x - 4, y - 10, x + (dx ?? 0) + (dx == null ? 4 : name.length * 6.6), y + 6)).map(([x, y, name, rank, dx]) => (
          <G key={name}>
            <Circle cx={x} cy={y} r={3} fill={M.ink} stroke={M.water} strokeWidth={1.5} />
            {dx == null ? null : (
              <SvgText x={x + dx} y={y + 4} fill={rank <= 2 ? colors.textPrimary : M.ink} stroke={M.water} strokeWidth={3} strokeOpacity={0.9}
                fontFamily="PlusJakartaSans_600SemiBold" fontSize={rank <= 2 ? 12 : 11}>{name}</SvgText>
            )}
            {dx == null ? null : (
              <SvgText x={x + dx} y={y + 4} fill={rank <= 2 ? colors.textPrimary : M.ink} fontFamily="PlusJakartaSans_600SemiBold" fontSize={rank <= 2 ? 12 : 11}>{name}</SvgText>
            )}
          </G>
        ))}
        {SHIELDS.filter(([x, y]) => !hits(x - 10, y - 8, x + 10, y + 8)).map(([x, y, n]) => (
          <G key={`${n}-${x}`}>
            <Rect x={x - 9.5} y={y - 7} width={19} height={14} rx={4.5} fill="#A897F0" stroke={M.water} strokeWidth={1.5} />
            <SvgText x={x} y={y + 3.4} textAnchor="middle" fill={colors.accentInk} fontFamily={fonts.mono} fontSize={9.5}>{n}</SvgText>
          </G>
        ))}
        {/* the load: glow, the road still to go (dashed), the road done (solid, draws in) */}
        <Path d={ROUTE} fill="none" stroke={M.route} strokeOpacity={0.14} strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" />
        <Path d={ROUTE} fill="none" stroke={M.route} strokeOpacity={0.85} strokeWidth={2.6} strokeDasharray="7 6" strokeLinecap="round" strokeLinejoin="round" />
        <APath d={ROUTE} fill="none" stroke={M.route} strokeWidth={3.6} strokeDasharray={`${done} ${ROUTE_LEN * 2}`} strokeLinecap="round" strokeLinejoin="round" animatedProps={doneProps} />
        {STOPS.map(({ x, y, t }) => (
          <G key={t}>
            <Rect x={x - 11} y={y - 11} width={22} height={22} rx={7} fill={M.card} stroke={M.route} strokeWidth={2} />
            <SvgText x={x} y={y + 4} textAnchor="middle" fill={M.route} fontFamily={fonts.mono} fontSize={11}>{t}</SvgText>
          </G>
        ))}
        {OTHER_DRIVERS.map(([x, y]) => <Circle key={`${x}`} cx={x} cy={y} r={7.5} fill={M.good} stroke={M.card} strokeWidth={2.5} />)}
        <ACircle cx={TRUCK[0]} cy={TRUCK[1]} fill={M.route} animatedProps={ringProps} />
        <Circle cx={TRUCK[0]} cy={TRUCK[1]} r={9} fill={M.route} stroke={M.card} strokeWidth={2.5} />
      </Svg>
      {/* calm the map where the words and the logo sit */}
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
        <Defs>
          <LinearGradient id="fmTop" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.bg} stopOpacity={0.9} />
            <Stop offset="0.12" stopColor={colors.bg} stopOpacity={0.4} />
            <Stop offset="0.26" stopColor={colors.bg} stopOpacity={0} />
            <Stop offset="0.86" stopColor={colors.bg} stopOpacity={0} />
            <Stop offset="1" stopColor={colors.bg} stopOpacity={0.85} />
          </LinearGradient>
          {poolY != null ? (
            <RadialGradient id="fmPool" cx="50%" cy={`${Math.round((poolY / height) * 100)}%`} r="38%">
              <Stop offset="0" stopColor={colors.bg} stopOpacity={0.62} />
              <Stop offset="1" stopColor={colors.bg} stopOpacity={0} />
            </RadialGradient>
          ) : null}
        </Defs>
        <Rect width="100%" height="100%" fill="url(#fmTop)" />
        {poolY != null ? <Rect width="100%" height="100%" fill="url(#fmPool)" /> : null}
      </Svg>
    </View>
  )
}
