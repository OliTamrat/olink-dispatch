/**
 * Typed API client for Olink Dispatch — shared between Driver and Dispatch apps.
 *
 * Base URL points to Cloud Run API.
 * Auth tokens managed via SecureStore.
 */

import axios, { type AxiosInstance } from 'axios'
import * as SecureStore from 'expo-secure-store'

const API_URL = 'https://olink-dispatch-api-77787515848.us-east1.run.app'

let _client: AxiosInstance | null = null

function getClient(): AxiosInstance {
  if (_client) return _client
  _client = axios.create({
    baseURL: API_URL,
    timeout: 15000,
    headers: { 'Content-Type': 'application/json' },
  })

  // Attach token to every request
  _client.interceptors.request.use(async (config) => {
    const token = await SecureStore.getItemAsync('olink_token')
    if (token) config.headers.Authorization = `Bearer ${token}`
    return config
  })

  return _client
}

// ── Auth ────────────────────────────────────────────────────────────────────

export async function login(email: string, password: string) {
  const { data } = await getClient().post<{
    access_token: string; role: string; carrier_id: string
  }>('/auth/token', new URLSearchParams({ username: email, password }).toString(), {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  })
  await SecureStore.setItemAsync('olink_token', data.access_token)
  await SecureStore.setItemAsync('olink_role', data.role)
  return data
}

export async function requestOtp(phone: string) {
  const { data } = await getClient().post<{ sent: boolean }>('/driver/auth/send-code', { phone })
  return data
}

export async function verifyOtp(phone: string, code: string) {
  const { data } = await getClient().post<{
    access_token: string; driver_id: string; full_name: string; preferred_language: string
  }>('/driver/auth/verify', { phone, code })
  await SecureStore.setItemAsync('olink_token', data.access_token)
  await SecureStore.setItemAsync('olink_role', 'driver')
  return data
}

export async function getMe() {
  const { data } = await getClient().get<{
    email: string; full_name: string; carrier_name: string
  }>('/auth/me')
  return data
}

export async function logout() {
  await SecureStore.deleteItemAsync('olink_token')
  await SecureStore.deleteItemAsync('olink_role')
  _client = null
}

export async function getStoredRole(): Promise<string | null> {
  return SecureStore.getItemAsync('olink_role')
}

export async function isAuthenticated(): Promise<boolean> {
  const token = await SecureStore.getItemAsync('olink_token')
  return !!token
}

// ── Operator Endpoints ──────────────────────────────────────────────────────

/** Extracted load fields the LoadAgent parsed from a broker email. */
export interface ApprovalLoadData {
  origin_city?: string
  destination_city?: string
  pickup_date?: string
  delivery_date?: string
  rate_usd?: number
  rate_per_mile?: number
  miles?: number
  commodity?: string
  trailer_type?: string
  weight_lbs?: number
  load_number?: string
  special_instructions?: string
}

/** Carrier's historical rates on this lane — the rate-analysis benchmark. */
export interface ApprovalLaneHistory {
  load_count: number
  avg_rate?: number
  min_rate?: number
  max_rate?: number
}

export interface ApprovalContext {
  intent?: string
  body_preview?: string
  load_data?: ApprovalLoadData
  lane_history?: ApprovalLaneHistory
  counter_rate?: number
  available_drivers?: { id: string; name: string; phone: string }[]
}

/** A pending approval-queue item (GET /operator/approvals). */
export interface Approval {
  id: string
  thread_id?: string
  broker_email: string | null
  subject: string | null
  intent: string | null
  draft_reply: string | null
  action_summary: string | null
  context: ApprovalContext | null
  status?: string
  created_at: string | null
}

export async function getDashboardStats() {
  const { data } = await getClient().get('/operator/dashboard/stats')
  return data
}

export async function getApprovals() {
  const { data } = await getClient().get<Approval[]>('/operator/approvals')
  return data
}

export async function approveItem(id: string) {
  const { data } = await getClient().post(`/operator/approvals/${id}/approve`, {})
  return data
}

export async function rejectItem(id: string) {
  const { data } = await getClient().post(`/operator/approvals/${id}/reject`, {})
  return data
}

/** Send an operator-edited version of the AI draft (persists what was sent). */
export async function editApproval(id: string, editedReply: string, operatorId = 'operator') {
  const { data } = await getClient().post(`/operator/approvals/${id}/edit`, {
    edited_reply: editedReply,
    operator_id: operatorId,
  })
  return data
}

/** Ask the AI to re-draft as a polite counter-offer at `rate`. Returns the new
 *  draft — not yet sent; send it via editApproval (which persists what goes out). */
export async function counterOffer(id: string, rate: number): Promise<{ draft_reply: string; approval_id: string }> {
  const { data } = await getClient().post<{ draft_reply: string; approval_id: string }>(
    `/operator/approvals/${id}/counter`,
    { counter_rate: rate },
  )
  return data
}

export async function getInbox() {
  const { data } = await getClient().get('/operator/inbox')
  return data
}

export async function getDrivers() {
  const { data } = await getClient().get('/operator/drivers')
  return data
}

