import api from './api';
import type {
  Broker,
  BrokerDetail,
  BrokerInput,
  BrokerList,
  BrokerPatch,
  Stats,
  Load,
  Invoice,
  InvoiceDetail,
  InvoiceList,
  InvoiceFollowup,
  InvoiceStatus,
  StopKind,
  LumperPayer,
  Driver,
  Truck,
  ApprovalItem,
  InboxThread,
  Settlement,
  CarrierProfile,
  Subscription,
  Plan,
  StaffPayMember,
  StaffPayStub,
  ProfitReport,
  TruckCost,
  TruckCostInput,
  TruckCostList,
  ServiceRecord,
  ServiceInput,
  RenewalList,
} from '../types';

// Dashboard
export const getStats = () => api.get<Stats>('/operator/stats').then((r) => r.data);

// Loads
export const getLoads = (status?: string) =>
  api.get<Load[]>('/operator/loads', { params: status ? { status } : undefined }).then((r) => r.data);

export interface PeriodTotals { gross: number; loads: number; miles: number; rate_per_mile: number | null }
export interface LoadsInsights {
  period: 'today' | 'week' | 'month';
  start: string; end: string;
  current: PeriodTotals; previous: PeriodTotals;
  change: { gross: number | null; loads: number; rate_per_mile: number | null };
  lanes: { lane: string; loads: number; gross: number; rate_per_mile: number | null }[];
  on_the_road: number; needs_driver: number;
}
/** Figures for the Loads screen; computed on the server from the carrier's own loads (ADR-0020). */
export const getLoadsInsights = (period: 'today' | 'week' | 'month') =>
  api.get<LoadsInsights>('/operator/insights/loads', { params: { period } }).then((r) => r.data);

export interface Brief {
  period: 'today' | 'week' | 'month';
  lang: 'en' | 'es';
  headline: string;
  points: { tone: 'good' | 'risk' | 'next'; text: string }[];
  written_by_model: boolean;
  generated_at: string;
  sources: string[];
}
/** The Olink brief: points templated from the carrier's own figures, a headline phrased around them (ADR-0020). */
export const getBrief = (period: 'today' | 'week' | 'month', lang: string, refresh = false) =>
  api.get<Brief>('/operator/insights/brief', { params: { period, lang, refresh: refresh || undefined } }).then((r) => r.data);

export const getLoad = (id: string) =>
  api.get<Load>(`/operator/loads/${id}`).then((r) => r.data);

/* Changing a load after booking (api/src/routes/load_changes_api.py). Each returns the whole load. */
export interface LoadEdit {
  load_number?: string | null; broker_name?: string | null; broker_email?: string | null;
  pickup_location?: string; pickup_time?: string | null; delivery_location?: string; delivery_time?: string | null;
  rate?: number | null; commodity?: string | null; weight_lbs?: number | null; equipment_type?: string | null;
  miles?: number | null; pickup_number?: string | null; delivery_number?: string | null; temperature_f?: number | null;
  driver_instructions?: string | null; special_requirements?: string | null;
}
export interface LoadStopInput {
  id?: string | null; kind: StopKind; location: string; appt_start?: string | null; appt_end?: string | null;
  reference?: string | null; contact_phone?: string | null; notes?: string | null;
}
export interface LoadChargesInput {
  detention_rate?: number | null; detention_free_hours?: number | null; detention_amount?: number | null;
  lumper_amount?: number | null; lumper_paid_by?: LumperPayer | null; tonu_amount?: number | null;
}
export const editLoad = (id: string, body: LoadEdit) => api.patch<Load>(`/operator/loads/${id}`, body).then((r) => r.data);
export const cancelLoad = (id: string, reason: string, tonu_amount: number | null) =>
  api.post<Load>(`/operator/loads/${id}/cancel`, { reason, tonu_amount }).then((r) => r.data);
export const reopenLoad = (id: string) => api.post<Load>(`/operator/loads/${id}/reopen`, {}).then((r) => r.data);
export const setLoadStatus = (id: string, status: string) =>
  api.post<Load>(`/operator/loads/${id}/status`, { status }).then((r) => r.data);
export const setLoadStops = (id: string, stops: LoadStopInput[]) =>
  api.put<Load>(`/operator/loads/${id}/stops`, { stops }).then((r) => r.data);
export const setStopTimes = (id: string, stopId: string, body: { arrived_at?: string | null; departed_at?: string | null }) =>
  api.patch<Load>(`/operator/loads/${id}/stops/${stopId}`, body).then((r) => r.data);
