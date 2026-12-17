import { colors } from '../src/constants/theme';
import '../src/i18n';
import { initSentry } from '../src/services/sentry';
import React, { useEffect } from 'react';
import { Platform, View, ActivityIndicator, StyleSheet } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useFonts } from 'expo-font';
// One import per weight, so the bundle carries only the eight files used.
import { PlusJakartaSans_400Regular } from '@expo-google-fonts/plus-jakarta-sans/400Regular';
import { PlusJakartaSans_500Medium } from '@expo-google-fonts/plus-jakarta-sans/500Medium';
import { PlusJakartaSans_600SemiBold } from '@expo-google-fonts/plus-jakarta-sans/600SemiBold';
import { PlusJakartaSans_700Bold } from '@expo-google-fonts/plus-jakarta-sans/700Bold';
import { PlusJakartaSans_700Bold_Italic } from '@expo-google-fonts/plus-jakarta-sans/700Bold_Italic';
import { PlusJakartaSans_800ExtraBold } from '@expo-google-fonts/plus-jakarta-sans/800ExtraBold';
import { JetBrainsMono_400Regular } from '@expo-google-fonts/jetbrains-mono/400Regular';
import { JetBrainsMono_500Medium } from '@expo-google-fonts/jetbrains-mono/500Medium';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import { AuthProvider, useAuth } from '../src/services/AuthContext';
import { registerPushToken } from '../src/services/operator';
import RenewalWall from '../src/components/RenewalWall';
import { Toaster } from '../src/components/Toast';
import * as SplashScreen from 'expo-splash-screen';
import LaunchMoment from '../src/components/brand/LaunchMoment';

// Before any component mounts, so a crash during startup is still caught.
initSentry();

// Keep the native splash up until the launch moment has drawn its first frame,
// so the hand-off from the native splash to the animation has no gap.
SplashScreen.preventAutoHideAsync().catch(() => {});

function RootNavigator() {
  const { isReady, isLoggedIn } = useAuth();
  const router = useRouter();
  const segments = useSegments();

  const [fontsReady, fontError] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_700Bold_Italic,
    PlusJakartaSans_800ExtraBold,
    JetBrainsMono_400Regular,
    JetBrainsMono_500Medium,
  });
  // A font that fails to load falls back to the system font rather than
  // holding the app on the spinner.
  const fontsLoaded = fontsReady || !!fontError;

  useEffect(() => {
    if (!isReady || !fontsLoaded) return;

    const inAuth = segments[0] === '(auth)';

    if (!isLoggedIn && !inAuth) {
      router.replace('/(auth)');
    } else if (isLoggedIn && inAuth) {
      router.replace('/(tabs)/command');
    }

    // Register push token when logged in
    if (isLoggedIn && Device.isDevice) {
      (async () => {
        try {
          const { status } = await Notifications.requestPermissionsAsync();
          if (status !== 'granted') return;
          const token = (await Notifications.getExpoPushTokenAsync()).data;
          await registerPushToken(token, Platform.OS === 'android' ? 'android' : 'ios');
        } catch {}
      })();
    }
  }, [isReady, isLoggedIn, fontsLoaded, segments]);

  const ready = isReady && fontsLoaded;

  return (
    <View style={styles.root}>
      {ready ? <AppStack isLoggedIn={isLoggedIn} /> : (
        <View style={styles.loader}>
          <ActivityIndicator size="large" color={colors.brandLight} />
        </View>
      )}
      <LaunchMoment ready={ready} />
    </View>
  );
}

function AppStack({ isLoggedIn }: { isLoggedIn: boolean }) {
  return (
    <>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.bg },
          animation: 'fade',
        }}
      >
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="load/[id]" options={{ presentation: 'card', animation: 'slide_from_right' }} />
        <Stack.Screen name="driver/[id]" options={{ presentation: 'card', animation: 'slide_from_right' }} />
        <Stack.Screen name="thread/[id]" options={{ presentation: 'card', animation: 'slide_from_right' }} />
        <Stack.Screen name="approval/[id]" options={{ presentation: 'card', animation: 'slide_from_right' }} />
      </Stack>
      {isLoggedIn && <RenewalWall />}
      <Toaster />
    </>
  );
}

export default function RootLayout() {
  return (
    // Required for any pan gesture (react-native-gesture-handler). Without it
    // swipeable rows render but never respond to a swipe on Android.
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AuthProvider>
        <RootNavigator />
      </AuthProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  loader: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.bg,
  },
});
