import React, { useCallback, useEffect, useState } from 'react';
import { View, StyleSheet, ScrollView, Pressable, TextInput, ActivityIndicator, KeyboardAvoidingView, Platform, Alert } from 'react-native';
import Text from '../src/components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { ArrowLeft, Plus, Trash2, Receipt, Check } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';

import { colors } from '../src/constants/theme';
import { toast } from '../src/components/Toast';
import {
  getRecurringDeductions, createRecurringDeduction,
  updateRecurringDeduction, deleteRecurringDeduction,
  getDrivers, type RecurringDeduction,
} from '../src/services/operator';
import type { Driver } from '../src/types';

/**
 * Recurring deductions — the carrier's real fixed weekly charges.
 *
 * Settlements read these rather than generating expense lines, so this screen
 * is the only place the amounts can be set. Anything not listed here is not
 * deducted, which is deliberate: an invented line is money off a driver's pay.
 */
export default function DeductionsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useTranslation();

  const [rows, setRows] = useState<RecurringDeduction[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState('');
  const [scope, setScope] = useState<string | null>(null);   // null = all drivers

  const load = useCallback(async () => {
    try {
      const [d, drv] = await Promise.all([getRecurringDeductions(), getDrivers()]);
      setRows(d);
      setDrivers(drv);
    } catch {
      toast.error(t('deductions.loadFailed', 'Could not load deductions'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { load(); }, [load]);

  const total = rows.filter((r) => r.active).reduce((sum, r) => sum + r.amount, 0);

  const handleAdd = async () => {
    const name = label.trim();
    const value = Number(amount);
    if (!name || !Number.isFinite(value) || value < 0) return;
    setBusy('new');
    try {
      const created = await createRecurringDeduction({ label: name, amount: value, driver_id: scope });
      setRows((r) => [...r, created].sort((a, b) => a.label.localeCompare(b.label)));
      setLabel(''); setAmount(''); setScope(null);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {
      toast.error(t('deductions.addFailed', 'Could not add that charge'));
    } finally { setBusy(null); }
  };

  const handleToggle = async (row: RecurringDeduction) => {
    setBusy(row.id);
    try {
      const updated = await updateRecurringDeduction(row.id, { active: !row.active });
      setRows((r) => r.map((x) => (x.id === row.id ? updated : x)));
    } catch {
      toast.error(t('deductions.updateFailed', 'Could not update that charge'));
    } finally { setBusy(null); }
  };

  const handleDelete = (row: RecurringDeduction) => {
    // Destructive and not undoable — confirm, per the app's alert convention.
    Alert.alert(
      t('deductions.removeTitle', 'Remove charge?'),
      t('deductions.removeBody', '{{label}} will no longer be deducted from settlements.', { label: row.label }),
      [
        { text: t('common.cancel', 'Cancel'), style: 'cancel' },
        {
          text: t('common.remove', 'Remove'),
          style: 'destructive',
          onPress: async () => {
            setBusy(row.id);
            try {
              await deleteRecurringDeduction(row.id);
              setRows((r) => r.filter((x) => x.id !== row.id));
            } catch {
              toast.error(t('deductions.removeFailed', 'Could not remove that charge'));
            } finally { setBusy(null); }
          },
        },
      ],
    );
  };

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityLabel={t('common.back', 'Back')}>
          <ArrowLeft size={22} color={colors.textPrimary} />
        </Pressable>
        <Text style={s.headerTitle}>{t('deductions.title', 'Recurring Deductions')}</Text>
        <View style={{ width: 22 }} />
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 32 }}>
          <Text style={s.intro}>
            {t('deductions.intro',
              'Fixed weekly charges recovered from every settlement. The dispatch fee comes off gross first at each driver’s own rate, then actual fleet-card fuel, then these. Anything not listed here is not deducted.')}
          </Text>

          {loading ? (
            <ActivityIndicator color={colors.brandLight} style={{ marginTop: 32 }} />
          ) : rows.length === 0 ? (
            <View style={s.empty}>
              <Receipt size={22} color={colors.textTertiary} />
              <Text style={s.emptyTitle}>{t('deductions.emptyTitle', 'No recurring deductions yet')}</Text>
              <Text style={s.emptyBody}>
                {t('deductions.emptyBody', 'Settlements will apply only the dispatch fee and fuel until you add some.')}
              </Text>
            </View>
          ) : (
            <View style={s.card}>
              {rows.map((row) => {
                const drv = drivers.find((d) => d.id === row.driver_id);
                return (
                  <View key={row.id} style={s.row}>
                    <Pressable
                      onPress={() => handleToggle(row)}
                      disabled={busy === row.id}
                      accessibilityRole="switch"
                      accessibilityState={{ checked: row.active }}
                      accessibilityLabel={row.label}
                      style={[s.check, row.active && s.checkOn]}
                    >
                      {row.active && <Check size={13} color={colors.white} />}
                    </Pressable>

                    <View style={{ flex: 1 }}>
                      <Text style={[s.rowLabel, !row.active && s.rowLabelOff]} numberOfLines={1}>
                        {row.label}
                      </Text>
                      <Text style={s.rowScope}>
                        {row.scope === 'driver'
                          ? (drv?.full_name ?? t('deductions.oneDriver', 'One driver'))
                          : t('deductions.allDrivers', 'All drivers')}
                      </Text>
                    </View>

                    <Text style={[s.rowAmount, !row.active && s.rowLabelOff]}>
                      ${row.amount.toFixed(2)}
                    </Text>

                    <Pressable
                      onPress={() => handleDelete(row)}
                      disabled={busy === row.id}
                      hitSlop={10}
                      accessibilityLabel={t('deductions.remove', 'Remove {{label}}', { label: row.label })}
                    >
                      <Trash2 size={16} color={colors.textTertiary} />
                    </Pressable>
                  </View>
                );
              })}

              <View style={s.totalRow}>
                <Text style={s.totalLabel}>{t('deductions.total', 'Total per settlement')}</Text>
                <Text style={s.totalValue}>${total.toFixed(2)}</Text>
              </View>
            </View>
          )}

          {/* Add */}
          <Text style={s.sectionTitle}>{t('deductions.addTitle', 'Add a charge')}</Text>
          <View style={s.card}>
            <Text style={s.inputLabel}>{t('deductions.name', 'Charge name')}</Text>
            <TextInput
              style={s.input} value={label} onChangeText={setLabel}
              placeholder={t('deductions.namePlaceholder', 'Trailer rental')}
              placeholderTextColor={colors.textTertiary}
            />
            <Text style={s.inputLabel}>{t('deductions.amount', 'Amount ($)')}</Text>
            <TextInput
              style={s.input} value={amount} onChangeText={setAmount}
              keyboardType="decimal-pad" placeholder="0.00"
              placeholderTextColor={colors.textTertiary}
            />
            <Text style={s.inputLabel}>{t('deductions.appliesTo', 'Applies to')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 4 }}>
              <Pressable
                onPress={() => setScope(null)}
                style={[s.chip, scope === null && s.chipOn]}
                accessibilityRole="button"
              >
                <Text style={[s.chipText, scope === null && s.chipTextOn]}>
                  {t('deductions.allDrivers', 'All drivers')}
                </Text>
              </Pressable>
              {drivers.map((d) => (
                <Pressable
                  key={d.id}
                  onPress={() => setScope(d.id)}
                  style={[s.chip, scope === d.id && s.chipOn]}
                  accessibilityRole="button"
                >
                  <Text style={[s.chipText, scope === d.id && s.chipTextOn]}>{d.full_name}</Text>
                </Pressable>
              ))}
            </ScrollView>

            <Pressable
              onPress={handleAdd}
              disabled={!label.trim() || amount === '' || busy === 'new'}
              style={({ pressed }) => [
                s.addBtn,
                (!label.trim() || amount === '' || busy === 'new') && { opacity: 0.4 },
                pressed && { opacity: 0.7 },
              ]}
            >
              <Plus size={16} color={colors.white} />
              <Text style={s.addBtnText}>{t('deductions.add', 'Add charge')}</Text>
            </Pressable>

            <Text style={s.hint}>
              {t('deductions.overrideHint',
                'A charge set for one driver replaces the all-drivers charge with the same name.')}
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  headerTitle: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  intro: { fontSize: 13, lineHeight: 19, color: colors.textMuted, marginBottom: 16 },

  card: { backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 14 },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingVertical: 10, borderBottomWidth: 0.5, borderBottomColor: colors.border,
  },
  check: {
    width: 22, height: 22, borderRadius: 6, borderWidth: 1.5,
    borderColor: colors.border, alignItems: 'center', justifyContent: 'center',
  },
  checkOn: { backgroundColor: colors.brand, borderColor: colors.brand },
  rowLabel: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  rowLabelOff: { color: colors.textTertiary, textDecorationLine: 'line-through' },
  rowScope: { fontSize: 11, color: colors.textTertiary, marginTop: 2 },
  rowAmount: { fontSize: 15, fontWeight: '700', color: colors.textPrimary },

  totalRow: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 12, marginTop: 2 },
  totalLabel: { fontSize: 13, fontWeight: '600', color: colors.textMuted },
  totalValue: { fontSize: 17, fontWeight: '800', color: colors.textPrimary },

  empty: { alignItems: 'center', paddingVertical: 36, gap: 6 },
  emptyTitle: { fontSize: 14, fontWeight: '600', color: colors.textSecondary },
  emptyBody: { fontSize: 12, color: colors.textTertiary, textAlign: 'center', paddingHorizontal: 24 },

  sectionTitle: { fontSize: 14, fontWeight: '800', color: colors.textSecondary, marginTop: 24, marginBottom: 8, letterSpacing: 0.3 },
  inputLabel: { fontSize: 12, color: colors.textMuted, marginBottom: 6, marginTop: 8 },
  input: {
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
    borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10,
    fontSize: 14, color: colors.textPrimary,
  },
  chip: {
    paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, marginRight: 8,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
  },
  chipOn: { backgroundColor: 'rgba(124,58,237,0.15)', borderColor: colors.brand },
  chipText: { fontSize: 12, color: colors.textMuted },
  chipTextOn: { color: colors.brandLight, fontWeight: '700' },

  addBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    backgroundColor: colors.brand, borderRadius: 10, paddingVertical: 13, marginTop: 14,
  },
  addBtnText: { fontSize: 14, fontWeight: '700', color: colors.white },
  hint: { fontSize: 11, color: colors.textTertiary, marginTop: 10, lineHeight: 16 },
});
