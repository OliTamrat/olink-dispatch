/**
 * SwipeableRow — gesture-first list row with revealable left/right actions.
 *
 * Drag the row horizontally to reveal a colored action panel behind it. Pull
 * past the trigger threshold and release to fire the action (with a haptic
 * pulse); release short and the row springs back to rest.
 *
 * Built on Reanimated v3 + Gesture Handler v2 (Gesture.Pan). The pan is biased
 * toward horizontal movement and activates only after a small X displacement,
 * so it composes cleanly inside a vertical ScrollView without hijacking scroll.
 *
 * Both actions are optional — pass only `right` for a one-directional row.
 */

import { ReactNode } from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  runOnJS,
  interpolate,
  Extrapolation,
} from 'react-native-reanimated'
import * as Haptics from 'expo-haptics'
import { typography, spacing, animation } from './theme'

/** A single revealable action (one side of the row). */
export interface SwipeAction {
  /** Icon element to render in the action panel (e.g. a lucide icon). */
  icon: ReactNode
  /** Short label under the icon. */
  label: string
  /** Background color of the revealed panel. */
  color: string
  /** Foreground (icon/label) color. Defaults to white. */
  tint?: string
  /** Fired once when the row is released past the trigger threshold. */
  onTrigger: () => void
}

interface SwipeableRowProps {
  children: ReactNode
  /** Action revealed when swiping the row to the RIGHT (panel sits on the left). */
  left?: SwipeAction
  /** Action revealed when swiping the row to the LEFT (panel sits on the right). */
  right?: SwipeAction
  /** Distance (px) the row must travel before an action arms. Default 96. */
  threshold?: number
  /** Background behind the row while it slides (matches the card/list bg). */
  backgroundColor?: string
  /** Optional border radius so revealed panels follow a rounded card. */
  borderRadius?: number
}

const ACTION_WIDTH = 92

export function SwipeableRow({
  children,
  left,
  right,
  threshold = 96,
  backgroundColor = 'transparent',
  borderRadius = 0,
}: SwipeableRowProps) {
  const translateX = useSharedValue(0)
  const armed = useSharedValue(0) // -1 left, 0 none, 1 right — guards single haptic

  function fireHaptic() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
  }

  const pan = Gesture.Pan()
    .activeOffsetX([-12, 12]) // ignore until clearly horizontal — lets ScrollView win vertically
    .failOffsetY([-14, 14])
    .onUpdate((e) => {
      // Clamp to the side that actually has an action.
      let x = e.translationX
      if (x > 0 && !left) x = 0
      if (x < 0 && !right) x = 0
      // Rubber-band past 1.5x threshold so the pull feels bounded.
      const cap = threshold * 1.8
      if (x > cap) x = cap + (x - cap) * 0.2
      if (x < -cap) x = -cap + (x + cap) * 0.2
      translateX.value = x

      // Edge-triggered haptic the moment we cross the arm threshold.
      const side = x >= threshold ? 1 : x <= -threshold ? -1 : 0
      if (side !== 0 && armed.value !== side) {
        armed.value = side
        runOnJS(fireHaptic)()
      } else if (side === 0 && armed.value !== 0) {
        armed.value = 0
      }
    })
    .onEnd(() => {
      const x = translateX.value
      if (x >= threshold && left) {
        runOnJS(left.onTrigger)()
      } else if (x <= -threshold && right) {
        runOnJS(right.onTrigger)()
      }
      armed.value = 0
      translateX.value = withSpring(0, animation.spring)
    })

  const rowStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }))

  // Each panel fades/scales its icon in as the row uncovers it.
  const leftPanelStyle = useAnimatedStyle(() => {
    const p = interpolate(translateX.value, [0, threshold], [0, 1], Extrapolation.CLAMP)
    return { opacity: p, transform: [{ scale: 0.7 + p * 0.3 }] }
  })
  const rightPanelStyle = useAnimatedStyle(() => {
    const p = interpolate(translateX.value, [0, -threshold], [0, 1], Extrapolation.CLAMP)
    return { opacity: p, transform: [{ scale: 0.7 + p * 0.3 }] }
  })

  return (
    <View style={[styles.container, { borderRadius, backgroundColor }]}>
      {/* Left action panel (revealed on right-swipe) */}
      {left && (
        <View style={[styles.panel, styles.panelLeft, { backgroundColor: left.color, borderRadius }]}>
          <Animated.View style={[styles.panelInner, leftPanelStyle]}>
            {left.icon}
            <Text style={[styles.panelLabel, { color: left.tint ?? '#fff' }]}>{left.label}</Text>
          </Animated.View>
        </View>
      )}

      {/* Right action panel (revealed on left-swipe) */}
      {right && (
        <View style={[styles.panel, styles.panelRight, { backgroundColor: right.color, borderRadius }]}>
          <Animated.View style={[styles.panelInner, rightPanelStyle]}>
            {right.icon}
            <Text style={[styles.panelLabel, { color: right.tint ?? '#fff' }]}>{right.label}</Text>
          </Animated.View>
        </View>
      )}

      {/* The draggable foreground row */}
      <GestureDetector gesture={pan}>
        <Animated.View style={[{ backgroundColor }, rowStyle]}>{children}</Animated.View>
      </GestureDetector>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    position: 'relative',
  },
  panel: {
    ...StyleSheet.absoluteFillObject,
    width: ACTION_WIDTH,
    justifyContent: 'center',
  },
  panelLeft: {
    left: 0,
    right: undefined,
    alignItems: 'flex-start',
    paddingLeft: spacing.xl,
  },
  panelRight: {
    right: 0,
    left: undefined,
    alignItems: 'flex-end',
    paddingRight: spacing.xl,
  },
  panelInner: {
    alignItems: 'center',
    gap: 3,
  },
  panelLabel: {
    ...typography.caption2,
    fontWeight: '700',
  },
})
