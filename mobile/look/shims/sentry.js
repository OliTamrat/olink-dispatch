// Web stand-in for @sentry/react-native: nothing is reported from screen checks.
export function init() {}
export function wrap(c) { return c; }
export function captureException() {}
export function captureMessage() {}
export function setUser() {}
export function setTag() {}
export function addBreadcrumb() {}
export function withScope(fn) { fn({ setTag() {}, setExtra() {}, setContext() {} }); }
export function reactNavigationIntegration() { return { name: 'nav', registerNavigationContainer() {} }; }
export function reactNativeTracingIntegration() { return { name: 'tracing' }; }
export function mobileReplayIntegration() { return { name: 'replay' }; }
export class ReactNavigationInstrumentation { registerNavigationContainer() {} }
export class ReactNativeTracing {}
export const ErrorBoundary = ({ children }) => children;
