/**
 * Sentry crash reporting initialization.
 * DSN should be set via EAS environment variable SENTRY_DSN.
 */
import * as Sentry from '@sentry/react-native'

// Inlined at build time by Expo. Set in eas.json env or as an EAS project
// environment variable; when unset, crash reporting is simply disabled —
// never ship a placeholder DSN that swallows events.
const SENTRY_DSN = process.env.EXPO_PUBLIC_SENTRY_DSN

export function initSentry() {
  if (!SENTRY_DSN) return
  Sentry.init({
    dsn: SENTRY_DSN,
    tracesSampleRate: 0.2,
    enableAutoSessionTracking: true,
    attachScreenshot: true,
    environment: __DEV__ ? 'development' : 'production',
  })
}

export { Sentry }
