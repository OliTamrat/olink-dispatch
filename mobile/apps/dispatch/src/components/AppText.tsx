import React from 'react';
import { Text as RNText, StyleSheet, type TextProps, type TextStyle } from 'react-native';

/**
 * Text, in the product's typeface.
 *
 * React Native does not inherit fonts, so setting a family once at the root does
 * nothing — every Text renders in the platform default until it is told
 * otherwise. Both apps were loading a webfont and then never applying it.
 *
 * It also does not synthesise weights for custom families the way a browser
 * does. Asking for `fontWeight: '700'` on a family that only ships Regular gives
 * you faux-bold on Android and, on iOS, nothing at all. So the weight in the
 * style is resolved here to the matching loaded family and then removed, which
 * is the only way custom-font weights render correctly on both platforms.
 *
 * Import this instead of Text from react-native.
 */

const FAMILY: Record<string, string> = {
  '100': 'SchibstedGrotesk_400Regular',
  '200': 'SchibstedGrotesk_400Regular',
  '300': 'SchibstedGrotesk_400Regular',
  '400': 'SchibstedGrotesk_400Regular',
  normal: 'SchibstedGrotesk_400Regular',
  '500': 'SchibstedGrotesk_500Medium',
  '600': 'SchibstedGrotesk_600SemiBold',
  '700': 'SchibstedGrotesk_700Bold',
  '800': 'SchibstedGrotesk_700Bold',
  '900': 'SchibstedGrotesk_700Bold',
  bold: 'SchibstedGrotesk_700Bold',
};

export default function AppText({ style, ...rest }: TextProps) {
  const flat = (StyleSheet.flatten(style) ?? {}) as TextStyle;
  const weight = flat.fontWeight !== undefined ? String(flat.fontWeight) : '400';

  // A style that names its own family (an icon font, say) is left alone.
  const resolved: TextStyle = flat.fontFamily
    ? flat
    : { ...flat, fontFamily: FAMILY[weight] ?? FAMILY['400'], fontWeight: undefined };

  return <RNText {...rest} style={resolved} />;
}

export { AppText as Text };
