import { colors, fonts } from '../../src/constants/theme';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, StyleSheet, ScrollView, RefreshControl } from 'react-native';
import { Screen, BackBar, Eyebrow, SectionLabel, Panel, InfoRow, Notice, Button, EmptyState, GUTTER } from '../../src/components/ui';
import { ErrorRetry, ListSkeleton } from '../../src/components/ListKit';
import Text from '../../src/components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { MailX, MessageSquare, CheckCircle } from 'lucide-react-native';
import StatusBadge from '../../src/components/StatusBadge';
import { getThreadDetail, getApprovals } from '../../src/services/operator';
import type { ApprovalItem } from '../../src/types';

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

const statusOf = (err: unknown) => (err as { response?: { status?: number } })?.response?.status;

export default function ThreadDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useTranslation();
  const [thread, setThread] = useState<ThreadDetail | null>(null);
  const [approval, setApproval] = useState<ApprovalItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [stale, setStale] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const loaded = useRef(false);

  const fetchData = useCallback(async () => {
    if (!id) return;
    try {
      setThread(await getThreadDetail(id));
      loaded.current = true;
      setFailed(false); setStale(false);
    } catch (err) {
      if (statusOf(err) === 404) setThread(null);
      else if (loaded.current) setStale(true);
      else setFailed(true);
    } finally { setLoading(false); }
    // The draft waiting on this thread, if any, so the decision is one tap away.
    getApprovals().then((a) => setApproval(a.find((x) => x.thread_id === id) ?? null)).catch(() => {});
  }, [id]);

  useEffect(() => { fetchData(); }, [fetchData]);
  const onRefresh = async () => { setRefreshing(true); await fetchData(); setRefreshing(false); };

  const formatTime = (iso: string | null) => {
    if (!iso) return '';
    return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  };

  const INTENT: Record<string, string> = {
    load_offer: t('v5more.thread.intent.load_offer', 'Load offer'),
    rate_confirmation: t('v5more.thread.intent.rate_confirmation', 'Rate confirmation'),
    info_request: t('v5more.thread.intent.info_request', 'Info request'),
    check_call: t('v5more.thread.intent.check_call', 'Check call'),
    document_request: t('v5more.thread.intent.document_request', 'Document request'),
    escalated: t('v5more.thread.intent.escalated', 'Escalated'),
  };

  const wrap = (body: React.ReactNode) => (
    <Screen><View style={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER }}><BackBar label={t('v5more.thread.back', 'Email thread')} />{body}</View></Screen>
  );
  if (loading) return wrap(<View style={{ marginTop: 16, gap: 12 }}><ListSkeleton count={1} /><ListSkeleton count={3} /></View>);
  if (failed) return wrap(<ErrorRetry message={t('v5more.thread.loadFailed', 'Could not load this thread.')} onRetry={() => { setLoading(true); fetchData(); }} />);
  if (!thread) {
    return wrap(<EmptyState icon={MailX} title={t('v5more.thread.notFound', 'Thread not found')} body={t('v5more.thread.notFoundBody', 'It may have been removed from the inbox.')} />);
  }

  const kind = INTENT[thread.intent] ?? (thread.intent ? thread.intent.replace(/_/g, ' ') : t('v5more.thread.email', 'Email'));

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: insets.bottom + 60 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        showsVerticalScrollIndicator={false}
      >
        <BackBar label={t('v5more.thread.back', 'Email thread')} right={<StatusBadge status={thread.status} />} />
        {stale ? <Notice>{t('v5more.common.stale', 'Can’t reach the server. Showing the last data.')}</Notice> : null}
        <View style={s.head}>
          <Eyebrow>{kind}</Eyebrow>
          <Text style={s.subject}>{thread.subject || t('v5more.thread.noSubject', '(no subject)')}</Text>
          <Text style={s.broker}>{thread.broker_email}</Text>
        </View>

        {approval ? (
          <Button
            size="lg"
            icon={CheckCircle}
            label={t('v5more.thread.review', 'Review the draft reply')}
            onPress={() => router.push(`/approval/${approval.id}`)}
            style={{ marginTop: 16 }}
          />
        ) : null}

        <SectionLabel>{t('v5more.thread.facts', 'About this email')}</SectionLabel>
        <Panel>
          <InfoRow label={t('v5more.thread.type', 'Type')} value={kind} />
          <InfoRow label={t('v5more.thread.status', 'Status')} value={<StatusBadge status={thread.status} />} />
          {thread.confidence != null ? <InfoRow label={t('v5more.thread.confidence', 'How sure Olink is')} value={`${Math.round(thread.confidence * 100)}%`} mono /> : null}
          {thread.created_at ? <InfoRow label={t('v5more.thread.received', 'Received')} value={formatTime(thread.created_at)} /> : null}
          <InfoRow label={t('v5more.thread.messages', 'Messages')} value={String(thread.messages.length)} mono />
        </Panel>

        {thread.action_summary ? (
          <>
            <SectionLabel>{t('v5more.thread.saw', 'What the agent saw')}</SectionLabel>
            <Panel><Text style={s.body}>{thread.action_summary}</Text></Panel>
          </>
        ) : null}

        <SectionLabel>{t('v5more.thread.conversationN', { n: thread.messages.length, defaultValue: 'Conversation · {{n}}' })}</SectionLabel>
        {thread.messages.length === 0 ? (
          <Panel><EmptyState icon={MessageSquare} title={t('v5more.thread.noMessages', 'No messages yet')} /></Panel>
        ) : (
          <Panel>
            {thread.messages.map((msg) => {
              const inbound = msg.direction === 'inbound';
              return (
                <View key={msg.id} style={s.msg}>
                  <View style={s.msgHead}>
                    <View style={[s.dot, { backgroundColor: inbound ? colors.warning : colors.accent }]} />
                    <Text style={s.from} numberOfLines={1}>{inbound ? msg.from_addr : t('v5more.thread.you', 'You')}</Text>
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
            <SectionLabel>{t('v5more.thread.draft', 'Draft reply')}</SectionLabel>
            <View style={s.draft}>
              <Text style={s.msgBody}>{thread.draft_reply}</Text>
            </View>
            <Text style={s.foot}>
              {approval
                ? t('v5more.thread.draftNoteOpen', 'Open the draft above to send, edit or reject it. Drafts never commit to a rate.')
                : t('v5more.thread.draftNote', 'Approve or reject drafts from the Inbox. Drafts never commit to a rate.')}
            </Text>
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const s = StyleSheet.create({
  head: { gap: 6, marginTop: 12 },
  subject: { fontFamily: fonts.display, fontSize: 28, lineHeight: 33, color: colors.textPrimary },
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
