/**
 * Olink Design System — Apple-inspired theme tokens.
 *
 * Typography follows iOS Dynamic Type scale.
 * Colors support system dark/light mode.
 * Spacing uses 4px base grid.
 */

import { Dimensions, Platform } from 'react-native'

const { width: SCREEN_W } = Dimensions.get('window')

// ── Colors ──────────────────────────────────────────────────────────────────

export const palette = {
  // Brand
  brand:      '#7c3aed',
  brandLight: '#a78bfa',
  brandDark:  '#5b21b6',
  brandMuted: '#ede9fe',

  // Semantic
  success:    '#10B981',
  successMuted: '#D1FAE5',
  warning:    '#F59E0B',
  warningMuted: '#FEF3C7',
  error:      '#EF4444',
  errorMuted: '#FEE2E2',
  info:       '#3B82F6',
  infoMuted:  '#DBEAFE',
  cyan:       '#06B6D4',

  // Base
  white:      '#FFFFFF',
  black:      '#000000',
  transparent:'transparent',
} as const

export interface ThemeColors {
  bg: string
  surface: string
  card: string
  cardElevated: string
  border: string
  borderLight: string
  separator: string
  textPrimary: string
  textSecondary: string
  textTertiary: string
  textInverse: string
  tabBar: string
  tabBarBorder: string
  tabActive: string
  tabInactive: string
  statusBar: 'dark-content' | 'light-content'
}

export const light: ThemeColors = {
  bg:            '#FFFFFF',
  surface:       '#F9FAFB',
  card:          '#FFFFFF',
  cardElevated:  '#FFFFFF',
  border:        '#E5E7EB',
  borderLight:   '#F3F4F6',
  separator:     '#E5E7EB',

  textPrimary:   '#111827',
  textSecondary: '#6B7280',
  textTertiary:  '#9CA3AF',
  textInverse:   '#FFFFFF',

  tabBar:        '#FFFFFF',
  tabBarBorder:  '#E5E7EB',
  tabActive:     '#7c3aed',
  tabInactive:   '#9CA3AF',

  statusBar:     'dark-content',
}

export const dark: ThemeColors = {
  bg:            '#09090B',
  surface:       '#18181B',
  card:          '#1E1E22',
  cardElevated:  '#27272A',
  border:        '#27272A',
  borderLight:   '#1E1E22',
  separator:     '#27272A',

  textPrimary:   '#FAFAFA',
  textSecondary: '#A1A1AA',
  textTertiary:  '#52525B',
  textInverse:   '#09090B',

  tabBar:        '#09090B',
  tabBarBorder:  '#27272A',
  tabActive:     '#a78bfa',
  tabInactive:   '#52525B',

  statusBar:     'light-content',
}

// ── Typography ──────────────────────────────────────────────────────────────

export const typography = {
  // iOS Dynamic Type scale
  largeTitle: {
    fontSize: 34,
    fontWeight: '700' as const,
    letterSpacing: -0.5,
    lineHeight: 41,
  },
  title1: {
    fontSize: 28,
    fontWeight: '700' as const,
    letterSpacing: -0.3,
    lineHeight: 34,
  },
  title2: {
    fontSize: 22,
    fontWeight: '700' as const,
    letterSpacing: -0.3,
    lineHeight: 28,
  },
  title3: {
    fontSize: 20,
    fontWeight: '600' as const,
    lineHeight: 25,
  },
  headline: {
    fontSize: 17,
    fontWeight: '600' as const,
    lineHeight: 22,
  },
  body: {
    fontSize: 17,
    fontWeight: '400' as const,
    lineHeight: 22,
  },
  callout: {
    fontSize: 16,
    fontWeight: '400' as const,
    lineHeight: 21,
  },
  subhead: {
    fontSize: 15,
    fontWeight: '400' as const,
    lineHeight: 20,
  },
  footnote: {
    fontSize: 13,
    fontWeight: '400' as const,
    lineHeight: 18,
  },
  caption1: {
    fontSize: 12,
    fontWeight: '400' as const,
    lineHeight: 16,
  },
  caption2: {
    fontSize: 11,
    fontWeight: '400' as const,
    lineHeight: 13,
  },
  // Monospace for rates, numbers, IDs
  mono: {
    fontSize: 17,
    fontWeight: '600' as const,
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace' }),
    lineHeight: 22,
  },
  monoLarge: {
    fontSize: 28,
    fontWeight: '700' as const,
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace' }),
    lineHeight: 34,
  },
  monoSmall: {
    fontSize: 13,
    fontWeight: '500' as const,
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace' }),
    lineHeight: 18,
  },
} as const

// ── Spacing (4px grid) ──────────────────────────────────────────────────────

export const spacing = {
  xxs: 2,
  xs:  4,
  sm:  8,
  md:  12,
  lg:  16,
  xl:  20,
  xxl: 24,
  xxxl: 32,
  huge: 40,
  section: 48,
} as const

// ── Radius ──────────────────────────────────────────────────────────────────

export const radius = {
  xs:   4,
  sm:   8,
  md:   12,
  lg:   16,
  xl:   20,
  xxl:  24,
  pill:  999,
} as const

// ── Shadows ─────────────────────────────────────────────────────────────────

export const shadows = {
  sm: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  md: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  lg: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 6,
  },
  xl: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 16 },
    shadowOpacity: 0.15,
    shadowRadius: 32,
    elevation: 10,
  },
} as const

// ── Layout ──────────────────────────────────────────────────────────────────

export const layout = {
  screenPadding: 16,
  cardPadding: 16,
  listItemHeight: 60,
  tabBarHeight: Platform.select({ ios: 49, android: 56 }) ?? 49,
  headerHeight: Platform.select({ ios: 44, android: 56 }) ?? 44,
  buttonHeight: 50,
  buttonHeightSm: 44,
  inputHeight: 50,
  screenWidth: SCREEN_W,
} as const

// ── Animation ───────────────────────────────────────────────────────────────

export const animation = {
  fast:   150,
  normal: 250,
  slow:   400,
  spring: { damping: 15, stiffness: 150, mass: 1 },
  springBouncy: { damping: 12, stiffness: 180, mass: 0.8 },
} as const
