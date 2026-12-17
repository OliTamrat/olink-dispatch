import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, ScrollView, StyleSheet, Pressable, TextInput, KeyboardAvoidingView, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import * as Haptics from 'expo-haptics';
import { Check, AlertTriangle } from 'lucide-react-native';
import Text from '../../src/components/AppText';
import { colors, fonts } from '../../src/constants/theme';
import { Screen, BackBar, Button, EmptyState, SectionLabel, Panel, InfoRow, GUTTER } from '../../src/components/ui';
import { ListSkeleton, ErrorRetry } from '../../src/components/ListKit';
import StatusBadge from '../../src/components/StatusBadge';
import { toast } from '../../src/components/Toast';
import { getApprovals, approveItem, rejectItem, editDraft, counterOffer } from '../../src/services/operator';
import { readSummary, intentLabel, cleanSubject } from '../../src/lib/approvalText';
import { timeAgo } from '../../src/lib/format';
import type { ApprovalItem } from '../../src/types';
import RateConCard, { type RateConContext } from '../../src/components/RateConCard';
import FraudCard, { needsFraudCheck, type FraudContext } from '../../src/components/FraudCard';

const detail = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || fallback;

/**
 * One decision (ADR-0020): the question as the title, warnings as one
 * sentence each, the whole draft at reading size, and the three answers
 * pinned within thumb reach.
 */
