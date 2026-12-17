/**
 * Sign-in, code and intro parts ("Night route", Oli's pick, Dec 17 2026).
 * Built on the Dispatch kit tokens in constants/theme; the same layout as the Driver app's sign-in. Every word comes from the locale files.
 */
import React, { useState } from 'react'
import { View, TextInput, Pressable, StyleSheet, ActivityIndicator, type StyleProp, type ViewStyle, type TextStyle, type TextInputProps } from 'react-native'
import Svg, { Defs, LinearGradient, Stop, Rect, Text as SvgText } from 'react-native-svg'
import { ArrowRight, Eye, EyeOff } from 'lucide-react-native'
import { useTranslation } from 'react-i18next'
import * as Haptics from 'expo-haptics'
import Text from '../AppText'
import { colors, fonts } from '../../constants/theme'
import { setLanguage } from '../../i18n'

/** The sheet that holds the form: the dashboard card colour, a hairline edge, rounded top. */
export const SHEET = { bg: '#12141A', line: '#26282F', radius: 24, overlap: 24 }

/** A form field in the sign-in style; a password field gets a show / hide button. */
export function NightField({ label, error, password, style, ...input }: TextInputProps & {
  label: string; error?: string | null; password?: boolean; style?: StyleProp<ViewStyle>
}) {
  const { t } = useTranslation()
  const [focus, setFocus] = useState(false)
  const [show, setShow] = useState(false)
  return (
    <View style={style}>
      <Text style={k.label}>{label}</Text>
      <View style={[k.field, focus && k.fieldFocus, !!error && k.fieldError]}>
        <TextInput
          {...input}
          secureTextEntry={password && !show}
          onFocus={(e) => { setFocus(true); input.onFocus?.(e) }}
          onBlur={(e) => { setFocus(false); input.onBlur?.(e) }}
          placeholderTextColor={colors.textTertiary}
          accessibilityLabel={label}
          style={k.input}
        />
        {password ? (
          <Pressable accessibilityRole="button" accessibilityLabel={show ? t('v5more.auth.hidePassword', 'Hide password') : t('v5more.auth.showPassword', 'Show password')}
            onPress={() => setShow(!show)} style={k.eye}>
            {show ? <EyeOff size={20} color={colors.textMuted} /> : <Eye size={20} color={colors.textMuted} />}
          </Pressable>
        ) : null}
      </View>
      {error ? <Text style={k.error} accessibilityLiveRegion="polite">{error}</Text> : null}
    </View>
  )
}

/** The one filled action: always full lilac, so it never reads as switched off. */
export function GoButton({ label, onPress, loading, arrow = true, style }: {
  label: string; onPress?: () => void; loading?: boolean; arrow?: boolean; style?: StyleProp<ViewStyle>
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ busy: !!loading }} onPress={onPress} disabled={loading}
      style={({ pressed }) => [k.go, pressed && { transform: [{ scale: 0.985 }], opacity: 0.92 }, style]}>
      {loading ? <ActivityIndicator color={colors.accentInk} /> : (
        <>
          <Text style={k.goText} numberOfLines={1}>{label}</Text>
          {arrow ? <ArrowRight size={18} color={colors.accentInk} strokeWidth={2.4} /> : null}
        </>
      )}
    </Pressable>
  )
}

export function QuietButton({ label, onPress, style, textStyle, disabled }: { label: string; onPress?: () => void; style?: StyleProp<ViewStyle>; textStyle?: StyleProp<TextStyle>; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled} hitSlop={6} style={({ pressed }) => [k.quiet, pressed && { opacity: 0.7 }, style]}>
      <Text style={[k.quietText, textStyle]} numberOfLines={1}>{label}</Text>
    </Pressable>
  )
}

/** Display type as the dashboard sets it: Plus Jakarta Sans Bold, tight. */
export function display(size: number): TextStyle {
  return { fontFamily: 'PlusJakartaSans_700Bold', fontSize: size, lineHeight: Math.round(size * 1.1), letterSpacing: -0.02 * size, color: colors.textPrimary }
}

