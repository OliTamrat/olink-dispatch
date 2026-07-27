/**
 * Design tokens — the single source of truth for the app's look.
 *
 * Every screen and component must reference these tokens instead of raw hex
 * values, so a future restyle (light mode, rebrand, white-label) is a
 * one-file change. A codemod enforces this; do not reintroduce hex literals
 * in components.
 *
 * Text ladder on the near-black bg (all ≥ WCAG 4.5:1):
 *   textPrimary (16.9:1) > textBody (13.7:1) > textSecondary (10.5:1)
 *   > textMuted (8.5:1) > textTertiary (7.0:1)
 */
export const colors = {
  brand: '#7c3aed',
  brandLight: '#a78bfa',
  brandDark: '#5b21b6',

  success: '#10B981',
  warning: '#F59E0B',
  error: '#EF4444',
  info: '#3B82F6',

  bg: '#09090B',
  surface: '#18181B',
  card: '#1E1E22',
  border: '#27272A',
  textPrimary: '#FAFAFA',
  textBody: '#E4E4E7',
  textSecondary: '#BDBDC6',
  textMuted: '#AAAAB4',
  textTertiary: '#9898A2',

  white: '#FFFFFF',
  black: '#000000',
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
};

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  full: 9999,
};

export const typography = {
  largeTitle: { fontSize: 34, fontWeight: '700' as const, letterSpacing: -0.5 },
  title: { fontSize: 22, fontWeight: '700' as const, letterSpacing: -0.3 },
  headline: { fontSize: 17, fontWeight: '600' as const },
  body: { fontSize: 17, fontWeight: '400' as const },
  callout: { fontSize: 16, fontWeight: '400' as const },
  subhead: { fontSize: 15, fontWeight: '400' as const },
  footnote: { fontSize: 13, fontWeight: '400' as const },
  caption: { fontSize: 12, fontWeight: '400' as const },
};
