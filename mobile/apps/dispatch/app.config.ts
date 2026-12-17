import { ExpoConfig, ConfigContext } from 'expo/config';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'Olink Dispatch',
  slug: 'olink-dispatch-mobile',
  version: '1.4.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'dark',
  scheme: 'olink-dispatch',
  ios: {
    supportsTablet: false,
    bundleIdentifier: 'us.olinkgo.dispatch',
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
    },
    entitlements: {
      'aps-environment': 'production',
    },
    // Apple requires a declared reason for each "required reason" API. These
    // are the ones React Native, SecureStore/AsyncStorage and the file system
    // touch. No tracking.
    privacyManifests: {
      NSPrivacyTracking: false,
      NSPrivacyAccessedAPITypes: [
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryUserDefaults', NSPrivacyAccessedAPITypeReasons: ['CA92.1'] },
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryFileTimestamp', NSPrivacyAccessedAPITypeReasons: ['C617.1'] },
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategorySystemBootTime', NSPrivacyAccessedAPITypeReasons: ['35F9.1'] },
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryDiskSpace', NSPrivacyAccessedAPITypeReasons: ['E174.1'] },
      ],
    },
  },
  android: {
    adaptiveIcon: {
      backgroundColor: '#0A0B0E',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    package: 'us.olinkgo.dispatch',
    // react-native-maps renders a blank grey grid on Android without a Maps
    // SDK key. Set GOOGLE_MAPS_ANDROID_API_KEY as an EAS environment variable
    // (restricted to this package + its signing SHA-1); it is never committed.
    ...(process.env.GOOGLE_MAPS_ANDROID_API_KEY
      ? { config: { googleMaps: { apiKey: process.env.GOOGLE_MAPS_ANDROID_API_KEY } } }
      : {}),
  },
  web: {
    favicon: './assets/favicon.png',
    bundler: 'metro',
  },
  plugins: [
    'expo-router',
    'expo-status-bar',
    // A dark launch screen, matching the app, instead of Expo's default white.
    [
      'expo-splash-screen',
      {
        image: './assets/splash-icon.png',
        resizeMode: 'contain',
        // Ink, and the size the in-app launch moment starts at, so the
        // native splash hands over to the animation without a jump.
        imageWidth: 161,
        backgroundColor: '#15131F',
      },
    ],
    // Expo's default purpose strings ("Allow $(PRODUCT_NAME) to access your
    // ...") are a common App Review rejection. The secure store, the location
    // module (pulled in by the map) and the image picker each add one, so each
    // gets an accurate string here, even where the app never asks.
    [
      'expo-secure-store',
      { faceIDPermission: 'Olink Dispatch keeps your sign-in in the iPhone Keychain. It does not use Face ID.' },
    ],
    [
      'expo-location',
      {
        locationWhenInUsePermission:
          'Olink Dispatch shows your drivers on a map. It does not use the location of your own phone.',
        locationAlwaysAndWhenInUsePermission:
          'Olink Dispatch shows your drivers on a map. It does not use the location of your own phone.',
        locationAlwaysPermission:
          'Olink Dispatch shows your drivers on a map. It does not use the location of your own phone.',
        motionUsagePermission: 'Olink Dispatch does not read motion or fitness data.',
      },
    ],
    'expo-font',
    'expo-sharing',
    [
      'expo-notifications',
      {
        icon: './assets/icon.png',
        color: '#B9A8FF',
      },
    ],
    // Opening the camera or the photo library without these strings makes
    // iOS terminate the app on the spot, and App Store review reject it.
    // expo-image-picker is used on the load screen to file rate confirmations,
    // BOLs and PODs against a load.
    [
      'expo-image-picker',
      {
        photosPermission:
          'Olink Dispatch uses your photos so you can attach rate confirmations, BOLs and PODs to a load.',
        cameraPermission:
          'Olink Dispatch uses the camera so you can photograph paperwork and attach it to a load.',
        microphonePermission:
          'Olink Dispatch does not record audio. The camera only takes photos of paperwork.',
      },
    ],
    ['@sentry/react-native', { organization: 'olink-fleet-production', project: 'olink-dispatch' }],
  ],
  extra: {
    router: {},
    eas: {
      projectId: 'db36fddc-fae1-4833-bedc-3352abab768c',
    },
    // Runtime config — read via Constants.expoConfig.extra
    API_BASE_URL: process.env.API_BASE_URL || 'https://olink-dispatch-api-77787515848.us-east1.run.app',
    // No third-party API keys here. Anything in `extra` ships inside the bundle
    // and can be read out of the IPA; Trimble routing is proxied by the backend.
  },
  runtimeVersion: {
    policy: 'appVersion',
  },
  updates: {
    url: 'https://u.expo.dev/db36fddc-fae1-4833-bedc-3352abab768c',
    fallbackToCacheTimeout: 5000,
  },
  owner: 'olink',
});
