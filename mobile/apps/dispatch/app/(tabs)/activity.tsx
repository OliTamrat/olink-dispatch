import { toast } from '../../src/components/Toast';
import i18n, { setLanguage } from '../../src/i18n';
import { colors } from '../../src/constants/theme';
import React, { useEffect, useState, useCallback, useRef } from 'react';
import { View, StyleSheet, ScrollView, RefreshControl, Pressable, Alert, TextInput, Modal, Platform, Linking, KeyboardAvoidingView } from 'react-native';
import Text from '../../src/components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Receipt, Mail, CheckCircle, DollarSign, Settings, LogOut, ChevronRight, Clock, Edit3, Send, X, Plus, User, Calendar, FileText, TruckIcon, Printer, Share2, Download, Pencil, CreditCard, RefreshCw } from 'lucide-react-native';
import ApprovalCard from '../../src/components/ApprovalCard';
import StatusBadge from '../../src/components/StatusBadge';
import { ListSkeleton } from '../../src/components/LoadingSkeleton';
import ErrorRetry from '../../src/components/ErrorRetry';
import { getInbox, getApprovals, getSettlements, getCarrier, getDrivers, approveItem, rejectItem, counterOffer, suggestSettlement, createSettlement, updateCarrier, getSubscription, startCheckout } from '../../src/services/operator';
import { getMe } from '../../src/services/auth';
import { useAuth } from '../../src/services/AuthContext';
import type { InboxThread, ApprovalItem, Settlement, CarrierProfile, UserProfile, Driver, Subscription } from '../../src/types';

type Section = 'inbox' | 'approvals' | 'settlements' | 'settings';

