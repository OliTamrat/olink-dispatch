export interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  carrier_id: string;
  user_id: string;
  role: string;
}

export interface UserProfile {
  user_id: string;
  email: string;
  full_name: string;
  carrier_id: string;
  carrier_name: string | null;
  last_login_at: string | null;
  /** owner | dispatcher | driver_manager | accountant | read_only */
  role?: string | null;
}

export interface CarrierProfile {
  id: string;
  name: string;
  mc_number: string | null;
  dot_number: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  email_address: string | null;
  address: string | null;
  email_provider: string | null;
  gmail_connected: boolean;
  subscription_tier: string | null;
  /** The carrier's own logo (a signed link) and colour; null means Dispatch's defaults. */
  logo_url?: string | null;
  brand_color?: string | null;
}

export interface Plan {
  id: string;
  name: string;
  monthly_price: number;
  yearly_price: number;
  truck_range: string;
  blurb: string;
  features: string[];
}

export interface Subscription {
  tier: string;
  status: string;                    // active | past_due | canceled
  interval: string;                  // monthly | yearly
  current_period_end: string | null;
  days_remaining: number | null;
  enforced: boolean;
  needs_renewal: boolean;
  plan: Plan | null;
  billing_enabled: boolean;
}

export interface Stats {
  threads: { total: number; auto_replied: number; pending: number };
  approvals: { pending: number };
  drivers: { total: number; available: number; on_load: number; with_gps: number };
  trucks: { total: number };
  loads: { active: number; delivered: number; revenue: number };
}

export interface Load {
  id: string;
  load_number: string | null;
  status: string;
  broker_name: string | null;
  broker_email: string | null;
  pickup_location: string;
  pickup_time: string | null;
  delivery_location: string;
  delivery_time: string | null;
  rate: number | null;
  commodity: string | null;
  weight_lbs: number | null;
  equipment_type: string | null;
  miles: number | null;
  pickup_number: string | null;
  delivery_number: string | null;
  temperature_f: number | null;
  driver_name: string | null;
  driver_id: string | null;
  driver_instructions: string | null;
  special_requirements: string | null;
  created_at: string;
  /** Only on the single-load fetch and the change routes. */
  stops?: LoadStop[];
  charges?: LoadCharges;
  cancelled_at?: string | null;
  cancel_reason?: string | null;
  /** The live (not void) invoice, on the single-load fetch only. */
  invoice?: InvoiceBrief | null;
  /** The saved broker behind the load, on the single-load fetch only. */
  broker?: LoadBroker | null;
}

export type StopKind = 'pickup' | 'delivery';

export interface LoadStop {
  /** "derived-0" / "derived-1" for a load whose stops were never written down. */
  id: string;
  seq: number;
  kind: StopKind;
  location: string;
  /** Wall-clock appointment as typed. */
  appt_start: string | null;
  appt_end: string | null;
  reference: string | null;
  contact_phone: string | null;
  notes: string | null;
  /** UTC moments, written without an offset. */
  arrived_at: string | null;
  departed_at: string | null;
  derived: boolean;
}

export type LumperPayer = 'driver' | 'carrier' | 'broker' | 'shipper';

export interface LoadCharges {
  linehaul: number | null;
  detention: {
    rate: number | null;
    free_hours: number;
    free_hours_default: boolean;
    billable_hours: number;
    computed_amount: number | null;
    amount: number | null;
    typed_in: boolean;
    per_stop: { stop_id: string; seq: number; hours_on_site: number; billable_hours: number }[];
  };
  lumper_amount: number | null;
  lumper_paid_by: LumperPayer | null;
  lumper_billable: number;
  tonu_amount: number | null;
  total_billable: number;
}

export interface Driver {
  id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  status: string | null;
  eld_provider: string | null;
  eld_driver_id: string | null;
  preferred_language: string | null;
  cdl_number: string | null;
  cdl_state: string | null;
  cdl_expiry: string | null;
  lat: number | null;
  lng: number | null;
  load_status: string | null;
  last_ping: string | null;
  commission_rate?: number | null;
  medical_card_expiry?: string | null;
  notes?: string | null;
  archived_at?: string | null;
  has_app_account?: boolean;
}

