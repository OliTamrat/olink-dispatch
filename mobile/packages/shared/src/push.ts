/**
 * Expo push notifications — registration + foreground display.
 *
 * registerForPush() requests permission, fetches the Expo push token, and sends
 * it to the backend for the given role. Best-effort: returns null (never throws)
 * when permission is denied, the device is a simulator, or no EAS project is
 * configured yet — push is a nice-to-have, not a blocker for using the app.
 */

import { Platform } from 'react-native'
import * as Notifications from 'expo-notifications'

import * as api from './api'

// Show alert + play sound when a notification arrives while the app is foreground.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
})

function currentPlatform(): string {
  if (Platform.OS === 'ios') return 'ios'
  if (Platform.OS === 'android') return 'android'
  return 'web'
}

export async function registerForPush(role: 'driver' | 'operator'): Promise<string | null> {
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Default',
        importance: Notifications.AndroidImportance.DEFAULT,
      })
    }

    const existing = await Notifications.getPermissionsAsync()
    let status = existing.status
    if (status !== 'granted') {
      const requested = await Notifications.requestPermissionsAsync()
      status = requested.status
    }
    if (status !== 'granted') return null

    const tokenResp = await Notifications.getExpoPushTokenAsync()
    const token = tokenResp.data
    if (!token) return null

    const platform = currentPlatform()
    if (role === 'driver') {
      await api.registerDriverPushToken(token, platform)
    } else {
      await api.registerOperatorPushToken(token, platform)
    }
    return token
  } catch {
    // Simulator, denied permission, or no EAS projectId configured — ignore.
    return null
  }
}
