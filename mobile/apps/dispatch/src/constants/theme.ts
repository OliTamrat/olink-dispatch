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
  // White on #EF4444 is 3.76:1 — below 4.5 for the small badge text.
  errorStrong: '#C81E1E',   // white on this = 5.74:1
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

/**
 * Readable foreground for text sitting on a filled colour.
 *
 * White on the warning and success fills measured 2.15:1 and 2.54:1 — both
 * below the 3:1 that large text requires, on the driver's primary action
 * button. Picking the foreground from the background's luminance fixes the
 * whole class rather than one button at a time.
 */
export function onColor(background: string): string {
  const hex = background.replace('#', '');
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const luminance = 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
  // Contrast against near-black beats white above this point.
  return luminance > 0.25 ? colors.black : colors.white;
}
