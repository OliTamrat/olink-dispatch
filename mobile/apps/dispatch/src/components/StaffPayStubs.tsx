import React, { useCallback, useEffect, useState } from 'react';
import { View, StyleSheet, ActivityIndicator } from 'react-native';
import * as Haptics from 'expo-haptics';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Wallet, Download, Printer } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';

import Text from './AppText';
import { toast } from './Toast';
import { Panel, ListRow, InfoRow, StatRow, SectionLabel, Avatar, Chips, Button, EmptyState, Sheet } from './ui';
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
  const [person, setPerson] = useState<string | null>(null);   // null = everyone
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<StaffPayStub | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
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
    } catch {
      setFailed(true);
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

  if (loading) {
    return <View style={{ paddingVertical: 40, alignItems: 'center' }}><ActivityIndicator color={colors.accent} /></View>;
  }
  if (failed) {
    return <EmptyState icon={Wallet} title={t('staffPay.loadFailed')} action={<Button label="Try again" variant="secondary" onPress={() => { setLoading(true); load(); }} />} />;
  }

  const shown = person ? stubs.filter((st) => st.user_id === person) : stubs;
  const paidThisYear = manages
    ? (person ? members.find((m) => m.user_id === person)?.ytd_paid ?? 0 : members.reduce((sum, m) => sum + m.ytd_paid, 0))
    : myYtd;

  return (
    <View>
      <Text style={s.intro}>{manages ? t('staffPay.introManage') : t('staffPay.introMine')}</Text>
      {manages && members.length > 0 ? (
        <View style={{ marginBottom: 16 }}>
          <Chips
            value={person ?? 'all'}
            onChange={(k) => setPerson(k === 'all' ? null : k)}
            options={[{ key: 'all', label: t('staffPay.everyone') }, ...members.map((m) => ({ key: m.user_id, label: m.full_name }))]}
          />
        </View>
      ) : null}

      <StatRow items={[
        { value: money(paidThisYear), label: t('staffPay.paidThisYear') },
        { value: shown.length, label: t('staffPay.stubs') },
      ]} />

      <SectionLabel>{t('staffPay.stubs')}</SectionLabel>
      {shown.length === 0 ? (
        <Panel><EmptyState icon={Wallet} title={t('staffPay.emptyTitle')} body={manages ? t('staffPay.emptyManage') : t('staffPay.emptyMine')} /></Panel>
      ) : (
        <Panel>
          {shown.map((st) => (
            <ListRow
              key={st.id}
              leading={<Avatar name={st.employee_name} />}
              title={st.employee_name}
              trailing={<Text style={s.amount}>{money(st.net_pay)}</Text>}
              subtitle={`${st.position ? `${st.position} · ` : ''}${range(st.period_start, st.period_end)}`}
              trailingSub={<StatusBadge status={st.status} />}
              onPress={() => setOpen(st)}
            />
          ))}
        </Panel>
      )}
      {manages ? <Text style={s.hint}>{t('staffPay.webHint')}</Text> : null}

      <Sheet
        visible={!!open}
        eyebrow="Pay stub"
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
            <InfoRow label="Period" value={range(open.period_start, open.period_end)} />
            {open.position ? <InfoRow label="Position" value={open.position} /> : null}
            <InfoRow label="Status" value={<StatusBadge status={open.status} />} />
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
  intro: { fontSize: 13.5, color: colors.textMuted, lineHeight: 19, marginBottom: 14 },
  amount: { fontSize: 15, fontWeight: '600', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  hint: { fontSize: 12, color: colors.textTertiary, marginTop: 12, textAlign: 'center' },
});
