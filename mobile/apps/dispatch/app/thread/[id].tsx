import { colors } from '../../src/constants/theme';
import React, { useEffect, useState } from 'react';
import { View, StyleSheet, ScrollView, Pressable, ActivityIndicator } from 'react-native';
import Text from '../../src/components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, Mail, Send, Clock } from 'lucide-react-native';
import StatusBadge from '../../src/components/StatusBadge';
import { getThreadDetail } from '../../src/services/operator';

interface ThreadDetail {
  id: string;
  broker_email: string;
  subject: string;
  intent: string;
  status: string;
  confidence: number | null;
  created_at: string | null;
  messages: { id: string; direction: string; from_addr: string; body_text: string; sent_at: string | null }[];
  draft_reply: string | null;
  action_summary: string | null;
}

export default function ThreadDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [thread, setThread] = useState<ThreadDetail | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    getThreadDetail(id).then(setThread).catch(() => {}).finally(() => setLoading(false));
  }, [id]);

  const formatTime = (iso: string | null) => {
    if (!iso) return '';
    const d = new Date(iso);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  };

  if (loading) return <View style={[s.root, { paddingTop: insets.top }]}><ActivityIndicator color={colors.brandLight} size="large" style={{ marginTop: 100 }} /></View>;
  if (!thread) return <View style={[s.root, { paddingTop: insets.top }]}><Text style={s.errorText}>Thread not found</Text></View>;

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} hitSlop={12}><ArrowLeft size={24} color={colors.textPrimary} /></Pressable>
        <Text style={s.headerTitle} numberOfLines={1}>Thread</Text>
        <StatusBadge status={thread.status} />
      </View>

      <ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
        {/* Subject + meta */}
        <Text style={s.subject}>{thread.subject}</Text>
        <View style={s.metaRow}>
          <Text style={s.broker}>{thread.broker_email}</Text>
          <View style={s.intentChip}><Text style={s.intentText}>{thread.intent?.replace(/_/g, ' ')}</Text></View>
          {thread.confidence != null && <Text style={s.confText}>{Math.round(thread.confidence * 100)}% conf</Text>}
        </View>

        {/* Messages */}
        <Text style={s.sectionTitle}>Conversation</Text>
        {thread.messages.length === 0 ? (
          <View style={s.emptyMsg}><Text style={s.emptyText}>No messages yet</Text></View>
        ) : (
          thread.messages.map((msg) => {
            const isInbound = msg.direction === 'inbound';
            return (
              <View key={msg.id} style={[s.msgCard, isInbound ? s.msgInbound : s.msgOutbound]}>
                <View style={s.msgHeader}>
                  <View style={[s.msgIcon, { backgroundColor: isInbound ? 'rgba(245,158,11,0.12)' : 'rgba(124,58,237,0.12)' }]}>
                    {isInbound ? <Mail size={12} color={colors.warning} /> : <Send size={12} color={colors.brandLight} />}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.msgFrom}>{isInbound ? 'Broker' : 'You'}</Text>
                    <Text style={s.msgAddr}>{msg.from_addr}</Text>
                  </View>
                  <View style={s.msgTime}>
                    <Clock size={9} color={colors.textTertiary} />
                    <Text style={s.msgTimeText}>{formatTime(msg.sent_at)}</Text>
                  </View>
                </View>
                <Text style={s.msgBody}>{msg.body_text}</Text>
              </View>
            );
          })
        )}

        {/* Draft reply */}
        {thread.draft_reply && (
          <>
            <Text style={s.sectionTitle}>Draft Reply</Text>
            <View style={s.draftCard}>
              <View style={s.draftHeader}>
                <Send size={12} color={colors.brandLight} />
                <Text style={s.draftLabel}>AI-Generated Draft</Text>
              </View>
              <Text style={s.draftBody}>{thread.draft_reply}</Text>
            </View>
          </>
        )}

        {thread.action_summary && (
          <View style={s.summaryCard}>
            <Text style={s.summaryLabel}>AI Summary</Text>
            <Text style={s.summaryText}>{thread.action_summary}</Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  errorText: { color: colors.error, textAlign: 'center', marginTop: 100, fontSize: 16 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 12 },
  headerTitle: { flex: 1, fontSize: 20, fontWeight: '800', color: colors.textPrimary },
  scroll: { paddingHorizontal: 20, paddingBottom: 40 },

  subject: { fontSize: 22, fontWeight: '800', color: colors.textPrimary, letterSpacing: -0.3, marginBottom: 8 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 24 },
  broker: { fontSize: 14, color: colors.textMuted },
  intentChip: { backgroundColor: 'rgba(124,58,237,0.12)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  intentText: { fontSize: 11, fontWeight: '700', color: colors.brandLight, textTransform: 'capitalize' },
  confText: { fontSize: 11, color: colors.textTertiary, fontWeight: '600' },

  sectionTitle: { fontSize: 16, fontWeight: '800', color: colors.textPrimary, marginBottom: 12, letterSpacing: -0.2 },
  emptyMsg: { backgroundColor: colors.card, borderRadius: 14, padding: 24, alignItems: 'center', borderWidth: 0.5, borderColor: colors.border },
  emptyText: { fontSize: 14, color: colors.textTertiary },

  msgCard: { borderRadius: 16, padding: 14, marginBottom: 10, borderWidth: 0.5 },
  msgInbound: { backgroundColor: colors.card, borderColor: colors.border },
  msgOutbound: { backgroundColor: 'rgba(124,58,237,0.08)', borderColor: 'rgba(124,58,237,0.2)' },
  msgHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  msgIcon: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  msgFrom: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  msgAddr: { fontSize: 11, color: colors.textTertiary },
  msgTime: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  msgTimeText: { fontSize: 10, color: colors.textTertiary, fontWeight: '600' },
  msgBody: { fontSize: 14, color: colors.textBody, lineHeight: 21 },

  draftCard: { backgroundColor: 'rgba(124,58,237,0.08)', borderRadius: 16, padding: 14, borderWidth: 0.5, borderColor: 'rgba(124,58,237,0.2)', marginBottom: 16 },
  draftHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  draftLabel: { fontSize: 12, fontWeight: '700', color: colors.brandLight },
  draftBody: { fontSize: 14, color: colors.textBody, lineHeight: 21 },

  summaryCard: { backgroundColor: colors.card, borderRadius: 14, padding: 14, borderWidth: 0.5, borderColor: colors.border },
  summaryLabel: { fontSize: 12, fontWeight: '700', color: colors.warning, marginBottom: 6 },
  summaryText: { fontSize: 14, color: colors.textSecondary, lineHeight: 20 },
});
