import React, { useCallback, useEffect, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import type { Tabs } from 'expo-router';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Polygon, Stop } from 'react-native-svg';
import AppText from './AppText';
import { colors } from '../constants/theme';

type TabBarProps = Parameters<NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>>[0];

const BAR_HEIGHT = 72;
const BAR_MARGIN = 16;
// Small phones (iPhone SE, most Androids) give the five labels a little more room.
const BAR_MARGIN_NARROW = 10;
const PAD = 8;
const SLIT = 34;
// The same spring as the motion prototype: calm enough to read at a glance.
const SPRING = { stiffness: 170, damping: 21, mass: 1 };
// Screens without a tab, and the tab each one belongs to.
const PARENT_TAB: Record<string, string> = { 'find-loads': 'activity' };

type Box = { x: number; w: number };

/**
 * Spotlight tab bar (Dispatch app, redesign v5).
 *
 * A cone of lilac light falls from a slit in the bar's top edge onto the
 * active tab and glides to the next one on a spring.
 *
 * - The light is placed from each tab's measured box (onLayout), not from
 *   barWidth / tabs, so the bar's 8pt padding can't push it off the icon on
 *   the outer tabs.
 * - With Reduce Motion on there is no spring: the light jumps to the new tab
 *   with a short fade.
 * - Labels are 13pt (the apps' smallest size), on one baseline; on a small
 *   phone the bar sits closer to the edges so "Command" fits whole.
 * - A screen that has no tab of its own (Find loads) lights the tab it was
 *   opened from, so the light never points at the wrong place.
 *
 * Needs only react-native-reanimated and react-native-svg, which the app
 * already ships, so it goes out as an over-the-air update.
 */
export default function SpotlightTabBar({ state, descriptors, navigation, insets }: TabBarProps) {
  const reduceMotion = useReducedMotion();
  const { width } = useWindowDimensions();
  const margin = width < 370 ? BAR_MARGIN_NARROW - 4 : width < 400 ? BAR_MARGIN_NARROW : BAR_MARGIN;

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
  const current = state.routes[state.index];
  const activeName = current ? PARENT_TAB[current.name] ?? current.name : undefined;
  const activeIndex = Math.max(0, routes.findIndex((r) => r.name === activeName));

  const [boxes, setBoxes] = useState<Record<number, Box>>({});
  const onTabLayout = useCallback((i: number, e: LayoutChangeEvent) => {
    const { x, width } = e.nativeEvent.layout;
    setBoxes((prev) => (prev[i]?.x === x && prev[i]?.w === width ? prev : { ...prev, [i]: { x, w: width } }));
  }, []);

  const target = boxes[activeIndex];
  const cx = useSharedValue(-1);
  const coneW = useSharedValue(0);
  const opacity = useSharedValue(0);

  useEffect(() => {
    if (!target) return;
    const to = target.x + target.w / 2;
    coneW.value = target.w;
    if (cx.value < 0) {
      // First placement: no travel, just appear where it belongs.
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

  const coneStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    width: coneW.value,
    // The clip layer starts PAD to the left of the tabs row.
    transform: [{ translateX: cx.value - coneW.value / 2 + PAD }],
  }));
  const slitStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateX: cx.value - SLIT / 2 }],
  }));

  if (keyboardUp) return null;

  return (
    <View style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 12) }]}>
      <View style={[styles.bar, { marginHorizontal: margin }]}>
        <View style={styles.row}>
          <View style={styles.clip} pointerEvents="none">
            <Animated.View style={[styles.cone, coneStyle]}>
              <Svg width="100%" height="100%" viewBox="0 0 100 70" preserveAspectRatio="none">
                <Defs>
                  <LinearGradient id="spot" x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0" stopColor={colors.accent} stopOpacity={0.34} />
                    <Stop offset="0.8" stopColor={colors.accent} stopOpacity={0} />
                  </LinearGradient>
                </Defs>
                <Polygon points="38,0 62,0 96,70 4,70" fill="url(#spot)" />
              </Svg>
            </Animated.View>
          </View>
          <Animated.View style={[styles.slit, slitStyle]} pointerEvents="none" />

          {routes.map((route, i) => {
            const { options } = descriptors[route.key];
            const focused = route.name === activeName;
            const color = focused ? colors.accent : colors.textTertiary;
            const label = typeof options.title === 'string' ? options.title : route.name;
            const badge = options.tabBarBadge;

            const onPress = () => {
              const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              // From a screen without a tab, its own tab still takes you back there.
              if (route.key !== current?.key && !event.defaultPrevented) navigation.navigate(route.name, route.params);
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
                accessibilityLabel={
                  options.tabBarAccessibilityLabel ?? (badge != null ? `${label}, ${badge}` : label)
                }
                testID={options.tabBarButtonTestID}
              >
                <View style={styles.icon}>
                  {options.tabBarIcon?.({ focused, color, size: 24 })}
                  {badge != null && (
                    <View style={styles.badge}>
                      <AppText style={styles.badgeText} numberOfLines={1}>{String(badge)}</AppText>
                    </View>
                  )}
                </View>
                <AppText style={[styles.label, { color }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>{label}</AppText>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { backgroundColor: colors.bg, paddingTop: 6 },
  bar: {
    height: BAR_HEIGHT,
    marginHorizontal: BAR_MARGIN,
    paddingHorizontal: PAD,
    borderRadius: 28,
    backgroundColor: colors.tabSurface,
    borderWidth: 1,
    borderColor: colors.line2,
    shadowColor: colors.black,
    shadowOpacity: 0.45,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 12 },
    elevation: 12,
  },
  // Tabs and light share this box, so a tab's measured x is the light's x.
  row: { flex: 1, flexDirection: 'row' },
  // Keeps the cone inside the rounded bar on the outer tabs.
  clip: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: -PAD,
    right: -PAD,
    borderRadius: 27,
    overflow: 'hidden',
  },
  cone: { position: 'absolute', top: 0, bottom: 0, left: 0 },
  slit: {
    position: 'absolute',
    top: -1,
    left: 0,
    width: SLIT,
    height: 2,
    borderRadius: 2,
    backgroundColor: colors.slit,
    shadowColor: colors.accent,
    shadowOpacity: 0.9,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 },
    elevation: 6,
  },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 56 },
  icon: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 13, lineHeight: 16, fontWeight: '600', letterSpacing: 0 },
  badge: {
    position: 'absolute',
    top: -6,
    right: -12,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: 10,
    backgroundColor: colors.warning,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: colors.bg, fontSize: 13, lineHeight: 16, fontWeight: '700' },
});
