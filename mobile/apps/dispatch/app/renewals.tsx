import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, StyleSheet, ScrollView, RefreshControl } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { CalendarClock, ShieldCheck, IdCard, Truck as TruckIcon, Wrench, Search } from 'lucide-react-native';
import Text from '../src/components/AppText';
import { colors } from '../src/constants/theme';
import {
  Screen, BackBar, PageHeader, Panel, ListRow, StatRow, IconButton, IconTile, Sheet, Field, Button, Notice, GUTTER,
} from '../src/components/ui';
import { ErrorRetry, ListSkeleton, EmptyState, Toolbar, GroupHeader } from '../src/components/ListKit';
import { toast } from '../src/components/Toast';
import { UPKEEP_EDITORS, renewalWhat, renewalWhen, stateLabel, dayText } from '../src/components/OwnerSheets';
import { getRenewals, setInsuranceExpiry, apiError } from '../src/services/operator';
import useMyRole from '../src/hooks/useMyRole';
import type { RenewalItem, RenewalList, RenewalState } from '../src/types';

const STATE_COLOR: Record<RenewalState, string> = {
  overdue: colors.error, soon: colors.warning, missing: colors.textTertiary, later: colors.success,
};
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Renewals: every date that keeps the fleet legal, in one list. CDLs and
 * medical cards, truck and trailer registrations and inspections, the
 * carrier's insurance, and the next service from the service log. The office's
 * phones get a push a month, two weeks, a week and a day before each date, on
 * the day, and weekly once it has passed.
 */
