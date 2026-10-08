import { colors, fonts } from '../constants/theme';
import React, { useState } from 'react';
import { View, StyleSheet, Pressable, TextInput } from 'react-native';
import Text from './AppText';
import { Check, X, Send } from 'lucide-react-native';
import { Button, IntentTile, intentStyle } from './ui';
import { timeAgo } from '../lib/format';
import type { ApprovalItem } from '../types';

interface ApprovalCardProps {
  item: ApprovalItem;
  onApprove: () => void;
  onReject: () => void;
  onPress?: () => void;
  /** Load offers only: draft a counter at this rate. */
  onCounter?: (rate: number) => void;
  /** Home shows the one item that needs you with an accent edge. */
  highlight?: boolean;
  busy?: boolean;
}

const INTENT_LABEL: Record<string, string> = {
  load_offer: 'Load offer',
  rate_confirmation: 'Rate confirmation',
  info_request: 'Info request',
  check_call: 'Check call',
  document_request: 'Document request',
};

/**
 * One drafted reply waiting on the dispatcher (Blue Hour, ADR-0017): what
 * came in, what the agent suggests, the draft itself, and the two actions.
 * Approving sends mail on the carrier's behalf, so it is the filled button.
 */
function ApprovalCardInner({ item, onApprove, onReject, onPress, onCounter, highlight, busy }: ApprovalCardProps) {
  const [countering, setCountering] = useState(false);
  const [rate, setRate] = useState('');
  const intent = INTENT_LABEL[item.intent] ?? (item.intent ? item.intent.replace(/_/g, ' ') : 'Review');

  const submitCounter = () => {
    const n = parseInt(rate, 10);
    if (!onCounter || isNaN(n) || n <= 0) return;
    onCounter(n);
    setCountering(false);
    setRate('');
  };

  return (
    <View style={[s.card, highlight && s.cardHighlight]}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Open thread: ${item.subject}`} onPress={onPress} disabled={!onPress}>
        <View style={s.top}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <IntentTile intent={item.intent} size={26} />
            <Text style={[s.intent, { color: intentStyle(item.intent).color }]}>{intent}</Text>
          </View>
          <Text style={s.time}>{timeAgo(item.created_at)} ago</Text>
        </View>
        <Text style={s.subject} numberOfLines={2}>{item.subject}</Text>
        <Text style={s.broker} numberOfLines={1}>{item.broker_email}</Text>
        {item.action_summary ? <Text style={s.summary}>{item.action_summary}</Text> : null}
        {item.draft_reply ? (
          <View style={s.draft}>
            <Text style={s.draftLabel}>Draft reply</Text>
            <Text style={s.draftText} numberOfLines={3}>{item.draft_reply}</Text>
          </View>
        ) : null}
      </Pressable>

      {countering ? (
        <View style={s.counterRow}>
          <Text style={s.dollar}>$</Text>
          <TextInput
            style={s.counterInput}
            placeholder="Counter rate"
            placeholderTextColor={colors.textTertiary}
            keyboardType="number-pad"
            value={rate}
            onChangeText={setRate}
            autoFocus
            onSubmitEditing={submitCounter}
            accessibilityLabel="Counter rate in dollars"
          />
          <Pressable accessibilityRole="button" accessibilityLabel="Draft counter offer" style={s.counterSend} onPress={submitCounter}>
            <Send size={15} color={colors.accentInk} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Cancel counter offer" hitSlop={10} onPress={() => { setCountering(false); setRate(''); }}>
            <X size={18} color={colors.textMuted} />
          </Pressable>
        </View>
      ) : null}

      {/* One filled button, the other choices as quiet links (Kintale's "Or choose"). */}
      <Button
        label="Approve & send"
        icon={Check}
        onPress={onApprove}
        loading={busy}
        accessibilityLabel={`Approve and send reply to ${item.subject}`}
      />
      <View style={s.links}>
        <Text style={s.linkLead}>Or</Text>
        {onCounter && item.intent === 'load_offer' && !countering ? (
          <>
            <Pressable accessibilityRole="button" accessibilityLabel={`Counter ${item.subject}`} hitSlop={8} disabled={busy} onPress={() => setCountering(true)}>
              <Text style={s.link}>counter the rate</Text>
            </Pressable>
            <Text style={s.linkLead}>·</Text>
          </>
        ) : null}
        <Pressable accessibilityRole="button" accessibilityLabel={`Reject reply to ${item.subject}`} hitSlop={8} disabled={busy} onPress={onReject}>
          <Text style={[s.link, s.linkDanger]}>reject</Text>
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: colors.panel, borderRadius: 16, borderWidth: 0.5, borderColor: colors.border, padding: 16, marginBottom: 12, gap: 12 },
  cardHighlight: { borderColor: colors.accentLine, backgroundColor: colors.accentSoft },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  intent: { fontFamily: fonts.mono, fontSize: 11.5, letterSpacing: 1.4, textTransform: 'uppercase', color: colors.accent },
  time: { fontSize: 13, color: colors.textTertiary },
  subject: { fontFamily: fonts.display, fontSize: 24, color: colors.textPrimary, lineHeight: 27 },
  broker: { fontSize: 14, color: colors.textMuted, marginTop: 3 },
  summary: { fontSize: 14.5, color: colors.textBody, lineHeight: 19, marginTop: 10 },
  draft: { marginTop: 12, borderLeftWidth: 2, borderLeftColor: colors.accentLine, paddingLeft: 12, gap: 3 },
  draftLabel: { fontFamily: fonts.mono, fontSize: 11, letterSpacing: 1.3, textTransform: 'uppercase', color: colors.textTertiary },
  draftText: { fontSize: 14, color: colors.textMuted, lineHeight: 19 },
  counterRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 0.5, borderColor: colors.accentLine, borderRadius: 12, paddingLeft: 14, paddingRight: 10, height: 48 },
  dollar: { fontSize: 17, color: colors.textMuted },
  counterInput: { flex: 1, fontSize: 17, color: colors.textPrimary, fontVariant: ['lining-nums'] },
  counterSend: { width: 34, height: 34, borderRadius: 10, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  links: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  linkLead: { fontSize: 14.5, color: colors.textMuted },
  link: { fontSize: 14.5, color: colors.accent, fontWeight: '500' },
  linkDanger: { color: colors.error },
});

export default React.memo(ApprovalCardInner);