export interface Truck {
  id: string;
  unit_number: string | null;
  year: number | null;
  make: string | null;
  model: string | null;
  vin: string | null;
  plate: string | null;
  plate_state: string | null;
  trailer_tag: string | null;
  trailer_type: string | null;
  gross_weight_lbs: number | null;
  eld_provider: string | null;
  current_driver_name: string | null;
  current_driver_id: string | null;
  registration_expiry?: string | null;
  inspection_due?: string | null;
  notes?: string | null;
  archived_at?: string | null;
}

export interface ApprovalItem {
  id: string;
  thread_id: string;
  broker_email: string;
  subject: string;
  intent: string;
  draft_reply: string;
  action_summary: string | null;
  context: Record<string, unknown> | null;
  created_at: string;
}

export interface InboxThread {
  id: string;
  broker_email: string;
  subject: string;
  status: string;
  intent: string;
  confidence: number | null;
  created_at: string | null;
}

export interface Settlement {
  id: string;
  carrier_id: string;
  driver_id: string | null;
  driver_name: string;
  driver_phone: string | null;
  driver_tax_id_masked?: string | null; // "SSN xxx-xx-1234"
  truck_unit: string | null;
  carrier_name: string | null;
  period_start: string | null;
  period_end: string | null;
  loads: unknown[];
  deductions: unknown[];
  gross_pay: number;
  net_pay: number;
  status: string;
  notes: string | null;
  created_at: string | null;
  updated_at: string | null;
}

// ── Office staff pay (records only — Olink doesn't withhold tax or move money) ─

export interface StaffPayLine {
  kind: 'salary' | 'hourly' | 'commission' | 'bonus' | 'reimbursement' | 'deduction';
  label: string;
  quantity: number | null;   // hours (hourly) or load total (commission)
  rate: number | null;       // $/hr (hourly) or percent (commission)
  amount: number;
  load_ids?: string[];
}

export interface StaffPayStub {
  id: string;
  user_id: string | null;
  employee_name: string;
  employee_email: string | null;
  position: string | null;          // role at the time, e.g. "Dispatcher"
  tax_id_masked: string | null;     // "SSN xxx-xx-1234" — only the last four are ever stored
  worker_type: '1099' | 'w2';
  period_start: string;
  period_end: string;
  lines: StaffPayLine[];
  gross_pay: number;
  deductions_total: number;
  net_pay: number;
  status: 'draft' | 'finalized' | 'paid';
  paid_at: string | null;
  notes: string | null;
  created_at: string | null;
}

export interface StaffPayMember {
  user_id: string;
  full_name: string;
  email: string;
  role: string;
  ytd_paid: number;
}

/* Invoices (api/src/routes/invoices_api.py) */
export type InvoiceStatus = 'draft' | 'submitted' | 'factored' | 'paid' | 'disputed' | 'void';

export interface InvoiceBrief {
  id: string;
  invoice_number: string;
  status: InvoiceStatus;
  total: number | null;
  due_at: string | null;
  overdue_days: number;
  paid_at: string | null;
}

export interface Invoice {
  id: string;
  invoice_number: string;
  status: InvoiceStatus;
  load_id: string;
  load_number: string | null;
  route: string | null;
  bill_to_name: string | null;
  bill_to_email: string | null;
  reference: string | null;
  lines: { label: string; amount: number; detail: string | null }[];
  total: number;
  factoring_company: string | null;
  factoring_fee_pct: number | null;
  factoring_fee: number | null;
  net_amount: number | null;
  terms_days: number | null;
  created_at: string | null;
  submitted_at: string | null;
  sent_to: string | null;
  due_at: string | null;
  overdue_days: number;
  paid_at: string | null;
  paid_amount: number | null;
  short_paid: number | null;
  disputed_reason: string | null;
  void_reason: string | null;
  notes: string | null;
  editable: boolean;
  next: InvoiceStatus[];
}

export type InvoiceDocKind = 'ratecon' | 'bol' | 'pod' | 'lumper' | 'scale' | 'detention' | 'damage' | 'other';

export interface InvoiceDetail extends Invoice {
  documents: { id: string; file_name: string; size: number | null; kind?: InvoiceDocKind; in_packet?: boolean }[];
  /** A proof of delivery is among the load's papers. */
  pod_on_file?: boolean;
  /** Olink drafted it when the POD came in. */
  auto_drafted?: boolean;
  factoring_ready: boolean;
  factoring_company_default: string | null;
  factoring_email_default: string | null;
  factoring_fee_pct_default: number | null;
  mailbox_connected: boolean;
}

