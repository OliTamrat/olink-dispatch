'use client'

const BASE = '/api/proxy'

function token() {
  if (typeof window === 'undefined') return ''
  return localStorage.getItem('olink_token') ?? ''
}

/** A sentence a person can act on, from FastAPI's `detail` (string or validation list). */
function errorText(err: unknown, status: number): string {
  const d = (err as { detail?: unknown }).detail
  if (typeof d === 'string' && d) return d
  if (Array.isArray(d) && d[0] && typeof d[0].msg === 'string') return d[0].msg
  if (status >= 500) return `Something went wrong on our side (error ${status}). Please try again in a minute.`
  return `Request failed (error ${status}).`
}

async function req<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const isFormData = opts.body instanceof FormData
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: {
      'Authorization': `Bearer ${token()}`,
      // Don't set Content-Type for FormData — browser sets it with multipart boundary
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...(opts.headers ?? {}),
    },
  })
  if (res.status === 401) {
    localStorage.removeItem('olink_token')
    window.location.href = '/login'
    throw new Error('Unauthorized')
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(errorText(err, res.status))
  }
  if (res.status === 204) return undefined as T
  return res.json()
}

/** For public endpoints (invite accept): a 401 is a wrong password, not an expired session. */
async function publicReq<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts.headers ?? {}) },
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(errorText(err, res.status))
  }
  return res.json()
}

/** ?a=1&b=2 from the filled-in values, or nothing. */
function qs(q: Record<string, string | undefined>): string {
  const p = new URLSearchParams(Object.entries(q).filter(([, v]) => !!v) as [string, string][]).toString()
  return p ? `?${p}` : ''
}

