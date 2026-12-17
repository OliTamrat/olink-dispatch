import { colors, fonts } from '../constants/theme';
import React, { forwardRef, useImperativeHandle } from 'react';
import { View, StyleSheet, Pressable, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue, useAnimatedStyle, withSpring, withTiming, runOnJS, interpolate, Extrapolation,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Mail, ShieldAlert, Users, Reply } from 'lucide-react-native';
import Text from './AppText';
import { intentStyle } from './ui';
import { cityOf } from './ListKit';
import { shortDay } from './LoadCard';
import { readSummary, intentLabel, cleanSubject } from '../lib/approvalText';
import { needsFraudCheck, type FraudContext } from './FraudCard';
import { toast } from './Toast';
import { money, timeAgo } from '../lib/format';
import type { ApprovalItem } from '../types';

/* ── What the agent extracted, read defensively ─────────────────────────── */

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v.replace(/[$,]/g, '')))) return Number(v.replace(/[$,]/g, ''));
  return null;
};

export interface ApprovalFacts {
  lane: string | null;
  rate: number | null;
  miles: number | null;
  rpm: number | null;
  pickup: string | null;
  counter: number | null;
  /** null = the agent did not check; [] = it checked and nobody is free. */
  freeDrivers: string[] | null;
}

/**
 * Load offers and rate confirmations carry what the agent read from the
 * email in `context.load_data` (origin_city, destination_city, rate_usd,
 * miles, pickup_date) plus `counter_rate` and `available_drivers`. Anything
 * missing stays null; nothing is guessed.
 */
export function approvalFacts(item: Pick<ApprovalItem, 'context'>): ApprovalFacts {
  const ctx = (item.context ?? {}) as Record<string, unknown>;
  const ld = (ctx.load_data && typeof ctx.load_data === 'object' ? ctx.load_data : {}) as Record<string, unknown>;
  const origin = str(ld.origin_city);
  const dest = str(ld.destination_city);
  const rate = num(ld.rate_usd);
  const miles = num(ld.miles);
  const pickupRaw = str(ld.pickup_date);
  const pickup = pickupRaw ? (shortDay(pickupRaw) ?? pickupRaw) : null;
  const drivers = Array.isArray(ctx.available_drivers)
    ? (ctx.available_drivers as unknown[]).map((d) => (d && typeof d === 'object' ? str((d as Record<string, unknown>).name) : null)).filter((x): x is string => !!x)
    : null;
  return {
    lane: origin && dest ? `${cityOf(origin)} → ${cityOf(dest)}` : null,
    rate,
    miles,
    rpm: rate && miles && miles > 0 ? rate / miles : null,
    pickup,
    counter: num(ctx.counter_rate),
    freeDrivers: drivers,
  };
}

/** The headline of a waiting item: the lane when the agent read one, else the cleaned subject. */
export function approvalTitle(item: ApprovalItem, t: TFunction): string {
  return approvalFacts(item).lane ?? cleanSubject(item.subject, t);
}

/* ── The swipe card ─────────────────────────────────────────────────────── */

export interface DeckCardHandle {
  /** Throw the card off screen: 1 = send, -1 = reject. */
  fling: (dir: 1 | -1) => void;
}

interface DeckCardProps {
  item: ApprovalItem;
  /** 0 = the top card, which takes the swipe; 1 and 2 sit behind it. */
  depth: number;
  onSend: () => void;
  onReject: () => void;
  onOpen: () => void;
}

const THRESHOLD = 110;

/**
 * One thing waiting on the dispatcher, as a card in the Command deck (v5).
 * Swipe right to approve and send the drafted reply, left to reject it, tap
 * to open the whole draft. Sending is real mail to a broker, so the card
 * only leaves after a clear swipe past the threshold, with a haptic at the
 * point of no return, and screen readers get the same two actions by name.
 */
