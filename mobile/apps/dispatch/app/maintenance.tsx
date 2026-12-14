import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, StyleSheet, ScrollView, RefreshControl, Alert } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { Plus, Wrench, Search, Pencil, Trash2 } from 'lucide-react-native';
import Text from '../src/components/AppText';
import { colors } from '../src/constants/theme';
import {
  Screen, BackBar, PageHeader, Panel, ListRow, StatRow, IconButton, Sheet, InfoRow, Button, IconTile, GUTTER,
} from '../src/components/ui';
import { ErrorRetry, ListSkeleton, EmptyState, Toolbar, matches, optionsFrom } from '../src/components/ListKit';
import { toast } from '../src/components/Toast';
import { UPKEEP_EDITORS, ServiceSheet, serviceLabel, dayText, todayIso } from '../src/components/OwnerSheets';
import { getServiceLog, getTrucks, getTrailers, deleteService, apiError, type Trailer } from '../src/services/operator';
import useMyRole from '../src/hooks/useMyRole';
import { money } from '../src/lib/format';
import type { ServiceRecord, Truck } from '../src/types';

const unitOf = (r: ServiceRecord) => r.truck_unit ?? r.trailer_unit ?? null;

/**
 * Service log: oil changes, PM services, tires, brakes and repairs on each
 * truck and trailer. A next due date puts the service on Renewals with a
 * reminder, and a cost counts toward that truck's profit.
 */
