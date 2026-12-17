import { useFonts } from 'expo-font'
// One import per weight, so the bundle carries only the eight files used.
import { PlusJakartaSans_400Regular } from '@expo-google-fonts/plus-jakarta-sans/400Regular'
import { PlusJakartaSans_500Medium } from '@expo-google-fonts/plus-jakarta-sans/500Medium'
import { PlusJakartaSans_600SemiBold } from '@expo-google-fonts/plus-jakarta-sans/600SemiBold'
import { PlusJakartaSans_700Bold } from '@expo-google-fonts/plus-jakarta-sans/700Bold'
import { PlusJakartaSans_700Bold_Italic } from '@expo-google-fonts/plus-jakarta-sans/700Bold_Italic'
import { PlusJakartaSans_800ExtraBold } from '@expo-google-fonts/plus-jakarta-sans/800ExtraBold'
import { JetBrainsMono_400Regular } from '@expo-google-fonts/jetbrains-mono/400Regular'
import { JetBrainsMono_500Medium } from '@expo-google-fonts/jetbrains-mono/500Medium'
import { DarkTheme, Stack, ThemeProvider, useRouter, useSegments } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { useEffect, useState } from 'react'
import * as SecureStore from 'expo-secure-store'
import AsyncStorage from '@react-native-async-storage/async-storage'
import 'react-native-reanimated'
import { GestureHandlerRootView } from 'react-native-gesture-handler'

import { registerForPushNotifications, setupNotificationListeners } from '@/lib/notifications'
import { Toaster } from '@/components/Toast'
import { registerPushToken, setSessionExpiredHandler } from '@/lib/api'
import { toast } from '@/components/Toast'
import i18n from '@/lib/i18n'
import { initSentry } from '@/lib/sentry'
import { View } from 'react-native'
import LaunchMoment, { LAUNCH_BG } from '@/components/brand/LaunchMoment'
import '@/lib/i18n'

initSentry()

export { ErrorBoundary } from 'expo-router'

export const unstable_settings = {
  initialRouteName: '(auth)',
}

SplashScreen.preventAutoHideAsync()

export default function RootLayout() {
  const [loaded, error] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_700Bold_Italic,
    PlusJakartaSans_800ExtraBold,
    JetBrainsMono_400Regular,
    JetBrainsMono_500Medium,
  })

  useEffect(() => {
    if (error) throw error
  }, [error])

  // The launch moment hides the native splash once its first frame is drawn,
  // then plays over the app and fades out when the fonts are in.
  return (
    <View style={{ flex: 1, backgroundColor: LAUNCH_BG }}>
      {loaded && <RootLayoutNav />}
      <LaunchMoment ready={loaded} />
    </View>
  )
}

function RootLayoutNav() {
  const router = useRouter()
  const segments = useSegments()
  const [checked, setChecked] = useState(false)

  useEffect(() => {
    async function checkAuth() {
      try {
        const token = await SecureStore.getItemAsync('olink_token')
        const inAuthGroup = segments[0] === '(auth)'
        if (token && inAuthGroup) {
          router.replace('/(tabs)')
          // Register push token after login
          const pushToken = await registerForPushNotifications()
          if (pushToken) await registerPushToken(pushToken)
        } else if (!token && !inAuthGroup) {
          // Check if onboarding has been completed
          const onboarded = await AsyncStorage.getItem('olink_onboarding_complete')
          if (!onboarded) {
            router.replace('/(auth)/onboarding')
          } else {
            router.replace('/(auth)')
          }
        }
      } catch {}
      setChecked(true)
    }
    checkAuth()
  }, [segments])

  // A 401 from the API means the sign-in expired: say so and go to sign-in,
  // rather than leave the driver on a Home screen whose every call fails.
  useEffect(() => {
    let shown = false
    setSessionExpiredHandler(() => {
      if (shown) return
      shown = true
      toast.info(i18n.t('auth.sessionExpired', 'Your sign-in expired. Enter your phone number to sign back in.'))
      router.replace('/(auth)')
      setTimeout(() => { shown = false }, 5000)
    })
    return () => setSessionExpiredHandler(null)
  }, [router])

  // Set up notification tap listener
  useEffect(() => {
    const cleanup = setupNotificationListeners()
    return cleanup
  }, [])

  return (
    // Required for @gorhom/bottom-sheet and any pan gesture. Without it the
    // sheet renders but does not respond to a drag, which is why Home shipped
    // with a fixed panel the driver could not move.
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider value={DarkTheme}>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="(auth)" />
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="load/[id]" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
          <Stack.Screen name="account" options={{ animation: 'slide_from_right' }} />
        </Stack>
        <Toaster />
      </ThemeProvider>
    </GestureHandlerRootView>
  )
}
