import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, StyleSheet, ScrollView, RefreshControl, Alert } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Handshake, Plus, Search, ShieldCheck, Pencil, BadgeCheck, Ban, Undo2, Trash2, Bookmark } from 'lucide-react-native';
import Text from '../src/components/AppText';
import { colors } from '../src/constants/theme';
import {
  Screen, BackBar, PageHeader, SectionLabel, Panel, ListRow, Avatar, Button, IconButton, Notice, Sheet, InfoRow, StatRow, GUTTER,
} from '../src/components/ui';
import { ErrorRetry, ListSkeleton, EmptyState, Toolbar, matches } from '../src/components/ListKit';
import { toast } from '../src/components/Toast';
import {
  BROKER_EDITORS, BlockSheet, BrokerFormSheet, FmcsaFacts, FmcsaPill, PreferredPill, VerifyPill, fmcsaLabel, reasonText,
} from '../src/components/BrokerSheets';
import { getBrokers, getLoads, editBroker, deleteBroker, checkBroker, apiError } from '../src/services/operator';
import useMyRole from '../src/hooks/useMyRole';
import { money, shortDate } from '../src/lib/format';
import type { Broker, BrokerList, Load } from '../src/types';

type Row = {
  key: string;
  name: string;
  email: string | null;
  saved: Broker | null;
  loads: Load[];
  revenue: number;
  open: number;
};

const DONE = new Set(['delivered', 'cancelled']);
const blocked = (b: Broker | null) => !!b && (b.is_blocked || b.verification_status === 'blocked');

/**
 * Brokers: everyone the carrier books loads with. Saved brokers carry the
 * office's record (verified or blocked, terms), an FMCSA check from FMCSA's
 * registry and days to pay from real invoices; brokers only seen on loads are
 * listed too, ready to save. Nothing is estimated: with no FMCSA key on the
 * server the check says so, and days to pay stays empty until an invoice is paid.
 */
