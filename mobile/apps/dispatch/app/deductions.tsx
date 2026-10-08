import React, { useCallback, useEffect, useState } from 'react';
import { View, StyleSheet, ScrollView, Pressable, ActivityIndicator, KeyboardAvoidingView, Platform, Alert } from 'react-native';
import Text from '../src/components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Plus, Trash2, Receipt, Check } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';

import { colors, fonts } from '../src/constants/theme';
import { Screen, BackBar, PageHeader, SectionLabel, Panel, Field, Chips, Button, EmptyState, GUTTER } from '../src/components/ui';
import { money } from '../src/lib/format';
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
    <Screen>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: insets.bottom + 40 }} keyboardShouldPersistTaps="handled">
          <BackBar label={t('deductions.backLabel', 'Settings')} />
          <PageHeader
            title={t('deductions.title', 'Recurring Deductions')}
            subtitle={t('deductions.intro',
              'Fixed weekly charges recovered from every settlement. The dispatch fee comes off gross first at each driver’s own rate, then actual fleet-card fuel, then these. Anything not listed here is not deducted.')}
          />

          {loading ? (
            <ActivityIndicator color={colors.accent} style={{ marginTop: 32 }} />
          ) : rows.length === 0 ? (
            <Panel>
              <EmptyState icon={Receipt} title={t('deductions.emptyTitle', 'No recurring deductions yet')} body={t('deductions.emptyBody', 'Settlements will apply only the dispatch fee and fuel until you add some.')} />
            </Panel>
          ) : (
            <>
              <Panel>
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
                        hitSlop={8}
                        style={[s.check, row.active && s.checkOn]}
                      >
                        {row.active ? <Check size={13} color={colors.accentInk} /> : null}
                      </Pressable>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={[s.rowLabel, !row.active && s.off]} numberOfLines={1}>{row.label}</Text>
                        <Text style={s.rowScope}>
                          {row.scope === 'driver' ? (drv?.full_name ?? t('deductions.oneDriver', 'One driver')) : t('deductions.allDrivers', 'All drivers')}
                        </Text>
                      </View>
                      <Text style={[s.rowAmount, !row.active && s.off]}>{money(row.amount, { cents: true })}</Text>
                      <Pressable
                        onPress={() => handleDelete(row)}
                        disabled={busy === row.id}
                        hitSlop={10}
                        accessibilityRole="button"
                        accessibilityLabel={t('deductions.remove', 'Remove {{label}}', { label: row.label })}
                      >
                        <Trash2 size={16} color={colors.textTertiary} />
                      </Pressable>
                    </View>
                  );
                })}
              </Panel>
              <View style={s.total}>
                <Text style={s.totalLabel}>{t('deductions.total', 'Total per settlement')}</Text>
                <Text style={s.totalValue}>{money(total, { cents: true })}</Text>
              </View>
            </>
          )}

          <SectionLabel>{t('deductions.addTitle', 'Add a charge')}</SectionLabel>
          <Panel style={{ padding: 16, paddingTop: 4 }}>
            <Field label={t('deductions.name', 'Charge name')} value={label} onChangeText={setLabel} placeholder={t('deductions.namePlaceholder', 'Trailer rental')} />
            <Field label={t('deductions.amount', 'Amount ($)')} prefix="$" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" />
            <Text style={s.label}>{t('deductions.appliesTo', 'Applies to')}</Text>
            <Chips
              value={scope ?? 'all'}
              onChange={(k) => setScope(k === 'all' ? null : k)}
              options={[{ key: 'all', label: t('deductions.allDrivers', 'All drivers') }, ...drivers.map((d) => ({ key: d.id, label: d.full_name }))]}
            />
            <Button
              style={{ marginTop: 16 }}
              icon={Plus}
              label={t('deductions.add', 'Add charge')}
              loading={busy === 'new'}
              disabled={!label.trim() || amount === ''}
              onPress={handleAdd}
            />
            <Text style={s.hint}>{t('deductions.overrideHint', 'A charge set for one driver replaces the all-drivers charge with the same name.')}</Text>
          </Panel>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 13 },
  check: { width: 22, height: 22, borderRadius: 7, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  rowLabel: { fontSize: 15, fontWeight: '600', color: colors.textPrimary },
  off: { color: colors.textTertiary, textDecorationLine: 'line-through' },
  rowScope: { fontSize: 12.5, color: colors.textMuted, marginTop: 2 },
  rowAmount: { fontSize: 15, fontWeight: '600', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  total: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 4, paddingTop: 14 },
  totalLabel: { fontSize: 14, color: colors.textMuted },
  totalValue: { fontFamily: fonts.display, fontSize: 28, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  label: { fontSize: 12.5, color: colors.textMuted, marginTop: 12, marginBottom: 6 },
  hint: { fontSize: 12, color: colors.textTertiary, marginTop: 10, lineHeight: 17 },
});
