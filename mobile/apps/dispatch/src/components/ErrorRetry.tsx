import { colors } from '../constants/theme';
import React from 'react';
import { View, StyleSheet, Pressable } from 'react-native';
import Text from './AppText';
import { AlertTriangle, RefreshCw, WifiOff } from 'lucide-react-native';

interface ErrorRetryProps {
  message?: string;
  onRetry: () => void;
  isNetwork?: boolean;
}

export default function ErrorRetry({ message, onRetry, isNetwork }: ErrorRetryProps) {
  const Icon = isNetwork ? WifiOff : AlertTriangle;
  return (
    <View style={s.container}>
      <Icon size={28} color={colors.error} />
      <Text style={s.title}>{isNetwork ? 'No Connection' : 'Something went wrong'}</Text>
      <Text style={s.message}>{message || (isNetwork ? 'Check your internet connection and try again.' : 'Failed to load data. Please try again.')}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Retry" style={({ pressed }) => [s.retryBtn, pressed && { opacity: 0.8 }]} onPress={onRetry}>
        <RefreshCw size={14} color={colors.white} />
        <Text style={s.retryText}>Retry</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  container: { alignItems: 'center', paddingVertical: 48, paddingHorizontal: 32, gap: 8 },
  title: { fontSize: 18, fontWeight: '700', color: colors.textPrimary },
  message: { fontSize: 14, color: colors.textMuted, textAlign: 'center', lineHeight: 20 },
  retryBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.brand, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 12, marginTop: 8 },
  retryText: { fontSize: 14, fontWeight: '700', color: colors.white },
});