function generatePaystubHTML(
  st: Settlement,
  carrier?: CarrierProfile | null,
  ytd?: { gross: number; deductions: number; net: number; count: number } | null,
): string {
  const loads = (st.loads || []) as { route?: string; pickDate?: string; delDate?: string; amount?: number }[];
  const deductions = (st.deductions || []) as { label?: string; amount?: number }[];
  const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtD = (iso?: string | null) => {
    if (!iso) return '—';
    const d = new Date(iso.length <= 10 ? iso + 'T12:00:00' : iso);
    return isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };
  const totalDed = deductions.reduce((s, d) => s + (d.amount || 0), 0);
  const stmtNo = st.id.replace(/-/g, '').slice(0, 10).toUpperCase();
  const issued = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const carrierLine2 = [carrier?.address, carrier?.contact_phone].filter(Boolean).join(' · ');
  const carrierLine3 = [
    carrier?.mc_number ? `MC# ${carrier.mc_number}` : null,
    carrier?.dot_number ? `DOT# ${carrier.dot_number}` : null,
    carrier?.contact_email,
  ].filter(Boolean).join(' · ');

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500;600&display=swap">
<style>
*{margin:0;padding:0;box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font-family:'IBM Plex Sans','Segoe UI',system-ui,sans-serif;padding:0 34px 28px;color:#18181b;font-size:11.5px;line-height:1.45}
.num{text-align:right;font-variant-numeric:tabular-nums}
.strip{height:4px;background:linear-gradient(90deg,#4c1d95,#7c3aed);margin:0 -34px 22px}
.header{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:20px}
.carrier{font-size:19px;font-weight:800;letter-spacing:-.4px}
.carrier-sub{font-size:9.5px;color:#52525b;margin-top:4px;line-height:1.6}
.doc-title{font-size:13px;font-weight:800;letter-spacing:2.5px;text-transform:uppercase;color:#4c1d95;text-align:right}
.doc-meta{margin-top:8px;font-size:9.5px;color:#52525b;text-align:right;line-height:1.8}
.doc-meta b{color:#18181b;font-weight:700;font-variant-numeric:tabular-nums}
.info-band{display:flex;border-top:2px solid #18181b;border-bottom:1px solid #d4d4d8;margin-bottom:20px}
.info-cell{flex:1;padding:9px 12px 9px 0}
.info-cell+.info-cell{border-left:1px solid #e4e4e7;padding-left:12px}
.info-cell label{display:block;font-size:7.5px;font-weight:800;text-transform:uppercase;letter-spacing:1.2px;color:#71717a;margin-bottom:2px}
.info-cell span{font-size:12px;font-weight:700}
.sec{background:#f4f4f5;border-left:3px solid #7c3aed;padding:5px 10px;font-size:9px;font-weight:800;text-transform:uppercase;letter-spacing:1.6px;color:#18181b;margin:16px 0 0}
table{width:100%;border-collapse:collapse}
thead th{padding:7px 8px;font-size:8px;font-weight:800;text-transform:uppercase;letter-spacing:1px;color:#71717a;text-align:left;border-bottom:1.5px solid #18181b}
thead th.num{text-align:right}
td{padding:7px 8px;border-bottom:1px solid #ececef;font-size:11px;vertical-align:top}
tbody tr:nth-child(even) td{background:#fafafa}
.subtotal td{border-top:1.5px solid #18181b;border-bottom:none;background:none!important;font-weight:800;font-size:11.5px;padding-top:9px}
.ded{color:#b91c1c}
.bottom{display:flex;gap:24px;margin-top:22px;align-items:flex-start}
.ytd{flex:1}
.ytd-title{font-size:8.5px;font-weight:800;text-transform:uppercase;letter-spacing:1.4px;color:#71717a;margin-bottom:7px}
.ytd-grid{display:flex;border:1px solid #e4e4e7;border-radius:6px;overflow:hidden}
.ytd-cell{flex:1;padding:9px 12px;background:#fafafa}
.ytd-cell+.ytd-cell{border-left:1px solid #e4e4e7}
.ytd-cell label{display:block;font-size:7.5px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#71717a}
.ytd-cell b{font-size:12px;font-weight:800;font-variant-numeric:tabular-nums}
.summary{width:265px}
.sum-line{display:flex;justify-content:space-between;padding:5px 12px;font-size:11px}
.sum-line .l{color:#52525b}.sum-line b{font-variant-numeric:tabular-nums;font-weight:700}
.net{display:flex;justify-content:space-between;align-items:baseline;margin-top:7px;border:2px solid #18181b;border-left:5px solid #7c3aed;border-radius:6px;padding:11px 14px}
.net .l{font-size:9px;font-weight:800;text-transform:uppercase;letter-spacing:1.6px}
.net b{font-size:21px;font-weight:800;letter-spacing:-.5px;font-variant-numeric:tabular-nums}
.notes{margin-top:16px;font-size:10.5px;color:#52525b;background:#fafafa;border:1px solid #ececef;border-radius:6px;padding:9px 12px}
.sigs{display:flex;gap:44px;margin-top:30px}
.sig{flex:1}
.sig-line{border-top:1px solid #a1a1aa;padding-top:4px;font-size:8.5px;color:#71717a;margin-top:32px}
.fine{margin-top:22px;padding-top:9px;border-top:1px solid #e4e4e7;display:flex;justify-content:space-between;font-size:7.8px;color:#a1a1aa}
.fine .brand{font-weight:800;color:#7c3aed}
</style></head><body>
<div class="strip"></div>

<div class="header">
  <div>
    <div class="carrier">${carrier?.name || st.carrier_name || 'Olink Dispatch'}</div>
    <div class="carrier-sub">${carrierLine2 || ''}${carrierLine2 && carrierLine3 ? '<br/>' : ''}${carrierLine3 || ''}</div>
  </div>
  <div>
    <div class="doc-title">Driver Settlement</div>
    <div class="doc-meta">
      Statement № <b>${stmtNo}</b><br/>
      Pay Period <b>${fmtD(st.period_start)} – ${fmtD(st.period_end)}</b><br/>
      Issue Date <b>${issued}</b>
    </div>
  </div>
</div>

<div class="info-band">
  <div class="info-cell"><label>Driver</label><span>${st.driver_name}</span></div>
  <div class="info-cell"><label>Phone</label><span>${st.driver_phone || '—'}</span></div>
  <div class="info-cell"><label>Truck Unit</label><span>${st.truck_unit || '—'}</span></div>
  <div class="info-cell"><label>Loads This Period</label><span>${loads.length}</span></div>
  <div class="info-cell"><label>Status</label><span style="text-transform:capitalize">${st.status || 'draft'}</span></div>
</div>

<div class="sec">Earnings</div>
<table>
  <thead><tr>
    <th style="width:24px">#</th><th>Route</th><th style="width:88px">Picked Up</th><th style="width:88px">Delivered</th><th style="width:92px" class="num">Amount</th>
  </tr></thead>
  <tbody>
    ${loads.map((l, i) => `<tr>
      <td style="color:#a1a1aa">${String(i + 1).padStart(2, '0')}</td>
      <td style="font-weight:600">${l.route || 'Load'}</td>
      <td>${fmtD(l.pickDate)}</td>
      <td>${fmtD(l.delDate)}</td>
      <td class="num" style="font-weight:700">$${money(l.amount || 0)}</td>
    </tr>`).join('')}
    <tr class="subtotal"><td colspan="4" style="text-align:right">Gross Earnings</td><td class="num">$${money(st.gross_pay)}</td></tr>
  </tbody>
</table>

<div class="sec">Deductions</div>
<table>
  <thead><tr><th>Description</th><th style="width:92px" class="num">Amount</th></tr></thead>
  <tbody>
    ${deductions.length
      ? deductions.map((d) => `<tr><td style="font-weight:600">${d.label || 'Deduction'}</td><td class="num ded" style="font-weight:700">($${money(d.amount || 0)})</td></tr>`).join('')
      : '<tr><td colspan="2" style="color:#a1a1aa">No deductions this period</td></tr>'}
    <tr class="subtotal"><td style="text-align:right">Total Deductions</td><td class="num ded">($${money(totalDed)})</td></tr>
  </tbody>
</table>

<div class="bottom">
  <div class="ytd">
    ${ytd ? `
    <div class="ytd-title">Year to Date · ${ytd.count} settlement${ytd.count === 1 ? '' : 's'}</div>
    <div class="ytd-grid">
      <div class="ytd-cell"><label>YTD Gross</label><b>$${money(ytd.gross)}</b></div>
      <div class="ytd-cell"><label>YTD Deductions</label><b class="ded">($${money(ytd.deductions)})</b></div>
      <div class="ytd-cell"><label>YTD Net</label><b>$${money(ytd.net)}</b></div>
    </div>` : ''}
    ${st.notes ? `<div class="notes"><b style="font-size:8.5px;text-transform:uppercase;letter-spacing:1px;color:#71717a">Notes</b><br/>${st.notes}</div>` : ''}
  </div>
  <div class="summary">
    <div class="sum-line"><span class="l">Gross earnings</span><b>$${money(st.gross_pay)}</b></div>
    <div class="sum-line"><span class="l">Total deductions</span><b class="ded">($${money(totalDed)})</b></div>
    <div class="net"><span class="l">Net Pay</span><b>$${money(st.net_pay)}</b></div>
  </div>
</div>

<div class="sigs">
  <div class="sig"><div class="sig-line">Driver Signature &nbsp;·&nbsp; Date</div></div>
  <div class="sig"><div class="sig-line">Authorized Signature &nbsp;·&nbsp; Date</div></div>
</div>

<div class="fine">
  <span>Statement ${stmtNo} · This is an official settlement document. Please retain for your records.</span>
  <span>Generated by <span class="brand">Olink Dispatch</span> · olinkgo.us</span>
</div>
</body></html>`;
}

/** Year-to-date totals for the driver on a settlement, computed from the loaded settlement list. */
function ytdFor(
  all: Settlement[],
  st: Settlement,
): { gross: number; deductions: number; net: number; count: number } {
  const year = (st.period_end || st.created_at || '').slice(0, 4);
  const sameDriver = (x: Settlement) =>
    st.driver_id ? x.driver_id === st.driver_id : x.driver_name === st.driver_name;
  const inYear = (x: Settlement) => (x.period_end || x.created_at || '').slice(0, 4) === year;
  const rows = all.filter((x) => sameDriver(x) && inYear(x));
  const base = rows.some((x) => x.id === st.id) ? rows : [...rows, st];
  const gross = base.reduce((sum, x) => sum + (x.gross_pay || 0), 0);
  const net = base.reduce((sum, x) => sum + (x.net_pay || 0), 0);
  return { gross, net, deductions: Math.max(0, gross - net), count: base.length };
}

export default function ActivityScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const { logout } = useAuth();
  const [section, setSection] = useState<Section>((params.tab as Section) || 'inbox');
  const [inbox, setInbox] = useState<InboxThread[]>([]);
  const [approvals, setApprovals] = useState<ApprovalItem[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [carrier, setCarrier] = useState<CarrierProfile | null>(null);
  const [sub, setSub] = useState<Subscription | null>(null);
  const [billingInterval, setBillingInterval] = useState<'monthly' | 'yearly'>('monthly');
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [counterId, setCounterId] = useState<string | null>(null);
  const [counterRate, setCounterRate] = useState('');
  const [initialLoading, setInitialLoading] = useState(true);
  const [fetchError, setFetchError] = useState(false);
  const actionBusy = useRef<Set<string>>(new Set());
  const [lang, setLang] = useState(i18n.language);

  // Payroll create state
  const [showPayroll, setShowPayroll] = useState(false);
  const [selectedDriver, setSelectedDriver] = useState<Driver | null>(null);
  const [showDriverPicker, setShowDriverPicker] = useState(false);
  const [periodStart, setPeriodStart] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');
  const [suggestion, setSuggestion] = useState<{
    driver_name: string; loads: { id: string; route: string; pickDate: string; delDate: string; amount: number }[];
    deductions: { id: string; label: string; amount: number }[]; gross_pay: number; net_pay: number; load_count: number;
    // Per-driver dispatch fee and real fleet-card fuel, computed server-side.
    dispatch_fee?: number; dispatch_fee_rate?: number | null; total_expenses?: number;
    fuel?: { total: number; gallons: number; count: number };
    // e.g. a driver with no commission rate on file, so no fee was applied.
    warnings?: string[];
  } | null>(null);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [creating, setCreating] = useState(false);

  // Settlement detail
  const [detailSettlement, setDetailSettlement] = useState<Settlement | null>(null);

  // Carrier edit
  const [showEditCarrier, setShowEditCarrier] = useState(false);
  const [editFields, setEditFields] = useState({ name: '', mc_number: '', dot_number: '', contact_email: '', contact_phone: '', email_address: '', address: '' });
  const [saving, setSaving] = useState(false);

  const fetchData = useCallback(async () => {
    try {
      const [i, a, s, c, u, d] = await Promise.all([getInbox(), getApprovals(), getSettlements(), getCarrier(), getMe(), getDrivers()]);
      setInbox(i); setApprovals(a); setSettlements(s); setCarrier(c); setUser(u); setDrivers(d);
      setFetchError(false);
    } catch {
      if (initialLoading) setFetchError(true);
    } finally { setInitialLoading(false); }
    // Best-effort — never fail the whole screen if billing status is unavailable.
    getSubscription().then((sb) => { setSub(sb); if (sb.interval === 'yearly') setBillingInterval('yearly'); }).catch(() => {});
  }, []);

  async function handleCheckout() {
    setCheckoutBusy(true);
    try {
      const { url } = await startCheckout(billingInterval);
      if (url) await Linking.openURL(url);
    } catch {
      toast.info('Checkout unavailable: ' + 'Please try again or contact support.');
    } finally { setCheckoutBusy(false); }
  }

  useEffect(() => { fetchData(); }, [fetchData]);
  useEffect(() => { if (params.tab && ['inbox', 'approvals', 'settlements', 'settings'].includes(params.tab)) setSection(params.tab as Section); }, [params.tab]);
  const onRefresh = async () => { setRefreshing(true); await fetchData(); setRefreshing(false); };

  const handleApprove = async (id: string) => {
    if (actionBusy.current.has(id)) return; // guard: a double-tap must never send two broker emails
    actionBusy.current.add(id);
    try {
      await approveItem(id);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setApprovals((p) => p.filter((a) => a.id !== id));
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || 'Failed to approve. Please try again.';
      toast.error('Approve Failed: ' + msg);
    } finally { actionBusy.current.delete(id); }
  };
  const handleReject = async (id: string) => {
    if (actionBusy.current.has(id)) return;
    actionBusy.current.add(id);
    try {
      await rejectItem(id);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      setApprovals((p) => p.filter((a) => a.id !== id));
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || 'Failed to reject. Please try again.';
      toast.error('Reject Failed: ' + msg);
    } finally { actionBusy.current.delete(id); }
  };
  const handleCounter = async () => {
    if (!counterId || !counterRate) return;
    const rate = parseInt(counterRate, 10);
    if (isNaN(rate) || rate <= 0) { toast.error('Please enter a valid rate amount greater than 0.'); return; }
    if (rate > 50000) { toast.error('Rate seems too high. Please check the amount.'); return; }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    try { await counterOffer(counterId, rate); toast.info('Counter Drafted: ' + `New draft at $${rate.toLocaleString()}`); setCounterId(null); setCounterRate(''); fetchData(); }
    catch (err: unknown) {
      const msg = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || 'Failed to submit counter offer.';
      toast.error(msg);
    }
  };
  const handleLogout = () => {
    Alert.alert('Sign Out', 'Are you sure?', [{ text: 'Cancel', style: 'cancel' }, { text: 'Sign Out', style: 'destructive', onPress: () => logout() }]);
  };

  // Payroll suggest
  const handleSuggest = async () => {
    if (!selectedDriver) { toast.error('Please select a driver.'); return; }
    if (!periodStart || !periodEnd) { toast.error('Please set the pay period dates.'); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(periodStart) || !/^\d{4}-\d{2}-\d{2}$/.test(periodEnd)) {
      toast.error('Invalid Date: ' + 'Dates must be in YYYY-MM-DD format.'); return;
    }
    if (periodStart > periodEnd) { toast.error('Invalid Period: ' + 'Start date must be before end date.'); return; }
    setSuggestLoading(true);
    try {
      const data = await suggestSettlement(selectedDriver.id, periodStart, periodEnd);
      setSuggestion(data);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || 'Failed to generate settlement. Check the dates and try again.';
      toast.error(msg);
    }
    finally { setSuggestLoading(false); }
  };

  const handleCreateSettlement = async () => {
    if (!suggestion || !selectedDriver) return;
    setCreating(true);
    try {
      await createSettlement({
        driver_id: selectedDriver.id, driver_name: suggestion.driver_name,
        driver_phone: selectedDriver.phone || undefined,
        carrier_name: carrier?.name || undefined,
        period_start: periodStart, period_end: periodEnd,
        loads: suggestion.loads, deductions: suggestion.deductions,
        gross_pay: suggestion.gross_pay, net_pay: suggestion.net_pay, status: 'draft',
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setShowPayroll(false); setSuggestion(null); setSelectedDriver(null); setPeriodStart(''); setPeriodEnd('');
      fetchData();
    } catch { toast.error('Failed to create'); }
    finally { setCreating(false); }
  };

  // Default period: last 7 days
  const setDefaultPeriod = () => {
    const end = new Date(); const start = new Date(); start.setDate(end.getDate() - 6);
    setPeriodStart(start.toISOString().slice(0, 10)); setPeriodEnd(end.toISOString().slice(0, 10));
  };

  const timeAgo = (iso: string | null) => {
    if (!iso) return '';
    const diff = Date.now() - new Date(iso).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 60) return `${mins}m`;
    const hrs = Math.floor(mins / 60);
    return hrs < 24 ? `${hrs}h` : `${Math.floor(hrs / 24)}d`;
  };

  const tabs: { key: Section; label: string; Icon: typeof Mail; badge?: number }[] = [
    { key: 'inbox', label: 'Inbox', Icon: Mail, badge: inbox.filter((t) => t.status === 'awaiting_approval').length },
    { key: 'approvals', label: 'Approvals', Icon: CheckCircle, badge: approvals.length },
    { key: 'settlements', label: 'Payroll', Icon: DollarSign },
    { key: 'settings', label: 'Settings', Icon: Settings },
  ];

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <Text style={s.title}>More</Text>

      {/* Section switcher — four equal, obviously-tappable cards */}
      <View style={s.tabRow}>
        {tabs.map((t) => {
          const active = section === t.key;
          return (
            <Pressable
              key={t.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              style={({ pressed }) => [s.tab, active && s.tabActive, pressed && { opacity: 0.85 }]}
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); setSection(t.key); }}
            >
              <t.Icon size={19} color={active ? colors.white : colors.textSecondary} />
              <Text style={[s.tabText, active && s.tabTextActive]}>{t.label}</Text>
              {t.badge && t.badge > 0 ? (
                <View style={s.tabBadge}><Text style={s.tabBadgeText}>{t.badge}</Text></View>
              ) : null}
            </Pressable>
          );
        })}
      </View>

      <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brand} />} showsVerticalScrollIndicator={false}>

        {initialLoading ? (
          <ListSkeleton count={4} />
        ) : fetchError ? (
          <ErrorRetry message="Could not load data." onRetry={fetchData} />
        ) : (
        <>

        {/* ═══ INBOX ═══ */}
        {section === 'inbox' && (
          inbox.length === 0 ? (
            <View style={s.empty}><Mail size={32} color={colors.border} /><Text style={s.emptyTitle}>No email threads</Text><Text style={s.emptyText}>Broker emails will appear here</Text></View>
          ) : inbox.map((t) => (
            <Pressable key={t.id} style={({ pressed }) => [s.threadCard, pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] }]}
              onPress={() => router.push(`/thread/${t.id}`)}>
              <View style={s.threadHeader}>
                <StatusBadge status={t.status} />
                <View style={s.timeWrap}><Clock size={10} color={colors.textTertiary} /><Text style={s.timeText}>{timeAgo(t.created_at)}</Text></View>
              </View>
              <Text style={s.threadSubject} numberOfLines={1}>{t.subject}</Text>
              <Text style={s.threadBroker}>{t.broker_email}</Text>
              <View style={s.threadFooter}>
                <View style={s.threadMeta}>
                  {t.intent && <View style={s.intentChip}><Text style={s.intentChipText}>{t.intent.replace(/_/g, ' ')}</Text></View>}
                  {t.confidence != null && <Text style={s.confText}>{Math.round(t.confidence * 100)}%</Text>}
                </View>
                <ChevronRight size={18} color={colors.textTertiary} />
              </View>
            </Pressable>
          ))
        )}

        {/* ═══ APPROVALS ═══ */}
        {section === 'approvals' && (
          approvals.length === 0 ? (
            <View style={s.empty}><CheckCircle size={32} color={colors.border} /><Text style={s.emptyTitle}>All clear</Text><Text style={s.emptyText}>No pending approvals</Text></View>
          ) : approvals.map((item) => (
            <View key={item.id}>
              <ApprovalCard item={item} onApprove={() => handleApprove(item.id)} onReject={() => handleReject(item.id)} onPress={() => router.push(`/thread/${item.thread_id}`)} />
              {item.intent === 'load_offer' && (
                counterId === item.id ? (
                  <View style={s.counterWrap}>
                    <View style={s.counterRow}>
                      <DollarSign size={14} color={colors.warning} />
                      <TextInput style={s.counterInput} placeholder="Enter rate" placeholderTextColor={colors.textTertiary} keyboardType="numeric" value={counterRate} onChangeText={setCounterRate} autoFocus />
                      <Pressable style={s.counterSend} onPress={handleCounter}><Send size={14} color={colors.white} /></Pressable>
                      <Pressable onPress={() => setCounterId(null)} hitSlop={8}><X size={18} color={colors.textMuted} /></Pressable>
                    </View>
                  </View>
                ) : (
                  <Pressable style={s.counterBtn} onPress={() => { setCounterId(item.id); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}>
                    <Edit3 size={13} color={colors.warning} /><Text style={s.counterBtnText}>Counter Offer</Text>
                  </Pressable>
                )
              )}
            </View>
          ))
        )}

        {/* ═══ PAYROLL ═══ */}
        {section === 'settlements' && (
          <>
            {/* Create Payroll Button */}
            <Pressable style={({ pressed }) => [s.createPayrollBtn, pressed && { opacity: 0.85 }]}
              onPress={() => { setShowPayroll(true); setDefaultPeriod(); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}>
              <Plus size={18} color={colors.white} /><Text style={s.createPayrollText}>Generate Payroll</Text>
            </Pressable>

            {/* Summary Stats */}
            {settlements.length > 0 && (
              <View style={s.payrollStats}>
                <View style={s.payrollStat}>
                  <Text style={s.payrollStatValue}>{settlements.length}</Text>
                  <Text style={s.payrollStatLabel}>Settlements</Text>
                </View>
                <View style={s.payrollStatDivider} />
                <View style={s.payrollStat}>
                  <Text style={[s.payrollStatValue, { color: colors.success }]}>
                    ${settlements.reduce((sum, st) => sum + st.net_pay, 0).toLocaleString()}
                  </Text>
                  <Text style={s.payrollStatLabel}>Total Net</Text>
                </View>
                <View style={s.payrollStatDivider} />
                <View style={s.payrollStat}>
                  <Text style={s.payrollStatValue}>
                    ${settlements.reduce((sum, st) => sum + st.gross_pay, 0).toLocaleString()}
                  </Text>
                  <Text style={s.payrollStatLabel}>Total Gross</Text>
                </View>
              </View>
            )}

            {/* Settlement List */}
            {settlements.length === 0 ? (
              <View style={s.empty}><DollarSign size={32} color={colors.border} /><Text style={s.emptyTitle}>No settlements</Text><Text style={s.emptyText}>Generate your first payroll above</Text></View>
            ) : settlements.map((st) => (
              <Pressable key={st.id} style={({ pressed }) => [s.settlementCard, pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] }]}
                onPress={() => setDetailSettlement(st)}>
                <View style={s.settlementHeader}>
                  <View style={s.settlementDriverWrap}>
                    <View style={s.settlementAvatar}>
                      <Text style={s.settlementInitials}>{st.driver_name.split(' ').map(w => w[0]).join('').slice(0, 2)}</Text>
                    </View>
                    <View>
                      <Text style={s.settlementName}>{st.driver_name}</Text>
                      <Text style={s.settlementPeriod}>{st.period_start} → {st.period_end}</Text>
                    </View>
                  </View>
                  <StatusBadge status={st.status} />
                </View>
                <View style={s.settlementAmounts}>
                  <View style={s.settlementAmtBox}>
                    <Text style={s.amtLabel}>Gross Pay</Text>
                    <Text style={s.amtValue}>${st.gross_pay.toLocaleString()}</Text>
                  </View>
                  <View style={s.settlementAmtBox}>
                    <Text style={s.amtLabel}>Net Pay</Text>
                    <Text style={[s.amtValue, { color: colors.success }]}>${st.net_pay.toLocaleString()}</Text>
                  </View>
                </View>
                <View style={s.settlementFooter}>
                  <Text style={s.settlementFooterText}>Tap to view paystub</Text>
                  <ChevronRight size={16} color={colors.textTertiary} />
                </View>
              </Pressable>
            ))}
          </>
        )}

        {/* ═══ SETTINGS ═══ */}
        {section === 'settings' && (
          <>
            {/* Recurring deductions — the amounts settlements actually use. */}
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/deductions')}
              style={({ pressed }) => [s.settingsCard, { flexDirection: 'row', alignItems: 'center', gap: 12 }, pressed && { opacity: 0.7 }]}
            >
              <Receipt size={18} color={colors.brandLight} />
              <View style={{ flex: 1 }}>
                <Text style={s.cardTitle}>Recurring Deductions</Text>
                <Text style={{ fontSize: 12, color: colors.textTertiary, marginTop: 2 }}>
                  Fixed weekly charges taken off every settlement
                </Text>
              </View>
              <ChevronRight size={16} color={colors.textTertiary} />
            </Pressable>

            <View style={s.settingsCard}>
              <Text style={[s.cardTitle, { marginBottom: 12 }]}>Language / Idioma</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {([['en', 'English'], ['es', 'Español']] as const).map(([code, label]) => (
                  <Pressable
                    key={code}
                    accessibilityRole="button"
                    accessibilityState={{ selected: lang === code }}
                    style={({ pressed }) => [{
                      flex: 1, alignItems: 'center', paddingVertical: 12, borderRadius: 10, borderWidth: 0.5,
                      backgroundColor: lang === code ? colors.brand : colors.bg,
                      borderColor: lang === code ? colors.brand : colors.border,
                    }, pressed && { opacity: 0.8 }]}
                    onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); setLang(code); setLanguage(code); }}
                  >
                    <Text style={{ fontSize: 14, fontWeight: '700', color: lang === code ? colors.white : colors.textSecondary }}>{label}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
            {carrier && (
              <View style={s.settingsCard}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                  <Text style={s.cardTitle}>Company Profile</Text>
                  <Pressable style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(124,58,237,0.12)', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 }, pressed && { opacity: 0.7 }]}
                    onPress={() => {
                      setEditFields({
                        name: carrier.name || '', mc_number: carrier.mc_number || '', dot_number: carrier.dot_number || '',
                        contact_email: carrier.contact_email || '', contact_phone: carrier.contact_phone || '',
                        email_address: carrier.email_address || '', address: carrier.address || '',
                      });
                      setShowEditCarrier(true);
                    }}>
                    <Pencil size={12} color={colors.brandLight} /><Text style={{ fontSize: 13, fontWeight: '700', color: colors.brandLight }}>Edit</Text>
                  </Pressable>
                </View>
                {[
                  { l: 'Name', v: carrier.name }, { l: 'MC#', v: carrier.mc_number || '—' }, { l: 'DOT#', v: carrier.dot_number || '—' },
                  { l: 'Dispatch Email', v: carrier.email_address || '—' }, { l: 'Contact', v: carrier.contact_email || '—' },
                  { l: 'Phone', v: carrier.contact_phone || '—' }, { l: 'Address', v: carrier.address || '—' },
                  { l: 'Gmail', v: carrier.gmail_connected ? 'Connected' : 'Not Connected', color: carrier.gmail_connected ? colors.success : colors.error },
                ].map((r) => (
                  <View key={r.l} style={s.settingsRow}><Text style={s.settingsLabel}>{r.l}</Text><Text style={[s.settingsValue, r.color ? { color: r.color } : undefined]}>{r.v}</Text></View>
                ))}
              </View>
            )}
            {sub && (
              <View style={s.settingsCard}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                  <Text style={s.cardTitle}>Billing</Text>
                  {(() => {
                    const st = sub.tier === 'trial' ? 'trial' : sub.status;
                    const map: Record<string, { l: string; c: string }> = {
                      active:   { l: 'Active',   c: colors.success },
                      past_due: { l: 'Past Due', c: colors.error },
                      canceled: { l: 'Canceled', c: colors.textSecondary },
                      trial:    { l: 'Trial',    c: colors.brandLight },
                    };
                    const b = map[st] || map.active;
                    return (
                      <View style={{ backgroundColor: `${b.c}22`, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 }}>
                        <Text style={{ fontSize: 12, fontWeight: '700', color: b.c }}>{b.l}</Text>
                      </View>
                    );
                  })()}
                </View>
                <View style={s.settingsRow}><Text style={s.settingsLabel}>Plan</Text><Text style={s.settingsValue}>{sub.plan?.name || (sub.tier === 'trial' ? 'Free trial' : sub.tier)}</Text></View>
                <View style={s.settingsRow}>
                  <Text style={s.settingsLabel}>{sub.status === 'past_due' ? 'Expired' : 'Renews'}</Text>
                  <Text style={s.settingsValue}>{sub.current_period_end ? new Date(sub.current_period_end).toLocaleDateString() : '—'}</Text>
                </View>
                {sub.days_remaining != null && sub.status === 'active' && (
                  <View style={s.settingsRow}><Text style={s.settingsLabel}>Days left</Text><Text style={s.settingsValue}>{sub.days_remaining}</Text></View>
                )}

                {sub.plan && (
                  <>
                    <View style={{ flexDirection: 'row', backgroundColor: colors.bg, borderColor: colors.border, borderWidth: 1, borderRadius: 10, padding: 3, marginTop: 12, alignSelf: 'flex-start' }}>
                      {(['monthly', 'yearly'] as const).map((opt) => {
                        const active = billingInterval === opt;
                        return (
                          <Pressable key={opt} onPress={() => setBillingInterval(opt)}
                            style={{ paddingHorizontal: 16, paddingVertical: 7, borderRadius: 7, backgroundColor: active ? colors.brand : 'transparent' }}>
                            <Text style={{ fontSize: 12, fontWeight: '700', color: active ? colors.white : colors.textSecondary }}>{opt === 'monthly' ? 'Monthly' : 'Yearly'}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                    <Text style={{ fontSize: 15, fontWeight: '800', color: colors.textPrimary, marginTop: 10 }}>
                      {billingInterval === 'monthly'
                        ? `$${sub.plan.monthly_price}`
                        : `$${Math.round(sub.plan.yearly_price / 12)}`}
                      <Text style={{ fontSize: 12, fontWeight: '500', color: colors.textSecondary }}>
                        /mo{billingInterval === 'yearly' ? ` · billed $${sub.plan.yearly_price}/yr` : ''}
                      </Text>
                    </Text>
                  </>
                )}

                <Pressable
                  onPress={handleCheckout}
                  disabled={checkoutBusy || !sub.billing_enabled}
                  style={({ pressed }) => [
                    { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: sub.needs_renewal ? colors.error : colors.brand, borderRadius: 10, paddingVertical: 12, marginTop: 14 },
                    (checkoutBusy || !sub.billing_enabled) && { opacity: 0.5 },
                    pressed && { opacity: 0.85 },
                  ]}>
                  {sub.needs_renewal ? <RefreshCw size={15} color={colors.white} /> : <CreditCard size={15} color={colors.white} />}
                  <Text style={{ fontSize: 14, fontWeight: '700', color: colors.white }}>
                    {checkoutBusy ? 'Starting checkout…'
                      : sub.needs_renewal ? 'Renew subscription'
                      : sub.tier === 'trial' ? 'Choose a plan'
                      : 'Manage billing'}
                  </Text>
                </Pressable>
                {!sub.billing_enabled && (
                  <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 8, textAlign: 'center' }}>
                    Online billing is being finalized — contact support to activate a plan.
                  </Text>
                )}
              </View>
            )}
            {user && (
              <View style={s.settingsCard}>
                <Text style={s.cardTitle}>Account</Text>
                <View style={s.settingsRow}><Text style={s.settingsLabel}>Name</Text><Text style={s.settingsValue}>{user.full_name}</Text></View>
                <View style={s.settingsRow}><Text style={s.settingsLabel}>Email</Text><Text style={s.settingsValue}>{user.email}</Text></View>
                <View style={s.settingsRow}><Text style={s.settingsLabel}>Last Login</Text><Text style={s.settingsValue}>{user.last_login_at ? new Date(user.last_login_at).toLocaleDateString() : '—'}</Text></View>
              </View>
            )}
            <Pressable style={({ pressed }) => [s.logoutBtn, pressed && { opacity: 0.8 }]} onPress={handleLogout}>
              <LogOut size={16} color={colors.error} /><Text style={s.logoutText}>Sign Out</Text>
            </Pressable>
          </>
        )}

        </>
        )}
      </ScrollView>

      {/* ═══ GENERATE PAYROLL MODAL ═══ */}
      <Modal visible={showPayroll} animationType="slide" transparent>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.modalOverlay}>
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Generate Payroll</Text>
              <Pressable onPress={() => { setShowPayroll(false); setSuggestion(null); }} hitSlop={12}><X size={22} color={colors.textPrimary} /></Pressable>
            </View>
            <ScrollView style={s.modalScroll} showsVerticalScrollIndicator={false}>
              {/* Driver Picker */}
              <Text style={s.inputLabel}>Driver</Text>
              <Pressable style={s.pickerBtn} onPress={() => setShowDriverPicker(true)}>
                {selectedDriver ? (
                  <View style={s.pickerRow}><User size={14} color={colors.brandLight} /><Text style={s.pickerText}>{selectedDriver.full_name}</Text></View>
                ) : (
                  <Text style={s.pickerPlaceholder}>Select a driver</Text>
                )}
                <ChevronRight size={16} color={colors.textTertiary} />
              </Pressable>

              {showDriverPicker && (
                <View style={s.driverPickerList}>
                  {drivers.map((d) => (
                    <Pressable key={d.id} style={({ pressed }) => [s.driverPickerItem, pressed && { opacity: 0.7 }]}
                      onPress={() => { setSelectedDriver(d); setShowDriverPicker(false); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}>
                      <User size={14} color={colors.brandLight} /><Text style={s.driverPickerName}>{d.full_name}</Text>
                    </Pressable>
                  ))}
                </View>
              )}

              {/* Period */}
              <Text style={s.inputLabel}>Period Start (YYYY-MM-DD)</Text>
              <TextInput style={s.inputField} placeholder="2026-06-16" placeholderTextColor={colors.textTertiary} value={periodStart} onChangeText={setPeriodStart} />
              <Text style={s.inputLabel}>Period End (YYYY-MM-DD)</Text>
              <TextInput style={s.inputField} placeholder="2026-06-22" placeholderTextColor={colors.textTertiary} value={periodEnd} onChangeText={setPeriodEnd} />

              {/* Quick period buttons */}
              <View style={s.quickPeriodRow}>
                {[{ l: 'This Week', d: 6 }, { l: 'Last Week', d: 13 }, { l: 'Bi-Weekly', d: 13 }].map((p) => (
                  <Pressable key={p.l} style={s.quickPeriod} onPress={() => {
                    const end = p.l === 'Last Week' ? new Date(Date.now() - 7 * 86400000) : new Date();
                    const start = new Date(end.getTime() - p.d * 86400000);
                    setPeriodStart(start.toISOString().slice(0, 10)); setPeriodEnd(end.toISOString().slice(0, 10));
                  }}>
                    <Text style={s.quickPeriodText}>{p.l}</Text>
                  </Pressable>
                ))}
              </View>

              {/* Generate button */}
              <Pressable style={({ pressed }) => [s.suggestBtn, (pressed || suggestLoading) && { opacity: 0.7 }]} onPress={handleSuggest} disabled={suggestLoading}>
                <FileText size={16} color={colors.white} /><Text style={s.suggestBtnText}>{suggestLoading ? 'Generating...' : 'Auto-Generate from Loads'}</Text>
              </Pressable>

              {/* Suggestion Result — Paystub Preview */}
              {suggestion && (
                <View style={s.paystub}>
                  <View style={s.paystubHeader}>
                    <Text style={s.paystubTitle}>Settlement Statement</Text>
                    <Text style={s.paystubDriver}>{suggestion.driver_name}</Text>
                    <Text style={s.paystubPeriod}>{periodStart} → {periodEnd}</Text>
                  </View>

                  {/* Anything the settlement could not compute — e.g. a driver
                      with no commission rate, so no dispatch fee was charged.
                      Shown rather than silently omitting the line. */}
                  {Array.isArray(suggestion.warnings) && suggestion.warnings.length > 0 && (
                    <View style={{
                      backgroundColor: 'rgba(245,158,11,0.08)',
                      borderColor: 'rgba(245,158,11,0.28)',
                      borderWidth: 1, borderRadius: 10, padding: 10, marginTop: 12,
                    }}>
                      {suggestion.warnings.map((w: string, i: number) => (
                        <Text key={i} style={{ fontSize: 12, lineHeight: 18, color: colors.warning }}>{w}</Text>
                      ))}
                    </View>
                  )}

                  {/* Loads */}
                  <Text style={s.paystubSection}>Loads ({suggestion.load_count})</Text>
                  {suggestion.loads.map((l) => (
                    <View key={l.id} style={s.paystubRow}>
                      <Text style={s.paystubRoute} numberOfLines={1}>{l.route}</Text>
                      <Text style={s.paystubAmt}>${l.amount.toLocaleString()}</Text>
                    </View>
                  ))}
                  <View style={s.paystubTotal}>
                    <Text style={s.paystubTotalLabel}>Gross Pay</Text>
                    <Text style={s.paystubTotalValue}>${suggestion.gross_pay.toLocaleString()}</Text>
                  </View>

                  {/* Deductions */}
                  <Text style={s.paystubSection}>Deductions</Text>
                  {suggestion.deductions.map((d) => (
                    <View key={d.id} style={s.paystubRow}>
                      <Text style={s.paystubRoute}>{d.label}</Text>
                      <Text style={[s.paystubAmt, { color: colors.error }]}>-${d.amount.toLocaleString()}</Text>
                    </View>
                  ))}

                  {/* Net */}
                  <View style={[s.paystubTotal, { borderTopWidth: 2, borderTopColor: colors.success }]}>
                    <Text style={[s.paystubTotalLabel, { color: colors.success }]}>Net Pay</Text>
                    <Text style={[s.paystubTotalValue, { color: colors.success, fontSize: 28 }]}>${suggestion.net_pay.toLocaleString()}</Text>
                  </View>

                  {/* Actions — Save as Draft, Finalize & Send */}
                  <View style={s.paystubActions}>
                    <Pressable style={({ pressed }) => [s.draftBtn, (pressed || creating) && { opacity: 0.7 }]}
                      onPress={handleCreateSettlement} disabled={creating}>
                      <FileText size={16} color={colors.brandLight} />
                      <Text style={s.draftBtnText}>{creating ? 'Saving...' : 'Save Draft'}</Text>
                    </Pressable>
                    <Pressable style={({ pressed }) => [s.createBtn, (pressed || creating) && { opacity: 0.7 }]}
                      onPress={async () => {
                        if (!suggestion || !selectedDriver) return;
                        setCreating(true);
                        try {
                          await createSettlement({
                            driver_id: selectedDriver.id, driver_name: suggestion.driver_name,
                            driver_phone: selectedDriver.phone || undefined, carrier_name: carrier?.name || undefined,
                            period_start: periodStart, period_end: periodEnd,
                            loads: suggestion.loads, deductions: suggestion.deductions,
                            gross_pay: suggestion.gross_pay, net_pay: suggestion.net_pay, status: 'finalized',
                          });
                          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                          toast.info('Settlement Finalized: ' + `Pay statement for ${suggestion.driver_name} has been finalized.`);
                          setShowPayroll(false); setSuggestion(null); setSelectedDriver(null); setPeriodStart(''); setPeriodEnd('');
                          fetchData();
                        } catch { toast.error('Failed to finalize'); }
                        finally { setCreating(false); }
                      }} disabled={creating}>
                      <Send size={16} color={colors.white} />
                      <Text style={s.createBtnText}>{creating ? 'Sending...' : 'Finalize & Send'}</Text>
                    </Pressable>
                  </View>
                </View>
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ═══ SETTLEMENT DETAIL MODAL ═══ */}
      <Modal visible={!!detailSettlement} animationType="slide" transparent>
        <View style={s.modalOverlay}>
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Paystub</Text>
              <Pressable onPress={() => setDetailSettlement(null)} hitSlop={12}><X size={22} color={colors.textPrimary} /></Pressable>
            </View>
            {detailSettlement && (
              <ScrollView style={s.modalScroll} showsVerticalScrollIndicator={false}>
                <View style={s.paystub}>
                  <View style={s.paystubHeader}>
                    <Text style={s.paystubTitle}>Settlement Statement</Text>
                    <View style={s.paystubDriverRow}>
                      <View style={s.paystubAvatar}><Text style={s.paystubAvatarText}>{detailSettlement.driver_name.split(' ').map(w => w[0]).join('').slice(0, 2)}</Text></View>
                      <View>
                        <Text style={s.paystubDriver}>{detailSettlement.driver_name}</Text>
                        {detailSettlement.driver_phone && <Text style={s.paystubPhone}>{detailSettlement.driver_phone}</Text>}
                      </View>
                    </View>
                    <Text style={s.paystubPeriod}>{detailSettlement.period_start} → {detailSettlement.period_end}</Text>
                    {detailSettlement.carrier_name && <Text style={s.paystubCarrier}>{detailSettlement.carrier_name}</Text>}
                    {detailSettlement.truck_unit && <View style={s.truckChip}><TruckIcon size={10} color={colors.brandLight} /><Text style={s.truckChipText}>Unit {detailSettlement.truck_unit}</Text></View>}
                    <StatusBadge status={detailSettlement.status} />
                  </View>

                  {/* Loads */}
                  {detailSettlement.loads && Array.isArray(detailSettlement.loads) && detailSettlement.loads.length > 0 && (
                    <>
                      <Text style={s.paystubSection}>Loads ({detailSettlement.loads.length})</Text>
                      {(detailSettlement.loads as { route?: string; amount?: number; pickDate?: string }[]).map((l, i) => (
                        <View key={i} style={s.paystubRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={s.paystubRoute} numberOfLines={1}>{l.route || 'Load'}</Text>
                            {l.pickDate && <Text style={s.paystubDate}>{l.pickDate}</Text>}
                          </View>
                          <Text style={s.paystubAmt}>${(l.amount || 0).toLocaleString()}</Text>
                        </View>
                      ))}
                    </>
                  )}

                  <View style={s.paystubTotal}>
                    <Text style={s.paystubTotalLabel}>Gross Pay</Text>
                    <Text style={s.paystubTotalValue}>${detailSettlement.gross_pay.toLocaleString()}</Text>
                  </View>

                  {/* Deductions */}
                  {detailSettlement.deductions && Array.isArray(detailSettlement.deductions) && detailSettlement.deductions.length > 0 && (
                    <>
                      <Text style={s.paystubSection}>Deductions</Text>
                      {(detailSettlement.deductions as { label?: string; amount?: number }[]).map((d, i) => (
                        <View key={i} style={s.paystubRow}>
                          <Text style={s.paystubRoute}>{d.label || 'Deduction'}</Text>
                          <Text style={[s.paystubAmt, { color: colors.error }]}>-${(d.amount || 0).toLocaleString()}</Text>
                        </View>
                      ))}
                    </>
                  )}

                  <View style={[s.paystubTotal, { borderTopWidth: 2, borderTopColor: colors.success }]}>
                    <Text style={[s.paystubTotalLabel, { color: colors.success }]}>Net Pay</Text>
                    <Text style={[s.paystubTotalValue, { color: colors.success, fontSize: 28 }]}>${detailSettlement.net_pay.toLocaleString()}</Text>
                  </View>

                  {detailSettlement.notes && (
                    <View style={s.notesCard}><Text style={s.notesLabel}>Notes</Text><Text style={s.notesText}>{detailSettlement.notes}</Text></View>
                  )}

                  {/* PDF / Print / Share actions */}
                  <View style={s.pdfActions}>
                    <Pressable style={({ pressed }) => [s.pdfBtn, pressed && { opacity: 0.7 }]}
                      onPress={async () => {
                        const html = generatePaystubHTML(detailSettlement, carrier, ytdFor(settlements, detailSettlement));
                        const { uri } = await Print.printToFileAsync({ html, base64: false });
                        await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: `${detailSettlement.driver_name} Settlement` });
                      }}>
                      <Download size={16} color={colors.brandLight} /><Text style={s.pdfBtnText}>Save PDF</Text>
                    </Pressable>
                    <Pressable style={({ pressed }) => [s.pdfBtn, pressed && { opacity: 0.7 }]}
                      onPress={async () => {
                        const html = generatePaystubHTML(detailSettlement, carrier, ytdFor(settlements, detailSettlement));
                        await Print.printAsync({ html });
                      }}>
                      <Printer size={16} color={colors.info} /><Text style={s.pdfBtnText}>Print</Text>
                    </Pressable>
                    <Pressable style={({ pressed }) => [s.pdfBtn, pressed && { opacity: 0.7 }]}
                      onPress={async () => {
                        const html = generatePaystubHTML(detailSettlement, carrier, ytdFor(settlements, detailSettlement));
                        const { uri } = await Print.printToFileAsync({ html, base64: false });
                        await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' });
                      }}>
                      <Share2 size={16} color={colors.success} /><Text style={s.pdfBtnText}>Share</Text>
                    </Pressable>
                  </View>
                </View>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* ═══ EDIT CARRIER MODAL ═══ */}
      <Modal visible={showEditCarrier} animationType="slide" transparent>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.modalOverlay}>
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Edit Company</Text>
              <Pressable onPress={() => setShowEditCarrier(false)} hitSlop={12}><X size={22} color={colors.textPrimary} /></Pressable>
            </View>
            <ScrollView style={s.modalScroll} showsVerticalScrollIndicator={false}>
              {[
                { label: 'Company Name', key: 'name' as const },
                { label: 'MC Number', key: 'mc_number' as const },
                { label: 'DOT Number', key: 'dot_number' as const },
                { label: 'Contact Email', key: 'contact_email' as const, keyboard: 'email-address' as const },
                { label: 'Contact Phone', key: 'contact_phone' as const, keyboard: 'phone-pad' as const },
                { label: 'Dispatch Email', key: 'email_address' as const, keyboard: 'email-address' as const },
                { label: 'Address', key: 'address' as const },
              ].map((f) => (
                <View key={f.key}>
                  <Text style={s.inputLabel}>{f.label}</Text>
                  <TextInput
                    style={s.inputField}
                    value={editFields[f.key]}
                    onChangeText={(v) => setEditFields({ ...editFields, [f.key]: v })}
                    placeholderTextColor={colors.textTertiary}
                    keyboardType={f.keyboard}
                  />
                </View>
              ))}
            </ScrollView>
            <Pressable
              style={({ pressed }) => [s.createBtn, (pressed || saving) && { opacity: 0.7 }]}
              disabled={saving}
              onPress={async () => {
                setSaving(true);
                try {
                  const updates: Record<string, string> = {};
                  for (const [k, v] of Object.entries(editFields)) {
                    if (v.trim()) updates[k] = v.trim();
                  }
                  await updateCarrier(updates);
                  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                  setShowEditCarrier(false);
                  fetchData();
                } catch (err: unknown) {
                  const msg = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || 'Failed to update.';
                  toast.error(msg);
                } finally { setSaving(false); }
              }}>
              <Text style={s.createBtnText}>{saving ? 'Saving...' : 'Save Changes'}</Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  title: { fontSize: 28, fontWeight: '800', color: colors.textPrimary, letterSpacing: -0.5, paddingHorizontal: 20, marginTop: 8, marginBottom: 16 },
  tabScroll: { flexGrow: 0, marginBottom: 14, minHeight: 52 },
  tabContent: { paddingHorizontal: 20, paddingRight: 40, gap: 8, alignItems: 'center' },
  tabRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 20, marginBottom: 14 },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 5, paddingVertical: 13, borderRadius: 14, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  tabActive: { backgroundColor: colors.brand, borderColor: colors.brand },
  tabText: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  tabTextActive: { color: colors.white },
  tabBadge: { position: 'absolute', top: 6, right: 8, backgroundColor: colors.error, borderRadius: 9, minWidth: 18, height: 18, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  tabBadgeText: { color: colors.white, fontSize: 10, fontWeight: '800' },
  content: { paddingHorizontal: 20, paddingBottom: 40 },
  empty: { alignItems: 'center', paddingVertical: 60, gap: 8 },
  emptyTitle: { fontSize: 18, fontWeight: '700', color: colors.textPrimary },
  emptyText: { fontSize: 14, color: colors.textTertiary },

  // Inbox
  threadCard: { backgroundColor: colors.card, borderRadius: 16, padding: 16, borderWidth: 0.5, borderColor: colors.border, marginBottom: 10 },
  threadHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  timeWrap: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  timeText: { fontSize: 11, color: colors.textTertiary, fontWeight: '600' },
  threadSubject: { fontSize: 16, fontWeight: '700', color: colors.textPrimary, marginBottom: 3, letterSpacing: -0.2 },
  threadBroker: { fontSize: 14, color: colors.textMuted, marginBottom: 10 },
  threadFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  threadMeta: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  intentChip: { backgroundColor: 'rgba(124,58,237,0.12)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  intentChipText: { fontSize: 11, fontWeight: '700', color: colors.brandLight, textTransform: 'capitalize' },
  confText: { fontSize: 11, color: colors.textTertiary, fontWeight: '600' },

  // Counter
  counterBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, marginBottom: 12, marginTop: -4 },
  counterBtnText: { fontSize: 14, fontWeight: '700', color: colors.warning },
  counterWrap: { marginBottom: 12, marginTop: -4 },
  counterRow: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.card, borderRadius: 12, paddingHorizontal: 12, borderWidth: 0.5, borderColor: colors.border },
  counterInput: { flex: 1, paddingVertical: 14, fontSize: 16, color: colors.textPrimary, fontWeight: '700' },
  counterSend: { width: 38, height: 38, borderRadius: 12, backgroundColor: colors.warning, alignItems: 'center', justifyContent: 'center' },

  // Payroll
  createPayrollBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: colors.brand, borderRadius: 14, height: 52, marginBottom: 16 },
  createPayrollText: { fontSize: 16, fontWeight: '800', color: colors.white },
  payrollStats: { flexDirection: 'row', backgroundColor: colors.card, borderRadius: 16, padding: 16, borderWidth: 0.5, borderColor: colors.border, marginBottom: 16 },
  payrollStat: { flex: 1, alignItems: 'center' },
  payrollStatValue: { fontSize: 20, fontWeight: '800', color: colors.textPrimary, letterSpacing: -0.5 },
  payrollStatLabel: { fontSize: 11, color: colors.textMuted, fontWeight: '600', marginTop: 2 },
  payrollStatDivider: { width: 1, backgroundColor: colors.border },

  // Settlement cards
  settlementCard: { backgroundColor: colors.card, borderRadius: 16, padding: 16, borderWidth: 0.5, borderColor: colors.border, marginBottom: 12 },
  settlementHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 },
  settlementDriverWrap: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  settlementAvatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(124,58,237,0.12)', alignItems: 'center', justifyContent: 'center' },
  settlementInitials: { fontSize: 14, fontWeight: '800', color: colors.brandLight },
  settlementName: { fontSize: 16, fontWeight: '800', color: colors.textPrimary },
  settlementPeriod: { fontSize: 12, color: colors.textTertiary, marginTop: 2 },
  settlementAmounts: { flexDirection: 'row', gap: 12, marginBottom: 12 },
  settlementAmtBox: { flex: 1, backgroundColor: colors.bg, borderRadius: 12, padding: 12 },
  amtLabel: { fontSize: 11, color: colors.textTertiary, fontWeight: '600' },
  amtValue: { fontSize: 22, fontWeight: '800', color: colors.textPrimary, letterSpacing: -0.5, marginTop: 2 },
  settlementFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 0.5, borderTopColor: colors.border, paddingTop: 10 },
  settlementFooterText: { fontSize: 13, color: colors.textMuted, fontWeight: '600' },

  // Settings
  settingsCard: { backgroundColor: colors.card, borderRadius: 16, padding: 16, borderWidth: 0.5, borderColor: colors.border, marginBottom: 12 },
  cardTitle: { fontSize: 16, fontWeight: '800', color: colors.textPrimary, marginBottom: 12 },
  settingsRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 0.5, borderBottomColor: colors.border },
  settingsLabel: { fontSize: 14, color: colors.textMuted },
  settingsValue: { fontSize: 14, fontWeight: '600', color: colors.textBody, maxWidth: '55%', textAlign: 'right' },
  logoutBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 52, backgroundColor: colors.card, borderRadius: 14, borderWidth: 0.5, borderColor: colors.border, marginTop: 8 },
  logoutText: { fontSize: 15, fontWeight: '700', color: colors.error },

  // Modals
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.85)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '92%', paddingBottom: 40 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 20, borderBottomWidth: 0.5, borderBottomColor: colors.border },
  modalTitle: { fontSize: 22, fontWeight: '800', color: colors.textPrimary },
  modalScroll: { padding: 20 },

  // Payroll form
  inputLabel: { fontSize: 12, fontWeight: '700', color: colors.textMuted, marginBottom: 6, marginTop: 16, letterSpacing: 0.3 },
  inputField: { backgroundColor: colors.card, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 14, fontSize: 15, color: colors.textPrimary, borderWidth: 0.5, borderColor: colors.border },
  pickerBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.card, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 14, borderWidth: 0.5, borderColor: colors.border },
  pickerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pickerText: { fontSize: 15, fontWeight: '600', color: colors.textPrimary },
  pickerPlaceholder: { fontSize: 15, color: colors.textTertiary },
  driverPickerList: { backgroundColor: colors.card, borderRadius: 12, marginTop: 6, borderWidth: 0.5, borderColor: colors.border, overflow: 'hidden' },
  driverPickerItem: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderBottomWidth: 0.5, borderBottomColor: colors.border },
  driverPickerName: { fontSize: 15, fontWeight: '600', color: colors.textPrimary },
  quickPeriodRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  quickPeriod: { flex: 1, backgroundColor: colors.card, borderRadius: 10, paddingVertical: 10, alignItems: 'center', borderWidth: 0.5, borderColor: colors.border },
  quickPeriodText: { fontSize: 12, fontWeight: '700', color: colors.brandLight },
  suggestBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: colors.brand, borderRadius: 14, height: 52, marginTop: 20 },
  suggestBtnText: { fontSize: 16, fontWeight: '800', color: colors.white },

  // Paystub
  paystub: { marginTop: 20 },
  paystubHeader: { borderBottomWidth: 2, borderBottomColor: colors.brand, paddingBottom: 16, marginBottom: 16, gap: 4 },
  paystubTitle: { fontSize: 20, fontWeight: '800', color: colors.textPrimary, letterSpacing: -0.3 },
  paystubDriverRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  paystubAvatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(124,58,237,0.12)', alignItems: 'center', justifyContent: 'center' },
  paystubAvatarText: { fontSize: 13, fontWeight: '800', color: colors.brandLight },
  paystubDriver: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  paystubPhone: { fontSize: 12, color: colors.textTertiary },
  paystubPeriod: { fontSize: 13, color: colors.textMuted },
  paystubCarrier: { fontSize: 13, color: colors.textTertiary },
  truckChip: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(124,58,237,0.1)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, alignSelf: 'flex-start' },
  truckChipText: { fontSize: 11, fontWeight: '600', color: colors.brandLight },
  paystubSection: { fontSize: 14, fontWeight: '800', color: colors.textSecondary, marginBottom: 8, marginTop: 16, letterSpacing: 0.3 },
  paystubRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 0.5, borderBottomColor: colors.border },
  paystubRoute: { fontSize: 14, color: colors.textBody, flex: 1 },
  paystubDate: { fontSize: 11, color: colors.textTertiary, marginTop: 2 },
  paystubAmt: { fontSize: 15, fontWeight: '700', color: colors.textPrimary },
  paystubTotal: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12, borderTopWidth: 0.5, borderTopColor: colors.border, marginTop: 4 },
  paystubTotalLabel: { fontSize: 15, fontWeight: '700', color: colors.textPrimary },
  paystubTotalValue: { fontSize: 22, fontWeight: '800', color: colors.textPrimary, letterSpacing: -0.5 },
  paystubActions: { gap: 10, marginTop: 20 },
  draftBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: colors.card, borderRadius: 14, height: 50, borderWidth: 0.5, borderColor: colors.border },
  draftBtnText: { fontSize: 15, fontWeight: '700', color: colors.brandLight },
  createBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: colors.success, borderRadius: 14, height: 52 },
  createBtnText: { fontSize: 16, fontWeight: '800', color: colors.white },
  notesCard: { backgroundColor: colors.card, borderRadius: 12, padding: 14, marginTop: 16, borderWidth: 0.5, borderColor: colors.border },
  notesLabel: { fontSize: 12, fontWeight: '700', color: colors.warning, marginBottom: 4 },
  notesText: { fontSize: 14, color: colors.textSecondary, lineHeight: 20 },
  pdfActions: { flexDirection: 'row', gap: 8, marginTop: 20 },
  pdfBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 48, backgroundColor: colors.card, borderRadius: 12, borderWidth: 0.5, borderColor: colors.border },
  pdfBtnText: { fontSize: 13, fontWeight: '700', color: colors.textBody },
});
