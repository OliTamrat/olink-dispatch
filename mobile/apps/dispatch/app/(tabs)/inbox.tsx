import React, { useCallback, useMemo, useRef, useState } from 'react';
import { ScrollView, RefreshControl, View, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import * as Haptics from 'expo-haptics';
import { Check, X, CheckCircle2, Mail, SearchX } from 'lucide-react-native';
import Text from '../../src/components/AppText';
import { colors, fonts } from '../../src/constants/theme';
import { Screen, PageHeader, Notice, Panel, ListRow, IntentTile, Button, GUTTER, TAB_SCREEN_BOTTOM } from '../../src/components/ui';
import { Toolbar, GroupHeader, EmptyState, ErrorRetry, ListSkeleton, matches, inWindow, type Option } from '../../src/components/ListKit';
import SwipeableRow from '../../src/components/SwipeableRow';
import StatusBadge from '../../src/components/StatusBadge';
import { approvalTitle, approvalFacts } from '../../src/components/ApprovalCard';
import { needsFraudCheck, type FraudContext } from '../../src/components/FraudCard';
import { shortDay } from '../../src/components/LoadCard';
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
const KNOWN_INTENTS = ['load_offer', 'rate_confirmation', 'info_request', 'check_call', 'document_request'];
const intentKey = (i: string | null | undefined) => (i && KNOWN_INTENTS.includes(i) ? i : 'email');

type View_ = 'needs' | 'mail' | 'filed';

/**
 * Inbox (v5): drafts waiting on you and broker email in one list, with the
 * same search, counted chips and "Sort and filter" sheet as every list.
 * "Needs you" rows swipe right to send and left to reject; every row opens
 * the draft or the thread. Mail is grouped by day, drafts by kind.
 */
export default function InboxScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t, i18n } = useTranslation();
  const [view, setView] = useState<View_>('needs');
  const [items, setItems] = useState<ApprovalItem[]>([]);
  const [threads, setThreads] = useState<InboxThread[]>([]);
  const [company, setCompany] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [stale, setStale] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [sender, setSender] = useState('');
  const [when, setWhen] = useState('');
  const [sort, setSort] = useState('newest');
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

  // A serious fraud warning nobody has checked by phone: a send swipe opens
  // the email instead, where the check happens (the server refuses it too).
  const approve = (item: ApprovalItem) => {
    if (!needsFraudCheck(item.context as FraudContext | null)) return sendNow(item);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    toast.info(t('fraud.checkFirst', 'Check by phone before sending'));
    router.push(`/approval/${item.id}`);
  };

  const sendNow = (item: ApprovalItem) => run(item.id, () => approveItem(item.id), () => {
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

  // What the current view lists, before search and filters.
  const base: { id: string; intent: string; email: string; subject: string; at: string | null }[] = useMemo(() => (
    view === 'needs'
      ? items.map((a) => ({ id: a.id, intent: a.intent, email: a.broker_email, subject: a.subject, at: a.created_at }))
      : (view === 'mail' ? loud : quiet).map((th) => ({ id: th.id, intent: th.intent, email: th.broker_email, subject: th.subject, at: th.created_at }))
  ), [view, items, loud, quiet]);

  const kindOptions: Option[] = useMemo(() => {
    const keys = Array.from(new Set(base.map((b) => intentKey(b.intent))));
    return [{ value: '', label: t('v5tabs.inbox.allKinds', 'All kinds') }, ...keys.map((k) => ({ value: k, label: intentLabel(k === 'email' ? null : k, t) }))];
  }, [base, t]);
  const senderOptions: Option[] = useMemo(() => {
    const set = Array.from(new Set(base.map((b) => b.email).filter(Boolean))).sort((a, b) => a.localeCompare(b));
    return [{ value: '', label: t('v5tabs.inbox.allSenders', 'All senders') }, ...set.map((e) => ({ value: e, label: e }))];
  }, [base, t]);

  const keep = useCallback((b: { intent: string; email: string; subject: string; at: string | null }, title: string) =>
    (!kind || intentKey(b.intent) === kind)
    && (!sender || b.email === sender)
    && inWindow(b.at, when)
    && matches(q, title, b.subject, b.email, intentLabel(b.intent, t)),
  [kind, sender, when, q, t]);

  const byTime = (a: string | null, b: string | null) => (new Date(b ?? 0).getTime() - new Date(a ?? 0).getTime()) * (sort === 'oldest' ? -1 : 1);

  const shownNeeds = useMemo(() => {
    const out = items.filter((a) => keep({ intent: a.intent, email: a.broker_email, subject: a.subject, at: a.created_at }, approvalTitle(a, t)));
    return out.sort((a, b) => (sort === 'sender' ? a.broker_email.localeCompare(b.broker_email) : byTime(a.created_at, b.created_at)));
  }, [items, keep, sort, t]);

  const shownThreads = useMemo(() => {
    const src = view === 'filed' ? quiet : loud;
    const out = src.filter((th) => keep({ intent: th.intent, email: th.broker_email, subject: th.subject, at: th.created_at }, cleanSubject(th.subject, t)));
    return out.sort((a, b) => (sort === 'sender' ? a.broker_email.localeCompare(b.broker_email) : byTime(a.created_at, b.created_at)));
  }, [view, loud, quiet, keep, sort, t]);

  // Drafts group by kind (what you have to decide); mail by day, or by sender when sorted that way.
  const dayLabel = (iso: string | null) => {
    if (!iso) return t('v5tabs.inbox.noDate', 'No date');
    const d = new Date(iso); const now = new Date();
    const start = new Date(now); start.setHours(0, 0, 0, 0);
    const diff = Math.floor((start.getTime() - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000);
    if (diff <= 0) return t('v5tabs.inbox.today', 'Today');
    if (diff === 1) return t('v5tabs.inbox.yesterday', 'Yesterday');
    return shortDay(iso) ?? '';
  };
  function groupBy<T>(rows: T[], key: (r: T) => string): { label: string; rows: T[] }[] {
    const out: { label: string; rows: T[] }[] = [];
    for (const r of rows) {
      const k = key(r);
      const g = out.find((x) => x.label === k);
      if (g) g.rows.push(r); else out.push({ label: k, rows: [r] });
    }
    return out;
  }
  const needGroups = useMemo(() => {
    if (sort === 'sender') return groupBy(shownNeeds, (a) => a.broker_email);
    const order = [...KNOWN_INTENTS, 'email'];
    return groupBy(shownNeeds, (a) => intentKey(a.intent))
      .sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label))
      .map((g) => ({ label: intentLabel(g.label === 'email' ? null : g.label, t), rows: g.rows }));
  }, [shownNeeds, sort, t, i18n.language]);
  // Mail opens on load offers, then the rest by day.
  const threadGroups = useMemo(() => {
    if (sort === 'sender') return groupBy(shownThreads, (th) => th.broker_email);
    if (view !== 'mail') return groupBy(shownThreads, (th) => dayLabel(th.created_at));
    const offers = shownThreads.filter((th) => th.intent === 'load_offer');
    const rest = shownThreads.filter((th) => th.intent !== 'load_offer');
    return [
      ...(offers.length ? [{ label: t('v5tabs.inbox.loadOffers', 'Load offers'), rows: offers }] : []),
      ...groupBy(rest, (th) => dayLabel(th.created_at)),
    ];
  }, [shownThreads, sort, view, t, i18n.language]);

  const clear = () => { setQ(''); setKind(''); setSender(''); setWhen(''); };
  const narrowed = !!(q || kind || sender || when);
  const total = view === 'needs' ? items.length : view === 'mail' ? loud.length : quiet.length;
  const shown = view === 'needs' ? shownNeeds.length : shownThreads.length;
  const onRefresh = async () => { setRefreshing(true); await fetchData(); setRefreshing(false); };

  const noMatch = (
    <EmptyState
      icon={SearchX}
      title={t('v5tabs.inbox.noMatch', 'Nothing matches')}
      body={t('v5tabs.inbox.noMatchBody', 'Try other words, or clear the filters.')}
      action={<Button label={t('list.clearFilters', 'Clear filters')} variant="secondary" onPress={clear} style={{ marginTop: 12, paddingHorizontal: 22 }} />}
    />
  );

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: TAB_SCREEN_BOTTOM }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <PageHeader
          eyebrow={company || undefined}
          title={t('inbox.title', 'Inbox')}
          subtitle={loading || error ? undefined : t('v5tabs.inbox.subtitle', { n: items.length, m: threads.length, defaultValue: '{{n}} need you · {{m}} threads' })}
        />
        <Toolbar
          search={{ value: q, onChange: setQ, placeholder: t('v5tabs.inbox.search', 'Search subject or sender') }}
          chips={{
            value: view,
            onChange: (k) => setView(k as View_),
            items: [
              { key: 'needs', label: t('v5tabs.inbox.chipNeeds', 'Needs you'), count: items.length },
              { key: 'mail', label: t('v5tabs.inbox.chipMail', 'Mail'), count: loud.length },
              { key: 'filed', label: t('v5tabs.inbox.chipFiled', 'Filed away'), count: quiet.length },
            ],
          }}
          filters={[
            { key: 'kind', label: t('v5tabs.inbox.kind', 'Kind'), value: kind, onChange: setKind, options: kindOptions },
            { key: 'sender', label: t('v5tabs.inbox.sender', 'Sender'), value: sender, onChange: setSender, options: senderOptions },
            {
              key: 'when', label: t('v5tabs.inbox.received', 'Received'), value: when, onChange: setWhen, options: [
                { value: '', label: t('v5tabs.inbox.anyTime', 'Any time') },
                { value: 'today', label: t('v5tabs.inbox.today', 'Today') },
                { value: 'past7', label: t('v5tabs.inbox.past7', 'Last 7 days') },
                { value: 'past30', label: t('v5tabs.inbox.past30', 'Last 30 days') },
              ],
            },
          ]}
          sort={{
            value: sort, onChange: setSort, options: [
              { value: 'newest', label: t('v5tabs.inbox.sortNewest', 'Newest first') },
              { value: 'oldest', label: t('v5tabs.inbox.sortOldest', 'Oldest first') },
              { value: 'sender', label: t('v5tabs.inbox.sortSender', 'Sender, A to Z') },
            ],
          }}
          onClear={narrowed ? clear : undefined}
          shown={loading || error ? undefined : shown}
          total={loading || error ? undefined : total}
        />
        {stale ? <Notice>{t('common.staleList', 'Can’t reach the server. Showing the last list.')}</Notice> : null}

        {loading ? <ListSkeleton count={4} />
          : error ? <ErrorRetry message={t('inbox.loadFailed', 'Could not load your inbox.')} onRetry={fetchData} />
          : view === 'needs' ? (
            items.length === 0 ? (
              <EmptyState icon={CheckCircle2} title={t('inbox.allClear', 'All clear')} body={t('inbox.allClearBody', 'New broker emails that need a decision show up here.')} />
            ) : shownNeeds.length === 0 ? noMatch : (
              <>
                {needGroups.map((g, gi) => (
                  <View key={g.label}>
                    <GroupHeader label={g.label} count={g.rows.length} />
                    <Panel style={gi === needGroups.length - 1 ? undefined : { marginBottom: 2 }}>
                      {g.rows.map((item) => {
                        const { flags } = readSummary(item, t);
                        return (
                          <SwipeableRow
                            key={item.id}
                            backgroundColor={colors.surface}
                            left={{ icon: <Check size={22} color={colors.accentInk} />, label: t('inbox.approve', 'Send'), color: colors.success, tint: colors.accentInk, onTrigger: () => approve(item) }}
                            right={{ icon: <X size={22} color={colors.white} />, label: t('inbox.reject', 'Reject'), color: colors.errorStrong, onTrigger: () => reject(item) }}
                          >
                            <ListRow
                              leading={<IntentTile intent={item.intent} />}
                              title={approvalTitle(item, t)}
                              trailing={<Text style={st.time}>{timeAgo(item.created_at)}</Text>}
                              subtitle={(() => {
                                const f = approvalFacts(item);
                                const rate = f.rate ? `$${Math.round(f.rate).toLocaleString('en-US')}` : null;
                                return [rate, item.broker_email].filter(Boolean).join(' · ');
                              })()}
                              trailingSub={needsFraudCheck(item.context as FraudContext | null)
                                ? <StatusBadge status="awaiting_approval" color={colors.error} label={t('fraud.possible', 'Possible fraud')} />
                                : flags.length ? <StatusBadge status="awaiting_approval" color={colors.warning} label={t('inbox.newBroker', 'New broker')} /> : undefined}
                              accessibilityLabel={`${intentLabel(item.intent, t)}: ${approvalTitle(item, t)}. ${t('inbox.swipeHint', 'Swipe right to send, left to reject')}`}
                              onPress={() => { Haptics.selectionAsync(); router.push(`/approval/${item.id}`); }}
                            />
                          </SwipeableRow>
                        );
                      })}
                    </Panel>
                  </View>
                ))}
                <Text style={st.hint}>{t('inbox.swipeHint', 'Swipe right to send, left to reject')}</Text>
              </>
            )
          ) : total === 0 ? (
            view === 'mail'
              ? <EmptyState icon={Mail} title={t('inbox.noMail', 'No broker email yet')} body={t('inbox.noMailBody', 'Once Gmail is connected, every broker thread shows up here.')} />
              : <EmptyState icon={Mail} title={t('v5tabs.inbox.noFiled', 'Nothing filed away')} body={t('v5tabs.inbox.noFiledBody', 'Newsletters and notices the agent sets aside show up here.')} />
          ) : shownThreads.length === 0 ? noMatch : (
            <>
              {view === 'filed' ? <Text style={st.filedNote}>{t('v5tabs.inbox.filedNote', 'Newsletters and notices the agent set aside. Nothing to do.')}</Text> : null}
              {threadGroups.map((g) => (
                <View key={g.label}>
                  <GroupHeader label={g.label} count={g.rows.length} />
                  <Panel>
                    {g.rows.map((th) => (
                      <ListRow
                        key={th.id}
                        leading={view === 'mail' ? <IntentTile intent={th.intent} /> : undefined}
                        title={cleanSubject(th.subject, t)}
                        trailing={<Text style={st.time}>{timeAgo(th.created_at)}</Text>}
                        subtitle={view === 'mail' ? `${intentLabel(th.intent, t)} · ${th.broker_email}` : th.broker_email}
                        trailingSub={view === 'mail' ? <StatusBadge status={th.status} /> : undefined}
                        onPress={() => router.push(`/thread/${th.id}`)}
                      />
                    ))}
                  </Panel>
                </View>
              ))}
            </>
          )}
      </ScrollView>
    </Screen>
  );
}

const st = StyleSheet.create({
  hint: { textAlign: 'center', fontSize: 14, color: colors.textTertiary, marginTop: 12 },
  time: { fontFamily: fonts.monoRegular, fontSize: 14, color: colors.textSecondary },
  filedNote: { fontSize: 14, color: colors.textTertiary, marginBottom: 2, paddingHorizontal: 4 },
});
