import React, { useCallback, useMemo, useRef, useState } from 'react';
import { ScrollView, RefreshControl, View, Pressable, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import * as Haptics from 'expo-haptics';
import { Check, X, CheckCircle2, ListFilter, Mail } from 'lucide-react-native';
import Text from '../../src/components/AppText';
import { colors, fonts } from '../../src/constants/theme';
import { Screen, PageHeader, Segmented, EmptyState, Notice, Panel, ListRow, IntentTile, GUTTER } from '../../src/components/ui';
import SwipeableRow from '../../src/components/SwipeableRow';
import StatusBadge from '../../src/components/StatusBadge';
import { ListSkeleton } from '../../src/components/LoadingSkeleton';
import ErrorRetry from '../../src/components/ErrorRetry';
import { toast } from '../../src/components/Toast';
import useLivePoll from '../../src/hooks/useLivePoll';
import { getApprovals, getInbox, approveItem, rejectItem, getCarrier } from '../../src/services/operator';
import { readSummary, intentLabel, cleanSubject } from '../../src/lib/approvalText';
import { timeAgo } from '../../src/lib/format';
import type { ApprovalItem, InboxThread } from '../../src/types';

const detail = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || fallback;

/** Threads the agent filed away — newsletters, notices, things it ignored. */
const QUIET = new Set(['ignored', 'auto_replied', 'archived', 'spam', 'closed']);
const QUIET_INTENTS = new Set(['other', 'spam', 'newsletter', 'unknown']);
const isQuiet = (t: InboxThread) => t.status !== 'awaiting_approval' && (QUIET.has(t.status) || QUIET_INTENTS.has(t.intent));

/**
 * Inbox (ADR-0020): approvals and broker email in one place. "Needs you"
 * comes first — one card per decision, swipe right to send, left to reject,
 * tap to read it all. "All mail" folds the noise into one quiet line.
 */
export default function InboxScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useTranslation();
  const [view, setView] = useState<'needs' | 'all'>('needs');
  const [items, setItems] = useState<ApprovalItem[]>([]);
  const [threads, setThreads] = useState<InboxThread[]>([]);
  const [company, setCompany] = useState('');
  const [showQuiet, setShowQuiet] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [stale, setStale] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const loaded = useRef(false);
  // A double swipe must never send two broker emails.
  const inFlight = useRef<Set<string>>(new Set());

  const fetchData = useCallback(async () => {
    try {
      const [a, i] = await Promise.all([getApprovals(), getInbox()]);
      setItems(a); setThreads(i);
      loaded.current = true;
      setError(false); setStale(false);
    } catch {
      if (!loaded.current) setError(true); else setStale(true);
    } finally { setLoading(false); }
    getCarrier().then((c) => setCompany(c.name || '')).catch(() => {});
  }, []);
  useLivePoll(fetchData, 15000);

  const run = async (id: string, fn: () => Promise<unknown>, done: () => void, failMsg: string) => {
    if (inFlight.current.has(id)) return;
    inFlight.current.add(id);
    try { await fn(); done(); }
    catch (err) { toast.error(detail(err, failMsg)); }
    finally { inFlight.current.delete(id); }
  };

  const approve = (item: ApprovalItem) => run(item.id, () => approveItem(item.id), () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setItems((p) => p.filter((a) => a.id !== item.id));
    toast.success(t('inbox.sent', 'Reply sent to {{email}}', { email: item.broker_email }));
  }, t('inbox.sendFailed', 'Could not send the reply. Try again.'));

  const reject = (item: ApprovalItem) => run(item.id, () => rejectItem(item.id), () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setItems((p) => p.filter((a) => a.id !== item.id));
    toast.info(t('inbox.rejected', 'Draft rejected. Nothing was sent.'));
  }, t('inbox.rejectFailed', 'Could not reject the draft. Try again.'));

  const { loud, quiet } = useMemo(() => ({
    loud: threads.filter((th) => !isQuiet(th)),
    quiet: threads.filter(isQuiet),
  }), [threads]);

  const onRefresh = async () => { setRefreshing(true); await fetchData(); setRefreshing(false); };

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: 120 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        showsVerticalScrollIndicator={false}
      >
        <PageHeader eyebrow={company || undefined} title={t('inbox.title', 'Inbox')} />
        <Segmented
          style={{ marginBottom: 18 }}
          value={view}
          onChange={setView}
          options={[
            { key: 'needs', label: t('inbox.needsYou', 'Needs you · {{n}}', { n: items.length }) },
            { key: 'all', label: t('inbox.allMail', 'All mail · {{n}}', { n: threads.length }) },
          ]}
        />
        {stale ? <Notice>{t('common.staleList', 'Can’t reach the server. Showing the last list.')}</Notice> : null}

        {loading ? <ListSkeleton count={3} />
          : error ? <ErrorRetry message={t('inbox.loadFailed', 'Could not load your inbox.')} onRetry={fetchData} />
          : view === 'needs' ? (
            items.length === 0 ? (
              <EmptyState icon={CheckCircle2} title={t('inbox.allClear', 'All clear')} body={t('inbox.allClearBody', 'New broker emails that need a decision show up here.')} />
            ) : (
              <View style={{ gap: 12 }}>
                {items.map((item) => {
                  const { flags } = readSummary(item, t);
                  return (
                    <SwipeableRow
                      key={item.id}
                      borderRadius={18}
                      left={{ icon: <Check size={22} color={colors.accentInk} />, label: t('inbox.approve', 'Send'), color: colors.success, tint: colors.accentInk, onTrigger: () => approve(item) }}
                      right={{ icon: <X size={22} color={colors.white} />, label: t('inbox.reject', 'Reject'), color: colors.errorStrong, onTrigger: () => reject(item) }}
                    >
                      <Pressable
                        accessibilityRole="button"
                        accessibilityHint={t('inbox.swipeHint', 'Swipe right to send, left to reject')}
                        onPress={() => { Haptics.selectionAsync(); router.push(`/approval/${item.id}`); }}
                        style={({ pressed }) => [st.card, pressed && { opacity: 0.85 }]}
                      >
                        <View style={st.meta}>
                          <Text style={[st.kind, { color: item.intent === 'load_offer' ? colors.accent : colors.info }]}>{intentLabel(item.intent, t)}</Text>
                          {flags.length ? <><Text style={st.dot}>·</Text><Text style={[st.kind, { color: colors.warning }]}>{t('inbox.newBroker', 'New broker')}</Text></> : null}
                          <Text style={st.age}>{timeAgo(item.created_at)}</Text>
                        </View>
                        <Text style={st.title} numberOfLines={2}>{cleanSubject(item.subject, t)}</Text>
                        <Text style={st.from} numberOfLines={1}>{item.broker_email}</Text>
                      </Pressable>
                    </SwipeableRow>
                  );
                })}
                <Text style={st.hint}>{t('inbox.swipeHint', 'Swipe right to send, left to reject')}</Text>
              </View>
            )
          ) : threads.length === 0 ? (
            <EmptyState icon={Mail} title={t('inbox.noMail', 'No broker email yet')} body={t('inbox.noMailBody', 'Once Gmail is connected, every broker thread shows up here.')} />
          ) : (
            <>
              {loud.length ? (
                <Panel>
                  {loud.map((th) => (
                    <ListRow
                      key={th.id}
                      leading={<IntentTile intent={th.intent} />}
                      title={cleanSubject(th.subject, t)}
                      trailing={<Text style={st.time}>{timeAgo(th.created_at)}</Text>}
                      subtitle={`${intentLabel(th.intent, t)} · ${th.broker_email}`}
                      trailingSub={<StatusBadge status={th.status} />}
                      onPress={() => router.push(`/thread/${th.id}`)}
                    />
                  ))}
                </Panel>
              ) : null}
              {quiet.length ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setShowQuiet((v) => !v)}
                  style={({ pressed }) => [st.quiet, { marginTop: loud.length ? 14 : 0 }, pressed && { opacity: 0.8 }]}
                >
                  <ListFilter size={20} color={colors.textTertiary} />
                  <Text style={st.quietText}>
                    {showQuiet ? t('inbox.hideQuiet', 'Hide filed-away mail') : t('inbox.quiet', '{{n}} newsletters and notices filed away. Nothing to do.', { n: quiet.length })}
                  </Text>
                </Pressable>
              ) : null}
              {showQuiet && quiet.length ? (
                <Panel style={{ marginTop: 12 }}>
                  {quiet.map((th) => (
                    <ListRow
                      key={th.id}
                      title={cleanSubject(th.subject, t)}
                      trailing={<Text style={st.time}>{timeAgo(th.created_at)}</Text>}
                      subtitle={th.broker_email}
                      onPress={() => router.push(`/thread/${th.id}`)}
                    />
                  ))}
                </Panel>
              ) : null}
            </>
          )}
      </ScrollView>
    </Screen>
  );
}

const st = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: 18, borderWidth: 0.5, borderColor: colors.border, padding: 16, gap: 6 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  kind: { fontSize: 14, fontWeight: '600' },
  dot: { fontSize: 14, color: colors.textTertiary },
  age: { marginLeft: 'auto', fontSize: 14, color: colors.textSecondary },
  title: { fontSize: 17, fontWeight: '600', color: colors.textPrimary, lineHeight: 23 },
  from: { fontSize: 15, color: colors.textSecondary },
  hint: { textAlign: 'center', fontSize: 14, color: colors.textTertiary, marginTop: 2 },
  time: { fontFamily: fonts.monoRegular, fontSize: 14, color: colors.textSecondary },
  quiet: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 14, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border },
  quietText: { flex: 1, fontSize: 15, color: colors.textSecondary, lineHeight: 20 },
});
