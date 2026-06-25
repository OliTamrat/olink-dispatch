/**
 * Sentry crash reporting initialization.
 * DSN should be set via EAS environment variable SENTRY_DSN.
 */
import * as Sentry from '@sentry/react-native'

const SENTRY_DSN = 'https://placeholder@o0.ingest.sentry.io/0' // Replace with real DSN before production

export function initSentry() {
  Sentry.init({
    dsn: SENTRY_DSN,
    tracesSampleRate: 0.2,
    enableAutoSessionTracking: true,
    attachScreenshot: true,
    environment: __DEV__ ? 'development' : 'production',
  })
}

export { Sentry }
