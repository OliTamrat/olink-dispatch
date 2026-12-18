/**
 * Olink Driver API client — all endpoints verified against driver_api.py.
 */

import axios, { type AxiosInstance } from 'axios'
import * as SecureStore from 'expo-secure-store'
import { Linking, Platform } from 'react-native'

const API_URL = 'https://olink-dispatch-api-77787515848.us-east1.run.app'

let _client: AxiosInstance | null = null

/**
 * Driver tokens last 30 days. The app used to never renew them, so after a
 * month every call failed with 401 and the app read like it had no signal:
 * "No load right now", and Go Offline answering "Could not reach dispatch".
 *
 * Now the token is renewed once it is past REFRESH_AFTER_DAYS old (any call
 * does it, at most once at a time), and a 401 signs the driver out with a
 * plain message instead of failing silently.
 */
const REFRESH_WHEN_DAYS_LEFT = 23
let refreshing: Promise<void> | null = null
let onSessionExpired: (() => void) | null = null

/** The root layout registers this: send the driver to sign-in with a message. */
export function setSessionExpiredHandler(fn: (() => void) | null) { onSessionExpired = fn }

/** Seconds-since-epoch expiry from a JWT, or null if it cannot be read. */
export function tokenExpiry(token: string): number | null {
  try {
    const part = token.split('.')[1]
    const json = JSON.parse(globalThis.atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=')))
    return typeof json.exp === 'number' ? json.exp : null
  } catch { return null }
}

async function refreshIfOld(token: string) {
  const exp = tokenExpiry(token)
  if (!exp || exp - Date.now() / 1000 > REFRESH_WHEN_DAYS_LEFT * 86400) return
  if (!refreshing) {
    refreshing = (async () => {
      try {
        const { data } = await axios.post(`${API_URL}/driver/auth/refresh`, null, {
          timeout: 15000, headers: { Authorization: `Bearer ${token}` },
        })
        if (data?.access_token) await SecureStore.setItemAsync('olink_token', data.access_token)
      } catch {
        // Offline or already expired: the call goes ahead with the old token,
        // and a 401 from it signs the driver out below.
      } finally { refreshing = null }
    })()
  }
  await refreshing
}

function getClient(): AxiosInstance {
  if (_client) return _client
  _client = axios.create({ baseURL: API_URL, timeout: 15000, headers: { 'Content-Type': 'application/json' } })
  _client.interceptors.request.use(async (config) => {
    try {
      let t = await SecureStore.getItemAsync('olink_token')
      if (t && !String(config.url || '').startsWith('/driver/auth/')) {
        await refreshIfOld(t)
        t = await SecureStore.getItemAsync('olink_token')
      }
      if (t) config.headers.Authorization = `Bearer ${t}`
    } catch {}
    return config
  })
  _client.interceptors.response.use(undefined, async (error) => {
    const url = String(error?.config?.url || '')
    // 404 "Driver not found" is what servers before the 401 fix answer for a
    // token whose driver is gone; it is the same dead session.
    const dead = error?.response?.status === 401
      || (error?.response?.status === 404 && error?.response?.data?.detail === 'Driver not found')
    // Only a call that carried a token can have an expired sign-in. A call made
    // before the first sign-in (Home mounting under the onboarding redirect)
    // must not tell a new driver their sign-in expired.
    const hadToken = !!(error?.config?.headers?.Authorization)
    if (dead && hadToken && !url.startsWith('/driver/auth/')) {
      try {
        await SecureStore.deleteItemAsync('olink_token')
        await SecureStore.deleteItemAsync('olink_role')
        await SecureStore.deleteItemAsync('olink_driver_id')
      } catch {}
      onSessionExpired?.()
    }
    return Promise.reject(error)
  })
  return _client
}

/**
 * Words for a failed call: no signal, signed out, or dispatch's server
 * answered with an error. Telling "no signal" apart from "server error"
 * matters — a driver can fix the first by moving, not the second.
 */
export function failureKind(error: unknown): 'offline' | 'signed_out' | 'server' {
  const e = error as { response?: { status?: number; data?: { detail?: unknown } } }
  if (!e?.response) return 'offline'
  const r = e.response as { status?: number; data?: { detail?: unknown } }
  if (r.status === 401 || (r.status === 404 && r.data?.detail === 'Driver not found')) return 'signed_out'
  return 'server'
}

function normalizePhone(phone: string): string {
  const d = phone.replace(/\D/g, '')
  if (d.length === 10) return `+1${d}`
  if (d.length === 11 && d.startsWith('1')) return `+${d}`
  return phone.startsWith('+') ? phone : `+${d}`
}

// ── Auth ──

export const requestOtp = async (phone: string) => (await getClient().post('/driver/auth/send-code', { phone: normalizePhone(phone) })).data
export const verifyOtp = async (phone: string, code: string) => {
  const { data } = await getClient().post<{ access_token: string; driver_id: string }>('/driver/auth/verify', { phone: normalizePhone(phone), code })
  await SecureStore.setItemAsync('olink_token', data.access_token)
  await SecureStore.setItemAsync('olink_role', 'driver')
  await SecureStore.setItemAsync('olink_driver_id', data.driver_id)
  return data
}
export const isAuthenticated = async () => { try { return !!(await SecureStore.getItemAsync('olink_token')) } catch { return false } }
export const logout = async () => {
  try { await getClient().post('/driver/auth/logout') } catch {}
  try { await SecureStore.deleteItemAsync('olink_token'); await SecureStore.deleteItemAsync('olink_role'); await SecureStore.deleteItemAsync('olink_driver_id') } catch {}
  _client = null
}

// ── Types ──

export interface DriverLoad {
  id: string; load_number: string | null; status: string
  pickup_location: string | null; delivery_location: string | null
  pickup_time: string | null; delivery_time: string | null
  commodity: string | null; weight_lbs: number | null
  rate: number | null; miles: number | null
  driver_instructions: string | null
  broker_name: string | null; broker_email: string | null; broker_phone: string | null
}

export interface DriverProfile {
  id: string; full_name: string; phone: string; email: string | null
  cdl_number: string | null; cdl_state: string | null; cdl_expiry: string | null
  status: string; preferred_language: string; truck_unit: string | null
  tax_id_masked?: string | null   // "SSN xxx-xx-1234" — only the last four exist
}

export interface Settlement {
  id: string; period_start: string; period_end: string
  gross_pay: number; net_pay: number; status: string
  loads: any[]; deductions: any[]
  truck_unit?: string | null; notes?: string | null
}

/** The carrier's business details, printed on settlement statements. */
export interface CarrierInfo {
  name: string; address: string | null; phone: string | null; email: string | null
  mc_number: string | null; dot_number: string | null
  /** The carrier's own logo (a signed link) and colour; null means Dispatch's defaults. */
  logo_url?: string | null; brand_color?: string | null
}

export interface FuelEntry {
  id: number; date: string | null; gallons: number; amount: number
  price_per_gallon: number; odometer_miles: number | null
  station: string | null; fleet_card: boolean
  /** Signed URL of the receipt photo, or null when none was attached. */
  receipt_url?: string | null
}

// ── Driver Load ──

/** GET /driver/load */
export const getCurrentLoad = async (): Promise<DriverLoad | null> => { try { return (await getClient().get('/driver/load')).data?.load || null } catch { return null } }

/**
 * Same as getCurrentLoad, but a failed request throws instead of reading as
 * "no load". Home uses it so a driver with no signal sees "Offline", not
 * "No load right now".
 */
export const getCurrentLoadOrThrow = async (): Promise<DriverLoad | null> => (await getClient().get('/driver/load')).data?.load || null

/** POST /driver/load/status */
export const updateLoadStatus = async (driverStatus: string) => (await getClient().post('/driver/load/status', { driver_status: driverStatus })).data

/** GET /driver/loads/history — completed/delivered loads */
export const getLoadHistory = async (): Promise<DriverLoad[]> => { try { const d = (await getClient().get('/driver/loads/history')).data; return Array.isArray(d) ? d : [] } catch { return [] } }

/**
 * GET /driver/loads/active — every unfinished load, soonest pickup first.
 * Falls back to the single current load against an API that predates it, so
 * an app update never shows an empty Loads tab while a load is live.
 */
export const getActiveLoads = async (): Promise<DriverLoad[]> => {
  try {
    const d = (await getClient().get('/driver/loads/active')).data
    if (Array.isArray(d)) return d
  } catch {}
  const current = await getCurrentLoad()
  return current ? [current] : []
}

/** GET /driver/loads/:id — specific load by ID (active or delivered) */
export const getLoadById = async (id: string): Promise<DriverLoad | null> => { try { return (await getClient().get(`/driver/loads/${id}`)).data?.load || null } catch { return null } }

/** The stop Home's peek is about, with road distance/time when Google found a route. */
export interface NextStop {
  load_id: string | null
  stop?: 'pickup' | 'delivery'
  address?: string | null
  appointment?: string | null
  at_stop?: boolean
  route?: {
    distance_miles: number
    duration_min: number
    points: [number, number][]
    dest: [number, number]
  } | null
}

/** GET /driver/load/next-stop — null on failure (the peek then shows the appointment alone). */
export const getNextStop = async (lat?: number, lng?: number): Promise<NextStop | null> => {
  try {
    return (await getClient().get('/driver/load/next-stop', { params: lat != null && lng != null ? { lat, lng } : {} })).data
  } catch { return null }
}

// ── Push Token ──

/** POST /driver/push-token — register Expo push notification token */
/** Ask for this driver account and its personal data to be deleted (App Store 5.1.1(v)).
 *  The carrier and Olink support complete it within `complete_within_days`. Throws on failure. */
export const requestAccountDeletion = async (reason?: string): Promise<{ status: string; complete_within_days: number }> =>
  (await getClient().post('/driver/account/delete-request', { reason: reason || null })).data
export const registerPushToken = async (token: string) => { try { await getClient().post('/driver/push-token', { token }) } catch {} }

// ── Location ──

/** POST /driver/location — API expects { lat, lng, heading, speed_mph, load_status } */
export const reportLocation = async (lat: number, lng: number, heading?: number, speedMph?: number, loadStatus?: string) =>
  (await getClient().post('/driver/location', { lat, lng, heading: heading ?? null, speed_mph: speedMph ?? null, load_status: loadStatus ?? null })).data

// ── Profile ──

/**
 * Set the driver's duty status.
 *
 * The Home screen's Go Online/Offline toggle used to flip local state only, so
 * a driver who went offline was still shown as available to dispatch — and the
 * toggle reset to online on every launch.
 */
export const setDutyStatus = async (status: 'available' | 'off_duty'): Promise<void> => {
  await getClient().post('/driver/status', { status })
}

/** Hours of Service clocks. `source: 'none'` means no ELD reading — never a guess. */
export interface Hos {
  source: 'eld' | 'none'
  duty_status: string | null
  drive_remaining_min: number | null
  shift_remaining_min: number | null
  cycle_remaining_min: number | null
  break_remaining_min: number | null
  updated_at: string | null
  provider: string | null
  reason: string | null
  severity: 'ok' | 'warning' | 'critical' | 'violation' | 'unknown'
  can_drive: boolean | null
  limits: { drive_min: number; shift_min: number; break_min: number }
}

/** GET /driver/hos */
export const getHos = async (): Promise<Hos | null> => {
  try { return (await getClient().get('/driver/hos')).data } catch { return null }
}

/** GET /driver/me */
export const getDriverProfile = async (): Promise<DriverProfile | null> => { try { return (await getClient().get('/driver/me')).data } catch { return null } }

// ── Settlements ──

/** GET /driver/settlements */
export const getCarrierInfo = async (): Promise<CarrierInfo | null> => { try { return (await getClient().get('/driver/carrier')).data } catch { return null } }
export const getSettlements = async (): Promise<Settlement[]> => { try { return (await getClient().get('/driver/settlements')).data || [] } catch { return [] } }

// ── Pay summary ──

export interface PayWeek {
  gross: number; dispatch_fee: number; dispatch_fee_rate: number | null
  fuel: number; fuel_count: number; other_deductions: number; net: number
  loads: number; delivered: number; miles: number
}

/** This week's estimate and the change from last week, computed by the API with the settlement waterfall. */
export interface PaySummary {
  week_start: string; week_end: string; pays_on: string
  this_week: PayWeek; last_week: PayWeek
  change: number
  fee_rate_missing: boolean
  week_loads: Pick<DriverLoad, 'id' | 'load_number' | 'pickup_location' | 'delivery_location' | 'pickup_time' | 'delivery_time' | 'rate' | 'miles' | 'status'>[]
}

/** GET /driver/pay/summary — null when it cannot be reached. */
export const getPaySummary = async (): Promise<PaySummary | null> => {
  try { return (await getClient().get('/driver/pay/summary')).data } catch { return null }
}

// ── Brief (ADR-0020) ──

/** The day or week brief: every number in it was computed by the API; the model only phrased it. */
export interface DriverBrief {
  period: 'day' | 'week'
  lang: 'en' | 'es'
  text: string
  points: { tone: 'good' | 'risk' | 'next' | 'info'; text: string }[]
  sources: string[]
  written_by_model: boolean
  generated_at: string
}

/** GET /driver/brief — null when it cannot be reached (the card then hides). */
export const getBrief = async (period: 'day' | 'week', lang: string, refresh = false): Promise<DriverBrief | null> => {
  try {
    return (await getClient().get('/driver/brief', { params: { period, lang, ...(refresh ? { refresh: true } : {}) } })).data
  } catch { return null }
}

// ── Fuel Entries ──

/** GET /driver/fuel-entries — returns plain array */
export const getFuelEntries = async (): Promise<FuelEntry[]> => { try { const d = (await getClient().get('/driver/fuel-entries')).data; return Array.isArray(d) ? d : [] } catch { return [] } }

/** POST /driver/fuel-entries */
export const createFuelEntry = async (entry: { date: string; gallons: number; price_per_gallon: number; odometer_miles?: number; station?: string; fleet_card?: boolean }) =>
  (await getClient().post('/driver/fuel-entries', entry)).data

/** POST /driver/fuel-entries/:id/receipt — upload receipt photo */
export const uploadFuelReceipt = async (entryId: number, uri: string): Promise<{ receipt_url: string }> => {
  const formData = new FormData()
  formData.append('file', { uri, name: `receipt_${entryId}.jpg`, type: 'image/jpeg' } as unknown as Blob)
  return (await getClient().post(`/driver/fuel-entries/${entryId}/receipt`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  })).data
}

