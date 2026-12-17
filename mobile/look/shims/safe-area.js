// Web stand-in for react-native-safe-area-context: the insets of the phone being
// imitated (window.__LOOK.insets, set by the screen check) instead of the
// browser's, which are always zero.
import React from 'react';
import { View } from 'react-native';
import * as Real from 'react-native-safe-area-context';

export * from 'react-native-safe-area-context';

const look = () => (typeof window !== 'undefined' && window.__LOOK) || { insets: { top: 0, bottom: 0, left: 0, right: 0 } };
const frame = () => ({ x: 0, y: 0, width: window.innerWidth, height: window.innerHeight });
export const initialWindowMetrics = { insets: look().insets, frame: frame() };

export function SafeAreaProvider({ children, style }) {
  return (
    <Real.SafeAreaInsetsContext.Provider value={look().insets}>
      <Real.SafeAreaFrameContext.Provider value={frame()}>
        <View style={[{ flex: 1 }, style]}>{children}</View>
      </Real.SafeAreaFrameContext.Provider>
    </Real.SafeAreaInsetsContext.Provider>
  );
}
export function useSafeAreaInsets() { return look().insets; }
export function useSafeAreaFrame() { return frame(); }
export function SafeAreaView({ edges, style, children, ...rest }) {
  const i = look().insets;
  const on = (e) => !edges || (Array.isArray(edges) ? edges.includes(e) : edges[e]);
  return (
    <View {...rest} style={[{ paddingTop: on('top') ? i.top : 0, paddingBottom: on('bottom') ? i.bottom : 0, paddingLeft: on('left') ? i.left : 0, paddingRight: on('right') ? i.right : 0 }, style]}>
      {children}
    </View>
  );
}