export const api = {
  login: (email: string, password: string) =>
    req<{ access_token: string; role: string; carrier_id: string }>('/auth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ username: email, password }).toString(),
    }),

  register: (body: {
    company_name: string; mc_number: string; dot_number: string
    dispatch_email: string; full_name: string; email: string; phone: string; password: string
    subscription_tier?: string
    /** The Terms and Privacy version the owner ticked to agree to. */
    accepted_terms?: string
  }) => req<{ access_token: string; carrier_id: string; user_id: string; role: string }>(
    '/auth/register', { method: 'POST', body: JSON.stringify(body) }
  ),

  // Public pricing catalog (no auth) — powers the register plan picker.
  plans: () => req<{ plans: Plan[]; billing_enabled: boolean }>('/billing/plans'),

  me: () => req<{ user_id: string; email: string; full_name: string; phone: string | null; carrier_name: string; role: StaffRole | null }>('/auth/me'),
  updateMe: (body: { full_name?: string; phone?: string }) =>
    req<{ full_name: string; phone: string | null; changed: string[] }>('/auth/me', { method: 'PATCH', body: JSON.stringify(body) }),
  changePassword: (current_password: string, new_password: string) =>
    req<void>('/auth/me/password', { method: 'POST', body: JSON.stringify({ current_password, new_password }) }),

  // Office staff (owner manages; everyone can view)
  team: {
    get: () => req<TeamResponse>('/operator/team'),
    invite: (body: { email: string; full_name: string; role: StaffRole }) =>
      req<InviteCreated>('/operator/team/invites', { method: 'POST', body: JSON.stringify(body) }),
    resend: (inviteId: string) =>
      req<InviteCreated>(`/operator/team/invites/${inviteId}/resend`, { method: 'POST', body: '{}' }),
    revoke: (inviteId: string) =>
      req<{ status: string }>(`/operator/team/invites/${inviteId}`, { method: 'DELETE' }),
    changeRole: (userId: string, role: StaffRole) =>
      req<{ user_id: string; role: StaffRole }>(`/operator/team/members/${userId}`, {
        method: 'PATCH', body: JSON.stringify({ role }),
      }),
    remove: (userId: string) =>
      req<{ status: string }>(`/operator/team/members/${userId}`, { method: 'DELETE' }),
  },

  // Public — the invitee has no session yet.
  invitePreview: (token: string) =>
    publicReq<InvitePreview>(`/auth/invites/${encodeURIComponent(token)}`),
  acceptInvite: (body: { token: string; password: string; full_name?: string }) =>
    publicReq<{ access_token: string; carrier_id: string; user_id: string; role: StaffRole }>(
      '/auth/accept-invite', { method: 'POST', body: JSON.stringify(body) }),

  inbox:        () => req<Thread[]>('/operator/inbox'),
  threadDetail: (id: string) => req<ThreadDetail>(`/operator/inbox/${id}`),
  approvals:    () => req<Approval[]>('/operator/approvals'),
  drivers:      (includeArchived = false) => req<ApiDriver[]>(`/operator/drivers${includeArchived ? '?include_archived=true' : ''}`),
  createDriver: (body: DriverInput & { send_invite?: boolean }) =>
    req<ApiDriver & { invite: 'not_sent' | 'sent' | 'failed' }>('/operator/drivers', { method: 'POST', body: JSON.stringify(body) }),
  updateDriver: (id: string, body: Partial<DriverInput>) =>
    req<ApiDriver>(`/operator/drivers/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  removeDriver: (id: string) => req<ApiDriver>(`/operator/drivers/${id}`, { method: 'DELETE' }),
  restoreDriver: (id: string) => req<ApiDriver>(`/operator/drivers/${id}/restore`, { method: 'POST', body: '{}' }),
  activity:     (limit = 20) => req<ActivityItem[]>(`/operator/activity?limit=${limit}`),

  approve: (id: string) => req(`/operator/approvals/${id}/approve`, { method: 'POST', body: '{}' }),
  reject:  (id: string) => req(`/operator/approvals/${id}/reject`,  { method: 'POST', body: '{}' }),
  edit:    (id: string, edited_reply: string) =>
    req(`/operator/approvals/${id}/edit`, { method: 'POST', body: JSON.stringify({ edited_reply }) }),
  rateCon: (id: string) => req<RateCon>(`/operator/rate-cons/${id}`),
  acceptRateCon: (id: string, body: { differences_seen?: boolean; load_id?: string } = {}) =>
    req<{ status: string; load_id: string; load_created: boolean }>(`/operator/rate-cons/${id}/accept`, { method: 'POST', body: JSON.stringify(body) }),
  voidRateCon: (id: string) => req<{ status: string }>(`/operator/rate-cons/${id}/void`, { method: 'POST', body: '{}' }),
  fraudVerdict: (id: string, verdict: 'safe' | 'fraud') =>
    req<{ status: string; approval_id: string; closed: boolean; blocked_domain: string | null }>(
      `/operator/approvals/${id}/fraud`, { method: 'POST', body: JSON.stringify({ verdict }) }),
  counterOffer: (id: string, rate: number) =>
    req<{ draft_reply: string }>(`/operator/approvals/${id}/counter`, { method: 'POST', body: JSON.stringify({ counter_rate: rate }) }),

  inviteDriver: (id: string) => req(`/operator/drivers/${id}/invite`, { method: 'POST', body: '{}' }),
  setDriverTaxId: (id: string, tax_id_type: 'ssn' | 'ein' | null, tax_id_last4: string | null) =>
    req<{ tax_id_masked: string | null }>(`/operator/drivers/${id}/tax-id`, {
      method: 'PATCH', body: JSON.stringify({ tax_id_type, tax_id_last4 }),
    }),

  // Load Search (AI Load Finder)
  searchLoads: (body: { query?: string; origin_city?: string; origin_state?: string; destination_city?: string; destination_state?: string; equipment_type?: string; min_rpm?: number }) =>
    req<LoadSearchResponse>('/operator/loads/search', { method: 'POST', body: JSON.stringify(body) }),
  searchResults: (status?: string) =>
    req<LoadSearchResult[]>(`/operator/loads/search/results${status ? `?status=${status}` : ''}`),
  searchBid: (cache_id: string, bid_rate?: number, send_immediately?: boolean) =>
    req<{ bid_id: string; email_draft: string; email_sent: boolean; broker_email: string }>(
      '/operator/loads/search/bid',
      { method: 'POST', body: JSON.stringify({ cache_id, bid_rate, send_immediately }) }
    ),
  // Puts an offer email in Approvals. Nothing is sent until someone approves it there.
  offerLoad: (cache_id: string, bid_rate?: number) =>
    req<{ approval_id: string; bid_id: string; draft: string }>(
      `/operator/loads/search/${cache_id}/offer`,
      { method: 'POST', body: JSON.stringify({ bid_rate }) }
    ),
  searchProfiles: () => req<SearchProfile[]>('/operator/loads/search/profiles'),
  createSearchProfile: (body: { name: string; origin_city?: string; origin_state?: string; equipment_types?: string[]; min_rpm?: number; is_default?: boolean }) =>
    req<{ id: string }>('/operator/loads/search/profiles', { method: 'POST', body: JSON.stringify(body) }),

  fuelCardCharges: (driverId: string, periodStart?: string, periodEnd?: string) => {
    const p = new URLSearchParams()
    if (periodStart) p.set('period_start', periodStart)
    if (periodEnd)   p.set('period_end',   periodEnd)
    const qs = p.toString() ? `?${p}` : ''
    return req<{ driver_id: string; total: number; total_gallons: number; count: number; entries: Array<{ id: number; date: string | null; gallons: number; amount: number; station: string | null }> }>(
      `/operator/drivers/${driverId}/fuel-card-charges${qs}`
    )
  },

  carrier: {
    get: () => req<{
      id: string; name: string; mc_number: string | null; dot_number: string | null
      contact_email: string | null; contact_phone: string | null
      email_address: string | null; address: string | null
      email_provider: string; gmail_connected: boolean; subscription_tier: string
      mailbox_connected?: boolean; mailbox_address?: string | null
      // The carrier's own look (api/src/routes/branding_api.py). logo_url is a signed link.
      logo_url?: string | null; brand_color?: string | null
    }>('/operator/carrier'),
    update: (body: Partial<{ name: string; mc_number: string; dot_number: string; contact_email: string; contact_phone: string; email_address: string; address: string }>) =>
      req('/operator/carrier', { method: 'PUT', body: JSON.stringify(body) }),
  },

  // The dispatch inbox when it isn't Gmail (api/src/routes/mailbox_api.py).
  mailbox: {
    get: () => req<MailboxStatus>('/operator/mailbox'),
    connectImap: (body: ImapConnect) =>
      req<MailboxStatus>('/operator/mailbox/imap', { method: 'POST', body: JSON.stringify(body) }),
    disconnectImap: () => req<MailboxStatus>('/operator/mailbox/imap', { method: 'DELETE' }),
    // Outlook: start returns the Microsoft sign-in address; the browser goes
    // there, and /settings/outlook hands the code back to finish.
    outlookStart: () =>
      req<{ url: string; return_to: string }>('/operator/mailbox/outlook/start', { method: 'POST' }),
    outlookFinish: (body: { code: string; state: string }) =>
      req<MailboxStatus>('/operator/mailbox/outlook/finish', { method: 'POST', body: JSON.stringify(body) }),
    disconnectOutlook: () => req<MailboxStatus>('/operator/mailbox/outlook', { method: 'DELETE' }),
    // Back to the Gmail sign-in that is still saved; no Google sign-in needed.
    useGmail: () => req<MailboxStatus>('/operator/mailbox/gmail', { method: 'POST' }),
    // Connect Gmail: a Google sign-in address tied to this owner. Google sends
    // the browser back to <back_to>/settings?tab=connections&gmail=<outcome>.
    gmailStart: (body: { email?: string; back_to: string }) =>
      req<{ url: string }>('/operator/mailbox/gmail/start', { method: 'POST', body: JSON.stringify(body) }),
  },

  // Load boards Find loads can search, and the carrier's own Truckstop login
  // (api/src/routes/loadboards_api.py). The password is sent, never returned.
  // The carrier's own logo and brand colour (api/src/routes/branding_api.py).
  // Owner-only to change. The logo is rebuilt on the server, which drops its metadata.
  branding: {
    get: () => req<Branding>('/operator/branding'),
    setColor: (brand_color: string | null) =>
      req<Branding>('/operator/branding', { method: 'PUT', body: JSON.stringify({ brand_color }) }),
    uploadLogo: (file: File) => {
      const form = new FormData()
      form.append('file', file)
      return req<Branding>('/operator/branding/logo', { method: 'POST', body: form })
    },
    removeLogo: () => req<Branding>('/operator/branding/logo', { method: 'DELETE' }),
  },

  loadboards: {
    get: () => req<LoadBoardsStatus>('/operator/loadboards'),
    saveTruckstop: (body: { username: string; password: string; integration_id?: string }) =>
      req<LoadBoardsStatus>('/operator/loadboards/truckstop', { method: 'PUT', body: JSON.stringify(body) }),
    clearTruckstop: () => req<LoadBoardsStatus>('/operator/loadboards/truckstop', { method: 'DELETE' }),
  },

  // QuickBooks Online (api/src/routes/accounting_api.py). Same sign-in shape
  // as Outlook: start, the browser goes to Intuit, /settings/quickbooks finishes.
  accounting: {
    get: () => req<AccountingStatus>('/operator/accounting'),
    quickbooksStart: () =>
      req<{ url: string; return_to: string }>('/operator/accounting/quickbooks/start', { method: 'POST' }),
    quickbooksFinish: (body: { code: string; state: string; realm_id: string }) =>
      req<AccountingStatus>('/operator/accounting/quickbooks/finish', { method: 'POST', body: JSON.stringify(body) }),
    disconnect: () =>
      req<AccountingStatus & { revoked: boolean }>('/operator/accounting/quickbooks', { method: 'DELETE' }),
    sendInvoice: (invoiceId: string) =>
      req<QuickbooksSendResult>(`/operator/invoices/${invoiceId}/quickbooks`, { method: 'POST', body: '{}' }),
    checkPayments: () =>
      req<{ checked: number; marked_paid: string[]; not_in_quickbooks: string[] }>(
        '/operator/accounting/quickbooks/check-payments', { method: 'POST', body: '{}' }),
  },

  subscription: {
    get: () => req<Subscription>('/operator/subscription'),
    // No free "renew" — reactivation only via a real Stripe payment (checkout).
    checkout: (interval: 'monthly' | 'yearly' = 'monthly', tier?: string) =>
      req<{ url: string; session_id: string }>(
        '/operator/subscription/checkout',
        { method: 'POST', body: JSON.stringify({ interval, ...(tier ? { tier } : {}) }) }),
  },

  loads:      (status?: string) => req<ApiLoad[]>(`/operator/loads${status ? `?status=${status}` : ''}`),
  load:       (id: string) => req<ApiLoad>(`/operator/loads/${id}`),
  createLoad: (body: LoadCreate) => req<ApiLoad>('/operator/loads', { method: 'POST', body: JSON.stringify(body) }),
  assignLoad: (loadId: string, driverId: string | null) =>
    req<{ ok: boolean; status: string; driver_name: string | null }>(`/operator/loads/${loadId}/assign`, {
      method: 'PATCH', body: JSON.stringify({ driver_id: driverId }),
    }),
  // Changing a load after booking (api/src/routes/load_changes_api.py). Each returns the full load.
  editLoad: (id: string, body: LoadEdit) =>
    req<ApiLoad>(`/operator/loads/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  cancelLoad: (id: string, reason: string, tonuAmount: number | null) =>
    req<ApiLoad>(`/operator/loads/${id}/cancel`, { method: 'POST', body: JSON.stringify({ reason, tonu_amount: tonuAmount }) }),
  reopenLoad: (id: string) => req<ApiLoad>(`/operator/loads/${id}/reopen`, { method: 'POST' }),
  setLoadStatus: (id: string, status: string) =>
    req<ApiLoad>(`/operator/loads/${id}/status`, { method: 'POST', body: JSON.stringify({ status }) }),
  setLoadStops: (id: string, stops: LoadStopInput[]) =>
    req<ApiLoad>(`/operator/loads/${id}/stops`, { method: 'PUT', body: JSON.stringify({ stops }) }),
  setStopTimes: (id: string, stopId: string, body: { arrived_at?: string | null; departed_at?: string | null; notes?: string | null }) =>
    req<ApiLoad>(`/operator/loads/${id}/stops/${stopId}`, { method: 'PATCH', body: JSON.stringify(body) }),
  setLoadCharges: (id: string, body: LoadChargesInput) =>
    req<ApiLoad>(`/operator/loads/${id}/charges`, { method: 'PUT', body: JSON.stringify(body) }),
  // Invoices (api/src/routes/invoices_api.py).
  invoices: (status?: string) =>
    req<InvoiceList>(`/operator/invoices${status ? `?status=${encodeURIComponent(status)}` : ''}`),
  invoice: (id: string) => req<InvoiceDetail>(`/operator/invoices/${id}`),
  createInvoice: (loadId: string) =>
    req<ApiInvoice>(`/operator/loads/${loadId}/invoice`, { method: 'POST', body: '{}' }),
  editInvoice: (id: string, body: InvoiceEdit) =>
    req<ApiInvoice>(`/operator/invoices/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  sendInvoice: (id: string, body: InvoiceSend) =>
    req<ApiInvoice & { sent: { to: string; subject: string; documents: string[] } }>(
      `/operator/invoices/${id}/send`, { method: 'POST', body: JSON.stringify(body) }),
  markInvoice: (id: string, body: InvoiceMark) =>
    req<ApiInvoice>(`/operator/invoices/${id}/mark`, { method: 'POST', body: JSON.stringify(body) }),
  /** One tap: the invoice and its packet papers go to the factoring company at the usual fee. */
  factorInvoice: (id: string) =>
    req<ApiInvoice & { sent: { to: string; subject: string; documents: string[] } }>(
      `/operator/invoices/${id}/factor`, { method: 'POST', body: '{}' }),
  invoiceFollowups: () => req<{ followups: InvoiceFollowup[] }>('/operator/invoice-followups'),
  sendFollowup: (id: string, body: { to?: string; subject?: string; body?: string }) =>
    req<InvoiceFollowup>(`/operator/invoice-followups/${id}/send`, { method: 'POST', body: JSON.stringify(body) }),
  skipFollowup: (id: string) =>
    req<InvoiceFollowup>(`/operator/invoice-followups/${id}/skip`, { method: 'POST', body: '{}' }),
  /** The invoice PDF as a file, fetched with the sign-in so it can be opened or saved. */
  invoicePdf: async (id: string): Promise<Blob> => {
    const res = await fetch(`${BASE}/operator/invoices/${id}/pdf`, { headers: { Authorization: `Bearer ${token()}` } })
    if (res.status === 401) {
      localStorage.removeItem('olink_token')
      window.location.href = '/login'
      throw new Error('Unauthorized')
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw new Error(errorText(err, res.status))
    }
    return res.blob()
  },
  // Brokers (api/src/routes/brokers_api.py).
  brokers: () => req<BrokerList>('/operator/brokers'),
  broker: (id: string) => req<ApiBrokerDetail>(`/operator/brokers/${id}`),
  createBroker: (body: BrokerInput) =>
    req<ApiBroker>('/operator/brokers', { method: 'POST', body: JSON.stringify(body) }),
  editBroker: (id: string, body: BrokerPatch) =>
    req<ApiBroker>(`/operator/brokers/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteBroker: (id: string) =>
    req<{ deleted: boolean; id: string }>(`/operator/brokers/${id}`, { method: 'DELETE' }),
  /** Run the FMCSA check again and save the answer on the broker. */
  checkBroker: (id: string) =>
    req<ApiBroker>(`/operator/brokers/${id}/check`, { method: 'POST', body: '{}' }),
  /** FMCSA check on a number before saving; nothing is stored. */
  lookupBroker: (q: { mc?: string; dot?: string }) =>
    req<BrokerFmcsa>(`/operator/brokers/lookup?${new URLSearchParams(Object.entries(q).filter(([, v]) => !!v) as [string, string][]).toString()}`),
  // Owner tools (api/src/routes/owner_api.py). Profit and truck costs are
  // owner and accountant only; the service log and renewals are for the office.
  profit: (q: { start?: string; end?: string } = {}) =>
    req<ProfitReport>(`/operator/profit${qs(q)}`),
  truckCosts: (q: { start?: string; end?: string; truck_id?: string } = {}) =>
    req<TruckCostList>(`/operator/truck-costs${qs(q)}`),
  createTruckCost: (body: TruckCostInput) =>
    req<TruckCost>('/operator/truck-costs', { method: 'POST', body: JSON.stringify(body) }),
  editTruckCost: (id: string, body: Partial<TruckCostInput>) =>
    req<TruckCost>(`/operator/truck-costs/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteTruckCost: (id: string) =>
    req<{ status: string; id: string }>(`/operator/truck-costs/${id}`, { method: 'DELETE' }),
  maintenance: (q: { truck_id?: string; trailer_id?: string } = {}) =>
    req<{ records: ServiceRecord[] }>(`/operator/maintenance${qs(q)}`),
  createService: (body: ServiceInput) =>
    req<ServiceRecord>('/operator/maintenance', { method: 'POST', body: JSON.stringify(body) }),
  editService: (id: string, body: Partial<ServiceInput>) =>
    req<ServiceRecord>(`/operator/maintenance/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteService: (id: string) =>
    req<{ status: string; id: string }>(`/operator/maintenance/${id}`, { method: 'DELETE' }),
  renewals: () => req<RenewalList>('/operator/renewals'),
  setInsuranceExpiry: (insurance_expiry: string | null) =>
    req<{ insurance_expiry: string | null }>('/operator/carrier/insurance', { method: 'PATCH', body: JSON.stringify({ insurance_expiry }) }),
  billingSettings: () => req<BillingSettings>('/operator/billing-settings'),
  saveBillingSettings: (body: BillingSettingsInput) =>
    req<BillingSettings>('/operator/billing-settings', { method: 'PUT', body: JSON.stringify(body) }),
  loadDocuments: (loadId: string) => req<ApiLoadDocument[]>(`/operator/loads/${loadId}/documents`),
  uploadDocument: async (loadId: string, file: File): Promise<ApiLoadDocument> => {
    const form = new FormData()
    form.append('file', file)
    return req<ApiLoadDocument>(`/operator/loads/${loadId}/documents`, { method: 'POST', body: form })
  },
  /**
   * Email selected load documents to the broker as attachments.
   *
   * Attachments rather than links: brokers file the POD into their own system
   * and dispute invoices weeks later, by which time a signed URL has expired.
   */
  sendDocuments: (
    loadId: string,
    payload: { document_ids: string[]; to?: string; subject?: string; message?: string },
  ) =>
    req<{ sent: boolean; to: string; subject: string; message_id: string }>(
      `/operator/loads/${loadId}/documents/send`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  deleteDocument: (loadId: string, docId: string) =>
    req<{ ok: boolean }>(`/operator/loads/${loadId}/documents/${docId}`, { method: 'DELETE' }),
  trucks:  (includeArchived = false) => req<ApiTruck[]>(`/operator/trucks${includeArchived ? '?include_archived=true' : ''}`),
  createTruck: (body: TruckInput) => req<ApiTruck>('/operator/trucks', { method: 'POST', body: JSON.stringify(body) }),
  updateTruck: (id: string, body: Partial<TruckInput>) =>
    req<ApiTruck>(`/operator/trucks/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  removeTruck: (id: string) => req<ApiTruck>(`/operator/trucks/${id}`, { method: 'DELETE' }),
  restoreTruck: (id: string) => req<ApiTruck>(`/operator/trucks/${id}/restore`, { method: 'POST', body: '{}' }),
  trailers: (includeArchived = false) => req<ApiTrailer[]>(`/operator/trailers${includeArchived ? '?include_archived=true' : ''}`),
  createTrailer: (body: TrailerInput) => req<ApiTrailer>('/operator/trailers', { method: 'POST', body: JSON.stringify(body) }),
  updateTrailer: (id: string, body: Partial<TrailerInput>) =>
    req<ApiTrailer>(`/operator/trailers/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  removeTrailer: (id: string) => req<ApiTrailer>(`/operator/trailers/${id}`, { method: 'DELETE' }),
  restoreTrailer: (id: string) => req<ApiTrailer>(`/operator/trailers/${id}/restore`, { method: 'POST', body: '{}' }),
  /** HOS clocks for every driver, from the carrier's ELD; clocks are null with a reason when there is no reading. */
  fleetHos: () => req<FleetHos[]>('/operator/hos'),
  /** Truck-legal route between two places, geocoded and measured by the server's routing provider. */
  truckRoute: (origin: string, destination: string) =>
    req<TruckRouteResponse>(`/operator/route?${new URLSearchParams({ origin, destination })}`),
  stats:   () => req<ApiStats>('/operator/stats'),
  simulateEmail: (body: { from_email: string; subject: string; body: string }) =>
    req<{ status: string; intent: string; confidence: number; queued: boolean }>('/operator/simulate-email', { method: 'POST', body: JSON.stringify(body) }),

  // ELD
  eld: {
    status: () => req<EldStatus>('/operator/eld/status'),
    providers: () => req<EldProvider[]>('/operator/eld/providers'),
    hos: () => req<HosClock[]>('/operator/eld/hos'),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    vehicles: () => req<any[]>('/operator/eld/vehicles'),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    drivers: () => req<any[]>('/operator/eld/drivers'),
    connect: (provider: string, api_key: string) => req('/operator/eld/connect', { method: 'POST', body: JSON.stringify({ provider, api_key }) }),
    sync: () => req('/operator/eld/sync', { method: 'POST', body: '{}' }),
  },

  // Metrics
  metrics: {
    summary: (startDate?: string, endDate?: string) => {
      const p = new URLSearchParams()
      if (startDate) p.set('start_date', startDate)
      if (endDate) p.set('end_date', endDate)
      return req<MetricsSummary>(`/operator/metrics/summary?${p}`)
    },
    refresh: (startDate: string, endDate: string) => req('/operator/metrics/refresh', { method: 'POST', body: JSON.stringify({ start_date: startDate, end_date: endDate }) }),
  },

  // Agent Audit Log
  agentActions: (params?: { intent?: string; action?: string; start_date?: string; end_date?: string; page?: number; per_page?: number }) => {
    const p = new URLSearchParams()
    if (params?.intent) p.set('intent', params.intent)
    if (params?.action) p.set('action', params.action)
    if (params?.start_date) p.set('start_date', params.start_date)
    if (params?.end_date) p.set('end_date', params.end_date)
    if (params?.page) p.set('page', String(params.page))
    if (params?.per_page) p.set('per_page', String(params.per_page))
    return req<{ items: AgentAction[]; pagination: Pagination }>(`/operator/agent-actions?${p}`)
  },

  // Failed Emails
  failedEmails: {
    list: (resolved?: boolean) => req<{ items: FailedEmail[]; pagination: Pagination }>(`/operator/failed-emails${resolved !== undefined ? `?resolved=${resolved}` : ''}`),
    resolve: (id: number) => req(`/operator/failed-emails/${id}/resolve`, { method: 'POST', body: '{}' }),
  },

  settlements: {
    list:    () => req<ApiSettlement[]>('/operator/settlements'),
    create:  (body: SettlementIn) => req<ApiSettlement>('/operator/settlements', { method: 'POST', body: JSON.stringify(body) }),
    get:     (id: string) => req<ApiSettlement>(`/operator/settlements/${id}`),
    update:  (id: string, body: SettlementIn) => req<ApiSettlement>(`/operator/settlements/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
    delete:  (id: string) => req<{ status: string }>(`/operator/settlements/${id}`, { method: 'DELETE' }),
    suggest: (driver_id: string, period_start: string, period_end: string) =>
      req<SettlementSuggestion>(`/operator/settlements/suggest?driver_id=${driver_id}&period_start=${period_start}&period_end=${period_end}`),
  },

  // Office staff pay — owner/accountant manage; everyone reads their own at /me.
  staffPay: {
    profiles: () => req<StaffPayMember[]>('/operator/staff-pay/profiles'),
    saveProfile: (userId: string, body: StaffPayProfileIn) =>
      req<StaffPayProfile>(`/operator/staff-pay/profiles/${userId}`, { method: 'PUT', body: JSON.stringify(body) }),
    preview: (userId: string, periodStart: string, periodEnd: string) =>
      req<StaffPayPreview>(`/operator/staff-pay/preview?user_id=${userId}&period_start=${periodStart}&period_end=${periodEnd}`),
    stubs: (userId?: string) =>
      req<StaffPayStub[]>(`/operator/staff-pay/stubs${userId ? `?user_id=${userId}` : ''}`),
    createStub: (body: { user_id: string; period_start: string; period_end: string; lines: StaffPayLine[]; notes?: string; status?: 'draft' | 'finalized' }) =>
      req<StaffPayStub>('/operator/staff-pay/stubs', { method: 'POST', body: JSON.stringify(body) }),
    updateStub: (id: string, body: { period_start?: string; period_end?: string; lines?: StaffPayLine[]; notes?: string; status?: StaffPayStatus }) =>
      req<StaffPayStub>(`/operator/staff-pay/stubs/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
    deleteStub: (id: string) =>
      req<{ status: string }>(`/operator/staff-pay/stubs/${id}`, { method: 'DELETE' }),
    mine: () => req<{ stubs: StaffPayStub[]; ytd_paid: number }>('/operator/staff-pay/me'),
  },

  // IFTA — quarterly fuel tax. `readiness` says whether the inputs exist; a
  // $0 total with blockers is an empty form, not a finished return.
  ifta: {
    calculate: (quarter?: string) =>
      req<IftaCalculation>(`/operator/ifta/calculate${quarter ? `?quarter=${quarter}` : ''}`),
    taxRates: (quarter?: string) =>
      req<IftaTaxRate[]>(`/operator/ifta/tax-rates${quarter ? `?quarter=${quarter}` : ''}`),
    saveTaxRate: (body: { quarter: string; state: string; diesel_rate: number; surcharge?: number }) =>
      req<IftaTaxRate>('/operator/ifta/tax-rates', { method: 'PUT', body: JSON.stringify(body) }),
    mileage: (quarter?: string) =>
      req<IftaMileage[]>(`/operator/ifta/mileage${quarter ? `?quarter=${quarter}` : ''}`),
    saveMileage: (body: { driver_id: string; quarter: string; state: string; miles: number }) =>
      req<IftaMileage>('/operator/ifta/mileage', { method: 'PUT', body: JSON.stringify(body) }),
  },

  // Recurring deductions — the carrier's real fixed weekly charges. These
  // replace the figures the settlement builder used to generate.
  recurringDeductions: {
    list: (driver_id?: string) =>
      req<RecurringDeduction[]>(
        `/operator/recurring-deductions${driver_id ? `?driver_id=${driver_id}` : ''}`
      ),
    create: (body: { label: string; amount: number; driver_id?: string | null; active?: boolean }) =>
      req<RecurringDeduction>('/operator/recurring-deductions', {
        method: 'POST', body: JSON.stringify(body),
      }),
    update: (id: string, body: { label?: string; amount?: number; active?: boolean }) =>
      req<RecurringDeduction>(`/operator/recurring-deductions/${id}`, {
        method: 'PATCH', body: JSON.stringify(body),
      }),
    remove: (id: string) =>
      req<{ status: string }>(`/operator/recurring-deductions/${id}`, { method: 'DELETE' }),
  },
}

export interface Thread {
  id: string
  broker_email: string | null
  subject: string | null
  status: string
  intent: string | null
  confidence: number | null
  created_at: string | null
}

export interface ApiDriver {
  id: string
  full_name: string
  phone: string
  email: string | null
  status: string
  eld_provider: string | null
  eld_driver_id: string | null
  preferred_language: string | null
  cdl_number: string | null
  cdl_state: string | null
  cdl_expiry: string | null
  lat: number | null
  lng: number | null
  load_status: string | null
  last_ping: string | null
  /** 'pwa' = phone GPS, 'sms' = parsed from a text. Freshness differs sharply. */
  gps_source: string | null
  /** Per-driver dispatch fee percentage. */
  commission_rate: number | null
  /** How the driver is paid. Missing on older servers: treat as dispatch_fee. */
  pay_type?: PayType
  /** Percent of load pay, dollars a mile or dollars a week, by pay_type. */
  pay_rate?: number | null
  /** Whether fleet-card fuel comes out of pay; null follows the pay type. */
  fuel_from_pay?: boolean | null
  /** Masked tax ID for settlements — only the type and last four digits exist. */
  tax_id_type?: 'ssn' | 'ein' | null
  tax_id_last4?: string | null
  medical_card_expiry?: string | null
  notes?: string | null
  /** Set when the driver was removed; removed drivers can't sign in or take loads. */
  archived_at?: string | null
  /** True once the driver has signed in to the app or agreed to texts. */
  has_app_account?: boolean
}

/** What the add and edit driver form sends. Empty optional fields go as null. */
export interface DriverInput {
  full_name: string
  phone: string
  email: string | null
  cdl_number: string | null
  cdl_state: string | null
  cdl_expiry: string | null
  medical_card_expiry: string | null
  preferred_language: 'en' | 'es'
  commission_rate: number | null
  pay_type: PayType
  pay_rate: number | null
  fuel_from_pay: boolean | null
  notes: string | null
}

/**
 * dispatch_fee: an owner-operator keeps the load's pay minus a dispatch fee.
 * percent, per_mile, salary: a company driver paid a share of each load, by
 * the loaded mile, or a weekly salary.
 */
export type PayType = 'dispatch_fee' | 'percent' | 'per_mile' | 'salary'

/** Fuel comes out of pay for a dispatch-fee driver unless the owner says otherwise. */
export function fuelFromPay(payType: PayType | undefined, choice: boolean | null | undefined): boolean {
  if (choice !== null && choice !== undefined) return choice
  return (payType ?? 'dispatch_fee') === 'dispatch_fee'
}

export type EquipmentType = 'dry_van' | 'reefer' | 'flatbed' | 'step_deck' | 'other'

export interface TruckInput {
  unit_number: string
  vin: string | null
  plate: string | null
  plate_state: string | null
  trailer_type: string | null
  year: number | null
  make: string | null
  model: string | null
  current_driver_id: string | null
  registration_expiry: string | null
  inspection_due: string | null
  notes: string | null
}

export interface TrailerInput {
  unit_number: string
  trailer_type: EquipmentType | null
  length_ft: number | null
  vin: string | null
  plate: string | null
  plate_state: string | null
  year: number | null
  make: string | null
  registration_expiry: string | null
  inspection_due: string | null
  current_truck_id: string | null
  notes: string | null
}

export interface ApiTrailer {
  id: string
  unit_number: string
  trailer_type: EquipmentType | null
  length_ft: number | null
  vin: string | null
  plate: string | null
  plate_state: string | null
  year: number | null
  make: string | null
  registration_expiry: string | null
  inspection_due: string | null
  current_truck_id: string | null
  current_truck_unit: string | null
  notes: string | null
  archived_at: string | null
}

export interface ThreadDetail extends Thread {
  messages: {
    id: string
    direction: string | null
    from_addr: string | null
    body_text: string
    sent_at: string | null
  }[]
  draft_reply: string | null
  action_summary: string | null
}

export interface LoadCreate {
  load_number?: string
  pickup_location: string
  pickup_time?: string
  delivery_location: string
  delivery_time?: string
  rate?: number
  commodity?: string
  weight_lbs?: number
  equipment_type?: string
  miles?: number
  pickup_number?: string
  delivery_number?: string
  temperature_f?: number
  broker_name?: string
  broker_email?: string
  driver_id?: string
  driver_instructions?: string
  special_requirements?: string
}

export interface ApiLoad {
  id: string
  load_number: string | null
  status: string
  broker_name: string | null
  broker_email: string | null
  pickup_location: string | null
  pickup_time: string | null
  delivery_location: string | null
  delivery_time: string | null
  rate: number | null
  commodity: string | null
  weight_lbs: number | null
  equipment_type: string | null
  miles: number | null
  pickup_number: string | null
  delivery_number: string | null
  temperature_f: number | null
  driver_name: string | null
  driver_id: string | null
  driver_instructions: string | null
  special_requirements: string | null
  created_at: string
  updated_at?: string
  /** Only on the single-load fetch (GET /operator/loads/{id}) and the change routes. */
  stops?: LoadStop[]
  charges?: LoadCharges
  cancelled_at?: string | null
  cancel_reason?: string | null
  /** The live (not void) invoice, on the single-load fetch only. */
  invoice?: InvoiceBrief | null
  /** The saved broker this load belongs to, on the single-load fetch only. */
  broker?: LoadBroker | null
}

export type StopKind = 'pickup' | 'delivery'

export interface LoadStop {
  /** "derived-0" / "derived-1" for a load whose stops were never written down. */
  id: string
  seq: number
  kind: StopKind
  location: string
  /** Wall-clock appointment as typed. */
  appt_start: string | null
  appt_end: string | null
  reference: string | null
  contact_phone: string | null
  notes: string | null
  /** UTC moments (no offset in the string). */
  arrived_at: string | null
  departed_at: string | null
  derived: boolean
}

export interface LoadStopInput {
  id?: string | null
  kind: StopKind
  location: string
  appt_start?: string | null
  appt_end?: string | null
  reference?: string | null
  contact_phone?: string | null
  notes?: string | null
}

export type LumperPayer = 'driver' | 'carrier' | 'broker' | 'shipper'

export interface LoadCharges {
  linehaul: number | null
  detention: {
    rate: number | null
    free_hours: number
    free_hours_default: boolean
    billable_hours: number
    computed_amount: number | null
    amount: number | null
    typed_in: boolean
    per_stop: { stop_id: string; seq: number; hours_on_site: number; billable_hours: number }[]
  }
  lumper_amount: number | null
  lumper_paid_by: LumperPayer | null
  lumper_billable: number
  tonu_amount: number | null
  total_billable: number
}

export interface LoadChargesInput {
  detention_rate?: number | null
  detention_free_hours?: number | null
  detention_amount?: number | null
  lumper_amount?: number | null
  lumper_paid_by?: LumperPayer | null
  tonu_amount?: number | null
}

export type LoadEdit = Partial<{
  load_number: string | null
  broker_name: string | null
  broker_email: string | null
  pickup_location: string
  pickup_time: string | null
  delivery_location: string
  delivery_time: string | null
  rate: number | null
  commodity: string | null
  weight_lbs: number | null
  equipment_type: string | null
  miles: number | null
  pickup_number: string | null
  delivery_number: string | null
  temperature_f: number | null
  driver_instructions: string | null
  special_requirements: string | null
}>

export interface ApiLoadDocument {
  id: string
  file_name: string
  content_type: string | null
  file_size_bytes: number | null
  created_at: string
  url: string
}

export interface ApiTruck {
  id: string
  unit_number: string
  year: number | null
  make: string | null
  model: string | null
  vin: string | null
  plate: string | null
  plate_state: string | null
  trailer_tag: string | null
  trailer_type: string | null
  gross_weight_lbs: number | null
  eld_provider: string | null
  current_driver_name: string | null
  current_driver_id: string | null
  registration_expiry?: string | null
  inspection_due?: string | null
  notes?: string | null
  archived_at?: string | null
}

export interface Approval {
  id: string
  thread_id: string
  broker_email: string | null
  subject: string | null
  intent: string | null
  draft_reply: string | null
  action_summary: string | null
  context: {
    intent?: string
    body_preview?: string
    load_data?: {
      origin_city?: string; destination_city?: string
      pickup_date?: string; delivery_date?: string
      rate_usd?: number; rate_per_mile?: number
      miles?: number; commodity?: string; trailer_type?: string
      load_number?: string; special_instructions?: string
    }
    lane_history?: { load_count: number; avg_rate?: number; min_rate?: number; max_rate?: number }
    counter_rate?: number
    available_drivers?: { id: string; name: string; phone: string }[]
    // Rate confirmations read from an attached PDF (source: 'pdf').
    source?: string
    rate_con_id?: string
    file_name?: string
    extracted?: RateConExtracted
    agreed?: RateConAgreed | null
    differences?: RateConDifference[]
    // Fraud shield: warnings on this email, and the office's phone check.
    fraud_flags?: FraudFlag[]
    fraud_checked_at?: string
    fraud_checked_by?: string
    fraud_verdict?: 'safe' | 'fraud'
    from?: string
  } | null
  created_at: string | null
}

export interface FraudFlag {
  code: 'lookalike_domain' | 'known_fraud' | 'reply_to_elsewhere' | 'payment_change' | 'new_billing_address'
    | 'payment_papers' | 'fmcsa_bad' | 'fmcsa_changed' | string
  severity: 'high' | 'medium'
  /** The server's English sentence, used when the code is one this screen doesn't know. */
  text: string
  detail?: {
    sender?: string; real?: string; looks_like?: string; owner?: string
    how?: 'hidden_domain' | 'other_ending' | 'look_alike_letters' | 'added_word' | 'typo'
    source?: 'saved_broker' | 'own' | 'major'
    domain?: string; reply_to?: string; address?: string; files?: string[]
    broker?: string; reasons?: string[]; on?: string
    changes?: { field: string; label?: string; before?: string; after?: string; severity?: string }[]
  }
  message_id?: string
}

export interface RateConStop {
  kind: 'pickup' | 'delivery' | null
  city_state: string | null
  date: string | null
  time_window: string | null
  reference: string | null
}

export interface RateConExtracted {
  broker_name?: string | null
  broker_mc?: string | null
  carrier_mc?: string | null
  load_number?: string | null
  total_rate_usd?: number | null
  linehaul_usd?: number | null
  fuel_surcharge_usd?: number | null
  rate_per_mile?: number | null
  miles?: number | null
  equipment?: string | null
  temperature_f?: number | null
  commodity?: string | null
  weight_lbs?: number | null
  stops?: RateConStop[]
  detention_per_hr?: number | null
  detention_free_hours?: number | null
  tonu_usd?: number | null
  payment_terms_days?: number | null
  quick_pay_fee_percent?: number | null
  fines?: string[]
  tracking_required?: boolean | null
  special_terms?: string[]
}

export interface RateConAgreed {
  source: 'load' | 'offer' | 'counter'
  load_id?: string
  answered?: boolean
  rate?: number | null
  pickup_date?: string | null
  delivery_date?: string | null
  origin?: string | null
  destination?: string | null
  equipment?: string | null
}

export type RateConDifferenceCode =
  | 'rate_lower' | 'rate_higher' | 'rate_unread' | 'no_offer'
  | 'pickup_date' | 'delivery_date' | 'origin' | 'destination' | 'equipment' | 'weight'
  | 'carrier_mc' | 'broker_mc' | 'fine' | 'payment_terms' | 'quick_pay_fee' | 'no_detention'

export interface RateConDifference {
  code: RateConDifferenceCode
  severity: 'high' | 'warn' | 'info'
  on_con: string | number | null
  agreed: string | number | null
}

export interface RateCon {
  id: string
  status: 'received' | 'verified' | 'disputed' | 'accepted' | 'void'
  load_id: string | null
  load_number: string | null
  total_rate: number | null
  file_name: string | null
  has_file: boolean
  file_url?: string | null
  differences: RateConDifference[]
  high_count: number
}

// ── Load Search (AI Load Finder) ──

export interface LoadSearchResult {
  cache_id: string
  source: string
  external_load_id: string
  origin: string
  destination: string
  pickup_date: string | null
  delivery_date: string | null
  rate: number | null
  rate_per_mile: number | null
  miles: number | null
  weight_lbs: number | null
  equipment_type: string | null
  commodity: string | null
  broker_name: string | null
  broker_email: string | null
  broker_phone: string | null
  broker_mc: string | null
  special_instructions: string | null
  deadhead_miles: number | null
  ai_score: number
  ai_verdict: string  // 'recommended' | 'premium' | 'below_market' | 'skip'
  market_rate_avg: number | null
  driver_count: number
  status: string
}

export interface LoadSearchResponse {
  query: string | null
  parsed_params: { origin?: string; destination?: string; equipment?: string; min_rpm?: number }
  total: number
  sources: string[]
  results: LoadSearchResult[]
  /** Every board the search knows of; `needs` says what is missing when not connected. */
  boards?: LoadBoard[]
}

/** One load board. `searched` is true only when this search actually asked it;
 *  `problem` is what went wrong when a connected board failed. */
export interface LoadBoard {
  source: string
  name: string
  connected: boolean
  needs: string
  searched?: boolean
  problem?: string
}

export interface Branding {
  logo_url: string | null
  brand_color: string | null
  has_logo: boolean
  default_brand_color: string
  min_contrast: number
  logo_max_bytes: number
}

export interface LoadBoardsStatus {
  boards: LoadBoard[]
  truckstop: {
    /** Dispatch's Truckstop switch; off until Truckstop access is in place. */
    enabled: boolean
    saved: boolean
    username: string | null
    integration_id: string | null
    /** False in production until the encryption key is set. */
    available: boolean
    /** True when the integration ID has to come from the carrier. */
    integration_id_needed: boolean
  }
}

export interface SearchProfile {
  id: string
  name: string
  origin_city: string | null
  origin_state: string | null
  origin_radius_miles: number
  destination_city: string | null
  destination_state: string | null
  equipment_types: string[]
  min_rate: number | null
  min_rpm: number | null
  max_deadhead_miles: number
  is_default: boolean
}

export interface ApiSettlement {
  id: string
  carrier_id: string
  driver_id: string | null
  driver_name: string
  driver_phone: string | null
  driver_tax_id_masked?: string | null   // "SSN xxx-xx-1234"
  truck_unit: string | null
  carrier_name: string | null
  period_start: string
  period_end: string
  loads: SettlementLoad[]
  deductions: SettlementDeduction[]
  gross_pay: number
  net_pay: number
  status: string
  notes: string | null
  created_at: string | null
  updated_at: string | null
}

export interface SettlementLoad {
  id: string
  route: string
  pickDate: string
  delDate: string
  amount: number
}

export interface SettlementDeduction {
  id: string
  label: string
  amount: number
}

export interface IftaTaxRate {
  quarter: string
  state: string
  diesel_rate: number
  surcharge: number
}

export interface IftaMileage {
  id?: string
  driver_id: string
  quarter: string
  state: string
  miles: number
}

export interface IftaStateLine {
  state: string
  miles: number
  gallons_consumed: number
  gallons_purchased: number
  net_taxable_gallons: number
  tax_rate: number
  surcharge: number
  tax_due: number
}

export interface IftaCalculation {
  quarter: string
  deadline: string
  total_miles: number
  total_gallons: number
  fleet_mpg: number
  net_tax_due: number
  states: IftaStateLine[]
  /** Whether the inputs exist to trust the total above. */
  readiness: {
    complete: boolean
    has_mileage: boolean
    has_fuel: boolean
    states_missing_rates: string[]
    blockers: string[]
  }
}

export interface RecurringDeduction {
  id: string
  driver_id: string | null
  label: string
  amount: number
  active: boolean
  /** 'carrier' applies to every driver; 'driver' overrides it for one. */
  scope: 'carrier' | 'driver'
}

export interface SettlementFuelEntry {
  id: number
  date: string | null
  station: string | null
  gallons: number
  price_per_gallon: number
  amount: number
}

export interface SettlementSuggestion {
  driver_name: string
  driver_phone: string
  period_start: string
  period_end: string
  loads: SettlementLoad[]
  deductions: SettlementDeduction[]
  gross_pay: number
  /** Computed from the driver's own commission_rate — not a house default. */
  dispatch_fee: number
  /** Percentage actually used, or null when the driver has no rate on file. */
  dispatch_fee_rate: number | null
  total_expenses: number
  net_pay: number
  load_count: number
  /** Real fleet-card fuel for the period, itemised. */
  fuel: {
    total: number
    gallons: number
    count: number
    entries: SettlementFuelEntry[]
  }
  /** Things the operator must act on, e.g. a driver with no commission rate. */
  warnings: string[]
  /** How the driver is paid (missing on older servers: dispatch_fee). */
  pay_type?: PayType
  pay_rate?: number | null
  /** "28% of load pay", "$0.65 a mile", "$1,200.00 a week"; null for a dispatch fee. */
  pay_label?: string | null
  /** The loads' own pay, before the driver's share. */
  load_gross?: number
  /** False when the carrier pays this driver's fleet-card fuel. */
  fuel_deducted?: boolean
}

export interface ApiStats {
  threads:   { total: number; auto_replied: number; pending: number }
  approvals: { pending: number }
  drivers:   { total: number; available: number; on_load: number; with_gps: number }
  trucks:    { total: number }
  loads:     { active: number; delivered: number; revenue: number }
}

/** One item in the operator activity feed (GET /operator/activity). */
export interface ActivityItem {
  id: number
  action: string
  kind: string          // approval | rate | ai | load | email | driver | event
  label: string
  detail: string | null
  actor: string | null
  entity_type: string | null
  entity_id: string | null
  created_at: string | null
}

export interface Plan {
  id: string
  name: string
  monthly_price: number
  yearly_price: number
  truck_range: string
  blurb: string
  features: string[]
}

export interface Subscription {
  tier: string
  status: string                    // active | past_due | canceled
  interval: string                  // monthly | yearly
  current_period_end: string | null
  days_remaining: number | null
  enforced: boolean
  needs_renewal: boolean
  plan: Plan | null
  billing_enabled: boolean
}

export interface SettlementIn {
  driver_id?: string
  driver_name: string
  driver_phone?: string
  truck_unit?: string
  carrier_name?: string
  period_start: string
  period_end: string
  loads: SettlementLoad[]
  deductions: SettlementDeduction[]
  gross_pay: number
  net_pay: number
  status?: string
  notes?: string
}

/** Paged list envelope used by /operator/agent-actions and /operator/failed-emails. */
export interface Pagination {
  page: number
  per_page: number
  total: number
  total_pages: number
  has_next: boolean
  has_prev: boolean
}

// ── ELD ──

export interface EldStatus {
  connected: boolean
  provider: string | null
  last_sync: string | null
  health: string | null
  features: string[]
}

export interface EldProvider {
  id: string
  name: string
  description: string | null
  logo_url: string | null
}

export interface FleetHos {
  driver_id: string
  driver_name: string
  status: string
  source: 'eld' | 'none'
  duty_status: 'driving' | 'on_duty' | 'sleeper' | 'off_duty' | string | null
  drive_remaining_min: number | null
  shift_remaining_min: number | null
  cycle_remaining_min: number | null
  break_remaining_min: number | null
  updated_at: string | null
  provider: string | null
  reason: string | null
  severity: 'ok' | 'warning' | 'critical' | 'violation' | 'unknown'
  can_drive: boolean | null
}

export interface TruckRouteStop { lat: number; lng: number; city: string; state: string }
export interface TruckRouteResponse {
  route: {
    totalMiles: number
    totalTimeMinutes: number
    stops: TruckRouteStop[]
    provider: string
  } | null
  provider: string | null
  reason: string | null
}

export interface HosClock {
  driver_id: string
  driver_name: string
  duty_status: string
  drive_remaining_seconds: number
  shift_remaining_seconds: number
  cycle_remaining_seconds: number
  last_updated: string | null
}

// ── Metrics ──

/**
 * Shape of GET /operator/metrics/summary.
 *
 * This was previously declared flat (`emails_processed`, `hours_saved`, …)
 * while the API has always returned it nested. `req<T>()` casts the JSON
 * without checking, so every field read as `undefined`, and the `?? 0`
 * fallbacks in the Analytics page turned "field does not exist" into a
 * displayed measurement of zero. The AI ROI panel had therefore never shown a
 * real number. Kept nested here so it matches the response it describes.
 */
export interface MetricsSummary {
  period: { start: string; end: string }
  emails: {
    total_processed: number
    auto_replied: number
    drafted: number
    escalated: number
    suppressed: number
    auto_reply_rate: number
  }
  performance: {
    median_reply_latency_ms: number
    avg_reply_latency_ms: number
    p95_reply_latency_ms: number
  }
  approvals: {
    total_drafts: number
    approved: number
    edited: number
    rejected: number
    approval_rate: number
  }
  loads: { booked_from_ai: number; total_revenue: number }
  cost: {
    total_llm_cost_usd: number
    total_sms_cost_usd: number
    total_cogs_usd: number
    cost_per_email_usd: number
    daily: { date: string; llm_cost_usd: number; sms_cost_usd: number }[]
  }
  roi: {
    hours_saved: number
    manual_baseline_hours_per_week: number
    automated_hours_per_week: number
  }
}

// ── Agent Audit Log ──

export interface AgentAction {
  id: number
  thread_id: string | null
  intent: string | null
  action: string | null
  confidence: number | null
  latency_ms: number | null
  cost_usd: number | null
  trace_id: string | null
  outbound_body: string | null
  fields_sent: Record<string, unknown> | null
  broker_verified: boolean | null
  created_at: string | null
}

// ── Failed Emails ──

export interface FailedEmail {
  id: number
  thread_id: string | null
  from_email: string | null
  subject: string | null
  error_type: string | null
  error_message: string | null
  attempts: number
  resolved: boolean
  created_at: string | null
  resolved_at: string | null
}

// ── Office staff ────────────────────────────────────────────────────────────

export type StaffRole = 'owner' | 'dispatcher' | 'driver_manager' | 'accountant' | 'read_only'

export interface TeamMember {
  user_id: string
  full_name: string
  email: string
  phone: string | null
  role: StaffRole
  is_active: boolean
  last_login_at: string | null
  is_you: boolean
}

export interface StaffInvite {
  id: string
  email: string
  full_name: string
  role: StaffRole
  created_at: string | null
  expires_at: string
  expired: boolean
}

export interface InviteCreated extends StaffInvite {
  email_sent: boolean
  invite_url: string
}

export interface TeamResponse {
  my_role: StaffRole | null
  members: TeamMember[]
  invites: StaffInvite[]
}

export interface InvitePreview {
  email: string
  full_name: string
  role: StaffRole
  carrier_name: string
  expires_at: string
  has_account: boolean
}

// ── Office staff pay ────────────────────────────────────────────────────────

export type StaffPayKind = 'salary' | 'hourly' | 'commission' | 'bonus' | 'reimbursement' | 'deduction'
export type StaffPayStatus = 'draft' | 'finalized' | 'paid'

export interface StaffPayLine {
  kind: StaffPayKind
  label: string
  quantity: number | null   // hours (hourly) or load total (commission)
  rate: number | null       // $/hr (hourly) or percent (commission)
  amount: number
  load_ids?: string[]
}

export interface StaffPayProfile {
  worker_type: '1099' | 'w2'
  weekly_salary: number | null
  hourly_rate: number | null
  commission_pct: number | null
  commission_scope: 'dispatched_by' | 'all_loads'
  notes: string | null
  tax_id_type: 'ssn' | 'ein' | null
  tax_id_last4: string | null
}

export type StaffPayProfileIn = Omit<StaffPayProfile, 'notes'> & { notes?: string | null }

export interface StaffPayMember {
  user_id: string
  full_name: string
  email: string
  role: StaffRole
  profile: StaffPayProfile | null
  ytd_paid: number
}

export interface StaffPayPreview {
  user_id: string
  employee_name: string
  worker_type: '1099' | 'w2'
  commission_scope: 'dispatched_by' | 'all_loads'
  lines: StaffPayLine[]
  loads: { id: string; load_number: string | null; route: string; date: string | null; status: string; rate: number }[]
}

export interface StaffPayStub {
  id: string
  user_id: string | null
  employee_name: string
  employee_email: string | null
  position: string | null          // role at the time, e.g. "Dispatcher"
  tax_id_masked: string | null     // "SSN xxx-xx-1234" — only the last four are ever stored
  ytd_paid_to_date: number | null  // paid this year up to and including this period
  worker_type: '1099' | 'w2'
  period_start: string
  period_end: string
  lines: StaffPayLine[]
  gross_pay: number
  deductions_total: number
  net_pay: number
  status: StaffPayStatus
  paid_at: string | null
  notes: string | null
  created_at: string | null
}

// --------------------------------------------------------------------------- //
// Invoices

export type InvoiceStatus = 'draft' | 'submitted' | 'factored' | 'paid' | 'disputed' | 'void'

export interface InvoiceBrief {
  id: string
  invoice_number: string
  status: InvoiceStatus
  total: number | null
  due_at: string | null
  overdue_days: number
  paid_at: string | null
}

export interface ApiInvoice {
  id: string
  invoice_number: string
  status: InvoiceStatus
  load_id: string
  load_number: string | null
  load_status: string | null
  route: string | null
  delivered_at: string | null
  bill_to_name: string | null
  bill_to_email: string | null
  bill_to_address: string | null
  reference: string | null
  lines: { label: string; amount: number; detail: string | null }[]
  linehaul: number | null
  fuel_surcharge: number | null
  detention_amount: number | null
  detention_detail: string | null
  lumper_amount: number | null
  tonu_amount: number | null
  other_amount: number | null
  other_label: string | null
  total: number
  factoring_company: string | null
  factoring_fee_pct: number | null
  factoring_fee: number | null
  net_amount: number | null
  terms_days: number | null
  created_at: string | null
  submitted_at: string | null
  sent_to: string | null
  due_at: string | null
  overdue_days: number
  factored_at: string | null
  paid_at: string | null
  paid_amount: number | null
  short_paid: number | null
  disputed_reason: string | null
  void_reason: string | null
  voided_at: string | null
  notes: string | null
  editable: boolean
  next: InvoiceStatus[]
  /** Set once the invoice has gone to QuickBooks Online. */
  quickbooks_id?: string | null
  quickbooks_payment_id?: string | null
}

export type InvoiceDocKind = 'ratecon' | 'bol' | 'pod' | 'lumper' | 'scale' | 'detention' | 'damage' | 'other'

export interface InvoiceDetail extends ApiInvoice {
  documents: { id: string; file_name: string; size: number | null; kind?: InvoiceDocKind; in_packet?: boolean }[]
  /** A proof of delivery is among the load's papers. */
  pod_on_file?: boolean
  /** Olink drafted it when the POD came in; nobody has made it by hand. */
  auto_drafted?: boolean
  /** What the PDF will print blank: company_address, company_mc_dot, company_phone, company_email, broker_address. */
  print_gaps?: string[]
  factoring_ready: boolean
  factoring_company_default: string | null
  factoring_email_default: string | null
  factoring_fee_pct_default: number | null
  mailbox_connected: boolean
}

type InvoiceBucket = 'draft' | 'open' | 'overdue' | 'factored' | 'disputed' | 'paid_30d'
export interface InvoiceList {
  invoices: ApiInvoice[]
  totals: Record<InvoiceBucket, number>
  counts: Record<InvoiceBucket, number>
}

export type InvoiceEdit = Partial<{
  linehaul: number | null
  fuel_surcharge: number | null
  detention_amount: number | null
  detention_detail: string | null
  lumper_amount: number | null
  tonu_amount: number | null
  other_amount: number | null
  other_label: string | null
  bill_to_name: string | null
  bill_to_email: string | null
  bill_to_address: string | null
  reference: string | null
  terms_days: number | null
  notes: string | null
  from_load: boolean
}>

export interface InvoiceSend {
  to?: string | null
  subject?: string | null
  message?: string | null
  document_ids: string[]
  factoring?: boolean
  factoring_fee_pct?: number | null
}

/** A polite payment reminder drafted for an invoice past its due date. Nothing goes out until someone sends it. */
export interface InvoiceFollowup {
  id: string
  invoice_id: string
  invoice_number: string
  load_id: string
  load_number: string | null
  bill_to_name: string | null
  total: number | null
  due_at: string | null
  overdue_days: number
  step: 1 | 2 | 3
  status: 'pending' | 'sent' | 'skipped'
  to: string | null
  subject: string
  body: string
  created_at: string | null
}

export interface InvoiceMark {
  status: Exclude<InvoiceStatus, 'draft'>
  paid_amount?: number | null
  paid_at?: string | null
  reason?: string | null
  factoring_fee_pct?: number | null
}

export interface BillingSettings {
  company_name: string
  mc_number: string | null
  dot_number: string | null
  address: string | null
  contact_email: string | null
  contact_phone: string | null
  invoice_prefix: string
  invoice_next_number: number
  invoice_terms_days: number
  remit_to: string | null
  factoring_company: string | null
  factoring_email: string | null
  factoring_fee_pct: number | null
  factoring_remit_to: string | null
  mailbox_connected: boolean
}

export type BillingSettingsInput = Partial<{
  invoice_prefix: string | null
  invoice_next_number: number | null
  invoice_terms_days: number | null
  remit_to: string | null
  factoring_company: string | null
  factoring_email: string | null
  factoring_fee_pct: number | null
  factoring_remit_to: string | null
}>

// --------------------------------------------------------------------------- //
// Brokers                                                                      //
// --------------------------------------------------------------------------- //

/** ok / warning / bad / not_found / error / not_configured (api/src/services/fmcsa.py). */
export type FmcsaStatus = 'ok' | 'warning' | 'bad' | 'not_found' | 'error' | 'not_configured'
export type BrokerVerification = 'pending' | 'verified' | 'blocked'

export interface BrokerFmcsa {
  status: FmcsaStatus
  reasons: string[]
  searched: string | null
  legal_name: string | null
  dba_name: string | null
  dot_number: string | null
  mc_number: string | null
  allowed_to_operate: boolean | null
  out_of_service: boolean | null
  out_of_service_date: string | null
  status_code: string | null
  /** A active, I inactive, N none. */
  broker_authority: string | null
  common_authority: string | null
  contract_authority: string | null
  bond_on_file: boolean | null
  city: string | null
  state: string | null
  phone: string | null
  complaint_count: number | null
  checked_at: string | null
}

export interface BrokerStats {
  loads: number
  open_loads: number
  revenue: number
  last_load_at: string | null
  paid_invoices: number
  /** Paid invoices only, not factored ones; null until one is paid. */
  avg_days_to_pay: number | null
  owed: number
  overdue: number
}

export interface ApiBroker {
  id: string
  company_name: string
  mc_number: string | null
  dot_number: string | null
  contact_name: string | null
  email: string | null
  phone: string | null
  billing_email: string | null
  billing_address: string | null
  payment_terms: number | null
  domains: string[]
  is_preferred: boolean
  is_blocked: boolean
  block_reason: string | null
  verification_status: BrokerVerification
  verified_at: string | null
  notes: string | null
  fmcsa: BrokerFmcsa | null
  created_at: string | null
  updated_at: string | null
  stats: BrokerStats
  /** On the list only: the loads that belong to this broker. */
  load_ids?: string[]
}

export interface ApiBrokerDetail extends ApiBroker {
  loads: {
    id: string; load_number: string | null; status: string; rate: number | null
    pickup_location: string | null; delivery_location: string | null; created_at: string | null
    invoice_status: string | null; invoice_number: string | null
  }[]
}

/** A broker seen on loads that isn't saved yet. */
export interface UnsavedBroker {
  key: string
  company_name: string | null
  email: string | null
  load_ids: string[]
  loads: number
  open_loads: number
  revenue: number
  last_load_at: string | null
}

export interface BrokerList {
  brokers: ApiBroker[]
  unsaved: UnsavedBroker[]
  /** False until the server has an FMCSA key; checks can't run before that. */
  fmcsa_ready: boolean
}

export interface BrokerInput {
  company_name: string
  mc_number?: string | null
  dot_number?: string | null
  contact_name?: string | null
  email?: string | null
  phone?: string | null
  billing_email?: string | null
  billing_address?: string | null
  payment_terms?: number | null
  domains?: string[]
  is_preferred?: boolean
  notes?: string | null
  check_fmcsa?: boolean
}

export type BrokerPatch = Partial<Omit<BrokerInput, 'check_fmcsa'>> & {
  verification_status?: BrokerVerification
  block_reason?: string | null
}

export interface LoadBroker {
  id: string
  company_name: string
  mc_number: string | null
  payment_terms: number | null
  verification_status: BrokerVerification
  is_blocked: boolean
  block_reason: string | null
  is_preferred: boolean
  fmcsa_status: FmcsaStatus | null
  fmcsa_checked_at: string | null
  fmcsa_reasons: string[]
}

// --------------------------------------------------------------------------- //
// Owner tools                                                                  //
// --------------------------------------------------------------------------- //

export type TruckCostCategory =
  | 'truck_payment' | 'insurance' | 'repair' | 'tires' | 'tolls' | 'permits' | 'parking' | 'registration' | 'other'
  | 'maintenance'  // only in the profit report: service log costs
export type CostRepeats = 'once' | 'weekly' | 'monthly'

export interface ProfitTotals {
  loads: number
  miles: number
  revenue: number
  driver_pay: number
  deductions: number
  factoring: number
  load_costs: number
  truck_costs: number
  /** Fleet-card fuel, shown for reference: drivers pay it back on their statements. */
  fuel: number
  /** Fleet-card fuel the carrier pays for its company drivers: a real cost. */
  fuel_cost?: number
  /** Salaried drivers' pay for the days in the period. */
  salaries?: number
  profit: number
  profit_per_mile: number | null
}

export interface ProfitTruckRow extends ProfitTotals {
  truck_id: string | null
  truck_unit: string | null
}

export interface ProfitLoadRow {
  id: string
  load_number: string | null
  pickup_location: string | null
  delivery_location: string | null
  pickup_time: string | null
  status: string
  truck_id: string | null
  truck_unit: string | null
  driver_id: string | null
  driver_name: string | null
  miles: number | null
  fee_rate: number | null
  pay_type?: PayType
  pay_rate?: number | null
  revenue: number
  driver_pay: number
  deductions: number
  factoring: number
  load_costs: number
  profit: number
  profit_per_mile: number | null
}

export type ProfitWarning =
  | { code: 'no_fee_rate'; drivers: string[] }
  | { code: 'no_pay_rate'; drivers: string[] }
  | { code: 'no_miles'; count: number }
  | { code: 'no_truck'; count: number }

export interface ProfitReport {
  period: { start: string; end: string }
  totals: ProfitTotals
  by_truck: ProfitTruckRow[]
  loads: ProfitLoadRow[]
  costs_by_category: { category: TruckCostCategory; amount: number }[]
  warnings: ProfitWarning[]
}

export interface TruckCost {
  id: string
  category: TruckCostCategory
  label: string | null
  amount: number
  repeats: CostRepeats
  starts_on: string
  ends_on: string | null
  truck_id: string | null
  truck_unit: string | null
  load_id: string | null
  load_number: string | null
  vendor: string | null
  notes: string | null
  created_at: string | null
  /** With a start and end date: the part of this cost inside them. */
  in_period?: number
}

export interface TruckCostList { costs: TruckCost[]; total: number }

export interface TruckCostInput {
  category: TruckCostCategory
  amount: number
  starts_on: string
  repeats?: CostRepeats
  ends_on?: string | null
  truck_id?: string | null
  load_id?: string | null
  label?: string | null
  vendor?: string | null
  notes?: string | null
}

export type ServiceKind = 'oil_change' | 'pm_service' | 'tires' | 'brakes' | 'inspection' | 'repair' | 'other'

export interface ServiceRecord {
  id: string
  service: ServiceKind
  label: string | null
  performed_on: string
  truck_id: string | null
  truck_unit: string | null
  trailer_id: string | null
  trailer_unit: string | null
  odometer_miles: number | null
  cost: number | null
  vendor: string | null
  notes: string | null
  next_due_on: string | null
  next_due_miles: number | null
  created_at: string | null
}

export interface ServiceInput {
  service: ServiceKind
  performed_on: string
  truck_id?: string | null
  trailer_id?: string | null
  label?: string | null
  odometer_miles?: number | null
  cost?: number | null
  vendor?: string | null
  notes?: string | null
  next_due_on?: string | null
  next_due_miles?: number | null
}

export type RenewalKind =
  | 'cdl' | 'medical_card' | 'registration_truck' | 'registration_trailer'
  | 'inspection_truck' | 'inspection_trailer' | 'insurance' | 'maintenance'
export type RenewalState = 'overdue' | 'soon' | 'missing' | 'later'

export interface RenewalItem {
  key: string
  kind: RenewalKind
  subject_type: 'driver' | 'truck' | 'trailer' | 'carrier'
  subject_id: string
  subject: string
  service: ServiceKind | null
  record_id: string | null
  due_on: string | null
  days_left: number | null
  state: RenewalState
}

export interface RenewalList {
  today: string
  insurance_expiry: string | null
  counts: Record<RenewalState, number>
  items: RenewalItem[]
}

/** Which mailbox Dispatch reads. "problem" is "login" or "connect" when the last check failed. */
export interface MailboxStatus {
  provider: 'gmail' | 'outlook' | 'imap' | string
  connected: boolean
  address: string | null
  last_checked_at: string | null
  problem: 'login' | 'connect' | null | string
  imap_host?: string | null
  smtp_host?: string | null
  presets?: string[]
  imap_available?: boolean
  outlook_available?: boolean
}

export interface AccountingStatus {
  provider: 'quickbooks' | null | string
  connected: boolean
  company_name: string | null
  connected_at: string | null
  last_sync_at: string | null
  /** When Dispatch last asked QuickBooks which invoices are paid (about hourly). */
  payments_checked_at?: string | null
  problem: 'login' | 'sync' | null | string
  available: boolean
  sandbox?: boolean
}

export interface QuickbooksSendResult {
  invoice: ApiInvoice
  quickbooks: {
    id: string
    result: 'created' | 'updated' | 'has_payments' | string
    balance: number | null
    payment_recorded: number | null
  }
}

export interface ImapConnect {
  address: string
  password: string
  username?: string
  imap_host?: string
  smtp_host?: string
  smtp_port?: number
}
