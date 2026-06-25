import React from 'react';
import { View, Text, StyleSheet } from 'react-native';

const STATUS_SCHEME: Record<string, { bg: string; text: string }> = {
  available: { bg: 'rgba(16,185,129,0.12)', text: '#10B981' },
  on_load: { bg: 'rgba(59,130,246,0.12)', text: '#3B82F6' },
  off_duty: { bg: 'rgba(113,113,122,0.12)', text: '#71717A' },
  dispatched: { bg: 'rgba(59,130,246,0.12)', text: '#3B82F6' },
  at_pickup: { bg: 'rgba(245,158,11,0.12)', text: '#F59E0B' },
  picked_up: { bg: 'rgba(245,158,11,0.12)', text: '#F59E0B' },
  in_transit: { bg: 'rgba(59,130,246,0.12)', text: '#3B82F6' },
  at_delivery: { bg: 'rgba(245,158,11,0.12)', text: '#F59E0B' },
  delivered: { bg: 'rgba(16,185,129,0.12)', text: '#10B981' },
  booked: { bg: 'rgba(124,58,237,0.12)', text: '#a78bfa' },
  offered: { bg: 'rgba(113,113,122,0.12)', text: '#71717A' },
  awaiting_approval: { bg: 'rgba(245,158,11,0.12)', text: '#F59E0B' },
  auto_replied: { bg: 'rgba(16,185,129,0.12)', text: '#10B981' },
  escalated: { bg: 'rgba(239,68,68,0.12)', text: '#EF4444' },
  draft: { bg: 'rgba(113,113,122,0.12)', text: '#71717A' },
  finalized: { bg: 'rgba(16,185,129,0.12)', text: '#10B981' },
};

export default function StatusBadge({ status }: { status: string }) {
  const scheme = STATUS_SCHEME[status] || { bg: 'rgba(113,113,122,0.12)', text: '#71717A' };
  return (
    <View style={[s.badge, { backgroundColor: scheme.bg }]}>
      <View style={[s.dot, { backgroundColor: scheme.text }]} />
      <Text style={[s.text, { color: scheme.text }]}>
        {status.replace(/_/g, ' ')}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    alignSelf: 'flex-start',
  },
  dot: { width: 5, height: 5, borderRadius: 2.5 },
  text: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
});