export const setLoadCharges = (id: string, body: LoadChargesInput) =>
  api.put<Load>(`/operator/loads/${id}/charges`, body).then((r) => r.data);

/* Brokers (api/src/routes/brokers_api.py). */
export const getBrokers = () => api.get<BrokerList>('/operator/brokers').then((r) => r.data);
export const getBroker = (id: string) => api.get<BrokerDetail>(`/operator/brokers/${id}`).then((r) => r.data);
export const createBroker = (body: BrokerInput) => api.post<Broker>('/operator/brokers', body).then((r) => r.data);
export const editBroker = (id: string, body: BrokerPatch) =>
  api.patch<Broker>(`/operator/brokers/${id}`, body).then((r) => r.data);
export const deleteBroker = (id: string) =>
  api.delete<{ deleted: boolean; id: string }>(`/operator/brokers/${id}`).then((r) => r.data);
/** Run the FMCSA check again and keep the answer on the broker. */
export const checkBroker = (id: string) => api.post<Broker>(`/operator/brokers/${id}/check`, {}).then((r) => r.data);

/* Invoices (api/src/routes/invoices_api.py). */
export const getInvoices = () => api.get<InvoiceList>('/operator/invoices').then((r) => r.data);
export const getInvoice = (id: string) => api.get<InvoiceDetail>(`/operator/invoices/${id}`).then((r) => r.data);
export const createInvoice = (loadId: string) =>
  api.post<Invoice>(`/operator/loads/${loadId}/invoice`, {}).then((r) => r.data);
export const refillInvoice = (id: string) =>
  api.patch<Invoice>(`/operator/invoices/${id}`, { from_load: true }).then((r) => r.data);
export interface InvoiceSendInput {
  to?: string | null; subject?: string | null; message?: string | null;
  document_ids: string[]; factoring?: boolean; factoring_fee_pct?: number | null;
}
export const sendInvoice = (id: string, body: InvoiceSendInput) =>
  api.post<Invoice>(`/operator/invoices/${id}/send`, body).then((r) => r.data);
export interface InvoiceMarkInput {
  status: Exclude<InvoiceStatus, 'draft'>; paid_amount?: number | null; paid_at?: string | null;
  reason?: string | null; factoring_fee_pct?: number | null;
}
export const markInvoice = (id: string, body: InvoiceMarkInput) =>
  api.post<Invoice>(`/operator/invoices/${id}/mark`, body).then((r) => r.data);
/** One tap: the invoice and its packet papers go to the factoring company at the usual fee. */
export const factorInvoice = (id: string) =>
  api.post<Invoice & { sent: { to: string; subject: string; documents: string[] } }>(`/operator/invoices/${id}/factor`, {}).then((r) => r.data);
export const getInvoiceFollowups = () =>
  api.get<{ followups: InvoiceFollowup[] }>('/operator/invoice-followups').then((r) => (Array.isArray(r.data?.followups) ? r.data.followups : []));
export const sendInvoiceFollowup = (id: string, body: { to?: string; subject?: string; body?: string }) =>
  api.post<InvoiceFollowup>(`/operator/invoice-followups/${id}/send`, body).then((r) => r.data);
export const skipInvoiceFollowup = (id: string) =>
  api.post<InvoiceFollowup>(`/operator/invoice-followups/${id}/skip`, {}).then((r) => r.data);

export const createLoad = (body: {
  pickup_location: string;
  delivery_location: string;
  rate?: number;
  commodity?: string;
  broker_name?: string;
  broker_email?: string;
  driver_id?: string;
  load_number?: string;
  pickup_time?: string;
  delivery_time?: string;
  weight_lbs?: number;
  equipment_type?: string;
  miles?: number;
  pickup_number?: string;
  delivery_number?: string;
  temperature_f?: number;
  driver_instructions?: string;
  special_requirements?: string;
}) => api.post<Load>('/operator/loads', body).then((r) => r.data);

export const assignLoad = (loadId: string, driverId: string | null) =>
  api.patch(`/operator/loads/${loadId}/assign`, { driver_id: driverId }).then((r) => r.data);

// Drivers
export const getDrivers = (includeArchived = false) =>
  api.get<Driver[]>('/operator/drivers', { params: includeArchived ? { include_archived: true } : undefined }).then((r) => r.data);

export const inviteDriver = (driverId: string) =>
  api.post(`/operator/drivers/${driverId}/invite`).then((r) => r.data);

