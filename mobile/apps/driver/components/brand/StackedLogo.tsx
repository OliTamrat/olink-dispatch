/**
 * The stacked logo on dark (the main logo), from Design's approved file. Used as is:
 * never retype the name or redraw the mark. Keep it at least 120 dp wide.
 */
import React from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'
import { SvgXml } from 'react-native-svg'
import { BRAND_NAME, STACKED_ON_DARK_XML, STACKED_RATIO } from './brandArt'

export default function StackedLogo({ height, style }: { height: number; style?: StyleProp<ViewStyle> }) {
  const width = Math.max(120, Math.round(height * STACKED_RATIO))
  const h = Math.round(width / STACKED_RATIO)
  return (
    <View style={style} accessible accessibilityRole="image" accessibilityLabel={BRAND_NAME}>
      <SvgXml xml={STACKED_ON_DARK_XML} width={width} height={h} />
    </View>
  )
}
