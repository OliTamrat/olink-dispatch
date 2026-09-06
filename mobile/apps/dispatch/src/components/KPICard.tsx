import { colors } from '../constants/theme';
import React from 'react';
import { View, StyleSheet, Pressable } from 'react-native';
import Text from './AppText';

interface KPICardProps {
  label: string;
  value: string | number;
  sub?: string;
  icon: React.ReactNode;
  accentColor: string;
  onPress?: () => void;
}

function KPICardInner({ label, value, sub, icon, accentColor, onPress }: KPICardProps) {
  return (
    <Pressable
      // Without onPress this is not a control: it was still swallowing touches
      // and announcing itself as a button that goes nowhere.
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={onPress ? `${label}: ${value}${sub ? `, ${sub}` : ''}` : undefined}
      style={({ pressed }) => [s.card, pressed && onPress && { opacity: 0.85 }]}
      onPress={onPress}
    >
      <View style={[s.iconWrap, { backgroundColor: `${accentColor}15` }]}>
        {icon}
      </View>
      <Text style={s.value}>{value}</Text>
      <Text style={s.label}>{label}</Text>
      {sub ? <Text style={s.sub}>{sub}</Text> : null}
    </Pressable>
  );
}

const s = StyleSheet.create({
  card: {
    flex: 1,
    backgroundColor: colors.card,
    borderRadius: 16,
    padding: 16,
    borderWidth: 0.5,
    borderColor: colors.border,
    minWidth: 140,
  },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  value: {
    fontSize: 28,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.5,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
    marginTop: 2,
    letterSpacing: 0.2,
  },
  sub: {
    fontSize: 11,
    color: colors.textTertiary,
    marginTop: 2,
    fontWeight: '500',
  },
});

export default React.memo(KPICardInner);