// Trucks
export const getTrucks = (includeArchived = false) =>
  api.get<Truck[]>('/operator/trucks', { params: includeArchived ? { include_archived: true } : undefined }).then((r) => r.data);

// Approvals
export const getApprovals = () => api.get<ApprovalItem[]>('/operator/approvals').then((r) => r.data);

export const approveItem = (id: string) =>
  api.post(`/operator/approvals/${id}/approve`, { operator_id: 'operator' }).then((r) => r.data);

export const rejectItem = (id: string) =>
  api.post(`/operator/approvals/${id}/reject`, { operator_id: 'operator' }).then((r) => r.data);

export interface FraudVerdictResult { status: string; approval_id: string; closed: boolean; blocked_domain: string | null }
export const fraudVerdict = (id: string, verdict: 'safe' | 'fraud') =>
  api.post<FraudVerdictResult>(`/operator/approvals/${id}/fraud`, { verdict, operator_id: 'operator' }).then((r) => r.data);

export const counterOffer = (id: string, rate: number) =>
  api.post(`/operator/approvals/${id}/counter`, { counter_rate: rate, operator_id: 'operator' }).then((r) => r.data);

export const editDraft = (id: string, editedReply: string) =>
  api.post(`/operator/approvals/${id}/edit`, { edited_reply: editedReply, operator_id: 'operator' }).then((r) => r.data);

// Activity feed
export interface ActivityItem {
  id: number;
  actor: string;
  action: string;
  entity_type: string;
  entity_id: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export const getActivity = (limit = 20) =>
  api.get<ActivityItem[]>('/operator/activity', { params: { limit } }).then((r) => r.data);

// Push token registration
export const registerPushToken = (token: string, platform: 'ios' | 'android' | 'web') =>
  api.post('/operator/push-token', { token, platform }).then((r) => r.data);

// Inbox
export const getInbox = () => api.get<InboxThread[]>('/operator/inbox').then((r) => r.data);

export const getThreadDetail = (threadId: string) =>
  api.get<{
    id: string;
    broker_email: string;
    subject: string;
    intent: string;
    status: string;
    confidence: number | null;
    created_at: string | null;
    messages: { id: string; direction: string; from_addr: string; body_text: string; sent_at: string | null }[];
    draft_reply: string | null;
    action_summary: string | null;
  }>(`/operator/inbox/${threadId}`).then((r) => r.data);

// Office staff pay — read-only here; stubs are built on the web dashboard.
// Other people's pay is owner/accountant-only (server enforces READ_POLICY).
export const getStaffPayMembers = () =>
  api.get<StaffPayMember[]>('/operator/staff-pay/profiles').then((r) => r.data);
export const getStaffPayStubs = () =>
  api.get<StaffPayStub[]>('/operator/staff-pay/stubs').then((r) => r.data);
export const getMyStaffPayStubs = () =>
  api.get<{ stubs: StaffPayStub[]; ytd_paid: number }>('/operator/staff-pay/me').then((r) => r.data);

// Settlements
export const getSettlements = () => api.get<Settlement[]>('/operator/settlements').then((r) => r.data);

// AI Load Search
export interface LoadSearchResult {
  cache_id: string;
  source: string;
  external_load_id: string | null;
  origin: string;
  destination: string;
  pickup_date: string | null;
  delivery_date: string | null;
  rate: number | null;
  rate_per_mile: number | null;
  miles: number | null;
  weight_lbs: number | null;
  equipment_type: string | null;
  commodity: string | null;
  broker_name: string | null;
  broker_email: string | null;
  broker_phone: string | null;
  broker_mc: string | null;
  special_instructions: string | null;
  deadhead_miles: number | null;
  ai_score: number | null;
  ai_verdict: string | null;
  market_rate_avg: number | null;
  driver_count: number | null;
  status: string;
}

export interface AISearchResponse {
  query: string | null;
  parsed_params: { origin: string | null; destination: string | null; equipment: string | null; min_rpm: number | null };
  total: number;
  sources: string[];
  results: LoadSearchResult[];
}

// load_search_api's router has no prefix of its own; main.py mounts it at /operator.
export const aiSearchLoads = (body: {
  query?: string;
  origin_city?: string;
  origin_state?: string;
  origin_radius?: number;
  destination_city?: string;
  destination_state?: string;
  destination_radius?: number;
  equipment_type?: string;
  pickup_date_start?: string;
  pickup_date_end?: string;
  min_rate?: number;
  min_rpm?: number;
  max_deadhead_miles?: number;
  max_results?: number;
}) => api.post<AISearchResponse>('/operator/loads/search', body).then((r) => r.data);

export const getCachedResults = (status?: string) =>
  api.get<LoadSearchResult[]>('/operator/loads/search/results', { params: status ? { status } : undefined }).then((r) => r.data);

export const bidOnLoad = (cacheId: string, bidRate?: number, sendImmediately?: boolean) =>
  api.post('/operator/loads/search/bid', {
    cache_id: cacheId,
    bid_rate: bidRate || null,
    send_immediately: sendImmediately || false,
  }).then((r) => r.data);

// Subscription / billing
export const getSubscription = () =>
  api.get<Subscription>('/operator/subscription').then((r) => r.data);

export const startCheckout = (interval: 'monthly' | 'yearly' = 'monthly', tier?: string) =>
  api
    .post<{ url: string; session_id: string }>('/operator/subscription/checkout', {
      interval,
      ...(tier ? { tier } : {}),
    })
    .then((r) => r.data);

export const getPlans = () =>
  api.get<{ plans: Plan[]; billing_enabled: boolean }>('/billing/plans').then((r) => r.data);

// Carrier
export const getCarrier = () => api.get<CarrierProfile>('/operator/carrier').then((r) => r.data);

export const updateCarrier = (body: {
  name?: string; mc_number?: string; dot_number?: string;
  contact_email?: string; contact_phone?: string; email_address?: string; address?: string;
}) => api.put('/operator/carrier', body).then((r) => r.data);

// Load documents
export const getLoadDocuments = (loadId: string) =>
  api.get<{ id: string; file_name: string; content_type: string; file_size_bytes: number; created_at: string; url: string }[]>(
    `/operator/loads/${loadId}/documents`
  ).then((r) => r.data);

export const uploadLoadDocument = async (loadId: string, uri: string, fileName: string, mimeType: string) => {
  const formData = new FormData();
  formData.append('file', { uri, name: fileName, type: mimeType } as unknown as Blob);
  return api.post(`/operator/loads/${loadId}/documents`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }).then((r) => r.data);
};

