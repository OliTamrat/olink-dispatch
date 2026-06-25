/**
 * Lightweight analytics — tracks key events via backend audit log.
 * Can be swapped for Mixpanel/Firebase later without changing call sites.
 */
import * as SecureStore from 'expo-secure-store'

const API_URL = 'https://olink-dispatch-api-77787515848.us-east1.run.app'

type EventName =
  | 'app_open'
  | 'login_success'
  | 'load_status_updated'
  | 'fuel_entry_created'
  | 'settlement_viewed'
  | 'push_notification_received'
  | 'profile_photo_updated'
  | 'fuel_card_added'
  | 'language_changed'

export async function trackEvent(event: EventName, properties?: Record<string, string | number | boolean>) {
  // Fire-and-forget — never block UI
  try {
    const token = await SecureStore.getItemAsync('olink_token')
    if (!token) return
    fetch(`${API_URL}/driver/analytics`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ event, properties, timestamp: new Date().toISOString() }),
    }).catch(() => {})
  } catch {}
}
