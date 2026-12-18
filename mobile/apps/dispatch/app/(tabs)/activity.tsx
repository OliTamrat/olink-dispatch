import { toast } from '../../src/components/Toast';
import i18n, { setLanguage } from '../../src/i18n';
import { colors, fonts } from '../../src/constants/theme';
import React, { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { View, StyleSheet, ScrollView, RefreshControl, Pressable, Alert, Linking, BackHandler } from 'react-native';
import Text from '../../src/components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import * as Haptics from 'expo-haptics';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import {
  Wallet, Settings, LogOut, ChevronLeft, ChevronRight, ChevronDown, Search, Receipt, TruckIcon, Briefcase, Download, Printer, Share2, Send, FileText,
  CreditCard, RefreshCw, LifeBuoy, Shield, Mail, Truck, IdCard, Activity, CheckCircle, BadgeDollarSign, Sparkles, MapPin, Package, UsersRound, Handshake, TrendingUp, Wrench, CalendarClock } from 'lucide-react-native';
import StatusBadge from '../../src/components/StatusBadge';
import StaffPayStubs from '../../src/components/StaffPayStubs';
import PayrollWeek from '../../src/components/PayrollWeek';
import BriefCard from '../../src/components/BriefCard';
import { Toolbar, GroupHeader, EmptyState, ErrorRetry, ListSkeleton, optionsFrom, matches, inWindow, cityOf } from '../../src/components/ListKit';
import {
  Screen, PageHeader, Segmented, Panel, ListRow, InfoRow, SectionLabel, Avatar, IconTile, Button,
  Sheet, Field, FormSection, Notice, Chips, StatRow, Eyebrow, GUTTER, TAB_SCREEN_BOTTOM,
} from '../../src/components/ui';
import {
  getStats, getSettlements, getCarrier, getDrivers, suggestSettlement, createSettlement, updateCarrier, getSubscription, startCheckout,
  getLoads, getActivity, getBrief, getInvoices, type ActivityItem, type Brief,
} from '../../src/services/operator';
import { InvoiceSheet, MONEY_ROLES, useInvoiceStatus } from '../../src/components/InvoiceSheets';
import PaymentFollowups from '../../src/components/PaymentFollowups';
import { MONEY_VIEWERS } from '../../src/components/OwnerSheets';
import { getMe } from '../../src/services/auth';
import { useAuth } from '../../src/services/AuthContext';
import { money, compactMoney, dateRange, shortDate } from '../../src/lib/format';
import { useTranslation } from 'react-i18next';
import type { Stats, Settlement, CarrierProfile, UserProfile, Driver, Subscription, Load, Invoice, InvoiceList } from '../../src/types';
import { driverSettlementStatement, type SettlementForStatement } from '../../src/lib/payStatement';

type Section = 'hub' | 'settlements' | 'settings' | 'billing' | 'activity';
const SECTIONS: Section[] = ['settlements', 'settings', 'billing', 'activity'];

const HELP_URL = 'https://olinkgo.us/help';
const PRIVACY_URL = 'https://olinkgo.us/privacy';
const SUPPORT_EMAIL = 'support@olinkgo.us';

const usd = (n: number) => money(n, { cents: true });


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
      logo_url: carrier?.logo_url ?? null,
      brand_color: carrier?.brand_color ?? null,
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
const ts = (s: string | null | undefined) => (s ? new Date(s).getTime() || 0 : 0);

