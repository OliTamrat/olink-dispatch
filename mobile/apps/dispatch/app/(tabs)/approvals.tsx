import React, { useCallback, useRef, useState } from 'react';
import { ScrollView, RefreshControl, Alert, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { CheckCircle2 } from 'lucide-react-native';
import { colors } from '../../src/constants/theme';
import { Screen, PageHeader, EmptyState, Notice, GUTTER } from '../../src/components/ui';
import ApprovalCard from '../../src/components/ApprovalCard';
import { ListSkeleton } from '../../src/components/LoadingSkeleton';
import ErrorRetry from '../../src/components/ErrorRetry';
import { toast } from '../../src/components/Toast';
import useLivePoll from '../../src/hooks/useLivePoll';
import { getApprovals, approveItem, rejectItem, counterOffer } from '../../src/services/operator';
import type { ApprovalItem } from '../../src/types';

const detail = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || fallback;

/**
 * Approvals — every drafted reply waiting on the dispatcher. Its own tab
 * because this is where the money is decided (ADR-0017).
 */
export default function ApprovalsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [items, setItems] = useState<ApprovalItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [stale, setStale] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const loaded = useRef(false);
  // A double tap must never send two broker emails.
  const inFlight = useRef<Set<string>>(new Set());

  const fetchData = useCallback(async () => {
    try {
      setItems(await getApprovals());
      loaded.current = true;
      setError(false); setStale(false);
    } catch {
      if (!loaded.current) setError(true); else setStale(true);
    } finally { setLoading(false); }
  }, []);
  useLivePoll(fetchData, 15000);

  const run = async (id: string, fn: () => Promise<unknown>, done: () => void, failMsg: string) => {
    if (inFlight.current.has(id)) return;
    inFlight.current.add(id); setBusyId(id);
    try { await fn(); done(); }
    catch (err) { toast.error(detail(err, failMsg)); }
    finally { inFlight.current.delete(id); setBusyId(null); }
  };

  const approve = (item: ApprovalItem) => {
    Alert.alert(
      'Send this reply?',
      `Goes to ${item.broker_email}. It never commits to a rate.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Send',
          onPress: () => run(item.id, () => approveItem(item.id), () => {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            setItems((p) => p.filter((a) => a.id !== item.id));
            toast.success(`Reply sent to ${item.broker_email}`);
          }, 'Could not send the reply. Try again.'),
        },
      ],
    );
  };

  const reject = (item: ApprovalItem) =>
    run(item.id, () => rejectItem(item.id), () => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      setItems((p) => p.filter((a) => a.id !== item.id));
      toast.info('Draft rejected. Nothing was sent.');
    }, 'Could not reject the draft. Try again.');

  const counter = (item: ApprovalItem, rate: number) => {
    if (rate > 50000) { toast.error('That rate looks too high. Check the amount.'); return; }
    run(item.id, () => counterOffer(item.id, rate), () => {
      toast.success(`Counter drafted at $${rate.toLocaleString('en-US')}. Review it before sending.`);
      fetchData();
    }, 'Could not draft the counter offer.');
  };

  const onRefresh = async () => { setRefreshing(true); await fetchData(); setRefreshing(false); };

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: 120 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        showsVerticalScrollIndicator={false}
      >
        <PageHeader
          eyebrow="Waiting on you"
          title="Approvals"
          subtitle={items.length ? `${items.length} drafted ${items.length === 1 ? 'reply' : 'replies'} to review` : undefined}
        />
        {stale ? <Notice>Can&apos;t reach the server. Showing the last list.</Notice> : null}
        {loading ? <ListSkeleton count={3} />
          : error ? <ErrorRetry message="Could not load approvals." onRetry={fetchData} />
          : items.length === 0 ? (
            <EmptyState icon={CheckCircle2} title="All clear" body="New broker emails that need a decision will show up here." />
          ) : (
            <View>
              {items.map((item) => (
                <ApprovalCard
                  key={item.id}
                  item={item}
                  busy={busyId === item.id}
                  onApprove={() => approve(item)}
                  onReject={() => reject(item)}
                  onCounter={(r) => counter(item, r)}
                  onPress={() => router.push(`/thread/${item.thread_id}`)}
                />
              ))}
            </View>
          )}
      </ScrollView>
    </Screen>
  );
}