/**
 * Attach a proof-of-delivery photo to a load.
 *
 * POD is what gets the driver paid and what defends the carrier in a dispute,
 * so the caller must await this before telling the driver it succeeded.
 */
export const uploadPod = async (loadId: string, uri: string): Promise<{ pod_url: string }> => {
  const formData = new FormData()
  formData.append('file', { uri, name: `pod_${loadId}.jpg`, type: 'image/jpeg' } as unknown as Blob)
  return (await getClient().post(`/driver/load/${loadId}/pod`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  })).data
}

/** A document filed against a load, as the operator's list shows it. */
export interface LoadDocument {
  id: string
  file_name: string
  /** What the driver filed it as (pod, bol, …); "other" for operator uploads. */
  doc_type?: DriverDocType
  content_type: string | null
  file_size_bytes: number | null
  created_at: string | null
  url: string
}

export type DriverDocType =
  | 'pod' | 'bol' | 'lumper' | 'scale' | 'detention' | 'damage' | 'other'

/** GET /driver/load/{id}/documents — what is already on file. */
export const getLoadDocuments = async (loadId: string): Promise<LoadDocument[]> => {
  try {
    const d = (await getClient().get(`/driver/load/${loadId}/documents`)).data
    return Array.isArray(d) ? d : []
  } catch {
    return []
  }
}