/** A polite payment reminder drafted for an invoice past due. Nothing goes out until someone sends it. */
export interface InvoiceFollowup {
  id: string;
  invoice_id: string;
  invoice_number: string;
  load_id: string;
  load_number: string | null;
  bill_to_name: string | null;
  total: number | null;
  due_at: string | null;
  overdue_days: number;
  step: 1 | 2 | 3;
  status: 'pending' | 'sent' | 'skipped';
  to: string | null;
  subject: string;
  body: string;
  created_at: string | null;
}

export interface InvoiceList {
  invoices: Invoice[];
  totals: Record<'draft' | 'open' | 'overdue' | 'factored' | 'disputed' | 'paid_30d', number>;
  counts: Record<'draft' | 'open' | 'overdue' | 'factored' | 'disputed' | 'paid_30d', number>;
}

/* Brokers (api/src/routes/brokers_api.py). */
export type FmcsaStatus = 'ok' | 'warning' | 'bad' | 'not_found' | 'error' | 'not_configured';
export type BrokerVerification = 'pending' | 'verified' | 'blocked';

export interface BrokerFmcsa {
  status: FmcsaStatus;
  reasons: string[];
  searched: string | null;
  legal_name: string | null;
  dot_number: string | null;
  mc_number: string | null;
  allowed_to_operate: boolean | null;
  /** A active, I inactive, N none. */
  broker_authority: string | null;
  bond_on_file: boolean | null;
  city: string | null;
  state: string | null;
  checked_at: string | null;
}

export interface BrokerStats {
  loads: number;
  open_loads: number;
  revenue: number;
  last_load_at: string | null;
  paid_invoices: number;
  /** Paid invoices only; null until one is paid. */
  avg_days_to_pay: number | null;
  owed: number;
  overdue: number;
}

export interface Broker {
  id: string;
  company_name: string;
  mc_number: string | null;
  dot_number: string | null;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  billing_email: string | null;
  billing_address: string | null;
  payment_terms: number | null;
  domains: string[];
  is_preferred: boolean;
  is_blocked: boolean;
  block_reason: string | null;
  verification_status: BrokerVerification;
  verified_at: string | null;
  notes: string | null;
  fmcsa: BrokerFmcsa | null;
  stats: BrokerStats;
  load_ids?: string[];
}

export interface BrokerDetail extends Broker {
  loads: {
    id: string; load_number: string | null; status: string; rate: number | null;
    pickup_location: string | null; delivery_location: string | null; created_at: string | null;
    invoice_status: string | null; invoice_number: string | null;
  }[];
}

/** A broker seen on loads that isn't saved yet. */
export interface UnsavedBroker {
  key: string;
  company_name: string | null;
  email: string | null;
  load_ids: string[];
  loads: number;
  open_loads: number;
  revenue: number;
  last_load_at: string | null;
}

export interface BrokerList {
  brokers: Broker[];
  unsaved: UnsavedBroker[];
  fmcsa_ready: boolean;
}

export interface BrokerInput {
  company_name: string;
  mc_number?: string | null;
  dot_number?: string | null;
  contact_name?: string | null;
  email?: string | null;
  phone?: string | null;
  billing_email?: string | null;
  billing_address?: string | null;
  payment_terms?: number | null;
  domains?: string[];
  is_preferred?: boolean;
  notes?: string | null;
  check_fmcsa?: boolean;
}

export type BrokerPatch = Partial<Omit<BrokerInput, 'check_fmcsa'>> & {
  verification_status?: BrokerVerification;
  block_reason?: string | null;
};

export interface LoadBroker {
  id: string;
  company_name: string;
  mc_number: string | null;
  payment_terms: number | null;
  verification_status: BrokerVerification;
  is_blocked: boolean;
  block_reason: string | null;
  is_preferred: boolean;
  fmcsa_status: FmcsaStatus | null;
  fmcsa_checked_at: string | null;
  fmcsa_reasons: string[];
}