export default function RenewalsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useTranslation();
  const role = useMyRole();
  const canEdit = !!role && UPKEEP_EDITORS.includes(role);

  const [data, setData] = useState<RenewalList | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [chip, setChip] = useState('all');
  const [insOpen, setInsOpen] = useState(false);
  const [insDate, setInsDate] = useState('');
  const [insErr, setInsErr] = useState<string | null>(null);
  const [insBusy, setInsBusy] = useState<'save' | 'clear' | null>(null);
  const loaded = useRef(false);

  const load = useCallback(async () => {
    try {
      setData(await getRenewals());
      loaded.current = true;
      setFailed(false);
    } catch {
      if (!loaded.current) setFailed(true);
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const openInsurance = () => { setInsDate(data?.insurance_expiry ?? ''); setInsErr(null); setInsOpen(true); };
  const saveInsurance = async (clear: boolean) => {
    const v = insDate.trim();
    if (!clear && (!DATE_RE.test(v) || Number.isNaN(new Date(`${v}T12:00:00`).getTime()))) {
      setInsErr(t('owner.err.date', 'Dates must be in YYYY-MM-DD format.')); return;
    }
    setInsBusy(clear ? 'clear' : 'save'); setInsErr(null);
    try {
      await setInsuranceExpiry(clear ? null : v);
      setInsOpen(false);
      toast.success(clear ? t('owner.ins.cleared', 'Insurance date cleared.') : t('owner.ins.saved', 'Insurance date saved.'));
      load();
    } catch (e) {
      setInsErr(apiError(e, t('owner.ins.failed', 'Couldn’t save the insurance date. Try again.')));
    } finally { setInsBusy(null); }
  };

  const items = data?.items ?? [];
  const counts = data?.counts ?? { overdue: 0, soon: 0, missing: 0, later: 0 };
  const shown = chip === 'all' ? items : items.filter((i) => i.state === chip);
  const chipItems = [
    { key: 'all', label: t('owner.chip.all', 'All'), count: items.length },
    ...(['overdue', 'soon', 'missing', 'later'] as RenewalState[]).map((k) => ({ key: k, label: stateLabel(t, k), count: counts[k] })),
  ].filter((c) => c.key === 'all' || c.key === chip || c.count > 0);

  const iconFor = (r: RenewalItem) =>
    r.kind === 'insurance' ? ShieldCheck
      : r.kind === 'maintenance' ? Wrench
      : r.subject_type === 'driver' ? IdCard
      : TruckIcon;
  const pressFor = (r: RenewalItem): (() => void) | undefined => {
    if (r.kind === 'insurance') return canEdit ? openInsurance : undefined;
    if (r.subject_type === 'driver') return () => router.push(`/driver/${r.subject_id}`);
    if (r.kind === 'maintenance') return () => router.push('/maintenance');
    if (r.subject_type === 'truck' || r.subject_type === 'trailer') return () => router.push('/(tabs)/fleet');
    return undefined;
  };

  const groups: { state: RenewalState; rows: RenewalItem[] }[] = [];
  for (const i of shown) {
    const g = groups[groups.length - 1];
    if (g && g.state === i.state) g.rows.push(i); else groups.push({ state: i.state, rows: [i] });
  }

  const body = loading ? <ListSkeleton count={6} />
    : failed ? <ErrorRetry message={t('owner.ren.failed', 'Could not load renewals.')} onRetry={() => { setLoading(true); load(); }} />
    : (
      <>
        <StatRow items={[
          { value: counts.overdue, label: t('owner.ren.statOverdue', 'overdue'), color: counts.overdue ? colors.error : undefined },
          { value: counts.soon, label: t('owner.ren.statSoon', 'in the next 30 days'), color: counts.soon ? colors.warning : undefined },
          { value: data?.insurance_expiry ? dayText(data.insurance_expiry) : '—', label: t('owner.ren.statIns', 'insurance expires'), onPress: canEdit ? openInsurance : undefined },
        ]} />
        <Toolbar chips={{ items: chipItems, value: chip, onChange: setChip }} onClear={() => setChip('all')} shown={shown.length} total={items.length} />
        {counts.missing > 0 && chip === 'all' ? (
          <Notice tone="info">{t('owner.ren.missingNote', { count: counts.missing, defaultValue: '{{count}} dates aren’t on file. Add them so the reminders can work.' })}</Notice>
        ) : null}
        {groups.length ? groups.map((g) => (
          <View key={g.state}>
            <GroupHeader label={stateLabel(t, g.state)} count={g.rows.length} color={STATE_COLOR[g.state]} />
            <Panel>
              {g.rows.map((r) => (
                <ListRow
                  key={r.key}
                  leading={<IconTile icon={iconFor(r)} tone={STATE_COLOR[r.state]} />}
                  title={`${renewalWhat(t, r)} · ${r.subject_type === 'carrier' ? t('owner.ren.company', 'Your company') : r.subject_type === 'trailer' ? t('owner.svc.trailerUnit', { unit: r.subject, defaultValue: 'Trailer {{unit}}' }) : r.subject_type === 'truck' ? t('owner.truckUnit', { unit: r.subject, defaultValue: 'Truck {{unit}}' }) : r.subject}`}
                  subtitle={r.due_on ? dayText(r.due_on) : undefined}
                  trailing={<Text style={[s.when, { color: STATE_COLOR[r.state] }]}>{renewalWhen(t, r)}</Text>}
                  onPress={pressFor(r)}
                  chevron={!!pressFor(r)}
                />
              ))}
            </Panel>
          </View>
        )) : items.length === 0
          ? <Panel><EmptyState icon={CalendarClock} title={t('owner.ren.none', 'Nothing to renew yet')} body={t('owner.ren.noneBody', 'Add drivers, trucks and trailers and their dates show up here.')} /></Panel>
          : <Panel><EmptyState icon={Search} title={t('owner.noMatch', 'Nothing matches')} /></Panel>}
        <Text style={s.foot}>{t('owner.ren.pushNote', 'The office gets a phone reminder a month, two weeks, a week and a day before each date, on the day, and weekly after it passes.')}</Text>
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
          title={t('owner.ren.title', 'Renewals')}
          subtitle={t('owner.ren.subtitle', 'CDLs, medical cards, registrations, inspections, insurance and service')}
          right={canEdit ? <IconButton icon={ShieldCheck} label={t('owner.ins.button', 'Insurance date')} onPress={openInsurance} /> : undefined}
        />
        {body}
      </ScrollView>

      <Sheet
        visible={insOpen}
        onClose={() => setInsOpen(false)}
        title={t('owner.ins.title', 'Insurance expiry')}
        footer={<Button label={t('owner.ins.save', 'Save')} onPress={() => saveInsurance(false)} loading={insBusy === 'save'} />}
      >
        {insErr ? <Notice tone="error">{insErr}</Notice> : null}
        <Text style={s.body}>{t('owner.ins.body', 'The date on your liability insurance certificate. You get a reminder before it runs out.')}</Text>
        <Field label={t('owner.ins.expiresOn', 'Expires on')} placeholder="YYYY-MM-DD" value={insDate} onChangeText={setInsDate} autoCapitalize="none" autoCorrect={false} />
        {data?.insurance_expiry ? (
          <Button label={t('owner.ins.clear', 'Clear date')} variant="secondary" loading={insBusy === 'clear'} onPress={() => saveInsurance(true)} style={{ marginTop: 8 }} />
        ) : null}
      </Sheet>
    </Screen>
  );
}

const s = StyleSheet.create({
  when: { fontSize: 13.5, fontWeight: '600' },
  foot: { fontSize: 13, color: colors.textTertiary, marginTop: 12, lineHeight: 18 },
  body: { fontSize: 15, color: colors.textSecondary, lineHeight: 21, marginBottom: 12 },
});