/**
 * Upload any load document from the truck, at any time.
 *
 * The POD used to be filable only from the "Complete Delivery" prompt, so a
 * driver who skipped it, lost signal, or hit a failed upload had no way back —
 * and the POD is what the carrier bills against. This has no status or timing
 * condition on purpose.
 */
export const uploadLoadDocument = async (
  loadId: string,
  uri: string,
  docType: DriverDocType = 'other',
  mimeType = 'image/jpeg',
): Promise<LoadDocument> => {
  const ext = mimeType === 'application/pdf' ? 'pdf' : 'jpg'
  const formData = new FormData()
  formData.append('file', {
    uri,
    name: `${docType}_${Date.now()}.${ext}`,
    type: mimeType,
  } as unknown as Blob)
  return (
    await getClient().post(
      `/driver/load/${loadId}/documents?doc_type=${docType}`,
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } },
    )
  ).data
}

// ── Navigation helpers ──

export function navigateTo(address: string) {
  const encoded = encodeURIComponent(address)
  const url = Platform.select({
    ios: `maps://app?daddr=${encoded}&dirflg=d`,
    android: `google.navigation:q=${encoded}&mode=d`,
    default: `https://www.google.com/maps/dir/?api=1&destination=${encoded}&travelmode=driving`,
  })
  Linking.openURL(url!)
}

export function callNumber(phone: string) { Linking.openURL(`tel:${phone.replace(/\s/g, '')}`) }
export function sendEmail(email: string, subject?: string) {
  const url = subject ? `mailto:${email}?subject=${encodeURIComponent(subject)}` : `mailto:${email}`
  Linking.openURL(url)
}

/** HTTP status of a failed call, for the error message (helps support see what failed). */
export function failureCode(error: unknown): number | null {
  return (error as { response?: { status?: number } })?.response?.status ?? null
}
