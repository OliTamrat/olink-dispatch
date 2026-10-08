import { colors, fonts } from '../../src/constants/theme';
import React, { useEffect, useState } from 'react';
import { View, StyleSheet, ScrollView, ActivityIndicator } from 'react-native';
import { Screen, BackBar, Eyebrow, SectionLabel, Panel, EmptyState, GUTTER } from '../../src/components/ui';
import Text from '../../src/components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import { MailX } from 'lucide-react-native';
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

  const INTENT: Record<string, string> = {
    load_offer: 'Load offer', rate_confirmation: 'Rate confirmation', info_request: 'Info request',
    check_call: 'Check call', document_request: 'Document request',
  };

  if (loading) {
    return <Screen><View style={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER }}><BackBar /><ActivityIndicator color={colors.accent} style={{ marginTop: 80 }} /></View></Screen>;
  }
  if (!thread) {
    return (
      <Screen>
        <View style={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER }}>
          <BackBar />
          <EmptyState icon={MailX} title="Thread not found" body="It may have been removed from the inbox." />
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: 60 }} showsVerticalScrollIndicator={false}>
        <BackBar label="Email thread" right={<StatusBadge status={thread.status} />} />
        <View style={s.head}>
          <Eyebrow>
            {[INTENT[thread.intent] ?? thread.intent?.replace(/_/g, ' '), thread.confidence != null ? `${Math.round(thread.confidence * 100)}% sure` : null].filter(Boolean).join(' · ')}
          </Eyebrow>
          <Text style={s.subject}>{thread.subject}</Text>
          <Text style={s.broker}>{thread.broker_email}</Text>
        </View>

        {thread.action_summary ? (
          <>
            <SectionLabel>What the agent saw</SectionLabel>
            <Panel><Text style={s.body}>{thread.action_summary}</Text></Panel>
          </>
        ) : null}

        <SectionLabel>Conversation</SectionLabel>
        {thread.messages.length === 0 ? (
          <Panel><Text style={[s.body, { color: colors.textMuted }]}>No messages yet.</Text></Panel>
        ) : (
          <Panel>
            {thread.messages.map((msg) => {
              const inbound = msg.direction === 'inbound';
              return (
                <View key={msg.id} style={s.msg}>
                  <View style={s.msgHead}>
                    <View style={[s.dot, { backgroundColor: inbound ? colors.warning : colors.accent }]} />
                    <Text style={s.from} numberOfLines={1}>{inbound ? msg.from_addr : 'You'}</Text>
                    <Text style={s.when}>{formatTime(msg.sent_at)}</Text>
                  </View>
                  <Text style={s.msgBody}>{msg.body_text}</Text>
                </View>
              );
            })}
          </Panel>
        )}

        {thread.draft_reply ? (
          <>
            <SectionLabel>Draft reply</SectionLabel>
            <View style={s.draft}>
              <Text style={s.msgBody}>{thread.draft_reply}</Text>
            </View>
            <Text style={s.foot}>Approve or reject it from the Approvals tab. Drafts never commit to a rate.</Text>
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const s = StyleSheet.create({
  head: { gap: 6, marginTop: 12 },
  subject: { fontFamily: fonts.display, fontSize: 32, lineHeight: 38, color: colors.textPrimary },
  broker: { fontSize: 14.5, color: colors.textMuted },
  body: { fontSize: 15, color: colors.textBody, lineHeight: 20, padding: 16 },
  msg: { padding: 16, gap: 8 },
  msgHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 7, height: 7, borderRadius: 3.5 },
  from: { flex: 1, fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  when: { fontFamily: fonts.monoRegular, fontSize: 12.5, color: colors.textTertiary },
  msgBody: { fontSize: 15, color: colors.textBody, lineHeight: 21 },
  draft: { borderRadius: 16, borderWidth: 0.5, borderColor: colors.accentLine, backgroundColor: colors.accentSoft, padding: 16 },
  foot: { fontSize: 13, color: colors.textTertiary, marginTop: 8, paddingHorizontal: 4 },
});
