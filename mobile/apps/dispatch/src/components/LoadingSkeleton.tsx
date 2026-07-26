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

export function KPISkeletonRow() {
  return (
    <View style={s.kpiRow}>
      <View style={s.kpiCard}><Shimmer width={38} height={38} /><Shimmer width={60} height={28} style={{ marginTop: 10 }} /><Shimmer width={80} height={14} style={{ marginTop: 6 }} /></View>
      <View style={s.kpiCard}><Shimmer width={38} height={38} /><Shimmer width={60} height={28} style={{ marginTop: 10 }} /><Shimmer width={80} height={14} style={{ marginTop: 6 }} /></View>
    </View>
  );
}

export function CardSkeleton() {
  return (
    <View style={s.card}>
      <Shimmer width="60%" height={16} />
      <Shimmer width="90%" height={14} style={{ marginTop: 10 }} />
      <Shimmer width="40%" height={14} style={{ marginTop: 6 }} />
    </View>
  );
}

export function ListSkeleton({ count = 3 }: { count?: number }) {
  return (
    <View style={s.list}>
      {Array.from({ length: count }).map((_, i) => (
        <CardSkeleton key={i} />
      ))}
    </View>
  );
}

export function MapSkeleton({ height = 220 }: { height?: number }) {
  return <Shimmer width="100%" height={height} radius={20} />;
}

const s = StyleSheet.create({
  kpiRow: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  kpiCard: { flex: 1, backgroundColor: colors.card, borderRadius: 16, padding: 16, borderWidth: 0.5, borderColor: colors.border },
  card: { backgroundColor: colors.card, borderRadius: 16, padding: 16, borderWidth: 0.5, borderColor: colors.border, marginBottom: 12 },
  list: { gap: 0 },
});