export async function getTrucks() {
  const { data } = await getClient().get('/operator/trucks')
  return data
}

export async function getLoads() {
  const { data } = await getClient().get('/operator/loads')
  return data
}

export async function assignDriver(loadId: string, driverId: string) {
  const { data } = await getClient().patch(`/operator/loads/${loadId}/assign`, { driver_id: driverId })
  return data
}

export async function searchLoads(query: string) {
  const { data } = await getClient().post('/operator/loads/search', { query })
  return data
}

export async function searchBid(cacheId: string, bidRate?: number, send?: boolean) {
  const { data } = await getClient().post('/operator/loads/search/bid', {
    cache_id: cacheId, bid_rate: bidRate, send_immediately: send,
  })
  return data
}

export async function getCarrier() {
  const { data } = await getClient().get('/operator/carrier')
  return data
}

/** One item in the Command "Recent Activity" feed (from the audit log). */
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

export async function getActivity(limit = 25): Promise<ActivityItem[]> {
  const { data } = await getClient().get<ActivityItem[]>('/operator/activity', { params: { limit } })
  return data
}

// ── Driver Endpoints ────────────────────────────────────────────────────────

/** Backend exposes a single active load at GET /driver/load → { load }. */
export async function getCurrentLoad() {
  const { data } = await getClient().get<{ load: any | null }>('/driver/load')
  return data.load
}

/**
 * The Loads screen renders a list; the backend currently tracks one active
 * load per driver. Normalize to an array so the UI works unchanged, and so a
 * future GET /driver/loads (history) can drop in without screen changes.
 */
export async function getDriverLoads() {
  const load = await getCurrentLoad()
  return load ? [load] : []
}

/**
 * Translate a PWA-style status tap into a canonical load status.
 * driverStatus: 'empty' | 'loaded' | 'at_pickup' | 'at_delivery'
 */
export async function updateLoadStatus(driverStatus: string) {
  const { data } = await getClient().post('/driver/load/status', { driver_status: driverStatus })
  return data
}

/** Update the driver's duty status: 'available' | 'on_load' | 'off_duty'. */
export async function updateDriverStatus(status: string) {
  const { data } = await getClient().post('/driver/status', { status })
  return data
}

export async function reportLocation(
  lat: number,
  lng: number,
  opts: { heading?: number; speed_mph?: number; load_status?: string } = {},
) {
  const { data } = await getClient().post('/driver/location', {
    lat, lng,
    heading: opts.heading,
    speed_mph: opts.speed_mph,
    load_status: opts.load_status,
  })
  return data
}

export async function getDriverProfile() {
  const { data } = await getClient().get('/driver/me')
  return data
}

export async function getSettlements() {
  const { data } = await getClient().get('/driver/settlements')
  return data
}

// ── Fuel entries ──────────────────────────────────────────────────────────────

/** A persisted fuel fill-up (GET /driver/fuel-entries response shape). */
export interface FuelEntry {
  id: number
  date: string | null
  gallons: number
  price_per_gallon: number
  amount: number
  station: string | null
  odometer_miles: number | null
  fleet_card: boolean
  receipt_url: string | null
}

/** Payload for POST /driver/fuel-entries. `amount` is derived server-side. */
export interface FuelEntryInput {
  date: string                 // YYYY-MM-DD
  gallons: number
  price_per_gallon: number
  odometer_miles?: number | null
  station?: string | null
  fleet_card?: boolean
}

export async function getFuelEntries(limit = 50): Promise<FuelEntry[]> {
  const { data } = await getClient().get<FuelEntry[]>('/driver/fuel-entries', { params: { limit } })
  return data
}

export async function createFuelEntry(entry: FuelEntryInput) {
  const { data } = await getClient().post<{ ok: boolean; id: number }>('/driver/fuel-entries', entry)
  return data
}

/** Upload a receipt photo for a fuel entry (multipart). Returns its signed URL. */
export async function uploadFuelReceipt(entryId: number, uri: string): Promise<{ ok: boolean; receipt_url: string }> {
  const name = uri.split('/').pop() || 'receipt.jpg'
  const ext = name.split('.').pop()?.toLowerCase()
  const type = ext === 'png' ? 'image/png'
    : ext === 'webp' ? 'image/webp'
    : ext === 'heic' ? 'image/heic'
    : 'image/jpeg'
  const form = new FormData()
  // React Native FormData file shape — not a browser File, hence the cast.
  form.append('file', { uri, name, type } as unknown as Blob)
  const { data } = await getClient().post<{ ok: boolean; receipt_url: string }>(
    `/driver/fuel-entries/${entryId}/receipt`,
    form,
    { headers: { 'Content-Type': 'multipart/form-data' } },
  )
  return data
}

// ── Push tokens ───────────────────────────────────────────────────────────────

export async function registerDriverPushToken(token: string, platform: string) {
  const { data } = await getClient().post('/driver/push-token', { token, platform })
  return data
}

export async function registerOperatorPushToken(token: string, platform: string) {
  const { data } = await getClient().post('/operator/push-token', { token, platform })
  return data
}
