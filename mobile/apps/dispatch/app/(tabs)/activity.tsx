import { toast } from '../../src/components/Toast';
import i18n, { setLanguage } from '../../src/i18n';
import { colors, fonts } from '../../src/constants/theme';
import React, { useEffect, useState, useCallback, useRef } from 'react';
import { View, StyleSheet, ScrollView, RefreshControl, Pressable, Alert, Linking } from 'react-native';
import Text from '../../src/components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import {
  Mail, Wallet, Settings, LogOut, Receipt, TruckIcon, Briefcase, Download, Printer, Share2, Send, FileText, CreditCard, RefreshCw,
} from 'lucide-react-native';
import StatusBadge from '../../src/components/StatusBadge';
import StaffPayStubs from '../../src/components/StaffPayStubs';
import { ListSkeleton } from '../../src/components/LoadingSkeleton';
import ErrorRetry from '../../src/components/ErrorRetry';
import {
  Screen, PageHeader, Segmented, Panel, ListRow, InfoRow, StatRow, SectionLabel, Avatar, IconTile, Button, EmptyState,
  Sheet, Field, FormSection, Notice, Chips, GUTTER,
  IntentTile,
} from '../../src/components/ui';
import { getInbox, getSettlements, getCarrier, getDrivers, suggestSettlement, createSettlement, updateCarrier, getSubscription, startCheckout } from '../../src/services/operator';
import { getMe } from '../../src/services/auth';
import { useAuth } from '../../src/services/AuthContext';
import { money, timeAgo, dateRange } from '../../src/lib/format';
import type { InboxThread, Settlement, CarrierProfile, UserProfile, Driver, Subscription } from '../../src/types';
import { driverSettlementStatement, type SettlementForStatement } from '../../src/lib/payStatement';

type Section = 'inbox' | 'settlements' | 'settings';

const usd = (n: number) => money(n, { cents: true });

const INTENT: Record<string, string> = {
  load_offer: 'Load offer', rate_confirmation: 'Rate confirmation', info_request: 'Info request',
  check_call: 'Check call', document_request: 'Document request',
};

/** Settlement statement — the shared Lyft-style design (src/lib/payStatement.ts, same file as web + driver app). */
function generatePaystubHTML(st: Settlement, carrier?: CarrierProfile | null): string {
  return driverSettlementStatement(
    {
      id: st.id,
      period_start: st.period_start || st.created_at || '',
      period_end: st.period_end || st.created_at || '',
      loads: (st.loads || []) as SettlementForStatement['loads'],
      deductions: (st.deductions || []) as SettlementForStatement['deductions'],
      gross_pay: st.gross_pay,
      net_pay: st.net_pay,
      status: st.status,
      notes: st.notes,
      truck_unit: st.truck_unit,
      driver_name: st.driver_name,
      driver_phone: st.driver_phone,
      tax_id_masked: st.driver_tax_id_masked ?? null,
    },
    {
      name: carrier?.name || st.carrier_name || 'Carrier',
      address: carrier?.address ?? null,
      phone: carrier?.contact_phone ?? null,
      email: carrier?.contact_email ?? null,
      mc_number: carrier?.mc_number ?? null,
      dot_number: carrier?.dot_number ?? null,
    },
  );
}

type Suggestion = {
  driver_name: string; loads: { id: string; route: string; pickDate: string; delDate: string; amount: number }[];
  deductions: { id: string; label: string; amount: number }[]; gross_pay: number; net_pay: number; load_count: number;
  dispatch_fee?: number; dispatch_fee_rate?: number | null; total_expenses?: number;
  fuel?: { total: number; gallons: number; count: number };
  warnings?: string[];
};

/** A settlement that can't be right as it stands: no driver name, or nothing paid. */
const needsCheck = (st: Settlement) => !st.driver_name?.trim() || (st.gross_pay === 0 && st.net_pay === 0);

