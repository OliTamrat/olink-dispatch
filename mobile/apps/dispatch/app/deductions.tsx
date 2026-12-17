import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, StyleSheet, ScrollView, Pressable, KeyboardAvoidingView, Platform, Alert, RefreshControl } from 'react-native';
import Text from '../src/components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Plus, Trash2, Receipt, Check } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';

import { colors, fonts } from '../src/constants/theme';
import { Screen, BackBar, PageHeader, SectionLabel, Panel, Field, Chips, Button, Notice, GUTTER } from '../src/components/ui';
import { Toolbar, GroupHeader, EmptyState, ErrorRetry, ListSkeleton, matches } from '../src/components/ListKit';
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
  const [failed, setFailed] = useState(false);
  const [stale, setStale] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const loaded = useRef(false);
  const [q, setQ] = useState('');
  const [chip, setChip] = useState<'all' | 'active' | 'paused'>('all');
  const [who, setWho] = useState('');
  const [sort, setSort] = useState<'name' | 'amount'>('name');
  const [busy, setBusy] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState('');
  const [scope, setScope] = useState<string | null>(null);   // null = all drivers

  const load = useCallback(async () => {
    try {
      const [d, drv] = await Promise.all([getRecurringDeductions(), getDrivers()]);
      setRows(d);
      setDrivers(drv);
      loaded.current = true;
      setFailed(false); setStale(false);
    } catch {
      if (loaded.current) setStale(true); else setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const scopeName = useCallback((r: RecurringDeduction) => (r.scope === 'driver'
    ? (drivers.find((d) => d.id === r.driver_id)?.full_name ?? t('deductions.oneDriver', 'One driver'))
    : t('deductions.allDrivers', 'All drivers')), [drivers, t]);

  // Everything but the chip, so the chip counts answer "how many of these are active?".
  const narrowed = useMemo(() => rows.filter((r) =>
    (!who || (who === '__all' ? r.scope !== 'driver' : r.driver_id === who)) && matches(q, r.label, scopeName(r)),
  ), [rows, who, q, scopeName]);
  const counts = { all: narrowed.length, active: narrowed.filter((r) => r.active).length, paused: narrowed.filter((r) => !r.active).length };
  const shown = useMemo(() => narrowed
    .filter((r) => chip === 'all' || (chip === 'active' ? r.active : !r.active))
    .sort((a, b) => (sort === 'amount' ? b.amount - a.amount : a.label.localeCompare(b.label))), [narrowed, chip, sort]);
  // Grouped by who the charge applies to: everyone first, then each driver.
  const groups = useMemo(() => {
    const m = new Map<string, RecurringDeduction[]>();
    for (const r of shown) {
      const k = r.scope === 'driver' ? (r.driver_id ?? '?') : '__all';
      m.set(k, [...(m.get(k) ?? []), r]);
    }
    return Array.from(m.entries()).sort(([a], [b]) => (a === '__all' ? -1 : b === '__all' ? 1 : 0));
  }, [shown]);
  const clearAll = () => { setQ(''); setChip('all'); setWho(''); };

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
        <ScrollView
          contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: insets.bottom + 40 }}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        >
          <BackBar label={t('deductions.backLabel', 'Settings')} />
          <PageHeader
            title={t('deductions.title', 'Recurring Deductions')}
            subtitle={t('deductions.intro',
              'Fixed weekly charges recovered from every settlement. The dispatch fee comes off gross first at each driver’s own rate, then actual fleet-card fuel, then these. Anything not listed here is not deducted.')}
          />

          {stale ? <Notice>{t('v5more.common.stale', 'Can’t reach the server. Showing the last data.')}</Notice> : null}
          {loading ? (
            <ListSkeleton count={3} />
          ) : failed ? (
            <ErrorRetry message={t('deductions.loadFailed', 'Could not load deductions')} onRetry={() => { setLoading(true); load(); }} />
          ) : rows.length === 0 ? (
            <Panel>
              <EmptyState icon={Receipt} title={t('deductions.emptyTitle', 'No recurring deductions yet')} body={t('deductions.emptyBody', 'Settlements will apply only the dispatch fee and fuel until you add some.')} />
            </Panel>
          ) : (
            <>
              <Toolbar
                search={{ value: q, onChange: setQ, placeholder: t('v5more.deductions.search', 'Search charges') }}
                chips={{
                  value: chip,
                  onChange: (k) => setChip(k as typeof chip),
                  items: [
                    { key: 'all', label: t('v5more.common.all', 'All'), count: counts.all },
                    { key: 'active', label: t('v5more.deductions.active', 'Active'), count: counts.active },
                    { key: 'paused', label: t('v5more.deductions.paused', 'Paused'), count: counts.paused },
                  ],
                }}
                filters={[{
                  key: 'who', label: t('deductions.appliesTo', 'Applies to'), value: who, onChange: setWho,
                  options: [
                    { value: '', label: t('v5more.deductions.anyone', 'Any charge') },
                    { value: '__all', label: t('deductions.allDrivers', 'All drivers') },
                    ...drivers.filter((d) => rows.some((r) => r.driver_id === d.id)).map((d) => ({ value: d.id, label: d.full_name })),
                  ],
                }]}
                sort={{
                  value: sort, onChange: (v) => setSort(v as typeof sort),
                  options: [{ value: 'name', label: t('v5more.deductions.sortName', 'Name') }, { value: 'amount', label: t('v5more.deductions.sortAmount', 'Largest amount') }],
                }}
                onClear={clearAll}
                shown={shown.length}
                total={rows.length}
              />
              {shown.length === 0 ? (
                <Panel>
                  <EmptyState
                    icon={Receipt}
                    title={t('v5more.common.noMatch', 'Nothing matches')}
                    body={t('v5more.common.noMatchBody', 'Try another search or clear the filters.')}
                    action={<Button label={t('list.clearFilters', 'Clear filters')} variant="secondary" onPress={clearAll} style={{ marginTop: 10 }} />}
                  />
                </Panel>
              ) : groups.map(([k, list]) => (
                <View key={k}>
                  <GroupHeader label={k === '__all' ? t('deductions.allDrivers', 'All drivers') : scopeName(list[0])} count={list.length} />
                  <Panel>
                    {list.map((row) => (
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
                            {row.active ? t('v5more.deductions.weekly', 'Every settlement') : t('v5more.deductions.pausedNote', 'Paused, not deducted')}
                          </Text>
                        </View>
                        <Text style={[s.rowAmount, !row.active && s.off]}>{money(row.amount, { cents: true })}</Text>
                        <Pressable
                          onPress={() => handleDelete(row)}
                          disabled={busy === row.id}
                          hitSlop={14}
                          accessibilityRole="button"
                          accessibilityLabel={t('deductions.remove', 'Remove {{label}}', { label: row.label })}
                        >
                          <Trash2 size={16} color={colors.textTertiary} />
                        </Pressable>
                      </View>
                    ))}
                  </Panel>
                </View>
              ))}
              <View style={s.total}>
                <Text style={s.totalLabel}>{t('deductions.total', 'Total per settlement')}</Text>
                <Text style={s.totalValue}>{money(total, { cents: true })}</Text>
              </View>
              <Text style={s.hint}>{t('v5more.deductions.totalNote', 'Active charges for all drivers, plus each driver’s own, come off that driver’s settlement.')}</Text>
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
  check: { width: 24, height: 24, borderRadius: 7, borderWidth: 1.5, borderColor: colors.inputLine, alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  rowLabel: { fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  off: { color: colors.textTertiary, textDecorationLine: 'line-through' },
  rowScope: { fontSize: 13.5, color: colors.textMuted, marginTop: 2 },
  rowAmount: { fontSize: 16, fontWeight: '600', color: colors.textPrimary, fontVariant: ['lining-nums'] },
  total: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 4, paddingTop: 14 },
  totalLabel: { fontSize: 15, color: colors.textMuted },
  totalValue: { fontFamily: fonts.display, fontSize: 28, color: colors.textPrimary, fontVariant: ['lining-nums'] },
  label: { fontSize: 13.5, color: colors.textMuted, marginTop: 12, marginBottom: 6 },
  hint: { fontSize: 13, color: colors.textTertiary, marginTop: 10, lineHeight: 17 },
});
