import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, StyleSheet, Pressable, Alert } from 'react-native';
import { useTranslation } from 'react-i18next';
import * as Haptics from 'expo-haptics';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import Text from './AppText';
import { Avatar, Button } from './ui';
import { colors, fonts } from '../constants/theme';
import { money } from '../lib/format';
import { toast } from './Toast';
import { suggestSettlement, createSettlement } from '../services/operator';
import type { Driver, Settlement, CarrierProfile } from '../types';

/** What the suggest endpoint returns for one driver and week. */
export type WeekSuggestion = {
  driver_name: string;
  loads: unknown[];
  deductions: unknown[];
  gross_pay: number;
  net_pay: number;
  load_count: number;
  warnings?: string[];
};

const iso = (d: Date) => d.toISOString().slice(0, 10);
const usd = (n: number) => money(n, { cents: true });

/** Monday..Sunday of the week `offset` weeks from this one (UTC dates, like the API). */
function weekOf(offset: number): { start: string; end: string; startDate: Date; endDate: Date } {
  const now = new Date();
  const day = (now.getUTCDay() + 6) % 7; // Monday = 0
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - day + offset * 7));
  const end = new Date(start.getTime() + 6 * 86400000);
  return { start: iso(start), end: iso(end), startDate: start, endDate: end };
}

type Row =
  | { kind: 'statement'; driver: Driver | null; st: Settlement }
  | { kind: 'suggested'; driver: Driver; sg: WeekSuggestion }
  | { kind: 'empty'; driver: Driver };

/**
 * Payroll by week (ADR-0020, approved mockup): step through weeks, one total,
 * a row per driver — the statement if one exists, otherwise what their
 * delivered loads would pay — and one button to finalize what is ready.
 * Records only: Olink builds the statements, it doesn't move money.
 */
