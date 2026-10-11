import { textSize, colors, fonts } from '../../lib/theme';
import { useState, useRef, useEffect } from 'react'
import { View, TextInput, Pressable, StyleSheet, KeyboardAvoidingView, Platform } from 'react-native';
import Text from '../../components/AppText';
import { Screen, BackBar, Eyebrow, Button } from '../../components/ui';
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { CheckCircle2 } from 'lucide-react-native'
import { useTranslation } from 'react-i18next'
import { verifyOtp, requestOtp, registerPushToken } from '@/lib/api'
import { registerForPushNotifications } from '@/lib/notifications'

const CODE_LENGTH = 6

export default function OtpScreen() {
  const { t } = useTranslation()
  const { phone } = useLocalSearchParams<{ phone: string }>()
  const router = useRouter()
  const insets = useSafeAreaInsets()

  const [code, setCode] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [verified, setVerified] = useState(false)
  const inputRef = useRef<TextInput>(null)

  useEffect(() => { setTimeout(() => inputRef.current?.focus(), 300) }, [])
  useEffect(() => { if (code.length === CODE_LENGTH && !loading) handleVerify() }, [code])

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
    } catch {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      setError(t('auth.invalidCode'))
      setCode('')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[styles.inner, { paddingTop: insets.top + 8 }]}>
          <BackBar />
          <Eyebrow style={{ marginTop: 20 }}>{t('auth.stepVerify', 'Verify your number')}</Eyebrow>
          <Text style={styles.title}>{t('auth.enterCode')}</Text>
          <Text style={styles.subtitle}>{t('auth.sentTo', 'Sent to {{phone}}', { phone })}</Text>

          <Pressable accessibilityRole="button" accessibilityLabel={t('auth.enterCode')} onPress={() => inputRef.current?.focus()} style={styles.codeRow}>
            {Array.from({ length: CODE_LENGTH }).map((_, i) => {
              const active = !verified && code.length === i
              return (
                <View key={i} style={[styles.codeBox, active && styles.codeBoxActive, verified && styles.codeBoxDone]}>
                  <Text style={[styles.codeDigit, verified && { color: colors.success }]}>{code[i] || ''}</Text>
                </View>
              )
            })}
          </Pressable>

          <TextInput
            ref={inputRef}
            value={code}
            onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, CODE_LENGTH))}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="sms-otp"
            style={{ position: 'absolute', opacity: 0 }}
          />

          {error ? <Text style={styles.error}>{error}</Text> : null}
          {verified ? (
            <View style={styles.verified}>
              <CheckCircle2 size={22} color={colors.success} />
              <Text style={styles.verifiedText}>{t('auth.verified')}</Text>
            </View>
          ) : null}

          <Button
            variant="ghost"
            label={t('auth.resendCode')}
            onPress={() => requestOtp(phone || '')}
            style={{ marginTop: 32, alignSelf: 'center', paddingHorizontal: 24 }}
          />
        </View>
      </KeyboardAvoidingView>
    </Screen>
  )
}

const styles = StyleSheet.create({
  inner: { flex: 1, paddingHorizontal: 24 },
  title: { fontFamily: fonts.display, fontSize: 38, lineHeight: 42, color: colors.textPrimary, marginTop: 6 },
  subtitle: { fontSize: textSize.body, color: colors.textMuted, marginTop: 8, marginBottom: 30 },
  codeRow: { flexDirection: 'row', gap: 8, justifyContent: 'space-between', marginBottom: 20 },
  codeBox: { flex: 1, maxWidth: 54, height: 62, borderRadius: 14, borderWidth: 0.5, borderColor: colors.border, backgroundColor: colors.panel, alignItems: 'center', justifyContent: 'center' },
  codeBoxActive: { borderWidth: 1.5, borderColor: colors.accent },
  codeBoxDone: { borderColor: 'rgba(95,207,155,0.5)', backgroundColor: colors.successSoft },
  codeDigit: { fontFamily: fonts.display, fontSize: 30, color: colors.textPrimary },
  error: { fontSize: textSize.secondary, color: colors.error, textAlign: 'center', marginBottom: 12 },
  verified: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 8 },
  verifiedText: { fontSize: textSize.body, fontWeight: '600', color: colors.success },
})