const iso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * More (ADR-0017): Inbox, Payroll and Settings behind one segmented control.
 * Approvals moved to its own tab; an old ?tab=approvals link is forwarded there.
 */
export default function MoreScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const { logout } = useAuth();
  const [section, setSection] = useState<Section>(
    params.tab === 'settlements' || params.tab === 'settings' ? params.tab : 'inbox',
  );
  const [inbox, setInbox] = useState<InboxThread[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [carrier, setCarrier] = useState<CarrierProfile | null>(null);
  const [sub, setSub] = useState<Subscription | null>(null);
  const [billingInterval, setBillingInterval] = useState<'monthly' | 'yearly'>('monthly');
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(false);
  const loaded = useRef(false);
  const [lang, setLang] = useState<'en' | 'es'>(i18n.language === 'es' ? 'es' : 'en');

  // Run payroll
  const [showPayroll, setShowPayroll] = useState(false);
  const [selectedDriver, setSelectedDriver] = useState<Driver | null>(null);
  const [periodStart, setPeriodStart] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');
  const [period, setPeriod] = useState<'this' | 'last' | 'two'>('this');
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [creating, setCreating] = useState<'draft' | 'finalized' | null>(null);

  const [detailSettlement, setDetailSettlement] = useState<Settlement | null>(null);
  const [payrollView, setPayrollView] = useState<'drivers' | 'staff'>('drivers');

  const [showEditCarrier, setShowEditCarrier] = useState(false);
  const [editFields, setEditFields] = useState({ name: '', mc_number: '', dot_number: '', contact_email: '', contact_phone: '', email_address: '', address: '' });
  const [saving, setSaving] = useState(false);

  const fetchData = useCallback(async () => {
    try {
      const [i, s, c, u, d] = await Promise.all([getInbox(), getSettlements(), getCarrier(), getMe(), getDrivers()]);
      setInbox(i); setSettlements(s); setCarrier(c); setUser(u); setDrivers(d);
      setFetchError(false);
      loaded.current = true;
    } catch {
      if (!loaded.current) setFetchError(true);
    } finally { setLoading(false); }
    // Best-effort — never fail the whole screen if billing status is unavailable.
    getSubscription().then((sb) => { setSub(sb); if (sb.interval === 'yearly') setBillingInterval('yearly'); }).catch(() => {});
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);
  useEffect(() => {
    if (params.tab === 'approvals') router.replace('/(tabs)/approvals');
    else if (params.tab === 'inbox' || params.tab === 'settlements' || params.tab === 'settings') setSection(params.tab);
  }, [params.tab]);
  const onRefresh = async () => { setRefreshing(true); await fetchData(); setRefreshing(false); };

  async function handleCheckout() {
    setCheckoutBusy(true);
    try {
      const { url } = await startCheckout(billingInterval);
      if (url) await Linking.openURL(url);
    } catch {
      toast.info('Checkout is unavailable right now. Try again or contact support.');
    } finally { setCheckoutBusy(false); }
  }

  const handleLogout = () => {
    Alert.alert('Sign out?', 'You will need your email and password to sign back in.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => logout() },
    ]);
  };

  const setPeriodPreset = (p: 'this' | 'last' | 'two') => {
    setPeriod(p);
    const end = p === 'last' ? new Date(Date.now() - 7 * 86400000) : new Date();
    const start = new Date(end.getTime() - (p === 'this' || p === 'last' ? 6 : 13) * 86400000);
    setPeriodStart(iso(start)); setPeriodEnd(iso(end)); setSuggestion(null);
  };

  const openPayroll = () => {
    setShowPayroll(true); setSuggestion(null); setPeriodPreset('this');
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  const handleSuggest = async () => {
    if (!selectedDriver) { toast.error('Choose a driver first.'); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(periodStart) || !/^\d{4}-\d{2}-\d{2}$/.test(periodEnd)) {
      toast.error('Dates must be in YYYY-MM-DD format.'); return;
    }
    if (periodStart > periodEnd) { toast.error('The start date must be before the end date.'); return; }
    setSuggestLoading(true);
    try {
      setSuggestion(await suggestSettlement(selectedDriver.id, periodStart, periodEnd));
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || 'Could not build the settlement. Check the dates and try again.';
      toast.error(msg);
    } finally { setSuggestLoading(false); }
  };

  const saveSettlement = async (status: 'draft' | 'finalized') => {
    if (!suggestion || !selectedDriver) return;
    setCreating(status);
    try {
      await createSettlement({
        driver_id: selectedDriver.id, driver_name: suggestion.driver_name,
        driver_phone: selectedDriver.phone || undefined,
        carrier_name: carrier?.name || undefined,
        period_start: periodStart, period_end: periodEnd,
        loads: suggestion.loads, deductions: suggestion.deductions,
        gross_pay: suggestion.gross_pay, net_pay: suggestion.net_pay, status,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.success(status === 'finalized'
        ? `Statement for ${suggestion.driver_name} finalized.`
        : `Draft saved for ${suggestion.driver_name}.`);
      setShowPayroll(false); setSuggestion(null); setSelectedDriver(null);
      fetchData();
    } catch { toast.error(status === 'finalized' ? 'Could not finalize the statement.' : 'Could not save the draft.'); }
    finally { setCreating(null); }
  };

  const shareStatement = async (st: Settlement, how: 'pdf' | 'print' | 'share') => {
    try {
      const html = generatePaystubHTML(st, carrier);
      if (how === 'print') { await Print.printAsync({ html }); return; }
      const { uri } = await Print.printToFileAsync({ html, base64: false });
      await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: `${st.driver_name} statement` });
    } catch { toast.error('Could not create the PDF. Try again.'); }
  };

  const openEditCarrier = () => {
    if (!carrier) return;
    setEditFields({
      name: carrier.name || '', mc_number: carrier.mc_number || '', dot_number: carrier.dot_number || '',
      contact_email: carrier.contact_email || '', contact_phone: carrier.contact_phone || '',
      email_address: carrier.email_address || '', address: carrier.address || '',
    });
    setShowEditCarrier(true);
  };

  const saveCarrier = async () => {
    setSaving(true);
    try {
      const updates: Record<string, string> = {};
      for (const [k, v] of Object.entries(editFields)) if (v.trim()) updates[k] = v.trim();
      await updateCarrier(updates);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.success('Company details saved.');
      setShowEditCarrier(false);
      fetchData();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || 'Could not save the company details.';
      toast.error(msg);
    } finally { setSaving(false); }
  };

  const waiting = inbox.filter((t) => t.status === 'awaiting_approval').length;
  const netTotal = settlements.reduce((sum, st) => sum + st.net_pay, 0);
  const grossTotal = settlements.reduce((sum, st) => sum + st.gross_pay, 0);
  const subStatus = sub ? (sub.tier === 'trial' ? 'Trial' : sub.status === 'past_due' ? 'Past due' : sub.status === 'canceled' ? 'Canceled' : 'Active') : '';
  const subColor = sub?.status === 'past_due' ? colors.error : sub?.tier === 'trial' ? colors.info : colors.success;

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: 120 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        showsVerticalScrollIndicator={false}
      >
        <PageHeader
          eyebrow={carrier?.name || undefined}
          title={section === 'inbox' ? 'Inbox' : section === 'settlements' ? 'Payroll' : 'Settings'}
          subtitle={section === 'inbox' ? `${inbox.length} broker threads${waiting ? ` · ${waiting} waiting on you` : ''}` : undefined}
        />
        <Segmented
          style={{ marginBottom: 18 }}
          value={section}
          onChange={setSection}
          options={[
            { key: 'inbox', label: 'Inbox', icon: Mail },
            { key: 'settlements', label: 'Payroll', icon: Wallet },
            { key: 'settings', label: 'Settings', icon: Settings },
          ]}
        />

        {loading ? <ListSkeleton count={4} />
          : fetchError ? <ErrorRetry message="Could not load this page." onRetry={fetchData} />
          : section === 'inbox' ? (
            inbox.length === 0 ? (
              <EmptyState icon={Mail} title="No broker email yet" body="Once Gmail is connected, every broker thread shows up here with what the agent did." />
            ) : (
              <Panel>
                {inbox.map((t) => (
                  <ListRow
                    key={t.id}
                    leading={<IntentTile intent={t.intent} />}
                    title={t.subject}
                    trailing={<Text style={s.time}>{timeAgo(t.created_at)}</Text>}
                    subtitle={`${INTENT[t.intent] ?? (t.intent ? t.intent.replace(/_/g, ' ') : 'Email')} · ${t.broker_email}`}
                    trailingSub={<StatusBadge status={t.status} />}
                    onPress={() => router.push(`/thread/${t.id}`)}
                  />
                ))}
              </Panel>
            )
          ) : section === 'settlements' ? (
            <>
              <Segmented
                style={{ marginBottom: 18 }}
                value={payrollView}
                onChange={setPayrollView}
                options={[
                  { key: 'drivers', label: i18n.t('staffPay.drivers'), icon: TruckIcon },
                  { key: 'staff', label: i18n.t('staffPay.office'), icon: Briefcase },
                ]}
              />
              {payrollView === 'staff' ? (
                <StaffPayStubs role={user ? (user.role ?? null) : undefined} carrier={carrier} />
              ) : (
                <>
                  <StatRow items={[
                    { value: money(netTotal), label: 'net paid' },
                    { value: money(grossTotal), label: 'gross' },
                    { value: settlements.length, label: 'statements' },
                  ]} />
                  <SectionLabel action="Run payroll" onAction={openPayroll}>Statements</SectionLabel>
                  {settlements.length === 0 ? (
                    <Panel>
                      <EmptyState icon={Wallet} title="No statements yet" body="Run payroll to build a driver's statement from their delivered loads." />
                    </Panel>
                  ) : (
                    <Panel>
                      {settlements.map((st) => {
                        const check = needsCheck(st);
                        const loadCount = Array.isArray(st.loads) ? st.loads.length : 0;
                        return (
                          <ListRow
                            key={st.id}
                            leading={<Avatar name={st.driver_name || '?'} />}
                            title={st.driver_name?.trim() || 'No driver name'}
                            titleStyle={!st.driver_name?.trim() ? { color: colors.warning } : undefined}
                            trailing={<Text style={[s.amount, check && { color: colors.warning }]}>{usd(st.net_pay)}</Text>}
                            subtitle={`${dateRange(st.period_start, st.period_end)} · ${loadCount} ${loadCount === 1 ? 'load' : 'loads'}`}
                            trailingSub={check ? <Text style={s.check}>Check</Text> : <StatusBadge status={st.status} />}
                            onPress={() => setDetailSettlement(st)}
                          />
                        );
                      })}
                    </Panel>
                  )}
                  <Button label="Run payroll" variant="ghost" icon={FileText} onPress={openPayroll} style={{ marginTop: 14 }} />
                </>
              )}
            </>
          ) : (
            <>
              <SectionLabel style={{ marginTop: 0 }}>Pay rules</SectionLabel>
              <Panel>
                <ListRow
                  leading={<IconTile icon={Receipt} />}
                  title="Recurring deductions"
                  subtitle="Fixed weekly charges taken off every settlement"
                  chevron
                  onPress={() => router.push('/deductions')}
                />
              </Panel>

              <SectionLabel>Language · Idioma</SectionLabel>
              <Segmented
                value={lang}
                onChange={(code) => { setLang(code); setLanguage(code); }}
                options={[{ key: 'en', label: 'English' }, { key: 'es', label: 'Español' }]}
              />

              {carrier ? (
                <>
                  <SectionLabel action="Edit" onAction={openEditCarrier}>Company</SectionLabel>
                  <Panel>
                    <InfoRow label="Name" value={carrier.name} />
                    <InfoRow label="MC" value={carrier.mc_number || '—'} mono />
                    <InfoRow label="DOT" value={carrier.dot_number || '—'} mono />
                    <InfoRow label="Dispatch email" value={carrier.email_address || '—'} />
                    <InfoRow label="Contact" value={carrier.contact_email || '—'} />
                    <InfoRow label="Phone" value={carrier.contact_phone || '—'} />
                    <InfoRow label="Address" value={carrier.address || '—'} />
                    <InfoRow label="Gmail" value={carrier.gmail_connected ? 'Connected' : 'Not connected'} valueColor={carrier.gmail_connected ? colors.success : colors.error} />
                  </Panel>
                </>
              ) : null}

              {sub ? (
                <>
                  <SectionLabel>Billing</SectionLabel>
                  <Panel>
                    <InfoRow label="Plan" value={sub.plan?.name || (sub.tier === 'trial' ? 'Free trial' : sub.tier)} />
                    <InfoRow label="Status" value={subStatus} valueColor={subColor} />
                    <InfoRow label={sub.status === 'past_due' ? 'Expired' : 'Renews'} value={sub.current_period_end ? new Date(sub.current_period_end).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'} />
                    {sub.days_remaining != null && sub.status === 'active' ? <InfoRow label="Days left" value={String(sub.days_remaining)} /> : null}
                  </Panel>
                  {sub.plan ? (
                    <View style={s.billing}>
                      <Segmented
                        value={billingInterval}
                        onChange={setBillingInterval}
                        options={[{ key: 'monthly', label: 'Monthly' }, { key: 'yearly', label: 'Yearly · 2 months free' }]}
                      />
                      <Text style={s.price}>
                        {billingInterval === 'monthly' ? `$${sub.plan.monthly_price}` : `$${Math.round(sub.plan.yearly_price / 12)}`}
                        <Text style={s.priceUnit}> /month{billingInterval === 'yearly' ? ` · billed $${sub.plan.yearly_price} a year` : ''}</Text>
                      </Text>
                    </View>
                  ) : null}
                  <Button
                    style={{ marginTop: 12 }}
                    size="lg"
                    icon={sub.needs_renewal ? RefreshCw : CreditCard}
                    label={checkoutBusy ? 'Opening checkout…' : sub.needs_renewal ? 'Renew subscription' : sub.tier === 'trial' ? 'Choose a plan' : 'Manage billing'}
                    loading={checkoutBusy}
                    disabled={!sub.billing_enabled}
                    onPress={handleCheckout}
                  />
                  {!sub.billing_enabled ? <Text style={s.note}>Online billing is being finalized. Contact support to activate a plan.</Text> : null}
                </>
              ) : null}

              {user ? (
                <>
                  <SectionLabel>Account</SectionLabel>
                  <Panel>
                    <InfoRow label="Name" value={user.full_name} />
                    <InfoRow label="Email" value={user.email} />
                    <InfoRow label="Last sign-in" value={user.last_login_at ? new Date(user.last_login_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'} />
                  </Panel>
                </>
              ) : null}
              <Button label="Sign out" variant="danger" icon={LogOut} onPress={handleLogout} style={{ marginTop: 22 }} />
            </>
          )}
      </ScrollView>

      {/* ── Run payroll ── */}
      <Sheet
        visible={showPayroll}
        eyebrow="Run payroll"
        title={suggestion ? suggestion.driver_name : 'New statement'}
        onClose={() => { setShowPayroll(false); setSuggestion(null); }}
        footer={suggestion ? (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button label="Save draft" variant="secondary" style={{ flex: 1 }} loading={creating === 'draft'} disabled={!!creating} onPress={() => saveSettlement('draft')} />
            <Button label="Finalize" icon={Send} style={{ flex: 1.4 }} loading={creating === 'finalized'} disabled={!!creating} onPress={() => saveSettlement('finalized')} />
          </View>
        ) : (
          <Button size="lg" label={suggestLoading ? 'Building statement…' : 'Build from delivered loads'} icon={FileText} loading={suggestLoading} onPress={handleSuggest} />
        )}
      >
        <FormSection title="Driver" />
        <Panel style={{ marginTop: 8 }}>
          {drivers.map((d) => (
            <ListRow
              key={d.id}
              leading={<Avatar name={d.full_name} size={30} ring={selectedDriver?.id === d.id ? colors.accent : undefined} />}
              title={d.full_name}
              titleStyle={selectedDriver?.id === d.id ? { color: colors.accent } : undefined}
              trailing={selectedDriver?.id === d.id ? <Text style={s.selected}>Selected</Text> : undefined}
              onPress={() => { Haptics.selectionAsync(); setSelectedDriver(d); setSuggestion(null); }}
            />
          ))}
        </Panel>

        <FormSection title="Pay period" />
        <View style={{ marginTop: 8 }}>
          <Chips
            value={period}
            onChange={setPeriodPreset}
            options={[{ key: 'this', label: 'This week' }, { key: 'last', label: 'Last week' }, { key: 'two', label: 'Two weeks' }]}
          />
        </View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Field style={{ flex: 1 }} label="From" placeholder="YYYY-MM-DD" value={periodStart} onChangeText={(v) => { setPeriodStart(v); setSuggestion(null); }} />
          <Field style={{ flex: 1 }} label="To" placeholder="YYYY-MM-DD" value={periodEnd} onChangeText={(v) => { setPeriodEnd(v); setSuggestion(null); }} />
        </View>

        {suggestion ? (
          <>
            <FormSection title={`Statement · ${dateRange(periodStart, periodEnd)}`} />
            {Array.isArray(suggestion.warnings) && suggestion.warnings.length ? (
              <View style={{ marginTop: 8 }}>
                {suggestion.warnings.map((w, i) => <Notice key={i}>{w}</Notice>)}
              </View>
            ) : null}
            <Panel style={{ marginTop: 8 }}>
              {suggestion.loads.map((l) => (
                <InfoRow key={l.id} label={l.route} value={usd(l.amount)} />
              ))}
              <InfoRow label="Gross pay" value={usd(suggestion.gross_pay)} />
              {suggestion.deductions.map((d) => (
                <InfoRow key={d.id} label={d.label} value={`-${usd(d.amount)}`} valueColor={colors.textMuted} />
              ))}
            </Panel>
            <View style={s.netRow}>
              <Text style={s.netLabel}>Net pay</Text>
              <Text style={s.netValue}>{usd(suggestion.net_pay)}</Text>
            </View>
          </>
        ) : null}
      </Sheet>

      {/* ── Statement detail ── */}
      <Sheet
        visible={!!detailSettlement}
        eyebrow="Pay statement"
        title={detailSettlement?.driver_name?.trim() || 'No driver name'}
        onClose={() => setDetailSettlement(null)}
        footer={detailSettlement ? (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button label="PDF" variant="secondary" icon={Download} style={{ flex: 1 }} onPress={() => shareStatement(detailSettlement, 'pdf')} />
            <Button label="Print" variant="secondary" icon={Printer} style={{ flex: 1 }} onPress={() => shareStatement(detailSettlement, 'print')} />
            <Button label="Share" icon={Share2} style={{ flex: 1 }} onPress={() => shareStatement(detailSettlement, 'share')} />
          </View>
        ) : undefined}
      >
        {detailSettlement ? (
          <>
            {needsCheck(detailSettlement) ? (
              <View style={{ marginTop: 4 }}><Notice>This statement has no driver name or pays nothing. Check it on the web dashboard before sharing it.</Notice></View>
            ) : null}
            <Panel style={{ marginTop: 4 }}>
              <InfoRow label="Period" value={dateRange(detailSettlement.period_start, detailSettlement.period_end)} />
              <InfoRow label="Status" value={<StatusBadge status={detailSettlement.status} />} />
              {detailSettlement.truck_unit ? <InfoRow label="Truck" value={`Unit ${detailSettlement.truck_unit}`} mono /> : null}
              {detailSettlement.driver_phone ? <InfoRow label="Phone" value={detailSettlement.driver_phone} /> : null}
            </Panel>

            {Array.isArray(detailSettlement.loads) && detailSettlement.loads.length ? (
              <>
                <FormSection title={`Loads · ${detailSettlement.loads.length}`} />
                <Panel style={{ marginTop: 8 }}>
                  {(detailSettlement.loads as { route?: string; amount?: number }[]).map((l, i) => (
                    <InfoRow key={i} label={l.route || 'Load'} value={usd(l.amount || 0)} />
                  ))}
                </Panel>
              </>
            ) : null}

            <Panel style={{ marginTop: 12 }}>
              <InfoRow label="Gross pay" value={usd(detailSettlement.gross_pay)} />
              {Array.isArray(detailSettlement.deductions)
                ? (detailSettlement.deductions as { label?: string; amount?: number }[]).map((d, i) => (
                  <InfoRow key={i} label={d.label || 'Deduction'} value={`-${usd(d.amount || 0)}`} valueColor={colors.textMuted} />
                ))
                : null}
            </Panel>
            <View style={s.netRow}>
              <Text style={s.netLabel}>Net pay</Text>
              <Text style={s.netValue}>{usd(detailSettlement.net_pay)}</Text>
            </View>
            {detailSettlement.notes ? <Text style={s.notes}>{detailSettlement.notes}</Text> : null}
          </>
        ) : null}
      </Sheet>

      {/* ── Edit company ── */}
      <Sheet
        visible={showEditCarrier}
        eyebrow="Company"
        title="Edit details"
        onClose={() => setShowEditCarrier(false)}
        footer={<Button size="lg" label="Save changes" loading={saving} onPress={saveCarrier} />}
      >
        {([
          { label: 'Company name', key: 'name' },
          { label: 'MC number', key: 'mc_number' },
          { label: 'DOT number', key: 'dot_number' },
          { label: 'Contact email', key: 'contact_email', keyboard: 'email-address' },
          { label: 'Contact phone', key: 'contact_phone', keyboard: 'phone-pad' },
          { label: 'Dispatch email', key: 'email_address', keyboard: 'email-address' },
          { label: 'Address', key: 'address' },
        ] as const).map((f) => (
          <Field
            key={f.key}
            label={f.label}
            value={editFields[f.key]}
            onChangeText={(v) => setEditFields({ ...editFields, [f.key]: v })}
            keyboardType={'keyboard' in f ? f.keyboard : undefined}
            autoCapitalize={'keyboard' in f ? 'none' : undefined}
          />
        ))}
      </Sheet>
    </Screen>
  );
}

const s = StyleSheet.create({
  time: { fontFamily: fonts.monoRegular, fontSize: 12, color: colors.textTertiary },
  amount: { fontSize: 15, fontWeight: '600', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  check: { fontSize: 12.5, color: colors.warning, fontWeight: '500' },
  selected: { fontSize: 12.5, color: colors.accent },
  billing: { marginTop: 12, gap: 10 },
  price: { fontFamily: fonts.display, fontSize: 28, color: colors.textPrimary },
  priceUnit: { fontFamily: undefined, fontSize: 13, color: colors.textMuted },
  note: { fontSize: 12, color: colors.textMuted, marginTop: 8, textAlign: 'center' },
  netRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 4, paddingTop: 16 },
  netLabel: { fontSize: 14, color: colors.textMuted },
  netValue: { fontFamily: fonts.display, fontSize: 32, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  notes: { fontSize: 13.5, color: colors.textMuted, marginTop: 14, lineHeight: 19 },
});
