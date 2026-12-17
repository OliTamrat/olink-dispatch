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
 *   textPrimary 19.7:1 (17.0) > textBody 16.4:1 (14.2) > textSecondary 12.1:1 (10.5)
 *   > textMuted 8.9:1 (7.7) > textTertiary 6.8:1 (5.9)
 * Two clear levels (ADR-0017): primary near-white, supporting text a visibly
 * dimmer warm grey — still well above 4.5:1.
 * The greys lean warm (paper, not steel) so long reading stays comfortable.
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
  // v5 peach for "waiting"; the design notes still list it as open.
  warning: '#E9B884',
  error: '#F08C7F',
  // White on #F08C7F is far below 4.5:1 — use this for red fills under white text.
  errorStrong: '#C81E1E',   // white on this = 5.74:1
  info: '#8EC8DD',

  bg: '#0A0B0E',
  surface: '#111318',
  card: '#191C23',
  border: '#242833',
  // Edge of a field, checkbox or search box: 3:1 against bg, panel and card
  // (WCAG 1.4.11), where the card border above is only 1.3:1.
  inputLine: '#6B6782',
  textPrimary: '#FFFFFF',
  textBody: '#EEEAE3',
  textSecondary: '#CFCAC2',
  textMuted: '#B4AEA5',
  textTertiary: '#9D978D',

  white: '#FFFFFF',
  black: '#000000',

  // Accent system (brand board): the filled primary action is lilac with ink
  // text (8.9:1); soft/line variants tint selected and interactive surfaces.
  accent: '#B9A8FF',
  accentInk: '#140F2C',
  accentSoft: 'rgba(185,168,255,0.12)',
  accentLine: 'rgba(185,168,255,0.38)',

  // A faint lift for chips, tags and placeholders inside a card.
  panel: 'rgba(255,255,255,0.035)',
  panelPressed: 'rgba(255,255,255,0.07)',
  // Cards are solid, the dashboard's card colour and edge, so they read crisp over the glow (Oli, Dec 17 2026).
  cardFace: '#12141A',
  cardFacePressed: '#1A1D25',
  cardEdge: '#26282F',
  // A raised surface inside a panel (selected segment, icon tile), the dashboard's raised colour.
  raised: '#1D212B',
  lineSoft: '#1B1E26',
  successSoft: 'rgba(95,207,155,0.12)',
  warningSoft: 'rgba(233,184,132,0.12)',
  errorSoft: 'rgba(240,140,127,0.12)',

  // The "blue hour" wash behind every screen: cool sky top-left, warm lamp top-right.
  glowCool: 'rgba(72,92,196,0.34)',
  glowWarm: 'rgba(232,152,82,0.20)',

  // Redesign v5 tab bars and lane signature.
  tabSurface: 'rgba(17,19,26,0.94)',
  notchSurface: '#14171F',
  orb: '#171A23',
  line2: 'rgba(238,234,227,0.14)',
  slit: '#E7E0FF',
  laneA: '#6E8BFF',
  laneB: '#B9A8FF',
  laneC: '#F3A98E',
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
 * Type families: the Olink Dispatch kit (redesign v5), not another product's.
 * Body text is Plus Jakarta Sans, applied by AppText from the style's weight.
 * `display` (Plus Jakarta Sans Bold, as the dashboard sets it) is for screen titles and the one
 * total a screen is about, never buttons or labels. JetBrains Mono carries
 * numbers read character by character. Pass a family as `fontFamily`;
 * AppText leaves a named family alone.
 */
export const fonts = {
  /** Headlines and big numbers (Dispatch kit, v5): Plus Jakarta Sans, heavy and tight. */
  display: 'PlusJakartaSans_700Bold',
  displayItalic: 'PlusJakartaSans_700Bold_Italic',
  /** Load numbers, MC/DOT, section labels: things read character by character. */
  mono: 'JetBrainsMono_500Medium',
  monoRegular: 'JetBrainsMono_400Regular',
};

/**
 * Driver type scale (ADR-0020, docs/plans/driver-app-redesign.md).
 *
 * The driver reads this app in a truck cab: sunlight, vibration, an arm's
 * length away. So body text is 17, anything secondary is 15, and nothing is
 * set below 13. Screens pick a step from here instead of a one-off size, so
 * the whole app moves together when the scale is tuned.
 *
 * Contrast for cab text is ≥ 7:1: on the ink bg that is textMuted (8.9:1) or
 * brighter. textTertiary (6.8:1) is for icons, placeholders and dividers only.
 */
export const textSize = {
  /** Smallest size anything is ever set at (tab labels, eyebrows, counts). */
  min: 13,
  /** Secondary lines: subtitles, captions, hints, labels above inputs. */
  secondary: 15,
  /** Everything a driver reads as content. */
  body: 17,
  /** ETA / distance line on Home's peek (semibold). */
  eta: 17,
  /** Button labels (bold). */
  button: 18,
  /** The next stop's city on Home's peek. */
  stopTitle: 22,
};

/** Line heights that pair with the scale above (≈1.3×). */
export const leading = {
  min: 17,
  secondary: 20,
  body: 23,
  button: 22,
  stopTitle: 28,
};

/**
 * Touch targets. Every target ≥ 44; a screen's primary action ≥ 48; the
 * driver's cab actions (status slide, Go online, Log fuel) are 56.
 */
export const touch = {
  min: 44,
  action: 48,
  cab: 56,
};

export const typography = {
  largeTitle: { fontSize: 34, fontFamily: fonts.display, letterSpacing: -1.1 },
  title: { fontSize: 24, fontFamily: fonts.display, letterSpacing: -0.7 },
  stopTitle: { fontSize: textSize.stopTitle, lineHeight: leading.stopTitle, fontWeight: '600' as const },
  eta: { fontSize: textSize.eta, lineHeight: leading.body, fontWeight: '600' as const },
  headline: { fontSize: textSize.body, lineHeight: leading.body, fontWeight: '600' as const },
  body: { fontSize: textSize.body, lineHeight: leading.body, fontWeight: '400' as const },
  secondary: { fontSize: textSize.secondary, lineHeight: leading.secondary, fontWeight: '400' as const },
  button: { fontSize: textSize.button, lineHeight: leading.button, fontWeight: '700' as const },
  caption: { fontSize: textSize.min, lineHeight: leading.min, fontWeight: '400' as const },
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
