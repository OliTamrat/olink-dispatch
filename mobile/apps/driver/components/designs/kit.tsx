/**
 * Shared parts for the three sign-in design options (Dec 2026 review only).
 * Built on the Dispatch kit tokens in lib/theme; nothing here calls the API.
 */
import React, { useEffect, useRef, useState } from 'react'
import { View, TextInput, Pressable, StyleSheet, ActivityIndicator, type StyleProp, type ViewStyle, type TextStyle } from 'react-native'
import Svg, { Defs, LinearGradient, Stop, Path, Circle, Rect, Line, SvgXml, Text as SvgText } from 'react-native-svg'
import { ArrowRight } from 'lucide-react-native'
import Text from '../AppText'
import { colors, fonts, textSize, leading } from '../../lib/theme'
import { STACKED_ON_DARK_XML } from '../brand/brandArt'

/** The mark alone, cut from Design's approved stacked logo (same paths, nothing redrawn). */
const markBody = (STACKED_ON_DARK_XML.match(/<g transform="[^"]*">([\s\S]*?)<\/g>/) || [])[1] || ''
const MARK_XML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="2 2 96 90">${markBody}</svg>`

export function Mark({ size = 48, style }: { size?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={style} accessible accessibilityRole="image" accessibilityLabel="Olink Driver">
      <SvgXml xml={MARK_XML} width={size} height={Math.round(size * 90 / 96)} />
    </View>
  )
}

/** (404) 555-0187 as the digits come in. */
export function formatUs(d: string) {
  if (d.length <= 3) return d
  if (d.length <= 6) return `(${d.slice(0, 3)}) ${d.slice(3)}`
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6, 10)}`
}

export function PhoneField({ value, onChange, error, label = 'Mobile number', onSubmit, style }: {
  value: string; onChange: (digits: string) => void; error?: string | null; label?: string; onSubmit?: () => void; style?: StyleProp<ViewStyle>
}) {
  const [focus, setFocus] = useState(false)
  return (
    <View style={style}>
      <Text style={k.label}>{label}</Text>
      <View style={[k.field, focus && k.fieldFocus, !!error && k.fieldError]}>
        <View style={k.prefix}><Text style={k.prefixText}>US +1</Text></View>
        <TextInput
          value={formatUs(value)}
          onChangeText={(t) => onChange(t.replace(/\D/g, '').slice(0, 10))}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          onSubmitEditing={onSubmit}
          keyboardType="phone-pad"
          textContentType="telephoneNumber"
          autoComplete="tel"
          placeholder="(404) 555-0187"
          placeholderTextColor={colors.textTertiary}
          accessibilityLabel={label}
          style={k.input}
        />
      </View>
      {error ? <Text style={k.error}>{error}</Text> : null}
    </View>
  )
}

/** The one filled action: always full lilac, so it never reads as switched off. */
export function GoButton({ label, onPress, loading, arrow = true, style }: {
  label: string; onPress?: () => void; loading?: boolean; arrow?: boolean; style?: StyleProp<ViewStyle>
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} disabled={loading}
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

export function QuietButton({ label, onPress, style, textStyle }: { label: string; onPress?: () => void; style?: StyleProp<ViewStyle>; textStyle?: StyleProp<TextStyle> }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [k.quiet, pressed && { opacity: 0.7 }, style]}>
      <Text style={[k.quietText, textStyle]} numberOfLines={1}>{label}</Text>
    </Pressable>
  )
}

/** Terms line that sits with the button it belongs to, links in lilac. */
export function Legal({ style, align = 'center' }: { style?: StyleProp<ViewStyle>; align?: 'center' | 'left' }) {
  return (
    <View style={style}>
      <Text style={[k.legal, { textAlign: align }]}>
        By continuing you agree to the <Text style={k.link} accessibilityRole="link">Terms</Text> and <Text style={k.link} accessibilityRole="link">Privacy Policy</Text> of Olink Technologies LLC.
      </Text>
    </View>
  )
}

/** Six code boxes over one real field (paste and SMS autofill work). */
export function CodeBoxes({ code, onChange, size = 'lg', style }: { code: string; onChange: (c: string) => void; size?: 'lg' | 'xl'; style?: StyleProp<ViewStyle> }) {
  const ref = useRef<TextInput>(null)
  useEffect(() => { const id = setTimeout(() => ref.current?.focus(), 300); return () => clearTimeout(id) }, [])
  const h = size === 'xl' ? 62 : 54
  return (
    <View style={style}>
      <Pressable accessible={false} onPress={() => ref.current?.focus()} style={k.codeRow}>
        {Array.from({ length: 6 }).map((_, i) => (
          <View key={i} style={[k.codeBox, { minHeight: h }, code.length === i && k.codeBoxOn, !!code[i] && k.codeBoxFull]}>
            <Text style={[k.codeDigit, size === 'xl' && { fontSize: 28 }]}>{code[i] || ''}</Text>
          </View>
        ))}
      </Pressable>
      <TextInput ref={ref} value={code} onChangeText={(v) => onChange(v.replace(/\D/g, '').slice(0, 6))}
        keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="sms-otp" caretHidden
        accessibilityLabel="6-digit code" style={k.codeInput} />
    </View>
  )
}

