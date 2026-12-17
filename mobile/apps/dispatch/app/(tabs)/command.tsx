import React, { useState, useCallback, useRef, useMemo } from 'react';
import { View, StyleSheet, Pressable, RefreshControl, Linking, ScrollView, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { Plus, X, Check, FileText, ChevronLeft, ChevronRight, CheckCircle2, Inbox as InboxIcon, Phone, AlertTriangle } from 'lucide-react-native';
import Text from '../../src/components/AppText';
import { colors, fonts } from '../../src/constants/theme';
import { Screen, Panel, ListRow, Avatar, IconTile, Notice, SectionLabel, IconButton, Eyebrow, GUTTER, TAB_SCREEN_BOTTOM } from '../../src/components/ui';
import { ListSkeleton, ErrorRetry } from '../../src/components/ListKit';
import DeckCard, { type DeckCardHandle } from '../../src/components/ApprovalCard';
import { roadLoadsByDriver, driverState, STATE_COLOR } from '../../src/components/DriverCard';
import { laneOf } from '../../src/components/LoadCard';
import { statusLabel } from '../../src/components/StatusBadge';
import { toast } from '../../src/components/Toast';
import useLivePoll from '../../src/hooks/useLivePoll';
import {
  getApprovals, getInbox, getDrivers, getLoads, getCarrier, getLoadsInsights, approveItem, rejectItem, type LoadsInsights,
} from '../../src/services/operator';
import { cleanSubject } from '../../src/lib/approvalText';
import { timeAgo, compactMoney } from '../../src/lib/format';
import type { ApprovalItem, InboxThread, Driver, Load } from '../../src/types';

const detail = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || fallback;

// The cards are stacked absolutely, so the deck needs a set height. It grows
// with the phone's text size (up to 1.6x) so a card's header and facts don't
// push the drafted reply out of sight at large text.
const DECK_HEIGHT = 404;

/**
 * Command (v5): what is waiting on you, as a deck of cards. Swipe right to
 * approve and send the reply the agent wrote, left to reject it, tap to read
 * it all. Above the deck, three numbers; below it, anything else waiting
 * (escalated threads), who is on the road and what was handled for you.
 * The fleet map lives on the Fleet tab.
 */
export default function CommandScreen() {
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const deckHeight = Math.round(DECK_HEIGHT * Math.min(Math.max(fontScale, 1), 1.6));
  const router = useRouter();
  const { t, i18n } = useTranslation();
  const [approvals, setApprovals] = useState<ApprovalItem[]>([]);
  const [inbox, setInbox] = useState<InboxThread[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [loads, setLoads] = useState<Load[]>([]);
  const [week, setWeek] = useState<LoadsInsights | null>(null);
  const [company, setCompany] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [stale, setStale] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // Cards thrown off the deck while their send/reject is on its way. A
  // failure puts the card back; a success drops it from the list.
  const [pending, setPending] = useState<Set<string>>(new Set());
  const inFlight = useRef<Set<string>>(new Set());
  const topRef = useRef<DeckCardHandle>(null);
  // In a ref, not state: a poll failure after a good load keeps the screen
  // and says it may be old, rather than blanking it.
  const loaded = useRef(false);

  const fetchData = useCallback(async () => {
    try {
      const [a, i, d, l] = await Promise.all([getApprovals(), getInbox(), getDrivers(), getLoads()]);
      setApprovals(a); setInbox(i); setDrivers(d); setLoads(l);
      loaded.current = true;
      setError(false); setStale(false);
    } catch {
      if (!loaded.current) setError(true); else setStale(true);
    } finally { setLoading(false); }
    getCarrier().then((c) => setCompany(c.name || '')).catch(() => {});
    getLoadsInsights('week').then(setWeek).catch(() => {});
  }, []);
  useLivePoll(fetchData, 8000);

  const deck = useMemo(() => approvals.filter((a) => !pending.has(a.id)), [approvals, pending]);
  const byDriver = useMemo(() => roadLoadsByDriver(loads), [loads]);
  const onRoad = useMemo(() => drivers.filter((d) => driverState(d, byDriver[d.id]) === 'on_load'), [drivers, byDriver]);
  const approvalThreads = useMemo(() => new Set(approvals.map((a) => a.thread_id)), [approvals]);
  const escalated = useMemo(() => inbox.filter((th) => th.status === 'escalated' && !approvalThreads.has(th.id)), [inbox, approvalThreads]);
  const handled = useMemo(() => inbox.filter((th) => th.status === 'auto_replied').slice(0, 3), [inbox]);

  const hide = (id: string, on: boolean) => setPending((p) => {
    const n = new Set(p);
    if (on) n.add(id); else n.delete(id);
    return n;
  });

  const run = async (item: ApprovalItem, fn: () => Promise<unknown>, done: () => void, failMsg: string) => {
    if (inFlight.current.has(item.id)) return;
    inFlight.current.add(item.id);
    hide(item.id, true);
    try {
      await fn();
      setApprovals((p) => p.filter((a) => a.id !== item.id));
      done();
    } catch (err) {
      toast.error(detail(err, failMsg));
    } finally {
      inFlight.current.delete(item.id);
      hide(item.id, false);
    }
  };

  const send = (item: ApprovalItem) => run(item, () => approveItem(item.id), () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    toast.success(t('inbox.sent', 'Reply sent to {{email}}', { email: item.broker_email }));
  }, t('inbox.sendFailed', 'Could not send the reply. Try again.'));

  const reject = (item: ApprovalItem) => run(item, () => rejectItem(item.id), () => {
    toast.info(t('inbox.rejected', 'Draft rejected. Nothing was sent.'));
  }, t('inbox.rejectFailed', 'Could not reject the draft. Try again.'));

  const onRefresh = async () => { setRefreshing(true); await fetchData(); setRefreshing(false); };
  const today = new Date().toLocaleDateString(i18n.language === 'es' ? 'es-US' : 'en-US', { weekday: 'long', month: 'short', day: 'numeric' });
  const top = deck[0];
  const visible = deck.slice(0, 3);

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: TAB_SCREEN_BOTTOM }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        showsVerticalScrollIndicator={false}
      >
        <View style={s.head}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Eyebrow style={{ marginBottom: 4 }}>{company ? `${today} · ${company}` : today}</Eyebrow>
            <Text style={s.title} numberOfLines={2}>
              {loading ? t('v5tabs.command.title', 'Command')
                : deck.length ? t('home.needYou', '{{n}} need you', { n: deck.length })
                : t('home.allClear', 'All clear')}
            </Text>
          </View>
          <IconButton icon={Plus} label={t('home.newLoad', 'Create a load')} onPress={() => router.push('/(tabs)/loads?create=1')} />
        </View>

        {stale ? <Notice>{t('home.stale', 'Can’t reach the server. Showing the last known data.')}</Notice> : null}

        {loading ? <ListSkeleton count={4} />
          : error ? <ErrorRetry message={t('home.loadFailed', 'Could not load your dashboard.')} onRetry={fetchData} />
          : (
            <>
              <View style={s.stats}>
                <Stat label={t('v5tabs.command.waiting', 'Waiting')} value={String(deck.length)} tone={deck.length ? colors.warning : undefined} onPress={() => router.push('/(tabs)/inbox')} />
                <Stat label={t('v5tabs.command.onLoads', 'On loads')} value={`${onRoad.length}/${drivers.length}`} onPress={() => router.push('/(tabs)/fleet')} />
                <Stat
                  label={t('v5tabs.command.deliveredWeek', 'This week')}
                  value={week ? (week.current.loads ? compactMoney(week.current.gross) : '$0') : '—'}
                  onPress={() => router.push('/(tabs)/loads')}
                />
              </View>

              {deck.length ? (
                <>
                  <View style={[s.deck, { height: deckHeight }]}>
                    {visible.slice().reverse().map((item) => {
                      const depth = visible.indexOf(item);
                      return (
                        <DeckCard
                          key={item.id}
                          ref={depth === 0 ? topRef : undefined}
                          item={item}
                          depth={depth}
                          onSend={() => send(item)}
                          onReject={() => reject(item)}
                          onOpen={() => { Haptics.selectionAsync(); router.push(`/approval/${item.id}`); }}
                        />
                      );
                    })}
                  </View>
                  <View style={s.hint}>
                    <View style={s.hintSide}><ChevronLeft size={15} color={colors.textTertiary} /><Text style={s.hintText}>{t('v5tabs.command.hintLeft', 'Swipe left to reject')}</Text></View>
                    <View style={s.hintSide}><Text style={s.hintText}>{t('v5tabs.command.hintRight', 'Right to send')}</Text><ChevronRight size={15} color={colors.textTertiary} /></View>
                  </View>
                  <View style={s.dock}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t('inbox.reject', 'Reject')}
                      onPress={() => top && topRef.current?.fling(-1)}
                      style={({ pressed }) => [s.rb, pressed && { opacity: 0.8 }]}
                    >
                      <X size={28} color={colors.error} />
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t('v5tabs.command.approveSend', 'Approve and send')}
                      onPress={() => top && topRef.current?.fling(1)}
                      style={({ pressed }) => [s.rb, s.rbYes, pressed && { opacity: 0.85 }]}
                    >
                      <Check size={34} color={colors.accentInk} />
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t('v5tabs.command.open', 'Open')}
                      onPress={() => top && router.push(`/approval/${top.id}`)}
                      style={({ pressed }) => [s.rb, s.rbSm, pressed && { opacity: 0.8 }]}
                    >
                      <FileText size={22} color={colors.textSecondary} />
                    </Pressable>
                  </View>
                </>
              ) : (
                <View style={s.clear}>
                  <CheckCircle2 size={26} color={colors.success} />
                  <Text style={s.clearTitle}>{t('home.allClear', 'All clear')}</Text>
                  <Text style={s.clearBody}>{t('v5tabs.command.clearBody', 'Every draft has an answer. New broker emails that need you land here with the reply written.')}</Text>
                </View>
              )}

              {escalated.length ? (
                <>
                  <SectionLabel action={t('tabs.inbox', 'Inbox')} onAction={() => router.push('/(tabs)/inbox')}>
                    {t('v5tabs.command.alsoWaiting', { n: escalated.length, defaultValue: 'Also waiting · {{n}}' })}
                  </SectionLabel>
                  <Panel>
                    {escalated.slice(0, 5).map((th) => (
                      <ListRow
                        key={th.id}
                        leading={<IconTile icon={AlertTriangle} tone={colors.error} />}
                        title={cleanSubject(th.subject, t)}
                        subtitle={t('v5tabs.command.escalated', { email: th.broker_email, defaultValue: 'Escalated · {{email}}' })}
                        trailing={<Text style={s.time}>{timeAgo(th.created_at)}</Text>}
                        onPress={() => router.push(`/thread/${th.id}`)}
                      />
                    ))}
                  </Panel>
                </>
              ) : null}

              {onRoad.length ? (
                <>
                  <SectionLabel action={t('home.fleet', 'Fleet')} onAction={() => router.push('/(tabs)/fleet')}>
                    {t('v5tabs.command.onRoad', { n: onRoad.length, defaultValue: 'On the road · {{n}}' })}
                  </SectionLabel>
                  <Panel>
                    {onRoad.map((d) => {
                      const load = byDriver[d.id];
                      return (
                        <ListRow
                          key={d.id}
                          leading={<Avatar name={d.full_name} size={38} ring={STATE_COLOR.on_load} />}
                          title={d.full_name}
                          subtitle={load ? `${statusLabel(load.status)} · ${laneOf(load)}` : undefined}
                          onPress={() => router.push(`/driver/${d.id}`)}
                          action={d.phone ? (
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={t('home.call', 'Call {{name}}', { name: d.full_name })}
                              hitSlop={6}
                              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); Linking.openURL(`tel:${d.phone}`); }}
                              style={({ pressed }) => [s.callBtn, pressed && { opacity: 0.7 }]}
                            >
                              <Phone size={18} color={colors.accent} />
                            </Pressable>
                          ) : undefined}
                        />
                      );
                    })}
                  </Panel>
                </>
              ) : null}

              {handled.length ? (
                <>
                  <SectionLabel action={t('tabs.inbox', 'Inbox')} onAction={() => router.push('/(tabs)/inbox')}>
                    {t('home.handled', 'Handled for you')}
                  </SectionLabel>
                  <Panel>
                    {handled.map((th) => (
                      <ListRow
                        key={th.id}
                        leading={<IconTile icon={InboxIcon} tone={colors.success} />}
                        title={cleanSubject(th.subject, t)}
                        subtitle={t('home.autoReplied', 'Auto-replied to {{email}}', { email: th.broker_email })}
                        trailing={<Text style={s.time}>{timeAgo(th.created_at)}</Text>}
                        onPress={() => router.push(`/thread/${th.id}`)}
                      />
                    ))}
                  </Panel>
                </>
              ) : null}
            </>
          )}
      </ScrollView>
    </Screen>
  );
}

