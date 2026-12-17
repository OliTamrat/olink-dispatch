/**
 * Sign-in, code and intro parts ("Night route", Oli's pick, Dec 17 2026).
 * Built on the Driver kit tokens in lib/theme. Every word comes from the locale files.
 */
import React, { useEffect, useRef, useState } from 'react'
import { View, TextInput, Pressable, StyleSheet, ActivityIndicator, type StyleProp, type ViewStyle, type TextStyle } from 'react-native'
import Svg, { Defs, LinearGradient, Stop, Rect, Text as SvgText } from 'react-native-svg'
import { ArrowRight } from 'lucide-react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import * as Haptics from 'expo-haptics'
import Text from '../AppText'
import { colors, fonts } from '../../lib/theme'
import { setLanguage } from '../../lib/i18n'

/** The sheet that holds the form: the dashboard card colour, a hairline edge, rounded top. */
export const SHEET = { bg: '#12141A', line: '#26282F', radius: 24, overlap: 24 }

/** (404) 555-0187 as the digits come in. */
export function formatUs(d: string) {
  if (d.length <= 3) return d
  if (d.length <= 6) return `(${d.slice(0, 3)}) ${d.slice(3)}`
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6, 10)}`
}

/** Ten digits from whatever was typed or pasted: "+1 404 555 0187" and "14045550187" keep the number, not the 1. */
export function usDigits(t: string) {
  let d = t.replace(/\D/g, '')
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1)
  return d.slice(0, 10)
}

export function PhoneField({ value, onChange, error, onSubmit, style }: {
  value: string; onChange: (digits: string) => void; error?: string | null; onSubmit?: () => void; style?: StyleProp<ViewStyle>
}) {
  const { t } = useTranslation()
  const [focus, setFocus] = useState(false)
  const label = t('auth.mobileLabel', 'Mobile number')
  return (
    <View style={style}>
      <Text style={k.label}>{label}</Text>
      <View style={[k.field, focus && k.fieldFocus, !!error && k.fieldError]}>
        <View style={k.prefix}><Text style={k.prefixText}>US +1</Text></View>
        <TextInput
          value={formatUs(value)}
          onChangeText={(v) => onChange(usDigits(v))}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          onSubmitEditing={onSubmit}
          returnKeyType="send"
          keyboardType="phone-pad"
          textContentType="telephoneNumber"
          autoComplete="tel"
          placeholder="(404) 555-0187"
          placeholderTextColor={colors.textTertiary}
          accessibilityLabel={label}
          style={k.input}
        />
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

/** Terms line under the button; the two names open the real Terms and Privacy Policy. */
export function Legal({ style }: { style?: StyleProp<ViewStyle> }) {
  const { t } = useTranslation()
  const router = useRouter()
  const line = t('auth.legalLine', 'By continuing you agree to the {{terms}} and {{privacy}} of Olink Technologies LLC.')
  const parts = line.split(/(\{\{terms\}\}|\{\{privacy\}\})/)
  const open = (type: 'terms' | 'privacy') => router.push({ pathname: '/(auth)/legal', params: { type } })
  return (
    <View style={style}>
      <Text style={k.legal}>
        {parts.map((p, i) => p === '{{terms}}'
          ? <Text key={i} style={k.link} accessibilityRole="link" onPress={() => open('terms')}>{t('auth.terms', 'Terms')}</Text>
          : p === '{{privacy}}'
            ? <Text key={i} style={k.link} accessibilityRole="link" onPress={() => open('privacy')}>{t('auth.privacy', 'Privacy Policy')}</Text>
            : p)}
      </Text>
    </View>
  )
}

/**
 * Six code boxes over one real field. The field covers the boxes, so tapping a box taps the field:
 * a zero-size hidden field could not take focus on some devices, which once left App Review with no
 * way to type the code. Paste and SMS autofill go into the same field.
 */
export function CodeBoxes({ code, onChange, done, editable = true, style }: {
  code: string; onChange: (c: string) => void; done?: boolean; editable?: boolean; style?: StyleProp<ViewStyle>
}) {
  const { t } = useTranslation()
  const ref = useRef<TextInput>(null)
  useEffect(() => { const id = setTimeout(() => ref.current?.focus(), 300); return () => clearTimeout(id) }, [])
  return (
    <View style={style}>
      <Pressable accessible={false} onPress={() => ref.current?.focus()} style={k.codeRow}>
        {Array.from({ length: 6 }).map((_, i) => (
          <View key={i} style={[k.codeBox, !done && code.length === i && k.codeBoxOn, !done && !!code[i] && k.codeBoxFull, done && k.codeBoxDone]}>
            <Text style={[k.codeDigit, done && { color: colors.success }]}>{code[i] || ''}</Text>
          </View>
        ))}
      </Pressable>
      <TextInput ref={ref} value={code} onChangeText={(v) => onChange(v.replace(/\D/g, '').slice(0, 6))}
        keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="sms-otp" autoFocus caretHidden
        maxLength={8} editable={editable}
        accessibilityLabel={t('auth.codeLabel', '6-digit code')} style={k.codeInput} />
    </View>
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
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 4 }, style]} accessibilityRole="radiogroup" accessibilityLabel={t('auth.language', 'Language')}>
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
  prefix: { alignSelf: 'stretch', justifyContent: 'center', paddingHorizontal: 14, borderRightWidth: 1, borderRightColor: colors.line2 },
  prefixText: { fontFamily: fonts.mono, fontSize: 14, color: colors.textSecondary },
  input: { flex: 1, minHeight: 50, paddingHorizontal: 14, color: colors.textPrimary, fontSize: 16.5, fontFamily: 'PlusJakartaSans_600SemiBold', letterSpacing: 0.3 },
  error: { fontSize: 14, lineHeight: 19, color: colors.error, marginTop: 7 },
  go: { minHeight: 52, borderRadius: 13, backgroundColor: colors.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 20, shadowColor: colors.accent, shadowOpacity: 0.28, shadowRadius: 16, shadowOffset: { width: 0, height: 6 } },
  goText: { fontSize: 16, fontWeight: '700', color: colors.accentInk, letterSpacing: 0.1 },
  quiet: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  quietText: { fontSize: 14.5, fontWeight: '600', color: colors.accent },
  legal: { fontSize: 13, lineHeight: 18, color: colors.textMuted, textAlign: 'center' },
  link: { color: colors.accent, textDecorationLine: 'underline' },
  codeRow: { flexDirection: 'row', gap: 8, justifyContent: 'space-between' },
  codeBox: { flex: 1, maxWidth: 54, minHeight: 54, borderRadius: 13, borderWidth: 1, borderColor: colors.inputLine, backgroundColor: 'rgba(255,255,255,0.045)', alignItems: 'center', justifyContent: 'center' },
  codeBoxOn: { borderColor: colors.accent, borderWidth: 1.5, backgroundColor: colors.accentSoft },
  codeBoxFull: { borderColor: colors.accentLine },
  codeBoxDone: { borderColor: 'rgba(95,207,155,0.5)', backgroundColor: colors.successSoft },
  codeDigit: { fontFamily: fonts.mono, fontSize: 24, color: colors.textPrimary },
  codeInput: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, color: 'transparent', backgroundColor: 'transparent', fontSize: 1, opacity: 0.02 },
})
