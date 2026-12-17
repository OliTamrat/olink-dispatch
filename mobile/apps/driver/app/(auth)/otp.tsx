import { textSize, colors, fonts } from '../../lib/theme';
import { useState, useRef, useEffect } from 'react'
import { View, TextInput, Pressable, StyleSheet, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import Text from '../../components/AppText';
import { Screen, BackBar, Eyebrow, Button } from '../../components/ui';
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { CheckCircle2 } from 'lucide-react-native'
import { toast } from '@/components/Toast'
import { useTranslation } from 'react-i18next'
import { verifyOtp, requestOtp, registerPushToken } from '@/lib/api'
import { registerForPushNotifications } from '@/lib/notifications'

const CODE_LENGTH = 6
const RESEND_WAIT_S = 30

export default function OtpScreen() {
  const { t } = useTranslation()
  const { phone } = useLocalSearchParams<{ phone: string }>()
  const router = useRouter()
  const insets = useSafeAreaInsets()

  const [code, setCode] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [verified, setVerified] = useState(false)
  const [resendIn, setResendIn] = useState(RESEND_WAIT_S)
  const inputRef = useRef<TextInput>(null)

  useEffect(() => { setTimeout(() => inputRef.current?.focus(), 300) }, [])
  useEffect(() => { if (code.length === CODE_LENGTH && !loading && !verified) handleVerify() }, [code])
  useEffect(() => {
    if (resendIn <= 0) return
    const id = setTimeout(() => setResendIn((n) => n - 1), 1000)
    return () => clearTimeout(id)
  }, [resendIn])

  async function handleResend() {
    setResendIn(RESEND_WAIT_S)
    try {
      await requestOtp(phone || '')
      toast.info(t('auth.codeResent', 'We sent a new code.'))
    } catch (e: any) {
      setError(e?.response?.data?.detail || t('auth.sendFailed'))
    }
  }

  async function handleVerify() {
    setError(null)
    setLoading(true)
    try {
      await verifyOtp(phone || '', code)
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      setVerified(true)
      // Register push token after successful login
      registerForPushNotifications().then(token => { if (token) registerPushToken(token) }).catch(() => {})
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

  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {/* Scrolls so the Verify button stays reachable above the keyboard on
            small phones and at large text. */}
        <ScrollView
          contentContainerStyle={[styles.inner, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 24 }]}
          keyboardShouldPersistTaps="handled"
        >
          <BackBar />
          <Eyebrow style={{ marginTop: 20 }}>{t('auth.stepVerify', 'Verify your number')}</Eyebrow>
          <Text style={styles.title}>{t('auth.enterCode')}</Text>
          <Text style={styles.subtitle}>{t('auth.sentTo', 'Sent to {{phone}}', { phone })}</Text>

          <View style={styles.codeWrap}>
          <Pressable accessible={false} onPress={() => inputRef.current?.focus()} style={styles.codeRow}>
            {Array.from({ length: CODE_LENGTH }).map((_, i) => {
              const active = !verified && code.length === i
              return (
                <View key={i} style={[styles.codeBox, active && styles.codeBoxActive, verified && styles.codeBoxDone]}>
                  <Text style={[styles.codeDigit, verified && { color: colors.success }]}>{code[i] || ''}</Text>
                </View>
              )
            })}
          </Pressable>

          {/* The real field covers the six boxes, so tapping a box taps the field.
              A zero-size hidden field could not take focus on some devices, which
              left App Review on this screen with no way to type the code. */}
          <TextInput
            ref={inputRef}
            value={code}
            onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, CODE_LENGTH))}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="sms-otp"
            autoFocus
            maxLength={CODE_LENGTH + 2}
            caretHidden
            accessibilityLabel={t('auth.enterCode')}
            editable={!verified}
            style={styles.codeInput}
          />
          </View>

          {error ? <Text style={styles.error}>{error}</Text> : null}
          {verified ? (
            <View style={styles.verified}>
              <CheckCircle2 size={22} color={colors.success} />
              <Text style={styles.verifiedText}>{t('auth.verified')}</Text>
            </View>
          ) : null}

          {!verified ? (
            <Button
              size="lg"
              label={t('auth.verifyCode', 'Verify')}
              loading={loading}
              disabled={code.length < CODE_LENGTH}
              onPress={handleVerify}
              style={{ marginTop: 8 }}
            />
          ) : null}

          <Button
            variant="ghost"
            label={resendIn > 0 ? t('auth.resendIn', 'Resend code in {{s}}s', { s: resendIn }) : t('auth.resendCode')}
            disabled={resendIn > 0 || verified}
            onPress={handleResend}
            style={{ marginTop: 24, alignSelf: 'center', paddingHorizontal: 24 }}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  )
}

const styles = StyleSheet.create({
  inner: { flexGrow: 1, paddingHorizontal: 24 },
  title: { fontFamily: fonts.display, fontSize: 38, lineHeight: 42, color: colors.textPrimary, marginTop: 6 },
  subtitle: { fontSize: textSize.body, color: colors.textMuted, marginTop: 8, marginBottom: 30 },
  codeWrap: { marginBottom: 20 },
  codeRow: { flexDirection: 'row', gap: 8, justifyContent: 'space-between' },
  codeInput: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, color: 'transparent', backgroundColor: 'transparent', fontSize: 1, opacity: 0.02 },
  codeBox: { flex: 1, maxWidth: 54, minHeight: 62, borderRadius: 14, borderWidth: 1, borderColor: colors.inputLine, backgroundColor: colors.panel, alignItems: 'center', justifyContent: 'center' },
  codeBoxActive: { borderWidth: 1.5, borderColor: colors.accent },
  codeBoxDone: { borderColor: 'rgba(95,207,155,0.5)', backgroundColor: colors.successSoft },
  codeDigit: { fontFamily: fonts.display, fontSize: 30, color: colors.textPrimary },
  error: { fontSize: textSize.secondary, color: colors.error, textAlign: 'center', marginBottom: 12 },
  verified: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 8 },
  verifiedText: { fontSize: textSize.body, fontWeight: '600', color: colors.success },
})