export function useCountdown(from = 30) {
  const [n, setN] = useState(from)
  useEffect(() => { if (n <= 0) return; const id = setTimeout(() => setN(n - 1), 1000); return () => clearTimeout(id) }, [n])
  return [n, () => setN(from)] as const
}

/** The Driver app's lane signature as a route: pickup, the truck, delivery. Decorative. */
export function RouteArt({ height, progress = 0.62, band, style }: { height: number; progress?: number; band?: boolean; style?: StyleProp<ViewStyle> }) {
  const tx = 40 + progress * 320
  const ty = 190 - Math.sin(progress * Math.PI) * 120 + progress * -10
  return (
    <View pointerEvents="none" style={[{ height, overflow: 'hidden' }, style]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width="100%" height="100%" viewBox={band ? '0 28 400 190' : '0 0 400 260'} preserveAspectRatio={band ? 'xMidYMid meet' : 'xMidYMid slice'}>
        <Defs>
          <LinearGradient id="lane" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={colors.laneA} />
            <Stop offset="0.5" stopColor={colors.laneB} />
            <Stop offset="1" stopColor={colors.laneC} />
          </LinearGradient>
          <LinearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.bg} stopOpacity={0} />
            <Stop offset="1" stopColor={colors.bg} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        {Array.from({ length: 9 }).map((_, i) => <Line key={`v${i}`} x1={i * 50} y1={0} x2={i * 50 - 40} y2={260} stroke={colors.textPrimary} strokeOpacity={0.05} strokeWidth={1} />)}
        {Array.from({ length: 6 }).map((_, i) => <Line key={`h${i}`} x1={0} y1={i * 52 + 10} x2={400} y2={i * 52 - 10} stroke={colors.textPrimary} strokeOpacity={0.05} strokeWidth={1} />)}
        <Path d="M40 190 C 120 40, 250 40, 360 170" stroke={colors.textPrimary} strokeOpacity={0.12} strokeWidth={10} fill="none" strokeLinecap="round" />
        <Path d="M40 190 C 120 40, 250 40, 360 170" stroke="url(#lane)" strokeWidth={4} fill="none" strokeLinecap="round" strokeDasharray="1 10" />
        <Path d="M40 190 C 120 40, 250 40, 360 170" stroke="url(#lane)" strokeWidth={4} fill="none" strokeLinecap="round" strokeDasharray={`${progress * 380} 1000`} />
        <Circle cx={40} cy={190} r={9} fill={colors.bg} stroke={colors.laneA} strokeWidth={4} />
        <Circle cx={360} cy={170} r={9} fill={colors.bg} stroke={colors.laneC} strokeWidth={4} />
        <Circle cx={tx} cy={ty} r={26} fill={colors.laneB} fillOpacity={0.16} />
        <Circle cx={tx} cy={ty} r={11} fill={colors.slit} />
        {band ? null : <Rect x={0} y={150} width={400} height={110} fill="url(#fade)" />}
      </Svg>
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
  error: { fontSize: 14, color: colors.error, marginTop: 7 },
  go: { minHeight: 52, borderRadius: 13, backgroundColor: colors.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 20, shadowColor: colors.accent, shadowOpacity: 0.28, shadowRadius: 16, shadowOffset: { width: 0, height: 6 } },
  goText: { fontSize: 16, fontWeight: '700', color: colors.accentInk, letterSpacing: 0.1 },
  quiet: { minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  quietText: { fontSize: 15.5, fontWeight: '600', color: colors.accent },
  legal: { fontSize: 13, lineHeight: 18, color: colors.textMuted },
  link: { color: colors.accent, textDecorationLine: 'underline' },
  codeRow: { flexDirection: 'row', gap: 8, justifyContent: 'space-between' },
  codeBox: { flex: 1, maxWidth: 54, borderRadius: 13, borderWidth: 1, borderColor: colors.inputLine, backgroundColor: 'rgba(255,255,255,0.045)', alignItems: 'center', justifyContent: 'center' },
  codeBoxOn: { borderColor: colors.accent, borderWidth: 1.5, backgroundColor: colors.accentSoft },
  codeBoxFull: { borderColor: colors.accentLine },
  codeDigit: { fontFamily: fonts.mono, fontSize: 24, color: colors.textPrimary },
  codeInput: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, color: 'transparent', backgroundColor: 'transparent', fontSize: 1, opacity: 0.02 },
})

