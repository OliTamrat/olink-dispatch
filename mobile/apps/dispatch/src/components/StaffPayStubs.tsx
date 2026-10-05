import React, { useCallback, useEffect, useState } from 'react';
import { View, StyleSheet, Pressable, ActivityIndicator, ScrollView } from 'react-native';
import * as Haptics from 'expo-haptics';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Briefcase, Wallet, Download, Printer } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';

import Text from './AppText';
import { toast } from './Toast';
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
    return <View style={s.center}><ActivityIndicator color={colors.brandLight} /></View>;
  }
  if (failed) {
    return (
      <Pressable style={s.center} onPress={() => { setLoading(true); load(); }}>
        <Text style={s.emptyText}>{t('staffPay.loadFailed')}</Text>
      </Pressable>
    );
  }

  const shown = person ? stubs.filter((st) => st.user_id === person) : stubs;
  const paidThisYear = manages
    ? (person ? members.find((m) => m.user_id === person)?.ytd_paid ?? 0 : members.reduce((sum, m) => sum + m.ytd_paid, 0))
    : myYtd;

  return (
    <View>
      <View style={s.intro}>
        {manages ? <Briefcase size={15} color={colors.brandLight} /> : <Wallet size={15} color={colors.brandLight} />}
        <Text style={s.introText}>{manages ? t('staffPay.introManage') : t('staffPay.introMine')}</Text>
      </View>

      {manages && members.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.chips} contentContainerStyle={{ gap: 8 }}>
          {[{ user_id: null as string | null, full_name: t('staffPay.everyone') }, ...members].map((m) => {
            const active = person === m.user_id;
            return (
              <Pressable key={m.user_id ?? 'all'} accessibilityRole="button" accessibilityState={{ selected: active }}
                onPress={() => { Haptics.selectionAsync(); setPerson(m.user_id); }}
                style={[s.chip, active && s.chipActive]}>
                <Text style={[s.chipText, active && s.chipTextActive]}>{m.full_name}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}

      <View style={s.stats}>
        <View style={s.stat}>
          <Text style={s.statValue}>{shown.length}</Text>
          <Text style={s.statLabel}>{t('staffPay.stubs')}</Text>
        </View>
        <View style={s.stat}>
          <Text style={[s.statValue, { color: colors.success }]}>{money(paidThisYear)}</Text>
          <Text style={s.statLabel}>{t('staffPay.paidThisYear')}</Text>
        </View>
      </View>

      {shown.length === 0 ? (
        <View style={s.empty}>
          <Wallet size={32} color={colors.border} />
          <Text style={s.emptyTitle}>{t('staffPay.emptyTitle')}</Text>
          <Text style={s.emptyText}>{manages ? t('staffPay.emptyManage') : t('staffPay.emptyMine')}</Text>
        </View>
      ) : shown.map((st) => (
        <View key={st.id} style={s.card}>
          <View style={s.cardHead}>
            <View style={{ flex: 1 }}>
              <Text style={s.name}>{st.employee_name}</Text>
              <Text style={s.period}>{st.position ? `${st.position} · ` : ''}{range(st.period_start, st.period_end)}</Text>
            </View>
            <View style={[s.badge, badgeStyle(st.status)]}>
              <Text style={[s.badgeText, { color: badgeColor(st.status) }]}>{t(`staffPay.status.${st.status}`)}</Text>
            </View>
          </View>
          <View style={s.amounts}>
            <View style={s.amtBox}>
              <Text style={s.amtLabel}>{t('staffPay.gross')}</Text>
              <Text style={s.amtValue}>{money(st.gross_pay)}</Text>
            </View>
            <View style={s.amtBox}>
              <Text style={s.amtLabel}>{t('staffPay.net')}</Text>
              <Text style={[s.amtValue, { color: colors.success }]}>{money(st.net_pay)}</Text>
            </View>
          </View>
          <View style={s.actions}>
            <Pressable accessibilityRole="button" disabled={busy !== null} onPress={() => output(st, 'pdf')}
              style={({ pressed }) => [s.actionBtn, pressed && { opacity: 0.7 }]}>
              {busy === st.id ? <ActivityIndicator size="small" color={colors.brandLight} /> : <Download size={15} color={colors.brandLight} />}
              <Text style={s.actionText}>{t('staffPay.savePdf')}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" disabled={busy !== null} onPress={() => output(st, 'print')}
              style={({ pressed }) => [s.actionBtn, pressed && { opacity: 0.7 }]}>
              <Printer size={15} color={colors.info} />
              <Text style={s.actionText}>{t('staffPay.print')}</Text>
            </Pressable>
          </View>
        </View>
      ))}

      {manages && (
        <View style={s.webHint}>
          <Text style={s.webHintText}>{t('staffPay.webHint')}</Text>
        </View>
      )}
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

function badgeColor(status: StaffPayStub['status']): string {
  return status === 'paid' ? colors.success : status === 'finalized' ? colors.brandLight : colors.warning;
}

function badgeStyle(status: StaffPayStub['status']) {
  return { borderColor: badgeColor(status) };
}

const s = StyleSheet.create({
  center: { paddingVertical: 48, alignItems: 'center' },
  intro: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  introText: { flex: 1, fontSize: 13, color: colors.textMuted },
  chips: { marginBottom: 12 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 0.5, borderColor: colors.border },
  chipActive: { backgroundColor: colors.brand, borderColor: colors.brand },
  chipText: { fontSize: 13, fontWeight: '700', color: colors.textMuted },
  chipTextActive: { color: colors.white },
  stats: { flexDirection: 'row', gap: 12, marginBottom: 16 },
  stat: { flex: 1, backgroundColor: colors.card, borderRadius: 14, padding: 14, borderWidth: 0.5, borderColor: colors.border },
  statValue: { fontSize: 20, fontWeight: '800', color: colors.textPrimary, letterSpacing: -0.4 },
  statLabel: { fontSize: 12, color: colors.textTertiary, marginTop: 2 },
  empty: { alignItems: 'center', paddingVertical: 40, gap: 8 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: colors.textSecondary },
  emptyText: { fontSize: 13, color: colors.textMuted, textAlign: 'center', paddingHorizontal: 24 },
  card: { backgroundColor: colors.card, borderRadius: 16, padding: 16, borderWidth: 0.5, borderColor: colors.border, marginBottom: 12 },
  cardHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 12 },
  name: { fontSize: 16, fontWeight: '800', color: colors.textPrimary },
  period: { fontSize: 12, color: colors.textTertiary, marginTop: 2 },
  badge: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  badgeText: { fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5 },
  amounts: { flexDirection: 'row', gap: 12, marginBottom: 12 },
  amtBox: { flex: 1, backgroundColor: colors.bg, borderRadius: 12, padding: 12 },
  amtLabel: { fontSize: 11, color: colors.textTertiary, fontWeight: '600' },
  amtValue: { fontSize: 18, fontWeight: '800', color: colors.textPrimary, marginTop: 2 },
  actions: { flexDirection: 'row', gap: 10, borderTopWidth: 0.5, borderTopColor: colors.border, paddingTop: 12 },
  actionBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: 10, backgroundColor: colors.surface },
  actionText: { fontSize: 13, fontWeight: '700', color: colors.textBody },
  webHint: { paddingVertical: 8 },
  webHintText: { fontSize: 12, color: colors.textTertiary },
});
