import { colors } from '../constants/theme';
import React from 'react';
import { View, StyleSheet } from 'react-native';
import Text from './AppText';

const STATUS_SCHEME: Record<string, { bg: string; text: string }> = {
  available: { bg: 'rgba(16,185,129,0.12)', text: colors.success },
  on_load: { bg: 'rgba(59,130,246,0.12)', text: colors.info },
  off_duty: { bg: 'rgba(113,113,122,0.12)', text: colors.textMuted },
  dispatched: { bg: 'rgba(59,130,246,0.12)', text: colors.info },
  at_pickup: { bg: 'rgba(245,158,11,0.12)', text: colors.warning },
  picked_up: { bg: 'rgba(245,158,11,0.12)', text: colors.warning },
  in_transit: { bg: 'rgba(59,130,246,0.12)', text: colors.info },
  at_delivery: { bg: 'rgba(245,158,11,0.12)', text: colors.warning },
  delivered: { bg: 'rgba(16,185,129,0.12)', text: colors.success },
  booked: { bg: 'rgba(124,58,237,0.12)', text: colors.brandLight },
  offered: { bg: 'rgba(113,113,122,0.12)', text: colors.textMuted },
  awaiting_approval: { bg: 'rgba(245,158,11,0.12)', text: colors.warning },
  auto_replied: { bg: 'rgba(16,185,129,0.12)', text: colors.success },
  escalated: { bg: 'rgba(239,68,68,0.12)', text: colors.error },
  draft: { bg: 'rgba(113,113,122,0.12)', text: colors.textMuted },
  finalized: { bg: 'rgba(16,185,129,0.12)', text: colors.success },
};

export default function StatusBadge({ status }: { status: string }) {
  const scheme = STATUS_SCHEME[status] || { bg: 'rgba(113,113,122,0.12)', text: colors.textMuted };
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
