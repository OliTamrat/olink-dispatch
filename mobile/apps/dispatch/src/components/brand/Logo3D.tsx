/**
 * Design's 3D Dispatch icon, centred and alive: it tips up into place in 3D, a light sweep runs across it once,
 * then it floats with a slow tilt over a soft lilac glow. The words under it are the approved "olink dispatch"
 * letters (the same paths the launch screen uses). With Reduce Motion on, it simply appears.
 */
import React, { useEffect } from 'react'
import { View, StyleSheet, type StyleProp, type ViewStyle } from 'react-native'
import Animated, {
  Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withTiming, interpolate,
} from 'react-native-reanimated'
import Svg, { Defs, G, LinearGradient, Path, RadialGradient, Rect, Stop, SvgXml } from 'react-native-svg'
import { DISPATCH_3D_XML } from './icon3dArt'
import { BRAND_NAME, LAUNCH_WORDS } from './brandArt'

const OUT = Easing.bezier(0.22, 1, 0.36, 1)
const SWAY = Easing.inOut(Easing.sin)

/** The words alone, in the stacked logo's own coordinates. */
export function Wordmark({ height, style }: { height: number; style?: StyleProp<ViewStyle> }) {
  const vb = { x: 352, y: -152, w: 433, h: 302 }
  return (
    <View style={style} pointerEvents="none">
      <Svg width={(height * vb.w) / vb.h} height={height} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}>
        <G>{LAUNCH_WORDS.map((w, i) => <Path key={i} d={w.d} fill={w.fill} />)}</G>
      </Svg>
    </View>
  )
}

export default function Logo3D({ size, words = true, style }: { size: number; words?: boolean; style?: StyleProp<ViewStyle> }) {
  const still = useReducedMotion()
  const enter = useSharedValue(still ? 1 : 0)
  const sweep = useSharedValue(still ? 1 : 0)
  const sway = useSharedValue(0)

  useEffect(() => {
    if (still) return
    enter.value = withTiming(1, { duration: 1100, easing: OUT })
    sweep.value = withDelay(800, withTiming(1, { duration: 900, easing: Easing.inOut(Easing.quad) }))
    sway.value = withDelay(1100, withRepeat(withSequence(
      withTiming(1, { duration: 3200, easing: SWAY }),
      withTiming(-1, { duration: 3200, easing: SWAY }),
    ), -1, true))
  }, [still])

  const tile = useAnimatedStyle(() => ({
    opacity: interpolate(enter.value, [0, 0.35, 1], [0, 1, 1]),
    transform: [
      { perspective: 700 },
      { translateY: interpolate(enter.value, [0, 1], [26, 0]) + sway.value * -3 },
      { rotateX: `${interpolate(enter.value, [0, 1], [38, 0]) + sway.value * 5}deg` },
      { rotateY: `${interpolate(enter.value, [0, 1], [-24, 0]) + sway.value * 7}deg` },
      { scale: interpolate(enter.value, [0, 1], [0.78, 1]) },
    ],
  }))
  const glow = useAnimatedStyle(() => ({
    opacity: interpolate(enter.value, [0, 1], [0, 1]) * (0.85 + sway.value * 0.15),
    transform: [{ scaleX: 1 + sway.value * 0.05 }],
  }))
  const shine = useAnimatedStyle(() => ({
    opacity: sweep.value > 0 && sweep.value < 1 ? 1 : 0,
    transform: [{ translateX: interpolate(sweep.value, [0, 1], [-size * 1.2, size * 1.2]) }, { rotate: '20deg' }],
  }))
  const wordsIn = useAnimatedStyle(() => ({
    opacity: interpolate(enter.value, [0, 0.55, 1], [0, 0, 1]),
    transform: [{ translateY: interpolate(enter.value, [0, 1], [10, 0]) }],
  }))

  const r = Math.round(size * 0.2237)
  const glowW = size * 2.4
  return (
    <View style={[{ alignItems: 'center' }, style]} accessible accessibilityRole="image" accessibilityLabel={BRAND_NAME}>
      <View style={{ width: size, height: size }}>
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', width: glowW, height: glowW, left: (size - glowW) / 2, top: (size - glowW) / 2 + size * 0.12 }, glow]}>
          <Svg width="100%" height="100%">
            <Defs>
              <RadialGradient id="logoGlow" cx="50%" cy="50%" r="50%">
                <Stop offset="0" stopColor="#B9A8FF" stopOpacity={0.42} />
                <Stop offset="0.45" stopColor="#8C76EA" stopOpacity={0.16} />
                <Stop offset="1" stopColor="#8C76EA" stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Rect width="100%" height="100%" fill="url(#logoGlow)" />
          </Svg>
        </Animated.View>
        <Animated.View style={[{ width: size, height: size }, tile]}>
          {/* the tile's own edge: a darker lilac slab under it gives it thickness */}
          <View style={[StyleSheet.absoluteFill, { borderRadius: r, backgroundColor: '#5B45B8', transform: [{ translateY: size * 0.045 }] }]} />
          <View style={{ width: size, height: size, borderRadius: r, overflow: 'hidden' }}>
            <SvgXml xml={DISPATCH_3D_XML} width={size} height={size} />
            <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: -size * 0.3, bottom: -size * 0.3, width: size * 0.34, left: size * 0.33 }, shine]}>
              <Svg width="100%" height="100%">
                <Defs>
                  <LinearGradient id="logoShine" x1="0" y1="0" x2="1" y2="0">
                    <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0} />
                    <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity={0.38} />
                    <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
                  </LinearGradient>
                </Defs>
                <Rect width="100%" height="100%" fill="url(#logoShine)" />
              </Svg>
            </Animated.View>
            <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: r, borderWidth: 1, borderColor: 'rgba(255,255,255,0.28)' }]} />
          </View>
        </Animated.View>
      </View>
      {words ? <Animated.View style={[{ marginTop: Math.round(size * 0.22) }, wordsIn]}><Wordmark height={Math.round(size * 0.5)} /></Animated.View> : null}
    </View>
  )
}
