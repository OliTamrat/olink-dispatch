// Code screen, "Night route": the 3D logo alone above the sheet; the code checks itself at six digits.
import { useEffect, useState } from 'react'
import { View, StyleSheet, KeyboardAvoidingView, Platform, ScrollView, Pressable, useWindowDimensions } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { useTranslation } from 'react-i18next'
import { CheckCircle2, ChevronLeft } from 'lucide-react-native'
import Text from '../../components/AppText'
import { Screen } from '../../components/ui'
import { toast } from '@/components/Toast'
import Logo3D from '@/components/brand/Logo3D'
import { heroCenter } from '@/components/auth/hero'
import { CodeBoxes, GoButton, QuietButton, Eyebrow, display, formatUs, usDigits, SHEET } from '@/components/auth/kit'
import { verifyOtp, requestOtp, registerPushToken } from '@/lib/api'
import { registerForPushNotifications } from '@/lib/notifications'
import { colors } from '../../lib/theme'

const CODE_LENGTH = 6
const RESEND_WAIT_S = 30

export default function OtpScreen() {
  const { t } = useTranslation()
  const { phone = '' } = useLocalSearchParams<{ phone: string }>()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const short = height < 700
  const [heroH, setHeroH] = useState(0)

  const [code, setCode] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [verified, setVerified] = useState(false)
  const [resendIn, setResendIn] = useState(RESEND_WAIT_S)

  useEffect(() => { if (code.length === CODE_LENGTH && !loading && !verified) handleVerify() }, [code])
  useEffect(() => {
    if (resendIn <= 0) return
    const id = setTimeout(() => setResendIn((n) => n - 1), 1000)
    return () => clearTimeout(id)
  }, [resendIn])

  async function handleResend() {
    setResendIn(RESEND_WAIT_S)
    try {
      await requestOtp(phone)
      toast.info(t('auth.codeResent', 'We sent a new code.'))
    } catch (e: any) {
      setError(e?.response?.data?.detail || t('auth.sendFailed'))
    }
  }

  async function handleVerify() {
    if (loading || verified) return
    if (code.length < CODE_LENGTH) return setError(t('auth.codeShort', 'Enter all 6 digits.'))
    setError(null)
    setLoading(true)
    try {
      await verifyOtp(phone, code)
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      setVerified(true)
      registerForPushNotifications().then((token) => { if (token) registerPushToken(token) }).catch(() => {})
      setTimeout(() => router.replace('/(tabs)'), 600)
    } catch (e: any) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      // A 429 says to wait; anything else means the code was not accepted.
      setError(e?.response?.status === 429 ? e.response.data?.detail || t('auth.tooManyTries') : t('auth.invalidCode'))
      setCode('')
    } finally {
      setLoading(false)
    }
  }

  const topBar = insets.top + 48
  const cy = heroCenter(heroH, topBar, SHEET.overlap)
  const logo = short ? 64 : 84
  const shown = formatUs(usDigits(phone))
  const [before, after = ''] = t('auth.sentToAuto', 'Sent to {{phone}}. Your phone may fill it in.').split('{{phone}}')
  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" bounces={false} contentContainerStyle={{ flexGrow: 1 }}>
          <View style={[s.hero, { minHeight: topBar + logo * 2 }]} onLayout={(e) => setHeroH(Math.round(e.nativeEvent.layout.height))}>
            <View style={[s.topRow, { paddingTop: insets.top + 4 }]}>
              <Pressable accessibilityRole="button" accessibilityLabel={t('common.back', 'Back')} onPress={() => router.back()} style={s.back}>
                <ChevronLeft size={22} color={colors.textPrimary} />
              </Pressable>
            </View>
            {heroH ? <View style={[s.logo, { top: cy - logo / 2 }]}><Logo3D size={logo} words={false} /></View> : null}
          </View>
          <View style={[s.sheet, { paddingBottom: insets.bottom + 16, paddingTop: short ? 20 : 26 }]}>
            <Eyebrow>{t('auth.step2', 'Step 2 of 2')}</Eyebrow>
            <Text style={[display(short ? 26 : 30), { marginTop: 8 }]} accessibilityRole="header">{t('auth.enterTheCode', 'Enter the code')}</Text>
            <Text style={s.sub}>{before}<Text style={s.phone}>{shown}</Text>{after}</Text>
            <CodeBoxes code={code} onChange={(c) => { setCode(c); setError(null) }} done={verified} editable={!verified} style={{ marginTop: short ? 16 : 20 }} />
            {error ? <Text style={s.error} accessibilityLiveRegion="polite">{error}</Text> : null}
            {verified ? (
              <View style={s.verified} accessibilityLiveRegion="polite">
                <CheckCircle2 size={22} color={colors.success} />
                <Text style={s.verifiedText}>{t('auth.verified')}</Text>
              </View>
            ) : (
              <GoButton label={t('auth.continue', 'Continue')} loading={loading} onPress={handleVerify} style={{ marginTop: 16 }} />
            )}
            <View style={s.row}>
              {resendIn > 0 || verified
                ? <Text style={s.muted}>{t('auth.textAgainIn', 'Text me again in {{t}}', { t: `0:${String(Math.max(resendIn, 0)).padStart(2, '0')}` })}</Text>
                : <QuietButton label={t('auth.textAgain', 'Text me again')} onPress={handleResend} />}
              <Text style={s.muted}>·</Text>
              <QuietButton label={t('auth.changeNumber', 'Change number')} onPress={() => router.back()} disabled={verified} />
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  )
}

const s = StyleSheet.create({
  hero: { flex: 1 },
  topRow: { flexDirection: 'row', paddingHorizontal: 14 },
  back: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(18,20,26,0.82)', borderWidth: 1, borderColor: SHEET.line, alignItems: 'center', justifyContent: 'center' },
  logo: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  sheet: { marginTop: -SHEET.overlap, paddingHorizontal: 22, borderTopLeftRadius: SHEET.radius, borderTopRightRadius: SHEET.radius, backgroundColor: SHEET.bg, borderTopWidth: 1, borderColor: SHEET.line },
  sub: { fontSize: 15, lineHeight: 21, color: colors.textMuted, marginTop: 6 },
  phone: { color: colors.textPrimary, fontWeight: '600' },
  error: { fontSize: 14, lineHeight: 19, color: colors.error, textAlign: 'center', marginTop: 12 },
  verified: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 52, marginTop: 16 },
  verifiedText: { fontSize: 16, fontWeight: '600', color: colors.success },
  row: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, marginTop: 10, minHeight: 44 },
  muted: { fontSize: 14.5, color: colors.textMuted },
})
