import React, { useCallback, useEffect, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import type { Tabs } from 'expo-router';
import Animated, {
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import AppText from './AppText';
import { colors } from '../lib/theme';

type TabBarProps = Parameters<NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>>[0];

const AnimatedPath = Animated.createAnimatedComponent(Path);

const BAR_HEIGHT = 72;
const BAR_MARGIN = 16;
const PAD = 8;
const ORB = 48;
// Room above the bar for the raised circle and the dip's top.
const HEADROOM = 31;
const CORNER = 26;
// Softer than Spotlight on purpose: this one should feel like liquid.
const SPRING = { stiffness: 150, damping: 17, mass: 1 };

type Box = { x: number; w: number };

/**
 * Liquid Notch tab bar (Driver app, redesign v5).
 *
 * The active icon rises into a circle and the bar's top edge dips around it.
 * One shared value drives the circle and the dip together.
 *
 * - Placed from each tab's measured box (onLayout), not barWidth / tabs.
 * - The circle sits inside the dip with a gap, so the edge line never breaks.
 *   The edge is the lower of the rounded corner and a smooth dip, sampled, so
 *   on the outer tabs the dip runs into the corner instead of folding back.
 * - The active tab keeps its icon box (faded), so every label stays on one
 *   baseline.
 * - Reduce Motion: no spring, the circle jumps with a short fade.
 *
 * Needs only react-native-reanimated and react-native-svg, which the app
 * already ships, so it goes out as an over-the-air update.
 */
export default function LiquidNotchTabBar({ state, descriptors, navigation, insets }: TabBarProps) {
  const reduceMotion = useReducedMotion();

  // Android lifts the window over the keyboard, which would float the bar on
  // top of it while typing; hide it until the keyboard goes away.
  const [keyboardUp, setKeyboardUp] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardUp(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardUp(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  const routes = state.routes.filter((route) => {
    const item = StyleSheet.flatten(descriptors[route.key]?.options.tabBarItemStyle);
    return item?.display !== 'none';
  });
  const activeKey = state.routes[state.index]?.key;
  const activeIndex = Math.max(0, routes.findIndex((r) => r.key === activeKey));

  const [width, setWidth] = useState(0);
  const [boxes, setBoxes] = useState<Record<number, Box>>({});
  const onTabLayout = useCallback((i: number, e: LayoutChangeEvent) => {
    const { x, width: w } = e.nativeEvent.layout;
    setBoxes((prev) => (prev[i]?.x === x && prev[i]?.w === w ? prev : { ...prev, [i]: { x, w } }));
  }, []);

  const target = boxes[activeIndex];
  const cx = useSharedValue(-1);
  const goal = useSharedValue(0);
  const tabW = useSharedValue(1);
  const barW = useSharedValue(0);
  const opacity = useSharedValue(0);

  useEffect(() => {
    barW.value = width;
  }, [width]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!target) return;
    const to = target.x + target.w / 2;
    goal.value = to;
    tabW.value = Math.max(target.w, 1);
    if (cx.value < 0) {
      cx.value = to;
      opacity.value = withTiming(1, { duration: 160 });
    } else if (reduceMotion) {
      cx.value = to;
      opacity.value = withSequence(withTiming(0, { duration: 0 }), withTiming(1, { duration: 160 }));
    } else {
      cx.value = withSpring(to, SPRING);
      opacity.value = 1;
    }
  }, [target?.x, target?.w, reduceMotion]); // eslint-disable-line react-hooks/exhaustive-deps

  const surfaceProps = useAnimatedProps(() => {
    const W = barW.value;
    if (W <= 0) return { d: '' };
    const ox = 1;
    const top = HEADROOM;
    const bottom = top + BAR_HEIGHT;
    const r = CORNER;
    const right = W + ox;
    const c = (cx.value < 0 ? goal.value : cx.value) + ox;
    const stretch = Math.min(Math.abs(goal.value - cx.value) / tabW.value, 1);
    const half = 56 + stretch * 24;
    const dip = 34 - stretch * 8;
    const edge = (x: number) => {
      'worklet';
      let y = top;
      if (x < ox + r) y = top + r - Math.sqrt(Math.max(0, r * r - (ox + r - x) * (ox + r - x)));
      else if (x > right - r) y = top + r - Math.sqrt(Math.max(0, r * r - (x - (right - r)) * (x - (right - r))));
      const u = Math.abs(x - c);
      if (u < half) y = Math.max(y, top + (dip * (1 + Math.cos((Math.PI * u) / half))) / 2);
      return y;
    };
    let d = `M ${ox} ${edge(ox).toFixed(2)}`;
    for (let x = ox + 2; x < right; x += 2) d += ` L ${x.toFixed(1)} ${edge(x).toFixed(2)}`;
    d += ` L ${right} ${edge(right).toFixed(2)}`;
    d += ` L ${right} ${bottom - r} Q ${right} ${bottom} ${right - r} ${bottom}`;
    d += ` L ${ox + r} ${bottom} Q ${ox} ${bottom} ${ox} ${bottom - r} Z`;
    return { d };
  });

  const orbStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateX: cx.value - ORB / 2 }],
  }));

  const activeRoute = routes[activeIndex];
  const activeIcon = activeRoute
    ? descriptors[activeRoute.key].options.tabBarIcon?.({ focused: true, color: colors.accent, size: 24 })
    : null;

  if (keyboardUp) return null;

  return (
    <View style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 12) }]}>
      <View style={styles.bar} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {width > 0 && (
          <View style={styles.surfaceShadow} pointerEvents="none">
            <Svg width={width + 2} height={BAR_HEIGHT + HEADROOM + 1}>
              <AnimatedPath animatedProps={surfaceProps} fill={colors.notchSurface} stroke={colors.line2} strokeWidth={1} />
            </Svg>
          </View>
        )}
        <Animated.View style={[styles.orb, orbStyle]} pointerEvents="none">
          {activeIcon}
        </Animated.View>
        <View style={styles.row}>
          {routes.map((route, i) => {
            const { options } = descriptors[route.key];
            const focused = route.key === activeKey;
            const color = focused ? colors.accent : colors.textTertiary;
            const label = typeof options.title === 'string' ? options.title : route.name;

            const onPress = () => {
              const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params);
            };
            const onLongPress = () => navigation.emit({ type: 'tabLongPress', target: route.key });

            return (
              <Pressable
                key={route.key}
                onLayout={(e) => onTabLayout(i, e)}
                onPress={onPress}
                onLongPress={onLongPress}
                style={styles.tab}
                accessibilityRole="tab"
                accessibilityState={{ selected: focused }}
                accessibilityLabel={options.tabBarAccessibilityLabel ?? label}
                testID={options.tabBarButtonTestID}
              >
                {/* The active icon lives in the circle; its box stays so labels keep one baseline. */}
                <View style={[styles.icon, { opacity: focused ? 0 : 1 }]}>
                  {options.tabBarIcon?.({ focused, color, size: 24 })}
                </View>
                <AppText style={[styles.label, { color }]} numberOfLines={1}>{label}</AppText>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { backgroundColor: colors.bg, paddingTop: HEADROOM - 1 },
  bar: { height: BAR_HEIGHT, marginHorizontal: BAR_MARGIN },
  // The bar is drawn, not a bordered View, so its top edge can dip unbroken.
  surfaceShadow: {
    position: 'absolute',
    left: -1,
    top: -HEADROOM,
    shadowColor: colors.black,
    shadowOpacity: 0.55,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 12 },
  },
  orb: {
    position: 'absolute',
    top: -24,
    left: 0,
    width: ORB,
    height: ORB,
    borderRadius: ORB / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.orb,
    borderWidth: 1,
    borderColor: colors.accentLine,
    shadowColor: colors.accent,
    shadowOpacity: 0.45,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
    zIndex: 2,
  },
  // Tabs measure against this row; it starts at the bar's left edge.
  row: { flex: 1, flexDirection: 'row', paddingHorizontal: PAD },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 4, paddingBottom: 13, minHeight: 56 },
  icon: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 12.5, lineHeight: 15, fontWeight: '600', letterSpacing: 0.1 },
});
