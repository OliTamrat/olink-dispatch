'use client'

const BASE = '/api/proxy'

function token(): string {
  if (typeof window === 'undefined') return ''
  return localStorage.getItem('driver_token') ?? ''
}

async function req<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(token() ? { Authorization: `Bearer ${token()}` } : {}),
      ...(opts.headers ?? {}),
    },
  })
  if (res.status === 401) {
    localStorage.removeItem('driver_token')
    localStorage.removeItem('driver_info')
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
  sendCode: (phone: string) =>
    req<{ sent: boolean }>('/driver/auth/send-code', {
      method: 'POST',
      body: JSON.stringify({ phone }),
    }),

  verify: (phone: string, code: string) =>
    req<{ access_token: string; driver_id: string; full_name: string; preferred_language: string }>(
      '/driver/auth/verify',
      { method: 'POST', body: JSON.stringify({ phone, code }) }
    ),

  refreshToken: () =>
    req<{ access_token: string }>('/driver/auth/refresh', { method: 'POST' }),

  me: () => req<DriverProfile>('/driver/me'),

  /** The driver's own carrier: name, dispatch phone, MC/DOT. */
  carrier: () => req<CarrierInfo>('/driver/carrier'),

  updateLocation: (loc: LocationPayload) =>
    req<{ ok: boolean }>('/driver/location', {
      method: 'POST',
      body: JSON.stringify(loc),
    }),

  updateStatus: (status: string) =>
    req<{ ok: boolean; status: string }>('/driver/status', {
      method: 'POST',
      body: JSON.stringify({ status }),
    }),

  getLoad: () => req<{ load: LoadDetail | null }>('/driver/load'),

  updateLoadStatus: (driver_status: string) =>
    req<{ ok: boolean; updated: boolean; load_status?: string }>('/driver/load/status', {
      method: 'POST',
      body: JSON.stringify({ driver_status }),
    }),

  getSettlements: () => req<Settlement[]>('/driver/settlements'),

  logFuelEntry: (entry: FuelEntryPayload) =>
    req<{ ok: boolean; id: number }>('/driver/fuel-entries', {
      method: 'POST',
      body: JSON.stringify(entry),
    }),
}

export interface DriverProfile {
  id: string
  full_name: string
  phone: string
  status: string
  preferred_language: string
  truck_unit: string | null
  cdl_number: string | null
  cdl_state: string | null
  cdl_expiry: string | null
}

export interface CarrierInfo {
  name: string
  address: string | null
  phone: string | null
  email: string | null
  mc_number: string | null
  dot_number: string | null
}

export interface LocationPayload {
  lat: number
  lng: number
  heading?: number
  speed_mph?: number
  load_status?: string
}

export interface LoadDetail {
  id: string
  load_number: string | null
  broker_name: string | null
  broker_email: string | null
  pickup_location: string | null
  pickup_time: string | null
  delivery_location: string | null
  delivery_time: string | null
  commodity: string | null
  weight_lbs: number | null
  status: string
  driver_instructions: string | null
}

export interface FuelEntryPayload {
  date: string
  gallons: number
  price_per_gallon: number
  odometer_miles?: number | null
  station?: string | null
  fleet_card: boolean
}

export interface Settlement {
  id: string
  period_start: string | null
  period_end: string | null
  gross_pay: number
  net_pay: number
  status: string
  truck_unit: string | null
  loads: Array<{ route?: string; pickDate?: string; delDate?: string; amount?: number }>
  deductions: Array<{ label?: string; amount?: number }>
  notes: string | null
}
