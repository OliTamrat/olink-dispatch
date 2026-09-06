import { colors } from '../constants/theme';
import React from 'react';
import { View, StyleSheet, Pressable } from 'react-native';
import Text from './AppText';
import { Check, X, MessageSquare, Clock } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import type { ApprovalItem } from '../types';

interface ApprovalCardProps {
  item: ApprovalItem;
  onApprove: () => void;
  onReject: () => void;
  onPress?: () => void;
}

function ApprovalCardInner({ item, onApprove, onReject, onPress }: ApprovalCardProps) {
  const timeAgo = (iso: string) => {
    const diff = Date.now() - new Date(iso).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 60) return `${mins}m`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h`;
    return `${Math.floor(hrs / 24)}d`;
  };

  const intentColor: Record<string, string> = {
    load_offer: colors.brand,
    rate_confirmation: colors.success,
    info_request: colors.info,
    check_call: colors.warning,
    document_request: colors.warning,
  };
  const color = intentColor[item.intent] || colors.brand;

  return (
    <Pressable
      style={({ pressed }) => [s.card, pressed && onPress && { opacity: 0.9 }]}
      onPress={onPress}
    >
      {/* Header */}
      <View style={s.header}>
        <View style={[s.intentBadge, { backgroundColor: `${color}20` }]}>
          <View style={[s.intentDot, { backgroundColor: color }]} />
          <Text style={[s.intentText, { color }]}>
            {item.intent?.replace(/_/g, ' ') || 'review'}
          </Text>
        </View>
        <View style={s.timeWrap}>
          <Clock size={10} color={colors.textTertiary} />
          <Text style={s.time}>{timeAgo(item.created_at)}</Text>
        </View>
      </View>

      {/* Content */}
      <Text style={s.subject} numberOfLines={1}>{item.subject}</Text>
      <Text style={s.broker}>{item.broker_email}</Text>

      {item.action_summary ? (
        <Text style={s.summary} numberOfLines={2}>{item.action_summary}</Text>
      ) : null}

      {/* Draft preview */}
      {item.draft_reply ? (
        <View style={s.draftWrap}>
          <MessageSquare size={12} color={colors.textTertiary} />
          <Text style={s.draftText} numberOfLines={2}>{item.draft_reply}</Text>
        </View>
      ) : null}

      {/* Actions */}
      <View style={s.actions}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Reject reply to ${item.subject}`}
          style={({ pressed }) => [s.rejectBtn, pressed && { opacity: 0.7 }]}
          onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onReject(); }}
        >
          <X size={15} color={colors.error} />
          <Text style={s.rejectText}>Reject</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Approve and send reply to ${item.subject}`}
          style={({ pressed }) => [s.approveBtn, pressed && { opacity: 0.85 }]}
          onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy); onApprove(); }}
        >
          <Check size={15} color={colors.white} />
          <Text style={s.approveText}>Approve & Send</Text>
        </Pressable>
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: 16,
    padding: 16,
    borderWidth: 0.5,
    borderColor: colors.border,
    marginBottom: 12,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  intentBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  intentDot: { width: 6, height: 6, borderRadius: 3 },
  intentText: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  timeWrap: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  time: { fontSize: 11, color: colors.textTertiary, fontWeight: '600' },
  subject: { fontSize: 16, fontWeight: '700', color: colors.textPrimary, marginBottom: 2, letterSpacing: -0.2 },
  broker: { fontSize: 13, color: colors.textSecondary, marginBottom: 8 },
  summary: { fontSize: 13, color: colors.textMuted, marginBottom: 8, lineHeight: 18 },
  draftWrap: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: colors.bg,
    padding: 10,
    borderRadius: 10,
    marginBottom: 12,
  },
  draftText: { fontSize: 12, color: colors.textTertiary, flex: 1, lineHeight: 17 },
  actions: { flexDirection: 'row', gap: 8 },
  rejectBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 44,
    borderRadius: 12,
    borderWidth: 0.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  rejectText: { fontSize: 14, fontWeight: '700', color: colors.error },
  approveBtn: {
    flex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 44,
    borderRadius: 12,
    backgroundColor: colors.brand,
  },
  approveText: { fontSize: 14, fontWeight: '700', color: colors.white },
});

export default React.memo(ApprovalCardInner);