export default function MaintenanceScreen() {
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const role = useMyRole();
  const canEdit = !!role && UPKEEP_EDITORS.includes(role);

  const [records, setRecords] = useState<ServiceRecord[]>([]);
  const [trucks, setTrucks] = useState<Truck[]>([]);
  const [trailers, setTrailers] = useState<Trailer[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [q, setQ] = useState('');
  const [chip, setChip] = useState('all');
  const [unit, setUnit] = useState('');
  const [open, setOpen] = useState<ServiceRecord | null>(null);
  const [form, setForm] = useState<'add' | ServiceRecord | null>(null);
  const loaded = useRef(false);

  const load = useCallback(async () => {
    try {
      const [r, tk, tl] = await Promise.all([getServiceLog(), getTrucks(true).catch(() => [] as Truck[]), getTrailers(true).catch(() => [] as Trailer[])]);
      setRecords(r.records); setTrucks(tk); setTrailers(tl);
      loaded.current = true;
      setFailed(false);
    } catch {
      if (!loaded.current) setFailed(true);
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const today = todayIso();
  const yearStart = `${today.slice(0, 4)}-01-01`;
  const tests: Record<string, (r: ServiceRecord) => boolean> = {
    all: () => true,
    due: (r) => !!r.next_due_on && r.next_due_on.slice(0, 10) <= today,
    year: (r) => r.performed_on.slice(0, 10) >= yearStart,
  };
  const narrowed = records.filter((r) =>
    matches(q, serviceLabel(t, r.service), r.label, unitOf(r), r.vendor, r.notes)
    && (!unit || unitOf(r) === unit));
  const shown = narrowed.filter(tests[chip] ?? tests.all);
  const chipItems = [
    { key: 'all', label: t('owner.chip.all', 'All') },
    { key: 'due', label: t('owner.chip.due', 'Service due') },
    { key: 'year', label: t('owner.chip.year', 'This year') },
  ].map((c) => ({ ...c, count: narrowed.filter(tests[c.key]).length }))
    .filter((c) => c.key === 'all' || c.key === chip || c.count > 0);

  const spentYear = records.filter(tests.year).reduce((sum, r) => sum + (r.cost ?? 0), 0);
  const dueCount = records.filter(tests.due).length;
  const unitOptions = optionsFrom(records, unitOf, t('owner.allUnits', 'All trucks and trailers'));

  const remove = (r: ServiceRecord) => Alert.alert(
    t('owner.svc.removeQ', 'Remove this service?'),
    t('owner.svc.removeBody', 'It leaves the service log, Renewals and the truck’s profit. The audit log keeps a record.'),
    [
      { text: t('common.cancel', 'Cancel'), style: 'cancel' },
      {
        text: t('owner.svc.remove', 'Remove service'), style: 'destructive',
        onPress: async () => {
          try { await deleteService(r.id); setOpen(null); toast.success(t('owner.svc.removed', 'Service removed.')); load(); }
          catch (e) { toast.error(apiError(e, t('owner.svc.removeFailed', 'Couldn’t remove the service. Try again.'))); }
        },
      },
    ],
  );

  const body = loading ? <ListSkeleton count={5} />
    : failed ? <ErrorRetry message={t('owner.svc.failed', 'Could not load the service log.')} onRetry={() => { setLoading(true); load(); }} />
    : (
      <>
        <StatRow items={[
          { value: records.length, label: t('owner.svc.statRecords', 'services logged') },
          { value: dueCount, label: t('owner.svc.statDue', 'past their next due date'), color: dueCount ? colors.error : undefined },
          { value: money(spentYear), label: t('owner.svc.statSpent', 'spent this year') },
        ]} />
        <Toolbar
          search={{ value: q, onChange: setQ, placeholder: t('owner.svc.search', 'Search service, unit or shop') }}
          chips={{ items: chipItems, value: chip, onChange: setChip }}
          filters={unitOptions.length > 2 ? [{ key: 'unit', label: t('owner.svc.unit', 'Truck or trailer'), value: unit, onChange: setUnit, options: unitOptions }] : []}
          onClear={() => { setQ(''); setChip('all'); setUnit(''); }}
          shown={shown.length}
          total={records.length}
        />
        {shown.length ? (
          <Panel>
            {shown.map((r) => {
              const late = !!r.next_due_on && r.next_due_on.slice(0, 10) <= today;
              return (
                <ListRow
                  key={r.id}
                  leading={<IconTile icon={Wrench} tone={late ? colors.error : colors.accent} />}
                  title={r.label || serviceLabel(t, r.service)}
                  subtitle={[
                    r.truck_unit ? t('owner.truckUnit', { unit: r.truck_unit, defaultValue: 'Truck {{unit}}' }) : r.trailer_unit ? t('owner.svc.trailerUnit', { unit: r.trailer_unit, defaultValue: 'Trailer {{unit}}' }) : null,
                    dayText(r.performed_on),
                    r.next_due_on ? t('owner.svc.nextOn', { date: dayText(r.next_due_on), defaultValue: 'next {{date}}' }) : null,
                  ].filter(Boolean).join(' · ')}
                  trailing={r.cost != null ? money(r.cost) : undefined}
                  onPress={() => setOpen(r)}
                  chevron
                />
              );
            })}
          </Panel>
        ) : records.length === 0 ? (
          <Panel>
            <EmptyState
              icon={Wrench}
              title={t('owner.svc.none', 'No services logged yet')}
              body={t('owner.svc.noneBody', 'Log oil changes, PM services and repairs. Add a next due date and you get a reminder.')}
              action={canEdit ? <Button label={t('owner.svc.logBtn', 'Log service')} icon={Plus} onPress={() => setForm('add')} /> : undefined}
            />
          </Panel>
        ) : <Panel><EmptyState icon={Search} title={t('owner.noMatch', 'Nothing matches')} /></Panel>}
      </>
    );

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: insets.bottom + 60 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        showsVerticalScrollIndicator={false}
      >
        <BackBar label={t('team.back', 'Business')} />
        <PageHeader
          title={t('owner.svc.title', 'Service log')}
          subtitle={t('owner.svc.subtitle', 'Oil changes, PM services, tires and repairs')}
          right={canEdit ? <IconButton icon={Plus} label={t('owner.svc.logBtn', 'Log service')} onPress={() => setForm('add')} /> : undefined}
        />
        {body}
      </ScrollView>

      <Sheet
        visible={!!open}
        onClose={() => setOpen(null)}
        eyebrow={open ? (open.truck_unit ? t('owner.truckUnit', { unit: open.truck_unit, defaultValue: 'Truck {{unit}}' }) : t('owner.svc.trailerUnit', { unit: open.trailer_unit ?? '', defaultValue: 'Trailer {{unit}}' })) : undefined}
        title={open ? (open.label || serviceLabel(t, open.service)) : ''}
      >
        {open ? (
          <>
            <Panel>
              <InfoRow label={t('owner.svc.service', 'Service')} value={serviceLabel(t, open.service)} />
              <InfoRow label={t('owner.svc.dateDone', 'Date done')} value={dayText(open.performed_on)} />
              <InfoRow label={t('owner.svc.odometerShort', 'Odometer')} value={open.odometer_miles != null ? t('owner.miles', { n: open.odometer_miles.toLocaleString('en-US'), defaultValue: '{{n}} mi' }) : '—'} />
              <InfoRow label={t('owner.svc.cost', 'Cost')} value={open.cost != null ? money(open.cost, { cents: true }) : '—'} />
              <InfoRow label={t('owner.svc.shop', 'Shop')} value={open.vendor || '—'} />
              <InfoRow
                label={t('owner.svc.nextDue', 'Next due')}
                value={[open.next_due_on ? dayText(open.next_due_on) : null, open.next_due_miles != null ? t('owner.miles', { n: open.next_due_miles.toLocaleString('en-US'), defaultValue: '{{n}} mi' }) : null].filter(Boolean).join(' · ') || '—'}
                valueColor={open.next_due_on && open.next_due_on.slice(0, 10) <= today ? colors.error : undefined}
              />
            </Panel>
            {open.notes ? <Text style={s.foot}>{open.notes}</Text> : null}
            {canEdit ? (
              <View style={s.actions}>
                <Button label={t('owner.edit', 'Edit')} icon={Pencil} variant="secondary" onPress={() => { const r = open; setOpen(null); setForm(r); }} style={{ flex: 1 }} />
                <Button label={t('owner.svc.remove', 'Remove service')} icon={Trash2} variant="danger" onPress={() => remove(open)} style={{ flex: 1 }} />
              </View>
            ) : null}
          </>
        ) : null}
      </Sheet>

      <ServiceSheet
        visible={!!form}
        record={form && form !== 'add' ? form : null}
        trucks={trucks}
        trailers={trailers}
        onClose={() => setForm(null)}
        onSaved={(_, isNew) => {
          setForm(null);
          toast.success(isNew ? t('owner.svc.logged', 'Service logged.') : t('owner.changesSaved', 'Changes saved.'));
          load();
        }}
      />
    </Screen>
  );
}

const s = StyleSheet.create({
  foot: { fontSize: 13, color: colors.textTertiary, marginTop: 10, lineHeight: 18 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 16 },
});
