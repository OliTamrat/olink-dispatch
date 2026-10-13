/**
 * Push notification registration and handling.
 * Registers for Expo push token on login, sends to backend.
 */
import * as Notifications from 'expo-notifications'
import * as Device from 'expo-device'
import { Platform } from 'react-native'
import { router } from 'expo-router'

// Configure notification behavior
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
})

/** Register for push notifications and return the Expo push token */
export async function registerForPushNotifications(): Promise<string | null> {
  if (!Device.isDevice) {
    return null // Push doesn't work on simulator
  }

  const { status: existingStatus } = await Notifications.getPermissionsAsync()
  let finalStatus = existingStatus

  if (existingStatus !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync()
    finalStatus = status
  }

  if (finalStatus !== 'granted') {
    return null
  }

  // Android notification channel
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Olink Driver',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#B9A8FF',
    })
  }

  const tokenData = await Notifications.getExpoPushTokenAsync({
    projectId: '2cee8e0a-944f-4cd0-af73-77d637968934',
  })

  return tokenData.data
}

/** Set up notification tap handler — navigates to relevant screen */
export function setupNotificationListeners() {
  // When user taps a notification
  const subscription = Notifications.addNotificationResponseReceivedListener(response => {
    const data = response.notification.request.content.data
    if (data?.type === 'load_assigned') {
      router.push('/(tabs)')
    } else if (data?.type === 'day_brief') {
      // The morning brief lives at the top of the Loads tab.
      router.push('/(tabs)/loads')
    }
  })

  return () => subscription.remove()
}
