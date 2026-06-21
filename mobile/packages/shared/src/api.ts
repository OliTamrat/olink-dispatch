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
  const { data } = await getClient().post<{ status: string }>('/driver/request-otp', { phone })
  return data
}

export async function verifyOtp(phone: string, code: string) {
  const { data } = await getClient().post<{
    access_token: string; driver_id: string
  }>('/driver/verify-otp', { phone, code })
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

export async function getDashboardStats() {
  const { data } = await getClient().get('/operator/dashboard/stats')
  return data
}

export async function getApprovals() {
  const { data } = await getClient().get('/operator/approvals')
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

export async function counterOffer(id: string, rate: number) {
  const { data } = await getClient().post(`/operator/approvals/${id}/counter`, { counter_rate: rate })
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

// ── Driver Endpoints ────────────────────────────────────────────────────────

export async function getDriverLoads() {
  const { data } = await getClient().get('/driver/loads')
  return data
}

export async function updateLoadStatus(loadId: string, status: string) {
  const { data } = await getClient().patch(`/driver/loads/${loadId}/status`, { status })
  return data
}

export async function reportLocation(lat: number, lng: number, accuracy?: number) {
  const { data } = await getClient().post('/driver/location', {
    latitude: lat, longitude: lng, accuracy, source: 'gps',
  })
  return data
}

export async function getDriverProfile() {
  const { data } = await getClient().get('/driver/profile')
  return data
}

export async function getSettlements() {
  const { data } = await getClient().get('/operator/settlements')
  return data
}