export const deleteLoadDocument = (loadId: string, docId: string) =>
  api.delete(`/operator/loads/${loadId}/documents/${docId}`).then((r) => r.data);

// Settlement suggest (auto-build from loads)
export const suggestSettlement = (driverId: string, periodStart: string, periodEnd: string) =>
  api.get('/operator/settlements/suggest', { params: { driver_id: driverId, period_start: periodStart, period_end: periodEnd } }).then((r) => r.data);

// Create settlement
export const createSettlement = (body: {
  driver_id?: string;
  driver_name: string;
  driver_phone?: string;
  truck_unit?: string;
  carrier_name?: string;
  period_start: string;
  period_end: string;
  loads: unknown[];
  deductions: unknown[];
  gross_pay: number;
  net_pay: number;
  status?: string;
  notes?: string;
}) => api.post('/operator/settlements', body).then((r) => r.data);

// Get single settlement
export const getSettlement = (id: string) =>
  api.get<Settlement>(`/operator/settlements/${id}`).then((r) => r.data);

// ── Recurring settlement deductions ─────────────────────────────────────────
// The carrier's real fixed weekly charges. Settlements read these instead of
// generating figures, so this is the only place the amounts can be set.
export interface RecurringDeduction {
  id: string;
  driver_id: string | null;
  label: string;
  amount: number;
  active: boolean;
  scope: 'carrier' | 'driver';
}

export const getRecurringDeductions = (driverId?: string) =>
  api
    .get<RecurringDeduction[]>('/operator/recurring-deductions', {
      params: driverId ? { driver_id: driverId } : undefined,
    })
    .then((r) => r.data);

export const createRecurringDeduction = (body: {
  label: string;
  amount: number;
  driver_id?: string | null;
  active?: boolean;
}) => api.post<RecurringDeduction>('/operator/recurring-deductions', body).then((r) => r.data);

export const updateRecurringDeduction = (
  id: string,
  body: { label?: string; amount?: number; active?: boolean },
) => api.patch<RecurringDeduction>(`/operator/recurring-deductions/${id}`, body).then((r) => r.data);

export const deleteRecurringDeduction = (id: string) =>
  api.delete(`/operator/recurring-deductions/${id}`).then((r) => r.data);

