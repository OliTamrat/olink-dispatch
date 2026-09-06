import { colors } from '../constants/theme';
/**
 * SwipeableRow — gesture-first list row with revealable left/right actions.
 * Ported from monorepo packages/ui with inlined theme tokens.
 */
import { ReactNode } from 'react';
import { View, StyleSheet } from 'react-native';
import Text from './AppText';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  runOnJS,
  interpolate,
  Extrapolation,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';

export interface SwipeAction {
  icon: ReactNode;
  label: string;
  color: string;
  tint?: string;
  onTrigger: () => void;
}

interface SwipeableRowProps {
  children: ReactNode;
  left?: SwipeAction;
  right?: SwipeAction;
  threshold?: number;
  backgroundColor?: string;
  borderRadius?: number;
}

const ACTION_WIDTH = 92;
const SPRING = { damping: 15, stiffness: 150, mass: 1 };

export function SwipeableRow({
  children,
  left,
  right,
  threshold = 96,
  backgroundColor = 'transparent',
  borderRadius = 0,
}: SwipeableRowProps) {
  const translateX = useSharedValue(0);
  const armed = useSharedValue(0);

  function fireHaptic() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  }

  const pan = Gesture.Pan()
    .activeOffsetX([-12, 12])
    .failOffsetY([-14, 14])
    .onUpdate((e) => {
      let x = e.translationX;
      if (x > 0 && !left) x = 0;
      if (x < 0 && !right) x = 0;
      const cap = threshold * 1.8;
      if (x > cap) x = cap + (x - cap) * 0.2;
      if (x < -cap) x = -cap + (x + cap) * 0.2;
      translateX.value = x;

      const side = x >= threshold ? 1 : x <= -threshold ? -1 : 0;
      if (side !== 0 && armed.value !== side) {
        armed.value = side;
        runOnJS(fireHaptic)();
      } else if (side === 0 && armed.value !== 0) {
        armed.value = 0;
      }
    })
    .onEnd(() => {
      const x = translateX.value;
      if (x >= threshold && left) {
        runOnJS(left.onTrigger)();
      } else if (x <= -threshold && right) {
        runOnJS(right.onTrigger)();
      }
      armed.value = 0;
      translateX.value = withSpring(0, SPRING);
    });

  const rowStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  const leftPanelStyle = useAnimatedStyle(() => {
    const p = interpolate(translateX.value, [0, threshold], [0, 1], Extrapolation.CLAMP);
    return { opacity: p, transform: [{ scale: 0.7 + p * 0.3 }] };
  });
  const rightPanelStyle = useAnimatedStyle(() => {
    const p = interpolate(translateX.value, [0, -threshold], [0, 1], Extrapolation.CLAMP);
    return { opacity: p, transform: [{ scale: 0.7 + p * 0.3 }] };
  });

  return (
    <View style={[styles.container, { borderRadius, backgroundColor }]}>
      {left && (
        <View style={[styles.panel, styles.panelLeft, { backgroundColor: left.color, borderRadius }]}>
          <Animated.View style={[styles.panelInner, leftPanelStyle]}>
            {left.icon}
            <Text style={[styles.panelLabel, { color: left.tint ?? colors.white }]}>{left.label}</Text>
          </Animated.View>
        </View>
      )}
      {right && (
        <View style={[styles.panel, styles.panelRight, { backgroundColor: right.color, borderRadius }]}>
          <Animated.View style={[styles.panelInner, rightPanelStyle]}>
            {right.icon}
            <Text style={[styles.panelLabel, { color: right.tint ?? colors.white }]}>{right.label}</Text>
          </Animated.View>
        </View>
      )}
      <GestureDetector gesture={pan}>
        <Animated.View
          style={[{ backgroundColor }, rowStyle]}
          // Swipe gestures are invisible to screen readers — expose the same
          // actions through the accessibility actions menu.
          accessibilityActions={[
            ...(left ? [{ name: 'swipe-right', label: left.label }] : []),
            ...(right ? [{ name: 'swipe-left', label: right.label }] : []),
          ]}
          onAccessibilityAction={(e) => {
            if (e.nativeEvent.actionName === 'swipe-right') left?.onTrigger();
            if (e.nativeEvent.actionName === 'swipe-left') right?.onTrigger();
          }}
        >
          {children}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { overflow: 'hidden', position: 'relative' },
  panel: {
    ...StyleSheet.absoluteFill,
    width: ACTION_WIDTH,
    justifyContent: 'center',
  },
  panelLeft: { left: 0, right: undefined, alignItems: 'flex-start', paddingLeft: 20 },
  panelRight: { right: 0, left: undefined, alignItems: 'flex-end', paddingRight: 20 },
  panelInner: { alignItems: 'center', gap: 3 },
  panelLabel: { fontSize: 11, fontWeight: '700' },
});

export default SwipeableRow;