const DeckCard = forwardRef<DeckCardHandle, DeckCardProps>(function DeckCard({ item, depth, onSend, onReject, onOpen }, ref) {
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const x = useSharedValue(0);
  const armed = useSharedValue(0);
  const active = depth === 0;
  const facts = approvalFacts(item);
  const { flags } = readSummary(item, t);
  const intent = intentStyle(item.intent);
  const off = width * 1.4;
  // A serious fraud warning nobody has checked by phone: the reply can't be
  // sent from the deck. A send swipe opens the email so they can check first.
  const mustCheck = needsFraudCheck(item.context as FraudContext | null);

  const buzz = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  const fire = (dir: number) => { if (dir > 0) onSend(); else onReject(); };
  const checkFirst = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    toast.info(t('fraud.checkFirst', 'Check by phone before sending'));
    onOpen();
  };

  useImperativeHandle(ref, () => ({
    fling: (dir) => {
      if (dir > 0 && mustCheck) { checkFirst(); return; }
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      x.value = withTiming(dir * off, { duration: 260 }, (done) => { if (done) runOnJS(fire)(dir); });
    },
  }));

  const pan = Gesture.Pan()
    .enabled(active)
    .activeOffsetX([-12, 12])
    .failOffsetY([-16, 16])
    .onUpdate((e) => {
      x.value = e.translationX;
      const side = e.translationX >= THRESHOLD ? 1 : e.translationX <= -THRESHOLD ? -1 : 0;
      if (side !== 0 && armed.value !== side) { armed.value = side; runOnJS(buzz)(); }
      else if (side === 0) armed.value = 0;
    })
    .onEnd(() => {
      const v = x.value;
      armed.value = 0;
      if (v >= THRESHOLD && mustCheck) {
        x.value = withSpring(0, { damping: 16, stiffness: 160 });
        runOnJS(checkFirst)();
      } else if (v >= THRESHOLD || v <= -THRESHOLD) {
        const dir = v > 0 ? 1 : -1;
        x.value = withTiming(dir * off, { duration: 220 }, (done) => { if (done) runOnJS(fire)(dir); });
      } else {
        x.value = withSpring(0, { damping: 16, stiffness: 160 });
      }
    });

  const cardStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: depth * 12 },
      { scale: 1 - depth * 0.045 },
      { translateX: x.value },
      { rotate: `${x.value / 18}deg` },
    ],
    opacity: depth === 0 ? 1 : depth === 1 ? 0.75 : 0.45,
  }));
  const yesStyle = useAnimatedStyle(() => ({ opacity: interpolate(x.value, [0, 90], [0, 1], Extrapolation.CLAMP) }));
  const noStyle = useAnimatedStyle(() => ({ opacity: interpolate(x.value, [0, -90], [0, 1], Extrapolation.CLAMP) }));

  const sender = (item.broker_email || '').split('@')[1] || item.broker_email;

  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        style={[s.card, cardStyle]}
        pointerEvents={active ? 'auto' : 'none'}
        importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
        accessibilityElementsHidden={!active}
        accessible={active}
        accessibilityRole="button"
        accessibilityLabel={`${intentLabel(item.intent, t)}: ${approvalTitle(item, t)}, ${item.broker_email}`}
        accessibilityHint={t('inbox.swipeHint', 'Swipe right to send, left to reject')}
        accessibilityActions={[
          { name: 'activate', label: t('v5tabs.command.open', 'Open') },
          { name: 'send', label: t('v5tabs.command.approveSend', 'Approve and send') },
          { name: 'reject', label: t('inbox.reject', 'Reject') },
        ]}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === 'activate') onOpen();
          if (e.nativeEvent.actionName === 'send') { if (mustCheck) checkFirst(); else onSend(); }
          if (e.nativeEvent.actionName === 'reject') onReject();
        }}
      >
        <Pressable onPress={onOpen} disabled={!active} style={s.inner}>
          <Animated.View style={[s.stamp, s.stampYes, yesStyle]} pointerEvents="none">
            <Text style={[s.stampText, { color: colors.success }]}>{t('v5tabs.command.stampSend', 'SEND')}</Text>
          </Animated.View>
          <Animated.View style={[s.stamp, s.stampNo, noStyle]} pointerEvents="none">
            <Text style={[s.stampText, { color: colors.error }]}>{t('v5tabs.command.stampReject', 'REJECT')}</Text>
          </Animated.View>

          <View style={s.top}>
            <Mail size={15} color={colors.textSecondary} />
            <Text style={s.sender} numberOfLines={1}>{sender}</Text>
            <Text style={s.age}>{timeAgo(item.created_at)}</Text>
          </View>
          <View style={s.tags}>
            <View style={[s.tag, { backgroundColor: colors.panelPressed }]}>
              <Text style={[s.tagText, { color: intent.color }]}>{intentLabel(item.intent, t)}</Text>
            </View>
            {mustCheck ? (
              <View style={[s.tag, { backgroundColor: colors.errorSoft }]}>
                <ShieldAlert size={13} color={colors.error} />
                <Text style={[s.tagText, { color: colors.error }]}>{t('fraud.possible', 'Possible fraud')}</Text>
              </View>
            ) : null}
            {flags.length ? (
              <View style={[s.tag, { backgroundColor: colors.warningSoft }]}>
                <ShieldAlert size={13} color={colors.warning} />
                <Text style={[s.tagText, { color: colors.warning }]}>{t('inbox.newBroker', 'New broker')}</Text>
              </View>
            ) : null}
          </View>

          <Text style={s.title} numberOfLines={2}>{approvalTitle(item, t)}</Text>

          {facts.rate != null ? (
            <View style={s.rateRow}>
              <Text style={s.rate}>{money(facts.rate)}</Text>
              <Text style={s.rateSub} numberOfLines={1}>
                {[
                  facts.rpm != null ? t('v5tabs.loads.perMileShort', { v: money(facts.rpm, { cents: true }), defaultValue: '{{v}}/mi' }) : null,
                  facts.miles != null ? t('v5tabs.command.miles', { n: Math.round(facts.miles).toLocaleString('en-US'), defaultValue: '{{n}} mi' }) : null,
                  facts.pickup ? t('v5tabs.command.pickup', { d: facts.pickup, defaultValue: 'Pickup {{d}}' }) : null,
                ].filter(Boolean).join(' · ')}
              </Text>
            </View>
          ) : facts.pickup ? (
            <Text style={s.rateSub}>{t('v5tabs.command.pickup', { d: facts.pickup, defaultValue: 'Pickup {{d}}' })}</Text>
          ) : null}

          {facts.counter != null ? (
            <View style={[s.box, { backgroundColor: colors.accentSoft, borderColor: colors.accentLine }]}>
              <Reply size={15} color={colors.accent} />
              <Text style={s.boxText} numberOfLines={2}>{t('v5tabs.command.counter', { v: money(facts.counter), defaultValue: 'The reply counters at {{v}}' })}</Text>
            </View>
          ) : null}
          {item.intent === 'load_offer' && facts.freeDrivers ? (
            <View style={[s.box, facts.freeDrivers.length
              ? { backgroundColor: colors.successSoft, borderColor: colors.successSoft }
              : { backgroundColor: colors.warningSoft, borderColor: colors.warningSoft }]}
            >
              <Users size={15} color={facts.freeDrivers.length ? colors.success : colors.warning} />
              <Text style={s.boxText} numberOfLines={2}>
                {facts.freeDrivers.length
                  ? t('v5tabs.command.free', { n: facts.freeDrivers.length, names: facts.freeDrivers.slice(0, 2).join(', '), defaultValue: '{{n}} free for this window · {{names}}' })
                  : t('v5tabs.command.noneFree', 'No driver free for this window')}
              </Text>
            </View>
          ) : null}

          <View style={s.draft}>
            <Text style={s.draftLabel}>{item.draft_reply ? t('v5tabs.command.replyReady', 'Reply ready') : t('v5tabs.command.noDraft', 'No reply drafted')}</Text>
            {item.draft_reply ? <Text style={s.draftText} numberOfLines={6}>{item.draft_reply}</Text> : null}
          </View>
        </Pressable>
      </Animated.View>
    </GestureDetector>
  );
});

