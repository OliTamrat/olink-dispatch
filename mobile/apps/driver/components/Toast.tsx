/**
 * Non-blocking toast notifications — replaces Alert.alert for transient
 * success/error/info feedback so confirmations never interrupt the flow.
 * Destructive confirmations (delete, sign out) intentionally stay as Alerts.
 *
 * Usage:  toast.success('Load created')  ·  toast.error('Upload failed')
 * A <Toaster /> host is mounted in the root layout, and another inside every
 * Sheet and modal screen: a native modal covers the root host, so a toast
 * sent from inside one would otherwise play out of sight. The host mounted
 * last (the one on top) shows the toast.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import Text from './AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { CheckCircle2, AlertCircle, Info } from 'lucide-react-native';
import { textSize, colors, touch } from '../lib/theme';

type Kind = 'success' | 'error' | 'info';
interface Action { label: string; onPress: () => void; durationMs: number }
interface Msg { id: number; text: string; kind: Kind; action?: Action }

interface Host { show: (msg: Msg) => void; hide: (id: number) => void }
const hosts: Host[] = [];
let nextId = 1;

function emit(text: string, kind: Kind, action?: Action): number {
  const id = nextId++;
  const host = hosts[hosts.length - 1];
  if (!host) return id;
  Haptics.notificationAsync(
    kind === 'error' ? Haptics.NotificationFeedbackType.Error : Haptics.NotificationFeedbackType.Success,
  );
  host.show({ id, text, kind, action });
  return id;
}

export const toast = {
  success: (text: string) => { emit(text, 'success'); },
  error: (text: string) => { emit(text, 'error'); },
  info: (text: string) => { emit(text, 'info'); },
  /**
   * A toast with one button (e.g. Undo) that stays up for `durationMs`.
   * Returns a function that removes it early (when the action no longer applies).
   */
  action: (text: string, action: { label: string; onPress: () => void; durationMs?: number }): (() => void) => {
    const id = emit(text, 'success', { durationMs: 2600, ...action });
    return () => hosts.forEach((h) => h.hide(id));
  },
};

const KIND_META: Record<Kind, { color: string; Icon: typeof CheckCircle2 }> = {
  success: { color: colors.success, Icon: CheckCircle2 },
  error: { color: colors.error, Icon: AlertCircle },
  info: { color: colors.brandLight, Icon: Info },
};

function ToastItem({ msg, onDone }: { msg: Msg; onDone: (id: number) => void }) {
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(anim, { toValue: 1, useNativeDriver: true, damping: 16, stiffness: 180 }).start();
    const t = setTimeout(() => {
      Animated.timing(anim, { toValue: 0, duration: 180, useNativeDriver: true }).start(() => onDone(msg.id));
    }, msg.action?.durationMs ?? 2600);
    return () => clearTimeout(t);
  }, []);
  const { color, Icon } = KIND_META[msg.kind];
  return (
    <Animated.View
      accessibilityLiveRegion="polite"
      pointerEvents={msg.action ? 'auto' : 'none'}
      style={[s.toast, {
        opacity: anim,
        transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-16, 0] }) }],
      }]}
    >
      <Icon size={16} color={color} />
      <Text style={s.text} numberOfLines={2}>{msg.text}</Text>
      {msg.action ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={msg.action.label}
          hitSlop={8}
          onPress={() => { msg.action?.onPress(); onDone(msg.id); }}
          style={({ pressed }) => [s.action, pressed && { opacity: 0.7 }]}
        >
          <Text style={s.actionText}>{msg.action.label}</Text>
        </Pressable>
      ) : null}
    </Animated.View>
  );
}

export function Toaster({ top }: { top?: number } = {}) {
  const insets = useSafeAreaInsets();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const hostRef = useRef<Host | null>(null);
  useEffect(() => {
    // `live` mirrors msgs without waiting for a render, so a toast sent in the
    // same tap that closes a sheet is not lost when the sheet's host unmounts:
    // whatever is still showing moves to the host underneath.
    let live: Msg[] = [];
    const host: Host = {
      show: (msg) => { live = [...live.slice(-2), msg]; setMsgs(live); },
      hide: (id) => { live = live.filter((x) => x.id !== id); setMsgs(live); },
    };
    hostRef.current = host;
    hosts.push(host);
    return () => {
      const i = hosts.indexOf(host);
      if (i >= 0) hosts.splice(i, 1);
      const under = hosts[hosts.length - 1];
      if (under) live.forEach((m) => under.show(m));
      live = [];
    };
  }, []);
  if (msgs.length === 0) return null;
  return (
    <View pointerEvents="box-none" style={[s.host, { top: top ?? insets.top + 8 }]}>
      {msgs.map((m) => (
        <ToastItem key={m.id} msg={m} onDone={(id) => hostRef.current?.hide(id)} />
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  host: { position: 'absolute', left: 16, right: 16, zIndex: 9999, gap: 8, alignItems: 'center' },
  toast: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: colors.card, borderWidth: 0.5, borderColor: colors.border,
    borderRadius: 100, paddingHorizontal: 16, paddingVertical: 11,
    maxWidth: '100%',
    shadowColor: colors.black, shadowOpacity: 0.4, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 8,
  },
  text: { fontSize: textSize.secondary, fontWeight: '600', color: colors.textPrimary, flexShrink: 1 },
  action: { minHeight: touch.min, minWidth: touch.min, paddingHorizontal: 14, marginVertical: -8, marginRight: -8, borderRadius: 100, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontSize: textSize.secondary, fontWeight: '700', color: colors.accent },
});
