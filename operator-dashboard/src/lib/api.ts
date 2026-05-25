'use client'

const BASE = '/api/proxy'

function token() {
  if (typeof window === 'undefined') return ''
  return localStorage.getItem('olink_token') ?? ''
}

async function req<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: {
      'Authorization': `Bearer ${token()}`,
      'Content-Type': 'application/json',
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
    throw new Error((err as { detail?: string }).detail ?? `HTTP ${res.status}`)
  }
  return res.json()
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
  }) => req<{ access_token: string; carrier_id: string; user_id: string; role: string }>(
    '/auth/register', { method: 'POST', body: JSON.stringify(body) }
  ),

  me: () => req<{ email: string; full_name: string; carrier_name: string }>('/auth/me'),

  inbox:        () => req<Thread[]>('/operator/inbox'),
  threadDetail: (id: string) => req<ThreadDetail>(`/operator/inbox/${id}`),
  approvals:    () => req<Approval[]>('/operator/approvals'),
  drivers:      () => req<ApiDriver[]>('/operator/drivers'),

  approve: (id: string) => req(`/operator/approvals/${id}/approve`, { method: 'POST', body: '{}' }),
  reject:  (id: string) => req(`/operator/approvals/${id}/reject`,  { method: 'POST', body: '{}' }),
  edit:    (id: string, edited_reply: string) =>
    req(`/operator/approvals/${id}/edit`, { method: 'POST', body: JSON.stringify({ edited_reply }) }),

  inviteDriver: (id: string) => req(`/operator/drivers/${id}/invite`, { method: 'POST', body: '{}' }),

  carrier: {
    get: () => req<{
      id: string; name: string; mc_number: string | null; dot_number: string | null
      contact_email: string | null; contact_phone: string | null
      email_address: string | null; address: string | null
      email_provider: string; gmail_connected: boolean; subscription_tier: string
    }>('/operator/carrier'),
    update: (body: Partial<{ name: string; mc_number: string; dot_number: string; contact_email: string; contact_phone: string; email_address: string; address: string }>) =>
      req('/operator/carrier', { method: 'PUT', body: JSON.stringify(body) }),
  },

  loads:   (status?: string) => req<ApiLoad[]>(`/operator/loads${status ? `?status=${status}` : ''}`),
  load:    (id: string) => req<ApiLoad>(`/operator/loads/${id}`),
  trucks:  () => req<ApiTruck[]>('/operator/trucks'),
  stats:   () => req<ApiStats>('/operator/stats'),
  simulateEmail: (body: { from_email: string; subject: string; body: string }) =>
    req<{ status: string; intent: string; confidence: number; queued: boolean }>('/operator/simulate-email', { method: 'POST', body: JSON.stringify(body) }),

  settlements: {
    list:    () => req<ApiSettlement[]>('/operator/settlements'),
    create:  (body: SettlementIn) => req<ApiSettlement>('/operator/settlements', { method: 'POST', body: JSON.stringify(body) }),
    get:     (id: string) => req<ApiSettlement>(`/operator/settlements/${id}`),
    update:  (id: string, body: SettlementIn) => req<ApiSettlement>(`/operator/settlements/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
    delete:  (id: string) => req<{ status: string }>(`/operator/settlements/${id}`, { method: 'DELETE' }),
    suggest: (driver_id: string, period_start: string, period_end: string) =>
      req<SettlementSuggestion>(`/operator/settlements/suggest?driver_id=${driver_id}&period_start=${period_start}&period_end=${period_end}`),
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
  driver_name: string | null
  driver_id: string | null
  driver_instructions: string | null
  special_requirements: string | null
  created_at: string
  updated_at?: string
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
}

export interface Approval {
  id: string
  thread_id: string
  broker_email: string | null
  subject: string | null
  intent: string | null
  draft_reply: string | null
  action_summary: string | null
  context: { intent?: string; body_preview?: string } | null
  created_at: string | null
}

export interface ApiSettlement {
  id: string
  carrier_id: string
  driver_id: string | null
  driver_name: string
  driver_phone: string | null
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

export interface SettlementSuggestion {
  driver_name: string
  driver_phone: string
  period_start: string
  period_end: string
  loads: SettlementLoad[]
  deductions: SettlementDeduction[]
  gross_pay: number
  net_pay: number
  load_count: number
}

export interface ApiStats {
  threads:   { total: number; auto_replied: number; pending: number }
  approvals: { pending: number }
  drivers:   { total: number; available: number; on_load: number; with_gps: number }
  trucks:    { total: number }
  loads:     { active: number; delivered: number; revenue: number }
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
