/**
 * The launch moment from Design's approved launch screen (2.6 s): the rig is drawn, the trailer brings the
 * pin up into the mark, a ring pulses out, the lanes roll, then the mark steps aside for the words.
 *
 * It starts on exactly the frame the native launch screen shows (the mark without its pin on #15131F,
 * 1 scene unit = 1 dp, centred), so the hand-off is seamless once a store build carries the new native
 * launch screen. It holds on the last frame until the app is ready, then fades away.
 * With Reduce Motion on, it shows the last frame briefly instead of animating.
 */
import React, { useEffect, useState } from 'react'
import { StyleSheet, View, useWindowDimensions } from 'react-native'
import Animated, {
  Easing,
  runOnJS,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import * as SplashScreen from 'expo-splash-screen'
import { BRAND_NAME, LAUNCH_PLATE_END, LAUNCH_WORDS, LAUNCH_WORDS_TRANSFORM } from './brandArt'

export const LAUNCH_BG = '#15131F'
const DURATION = 2600
const SCENE_W = 390
const SCENE_H = 844
const LILAC = '#B9A8FF'

/* ---------- keyframes: [time 0..1, value, easing of the segment that starts here] ---------- */
type Bez = [number, number, number, number]
type Track = [number, number, Bez?][]

function bezier(e: Bez, x: number): number {
  'worklet'
  const [x1, y1, x2, y2] = e
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t
  let t = x
  for (let i = 0; i < 8; i++) {
    const d = (3 * ax * t + 2 * bx) * t + cx
    if (Math.abs(d) < 1e-6) break
    const next = t - (sx(t) - x) / d
    if (next < 0 || next > 1) break
    t = next
  }
  if (Math.abs(sx(t) - x) > 1e-4) {
    let lo = 0, hi = 1
    t = x
    for (let i = 0; i < 30; i++) {
      if (sx(t) < x) lo = t; else hi = t
      t = (lo + hi) / 2
    }
  }
  return ((ay * t + by) * t + cy) * t
}

function at(track: Track, p: number): number {
  'worklet'
  if (p <= track[0][0]) return track[0][1]
  for (let i = 0; i < track.length - 1; i++) {
    const [t0, v0, e] = track[i]
    const [t1, v1] = track[i + 1]
    if (p <= t1) {
      const local = t1 === t0 ? 1 : (p - t0) / (t1 - t0)
      return v0 + (v1 - v0) * (e ? bezier(e, local) : local)
    }
  }
  return track[track.length - 1][1]
}

const pc = (n: number) => n / 100
const IN_OUT: Bez = [0.65, 0, 0.35, 1]
const OUT: Bez = [0.22, 1, 0.36, 1]
const E = LAUNCH_PLATE_END

const PLATE_X: Track = [[0, 195], [pc(42.308), 195, [0.3, 0, 0.6, 1]], [pc(45.385), 195, [0.3, 0, 0.3, 1]], [pc(50.769), 195], [pc(71.154), 195, IN_OUT], [pc(88.462), E.x], [1, E.x]]
const PLATE_Y: Track = [[0, 422], [pc(42.308), 422, [0.3, 0, 0.6, 1]], [pc(45.385), 424, [0.3, 0, 0.3, 1]], [pc(50.769), 422], [pc(71.154), 422, IN_OUT], [pc(88.462), E.y], [1, E.y]]
const PLATE_S: Track = [[0, 1.0869565], [pc(42.308), 1.0869565, [0.3, 0, 0.6, 1]], [pc(45.385), 1.0380435, [0.3, 0, 0.3, 1]], [pc(50.769), 1.0869565], [pc(71.154), 1.0869565, IN_OUT], [pc(88.462), E.scale], [1, E.scale]]
const PIN_Y: Track = [[0, 588.8], [pc(11.538), 588.8, OUT], [pc(43.077), 0], [1, 0]]
const TRAILER_Y: Track = [[0, 640], [pc(11.538), 640, OUT], [pc(43.077), 0], [pc(71.154), 0, IN_OUT], [pc(82.692), -26], [1, -26]]
const TRAILER_O: Track = [[0, 1], [pc(71.154), 1, IN_OUT], [pc(82.692), 0], [1, 0]]
const DRAW: Track = [[0, 1], [pc(1.923), 1, OUT], [pc(21.154), 0], [1, 0]]
const RIG_O: Track = [[0, 0], [pc(1.923), 0], [pc(4.615), 1], [pc(71.154), 1, IN_OUT], [pc(82.692), 0], [1, 0]]
const RIG_Y: Track = [[0, 0], [pc(71.154), 0, IN_OUT], [pc(82.692), -26], [1, -26]]
const WAVE_R: Track = [[0, 12.5], [pc(43.462), 12.5, [0.2, 0.7, 0.3, 1]], [pc(61.538), 66], [1, 66]]
const WAVE_O: Track = [[0, 0], [pc(43.462), 1, [0.2, 0.7, 0.3, 1]], [pc(61.538), 0], [1, 0]]
const LANES_D: Track = [[0, 0], [pc(46.154), 0], [pc(53.846), -96], [pc(73.077), -336], [pc(84.615), -460], [1, -460]]
const LANES_O: Track = [[0, 0], [pc(46.154), 0], [pc(53.846), 1], [pc(73.077), 1], [pc(84.615), 0], [1, 0]]
const WORDS_O: Track = [[0, 0], [pc(81.538), 0, OUT], [pc(96.923), 1], [1, 1]]
const WORDS_X: Track = [[0, 14], [pc(81.538), 14, OUT], [pc(96.923), 0], [1, 0]]

/* ---------- the rig outline, drawn in ---------- */
const AnimatedRect = Animated.createAnimatedComponent(Rect)
const AnimatedPath = Animated.createAnimatedComponent(Path)

const rectLen = (w: number, h: number, r: number) => 2 * (w + h) - 8 * r + 2 * Math.PI * r
function quadLen(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number) {
  let len = 0, px = x0, py = y0
  for (let i = 1; i <= 64; i++) {
    const t = i / 64, u = 1 - t
    const x = u * u * x0 + 2 * u * t * x1 + t * t * x2
    const y = u * u * y0 + 2 * u * t * y1 + t * t * y2
    len += Math.hypot(x - px, y - py); px = x; py = y
  }
  return len
}

const RIG_RECTS = [
  [56, 44, 278, 236, 34], [82, 122, 226, 134, 18], [36, 96, 20, 26, 5], [334, 96, 20, 26, 5],
  [64, 436, 40, 60, 8], [286, 436, 40, 60, 8], [64, 506, 40, 60, 8], [286, 506, 40, 60, 8],
] as const
const RIG_PATHS = [
  ['M80 98Q195 78 310 98', quadLen(80, 98, 195, 78, 310, 98)],
  ['M146 280V566', 286],
  ['M244 280V566', 286],
] as const

function DrawRect({ p, r }: { p: SharedValue<number>; r: readonly [number, number, number, number, number] }) {
  const L = rectLen(r[2], r[3], r[4])
  const props = useAnimatedProps(() => ({ strokeDashoffset: L * at(DRAW, p.value) }))
  return <AnimatedRect x={r[0]} y={r[1]} width={r[2]} height={r[3]} rx={r[4]} strokeDasharray={[L, L]} animatedProps={props} />
}

function DrawPath({ p, d, L }: { p: SharedValue<number>; d: string; L: number }) {
  const props = useAnimatedProps(() => ({ strokeDashoffset: L * at(DRAW, p.value) }))
  return <AnimatedPath d={d} strokeDasharray={[L, L]} animatedProps={props} />
}

/* ---------- the whole moment ---------- */
export default function LaunchMoment({ ready, onDone }: { ready: boolean; onDone?: () => void }) {
  const { width, height } = useWindowDimensions()
  const reduce = useReducedMotion()
  const p = useSharedValue(0)
  const fade = useSharedValue(1)
  const [played, setPlayed] = useState(false)
  const [gone, setGone] = useState(false)
  const [laidOut, setLaidOut] = useState(false)

  // Hide the native launch screen only once this first frame is on screen, then play.
  useEffect(() => {
    if (!laidOut) return
    let cancelled = false
    SplashScreen.hideAsync().catch(() => {}).finally(() => {
      if (cancelled) return
      if (reduce) {
        p.value = 1
        setTimeout(() => setPlayed(true), 700)
      } else {
        p.value = withTiming(1, { duration: DURATION, easing: Easing.linear }, fin => {
          if (fin) runOnJS(setPlayed)(true)
        })
      }
    })
    return () => { cancelled = true }
  }, [laidOut])

  useEffect(() => {
    if (!played || !ready) return
    fade.value = withDelay(150, withTiming(0, { duration: 320, easing: Easing.out(Easing.quad) }, fin => {
      if (fin) runOnJS(setGone)(true)
    }))
  }, [played, ready])

  useEffect(() => { if (gone) onDone?.() }, [gone])

  const root = useAnimatedStyle(() => ({ opacity: fade.value }))
  const rig = useAnimatedStyle(() => ({ opacity: at(RIG_O, p.value), transform: [{ translateY: at(RIG_Y, p.value) }] }))
  const trailer = useAnimatedStyle(() => ({ opacity: at(TRAILER_O, p.value), transform: [{ translateY: at(TRAILER_Y, p.value) }] }))
  const lanes = useAnimatedStyle(() => ({ opacity: at(LANES_O, p.value) }))
  const lanesProps = useAnimatedProps(() => ({ strokeDashoffset: at(LANES_D, p.value) }))
  const plate = useAnimatedStyle(() => ({
    transform: [
      { translateX: at(PLATE_X, p.value) - 50 },
      { translateY: at(PLATE_Y, p.value) - 50 },
      { scale: at(PLATE_S, p.value) },
    ],
  }))
  const pin = useAnimatedStyle(() => ({ transform: [{ translateY: at(PIN_Y, p.value) }] }))
  // The ring keeps a 2 dp line however large it grows (non-scaling stroke in the source).
  const wave = useAnimatedStyle(() => {
    const r = at(WAVE_R, p.value)
    const bw = 2 / at(PLATE_S, p.value)
    return { opacity: at(WAVE_O, p.value), width: 2 * r + bw, height: 2 * r + bw, left: 50 - r - bw / 2, top: 50 - r - bw / 2, borderRadius: r + bw / 2, borderWidth: bw }
  })
  const words = useAnimatedStyle(() => ({ opacity: at(WORDS_O, p.value), transform: [{ translateX: at(WORDS_X, p.value) }] }))

  if (gone) return null

  const sceneStyle = { left: (width - SCENE_W) / 2, top: (height - SCENE_H) / 2 }

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, s.bg, root]}
      onLayout={() => setLaidOut(true)}
      accessible
      accessibilityRole="image"
      accessibilityLabel={BRAND_NAME}
    >
      <View style={[s.scene, sceneStyle]} pointerEvents="none">
        {/* the lanes run past the scene so taller phones still show them edge to edge */}
        <Animated.View style={[s.lanes, lanes]}>
          <Svg width={SCENE_W} height={SCENE_H + 400} viewBox={`0 -200 ${SCENE_W} ${SCENE_H + 400}`}>
            <AnimatedPath d="M20 -204V1044M370 -204V1044" fill="none" stroke="#FFFFFF" strokeOpacity={0.28} strokeWidth={3} strokeDasharray={[30, 18]} animatedProps={lanesProps} />
          </Svg>
        </Animated.View>

        <Animated.View style={[s.full, rig]}>
          <Svg width={SCENE_W} height={SCENE_H} viewBox={`0 0 ${SCENE_W} ${SCENE_H}`}>
            <G fill="none" stroke={LILAC} strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" strokeOpacity={0.62}>
              {RIG_RECTS.map((r, i) => <DrawRect key={i} p={p} r={r} />)}
              {RIG_PATHS.map(([d, L]) => <DrawPath key={d} p={p} d={d} L={L} />)}
            </G>
          </Svg>
        </Animated.View>

        <Animated.View style={[s.trailer, trailer]}>
          <Svg width={SCENE_W} height={1310} viewBox={`0 0 ${SCENE_W} 1310`}>
            <G fill="none" stroke={LILAC} strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" strokeOpacity={0.8}>
              <Rect x={50} y={305} width={290} height={1000} rx={10} />
              <Path d="M50 323H340" strokeOpacity={0.45} />
              <Rect x={92} y={733} width={22} height={26} rx={4} />
              <Rect x={276} y={733} width={22} height={26} rx={4} />
            </G>
          </Svg>
        </Animated.View>

        <Animated.View style={[s.plate, plate]}>
          <Svg width={100} height={100} viewBox="0 0 100 100">
            <Defs>
              <LinearGradient id="lmPlate" x1="10" y1="6" x2="88" y2="96" gradientUnits="userSpaceOnUse">
                <Stop offset="0" stopColor="#E4DCFF" />
                <Stop offset="0.48" stopColor="#B9A8FF" />
                <Stop offset="1" stopColor="#7A62DA" />
              </LinearGradient>
            </Defs>
            <Path d="M26.237 89.387A46 46 0 1 1 73.763 89.387L62.5 63L62.5 50A12.5 12.5 0 0 0 37.5 50L37.5 63Z" fill="url(#lmPlate)" />
            <Path d="M28.619 83.806A40 40 0 1 1 71.381 83.806L70.744 82.315A38.4 38.4 0 1 0 29.256 82.315Z" fill="#EEE9FF" />
            <Circle cx={50} cy={50} r={12.5} fill="#2A2442" />
          </Svg>
          <Animated.View style={[s.wave, wave]} />
          <Animated.View style={[s.pin, pin]} />
        </Animated.View>

        <Animated.View style={[s.full, words]}>
          <Svg width={SCENE_W} height={SCENE_H} viewBox={`0 0 ${SCENE_W} ${SCENE_H}`}>
            <G transform={LAUNCH_WORDS_TRANSFORM}>
              {LAUNCH_WORDS.map((w, i) => <Path key={i} d={w.d} fill={w.fill} />)}
            </G>
          </Svg>
        </Animated.View>
      </View>
    </Animated.View>
  )
}

const s = StyleSheet.create({
  bg: { backgroundColor: LAUNCH_BG, zIndex: 10000, elevation: 10000 },
  scene: { position: 'absolute', width: SCENE_W, height: SCENE_H, overflow: 'visible' },
  full: { position: 'absolute', left: 0, top: 0, width: SCENE_W, height: SCENE_H, overflow: 'visible' },
  lanes: { position: 'absolute', left: 0, top: -200, width: SCENE_W, height: SCENE_H + 400 },
  trailer: { position: 'absolute', left: 0, top: 0, width: SCENE_W, height: 1310, overflow: 'visible' },
  plate: { position: 'absolute', left: 0, top: 0, width: 100, height: 100, overflow: 'visible' },
  wave: { position: 'absolute', borderColor: '#FFFFFF' },
  pin: { position: 'absolute', left: 40.4, top: 40.4, width: 19.2, height: 19.2, borderRadius: 9.6, backgroundColor: '#FFFFFF' },
})
