import { useEffect, useState } from 'react'
import { useColorScheme } from 'react-native'
import { Stack, useRouter, useSegments } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import * as Notifications from 'expo-notifications'
import { api, registerForPush, useAuthStore, useUIStore } from '@olink/shared'

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 2, staleTime: 30_000 } },
})

export default function RootLayout() {
  const colorScheme = useColorScheme()
  const setDark = useUIStore((s) => s.setDark)
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  const setAuth = useAuthStore((s) => s.setAuth)
  const [ready, setReady] = useState(false)
  const router = useRouter()
  const segments = useSegments()

  // Sync system theme
  useEffect(() => {
    setDark(colorScheme === 'dark')
  }, [colorScheme, setDark])

  // Check stored auth on mount
  useEffect(() => {
    async function checkAuth() {
      const authenticated = await api.isAuthenticated()
      if (authenticated) {
        const role = await api.getStoredRole()
        setAuth({ role: role || 'driver' })
      }
      setReady(true)
    }
    checkAuth()
  }, [setAuth])

  // Auth gate: redirect based on auth state
  useEffect(() => {
    if (!ready) return
    const inAuth = segments[0] === '(auth)'

    if (!isAuthenticated && !inAuth) {
      router.replace('/(auth)/login')
    } else if (isAuthenticated && inAuth) {
      router.replace('/(tabs)')
    }
  }, [isAuthenticated, segments, ready, router])

  // Register for push once authenticated (fresh login or persisted session).
  useEffect(() => {
    if (isAuthenticated) registerForPush('driver').catch(() => {})
  }, [isAuthenticated])

  // Tap a notification → jump to the relevant screen.
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as { type?: string }
      if (data?.type === 'load_assigned') router.push('/(tabs)/loads')
    })
    return () => sub.remove()
  }, [router])

  if (!ready) return null

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <QueryClientProvider client={queryClient}>
        <StatusBar style="auto" />
        <Stack screenOptions={{ headerShown: false, animation: 'fade' }} />
      </QueryClientProvider>
    </GestureHandlerRootView>
  )
}
