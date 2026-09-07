/**
 * Sentry crash reporting initialization.
 *
 * The Driver app has had this since June; Dispatch shipped without it, so every
 * crash in the operator's app has been invisible — no report, no breadcrumb,
 * nothing but a customer saying "it closed". Mirrors `driver/lib/sentry.ts` so
 * both apps behave the same way.
 *
 * DSN is inlined at build time by Expo. Set EXPO_PUBLIC_SENTRY_DSN in eas.json
 * env or as an EAS project environment variable; when unset, crash reporting is
 * simply disabled — never ship a placeholder DSN that swallows events.
 */
import * as Sentry from '@sentry/react-native';

const SENTRY_DSN = process.env.EXPO_PUBLIC_SENTRY_DSN;

export function initSentry() {
  if (!SENTRY_DSN) return;
  Sentry.init({
    dsn: SENTRY_DSN,
    tracesSampleRate: 0.2,
    enableAutoSessionTracking: true,
    attachScreenshot: true,
    environment: __DEV__ ? 'development' : 'production',
  });
}

export { Sentry };
