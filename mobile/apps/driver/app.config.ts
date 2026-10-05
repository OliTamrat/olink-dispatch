import { ExpoConfig, ConfigContext } from 'expo/config';

// app.json holds the static config; this only adds values that come from the
// build environment.
export default ({ config }: ConfigContext): ExpoConfig => {
  const base = config as ExpoConfig;
  const mapsKey = process.env.GOOGLE_MAPS_ANDROID_API_KEY;
  return {
    ...base,
    android: {
      ...base.android,
      // react-native-maps renders a blank grey grid on Android without a Maps
      // SDK key. Set GOOGLE_MAPS_ANDROID_API_KEY as an EAS environment variable
      // (restricted to this package + its signing SHA-1); it is never committed.
      ...(mapsKey ? { config: { ...base.android?.config, googleMaps: { apiKey: mapsKey } } } : {}),
    },
  };
};