function Stat({ label, value, tone, onPress }: { label: string; value: string; tone?: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
      onPress={() => { Haptics.selectionAsync(); onPress(); }}
      style={({ pressed }) => [s.stat, pressed && { backgroundColor: colors.panelPressed }]}
    >
      <Text style={s.statLabel} numberOfLines={1}>{label}</Text>
      <Text style={[s.statValue, tone ? { color: tone } : null]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'flex-end', gap: 12, paddingTop: 8, marginBottom: 18 },
  title: { fontFamily: fonts.display, fontSize: 36, lineHeight: 40, color: colors.textPrimary, letterSpacing: -0.3 },
  stats: { flexDirection: 'row', gap: 8, marginBottom: 16 },
  stat: { flex: 1, minWidth: 0, paddingVertical: 11, paddingHorizontal: 12, borderRadius: 16, backgroundColor: colors.cardFace, borderWidth: 1, borderColor: colors.cardEdge },
  statLabel: { fontSize: 13, color: colors.textTertiary },
  statValue: { fontSize: 21, fontWeight: '700', color: colors.textPrimary, marginTop: 2, fontVariant: ['lining-nums'] },
  deck: { position: 'relative', marginBottom: 30 },
  hint: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 6 },
  hintSide: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  hintText: { fontSize: 13, color: colors.textTertiary },
  dock: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 22, paddingTop: 12 },
  rb: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.line2, backgroundColor: colors.surface },
  rbYes: { width: 78, height: 78, borderRadius: 39, backgroundColor: colors.accent, borderWidth: 0 },
  rbSm: { width: 52, height: 52, borderRadius: 26 },
  clear: { alignItems: 'center', gap: 6, paddingVertical: 34, paddingHorizontal: 24, borderRadius: 26, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.line2 },
  clearTitle: { fontFamily: fonts.display, fontSize: 22, color: colors.textPrimary, marginTop: 4 },
  clearBody: { fontSize: 15, lineHeight: 21, color: colors.textSecondary, textAlign: 'center' },
  time: { fontFamily: fonts.monoRegular, fontSize: 14, color: colors.textSecondary },
  callBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.accentLine, backgroundColor: colors.accentSoft },
});