/** Monday 00:00 of this week, local time. */
function weekStart(): number {
  const d = new Date(); d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

/* ── billing: loads not invoiced yet, by where they stand; invoices are listed apart ── */

type Bill = 'norate' | 'ready' | 'road';
const ROAD = ['booked', 'dispatched', 'at_pickup', 'picked_up', 'in_transit', 'at_delivery'];
function billOf(l: Load): Bill | null {
  if (l.status === 'delivered') return l.rate ? 'ready' : 'norate';
  if (ROAD.includes(l.status)) return 'road';
  return null;
}
const BILL_ORDER: Bill[] = ['norate', 'ready', 'road'];
const BILL_COLOR: Record<Bill, string> = { norate: colors.warning, ready: colors.success, road: colors.accent };
/** The date that matters for billing: delivery once delivered, otherwise pickup. */
const billDate = (l: Load) => (l.status === 'delivered' ? (l.delivery_time ?? l.created_at) : (l.pickup_time ?? l.delivery_time ?? l.created_at));
const laneOf = (l: Load) => `${cityOf(l.pickup_location)} → ${cityOf(l.delivery_location)}`;

/** Where an invoice stands for the list: past due comes out of sent and disputed. */
type InvGroup = 'pastdue' | 'draft' | 'submitted' | 'disputed' | 'factored' | 'paid' | 'void';
const INV_ORDER: InvGroup[] = ['pastdue', 'draft', 'disputed', 'submitted', 'factored', 'paid', 'void'];
const INV_COLOR: Record<InvGroup, string> = {
  pastdue: colors.error, draft: colors.warning, disputed: colors.error, submitted: colors.accent, factored: colors.info, paid: colors.success, void: colors.textMuted,
};
const invGroup = (i: Invoice): InvGroup => (i.overdue_days > 0 && (i.status === 'submitted' || i.status === 'disputed') ? 'pastdue' : i.status);
const invDate = (i: Invoice) => i.paid_at ?? i.due_at ?? i.submitted_at ?? i.created_at;

/* ── activity: feed items, folded into runs of identical entries ── */

type FeedItem = ActivityItem & { kind?: string; label?: string; detail?: string | null };
type Run = { key: string; items: FeedItem[] };
const KINDS = ['approval', 'rate', 'ai', 'load', 'email', 'driver', 'event'] as const;
const KIND_ICON: Record<string, typeof Activity> = {
  approval: CheckCircle, rate: BadgeDollarSign, ai: Sparkles, load: Package, email: Mail, driver: MapPin, event: Activity,
};
const kindOf = (a: FeedItem) => (a.kind && (KINDS as readonly string[]).includes(a.kind) ? a.kind : 'event');
const sameEntry = (a: FeedItem, b: FeedItem) =>
  a.action === b.action && (a.detail ?? '') === (b.detail ?? '') && a.entity_type === b.entity_type && a.entity_id === b.entity_id && a.actor === b.actor;
const localDay = (s: string) => { const d = new Date(s); d.setHours(0, 0, 0, 0); return d.getTime(); };

/**
 * Business (ADR-0020, redesign v5): who owes you and what is due first, then
 * payroll, settings and billing one level down. Invoices are not tracked in
 * Olink yet, so the money card is built from delivered loads and says so.
 * Old ?tab=approvals / ?tab=inbox links are forwarded to the Inbox tab.
 */
export default function BusinessScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const { logout } = useAuth();
  const { t } = useTranslation();
  const [section, setSection] = useState<Section>(
    SECTIONS.includes(params.tab as Section) ? (params.tab as Section) : 'hub',
  );
  const [stats, setStats] = useState<Stats | null>(null);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [carrier, setCarrier] = useState<CarrierProfile | null>(null);
  const [sub, setSub] = useState<Subscription | null>(null);
  const [billingInterval, setBillingInterval] = useState<'monthly' | 'yearly'>('monthly');
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [loads, setLoads] = useState<Load[] | null>(null);
  const [loadsFailed, setLoadsFailed] = useState(false);
  const [feed, setFeed] = useState<FeedItem[] | null>(null);
  const [feedFailed, setFeedFailed] = useState(false);
  const [brief, setBrief] = useState<Brief | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(false);
  const [stale, setStale] = useState(false);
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

  // Statements list
  const [stQ, setStQ] = useState('');
  const [stChip, setStChip] = useState('all');
  const [stDriver, setStDriver] = useState('');
  const [stWhen, setStWhen] = useState('');
  const [stSort, setStSort] = useState('newest');
  // Billing list
  const [bQ, setBQ] = useState('');
  const [bChip, setBChip] = useState('all');
  const [bBroker, setBBroker] = useState('');
  const [bWhen, setBWhen] = useState('');
  const [bSort, setBSort] = useState('smart');
  const [bView, setBView] = useState<'invoices' | 'toBill' | null>(null);
  const [iQ, setIQ] = useState('');
  const [iChip, setIChip] = useState('all');
  const [invoices, setInvoices] = useState<InvoiceList | null>(null);
  const [invFailed, setInvFailed] = useState(false);
  const [invoiceId, setInvoiceId] = useState<string | null>(null);
  const [invReloads, setInvReloads] = useState(0);
  // Activity list
  const [aQ, setAQ] = useState('');
  const [aChip, setAChip] = useState('all');
  const [aActor, setAActor] = useState('');
  const [aWhen, setAWhen] = useState('');
  const [aSort, setASort] = useState('newest');
  const [openRuns, setOpenRuns] = useState<Set<string>>(new Set());

  const fetchData = useCallback(async () => {
    try {
      const [s, c, u, d] = await Promise.all([getSettlements(), getCarrier(), getMe(), getDrivers()]);
      setSettlements(s); setCarrier(c); setUser(u); setDrivers(d);
      setFetchError(false); setStale(false);
      loaded.current = true;
    } catch {
      if (!loaded.current) setFetchError(true); else setStale(true);
    } finally { setLoading(false); }
    // Best-effort — never fail the whole screen if one of these is unavailable.
    getLoads().then((l) => { setLoads(l); setLoadsFailed(false); }).catch(() => setLoadsFailed(true));
    getInvoices().then((iv) => { setInvoices(iv); setInvFailed(false); }).catch(() => setInvFailed(true));
    setInvReloads((n) => n + 1);
    getActivity(100).then((a) => { setFeed(a as FeedItem[]); setFeedFailed(false); }).catch(() => setFeedFailed(true));
    getStats().then(setStats).catch(() => {});
    getSubscription().then((sb) => { setSub(sb); if (sb.interval === 'yearly') setBillingInterval('yearly'); }).catch(() => {});
    getBrief('week', i18n.language).then(setBrief).catch(() => {});
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);
  useEffect(() => {
    if (params.tab === 'approvals' || params.tab === 'inbox') router.replace('/(tabs)/inbox');
    else if (SECTIONS.includes(params.tab as Section)) setSection(params.tab as Section);
  }, [params.tab]);
  const onRefresh = async () => { setRefreshing(true); await fetchData(); setRefreshing(false); };

  async function handleCheckout() {
    setCheckoutBusy(true);
    try {
      const { url } = await startCheckout(billingInterval);
      if (url) await Linking.openURL(url);
    } catch {
      toast.info(t('v5more.biz.checkoutFailed', 'Checkout is unavailable right now. Try again or contact support.'));
    } finally { setCheckoutBusy(false); }
  }

  const handleLogout = () => {
    Alert.alert(t('v5more.biz.signOutTitle', 'Sign out?'), t('v5more.biz.signOutBody', 'You will need your email and password to sign back in.'), [
      { text: t('v5more.common.cancel', 'Cancel'), style: 'cancel' },
      { text: t('business.signOut', 'Sign out'), style: 'destructive', onPress: () => logout() },
    ]);
  };

  const setPeriodPreset = (p: 'this' | 'last' | 'two') => {
    setPeriod(p);
    const end = p === 'last' ? new Date(Date.now() - 7 * 86400000) : new Date();
    const start = new Date(end.getTime() - (p === 'this' || p === 'last' ? 6 : 13) * 86400000);
    setPeriodStart(iso(start)); setPeriodEnd(iso(end)); setSuggestion(null);
  };

  // From the week view: open the statement builder for one driver and week,
  // already calculated, so checking it is one tap.
  const openPayrollFor = async (d: Driver, start: string, end: string) => {
    setSelectedDriver(d); setPeriodStart(start); setPeriodEnd(end); setSuggestion(null);
    setShowPayroll(true);
    setSuggestLoading(true);
    try { setSuggestion(await suggestSettlement(d.id, start, end)); }
    catch { toast.error(t('v5more.biz.buildFailed', 'Could not build the settlement. Check the dates and try again.')); }
    finally { setSuggestLoading(false); }
  };

  const openPayroll = () => {
    setShowPayroll(true); setSuggestion(null); setPeriodPreset('this');
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  const handleSuggest = async () => {
    if (!selectedDriver) { toast.error(t('v5more.biz.chooseDriver', 'Choose a driver first.')); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(periodStart) || !/^\d{4}-\d{2}-\d{2}$/.test(periodEnd)) {
      toast.error(t('v5more.biz.dateFormat', 'Dates must be in YYYY-MM-DD format.')); return;
    }
    if (periodStart > periodEnd) { toast.error(t('v5more.biz.dateOrder', 'The start date must be before the end date.')); return; }
    setSuggestLoading(true);
    try {
      setSuggestion(await suggestSettlement(selectedDriver.id, periodStart, periodEnd));
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || t('v5more.biz.buildFailed', 'Could not build the settlement. Check the dates and try again.');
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
        ? t('v5more.biz.finalized', { name: suggestion.driver_name, defaultValue: 'Statement for {{name}} finalized.' })
        : t('v5more.biz.draftSaved', { name: suggestion.driver_name, defaultValue: 'Draft saved for {{name}}.' }));
      setShowPayroll(false); setSuggestion(null); setSelectedDriver(null);
      fetchData();
    } catch {
      toast.error(status === 'finalized' ? t('v5more.biz.finalizeFailed', 'Could not finalize the statement.') : t('v5more.biz.draftFailed', 'Could not save the draft.'));
    } finally { setCreating(null); }
  };

  const shareStatement = async (st: Settlement, how: 'pdf' | 'print' | 'share') => {
    try {
      const html = generatePaystubHTML(st, carrier);
      if (how === 'print') { await Print.printAsync({ html }); return; }
      const { uri } = await Print.printToFileAsync({ html, base64: false });
      await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: `${st.driver_name} statement` });
    } catch { toast.error(t('v5more.biz.pdfFailed', 'Could not create the PDF. Try again.')); }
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
      toast.success(t('v5more.biz.companySaved', 'Company details saved.'));
      setShowEditCarrier(false);
      fetchData();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || t('v5more.biz.companyFailed', 'Could not save the company details.');
      toast.error(msg);
    } finally { setSaving(false); }
  };

  const drafts = settlements.filter((st) => st.status === 'draft').length;
  const go = (to: Section) => { Haptics.selectionAsync(); setSection(to); };
  // Android back from a Business subsection returns to the Business menu instead of leaving the tab.
  useFocusEffect(useCallback(() => {
    if (section === 'hub') return undefined;
    const backSub = BackHandler.addEventListener('hardwareBackPress', () => { setSection('hub'); return true; });
    return () => backSub.remove();
  }, [section]));
  const subStatus = sub
    ? (sub.tier === 'trial' ? t('v5more.biz.subTrial', 'Trial') : sub.status === 'past_due' ? t('v5more.biz.subPastDue', 'Past due') : sub.status === 'canceled' ? t('v5more.biz.subCanceled', 'Canceled') : t('v5more.biz.subActive', 'Active'))
    : '';
  const subColor = sub?.status === 'past_due' ? colors.error : sub?.tier === 'trial' ? colors.info : colors.success;
  const locale = i18n.language === 'es' ? 'es-US' : 'en-US';
  const longDate = (s: string | null | undefined) => (s ? new Date(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—');

  const windowOptions = [
    { value: '', label: t('v5more.when.any', 'Any time') },
    { value: 'today', label: t('v5more.when.today', 'Today') },
    { value: 'past7', label: t('v5more.when.past7', 'Last 7 days') },
    { value: 'past30', label: t('v5more.when.past30', 'Last 30 days') },
  ];
  const noMatch = (onClear: () => void, icon = Search) => (
    <Panel>
      <EmptyState
        icon={icon}
        title={t('v5more.common.noMatch', 'Nothing matches')}
        body={t('v5more.common.noMatchBody', 'Try another search or clear the filters.')}
        action={<Button label={t('list.clearFilters', 'Clear filters')} variant="secondary" onPress={onClear} style={{ marginTop: 10 }} />}
      />
    </Panel>
  );

  /* ── billing figures ── */
  const allLoads = loads ?? [];
  /** Loads with a live invoice are billed: they leave the to-bill list and show under Invoices. */
  const billed = useMemo(() => new Set((invoices?.invoices ?? []).filter((i) => i.status !== 'void').map((i) => i.load_id)), [invoices]);
  const billable = useMemo(() => allLoads.filter((l) => billOf(l) !== null && !billed.has(l.id)), [allLoads, billed]);
  const readyLoads = useMemo(() => billable.filter((l) => billOf(l) === 'ready').sort((a, b) => ts(billDate(b)) - ts(billDate(a))), [billable]);
  const noRateCount = billable.filter((l) => billOf(l) === 'norate').length;
  const readyTotal = readyLoads.reduce((sum, l) => sum + (l.rate ?? 0), 0);
  const since = weekStart();
  const pickingUpWeek = allLoads.filter((l) => l.status !== 'cancelled' && ts(l.pickup_time) >= since);
  const pickingUpTotal = pickingUpWeek.reduce((sum, l) => sum + (l.rate ?? 0), 0);
  const billLabel = (b: Bill) => (b === 'norate' ? t('v5more.bill.norate', 'Delivered with no rate') : b === 'ready' ? t('v5more.bill.ready', 'Ready to bill') : t('v5more.bill.road', 'Still on the road'));

  const bNarrowed = useMemo(() => billable.filter((l) =>
    (!bBroker || l.broker_name === bBroker) && inWindow(billDate(l), bWhen) &&
    matches(bQ, l.load_number, l.pickup_location, l.delivery_location, l.broker_name, l.driver_name),
  ), [billable, bBroker, bWhen, bQ]);
  const bCounts = {
    all: bNarrowed.length,
    ready: bNarrowed.filter((l) => billOf(l) === 'ready').length,
    norate: bNarrowed.filter((l) => billOf(l) === 'norate').length,
    road: bNarrowed.filter((l) => billOf(l) === 'road').length,
  };
  const bShown = useMemo(() => {
    const latest = (a: Load, b: Load) => ts(billDate(b)) - ts(billDate(a));
    const by: Record<string, (a: Load, b: Load) => number> = {
      smart: (a, b) => BILL_ORDER.indexOf(billOf(a)!) - BILL_ORDER.indexOf(billOf(b)!) || latest(a, b),
      newest: latest,
      rate: (a, b) => (b.rate ?? -1) - (a.rate ?? -1),
      broker: (a, b) => (a.broker_name ?? '~').localeCompare(b.broker_name ?? '~') || latest(a, b),
    };
    return bNarrowed.filter((l) => bChip === 'all' || billOf(l) === bChip).sort(by[bSort] ?? by.smart);
  }, [bNarrowed, bChip, bSort]);
  const bClear = () => { setBQ(''); setBChip('all'); setBBroker(''); setBWhen(''); };

  /* ── invoices ── */
  const invStatus = useInvoiceStatus();
  const canMoney = !!user?.role && MONEY_ROLES.includes(user.role);
  const canProfit = !!user?.role && MONEY_VIEWERS.includes(user.role);
  const allInv = invoices?.invoices ?? [];
  const billView = bView ?? (allInv.length ? 'invoices' : 'toBill');
  const invLabel = (g: InvGroup) => (g === 'pastdue' ? t('invoice.group.pastdue', 'Past due') : invStatus.label(g));
  const iNarrowed = useMemo(() => allInv.filter((i) =>
    matches(iQ, i.invoice_number, i.bill_to_name, i.load_number, i.route)), [allInv, iQ]);
  const iCount = (g: InvGroup) => iNarrowed.filter((i) => invGroup(i) === g).length;
  const iShown = useMemo(() => iNarrowed
    .filter((i) => iChip === 'all' || invGroup(i) === iChip)
    .sort((a, b) => INV_ORDER.indexOf(invGroup(a)) - INV_ORDER.indexOf(invGroup(b)) || b.overdue_days - a.overdue_days || ts(invDate(b)) - ts(invDate(a))),
  [iNarrowed, iChip]);
  const iClear = () => { setIQ(''); setIChip('all'); };
  const invoiceRow = (i: Invoice) => (
    <ListRow
      key={i.id}
      title={`${i.invoice_number} · ${i.bill_to_name || t('v5more.bill.noBroker', 'No broker')}`}
      subtitle={[
        i.route,
        i.status === 'paid' && i.paid_at ? t('invoice.paidOn', { date: shortDate(i.paid_at), defaultValue: 'Paid {{date}}' })
          : i.due_at ? t('invoice.dueOn', { date: shortDate(i.due_at), defaultValue: 'Due {{date}}' })
          : i.status === 'draft' ? t('invoice.notSent', 'Not sent yet') : null,
      ].filter(Boolean).join(' · ')}
      trailing={money(i.total)}
      trailingSub={invStatus.badge(i)}
      chevron
      accessibilityLabel={`${i.invoice_number} ${i.bill_to_name ?? ''}`}
      onPress={() => setInvoiceId(i.id)}
    />
  );

  /* ── due soon: CDL expiry is the only expiry on file ── */
  const dueSoon = useMemo(() => drivers
    .filter((d) => d.cdl_expiry)
    .map((d) => ({ d, days: Math.ceil((new Date(`${d.cdl_expiry!.slice(0, 10)}T12:00:00`).getTime() - Date.now()) / 86400000) }))
    .filter((x) => x.days <= 90)
    .sort((a, b) => a.days - b.days), [drivers]);

  /* ── statements list ── */
  const stNarrowed = useMemo(() => settlements.filter((st) =>
    (!stDriver || st.driver_name === stDriver) && inWindow(st.period_end ? `${st.period_end.slice(0, 10)}T12:00:00` : st.created_at, stWhen) &&
    matches(stQ, st.driver_name, st.truck_unit, st.driver_phone),
  ), [settlements, stDriver, stWhen, stQ]);
  const stKey = (st: Settlement) => (needsCheck(st) ? 'check' : st.status);
  const stCounts: Record<string, number> = { all: stNarrowed.length, check: 0, draft: 0, finalized: 0, paid: 0 };
  for (const st of stNarrowed) stCounts[stKey(st)] = (stCounts[stKey(st)] ?? 0) + 1;
  const stShown = useMemo(() => {
    const by: Record<string, (a: Settlement, b: Settlement) => number> = {
      newest: (a, b) => (b.period_end ?? b.created_at ?? '').localeCompare(a.period_end ?? a.created_at ?? ''),
      amount: (a, b) => b.net_pay - a.net_pay,
      driver: (a, b) => (a.driver_name || '~').localeCompare(b.driver_name || '~'),
    };
    return stNarrowed.filter((st) => stChip === 'all' || stKey(st) === stChip).sort(by[stSort] ?? by.newest);
  }, [stNarrowed, stChip, stSort]);
  const ST_ORDER = ['check', 'draft', 'finalized', 'paid'];
  const stLabel = (k: string) => (k === 'check' ? t('v5more.st.check', 'Needs a check') : k === 'draft' ? t('status.draft', 'Draft') : k === 'finalized' ? t('status.finalized', 'Finalized') : k === 'paid' ? t('status.paid', 'Paid') : k);
  const stColor = (k: string) => (k === 'check' ? colors.warning : k === 'draft' ? colors.warning : k === 'paid' || k === 'finalized' ? colors.success : colors.textMuted);
  const stClear = () => { setStQ(''); setStChip('all'); setStDriver(''); setStWhen(''); };

  /* ── activity ── */
  const actorName = useCallback((a: FeedItem) => {
    const who = a.actor || '';
    if (who.startsWith('driver:')) return drivers.find((d) => d.id === who.slice(7))?.full_name ?? t('v5more.actor.driver', 'A driver');
    if (who.startsWith('user:') || who === 'operator') return t('v5more.actor.team', 'Your team');
    if (who === 'stripe') return t('v5more.actor.billing', 'Billing');
    return t('v5more.actor.olink', 'Olink');
  }, [drivers, t]);
  const actionLabel = useCallback((a: FeedItem) => t(`v5more.action.${a.action}`, a.label || (a.action ? a.action.replace(/[._]/g, ' ').replace(/^./, (c) => c.toUpperCase()) : t('v5more.action.default', 'Activity'))), [t]);
  const kindLabel = (k: string) => ({
    approval: t('v5more.kind.approval', 'Approvals'), rate: t('v5more.kind.rate', 'Rates'), ai: t('v5more.kind.ai', 'Olink agent'),
    load: t('v5more.kind.load', 'Loads'), email: t('v5more.kind.email', 'Email'), driver: t('v5more.kind.driver', 'Drivers'), event: t('v5more.kind.event', 'Other'),
  } as Record<string, string>)[k] ?? k;
  const allFeed = useMemo(() => (feed ?? []).filter((a) => !!a.created_at), [feed]);
  const aNarrowed = useMemo(() => allFeed.filter((a) =>
    (!aActor || actorName(a) === aActor) && inWindow(a.created_at, aWhen) &&
    matches(aQ, actionLabel(a), a.detail, actorName(a)),
  ), [allFeed, aActor, aWhen, aQ, actorName, actionLabel]);
  const aCounts: Record<string, number> = { all: aNarrowed.length };
  for (const a of aNarrowed) aCounts[kindOf(a)] = (aCounts[kindOf(a)] ?? 0) + 1;
  const toRuns = (list: FeedItem[]): Run[] => {
    const out: Run[] = [];
    for (const a of list) {
      const last = out[out.length - 1];
      if (last && sameEntry(last.items[0], a)) last.items.push(a);
      else out.push({ key: String(a.id), items: [a] });
    }
    return out;
  };
  const aRuns = useMemo(() => {
    const list = aNarrowed
      .filter((a) => aChip === 'all' || kindOf(a) === aChip)
      .sort((x, y) => (aSort === 'oldest' ? ts(x.created_at) - ts(y.created_at) : ts(y.created_at) - ts(x.created_at)));
    return toRuns(list);
  }, [aNarrowed, aChip, aSort]);
  const aDays = useMemo(() => {
    const m = new Map<number, Run[]>();
    for (const r of aRuns) { const k = localDay(r.items[0].created_at); m.set(k, [...(m.get(k) ?? []), r]); }
    return Array.from(m.entries());
  }, [aRuns]);
  const dayLabel = (k: number) => {
    const today = localDay(new Date().toISOString());
    if (k === today) return t('v5more.when.today', 'Today');
    if (k === today - 86400000) return t('v5more.when.yesterday', 'Yesterday');
    return new Date(k).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  };
  const timeOf = (s: string) => new Date(s).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  const aClear = () => { setAQ(''); setAChip('all'); setAActor(''); setAWhen(''); };
  const openEntity = (a: FeedItem) => {
    if (!a.entity_id) return null;
    if (a.entity_type === 'load') return () => router.push(`/load/${a.entity_id}`);
    if (a.entity_type === 'email_thread') return () => router.push(`/thread/${a.entity_id}`);
    if (a.entity_type === 'driver') return () => router.push(`/driver/${a.entity_id}`);
    if (a.entity_type === 'approval_queue') return () => router.push(`/approval/${a.entity_id}`);
    return null;
  };
  const toggleRun = (k: string) => setOpenRuns((prev) => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  const runRow = (r: Run) => {
    const a = r.items[0];
    const many = r.items.length > 1;
    const open = openRuns.has(r.key);
    const newest = r.items.reduce((m, x) => (ts(x.created_at) > ts(m.created_at) ? x : m), a);
    const oldest = r.items.reduce((m, x) => (ts(x.created_at) < ts(m.created_at) ? x : m), a);
    const span = many
      ? (localDay(newest.created_at) === localDay(oldest.created_at)
        ? `${timeOf(oldest.created_at)} – ${timeOf(newest.created_at)}`
        : `${shortDate(oldest.created_at)} – ${shortDate(newest.created_at)}`)
      : timeOf(a.created_at);
    const go2 = openEntity(a);
    const line = [actorName(a), a.detail].filter(Boolean).join(' · ');
    return (
      <View key={r.key}>
        <ListRow
          leading={<IconTile icon={KIND_ICON[kindOf(a)] ?? Activity} />}
          title={actionLabel(a)}
          trailing={many ? <Text style={s.times}>×{r.items.length}</Text> : <Text style={s.time}>{span}</Text>}
          subtitle={line}
          trailingSub={many ? <Text style={s.time}>{span}</Text> : undefined}
          chevron={!many && !!go2}
          accessibilityLabel={many ? t('v5more.activity.runLabel', { what: actionLabel(a), n: r.items.length, defaultValue: '{{what}}, {{n}} times' }) : actionLabel(a)}
          onPress={many ? () => { Haptics.selectionAsync(); toggleRun(r.key); } : go2 ?? undefined}
        />
        {many && open ? (
          <View style={s.runList}>
            {r.items.map((x) => {
              const go3 = openEntity(x);
              return (
                <Pressable key={x.id} accessibilityRole={go3 ? 'button' : undefined} disabled={!go3} onPress={go3 ?? undefined} style={({ pressed }) => [s.runItem, pressed && go3 ? { backgroundColor: colors.panelPressed } : null]}>
                  <Text style={s.runTime}>{shortDate(x.created_at)} · {timeOf(x.created_at)}</Text>
                  {go3 ? <ChevronRight size={14} color={colors.textTertiary} /> : null}
                </Pressable>
              );
            })}
          </View>
        ) : null}
        {many ? (
          <Pressable accessibilityRole="button" onPress={() => toggleRun(r.key)} style={s.runToggle} hitSlop={4}>
            <ChevronDown size={14} color={colors.accent} style={open ? { transform: [{ rotate: '180deg' }] } : undefined} />
            <Text style={s.runToggleText}>{open ? t('v5more.activity.hide', 'Hide each one') : t('v5more.activity.show', 'Show each one')}</Text>
          </Pressable>
        ) : null}
      </View>
    );
  };

  const loadRow = (l: Load) => {
    const b = billOf(l);
    const rpm = l.rate && l.miles ? l.rate / l.miles : null;
    return (
      <ListRow
        key={l.id}
        title={laneOf(l)}
        trailing={l.rate ? money(l.rate) : <Text style={[s.amount, { color: colors.warning }]}>{t('v5more.bill.noRateShort', 'No rate')}</Text>}
        subtitle={[l.broker_name || t('v5more.bill.noBroker', 'No broker'), shortDate(billDate(l)), rpm ? `${money(rpm, { cents: true })}/mi` : null].filter(Boolean).join(' · ')}
        trailingSub={b === 'road' ? <StatusBadge status={l.status} /> : undefined}
        chevron
        accessibilityLabel={laneOf(l)}
        onPress={() => router.push(`/load/${l.id}`)}
      />
    );
  };

  const title = section === 'hub' ? t('business.title', 'Business')
    : section === 'settlements' ? t('business.payroll', 'Payroll')
    : section === 'billing' ? t('v5more.bill.title', 'Billing')
    : section === 'activity' ? t('v5more.activity.title', 'Activity')
    : t('business.settings', 'Settings');
  const month = new Date().toLocaleDateString(locale, { month: 'long' });

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: TAB_SCREEN_BOTTOM }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        showsVerticalScrollIndicator={false}
      >
        {section !== 'hub' ? (
          <Pressable accessibilityRole="button" onPress={() => go('hub')} style={s.back} hitSlop={6}>
            <ChevronLeft size={24} color={colors.accent} />
            <Text style={s.backText}>{t('business.title', 'Business')}</Text>
          </Pressable>
        ) : null}
        <PageHeader
          eyebrow={section === 'hub' ? month : undefined}
          title={title}
          subtitle={section === 'hub' ? carrier?.name || undefined : undefined}
          right={section === 'hub' && user ? <Avatar name={user.full_name} size={40} /> : undefined}
        />
        {stale ? <View style={{ marginBottom: 12 }}><Notice>{t('v5more.common.stale', 'Can’t reach the server. Showing the last data.')}</Notice></View> : null}

        {loading ? <View style={{ gap: 12 }}><ListSkeleton count={3} /><ListSkeleton count={4} /></View>
          : fetchError ? <ErrorRetry message={t('v5more.biz.loadFailed', 'Could not load this page.')} onRetry={() => { setLoading(true); fetchData(); }} />
          : section === 'hub' ? (
            <View style={{ gap: 18 }}>
              {/* Who owes you: built from delivered loads until invoices are connected. */}
              <View>
                <Panel>
                  <Pressable accessibilityRole="button" onPress={() => go('billing')} style={({ pressed }) => [s.big, pressed && { backgroundColor: colors.panelPressed }]}>
                    <Eyebrow>{t('v5more.bill.readyToBill', 'Delivered, ready to bill')}</Eyebrow>
                    <Text style={s.bigNum}>{loads ? money(readyTotal) : '—'}</Text>
                    <Text style={s.bigSub}>
                      {loads
                        ? (noRateCount
                          ? t('v5more.bill.cardSubNoRate', { n: readyLoads.length, m: noRateCount, defaultValue: '{{n}} loads · {{m}} delivered with no rate' })
                          : t('v5more.bill.cardSub', { n: readyLoads.length, defaultValue: '{{n}} delivered loads with a rate' }))
                        : loadsFailed ? t('v5more.bill.loadsFailed', 'Could not load your loads. Pull down to try again.') : t('v5more.common.loading', 'Loading…')}
                    </Text>
                  </Pressable>
                  {readyLoads.slice(0, 3).map(loadRow)}
                  {loads && billable.length ? (
                    <ListRow title={t('v5more.bill.seeAll', { n: billable.length, defaultValue: 'See all {{n}} loads to bill' })} titleStyle={{ color: colors.accent, fontSize: 15.5 }} chevron onPress={() => { setBView('toBill'); go('billing'); }} />
                  ) : null}
                  {invoices && (invoices.counts.open || invoices.counts.draft || invoices.counts.disputed) ? (
                    <ListRow
                      leading={<IconTile icon={Receipt} tone={invoices.counts.overdue ? colors.error : colors.accent} />}
                      title={t('invoice.waiting', { amt: money(invoices.totals.open), defaultValue: '{{amt}} waiting for payment' })}
                      subtitle={[
                        invoices.counts.overdue ? t('invoice.pastDueCount', { count: invoices.counts.overdue, amt: money(invoices.totals.overdue), defaultValue: '{{count}} past due · {{amt}}' }) : null,
                        invoices.counts.draft ? t('invoice.draftCount', { count: invoices.counts.draft, defaultValue: '{{count}} not sent' }) : null,
                        invoices.counts.disputed ? t('invoice.disputedCount', { count: invoices.counts.disputed, defaultValue: '{{count}} disputed' }) : null,
                      ].filter(Boolean).join(' · ') || t('invoice.noneLate', 'None past due')}
                      chevron
                      onPress={() => { setBView('invoices'); go('billing'); }}
                    />
                  ) : null}
                </Panel>
              </View>

              <Pressable accessibilityRole="button" onPress={() => { go('settlements'); if (!drafts) openPayroll(); }} style={({ pressed }) => [s.prompt, pressed && { opacity: 0.85 }]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={s.promptTitle}>{drafts ? t('business.draftsWaiting', '{{n}} pay statements in draft', { n: drafts }) : t('business.runPayroll', 'Run this week’s payroll')}</Text>
                  <Text style={s.promptSub}>{drafts ? t('business.draftsSub', 'Check and finalize them') : t('business.runPayrollSub', 'Built from delivered loads')}</Text>
                </View>
                <ChevronRight size={22} color={colors.warning} />
              </Pressable>

              <View>
                <SectionLabel style={{ marginTop: 0 }}>{t('v5more.due.title', 'Due soon · 90 days')}</SectionLabel>
                <Panel>
                  {dueSoon.length ? dueSoon.map(({ d, days }) => (
                    <ListRow
                      key={d.id}
                      leading={<IconTile icon={IdCard} tone={days <= 30 ? colors.error : colors.warning} />}
                      title={t('v5more.due.cdl', { name: d.full_name, defaultValue: '{{name}} · CDL' })}
                      subtitle={days < 0
                        ? t('v5more.due.expiredOn', { date: shortDate(`${d.cdl_expiry!.slice(0, 10)}T12:00:00`), defaultValue: 'Expired {{date}}' })
                        : t('v5more.due.runsOut', { date: shortDate(`${d.cdl_expiry!.slice(0, 10)}T12:00:00`), defaultValue: 'Runs out {{date}}' })}
                      trailing={<Text style={[s.amount, { color: days <= 30 ? colors.error : colors.warning }]}>{days < 0 ? t('v5more.due.expired', 'Expired') : t('v5more.due.days', { n: days, defaultValue: '{{n}} days' })}</Text>}
                      chevron
                      onPress={() => router.push(`/driver/${d.id}`)}
                    />
                  )) : (
                    <EmptyState icon={IdCard} title={t('v5more.due.none', 'Nothing due in the next 90 days')} body={t('v5more.due.noneBody', 'Driver CDL expiry dates show here when they get close.')} />
                  )}
                </Panel>
                <Text style={s.foot}>{t('v5more.due.note', 'Only CDL expiry dates are on file. Medical cards and truck inspections aren’t tracked yet.')}</Text>
              </View>

              <View>
                <SectionLabel style={{ marginTop: 0 }}>{t('v5more.biz.numbers', 'Numbers')}</SectionLabel>
                <StatRow items={[
                  { value: loads ? compactMoney(pickingUpTotal) : '—', label: t('v5more.biz.pickingUp', 'picking up this week'), onPress: () => router.push('/(tabs)/loads') },
                  { value: stats ? compactMoney(stats.loads.revenue) : '—', label: t('v5more.biz.deliveredAll', 'delivered, all time') },
                  { value: stats ? stats.drivers.total : drivers.length, label: t('business.drivers', 'drivers'), onPress: () => router.push('/(tabs)/fleet') },
                ]} />
              </View>

              {brief ? <BriefCard brief={brief} period="week" /> : null}

              <View>
                <SectionLabel style={{ marginTop: 0 }} action={allFeed.length ? t('v5more.common.seeAll', 'See all') : undefined} onAction={() => go('activity')}>
                  {t('v5more.activity.title', 'Activity')}
                </SectionLabel>
                {feed === null && !feedFailed ? <ListSkeleton count={3} />
                  : feedFailed && feed === null ? <Panel><ErrorRetry message={t('v5more.activity.failed', 'Could not load recent activity.')} onRetry={fetchData} /></Panel>
                  : allFeed.length === 0 ? <Panel><EmptyState icon={Activity} title={t('v5more.activity.none', 'Nothing yet')} body={t('v5more.activity.noneBody', 'Approvals, loads and driver updates show up here as they happen.')} /></Panel>
                  : <Panel>{toRuns(allFeed).slice(0, 5).map(runRow)}</Panel>}
              </View>

              <View>
                <SectionLabel style={{ marginTop: 0 }}>{t('business.money', 'Money')}</SectionLabel>
                <Panel>
                  {canProfit ? <ListRow leading={<IconTile icon={TrendingUp} />} title={t('owner.profit.title', 'Profit')} subtitle={t('owner.profit.rowSub', 'By truck and by load, with truck costs')} chevron onPress={() => router.push('/profit')} /> : null}
                  <ListRow leading={<IconTile icon={Receipt} />} title={t('v5more.bill.title', 'Billing')} subtitle={t('v5more.bill.rowSub', 'Delivered loads, ready to bill')} chevron onPress={() => go('billing')} />
                  <ListRow leading={<IconTile icon={Wallet} />} title={t('business.payrollRow', 'Payroll & settlements')} subtitle={t('business.payrollSub', 'Drivers and office staff')} chevron onPress={() => go('settlements')} />
                  <ListRow leading={<IconTile icon={Receipt} />} title={t('business.deductions', 'Recurring deductions')} subtitle={t('business.deductionsSub', 'Weekly charges on every settlement')} chevron onPress={() => router.push('/deductions')} />
                  <ListRow leading={<IconTile icon={Handshake} />} title={t('broker.title', 'Brokers')} subtitle={t('broker.rowSub', 'FMCSA checks and how fast they pay')} chevron onPress={() => router.push('/brokers')} />
                </Panel>
              </View>
              <View>
                <SectionLabel style={{ marginTop: 0 }}>{t('owner.upkeep', 'Trucks and paperwork')}</SectionLabel>
                <Panel>
                  <ListRow leading={<IconTile icon={CalendarClock} />} title={t('owner.ren.title', 'Renewals')} subtitle={t('owner.ren.rowSub', 'CDLs, medical cards, registrations, insurance')} chevron onPress={() => router.push('/renewals')} />
                  <ListRow leading={<IconTile icon={Wrench} />} title={t('owner.svc.title', 'Service log')} subtitle={t('owner.svc.rowSub', 'Oil changes, PM services and repairs')} chevron onPress={() => router.push('/maintenance')} />
                </Panel>
              </View>
              <View>
                <SectionLabel style={{ marginTop: 0 }}>{t('business.grow', 'Grow')}</SectionLabel>
                <Panel>
                  <ListRow leading={<IconTile icon={Search} />} title={t('business.findLoads', 'Find loads')} subtitle={t('business.findLoadsSub', 'Search the load board')} chevron onPress={() => router.push('/(tabs)/find-loads')} />
                </Panel>
              </View>
              <View>
                <SectionLabel style={{ marginTop: 0 }}>{t('business.company', 'Company')}</SectionLabel>
                <Panel>
                  <ListRow leading={<IconTile icon={UsersRound} />} title={t('team.title', 'Office team')} subtitle={t('team.rowSub', 'Invite staff, set roles')} chevron onPress={() => router.push('/team')} />
                  <ListRow leading={<IconTile icon={Settings} />} title={t('business.settings', 'Settings')} subtitle={t('business.settingsSub', 'Company, Gmail, language, account')} chevron onPress={() => go('settings')} />
                  <ListRow leading={<IconTile icon={CreditCard} />} title={t('business.billing', 'Plan & billing')} subtitle={sub?.plan?.name || (sub?.tier === 'trial' ? t('business.trial', 'Free trial') : t('business.billingSub', 'Your plan'))} chevron onPress={() => go('settings')} />
                </Panel>
              </View>
              {/* App Review (5.1.1(i)) wants the privacy policy reachable inside the app. */}
              <View>
                <SectionLabel style={{ marginTop: 0 }}>{t('business.helpLegal', 'Help & legal')}</SectionLabel>
                <Panel>
                  <ListRow leading={<IconTile icon={LifeBuoy} />} title={t('business.help', 'Help & support')} subtitle={t('business.helpSub', 'Guides and answers')} chevron onPress={() => Linking.openURL(HELP_URL)} />
                  <ListRow leading={<IconTile icon={Mail} />} title={t('business.contact', 'Contact support')} subtitle={SUPPORT_EMAIL} chevron onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}`)} />
                  <ListRow leading={<IconTile icon={Shield} />} title={t('business.privacy', 'Privacy policy')} subtitle={t('business.privacySub', 'How we handle your data')} chevron onPress={() => Linking.openURL(PRIVACY_URL)} />
                </Panel>
              </View>
              <Button label={t('business.signOut', 'Sign out')} variant="danger" icon={LogOut} onPress={handleLogout} style={{ marginTop: 6 }} />
            </View>
          ) : section === 'billing' ? (
            <>
            <Segmented
              style={{ marginBottom: 14 }}
              value={billView}
              onChange={setBView}
              options={[
                { key: 'invoices', label: t('invoice.tabInvoices', 'Invoices') },
                { key: 'toBill', label: t('invoice.tabToBill', 'Loads to bill') },
              ]}
            />
            {billView === 'invoices' ? (
              invoices === null && !invFailed ? <ListSkeleton count={5} />
                : invoices === null ? <ErrorRetry message={t('invoice.listFailed', 'Could not load your invoices.')} onRetry={fetchData} />
                : (
                  <>
                    <PaymentFollowups canMoney={canMoney} onOpenInvoice={setInvoiceId} refreshKey={invReloads} />
                    <StatRow items={[
                      { value: compactMoney(invoices.totals.open), label: t('invoice.statWaiting', 'waiting for payment') },
                      { value: compactMoney(invoices.totals.overdue), label: t('invoice.statPastDue', 'past due'), color: invoices.counts.overdue ? colors.error : undefined },
                      { value: compactMoney(invoices.totals.paid_30d), label: t('invoice.statPaid', 'paid, last 30 days'), color: colors.success },
                    ]} />
                    <Toolbar
                      search={{ value: iQ, onChange: setIQ, placeholder: t('invoice.search', 'Search invoice #, broker or load #') }}
                      chips={{
                        value: iChip, onChange: setIChip,
                        items: [
                          { key: 'all', label: t('v5more.common.all', 'All'), count: iNarrowed.length },
                          ...INV_ORDER.filter((g) => iCount(g)).map((g) => ({ key: g, label: invLabel(g), count: iCount(g) })),
                        ],
                      }}
                      onClear={iClear}
                      shown={iShown.length}
                      total={allInv.length}
                    />
                    {allInv.length === 0 ? (
                      <Panel><EmptyState icon={Receipt} title={t('invoice.noneYet', 'No invoices yet')} body={t('invoice.noneYetBody', 'Open a delivered load and tap Create invoice, or pick one under Loads to bill.')} /></Panel>
                    ) : iShown.length === 0 ? noMatch(iClear, Receipt) : (
                      INV_ORDER.map((g) => {
                        const list = iShown.filter((i) => invGroup(i) === g);
                        if (!list.length) return null;
                        return (
                          <View key={g}>
                            <GroupHeader label={invLabel(g)} count={list.length} color={INV_COLOR[g]} />
                            <Panel>{list.map(invoiceRow)}</Panel>
                          </View>
                        );
                      })
                    )}
                    {canMoney ? <Text style={s.foot}>{t('invoice.webFoot', 'Changing single amounts, invoice settings and the PDF are on the web dashboard under Billing.')}</Text> : null}
                  </>
                )
            ) : loads === null && !loadsFailed ? <ListSkeleton count={5} />
              : loads === null ? <ErrorRetry message={t('v5more.bill.loadsFailedShort', 'Could not load your loads.')} onRetry={fetchData} />
              : (
                <>
                  <StatRow items={[
                    { value: compactMoney(bNarrowed.filter((l) => billOf(l) === 'ready').reduce((sum, l) => sum + (l.rate ?? 0), 0)), label: t('v5more.bill.readyShort', 'ready to bill'), color: colors.success },
                    { value: compactMoney(bNarrowed.filter((l) => billOf(l) === 'road').reduce((sum, l) => sum + (l.rate ?? 0), 0)), label: t('v5more.bill.roadShort', 'on the road') },
                    { value: bCounts.norate, label: t('v5more.bill.noRateLabel', 'with no rate'), color: bCounts.norate ? colors.warning : undefined },
                  ]} />
                  <Toolbar
                    search={{ value: bQ, onChange: setBQ, placeholder: t('v5more.bill.search', 'Search lane, broker or load #') }}
                    chips={{
                      value: bChip, onChange: setBChip,
                      items: [
                        { key: 'all', label: t('v5more.common.all', 'All'), count: bCounts.all },
                        { key: 'ready', label: t('v5more.bill.chipReady', 'Ready'), count: bCounts.ready },
                        { key: 'norate', label: t('v5more.bill.chipNoRate', 'No rate'), count: bCounts.norate },
                        { key: 'road', label: t('v5more.bill.chipRoad', 'On the road'), count: bCounts.road },
                      ],
                    }}
                    filters={[
                      { key: 'broker', label: t('v5more.bill.broker', 'Broker'), value: bBroker, onChange: setBBroker, options: optionsFrom(billable, (l) => l.broker_name, t('v5more.bill.allBrokers', 'All brokers')) },
                      { key: 'when', label: t('v5more.when.label', 'When'), value: bWhen, onChange: setBWhen, options: windowOptions },
                    ]}
                    sort={{
                      value: bSort, onChange: setBSort,
                      options: [
                        { value: 'smart', label: t('v5more.bill.sortSmart', 'What needs you first') },
                        { value: 'newest', label: t('v5more.sort.newest', 'Newest first') },
                        { value: 'rate', label: t('v5more.bill.sortRate', 'Highest rate') },
                        { value: 'broker', label: t('v5more.bill.sortBroker', 'Broker A–Z') },
                      ],
                    }}
                    onClear={bClear}
                    shown={bShown.length}
                    total={billable.length}
                  />
                  {billable.length === 0 ? (
                    <Panel><EmptyState icon={Truck} title={t('v5more.bill.none', 'Nothing to bill yet')} body={t('v5more.bill.noneBody', 'Delivered loads show up here, ready to bill.')} /></Panel>
                  ) : bShown.length === 0 ? noMatch(bClear, Truck) : bSort === 'smart' ? (
                    BILL_ORDER.map((b) => {
                      const list = bShown.filter((l) => billOf(l) === b);
                      if (!list.length) return null;
                      return (
                        <View key={b}>
                          <GroupHeader label={billLabel(b)} count={list.length} color={BILL_COLOR[b]} />
                          <Panel>{list.map(loadRow)}</Panel>
                        </View>
                      );
                    })
                  ) : <Panel>{bShown.map(loadRow)}</Panel>}
                  <Text style={s.foot}>{t('invoice.toBillFoot', 'Open a delivered load to make its invoice. Once it has one, it moves to Invoices.')}</Text>
                </>
              )}
            </>
          ) : section === 'activity' ? (
            feed === null && !feedFailed ? <ListSkeleton count={5} />
              : feed === null ? <ErrorRetry message={t('v5more.activity.failed', 'Could not load recent activity.')} onRetry={fetchData} />
              : (
                <>
                  {feedFailed ? <View style={{ marginBottom: 12 }}><Notice>{t('v5more.common.stale', 'Can’t reach the server. Showing the last data.')}</Notice></View> : null}
                  <Toolbar
                    search={{ value: aQ, onChange: setAQ, placeholder: t('v5more.activity.search', 'Search activity') }}
                    chips={{
                      value: aChip, onChange: setAChip,
                      items: [
                        { key: 'all', label: t('v5more.common.all', 'All'), count: aCounts.all },
                        ...KINDS.filter((k) => aCounts[k]).map((k) => ({ key: k, label: kindLabel(k), count: aCounts[k] })),
                      ],
                    }}
                    filters={[
                      { key: 'actor', label: t('v5more.activity.who', 'Who'), value: aActor, onChange: setAActor, options: optionsFrom(allFeed, actorName, t('v5more.activity.anyone', 'Anyone')) },
                      { key: 'when', label: t('v5more.when.label', 'When'), value: aWhen, onChange: setAWhen, options: windowOptions },
                    ]}
                    sort={{
                      value: aSort, onChange: setASort,
                      options: [{ value: 'newest', label: t('v5more.sort.newest', 'Newest first') }, { value: 'oldest', label: t('v5more.sort.oldest', 'Oldest first') }],
                    }}
                    onClear={aClear}
                    shown={aNarrowed.filter((a) => aChip === 'all' || kindOf(a) === aChip).length}
                    total={allFeed.length}
                  />
                  {allFeed.length === 0 ? (
                    <Panel><EmptyState icon={Activity} title={t('v5more.activity.none', 'Nothing yet')} body={t('v5more.activity.noneBody', 'Approvals, loads and driver updates show up here as they happen.')} /></Panel>
                  ) : aRuns.length === 0 ? noMatch(aClear, Activity) : aDays.map(([k, runs]) => (
                    <View key={k}>
                      <GroupHeader label={dayLabel(k)} count={runs.reduce((n, r) => n + r.items.length, 0)} />
                      <Panel>{runs.map(runRow)}</Panel>
                    </View>
                  ))}
                  <Text style={s.foot}>{t('v5more.activity.note', { n: allFeed.length, defaultValue: 'The latest {{n}} entries. Repeats in a row are folded into one line.' })}</Text>
                </>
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
                  <PayrollWeek
                    drivers={drivers}
                    settlements={settlements}
                    carrier={carrier}
                    onOpenStatement={setDetailSettlement}
                    onOpenDriver={openPayrollFor}
                    onChanged={fetchData}
                  />
                  <SectionLabel action={t('business.runPayrollOther', 'Other period')} onAction={openPayroll}>{t('business.allStatements', 'All statements')}</SectionLabel>
                  {settlements.length === 0 ? (
                    <Panel>
                      <EmptyState icon={Wallet} title={t('v5more.st.none', 'No statements yet')} body={t('v5more.st.noneBody', 'Run payroll to build a driver’s statement from their delivered loads.')} />
                    </Panel>
                  ) : (
                    <>
                      <Toolbar
                        search={{ value: stQ, onChange: setStQ, placeholder: t('v5more.st.search', 'Search driver or truck') }}
                        chips={{
                          value: stChip, onChange: setStChip,
                          items: [
                            { key: 'all', label: t('v5more.common.all', 'All'), count: stCounts.all },
                            ...ST_ORDER.filter((k) => stCounts[k]).map((k) => ({ key: k, label: stLabel(k), count: stCounts[k] })),
                          ],
                        }}
                        filters={[
                          { key: 'driver', label: t('v5more.st.driver', 'Driver'), value: stDriver, onChange: setStDriver, options: optionsFrom(settlements, (st) => st.driver_name?.trim(), t('v5more.st.allDrivers', 'All drivers')) },
                          { key: 'when', label: t('v5more.st.periodEnd', 'Period ended'), value: stWhen, onChange: setStWhen, options: windowOptions },
                        ]}
                        sort={{
                          value: stSort, onChange: setStSort,
                          options: [
                            { value: 'newest', label: t('v5more.sort.newest', 'Newest first') },
                            { value: 'amount', label: t('v5more.st.sortAmount', 'Largest net pay') },
                            { value: 'driver', label: t('v5more.st.sortDriver', 'Driver A–Z') },
                          ],
                        }}
                        onClear={stClear}
                        shown={stShown.length}
                        total={settlements.length}
                      />
                      {stShown.length === 0 ? noMatch(stClear, Wallet) : ST_ORDER.map((k) => {
                        const list = stShown.filter((st) => stKey(st) === k);
                        if (!list.length) return null;
                        return (
                          <View key={k}>
                            <GroupHeader label={stLabel(k)} count={list.length} color={stColor(k)} />
                            <Panel>
                              {list.map((st) => {
                                const check = needsCheck(st);
                                const loadCount = Array.isArray(st.loads) ? st.loads.length : 0;
                                return (
                                  <ListRow
                                    key={st.id}
                                    leading={<Avatar name={st.driver_name || '?'} />}
                                    title={st.driver_name?.trim() || t('v5more.st.noName', 'No driver name')}
                                    titleStyle={!st.driver_name?.trim() ? { color: colors.warning } : undefined}
                                    trailing={<Text style={[s.amount, check && { color: colors.warning }]}>{usd(st.net_pay)}</Text>}
                                    subtitle={`${dateRange(st.period_start, st.period_end)} · ${loadCount === 1 ? t('v5more.st.oneLoad', '1 load') : t('v5more.st.nLoads', { n: loadCount, defaultValue: '{{n}} loads' })}`}
                                    trailingSub={check ? <Text style={s.check}>{t('v5more.st.checkShort', 'Check')}</Text> : <StatusBadge status={st.status} />}
                                    onPress={() => setDetailSettlement(st)}
                                  />
                                );
                              })}
                            </Panel>
                          </View>
                        );
                      })}
                    </>
                  )}
                </>
              )}
            </>
          ) : (
            <>
              <SectionLabel style={{ marginTop: 0 }}>{t('v5more.set.payRules', 'Pay rules')}</SectionLabel>
              <Panel>
                <ListRow
                  leading={<IconTile icon={Receipt} />}
                  title={t('business.deductions', 'Recurring deductions')}
                  subtitle={t('v5more.set.deductionsSub', 'Fixed weekly charges taken off every settlement')}
                  chevron
                  onPress={() => router.push('/deductions')}
                />
              </Panel>

              <SectionLabel>{t('v5more.set.language', 'Language · Idioma')}</SectionLabel>
              <Segmented
                value={lang}
                onChange={(code) => { setLang(code); setLanguage(code); }}
                options={[{ key: 'en', label: 'English' }, { key: 'es', label: 'Español' }]}
              />

              {carrier ? (
                <>
                  <SectionLabel action={t('v5more.set.edit', 'Edit')} onAction={openEditCarrier}>{t('business.company', 'Company')}</SectionLabel>
                  <Panel>
                    <InfoRow label={t('v5more.set.name', 'Name')} value={carrier.name} />
                    <InfoRow label="MC" value={carrier.mc_number || '—'} mono />
                    <InfoRow label="DOT" value={carrier.dot_number || '—'} mono />
                    <InfoRow label={t('v5more.set.dispatchEmail', 'Dispatch email')} value={carrier.email_address || '—'} />
                    <InfoRow label={t('v5more.set.contact', 'Contact')} value={carrier.contact_email || '—'} />
                    <InfoRow label={t('v5more.set.phone', 'Phone')} value={carrier.contact_phone || '—'} />
                    <InfoRow label={t('v5more.set.address', 'Address')} value={carrier.address || '—'} />
                    <InfoRow label="Gmail" value={carrier.gmail_connected ? t('v5more.set.connected', 'Connected') : t('v5more.set.notConnected', 'Not connected')} valueColor={carrier.gmail_connected ? colors.success : colors.error} />
                  </Panel>
                </>
              ) : null}

              {sub ? (
                <>
                  <SectionLabel>{t('v5more.set.billing', 'Billing')}</SectionLabel>
                  <Panel>
                    <InfoRow label={t('v5more.set.plan', 'Plan')} value={sub.plan?.name || (sub.tier === 'trial' ? t('business.trial', 'Free trial') : sub.tier)} />
                    <InfoRow label={t('v5more.set.status', 'Status')} value={subStatus} valueColor={subColor} />
                    <InfoRow label={sub.status === 'past_due' ? t('v5more.set.expired', 'Expired') : t('v5more.set.renews', 'Renews')} value={longDate(sub.current_period_end)} />
                    {sub.days_remaining != null && sub.status === 'active' ? <InfoRow label={t('v5more.set.daysLeft', 'Days left')} value={String(sub.days_remaining)} /> : null}
                  </Panel>
                  {/* Prices and checkout show only once online billing is live. A disabled
                      button and a "being finalized" note read as an unfinished feature. */}
                  {sub.plan && sub.billing_enabled ? (
                    <View style={s.billing}>
                      <Segmented
                        value={billingInterval}
                        onChange={setBillingInterval}
                        options={[{ key: 'monthly', label: t('v5more.set.monthly', 'Monthly') }, { key: 'yearly', label: t('v5more.set.yearly', 'Yearly · 2 months free') }]}
                      />
                      <Text style={s.price}>
                        {billingInterval === 'monthly' ? `$${sub.plan.monthly_price}` : `$${Math.round(sub.plan.yearly_price / 12)}`}
                        <Text style={s.priceUnit}>
                          {billingInterval === 'yearly'
                            ? t('v5more.set.perMonthYearly', { total: sub.plan.yearly_price, defaultValue: ' /month · billed ${{total}} a year' })
                            : t('v5more.set.perMonth', ' /month')}
                        </Text>
                      </Text>
                    </View>
                  ) : null}
                  {sub.billing_enabled ? (
                    <Button
                      style={{ marginTop: 12 }}
                      size="lg"
                      icon={sub.needs_renewal ? RefreshCw : CreditCard}
                      label={checkoutBusy ? t('v5more.set.opening', 'Opening checkout…') : sub.needs_renewal ? t('v5more.set.renew', 'Renew subscription') : sub.tier === 'trial' ? t('v5more.set.choose', 'Choose a plan') : t('v5more.set.manage', 'Manage billing')}
                      loading={checkoutBusy}
                      onPress={handleCheckout}
                    />
                  ) : null}
                </>
              ) : null}

              {user ? (
                <>
                  <SectionLabel>{t('v5more.set.account', 'Account')}</SectionLabel>
                  <Panel>
                    <InfoRow label={t('v5more.set.name', 'Name')} value={user.full_name} />
                    <InfoRow label={t('v5more.set.email', 'Email')} value={user.email} />
                    <InfoRow label={t('v5more.set.lastSignIn', 'Last sign-in')} value={longDate(user.last_login_at)} />
                  </Panel>
                </>
              ) : null}
              <Button label={t('business.signOut', 'Sign out')} variant="danger" icon={LogOut} onPress={handleLogout} style={{ marginTop: 22 }} />
            </>
          )}
      </ScrollView>

      <InvoiceSheet
        invoiceId={invoiceId}
        onClose={() => setInvoiceId(null)}
        canMoney={canMoney}
        onChanged={() => { setInvReloads((n) => n + 1); getInvoices().then((iv) => { setInvoices(iv); setInvFailed(false); }).catch(() => setInvFailed(true)); }}
      />

      {/* ── Run payroll ── */}
      <Sheet
        visible={showPayroll}
        eyebrow={t('v5more.pay.eyebrow', 'Run payroll')}
        title={suggestion ? suggestion.driver_name : t('v5more.pay.newStatement', 'New statement')}
        onClose={() => { setShowPayroll(false); setSuggestion(null); }}
        footer={suggestion ? (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button label={t('v5more.pay.saveDraft', 'Save draft')} variant="secondary" style={{ flex: 1 }} loading={creating === 'draft'} disabled={!!creating} onPress={() => saveSettlement('draft')} />
            <Button label={t('v5more.pay.finalize', 'Finalize')} icon={Send} style={{ flex: 1.4 }} loading={creating === 'finalized'} disabled={!!creating} onPress={() => saveSettlement('finalized')} />
          </View>
        ) : (
          <Button size="lg" label={suggestLoading ? t('v5more.pay.building', 'Building statement…') : t('v5more.pay.build', 'Build from delivered loads')} icon={FileText} loading={suggestLoading} onPress={handleSuggest} />
        )}
      >
        <FormSection title={t('v5more.pay.driver', 'Driver')} />
        <Panel style={{ marginTop: 8 }}>
          {drivers.map((d) => (
            <ListRow
              key={d.id}
              leading={<Avatar name={d.full_name} size={30} ring={selectedDriver?.id === d.id ? colors.accent : undefined} />}
              title={d.full_name}
              titleStyle={selectedDriver?.id === d.id ? { color: colors.accent } : undefined}
              trailing={selectedDriver?.id === d.id ? <Text style={s.selected}>{t('v5more.pay.selected', 'Selected')}</Text> : undefined}
              onPress={() => { Haptics.selectionAsync(); setSelectedDriver(d); setSuggestion(null); }}
            />
          ))}
        </Panel>

        <FormSection title={t('v5more.pay.period', 'Pay period')} />
        <View style={{ marginTop: 8 }}>
          <Chips
            value={period}
            onChange={setPeriodPreset}
            options={[{ key: 'this', label: t('v5more.pay.thisWeek', 'This week') }, { key: 'last', label: t('v5more.pay.lastWeek', 'Last week') }, { key: 'two', label: t('v5more.pay.twoWeeks', 'Two weeks') }]}
          />
        </View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Field style={{ flex: 1 }} label={t('v5more.pay.from', 'From')} placeholder="YYYY-MM-DD" value={periodStart} onChangeText={(v) => { setPeriodStart(v); setSuggestion(null); }} />
          <Field style={{ flex: 1 }} label={t('v5more.pay.to', 'To')} placeholder="YYYY-MM-DD" value={periodEnd} onChangeText={(v) => { setPeriodEnd(v); setSuggestion(null); }} />
        </View>

        {suggestion ? (
          <>
            <FormSection title={t('v5more.pay.statementFor', { range: dateRange(periodStart, periodEnd), defaultValue: 'Statement · {{range}}' })} />
            {Array.isArray(suggestion.warnings) && suggestion.warnings.length ? (
              <View style={{ marginTop: 8 }}>
                {suggestion.warnings.map((w, i) => <Notice key={i}>{w}</Notice>)}
              </View>
            ) : null}
            <Panel style={{ marginTop: 8 }}>
              {suggestion.loads.map((l) => (
                <InfoRow key={l.id} label={l.route} value={usd(l.amount)} />
              ))}
              <InfoRow label={t('v5more.pay.gross', 'Gross pay')} value={usd(suggestion.gross_pay)} />
              {suggestion.deductions.map((d) => (
                <InfoRow key={d.id} label={d.label} value={`-${usd(d.amount)}`} valueColor={colors.textMuted} />
              ))}
            </Panel>
            <View style={s.netRow}>
              <Text style={s.netLabel}>{t('v5more.pay.net', 'Net pay')}</Text>
              <Text style={s.netValue}>{usd(suggestion.net_pay)}</Text>
            </View>
          </>
        ) : null}
      </Sheet>

      {/* ── Statement detail ── */}
      <Sheet
        visible={!!detailSettlement}
        eyebrow={t('v5more.pay.statement', 'Pay statement')}
        title={detailSettlement?.driver_name?.trim() || t('v5more.st.noName', 'No driver name')}
        onClose={() => setDetailSettlement(null)}
        footer={detailSettlement ? (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button label="PDF" variant="secondary" icon={Download} style={{ flex: 1 }} onPress={() => shareStatement(detailSettlement, 'pdf')} />
            <Button label={t('v5more.pay.print', 'Print')} variant="secondary" icon={Printer} style={{ flex: 1 }} onPress={() => shareStatement(detailSettlement, 'print')} />
            <Button label={t('v5more.pay.share', 'Share')} icon={Share2} style={{ flex: 1 }} onPress={() => shareStatement(detailSettlement, 'share')} />
          </View>
        ) : undefined}
      >
        {detailSettlement ? (
          <>
            {needsCheck(detailSettlement) ? (
              <View style={{ marginTop: 4 }}><Notice>{t('v5more.pay.checkNotice', 'This statement has no driver name or pays nothing. Check it on the web dashboard before sharing it.')}</Notice></View>
            ) : null}
            <Panel style={{ marginTop: 4 }}>
              <InfoRow label={t('v5more.pay.periodShort', 'Period')} value={dateRange(detailSettlement.period_start, detailSettlement.period_end)} />
              <InfoRow label={t('v5more.set.status', 'Status')} value={<StatusBadge status={detailSettlement.status} />} />
              {detailSettlement.truck_unit ? <InfoRow label={t('v5more.pay.truck', 'Truck')} value={t('v5more.pay.unit', { n: detailSettlement.truck_unit, defaultValue: 'Unit {{n}}' })} mono /> : null}
              {detailSettlement.driver_phone ? <InfoRow label={t('v5more.set.phone', 'Phone')} value={detailSettlement.driver_phone} /> : null}
            </Panel>
            {detailSettlement.driver_id ? (
              <Panel style={{ marginTop: 12 }}>
                <ListRow
                  leading={<Avatar name={detailSettlement.driver_name || '?'} size={30} />}
                  title={t('v5more.pay.openDriver', 'Open driver')}
                  chevron
                  onPress={() => { const d = detailSettlement.driver_id; setDetailSettlement(null); router.push(`/driver/${d}`); }}
                />
              </Panel>
            ) : null}

            {Array.isArray(detailSettlement.loads) && detailSettlement.loads.length ? (
              <>
                <FormSection title={t('v5more.pay.loadsN', { n: detailSettlement.loads.length, defaultValue: 'Loads · {{n}}' })} />
                <Panel style={{ marginTop: 8 }}>
                  {(detailSettlement.loads as { route?: string; amount?: number }[]).map((l, i) => (
                    <InfoRow key={i} label={l.route || t('v5more.pay.load', 'Load')} value={usd(l.amount || 0)} />
                  ))}
                </Panel>
              </>
            ) : null}

            <Panel style={{ marginTop: 12 }}>
              <InfoRow label={t('v5more.pay.gross', 'Gross pay')} value={usd(detailSettlement.gross_pay)} />
              {Array.isArray(detailSettlement.deductions)
                ? (detailSettlement.deductions as { label?: string; amount?: number }[]).map((d, i) => (
                  <InfoRow key={i} label={d.label || t('v5more.pay.deduction', 'Deduction')} value={`-${usd(d.amount || 0)}`} valueColor={colors.textMuted} />
                ))
                : null}
            </Panel>
            <View style={s.netRow}>
              <Text style={s.netLabel}>{t('v5more.pay.net', 'Net pay')}</Text>
              <Text style={s.netValue}>{usd(detailSettlement.net_pay)}</Text>
            </View>
            {detailSettlement.notes ? <Text style={s.notes}>{detailSettlement.notes}</Text> : null}
          </>
        ) : null}
      </Sheet>

      {/* ── Edit company ── */}
      <Sheet
        visible={showEditCarrier}
        eyebrow={t('business.company', 'Company')}
        title={t('v5more.set.editDetails', 'Edit details')}
        onClose={() => setShowEditCarrier(false)}
        footer={<Button size="lg" label={t('v5more.set.saveChanges', 'Save changes')} loading={saving} onPress={saveCarrier} />}
      >
        {([
          { label: t('v5more.set.companyName', 'Company name'), key: 'name' },
          { label: t('v5more.set.mc', 'MC number'), key: 'mc_number' },
          { label: t('v5more.set.dot', 'DOT number'), key: 'dot_number' },
          { label: t('v5more.set.contactEmail', 'Contact email'), key: 'contact_email', keyboard: 'email-address' },
          { label: t('v5more.set.contactPhone', 'Contact phone'), key: 'contact_phone', keyboard: 'phone-pad' },
          { label: t('v5more.set.dispatchEmail', 'Dispatch email'), key: 'email_address', keyboard: 'email-address' },
          { label: t('v5more.set.address', 'Address'), key: 'address' },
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
  back: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 44, alignSelf: 'flex-start' },
  backText: { fontSize: 17, fontWeight: '600', color: colors.accent },
  big: { padding: 16, gap: 4 },
  bigNum: { fontFamily: fonts.display, fontSize: 38, lineHeight: 44, color: colors.textPrimary, fontVariant: ['lining-nums'], letterSpacing: -0.8 },
  bigSub: { fontSize: 14, color: colors.textSecondary },
  prompt: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 16, backgroundColor: colors.warningSoft, borderWidth: 1, borderColor: colors.warning },
  promptTitle: { fontSize: 17, fontWeight: '600', color: colors.textPrimary },
  promptSub: { fontSize: 15, color: colors.textSecondary },
  amount: { fontSize: 16, fontWeight: '600', color: colors.textPrimary, fontVariant: ['lining-nums'] },
  check: { fontSize: 13.5, color: colors.warning, fontWeight: '500' },
  selected: { fontSize: 13.5, color: colors.accent },
  foot: { fontSize: 13, color: colors.textTertiary, marginTop: 8, paddingHorizontal: 4, lineHeight: 17 },
  time: { fontFamily: fonts.monoRegular, fontSize: 13, color: colors.textTertiary },
  times: { fontFamily: fonts.mono, fontSize: 13, color: colors.accent, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 7, backgroundColor: colors.accentSoft, overflow: 'hidden' },
  runList: { marginLeft: 62, marginRight: 16, borderLeftWidth: 1, borderLeftColor: colors.border },
  runItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8, paddingLeft: 12 },
  runTime: { fontFamily: fonts.monoRegular, fontSize: 13, color: colors.textSecondary },
  runToggle: { flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 62, paddingBottom: 12, alignSelf: 'flex-start' },
  runToggleText: { fontSize: 13.5, color: colors.accent },
  billing: { marginTop: 12, gap: 10 },
  price: { fontFamily: fonts.display, fontSize: 28, color: colors.textPrimary },
  priceUnit: { fontFamily: undefined, fontSize: 14, color: colors.textMuted },
  netRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 4, paddingTop: 16 },
  netLabel: { fontSize: 15, color: colors.textMuted },
  netValue: { fontFamily: fonts.display, fontSize: 32, color: colors.textPrimary, fontVariant: ['lining-nums'] },
  notes: { fontSize: 14.5, color: colors.textMuted, marginTop: 14, lineHeight: 19 },
});