const s = StyleSheet.create({
  card: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 26, borderWidth: 1, borderColor: colors.line2, backgroundColor: colors.card, overflow: 'hidden' },
  inner: { flex: 1, padding: 18, gap: 10 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sender: { flex: 1, fontSize: 14, color: colors.textSecondary },
  age: { fontFamily: fonts.monoRegular, fontSize: 13, color: colors.textTertiary },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 24, paddingHorizontal: 9, paddingVertical: 2, borderRadius: 12 },
  tagText: { fontSize: 13, fontWeight: '600' },
  title: { fontFamily: fonts.display, fontSize: 25, lineHeight: 30, color: colors.textPrimary, letterSpacing: -0.4 },
  rateRow: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 10 },
  rate: { fontFamily: fonts.display, fontSize: 34, lineHeight: 38, color: colors.textPrimary, fontVariant: ['lining-nums'] },
  rateSub: { flexShrink: 1, fontSize: 14.5, color: colors.textSecondary, fontWeight: '600' },
  box: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, paddingHorizontal: 12, borderRadius: 14, borderWidth: 0.5 },
  boxText: { flex: 1, fontSize: 14, color: colors.textBody },
  draft: { flex: 1, minHeight: 0, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 14, backgroundColor: colors.panel, borderWidth: 0.5, borderColor: colors.border, overflow: 'hidden', gap: 4 },
  draftLabel: { fontFamily: fonts.mono, fontSize: 13, letterSpacing: 1, textTransform: 'uppercase', color: colors.textTertiary },
  draftText: { fontSize: 14.5, lineHeight: 20, color: colors.textMuted },
  stamp: { position: 'absolute', top: 18, zIndex: 2, paddingHorizontal: 12, paddingVertical: 4, borderRadius: 10, borderWidth: 2.5 },
  stampYes: { left: 18, borderColor: colors.success, transform: [{ rotate: '-10deg' }] },
  stampNo: { right: 18, borderColor: colors.error, transform: [{ rotate: '10deg' }] },
  stampText: { fontFamily: fonts.display, fontSize: 18, letterSpacing: 0.4 },
});

export default React.memo(DeckCard);
