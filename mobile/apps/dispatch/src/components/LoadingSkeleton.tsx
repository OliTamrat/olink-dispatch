import { colors } from '../constants/theme';
import React, { useEffect, useRef } from 'react';
import { View, StyleSheet, Animated } from 'react-native';

function Shimmer({ width, height, radius = 12, style }: { width: number | string; height: number; radius?: number; style?: object }) {
  const opacity = useRef(new Animated.Value(0.3)).current;

  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.7, duration: 800, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.3, duration: 800, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, []);

  return (
    <Animated.View style={[{ width: width as number, height, borderRadius: radius, backgroundColor: colors.border, opacity }, style]} />
  );
}

/** Placeholder for a StatRow: three serif numbers and their labels. */
export function KPISkeletonRow() {
  return (
    <View style={s.kpiRow}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={{ flex: 1, gap: 8 }}><Shimmer width={56} height={28} radius={8} /><Shimmer width={72} height={12} radius={6} /></View>
      ))}
    </View>
  );
}

function RowSkeleton() {
  return (
    <View style={s.row}>
      <Shimmer width="55%" height={14} radius={6} />
      <Shimmer width="80%" height={12} radius={6} style={{ marginTop: 9 }} />
    </View>
  );
}

/** Placeholder for a Panel of rows. */
export function ListSkeleton({ count = 3 }: { count?: number }) {
  return (
    <View style={s.panel}>
      {Array.from({ length: count }).map((_, i) => (
        <View key={i} style={i > 0 ? s.divider : undefined}><RowSkeleton /></View>
      ))}
    </View>
  );
}

export function MapSkeleton({ height = 220 }: { height?: number }) {
  return <Shimmer width="100%" height={height} radius={20} />;
}

const s = StyleSheet.create({
  kpiRow: { flexDirection: 'row', gap: 8, marginBottom: 22 },
  panel: { backgroundColor: colors.cardFace, borderRadius: 16, borderWidth: 1, borderColor: colors.cardEdge, overflow: 'hidden' },
  row: { paddingHorizontal: 16, paddingVertical: 15 },
  divider: { borderTopWidth: 1, borderTopColor: colors.border },
});