export default function ApprovalScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useTranslation();
  const [item, setItem] = useState<ApprovalItem | null>(null);
  const [missing, setMissing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [countering, setCountering] = useState(false);
  const [rate, setRate] = useState('');
  const [busy, setBusy] = useState<'send' | 'reject' | 'save' | 'counter' | null>(null);
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    try {
      const found = (await getApprovals()).find((a) => a.id === id) ?? null;
      setItem(found); setMissing(!found); setFailed(false);
      if (found) setDraft(found.draft_reply ?? '');
    } catch { setFailed(true); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const act = async (kind: 'send' | 'reject' | 'save' | 'counter', fn: () => Promise<unknown>, ok: () => void, fail: string) => {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(kind);
    try { await fn(); ok(); }
    catch (err) { toast.error(detail(err, fail)); }
    finally { inFlight.current = false; setBusy(null); }
  };

  if (!item) {
    return (
      <Screen>
        <View style={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER }}>
          <BackBar label={t('inbox.title', 'Inbox')} />
          {failed
            ? <ErrorRetry message={t('v5more.approval.loadFailed', 'Could not load this draft.')} onRetry={() => { setFailed(false); load(); }} />
            : missing
              ? <EmptyState icon={Check} title={t('approval.gone', 'Already handled')} body={t('approval.goneBody', 'This draft was sent or rejected, maybe from another device.')} />
              : <View style={{ marginTop: 16, gap: 12 }}><ListSkeleton count={2} /><ListSkeleton count={3} /></View>}
        </View>
      </Screen>
    );
  }

  const { flags, notes } = readSummary(item, t);
  const fctx = (item.context ?? {}) as FraudContext;
  const isWarning = fctx.source === 'fraud_shield';
  const mustCheck = needsFraudCheck(fctx);
  const fraudChecked = () => setItem({ ...item, context: { ...(item.context ?? {}), fraud_checked_at: new Date().toISOString() } });
  const fraudClosed = (verdict: 'safe' | 'fraud', blocked: string | null) => {
    if (verdict === 'fraud') {
      toast.info(blocked
        ? t('fraud.closedFraudDomain', 'Marked as fraud. New mail from {{domain}} will be flagged.', { domain: blocked })
        : t('fraud.closedFraud', 'Marked as fraud. Nothing was sent.'));
    } else {
      toast.info(t('fraud.closedReal', 'Marked as real. Nothing was sent.'));
    }
    router.back();
  };
  const send = () => act('send', async () => {
    if (editing && draft.trim() !== (item.draft_reply ?? '').trim()) await editDraft(item.id, draft.trim());
    await approveItem(item.id);
  }, () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    toast.success(t('inbox.sent', 'Reply sent to {{email}}', { email: item.broker_email }));
    router.back();
  }, t('inbox.sendFailed', 'Could not send the reply. Try again.'));

  const reject = () => act('reject', () => rejectItem(item.id), () => {
    toast.info(t('inbox.rejected', 'Draft rejected. Nothing was sent.'));
    router.back();
  }, t('inbox.rejectFailed', 'Could not reject the draft. Try again.'));

  const counter = () => {
    const n = parseInt(rate, 10);
    if (isNaN(n) || n <= 0) return;
    if (n > 50000) { toast.error(t('approval.rateTooHigh', 'That rate looks too high. Check the amount.')); return; }
    act('counter', () => counterOffer(item.id, n), () => {
      toast.success(t('approval.counterDrafted', 'Counter drafted. Review it before sending.'));
      setCountering(false); setRate(''); load();
    }, t('approval.counterFailed', 'Could not draft the counter offer.'));
  };

  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: 24, gap: 18 }}>
          <BackBar label={t('inbox.title', 'Inbox')} />

          <View style={{ gap: 10 }}>
            <View style={s.chips}>
              <StatusBadge status={item.intent} label={intentLabel(item.intent, t)} color={item.intent === 'load_offer' ? colors.accent : colors.info} />
              <StatusBadge status="age" label={t('approval.ago', '{{time}} ago', { time: timeAgo(item.created_at) })} color={colors.textMuted} />
            </View>
            <Text style={s.title}>{cleanSubject(item.subject, t)}</Text>
            <Text style={s.from}>{item.broker_email}</Text>
          </View>

          {flags.map((f, i) => (
            <View key={i} style={s.flag}>
              <AlertTriangle size={20} color={colors.warning} />
              <Text style={s.flagText}>
                <Text style={{ color: colors.warning, fontWeight: '700' }}>{f.kind === 'new_broker' ? t('inbox.newBroker', 'New broker') + '. ' : ''}</Text>
                {f.text}
              </Text>
            </View>
          ))}
          {notes.map((n, i) => <Text key={i} style={s.note}>{n}</Text>)}

          <FraudCard key={`fraud-${item.id}`} approvalId={item.id} ctx={fctx} onChecked={fraudChecked} onClosed={fraudClosed} />

          {(item.context as RateConContext | null)?.source === 'pdf' && (
            <RateConCard ctx={item.context as RateConContext} locked={mustCheck} onDone={() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)} />
          )}

          <View>
            <SectionLabel style={{ marginTop: 0 }}>{t('v5more.approval.about', 'About this email')}</SectionLabel>
            <Panel>
              <InfoRow label={t('v5more.approval.from', 'From')} value={item.broker_email} />
              <InfoRow label={t('v5more.approval.type', 'Type')} value={intentLabel(item.intent, t)} />
              <InfoRow label={t('v5more.approval.received', 'Received')} value={new Date(item.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} />
            </Panel>
          </View>

          {isWarning ? (
            <Pressable accessibilityRole="link" style={{ minHeight: 44, justifyContent: 'center' }} onPress={() => router.push(`/thread/${item.thread_id}`)}>
              <Text style={s.link}>{t('approval.original', 'Show the original email')}</Text>
            </Pressable>
          ) : (
          <View style={{ gap: 8 }}>
            <View style={s.labelRow}>
              <Text style={s.label}>{t('approval.yourReply', 'Your reply')}</Text>
              {!editing ? (
                <Pressable accessibilityRole="button" hitSlop={10} onPress={() => setEditing(true)}>
                  <Text style={s.link}>{t('approval.edit', 'Edit')}</Text>
                </Pressable>
              ) : null}
            </View>
            {editing ? (
              <TextInput
                multiline
                value={draft}
                onChangeText={setDraft}
                style={[s.draft, s.draftInput]}
                accessibilityLabel={t('approval.yourReply', 'Your reply')}
                autoFocus
              />
            ) : (
              <Text style={s.draft}>{item.draft_reply || t('approval.noDraft', 'No draft was written for this email.')}</Text>
            )}
            <Pressable accessibilityRole="link" style={{ minHeight: 44, justifyContent: 'center' }} onPress={() => router.push(`/thread/${item.thread_id}`)}>
              <Text style={s.link}>{t('approval.original', 'Show the original email')}</Text>
            </Pressable>
          </View>
          )}

          {item.intent === 'load_offer' && !isWarning ? (
            countering ? (
              <View style={s.counterRow}>
                <Text style={s.dollar}>$</Text>
                <TextInput
                  style={s.counterInput}
                  placeholder={t('approval.counterRate', 'Counter rate')}
                  placeholderTextColor={colors.textTertiary}
                  keyboardType="number-pad"
                  value={rate}
                  onChangeText={setRate}
                  autoFocus
                  onSubmitEditing={counter}
                  accessibilityLabel={t('approval.counterRate', 'Counter rate')}
                />
                <Button label={t('approval.draftCounter', 'Draft')} onPress={counter} loading={busy === 'counter'} />
              </View>
            ) : (
              <Pressable accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }} onPress={() => setCountering(true)}>
                <Text style={s.link}>{t('approval.counter', 'Counter the rate instead')}</Text>
              </Pressable>
            )
          ) : null}
        </ScrollView>

        {!isWarning && <View style={[s.bar, { paddingBottom: Math.max(insets.bottom, 14) }]}>
          {/* A disabled button is drawn at half strength, so the instruction sits
              above it at full contrast instead of inside it. */}
          {mustCheck ? <Text style={s.mustCheck} accessibilityLiveRegion="polite">{t('fraud.checkFirst', 'Check by phone before sending')}</Text> : null}
          <Button size="lg" icon={Check}
            label={t('approval.send', 'Approve & send')}
            onPress={send} loading={busy === 'send'} disabled={mustCheck || (!!busy && busy !== 'send')} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button style={{ flex: 1 }} variant="secondary" label={editing ? t('approval.cancelEdit', 'Undo edits') : t('approval.editReply', 'Edit reply')}
              onPress={() => { if (editing) { setDraft(item.draft_reply ?? ''); setEditing(false); } else setEditing(true); }} />
            <Button style={{ flex: 1 }} variant="danger" label={t('inbox.reject', 'Reject')} onPress={reject} loading={busy === 'reject'} disabled={!!busy && busy !== 'reject'} />
          </View>
        </View>}
      </KeyboardAvoidingView>
    </Screen>
  );
}