// ── Hours of Service ────────────────────────────────────────────────────────
// Clocks come from a connected ELD or not at all. `source: 'none'` carries a
// reason; nothing here estimates hours, because HOS is a federal record and a
// driver dispatched on a guessed clock is the one who gets the violation.
export interface FleetHos {
  driver_id: string;
  driver_name: string;
  status: string;
  source: 'eld' | 'none';
  duty_status: string | null;
  drive_remaining_min: number | null;
  shift_remaining_min: number | null;
  cycle_remaining_min: number | null;
  updated_at: string | null;
  reason: string | null;
  severity: 'ok' | 'warning' | 'critical' | 'violation' | 'unknown';
  can_drive: boolean | null;
  limits: { drive_min: number; shift_min: number; break_min: number };
}

/** Worst-first: whoever is closest to running out sorts to the top. */
export const getFleetHos = () =>
  api.get<FleetHos[]>('/operator/hos').then((r) => r.data);


// ── Fleet management: add, edit, remove and restore (soft remove; history keeps the record) ──

/** The server's own sentence for a refused change (FastAPI `detail`), or a plain fallback. */
export function apiError(e: unknown, fallback: string): string {
  const d = (e as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  if (typeof d === 'string' && d) return d;
  if (Array.isArray(d) && d[0] && typeof d[0].msg === 'string') return d[0].msg;
  return fallback;
}

export interface DriverInput {
  full_name: string; phone: string; email: string | null; cdl_number: string | null; cdl_state: string | null
  cdl_expiry: string | null; medical_card_expiry: string | null; preferred_language: 'en' | 'es'
  commission_rate: number | null; notes: string | null
}
export const createDriver = (body: DriverInput & { send_invite?: boolean }) =>
  api.post<Driver & { invite: 'not_sent' | 'sent' | 'failed' }>('/operator/drivers', body).then((r) => r.data);
export const updateDriver = (id: string, body: Partial<DriverInput>) =>
  api.patch<Driver>(`/operator/drivers/${id}`, body).then((r) => r.data);
export const removeDriver = (id: string) => api.delete<Driver>(`/operator/drivers/${id}`).then((r) => r.data);
export const restoreDriver = (id: string) => api.post<Driver>(`/operator/drivers/${id}/restore`, {}).then((r) => r.data);

export interface TruckInput {
  unit_number: string; vin: string | null; plate: string | null; plate_state: string | null; year: number | null
  make: string | null; model: string | null; current_driver_id: string | null; registration_expiry: string | null
  inspection_due: string | null; notes: string | null
}
export const createTruck = (body: TruckInput) => api.post<Truck>('/operator/trucks', body).then((r) => r.data);
export const updateTruck = (id: string, body: Partial<TruckInput>) => api.patch<Truck>(`/operator/trucks/${id}`, body).then((r) => r.data);
export const removeTruck = (id: string) => api.delete<Truck>(`/operator/trucks/${id}`).then((r) => r.data);
export const restoreTruck = (id: string) => api.post<Truck>(`/operator/trucks/${id}/restore`, {}).then((r) => r.data);

export type EquipmentType = 'dry_van' | 'reefer' | 'flatbed' | 'step_deck' | 'other';
export interface Trailer {
  id: string; unit_number: string; trailer_type: EquipmentType | null; length_ft: number | null; vin: string | null
  plate: string | null; plate_state: string | null; year: number | null; make: string | null
  registration_expiry: string | null; inspection_due: string | null; current_truck_id: string | null
  current_truck_unit: string | null; notes: string | null; archived_at: string | null
}
export interface TrailerInput {
  unit_number: string; trailer_type: EquipmentType | null; length_ft: number | null; vin: string | null; plate: string | null
  plate_state: string | null; year: number | null; make: string | null; registration_expiry: string | null
  inspection_due: string | null; current_truck_id: string | null; notes: string | null
}
export const getTrailers = (includeArchived = false) =>
  api.get<Trailer[]>('/operator/trailers', { params: includeArchived ? { include_archived: true } : undefined }).then((r) => r.data);
export const createTrailer = (body: TrailerInput) => api.post<Trailer>('/operator/trailers', body).then((r) => r.data);
export const updateTrailer = (id: string, body: Partial<TrailerInput>) => api.patch<Trailer>(`/operator/trailers/${id}`, body).then((r) => r.data);
export const removeTrailer = (id: string) => api.delete<Trailer>(`/operator/trailers/${id}`).then((r) => r.data);
export const restoreTrailer = (id: string) => api.post<Trailer>(`/operator/trailers/${id}/restore`, {}).then((r) => r.data);

// ── Office team (owner manages; everyone can view) ──
export type StaffRole = 'owner' | 'dispatcher' | 'driver_manager' | 'accountant' | 'read_only';
export interface TeamMember { user_id: string; full_name: string; email: string; phone: string | null; role: StaffRole; is_active: boolean; last_login_at: string | null; is_you: boolean }
export interface TeamInvite { id: string; email: string; full_name: string; role: StaffRole; created_at: string | null; expires_at: string; expired: boolean }
export interface TeamResponse { members: TeamMember[]; invites: TeamInvite[]; my_role: StaffRole | null }
export const getTeam = () => api.get<TeamResponse>('/operator/team').then((r) => r.data);
export const inviteTeamMember = (body: { email: string; full_name: string; role: StaffRole }) =>
  api.post<TeamInvite & { email_sent: boolean; invite_url: string }>('/operator/team/invites', body).then((r) => r.data);
export const resendTeamInvite = (id: string) => api.post<TeamInvite & { email_sent: boolean; invite_url: string }>(`/operator/team/invites/${id}/resend`, {}).then((r) => r.data);
export const revokeTeamInvite = (id: string) => api.delete(`/operator/team/invites/${id}`).then((r) => r.data);
export const changeTeamRole = (userId: string, role: StaffRole) =>
  api.patch(`/operator/team/members/${userId}`, { role }).then((r) => r.data);
export const removeTeamMember = (userId: string) => api.delete(`/operator/team/members/${userId}`).then((r) => r.data);

// ── Owner tools (api/src/routes/owner_api.py) ───────────────────────────────
// Profit and truck costs are for the owner and accountant; the service log and
// renewals are for the whole office. The server checks every role.
const ownerParams = (q: Record<string, string | undefined>) => {
  const out: Record<string, string> = {};
  Object.entries(q).forEach(([k, v]) => { if (v) out[k] = v; });
  return Object.keys(out).length ? out : undefined;
};
export const getProfit = (q: { start?: string; end?: string } = {}) =>
  api.get<ProfitReport>('/operator/profit', { params: ownerParams(q) }).then((r) => r.data);
export const getTruckCosts = (q: { start?: string; end?: string; truck_id?: string } = {}) =>
  api.get<TruckCostList>('/operator/truck-costs', { params: ownerParams(q) }).then((r) => r.data);
export const createTruckCost = (body: TruckCostInput) =>
  api.post<TruckCost>('/operator/truck-costs', body).then((r) => r.data);
export const editTruckCost = (id: string, body: Partial<TruckCostInput>) =>
  api.patch<TruckCost>(`/operator/truck-costs/${id}`, body).then((r) => r.data);
export const deleteTruckCost = (id: string) =>
  api.delete(`/operator/truck-costs/${id}`).then((r) => r.data);
export const getServiceLog = (q: { truck_id?: string; trailer_id?: string } = {}) =>
  api.get<{ records: ServiceRecord[] }>('/operator/maintenance', { params: ownerParams(q) }).then((r) => r.data);
export const createService = (body: ServiceInput) =>
  api.post<ServiceRecord>('/operator/maintenance', body).then((r) => r.data);
export const editService = (id: string, body: Partial<ServiceInput>) =>
  api.patch<ServiceRecord>(`/operator/maintenance/${id}`, body).then((r) => r.data);
export const deleteService = (id: string) =>
  api.delete(`/operator/maintenance/${id}`).then((r) => r.data);
export const getRenewals = () => api.get<RenewalList>('/operator/renewals').then((r) => r.data);
export const setInsuranceExpiry = (insurance_expiry: string | null) =>
  api.patch<{ insurance_expiry: string | null }>('/operator/carrier/insurance', { insurance_expiry }).then((r) => r.data);

// Rate confirmations read from broker PDFs (batch 2).
export const acceptRateCon = (id: string, differencesSeen: boolean) =>
  api.post<{ status: string; load_id: string; load_created: boolean }>(
    `/operator/rate-cons/${id}/accept`, { differences_seen: differencesSeen },
  ).then((r) => r.data);

export const voidRateCon = (id: string) =>
  api.post<{ status: string }>(`/operator/rate-cons/${id}/void`, {}).then((r) => r.data);

export const getRateCon = (id: string) =>
  api.get<{ id: string; file_url: string | null }>(`/operator/rate-cons/${id}`).then((r) => r.data);