/** A headline line filled with the lane gradient, like the dashboard's sign-in headline. */
export function LaneText({ text, size, style }: { text: string; size: number; style?: StyleProp<ViewStyle> }) {
  const lh = Math.round(size * 1.1)
  return (
    <View style={style} accessible accessibilityRole="header" accessibilityLabel={text}>
      <Svg width="100%" height={lh + Math.round(size * 0.2)}>
        <Defs>
          <LinearGradient id="laneText" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={colors.laneA} /><Stop offset="0.55" stopColor={colors.laneB} /><Stop offset="1" stopColor={colors.laneC} />
          </LinearGradient>
        </Defs>
        <SvgText x={0} y={size * 0.92} fill="url(#laneText)" fontFamily="PlusJakartaSans_700Bold" fontSize={size} letterSpacing={-0.02 * size}>{text}</SvgText>
      </Svg>
    </View>
  )
}

/** "English · Español": changes the app language right away and keeps it, as Account › Language does. */
export function LangSwitch({ style }: { style?: StyleProp<ViewStyle> }) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'es' ? 'es' : 'en'
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 4 }, style]} accessibilityRole="radiogroup" accessibilityLabel={t('v5more.auth.language', 'Language')}>
      {(['en', 'es'] as const).map((l, n) => (
        <React.Fragment key={l}>
          {n > 0 ? <Text style={{ color: colors.textTertiary, fontSize: 13.5 }}>·</Text> : null}
          <Pressable accessibilityRole="radio" accessibilityState={{ checked: lang === l }} aria-checked={lang === l}
            onPress={() => { if (l !== lang) { Haptics.selectionAsync(); setLanguage(l) } }}
            style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 }}>
            <Text style={{ fontSize: 13.5, fontWeight: lang === l ? '600' : '400', color: lang === l ? colors.textPrimary : colors.textMuted }}>{l === 'en' ? 'English' : 'Español'}</Text>
          </Pressable>
        </React.Fragment>
      ))}
    </View>
  )
}

/** The dashboard's section label: a short lane dash, then small spaced capitals in mono. */
export function Eyebrow({ children, style }: { children: string; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 8 }, style]}>
      <Svg width={18} height={2}>
        <Defs><LinearGradient id="laneDash" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor={colors.laneA} /><Stop offset="1" stopColor={colors.laneC} /></LinearGradient></Defs>
        <Rect x="0" y="0" width="18" height="2" rx="1" fill="url(#laneDash)" />
      </Svg>
      <Text style={{ fontFamily: fonts.mono, fontSize: 12, lineHeight: 16, letterSpacing: 1.3, textTransform: 'uppercase', color: colors.textMuted }}>{children}</Text>
    </View>
  )
}

/** A status chip with a dot, as on the dashboard and landing page. */
export function Chip({ label, tone = 'accent' }: { label: string; tone?: 'accent' | 'good' | 'warm' }) {
  const c = tone === 'good' ? '#7FD6A4' : tone === 'warm' ? colors.laneC : colors.accent
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 24, paddingHorizontal: 10, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: SHEET.line, alignSelf: 'flex-start' }}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c }} />
      <Text style={{ fontSize: 13, lineHeight: 16, fontWeight: '600', color: colors.textSecondary }}>{label}</Text>
    </View>
  )
}

const k = StyleSheet.create({
  label: { fontSize: 13.5, fontWeight: '600', color: colors.textSecondary, marginBottom: 7 },
  field: { flexDirection: 'row', alignItems: 'center', minHeight: 52, borderRadius: 13, borderWidth: 1, borderColor: colors.inputLine, backgroundColor: 'rgba(255,255,255,0.045)', overflow: 'hidden' },
  fieldFocus: { borderColor: colors.accent, borderWidth: 1.5 },
  fieldError: { borderColor: colors.error },
  input: { flex: 1, minHeight: 50, paddingHorizontal: 14, color: colors.textPrimary, fontSize: 16, fontFamily: 'PlusJakartaSans_500Medium' },
  eye: { width: 48, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  error: { fontSize: 14, lineHeight: 19, color: colors.error, marginTop: 7 },
  go: { minHeight: 52, borderRadius: 13, backgroundColor: colors.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 20, shadowColor: colors.accent, shadowOpacity: 0.28, shadowRadius: 16, shadowOffset: { width: 0, height: 6 } },
  goText: { fontSize: 16, fontWeight: '700', color: colors.accentInk, letterSpacing: 0.1 },
  quiet: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  quietText: { fontSize: 14.5, fontWeight: '600', color: colors.accent },
})
