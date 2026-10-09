/**
 * Design tokens — the single source of truth for the app's look.
 *
 * Every screen and component must reference these tokens instead of raw hex
 * values, so a future restyle (light mode, rebrand, white-label) is a
 * one-file change. A codemod enforces this; do not reintroduce hex literals
 * in components.
 *
 * Palette: "Blue Hour" (the Olink brand direction, Oct 2026) — a cool
 * blue-black ink, one violet accent, and softer status colours that read as a
 * dot and a word rather than a loud fill.
 *
 * Text ladder on the ink bg (all ≥ WCAG 4.5:1; on `card` in brackets):
 *   textPrimary 18.2:1 (15.8) > textBody 15.5:1 (13.4) > textSecondary 11.2:1 (9.7)
 *   > textMuted 8.8:1 (7.6) > textTertiary 7.0:1 (6.1)
 *
 * `brand` is the fill behind white text (white on it = 5.4:1); `brandLight`
 * (lilac) is the accent for text, icons and the selected state.
 * The status colours are light enough to read on the ink background, so white
 * text on them fails — put text on a status fill with onColor(), or use
 * errorStrong for a red fill under white text.
 */
export const colors = {
  brand: '#6E56CF',
  brandLight: '#B9A8FF',
  brandDark: '#5B45D6',

  success: '#5FCF9B',
  warning: '#E8C26A',
  error: '#F08C7F',
  // White on #F08C7F is far below 4.5:1 — use this for red fills under white text.
  errorStrong: '#C81E1E',   // white on this = 5.74:1
  info: '#8EC8DD',

  bg: '#0A0B0E',
  surface: '#111318',
  card: '#191C23',
  border: '#242833',
  textPrimary: '#F6F6F4',
  textBody: '#E2E4E9',
  textSecondary: '#BFC3CC',
  textMuted: '#A8ADB9',
  textTertiary: '#959AA6',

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

/**
 * Type families. Body text is Geist, applied by AppText from the style's
 * weight. The display serif (Newsreader) is for screen titles and the one
 * total a screen is about — never buttons or labels. Pass it as `fontFamily`;
 * AppText leaves a named family alone.
 */
export const fonts = {
  display: 'Newsreader_500Medium',
  displayItalic: 'Newsreader_400Regular_Italic',
};

export const typography = {
  largeTitle: { fontSize: 34, fontFamily: fonts.display, letterSpacing: -0.4 },
  title: { fontSize: 24, fontFamily: fonts.display, letterSpacing: -0.2 },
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
