import { colors } from '../src/constants/theme';
import '../src/i18n';
import { initSentry } from '../src/services/sentry';
import React, { useEffect } from 'react';
import { Platform, View, ActivityIndicator, StyleSheet } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import {
  useFonts,
  SchibstedGrotesk_400Regular,
  SchibstedGrotesk_500Medium,
  SchibstedGrotesk_600SemiBold,
  SchibstedGrotesk_700Bold,
} from '@expo-google-fonts/schibsted-grotesk';
import { InstrumentSerif_400Regular, InstrumentSerif_400Regular_Italic } from '@expo-google-fonts/instrument-serif';
import { DMMono_400Regular, DMMono_500Medium } from '@expo-google-fonts/dm-mono';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import { AuthProvider, useAuth } from '../src/services/AuthContext';
import { registerPushToken } from '../src/services/operator';
import RenewalWall from '../src/components/RenewalWall';
import { Toaster } from '../src/components/Toast';

// Before any component mounts, so a crash during startup is still caught.
initSentry();

function RootNavigator() {
  const { isReady, isLoggedIn } = useAuth();
  const router = useRouter();
  const segments = useSegments();

  const [fontsReady, fontError] = useFonts({
    SchibstedGrotesk_400Regular,
    SchibstedGrotesk_500Medium,
    SchibstedGrotesk_600SemiBold,
    SchibstedGrotesk_700Bold,
    InstrumentSerif_400Regular,
    InstrumentSerif_400Regular_Italic,
    DMMono_400Regular,
    DMMono_500Medium,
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
          const deviceId = `${Platform.OS}-${Device.modelName || 'unknown'}`;
          await registerPushToken(token, deviceId);
        } catch {}
      })();
    }
  }, [isReady, isLoggedIn, fontsLoaded, segments]);

  if (!isReady || !fontsLoaded) {
    return (
      <View style={styles.loader}>
        <ActivityIndicator size="large" color={colors.brandLight} />
      </View>
    );
  }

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
  loader: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.bg,
  },
});
