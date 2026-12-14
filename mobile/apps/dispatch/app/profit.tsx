import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, StyleSheet, ScrollView, RefreshControl, Alert } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Lock, Plus, TrendingUp, Wallet, Pencil, Trash2 } from 'lucide-react-native';
import Text from '../src/components/AppText';
import { colors } from '../src/constants/theme';
import {
  Screen, BackBar, PageHeader, Panel, ListRow, StatRow, Chips, Segmented, Notice, IconButton, Sheet, InfoRow, Button, GUTTER,
} from '../src/components/ui';
import { ErrorRetry, ListSkeleton, EmptyState } from '../src/components/ListKit';
import { toast } from '../src/components/Toast';
import { MONEY_VIEWERS, TruckCostSheet, categoryLabel, repeatsLabel, dayText } from '../src/components/OwnerSheets';
import { getProfit, getTruckCosts, getTrucks, deleteTruckCost, apiError } from '../src/services/operator';
import useMyRole from '../src/hooks/useMyRole';
import type { ProfitReport, Truck, TruckCost } from '../src/types';

type Preset = 'month' | 'last_month' | 'week' | 'last30' | 'year';
type Tab = 'trucks' | 'loads' | 'costs';

const iso = (d: Date) => d.toLocaleDateString('en-CA');

/** Same periods as the web dashboard's Profit page. */
function range(p: Preset, now = new Date()): { start: string; end: string } {
  const y = now.getFullYear(), m = now.getMonth();
  switch (p) {
    case 'last_month': return { start: iso(new Date(y, m - 1, 1)), end: iso(new Date(y, m, 0)) };
    case 'week': {
      const monday = new Date(now); monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
      return { start: iso(monday), end: iso(now) };
    }
    case 'last30': { const s = new Date(now); s.setDate(now.getDate() - 29); return { start: iso(s), end: iso(now) }; }
    case 'year': return { start: iso(new Date(y, 0, 1)), end: iso(now) };
    default: return { start: iso(new Date(y, m, 1)), end: iso(now) };
  }
}

