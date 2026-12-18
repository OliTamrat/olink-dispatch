import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import * as Haptics from 'expo-haptics';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Wallet, Download, Printer, Search } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';

import Text from './AppText';
import { toast } from './Toast';
import { Panel, ListRow, InfoRow, StatRow, SectionLabel, Avatar, Button, EmptyState, Sheet, Notice } from './ui';
import { Toolbar, GroupHeader, ErrorRetry, ListSkeleton, optionsFrom, matches, inWindow } from './ListKit';
import StatusBadge from './StatusBadge';
import { colors } from '../constants/theme';
import { getMyStaffPayStubs, getStaffPayMembers, getStaffPayStubs } from '../services/operator';
import { staffStubStatement, type StatementCompany } from '../lib/payStatement';
import type { CarrierProfile, StaffPayMember, StaffPayStub } from '../types';

/**
 * Office staff pay stubs (Payroll → Office staff).
 *
 * Owners and accountants see everyone's stubs; everyone else sees only their
 * own finalized and paid stubs — the same split the web dashboard and the
 * server's READ_POLICY enforce. Stubs are built and finalized on the web; here
 * they are viewed, printed and shared in the shared pay statement design
 * (src/lib/payStatement.ts, identical to the web copy — ADR-0016).
 */
export default function StaffPayStubs({ role, carrier }: { role: string | null | undefined; carrier: CarrierProfile | null }) {
  const { t } = useTranslation();
  const manages = role === 'owner' || role === 'accountant';

  const [stubs, setStubs] = useState<StaffPayStub[]>([]);
  const [members, setMembers] = useState<StaffPayMember[]>([]);
  const [myYtd, setMyYtd] = useState(0);
  const [person, setPerson] = useState('');   // '' = everyone
  const [q, setQ] = useState('');
  const [chip, setChip] = useState('all');
  const [when, setWhen] = useState('');
  const [sort, setSort] = useState('newest');
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [stale, setStale] = useState(false);
  const loadedOnce = useRef(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<StaffPayStub | null>(null);

  const load = useCallback(async () => {
    try {
      if (manages) {
        const [m, s] = await Promise.all([getStaffPayMembers(), getStaffPayStubs()]);
        setMembers(m);
        setStubs(s);
      } else {
        const mine = await getMyStaffPayStubs();
        setStubs(mine.stubs);
        setMyYtd(mine.ytd_paid);
      }
      setFailed(false); setStale(false); loadedOnce.current = true;
    } catch {
      // Keep what is already on screen if a refresh fails.
      if (loadedOnce.current) setStale(true); else setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [manages]);

  useEffect(() => { if (role !== undefined) load(); }, [load, role]);

  const company: StatementCompany = {
    name: carrier?.name || '',
    address: carrier?.address ?? null,
    phone: carrier?.contact_phone ?? null,
    email: carrier?.contact_email ?? null,
    mc_number: carrier?.mc_number ?? null,
    dot_number: carrier?.dot_number ?? null,
    logo_url: carrier?.logo_url ?? null,
    brand_color: carrier?.brand_color ?? null,
  };

  async function output(stub: StaffPayStub, how: 'pdf' | 'print') {
    if (busy) return;
    setBusy(stub.id);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      const html = staffStubStatement(stub, company);
      if (how === 'print') {
        await Print.printAsync({ html });
      } else {
        const { uri } = await Print.printToFileAsync({ html, base64: false });
        await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: `${stub.employee_name} pay statement` });
      }
    } catch {
      toast.error(t('staffPay.pdfFailed'));
    } finally {
      setBusy(null);
    }
  }

  const ORDER = ['draft', 'finalized', 'paid'];
  const statusLabel = (k: string) => (k === 'draft' ? t('status.draft', 'Draft') : k === 'finalized' ? t('status.finalized', 'Finalized') : k === 'paid' ? t('status.paid', 'Paid') : k);
  const statusTone = (k: string) => (k === 'draft' ? colors.warning : k === 'paid' || k === 'finalized' ? colors.success : colors.textMuted);
  const narrowed = useMemo(() => stubs.filter((st) =>
    (!person || st.user_id === person) && inWindow(`${st.period_end.slice(0, 10)}T12:00:00`, when) &&
    matches(q, st.employee_name, st.position),
  ), [stubs, person, when, q]);
  const counts: Record<string, number> = { all: narrowed.length };
  for (const st of narrowed) counts[st.status] = (counts[st.status] ?? 0) + 1;
  const statuses = [...ORDER.filter((k) => counts[k]), ...Object.keys(counts).filter((k) => k !== 'all' && !ORDER.includes(k))];
  const shown = useMemo(() => {
    const by: Record<string, (a: StaffPayStub, b: StaffPayStub) => number> = {
      newest: (a, b) => b.period_end.localeCompare(a.period_end),
      amount: (a, b) => b.net_pay - a.net_pay,
      name: (a, b) => a.employee_name.localeCompare(b.employee_name),
    };
    return narrowed.filter((st) => chip === 'all' || st.status === chip).sort(by[sort] ?? by.newest);
  }, [narrowed, chip, sort]);
  const clear = () => { setQ(''); setChip('all'); setPerson(''); setWhen(''); };

  if (loading) {
    return <ListSkeleton count={4} />;
  }
  if (failed) {
    return <ErrorRetry message={t('staffPay.loadFailed')} onRetry={() => { setLoading(true); load(); }} />;
  }

  const paidThisYear = manages
    ? (person ? members.find((m) => m.user_id === person)?.ytd_paid ?? 0 : members.reduce((sum, m) => sum + m.ytd_paid, 0))
    : myYtd;
  const personOptions = members.length
    ? [{ value: '', label: t('staffPay.everyone') }, ...members.map((m) => ({ value: m.user_id, label: m.full_name }))]
    : optionsFrom(stubs, (st) => st.user_id, t('staffPay.everyone')).map((o) => ({ ...o, label: o.value ? stubs.find((st) => st.user_id === o.value)?.employee_name ?? o.label : o.label }));
  const row = (st: StaffPayStub) => (
    <ListRow
      key={st.id}
      leading={<Avatar name={st.employee_name} />}
      title={st.employee_name}
      trailing={<Text style={s.amount}>{money(st.net_pay)}</Text>}
      subtitle={`${st.position ? `${st.position} · ` : ''}${range(st.period_start, st.period_end)}`}
      trailingSub={<StatusBadge status={st.status} />}
      onPress={() => setOpen(st)}
    />
  );

  return (
    <View>
      <Text style={s.intro}>{manages ? t('staffPay.introManage') : t('staffPay.introMine')}</Text>
      {stale ? <View style={{ marginBottom: 12 }}><Notice>{t('v5more.common.stale', 'Can’t reach the server. Showing the last data.')}</Notice></View> : null}

      <StatRow items={[
        { value: money(paidThisYear), label: t('staffPay.paidThisYear') },
        { value: shown.length, label: t('staffPay.stubs') },
      ]} />

      <SectionLabel>{t('staffPay.stubs')}</SectionLabel>
      {stubs.length > 0 ? (
        <Toolbar
          search={{ value: q, onChange: setQ, placeholder: manages ? t('v5more.staff.search', 'Search name or position') : t('v5more.staff.searchMine', 'Search position') }}
          chips={{
            value: chip, onChange: setChip,
            items: [
              { key: 'all', label: t('v5more.common.all', 'All'), count: counts.all },
              ...statuses.map((k) => ({ key: k, label: statusLabel(k), count: counts[k] })),
            ],
          }}
          filters={[
            ...(manages ? [{ key: 'person', label: t('v5more.staff.person', 'Person'), value: person, onChange: setPerson, options: personOptions }] : []),
            {
              key: 'when', label: t('v5more.staff.periodEnd', 'Period ended'), value: when, onChange: setWhen,
              options: [
                { value: '', label: t('v5more.when.any', 'Any time') },
                { value: 'past7', label: t('v5more.when.past7', 'Last 7 days') },
                { value: 'past30', label: t('v5more.when.past30', 'Last 30 days') },
              ],
            },
          ]}
          sort={{
            value: sort, onChange: setSort,
            options: [
              { value: 'newest', label: t('v5more.sort.newest', 'Newest first') },
              { value: 'amount', label: t('v5more.staff.sortAmount', 'Largest net pay') },
              ...(manages ? [{ value: 'name', label: t('v5more.staff.sortName', 'Name A–Z') }] : []),
            ],
          }}
          onClear={clear}
          shown={shown.length}
          total={stubs.length}
        />
      ) : null}
      {stubs.length === 0 ? (
        <Panel><EmptyState icon={Wallet} title={t('staffPay.emptyTitle')} body={manages ? t('staffPay.emptyManage') : t('staffPay.emptyMine')} /></Panel>
      ) : shown.length === 0 ? (
        <Panel>
          <EmptyState
            icon={Search}
            title={t('v5more.common.noMatch', 'Nothing matches')}
            body={t('v5more.common.noMatchBody', 'Try another search or clear the filters.')}
            action={<Button label={t('list.clearFilters', 'Clear filters')} variant="secondary" onPress={clear} style={{ marginTop: 10 }} />}
          />
        </Panel>
      ) : sort === 'newest' ? (
        [...ORDER, ...statuses.filter((k) => !ORDER.includes(k))].map((k) => {
          const list = shown.filter((st) => st.status === k);
          if (!list.length) return null;
          return (
            <View key={k}>
              <GroupHeader label={statusLabel(k)} count={list.length} color={statusTone(k)} />
              <Panel>{list.map(row)}</Panel>
            </View>
          );
        })
      ) : (
        <Panel>{shown.map(row)}</Panel>
      )}
      {manages ? <Text style={s.hint}>{t('staffPay.webHint')}</Text> : null}

      <Sheet
        visible={!!open}
        eyebrow={t('v5more.staff.stub', 'Pay stub')}
        title={open?.employee_name ?? ''}
        onClose={() => setOpen(null)}
        footer={open ? (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button label={t('staffPay.print')} variant="secondary" icon={Printer} style={{ flex: 1 }} disabled={busy !== null} onPress={() => output(open, 'print')} />
            <Button label={t('staffPay.savePdf')} icon={Download} style={{ flex: 1.3 }} loading={busy === open.id} onPress={() => output(open, 'pdf')} />
          </View>
        ) : undefined}
      >
        {open ? (
          <Panel style={{ marginTop: 4 }}>
            <InfoRow label={t('v5more.staff.period', 'Period')} value={range(open.period_start, open.period_end)} />
            {open.position ? <InfoRow label={t('v5more.staff.position', 'Position')} value={open.position} /> : null}
            <InfoRow label={t('v5more.staff.status', 'Status')} value={<StatusBadge status={open.status} />} />
            <InfoRow label={t('staffPay.gross')} value={money(open.gross_pay)} />
            <InfoRow label={t('staffPay.net')} value={money(open.net_pay)} />
          </Panel>
        ) : null}
      </Sheet>
    </View>
  );
}

function money(n: number): string {
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

function range(start: string, end: string): string {
  const f = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return `${f(start)} – ${f(end)}`;
}


const s = StyleSheet.create({
  intro: { fontSize: 14.5, color: colors.textMuted, lineHeight: 19, marginBottom: 14 },
  amount: { fontSize: 16, fontWeight: '600', color: colors.textPrimary, fontVariant: ['lining-nums'] },
  hint: { fontSize: 13, color: colors.textTertiary, marginTop: 12, textAlign: 'center' },
});
