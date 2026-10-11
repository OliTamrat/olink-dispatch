/**
 * Slide to confirm — the driver's way to change a load's status from Home.
 *
 * A tap is too easy to make by accident in a moving cab or a pocket; a slide
 * across most of the bar is not. The thumb springs back unless it is released
 * past the threshold. Screen readers get an "activate" action, and the same
 * status change stays available as a button on the load detail screen, so the
 * slide is a shortcut and never the only way (ADR-0020 rule 4).
 */
import React, { useCallback, useState } from 'react';
import { View, StyleSheet, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useSharedValue, useAnimatedStyle, withSpring, withTiming, runOnJS, interpolate, Extrapolation } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { ChevronsRight } from 'lucide-react-native';

import Text from './AppText';
import { colors, textSize, leading, touch } from '../lib/theme';

const THUMB = touch.cab - 8;
const PAD = 4;
/** Fraction of the track the thumb must cross to count. */
export const CONFIRM_AT = 0.85;

export default function SlideToConfirm({ label, onConfirm, disabled, style }: {
  label: string; onConfirm: () => void; disabled?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const [width, setWidth] = useState(0);
  const x = useSharedValue(0);
  const max = Math.max(0, width - THUMB - PAD * 2);

  const confirm = useCallback(() => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onConfirm();
  }, [onConfirm]);

  const pan = Gesture.Pan()
    .enabled(!disabled && max > 0)
    .activeOffsetX([-8, 8])
    .onUpdate((e) => { x.value = Math.min(max, Math.max(0, e.translationX)); })
    .onEnd(() => {
      if (x.value >= max * CONFIRM_AT) {
        x.value = withTiming(max, { duration: 80 });
        runOnJS(confirm)();
        // Return to the start so the bar is ready for the next status.
        x.value = withTiming(0, { duration: 350 });
      } else {
        x.value = withSpring(0, { damping: 18, stiffness: 220 });
      }
    });

  const thumbStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const fillStyle = useAnimatedStyle(() => ({ width: x.value + THUMB + PAD }));
  const labelStyle = useAnimatedStyle(() => ({
    opacity: interpolate(x.value, [0, Math.max(1, max * 0.6)], [1, 0], Extrapolation.CLAMP),
  }));

  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === 'activate' && !disabled) confirm(); }}
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      style={[s.track, disabled && { opacity: 0.5 }, style]}
    >
      <Animated.View style={[s.fill, fillStyle]} />
      <Animated.View style={[s.labelWrap, labelStyle]} pointerEvents="none">
        <Text style={s.label} numberOfLines={2}>{label}</Text>
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View style={[s.thumb, thumbStyle]} hitSlop={8}>
          <ChevronsRight size={24} color={colors.accentInk} strokeWidth={2.5} />
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const s = StyleSheet.create({
  track: {
    height: touch.cab, borderRadius: touch.cab / 2, justifyContent: 'center',
    backgroundColor: colors.accentSoft, borderWidth: 1, borderColor: colors.accentLine, overflow: 'hidden',
  },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: touch.cab / 2, backgroundColor: colors.accentSoft },
  labelWrap: { position: 'absolute', left: THUMB + PAD * 2 + 4, right: 16, alignItems: 'center' },
  // Two lines rather than an ellipsis: a cut-off Spanish label is a label nobody can read.
  label: { fontSize: textSize.button, lineHeight: leading.button, fontWeight: '700', color: colors.accent, textAlign: 'center' },
  thumb: {
    position: 'absolute', left: PAD, width: THUMB, height: THUMB, borderRadius: THUMB / 2,
    backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center',
  },
});