/** Intro copy shared by the three options (English only for the review; Spanish comes with the pick). */
export const INTRO = [
  {
    key: 'stops', title: 'Every stop, in order', sub: 'Your loads show up here. Tap a stop and your maps app takes you there.',
    rows: [
      { key: 'pin', title: 'Pickup and delivery', line: 'Times, addresses, load numbers' },
      { key: 'nav', title: 'One-tap directions', line: 'Opens your maps app' },
      { key: 'eye', title: 'The office sees where you are', line: 'Fewer check calls' },
    ],
  },
  {
    key: 'status', title: 'Update a load in one tap', sub: 'Arrived, loaded, delivered. The office sees it the moment you tap.',
    rows: [
      { key: 'check', title: 'One tap per step', line: 'No calls, no texts to the office' },
      { key: 'cam', title: 'Photo of the signed papers', line: 'Take the POD at delivery' },
      { key: 'hist', title: 'Every load you hauled', line: 'Look back any time' },
    ],
  },
  {
    key: 'pay', title: 'See what you earned', sub: 'Pay for every load, with fuel and deductions shown line by line.',
    rows: [
      { key: 'wallet', title: 'Pay for each load', line: 'As soon as it is delivered' },
      { key: 'fuel', title: 'Fuel and deductions', line: 'Nothing hidden' },
      { key: 'pdf', title: 'Settlement PDFs', line: 'Download and share' },
    ],
  },
] as const

/** Display type as the dashboard sets it: Plus Jakarta Sans Bold, tight, line height 1.06. */
export function display(size: number): TextStyle {
  // The dashboard sets -0.035em; Plus Jakarta's narrow word space needs a little less on a phone.
  return { fontFamily: 'PlusJakartaSans_700Bold', fontSize: size, lineHeight: Math.round(size * 1.1), letterSpacing: -0.02 * size, color: colors.textPrimary }
}

/** Headline lines filled with the lane gradient, like the dashboard's sign-in headline. */
export function LaneText({ lines, size, style }: { lines: string[]; size: number; style?: StyleProp<ViewStyle> }) {
  const lh = Math.round(size * 1.1)
  return (
    <View style={style} accessible accessibilityRole="header" accessibilityLabel={lines.join(' ')}>
      <Svg width="100%" height={lh * lines.length + Math.round(size * 0.2)}>
        <Defs>
          <LinearGradient id="laneText" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={colors.laneA} /><Stop offset="0.55" stopColor={colors.laneB} /><Stop offset="1" stopColor={colors.laneC} />
          </LinearGradient>
        </Defs>
        {lines.map((l, n) => (
          <SvgText key={n} x={0} y={lh * n + size * 0.92} fill="url(#laneText)" fontFamily="PlusJakartaSans_700Bold" fontSize={size} letterSpacing={-0.02 * size}>{l}</SvgText>
        ))}
      </Svg>
    </View>
  )
}

/** The dashboard's card-v5: top-lit fill, hairline edge, a soft fall-off. */
export function Card({ children, style, radius = 20 }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; radius?: number }) {
  return (
    <View style={[{ borderRadius: radius, borderWidth: 1, borderColor: '#26282F', overflow: 'hidden', shadowColor: '#000', shadowOpacity: 0.7, shadowRadius: 18, shadowOffset: { width: 0, height: 14 } }, style]}>
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none">
        <Defs><LinearGradient id="cardV5" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#14161D" /><Stop offset="1" stopColor="#101217" /></LinearGradient></Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#cardV5)" />
      </Svg>
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 1, backgroundColor: 'rgba(255,255,255,0.045)' }} />
      {children}
    </View>
  )
}

/** "English · Español", as on the dashboard's sign-in. */
export function LangSwitch({ style }: { style?: StyleProp<ViewStyle> }) {
  const [lang, setLang] = useState<'en' | 'es'>('en')
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 4 }, style]} accessibilityRole="radiogroup" accessibilityLabel="Language">
      {(['en', 'es'] as const).map((l, n) => (
        <React.Fragment key={l}>
          {n > 0 ? <Text style={{ color: colors.textTertiary, fontSize: 13.5 }}>·</Text> : null}
          <Pressable accessibilityRole="radio" accessibilityState={{ checked: lang === l }} aria-checked={lang === l} onPress={() => setLang(l)} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 }}>
            <Text style={{ fontSize: 13.5, fontWeight: lang === l ? '600' : '400', color: lang === l ? colors.textPrimary : colors.textMuted }}>{l === 'en' ? 'English' : 'Español'}</Text>
          </Pressable>
        </React.Fragment>
      ))}
    </View>
  )
}

/** The dashboard's section label: a short lane dash, then small spaced capitals in mono. */
export function Eyebrow({ children, style, center }: { children: string; style?: StyleProp<ViewStyle>; center?: boolean }) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 8 }, center && { justifyContent: 'center' }, style]}>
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
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 24, paddingHorizontal: 10, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: '#26282F', alignSelf: 'flex-start' }}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c }} />
      <Text style={{ fontSize: 13, lineHeight: 16, fontWeight: '600', color: colors.textSecondary }}>{label}</Text>
    </View>
  )
}