// ── Owner tools (api/src/routes/owner_api.py) ────────────────────────────────
export type TruckCostCategory =
  | 'truck_payment' | 'insurance' | 'repair' | 'tires' | 'tolls' | 'permits' | 'parking' | 'registration' | 'other'
  | 'maintenance';  // only in the profit report: service log costs
export type CostRepeats = 'once' | 'weekly' | 'monthly';

export interface ProfitTotals {
  loads: number;
  miles: number;
  revenue: number;
  driver_pay: number;
  deductions: number;
  factoring: number;
  load_costs: number;
  truck_costs: number;
  /** Fleet-card fuel, shown for reference: drivers pay it back on their statements. */
  fuel: number;
  profit: number;
  profit_per_mile: number | null;
}

export interface ProfitTruckRow extends ProfitTotals {
  truck_id: string | null;
  truck_unit: string | null;
}

export interface ProfitLoadRow {
  id: string;
  load_number: string | null;
  pickup_location: string | null;
  delivery_location: string | null;
  pickup_time: string | null;
  status: string;
  truck_id: string | null;
  truck_unit: string | null;
  driver_id: string | null;
  driver_name: string | null;
  miles: number | null;
  fee_rate: number | null;
  revenue: number;
  driver_pay: number;
  deductions: number;
  factoring: number;
  load_costs: number;
  profit: number;
  profit_per_mile: number | null;
}

export type ProfitWarning =
  | { code: 'no_fee_rate'; drivers: string[] }
  | { code: 'no_miles'; count: number }
  | { code: 'no_truck'; count: number };

export interface ProfitReport {
  period: { start: string; end: string };
  totals: ProfitTotals;
  by_truck: ProfitTruckRow[];
  loads: ProfitLoadRow[];
  costs_by_category: { category: TruckCostCategory; amount: number }[];
  warnings: ProfitWarning[];
}

export interface TruckCost {
  id: string;
  category: TruckCostCategory;
  label: string | null;
  amount: number;
  repeats: CostRepeats;
  starts_on: string;
  ends_on: string | null;
  truck_id: string | null;
  truck_unit: string | null;
  load_id: string | null;
  load_number: string | null;
  vendor: string | null;
  notes: string | null;
  created_at: string | null;
  /** With a start and end date: the part of this cost inside them. */
  in_period?: number;
}

export interface TruckCostList { costs: TruckCost[]; total: number }

export interface TruckCostInput {
  category: TruckCostCategory;
  amount: number;
  starts_on: string;
  repeats?: CostRepeats;
  ends_on?: string | null;
  truck_id?: string | null;
  load_id?: string | null;
  label?: string | null;
  vendor?: string | null;
  notes?: string | null;
}

export type ServiceKind = 'oil_change' | 'pm_service' | 'tires' | 'brakes' | 'inspection' | 'repair' | 'other';

export interface ServiceRecord {
  id: string;
  service: ServiceKind;
  label: string | null;
  performed_on: string;
  truck_id: string | null;
  truck_unit: string | null;
  trailer_id: string | null;
  trailer_unit: string | null;
  odometer_miles: number | null;
  cost: number | null;
  vendor: string | null;
  notes: string | null;
  next_due_on: string | null;
  next_due_miles: number | null;
  created_at: string | null;
}

export interface ServiceInput {
  service: ServiceKind;
  performed_on: string;
  truck_id?: string | null;
  trailer_id?: string | null;
  label?: string | null;
  odometer_miles?: number | null;
  cost?: number | null;
  vendor?: string | null;
  notes?: string | null;
  next_due_on?: string | null;
  next_due_miles?: number | null;
}

export type RenewalKind =
  | 'cdl' | 'medical_card' | 'registration_truck' | 'registration_trailer'
  | 'inspection_truck' | 'inspection_trailer' | 'insurance' | 'maintenance';
export type RenewalState = 'overdue' | 'soon' | 'missing' | 'later';

export interface RenewalItem {
  key: string;
  kind: RenewalKind;
  subject_type: 'driver' | 'truck' | 'trailer' | 'carrier';
  subject_id: string;
  subject: string;
  service: ServiceKind | null;
  record_id: string | null;
  due_on: string | null;
  days_left: number | null;
  state: RenewalState;
}

export interface RenewalList {
  today: string;
  insurance_expiry: string | null;
  counts: Record<RenewalState, number>;
  items: RenewalItem[];
}
