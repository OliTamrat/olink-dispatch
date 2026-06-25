/**
 * Offline cache for load data using AsyncStorage.
 * Caches current load + history for offline access.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import type { DriverLoad } from './api'

const CURRENT_LOAD_KEY = 'olink_cache_current_load'
const LOAD_HISTORY_KEY = 'olink_cache_load_history'
const CACHE_TIME_KEY = 'olink_cache_timestamp'

export async function cacheCurrentLoad(load: DriverLoad | null) {
  try {
    await AsyncStorage.setItem(CURRENT_LOAD_KEY, JSON.stringify(load))
    await AsyncStorage.setItem(CACHE_TIME_KEY, new Date().toISOString())
  } catch {}
}

export async function getCachedCurrentLoad(): Promise<{ load: DriverLoad | null; cachedAt: string | null }> {
  try {
    const data = await AsyncStorage.getItem(CURRENT_LOAD_KEY)
    const time = await AsyncStorage.getItem(CACHE_TIME_KEY)
    return { load: data ? JSON.parse(data) : null, cachedAt: time }
  } catch {
    return { load: null, cachedAt: null }
  }
}

export async function cacheLoadHistory(loads: DriverLoad[]) {
  try {
    await AsyncStorage.setItem(LOAD_HISTORY_KEY, JSON.stringify(loads.slice(0, 10)))
  } catch {}
}

export async function getCachedLoadHistory(): Promise<DriverLoad[]> {
  try {
    const data = await AsyncStorage.getItem(LOAD_HISTORY_KEY)
    return data ? JSON.parse(data) : []
  } catch {
    return []
  }
}

export function getTimeAgo(isoString: string | null): string {
  if (!isoString) return ''
  const diff = Date.now() - new Date(isoString).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins} min ago`
  const hrs = Math.floor(mins / 60)
  return `${hrs}h ago`
}
