/**
 * Screen-check build only (CI copies this into an app before `expo export
 * --platform web`). It swaps a few native-only modules for small web stand-ins
 * so every screen can render in a browser with recorded data. Never used for
 * the store or OTA bundles.
 */
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const SHIMS = path.resolve(__dirname, '../../look/shims');
const MAP = {
  'expo-secure-store': 'secure-store.js',
  'react-native-maps': 'maps.js',
  'react-native-safe-area-context': 'safe-area.js',
  '@sentry/react-native': 'sentry.js',
  'expo-notifications': 'notifications.js',
};
const upstream = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, name, platform) => {
  if (MAP[name] && !String(context.originModulePath).startsWith(SHIMS)) {
    return { type: 'sourceFile', filePath: path.join(SHIMS, MAP[name]) };
  }
  return upstream ? upstream(context, name, platform) : context.resolveRequest(context, name, platform);
};
module.exports = config;
