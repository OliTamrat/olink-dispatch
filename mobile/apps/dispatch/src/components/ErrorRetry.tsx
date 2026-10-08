import { colors, fonts } from '../constants/theme';
import React from 'react';
import { View, StyleSheet } from 'react-native';
import Text from './AppText';
import { AlertTriangle, RefreshCw, WifiOff } from 'lucide-react-native';
import { Button } from './ui';

interface ErrorRetryProps {
  message?: string;
  onRetry: () => void;
  isNetwork?: boolean;
}

export default function ErrorRetry({ message, onRetry, isNetwork }: ErrorRetryProps) {
  const Icon = isNetwork ? WifiOff : AlertTriangle;
  return (
    <View style={s.container}>
      <Icon size={26} color={colors.warning} strokeWidth={1.6} />
      <Text style={s.title}>{isNetwork ? 'No connection' : 'Something went wrong'}</Text>
      <Text style={s.message}>{message || (isNetwork ? 'Check your connection and try again.' : 'This did not load. Try again.')}</Text>
      <Button label="Try again" variant="secondary" icon={RefreshCw} onPress={onRetry} style={{ marginTop: 10, paddingHorizontal: 22 }} />
    </View>
  );
}

const s = StyleSheet.create({
  container: { alignItems: 'center', paddingVertical: 44, paddingHorizontal: 28, gap: 6 },
  title: { fontFamily: fonts.display, fontSize: 22, color: colors.textPrimary, marginTop: 6 },
  message: { fontSize: 15, color: colors.textMuted, textAlign: 'center', lineHeight: 20 },
});