/** $1,234 or −$1,234. */
function cash(n: number): string {
  const s = `$${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
  return n < 0 && Math.round(n) !== 0 ? `−${s}` : s;
}
const perMi = (n: number | null) => (n == null ? '—' : `${n < 0 ? '−' : ''}$${Math.abs(n).toFixed(2)}`);
const short = (d: string | null) => (d ? new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '—');

/**
 * Profit: what the carrier keeps, per truck and per load, for a period. The
 * server does the math with the same pay rule as pay statements, so these
 * numbers match what drivers are paid. Truck costs are added here. Only owners
 * and accountants can open it; the server checks that too.
 */
export default function ProfitScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useTranslation();
  const role = useMyRole();
  const allowed = !!role && MONEY_VIEWERS.includes(role);

  const [preset, setPreset] = useState<Preset>('month');
  const period = useMemo(() => range(preset), [preset]);
  const [report, setReport] = useState<ProfitReport | null>(null);
  const [costs, setCosts] = useState<TruckCost[] | null>(null);
  const [trucks, setTrucks] = useState<Truck[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<Tab>('trucks');
  const [form, setForm] = useState<'add' | TruckCost | null>(null);
  const [openCost, setOpenCost] = useState<TruckCost | null>(null);
  const loaded = useRef(false);

  const load = useCallback(async () => {
    if (!allowed) return;
    try {
      const [r, c] = await Promise.all([getProfit(period), getTruckCosts(period)]);
      setReport(r); setCosts(c.costs);
      loaded.current = true;
      setFailed(false);
    } catch {
      setFailed(true);
    } finally { setLoading(false); }
  }, [allowed, period]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (allowed) getTrucks(true).then(setTrucks).catch(() => {}); }, [allowed]);
  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const remove = (c: TruckCost) => Alert.alert(
    t('owner.cost.removeQ', 'Remove this cost?'),
    t('owner.cost.removeBody', 'It comes off profit for every period. The audit log keeps a record.'),
    [
      { text: t('common.cancel', 'Cancel'), style: 'cancel' },
      {
        text: t('owner.cost.remove', 'Remove cost'), style: 'destructive',
        onPress: async () => {
          try { await deleteTruckCost(c.id); setOpenCost(null); toast.success(t('owner.cost.removed', 'Cost removed.')); load(); }
          catch (e) { toast.error(apiError(e, t('owner.cost.removeFailed', 'Couldn’t remove the cost. Try again.'))); }
        },
      },
    ],
  );

  const header = (
    <>
      <BackBar label={t('team.back', 'Business')} />
      <PageHeader
        title={t('owner.profit.title', 'Profit')}
        subtitle={t('owner.profit.subtitle', 'What you keep after driver pay, factoring and truck costs')}
        right={allowed ? <IconButton icon={Plus} label={t('owner.cost.addBtn', 'Add cost')} onPress={() => setForm('add')} /> : undefined}
      />
    </>
  );

  if (role && !allowed) {
    return (
      <Screen>
        <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: insets.bottom + 60 }}>
          {header}
          <Panel><EmptyState icon={Lock} title={t('owner.profit.onlyOwners', 'Only owners and accountants see profit')} body={t('owner.profit.askOwner', 'Ask the owner if you need these numbers.')} /></Panel>
        </ScrollView>
      </Screen>
    );
  }

  const tot = report?.totals;
  const costTotal = tot ? tot.truck_costs + tot.load_costs + tot.factoring : 0;
  const shownCosts = (costs ?? []).filter((c) => c.in_period == null || c.in_period > 0 || c.repeats !== 'once');
  const presets: { key: Preset; label: string }[] = [
    { key: 'month', label: t('owner.period.month', 'This month') },
    { key: 'last_month', label: t('owner.period.lastMonth', 'Last month') },
    { key: 'week', label: t('owner.period.week', 'This week') },
    { key: 'last30', label: t('owner.period.last30', 'Last 30 days') },
    { key: 'year', label: t('owner.period.year', 'This year') },
  ];
  const noLoads = <Panel><EmptyState icon={TrendingUp} title={t('owner.profit.noLoads', 'No loads in this period')} body={t('owner.profit.noLoadsBody', 'Profit shows once a load is picked up or delivered.')} /></Panel>;

  const body = !role || (loading && !report) ? <ListSkeleton count={5} />
    : failed && !report ? <ErrorRetry message={t('owner.profit.failed', 'Profit didn’t load.')} onRetry={() => { setLoading(true); load(); }} />
    : (
      <>
        <Chips options={presets} value={preset} onChange={(k) => { setPreset(k); setLoading(true); }} />
        <Text style={s.period}>{`${short(period.start)} – ${short(period.end)}`}</Text>
        <StatRow items={[
          { value: tot ? cash(tot.profit) : '—', label: t('owner.stat.profit', 'profit'), color: tot && tot.profit < 0 ? colors.error : colors.success },
          { value: tot ? cash(tot.revenue) : '—', label: t('owner.stat.revenue', 'revenue') },
          { value: tot ? perMi(tot.profit_per_mile) : '—', label: t('owner.stat.perMile', 'profit per mile') },
        ]} />
        {tot ? (
          <Panel style={{ marginTop: 12 }}>
            <InfoRow label={t('owner.profit.driverPay', 'Driver pay, after deductions')} value={cash(tot.driver_pay - tot.deductions)} />
            <InfoRow label={t('owner.profit.costs', 'Costs and factoring')} value={cash(costTotal)} />
            <InfoRow label={t('owner.profit.loads', 'Loads')} value={String(tot.loads)} />
          </Panel>
        ) : null}
        {report?.warnings.map((w) => (
          <Notice key={w.code}>
            {w.code === 'no_fee_rate'
              ? t('owner.warn.fee', { names: w.drivers.join(', '), defaultValue: 'No dispatch fee on file for {{names}}, so their loads show no profit. Add it on the driver.' })
              : w.code === 'no_miles'
                ? t('owner.warn.miles', { count: w.count, defaultValue: '{{count}} loads have no miles, so they aren’t in profit per mile.' })
                : t('owner.warn.truck', { count: w.count, defaultValue: '{{count}} loads have no truck, so they aren’t in any truck’s numbers.' })}
          </Notice>
        ))}
        <Segmented
          style={{ marginTop: 16, marginBottom: 12 }}
          options={[
            { key: 'trucks', label: t('owner.tab.trucks', 'By truck') },
            { key: 'loads', label: t('owner.tab.loads', 'By load') },
            { key: 'costs', label: t('owner.tab.costs', 'Costs') },
          ]}
          value={tab}
          onChange={setTab}
        />
        {!report ? null : tab === 'trucks' ? (
          report.by_truck.length === 0 ? noLoads : (
            <Panel>
              {report.by_truck.map((r) => (
                <ListRow
                  key={r.truck_id ?? 'none'}
                  title={r.truck_id ? t('owner.truckUnit', { unit: r.truck_unit ?? '', defaultValue: 'Truck {{unit}}' }) : t('owner.profit.noTruck', 'No truck or whole fleet')}
                  subtitle={[
                    t('owner.loadsN', { count: r.loads, defaultValue: '{{count}} loads' }),
                    t('owner.revenueOf', { amount: cash(r.revenue), defaultValue: '{{amount}} revenue' }),
                    r.profit_per_mile != null ? t('owner.aMile', { amount: perMi(r.profit_per_mile), defaultValue: '{{amount}} a mile' }) : null,
                  ].filter(Boolean).join(' · ')}
                  trailing={<Text style={[s.money, r.profit < 0 && { color: colors.error }]}>{cash(r.profit)}</Text>}
                  trailingSub={r.truck_costs > 0 ? t('owner.truckCostsOf', { amount: cash(r.truck_costs), defaultValue: '{{amount}} truck costs' }) : undefined}
                />
              ))}
            </Panel>
          )
        ) : tab === 'loads' ? (
          report.loads.length === 0 ? noLoads : (
            <Panel>
              {report.loads.map((r) => {
                const lane = [r.pickup_location, r.delivery_location].filter(Boolean).join(' → ');
                return (
                  <ListRow
                    key={r.id}
                    title={r.load_number ? `#${r.load_number}` : lane || t('owner.load', 'Load')}
                    subtitle={[short(r.pickup_time), r.driver_name, r.truck_unit ? t('owner.truckUnit', { unit: r.truck_unit, defaultValue: 'Truck {{unit}}' }) : null, r.status === 'cancelled' ? t('owner.cancelledFee', 'Cancelled, fee only') : null].filter(Boolean).join(' · ')}
                    trailing={<Text style={[s.money, r.profit < 0 && { color: colors.error }]}>{cash(r.profit)}</Text>}
                    trailingSub={t('owner.ofRevenue', { amount: cash(r.revenue), defaultValue: 'of {{amount}}' })}
                    onPress={() => router.push(`/load/${r.id}`)}
                    chevron
                  />
                );
              })}
            </Panel>
          )
        ) : shownCosts.length === 0 ? (
          <Panel>
            <EmptyState
              icon={Wallet}
              title={t('owner.cost.none', 'No truck costs yet')}
              body={t('owner.cost.noneBody', 'Add truck payments, insurance, repairs and tolls so profit is real.')}
              action={<Button label={t('owner.cost.addBtn', 'Add cost')} icon={Plus} onPress={() => setForm('add')} />}
            />
          </Panel>
        ) : (
          <Panel>
            {shownCosts.map((c) => (
              <ListRow
                key={c.id}
                title={c.label || categoryLabel(t, c.category)}
                subtitle={[
                  c.label ? categoryLabel(t, c.category) : null,
                  repeatsLabel(t, c.repeats),
                  c.load_number ? t('owner.cost.forLoad', { n: c.load_number, defaultValue: 'Load {{n}}' }) : c.truck_unit ? t('owner.truckUnit', { unit: c.truck_unit, defaultValue: 'Truck {{unit}}' }) : t('owner.cost.wholeFleet', 'Whole fleet'),
                ].filter(Boolean).join(' · ')}
                trailing={cash(c.amount)}
                trailingSub={c.in_period != null && c.in_period !== c.amount ? t('owner.cost.inPeriod', { amount: cash(c.in_period), defaultValue: '{{amount}} this period' }) : undefined}
                onPress={() => setOpenCost(c)}
                chevron
              />
            ))}
          </Panel>
        )}
        {report && report.costs_by_category.length > 0 && tab !== 'loads' ? (
          <Text style={s.foot}>{report.costs_by_category.map((c) => `${categoryLabel(t, c.category)} ${cash(c.amount)}`).join(' · ')}</Text>
        ) : null}
        <Text style={s.foot}>{t('owner.profit.how1', 'How it is figured: revenue is the invoice total, or the load’s charges before it is invoiced, without lumper. Driver pay follows pay statements, load pay minus the dispatch fee, and weekly deductions drivers pay back are added in.')}</Text>
        <Text style={s.foot}>{t('owner.profit.how2', 'Factoring fees, costs tagged to a load and truck costs come off. Monthly and weekly costs are spread over the days in the period.')}</Text>
        {tot && tot.fuel > 0 ? <Text style={s.foot}>{t('owner.profit.fuel', { amount: cash(tot.fuel), defaultValue: 'Fleet-card fuel this period: {{amount}}. Drivers pay it back on their statements, so it isn’t subtracted.' })}</Text> : null}
      </>
    );

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: insets.bottom + 60 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        showsVerticalScrollIndicator={false}
      >
        {header}
        {body}
      </ScrollView>

      <Sheet visible={!!openCost} onClose={() => setOpenCost(null)} eyebrow={openCost ? categoryLabel(t, openCost.category) : undefined} title={openCost ? (openCost.label || categoryLabel(t, openCost.category)) : ''}>
        {openCost ? (
          <>
            <Panel>
              <InfoRow label={t('owner.cost.amount', 'Amount')} value={cash(openCost.amount)} />
              <InfoRow label={t('owner.cost.howOften', 'How often')} value={repeatsLabel(t, openCost.repeats)} />
              <InfoRow label={openCost.repeats === 'once' ? t('owner.cost.datePaid', 'Date paid') : t('owner.cost.starts', 'Starts')} value={dayText(openCost.starts_on)} />
              {openCost.repeats !== 'once' ? <InfoRow label={t('owner.cost.ends', 'Ends')} value={openCost.ends_on ? dayText(openCost.ends_on) : t('owner.cost.keepsGoing', 'Keeps going')} /> : null}
              <InfoRow label={t('owner.cost.truck', 'Truck')} value={openCost.load_number ? t('owner.cost.forLoad', { n: openCost.load_number, defaultValue: 'Load {{n}}' }) : openCost.truck_unit || t('owner.cost.wholeFleet', 'Whole fleet')} />
              {openCost.in_period != null ? <InfoRow label={t('owner.cost.thisPeriod', 'In this period')} value={cash(openCost.in_period)} /> : null}
              <InfoRow label={t('owner.cost.paidTo', 'Paid to')} value={openCost.vendor || '—'} />
            </Panel>
            {openCost.notes ? <Text style={s.foot}>{openCost.notes}</Text> : null}
            <View style={s.actions}>
              <Button label={t('owner.edit', 'Edit')} icon={Pencil} variant="secondary" onPress={() => { const c = openCost; setOpenCost(null); setForm(c); }} style={{ flex: 1 }} />
              <Button label={t('owner.cost.remove', 'Remove cost')} icon={Trash2} variant="danger" onPress={() => remove(openCost)} style={{ flex: 1 }} />
            </View>
          </>
        ) : null}
      </Sheet>

      <TruckCostSheet
        visible={!!form}
        cost={form && form !== 'add' ? form : null}
        trucks={trucks}
        onClose={() => setForm(null)}
        onSaved={(_, isNew) => {
          setForm(null);
          toast.success(isNew ? t('owner.cost.added', 'Cost added.') : t('owner.changesSaved', 'Changes saved.'));
          setTab('costs');
          load();
        }}
      />
    </Screen>
  );
}

const s = StyleSheet.create({
  period: { fontSize: 13, color: colors.textTertiary, marginTop: 8, marginBottom: 12 },
  money: { fontSize: 15, color: colors.textBody, fontWeight: '600' },
  foot: { fontSize: 13, color: colors.textTertiary, marginTop: 10, lineHeight: 18 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 16 },
});
