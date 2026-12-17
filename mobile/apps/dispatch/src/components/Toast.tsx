/**
 * Non-blocking toast notifications — replaces Alert.alert for transient
 * success/error/info feedback so confirmations never interrupt the flow.
 * Destructive confirmations (delete, sign out) intentionally stay as Alerts.
 *
 * Usage:  toast.success('Load created')  ·  toast.error('Upload failed')
 * A <Toaster /> host is mounted in the root layout, and another inside every
 * Sheet: a native modal covers the root host, so a toast sent from inside a
 * sheet would otherwise play out of sight. The host mounted last (the one on
 * top) shows the toast.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import Text from './AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { CheckCircle2, AlertCircle, Info } from 'lucide-react-native';
import { colors } from '../constants/theme';

type Kind = 'success' | 'error' | 'info';
interface Msg { id: number; text: string; kind: Kind }

interface Host { show: (msg: Msg) => void; hide: (id: number) => void }
const hosts: Host[] = [];
let nextId = 1;

function emit(text: string, kind: Kind) {
  const host = hosts[hosts.length - 1];
  if (!host) return;
  Haptics.notificationAsync(
    kind === 'error' ? Haptics.NotificationFeedbackType.Error : Haptics.NotificationFeedbackType.Success,
  );
  host.show({ id: nextId++, text, kind });
}

export const toast = {
  success: (text: string) => emit(text, 'success'),
  error: (text: string) => emit(text, 'error'),
  info: (text: string) => emit(text, 'info'),
};

const KIND_META: Record<Kind, { color: string; Icon: typeof CheckCircle2 }> = {
  success: { color: colors.success, Icon: CheckCircle2 },
  error: { color: colors.error, Icon: AlertCircle },
  info: { color: colors.accent, Icon: Info },
};

function ToastItem({ msg, onDone }: { msg: Msg; onDone: (id: number) => void }) {
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(anim, { toValue: 1, useNativeDriver: true, damping: 16, stiffness: 180 }).start();
    const t = setTimeout(() => {
      Animated.timing(anim, { toValue: 0, duration: 180, useNativeDriver: true }).start(() => onDone(msg.id));
    }, 2600);
    return () => clearTimeout(t);
  }, []);
  const { color, Icon } = KIND_META[msg.kind];
  return (
    <Animated.View
      accessibilityLiveRegion="polite"
      style={[s.toast, {
        opacity: anim,
        transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-16, 0] }) }],
      }]}
    >
      <Icon size={16} color={color} />
      <Text style={s.text} numberOfLines={2}>{msg.text}</Text>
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
    <View pointerEvents="none" style={[s.host, { top: top ?? insets.top + 8 }]}>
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
  text: { fontSize: 15, fontWeight: '600', color: colors.textPrimary, flexShrink: 1 },
});