export default function PayrollWeek({ drivers, settlements, carrier, onOpenStatement, onOpenDriver, onChanged }: {
  drivers: Driver[];
  settlements: Settlement[];
  carrier: CarrierProfile | null;
  onOpenStatement: (st: Settlement) => void;
  onOpenDriver: (d: Driver, start: string, end: string) => void;
  onChanged: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [offset, setOffset] = useState(0);
  const [suggested, setSuggested] = useState<Record<string, WeekSuggestion | null>>({});
  const [loading, setLoading] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const week = useMemo(() => weekOf(offset), [offset]);

  const existing = useMemo(
    () => settlements.filter((st) => st.period_start === week.start && st.period_end === week.end),
    [settlements, week],
  );

  const load = useCallback(async () => {
    setLoading(true);
    const missing = drivers.filter((d) => !existing.some((st) => st.driver_id === d.id));
    const results = await Promise.all(missing.map(async (d) => {
      try { return [d.id, (await suggestSettlement(d.id, week.start, week.end)) as WeekSuggestion] as const; }
      catch { return [d.id, null] as const; }
    }));
    setSuggested(Object.fromEntries(results));
    setLoading(false);
  }, [drivers, existing, week]);
  useEffect(() => { load(); }, [load]);

  const rows: Row[] = useMemo(() => {
    const out: Row[] = existing.map((st) => ({ kind: 'statement', st, driver: drivers.find((d) => d.id === st.driver_id) ?? null }));
    for (const d of drivers) {
      if (existing.some((st) => st.driver_id === d.id)) continue;
      const sg = suggested[d.id];
      out.push(sg && sg.load_count > 0 ? { kind: 'suggested', driver: d, sg } : { kind: 'empty', driver: d });
    }
    const rank = (r: Row) => (r.kind === 'suggested' ? 0 : r.kind === 'statement' ? (r.st.status === 'draft' ? 1 : 2) : 3);
    return out.sort((a, b) => rank(a) - rank(b));
  }, [existing, drivers, suggested]);

  const ready = rows.filter((r): r is Extract<Row, { kind: 'suggested' }> => r.kind === 'suggested');
  const total = rows.reduce((sum, r) => sum + (r.kind === 'statement' ? r.st.net_pay : r.kind === 'suggested' ? r.sg.net_pay : 0), 0);
  const gross = rows.reduce((sum, r) => sum + (r.kind === 'statement' ? r.st.gross_pay : r.kind === 'suggested' ? r.sg.gross_pay : 0), 0);
  const locale = i18n.language === 'es' ? 'es-US' : 'en-US';
  const fmt = (d: Date) => d.toLocaleDateString(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const payday = new Date(week.endDate.getTime() + 86400000);

  const finalizeAll = () => {
    if (!ready.length) return;
    Alert.alert(
      t('payrollWeek.confirmTitle', 'Finalize {{count}} statements?', { count: ready.length }),
      t('payrollWeek.confirmBody', 'Each driver’s statement is saved as final for {{range}}. You can still share or print them.', { range: `${fmt(week.startDate)} – ${fmt(week.endDate)}` }),
      [
        { text: t('common.cancel', 'Cancel'), style: 'cancel' },
        {
          text: t('payrollWeek.finalize', 'Finalize'),
          onPress: async () => {
            setFinalizing(true);
            let ok = 0;
            for (const r of ready) {
              try {
                await createSettlement({
                  driver_id: r.driver.id, driver_name: r.sg.driver_name || r.driver.full_name,
                  driver_phone: r.driver.phone || undefined, carrier_name: carrier?.name || undefined,
                  period_start: week.start, period_end: week.end,
                  loads: r.sg.loads, deductions: r.sg.deductions,
                  gross_pay: r.sg.gross_pay, net_pay: r.sg.net_pay, status: 'finalized',
                });
                ok += 1;
              } catch { /* reported below */ }
            }
            setFinalizing(false);
            Haptics.notificationAsync(ok === ready.length ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning);
            if (ok === ready.length) toast.success(t('payrollWeek.done', '{{count}} statements finalized.', { count: ok }));
            else toast.error(t('payrollWeek.partial', '{{ok}} of {{count}} finalized. Try the rest again.', { ok, count: ready.length }));
            onChanged();
          },
        },
      ],
    );
  };

  return (
    <View style={{ gap: 16 }}>
      <View style={s.stepper}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('payrollWeek.prev', 'Previous week')} hitSlop={6} onPress={() => { Haptics.selectionAsync(); setOffset((o) => o - 1); }} style={s.stepBtn}>
          <ChevronLeft size={20} color={colors.textPrimary} />
        </Pressable>
        <View style={{ alignItems: 'center' }}>
          <Text style={s.range}>{fmt(week.startDate)} – {fmt(week.endDate)}</Text>
          <Text style={s.rangeSub}>{offset === 0 ? t('payrollWeek.thisWeek', 'This week · pays {{day}}', { day: fmt(payday) }) : t('payrollWeek.pays', 'Pays {{day}}', { day: fmt(payday) })}</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={t('payrollWeek.next', 'Next week')} hitSlop={6} disabled={offset >= 0} onPress={() => { Haptics.selectionAsync(); setOffset((o) => Math.min(0, o + 1)); }} style={[s.stepBtn, offset >= 0 && { opacity: 0.35 }]}>
          <ChevronRight size={20} color={colors.textPrimary} />
        </Pressable>
      </View>

      <View style={s.totalCard}>
        <Text style={s.totalLabel}>{t('payrollWeek.total', 'Driver pay this week')}</Text>
        <Text style={s.total} numberOfLines={1} adjustsFontSizeToFit>{loading && !rows.length ? '—' : usd(total)}</Text>
        <Text style={s.totalSub}>{t('payrollWeek.gross', '{{gross}} gross across {{count}} drivers', { gross: usd(gross), count: rows.filter((r) => r.kind !== 'empty').length })}</Text>
      </View>

      <View style={s.panel}>
        {rows.map((r, i) => {
          const name = r.kind === 'statement' ? (r.st.driver_name || r.driver?.full_name || '?') : r.driver.full_name;
          const loads = r.kind === 'statement' ? (Array.isArray(r.st.loads) ? r.st.loads.length : 0) : r.kind === 'suggested' ? r.sg.load_count : 0;
          const net = r.kind === 'statement' ? r.st.net_pay : r.kind === 'suggested' ? r.sg.net_pay : null;
          const status = r.kind === 'empty'
            ? { text: t('payrollWeek.noLoads', 'No loads'), color: colors.textTertiary }
            : r.kind === 'suggested'
              ? { text: t('payrollWeek.ready', 'Ready'), color: colors.accent }
              : r.st.status === 'draft'
                ? { text: t('status.draft', 'Draft'), color: colors.warning }
                : { text: t('status.finalized', 'Finalized'), color: colors.success };
          return (
            <Pressable
              key={r.kind === 'statement' ? r.st.id : r.driver.id}
              accessibilityRole="button"
              disabled={r.kind === 'empty'}
              onPress={() => {
                Haptics.selectionAsync();
                if (r.kind === 'statement') onOpenStatement(r.st);
                else onOpenDriver(r.driver, week.start, week.end);
              }}
              style={({ pressed }) => [s.row, i > 0 && s.divider, pressed && { backgroundColor: colors.panelPressed }]}
            >
              <Avatar name={name} size={42} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.name} numberOfLines={1}>{name}</Text>
                <Text style={s.sub} numberOfLines={1}>
                  {r.kind === 'empty' ? t('payrollWeek.nothing', 'Nothing delivered this week') : t('payrollWeek.loads', { count: loads })}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                {net != null ? <Text style={s.net}>{usd(net)}</Text> : null}
                <Text style={[s.status, { color: status.color }]}>{status.text}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>

      {ready.length ? (
        <Button size="lg" label={t('payrollWeek.finalizeN', 'Finalize {{count}} statements', { count: ready.length })} loading={finalizing} onPress={finalizeAll} />
      ) : null}
      <Text style={s.hint}>{t('payrollWeek.hint', 'Tap a driver to check loads and deductions first.')}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 0.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  range: { fontSize: 17, fontWeight: '600', color: colors.textPrimary },
  rangeSub: { fontSize: 14, color: colors.textSecondary, marginTop: 2 },
  totalCard: { padding: 18, borderRadius: 18, backgroundColor: colors.card, borderWidth: 0.5, borderColor: colors.border, gap: 4 },
  totalLabel: { fontSize: 15, color: colors.textSecondary },
  total: { fontFamily: fonts.display, fontSize: 48, lineHeight: 54, color: colors.textPrimary, fontVariant: ['lining-nums'] },
  totalSub: { fontSize: 15, color: colors.textSecondary },
  panel: { borderRadius: 18, backgroundColor: colors.panel, borderWidth: 0.5, borderColor: colors.border, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14 },
  divider: { borderTopWidth: 0.5, borderTopColor: colors.border },
  name: { fontSize: 17, fontWeight: '600', color: colors.textPrimary },
  sub: { fontSize: 15, color: colors.textSecondary, marginTop: 2 },
  net: { fontSize: 17, fontWeight: '700', color: colors.textPrimary, fontVariant: ['lining-nums'] },
  status: { fontSize: 14, fontWeight: '600', marginTop: 2 },
  hint: { textAlign: 'center', fontSize: 14, color: colors.textTertiary },
});