const s = StyleSheet.create({
  mustCheck: { fontSize: 15, fontWeight: '600', color: colors.warning, textAlign: 'center' },
  chips: { flexDirection: 'row', gap: 8 },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 33, color: colors.textPrimary, letterSpacing: -0.4 },
  from: { fontSize: 16, color: colors.textSecondary },
  flag: { flexDirection: 'row', gap: 12, padding: 14, borderRadius: 14, backgroundColor: colors.warningSoft, borderWidth: 0.5, borderColor: colors.warningSoft },
  flagText: { flex: 1, fontSize: 15, lineHeight: 21, color: colors.textBody },
  note: { fontSize: 15, lineHeight: 21, color: colors.textSecondary },
  labelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  label: { fontFamily: fonts.mono, fontSize: 13, letterSpacing: 1.5, textTransform: 'uppercase', color: colors.textMuted },
  draft: { padding: 16, borderRadius: 16, backgroundColor: colors.panel, borderWidth: 0.5, borderColor: colors.border, fontSize: 17, lineHeight: 25, color: colors.textBody },
  draftInput: { minHeight: 200, textAlignVertical: 'top', borderColor: colors.accentLine },
  link: { fontSize: 16, fontWeight: '600', color: colors.accent },
  counterRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 0.5, borderColor: colors.accentLine, borderRadius: 14, paddingLeft: 14, paddingRight: 6, minHeight: 60 },
  dollar: { fontSize: 18, color: colors.textSecondary },
  counterInput: { flex: 1, fontSize: 18, color: colors.textPrimary },
  bar: { paddingHorizontal: GUTTER, paddingTop: 12, gap: 10, borderTopWidth: 0.5, borderTopColor: colors.border, backgroundColor: colors.bg },
});