export default function BrokersScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ broker?: string }>();
  const role = useMyRole();
  const canEdit = !!role && BROKER_EDITORS.includes(role);

  const [list, setList] = useState<BrokerList | null>(null);
  const [loads, setLoads] = useState<Load[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [q, setQ] = useState('');
  const [chip, setChip] = useState('all');
  const [openKey, setOpenKey] = useState<string | null>(params.broker ? 'b:' + params.broker : null);
  const [form, setForm] = useState<{ broker?: Broker; seed?: { company_name: string; email: string | null } } | null>(null);
  const [blocking, setBlocking] = useState<Broker | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const loaded = useRef(false);

  const load = useCallback(async () => {
    try {
      const [b, l] = await Promise.all([getBrokers(), getLoads().catch(() => [] as Load[])]);
      setList(b); setLoads(l);
      loaded.current = true;
      setFailed(false);
    } catch {
      if (!loaded.current) setFailed(true);
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const rows = useMemo<Row[]>(() => {
    if (!list) return [];
    const byId = new Map(loads.map((l) => [l.id, l]));
    const pick = (ids?: string[]) => (ids ?? []).map((id) => byId.get(id)).filter((l): l is Load => !!l);
    const tally = (key: string, name: string, email: string | null, saved: Broker | null, ls: Load[], fallback: { revenue: number; open: number }): Row => ({
      key, name, email, saved,
      loads: [...ls].sort((a, b) => b.created_at.localeCompare(a.created_at)),
      revenue: ls.length ? ls.reduce((s, l) => s + (l.rate ?? 0), 0) : fallback.revenue,
      open: ls.length ? ls.filter((l) => !DONE.has(l.status)).length : fallback.open,
    });
    return [
      ...list.brokers.map((b) => tally('b:' + b.id, b.company_name, b.email, b, pick(b.load_ids), { revenue: b.stats.revenue, open: b.stats.open_loads })),
      ...list.unsaved.map((u) => tally('u:' + u.key, u.company_name || u.email || t('broker.unnamed', 'Unnamed broker'), u.email, null, pick(u.load_ids), { revenue: u.revenue, open: u.open_loads })),
    ].sort((a, b) => (b.open > 0 ? 1 : 0) - (a.open > 0 ? 1 : 0) || b.revenue - a.revenue);
  }, [list, loads, t]);

  const tests: Record<string, (r: Row) => boolean> = {
    all: () => true,
    saved: (r) => !!r.saved,
    unsaved: (r) => !r.saved,
    check: (r) => !!r.saved && !blocked(r.saved) && r.saved.fmcsa?.status !== 'ok',
    blocked: (r) => blocked(r.saved),
  };
  const narrowed = rows.filter((r) => matches(q, r.name, r.email, r.saved?.mc_number, r.saved?.contact_name));
  const shown = narrowed.filter(tests[chip] ?? tests.all);
  const chipItems = [
    { key: 'all', label: t('broker.chip.all', 'All') },
    { key: 'saved', label: t('broker.chip.saved', 'Saved') },
    { key: 'unsaved', label: t('broker.chip.unsaved', 'Not saved') },
    { key: 'check', label: t('broker.chip.check', 'Needs a check') },
    { key: 'blocked', label: t('broker.chip.blocked', 'Blocked') },
  ].map((c) => ({ ...c, count: narrowed.filter(tests[c.key]).length }))
    .filter((c) => c.key === 'all' || c.key === chip || c.count > 0);

  const owed = rows.reduce((s, r) => s + (r.saved?.stats.owed ?? 0), 0);
  const paid = rows.reduce((s, r) => s + (r.saved?.stats.avg_days_to_pay != null ? r.saved.stats.paid_invoices : 0), 0);
  const avgPay = paid
    ? rows.reduce((s, r) => s + (r.saved?.stats.avg_days_to_pay != null ? r.saved.stats.avg_days_to_pay * r.saved.stats.paid_invoices : 0), 0) / paid
    : null;

  const open = rows.find((r) => r.key === openKey) ?? null;

  const upsert = (b: Broker) => setList((prev) => prev && ({
    ...prev,
    brokers: prev.brokers.map((x) => (x.id === b.id ? { ...b, load_ids: b.load_ids ?? x.load_ids } : x)),
  }));
  const act = async (key: string, run: () => Promise<Broker>, done?: string) => {
    setBusy(key);
    try { upsert(await run()); if (done) toast.success(done); }
    catch (e) { toast.error(apiError(e, t('broker.saveFailed', 'Couldn’t save the broker. Try again.'))); }
    finally { setBusy(null); }
  };

  const verify = (b: Broker) => Alert.alert(
    t('broker.verifyQ', { name: b.company_name, defaultValue: 'Mark {{name}} verified?' }),
    b.domains.length
      ? t('broker.verifyBody', { domains: b.domains.join(', '), defaultValue: 'Mail from {{domains}} that passes the sender checks will count as this broker, and Olink may answer their routine questions on its own when your auto-reply settings allow it.' })
      : t('broker.verifyNoDomain', 'This broker has no email domain saved, so only the badge changes until you add one.'),
    [
      { text: t('common.cancel', 'Cancel'), style: 'cancel' },
      { text: t('broker.markVerified', 'Mark verified'), onPress: () => act('verify', () => editBroker(b.id, { verification_status: 'verified' }), t('broker.verifiedToast', 'Marked verified.')) },
    ],
  );
  const remove = (b: Broker) => Alert.alert(
    t('broker.removeQ', { name: b.company_name, defaultValue: 'Remove {{name}}?' }),
    t('broker.removeBody', 'Their saved record goes. Loads and invoices stay, and the broker shows as not saved again.'),
    [
      { text: t('common.cancel', 'Cancel'), style: 'cancel' },
      {
        text: t('broker.remove', 'Remove broker'), style: 'destructive',
        onPress: async () => {
          try { await deleteBroker(b.id); setOpenKey(null); toast.success(t('broker.removed', 'Broker removed.')); load(); }
          catch (e) { toast.error(apiError(e, t('broker.removeFailed', 'Couldn’t remove the broker. Try again.'))); }
        },
      },
    ],
  );

  const ready = list?.fmcsa_ready ?? false;

  const body = loading ? <ListSkeleton count={5} />
    : failed ? <ErrorRetry message={t('broker.loadFailed', 'Could not load brokers.')} onRetry={() => { setLoading(true); load(); }} />
    : (
      <>
        <StatRow items={[
          { value: rows.length, label: t('broker.stat.brokers', 'brokers') },
          { value: money(owed), label: t('broker.stat.owed', 'owed to you') },
          { value: avgPay != null ? t('broker.days', { n: Math.round(avgPay), defaultValue: '{{n}} days' }) : '—', label: t('broker.stat.days', 'average days to pay') },
        ]} />
        <Toolbar
          search={{ value: q, onChange: setQ, placeholder: t('broker.search', 'Search brokers, MC or contact') }}
          chips={{ items: chipItems, value: chip, onChange: setChip }}
          onClear={() => { setQ(''); setChip('all'); }}
          shown={shown.length}
          total={rows.length}
        />
        {!ready ? <Notice tone="info">{t('broker.noKey', 'FMCSA checks need a free FMCSA web key on the server. Until it is added, checks can’t run.')}</Notice> : null}
        {shown.length ? (
          <Panel>
            {shown.map((r) => {
              const sv = r.saved;
              const dtp = sv?.stats.avg_days_to_pay;
              const sub = [
                r.loads.length || sv?.stats.loads ? t('broker.loadsN', { count: r.loads.length || sv?.stats.loads || 0, defaultValue: '{{count}} loads' }) : null,
                r.open ? t('broker.openN', { n: r.open, defaultValue: '{{n}} open' }) : null,
                dtp != null ? t('broker.paysInLower', { n: Math.round(dtp), defaultValue: 'pays in {{n}} days' }) : null,
              ].filter(Boolean).join(' · ');
              return (
                <ListRow
                  key={r.key}
                  leading={<Avatar name={r.name} />}
                  title={r.name}
                  trailing={<Text style={s.money}>{money(r.revenue)}</Text>}
                  subtitle={sub || (r.email ?? '—')}
                  onPress={() => setOpenKey(r.key)}
                  chevron
                >
                  <View style={s.pills}>
                    {sv ? (
                      blocked(sv) || sv.verification_status === 'verified'
                        ? <VerifyPill v={sv.verification_status} blocked={blocked(sv)} />
                        : <FmcsaPill status={sv.fmcsa?.status} />
                    ) : <Text style={s.notSaved}>{t('broker.notSaved', 'Not saved')}</Text>}
                  </View>
                </ListRow>
              );
            })}
          </Panel>
        ) : rows.length === 0
          ? <Panel><EmptyState icon={Handshake} title={t('broker.none', 'No brokers yet')} body={t('broker.noneBody', 'They appear here once a load is booked with them, or when you add one.')} /></Panel>
          : <Panel><EmptyState icon={Search} title={t('broker.noMatch', 'Nothing matches')} /></Panel>}
      </>
    );

  const sv = open?.saved ?? null;
  const isBlocked = blocked(sv);

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: insets.bottom + 60 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        showsVerticalScrollIndicator={false}
      >
        <BackBar label={t('team.back', 'Business')} />
        <PageHeader
          title={t('broker.title', 'Brokers')}
          subtitle={t('broker.subtitle', 'FMCSA checks, how fast they pay and their loads')}
          right={canEdit ? <IconButton icon={Plus} label={t('broker.add', 'Add broker')} onPress={() => setForm({})} /> : undefined}
        />
        {body}
      </ScrollView>

      <Sheet
        visible={!!open}
        onClose={() => setOpenKey(null)}
        eyebrow={sv?.mc_number ? `MC ${sv.mc_number}` : open?.email ?? undefined}
        title={open?.name ?? ''}
      >
        {open ? (
          <>
            {sv ? (
              <View style={s.pills}>
                <VerifyPill v={sv.verification_status} blocked={isBlocked} />
                {sv.is_preferred ? <PreferredPill /> : null}
              </View>
            ) : (
              <>
                <Notice tone="info">{t('broker.saveWhy', 'Save this broker to check them with FMCSA, set their terms and billing email, and track how fast they pay.')}</Notice>
                {canEdit ? <Button label={t('broker.saveThis', 'Save this broker')} icon={Bookmark} onPress={() => setForm({ seed: { company_name: open.name, email: open.email } })} /> : null}
              </>
            )}
            {sv && isBlocked && sv.block_reason ? <Text style={[s.line, { color: colors.error }]}>{t('broker.blockedFor', { reason: sv.block_reason, defaultValue: 'Blocked: {{reason}}' })}</Text> : null}

            <SectionLabel>{t('broker.money', 'Money')}</SectionLabel>
            <Panel>
              <InfoRow label={t('broker.booked', 'Booked with them')} value={money(open.revenue)} />
              {sv ? (
                <>
                  <InfoRow label={t('broker.daysToPay', 'Days to pay')} value={sv.stats.avg_days_to_pay != null ? t('broker.days', { n: Math.round(sv.stats.avg_days_to_pay), defaultValue: '{{n}} days' }) : '—'} />
                  <InfoRow label={t('broker.owed', 'Owed to you')} value={money(sv.stats.owed)} />
                  {sv.stats.overdue > 0 ? <InfoRow label={t('broker.overdue', 'Overdue')} value={money(sv.stats.overdue)} valueColor={colors.error} /> : null}
                  <InfoRow label={t('broker.termsShort', 'Payment terms')} value={sv.payment_terms != null ? t('broker.days', { n: sv.payment_terms, defaultValue: '{{n}} days' }) : '—'} />
                </>
              ) : null}
            </Panel>
            {sv && sv.stats.avg_days_to_pay == null ? <Text style={s.foot}>{t('broker.daysLater', 'Days to pay shows once one of their invoices is paid.')}</Text> : null}

            {sv ? (
              <>
                <SectionLabel>{t('broker.fmcsaCheck', 'FMCSA check')}</SectionLabel>
                <Panel style={{ padding: 16 }}>
                  <FmcsaPill status={sv.fmcsa?.status} />
                  {sv.fmcsa ? <FmcsaFacts fmcsa={sv.fmcsa} /> : null}
                  {sv.fmcsa?.checked_at ? <Text style={s.foot}>{t('broker.checkedOn', { date: shortDate(sv.fmcsa.checked_at), defaultValue: 'Checked {{date}}' })}</Text> : null}
                  {!ready ? <Text style={s.foot}>{t('broker.noKey', 'FMCSA checks need a free FMCSA web key on the server. Until it is added, checks can’t run.')}</Text>
                    : !(sv.mc_number || sv.dot_number) ? <Text style={s.foot}>{t('broker.needNumber', 'Add an MC or DOT number to check this broker with FMCSA.')}</Text>
                    : canEdit ? (
                      <Button
                        label={sv.fmcsa ? t('broker.checkAgain', 'Check again') : t('broker.checkNow', 'Check with FMCSA')}
                        icon={ShieldCheck}
                        variant="secondary"
                        loading={busy === 'check'}
                        onPress={() => act('check', () => checkBroker(sv.id), undefined)}
                        style={{ marginTop: 12 }}
                      />
                    ) : null}
                </Panel>

                <SectionLabel>{t('broker.details', 'Details')}</SectionLabel>
                <Panel>
                  <InfoRow label={t('broker.contact', 'Contact name')} value={sv.contact_name || '—'} />
                  <InfoRow label={t('broker.loadEmail', 'Load email')} value={sv.email || '—'} />
                  <InfoRow label={t('broker.phone', 'Phone')} value={sv.phone || '—'} />
                  <InfoRow label={t('broker.billingEmail', 'Billing email')} value={sv.billing_email || '—'} />
                  <InfoRow label={t('broker.dot', 'USDOT number')} value={sv.dot_number || '—'} mono />
                </Panel>

                {canEdit ? (
                  <View style={s.actions}>
                    <Button label={t('broker.editShort', 'Edit')} icon={Pencil} variant="secondary" onPress={() => setForm({ broker: sv })} style={{ flex: 1 }} />
                    {isBlocked
                      ? <Button label={t('broker.unblock', 'Unblock')} icon={Undo2} variant="secondary" loading={busy === 'unblock'} onPress={() => act('unblock', () => editBroker(sv.id, { verification_status: 'pending' }), t('broker.unblocked', 'Unblocked.'))} style={{ flex: 1 }} />
                      : sv.verification_status !== 'verified'
                        ? <Button label={t('broker.markVerified', 'Mark verified')} icon={BadgeCheck} variant="ghost" loading={busy === 'verify'} onPress={() => verify(sv)} style={{ flex: 1 }} />
                        : null}
                  </View>
                ) : null}
                {canEdit && !isBlocked ? <Button label={t('broker.block', 'Block broker')} icon={Ban} variant="danger" onPress={() => setBlocking(sv)} style={{ marginTop: 10 }} /> : null}
                {canEdit ? <Button label={t('broker.remove', 'Remove broker')} icon={Trash2} variant="secondary" onPress={() => remove(sv)} style={{ marginTop: 10 }} /> : null}
              </>
            ) : null}

            <SectionLabel>{t('broker.theirLoads', 'Their loads')}</SectionLabel>
            {open.loads.length ? (
              <Panel>
                {open.loads.slice(0, 20).map((l) => (
                  <ListRow
                    key={l.id}
                    title={l.load_number ? `#${l.load_number}` : t('broker.load', 'Load')}
                    subtitle={[l.pickup_location, l.delivery_location].filter(Boolean).join(' → ') || '—'}
                    trailing={l.rate != null ? money(l.rate) : '—'}
                    onPress={() => { setOpenKey(null); router.push(`/load/${l.id}`); }}
                    chevron
                  />
                ))}
              </Panel>
            ) : <Text style={s.foot}>{t('broker.noLoads', 'No loads with this broker yet.')}</Text>}
          </>
        ) : null}
      </Sheet>

      <BrokerFormSheet
        visible={!!form}
        broker={form?.broker ?? null}
        seed={form?.seed ?? null}
        onClose={() => setForm(null)}
        onSaved={(b, isNew) => {
          setForm(null);
          toast.success(isNew ? t('broker.savedToast', 'Broker saved.') : t('broker.changesSaved', 'Changes saved.'));
          if (isNew) load(); else upsert(b);
          setOpenKey('b:' + b.id);
          if (isNew && b.fmcsa && b.fmcsa.status !== 'ok') toast.error(`${fmcsaLabel(t, b.fmcsa.status)}. ${reasonText(t, b.fmcsa.reasons[0] ?? '')}`);
        }}
      />
      <BlockSheet broker={blocking} onClose={() => setBlocking(null)} onSaved={(b) => { setBlocking(null); upsert(b); toast.success(t('broker.blockedToast', 'Broker blocked.')); }} />
    </Screen>
  );
}

const s = StyleSheet.create({
  money: { fontSize: 15, color: colors.textBody, fontWeight: '600' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  notSaved: { fontSize: 13, color: colors.textTertiary },
  line: { fontSize: 14, marginTop: 10 },
  foot: { fontSize: 13, color: colors.textTertiary, marginTop: 8, lineHeight: 18 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 16 },
});
