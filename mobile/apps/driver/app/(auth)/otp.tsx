import { colors, fonts } from '../../lib/theme';
import { useState, useRef, useEffect } from 'react'
import { View, TextInput, Pressable, StyleSheet, KeyboardAvoidingView, Platform } from 'react-native';
import Text from '../../components/AppText';
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { CheckCircle } from 'lucide-react-native'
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
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={[styles.inner, { paddingTop: insets.top + 16 }]}>
        {/* Back */}
        <Pressable onPress={() => router.back()} style={styles.back}>
          <Text style={styles.backText}>‹</Text>
        </Pressable>

        <Text style={styles.title}>{t('auth.enterCode')}</Text>
        <Text style={styles.subtitle}>Sent to {phone}</Text>

        {/* Code boxes */}
        <Pressable onPress={() => inputRef.current?.focus()} style={styles.codeRow}>
          {Array.from({ length: CODE_LENGTH }).map((_, i) => (
            <View
              key={i}
              style={[
                styles.codeBox,
                {
                  borderColor: verified ? colors.success : code.length === i ? colors.brand : colors.border,
                  backgroundColor: verified ? 'rgba(16,185,129,0.1)' : colors.surface,
                },
              ]}
            >
              <Text style={[styles.codeDigit, { color: verified ? colors.success : colors.textPrimary }]}>
                {code[i] || ''}
              </Text>
            </View>
          ))}
        </Pressable>

        <TextInput
          ref={inputRef}
          value={code}
          onChangeText={t => setCode(t.replace(/\D/g, '').slice(0, CODE_LENGTH))}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          style={{ position: 'absolute', opacity: 0 }}
        />

        {error && <Text style={styles.error}>{error}</Text>}

        {verified && (
          <View style={styles.verifiedWrap}>
            <CheckCircle size={36} color={colors.success} />
            <Text style={styles.verifiedText}>{t('auth.verified')}</Text>
          </View>
        )}

        <Pressable
          onPress={() => requestOtp(phone || '')}
          style={styles.resend}
        >
          <Text style={styles.resendText}>{t('auth.resendCode')}</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  inner: { flex: 1, paddingHorizontal: 24 },
  back: {
    width: 44, height: 44, borderRadius: 14,
    backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center',
    marginBottom: 32,
  },
  backText: { fontSize: 24, color: colors.textPrimary, marginTop: -2 },
  title: { fontSize: 28, fontFamily: fonts.display, color: colors.textPrimary, letterSpacing: -0.2, marginBottom: 8 },
  subtitle: { fontSize: 15, color: colors.textSecondary, marginBottom: 32 },
  codeRow: { flexDirection: 'row', gap: 10, justifyContent: 'center', marginBottom: 24 },
  codeBox: {
    width: 50, height: 60, borderRadius: 14,
    borderWidth: 2, alignItems: 'center', justifyContent: 'center',
  },
  codeDigit: { fontSize: 26, fontWeight: '700' },
  error: { fontSize: 14, color: colors.error, textAlign: 'center', marginBottom: 16 },
  verifiedWrap: { alignItems: 'center', gap: 8, marginTop: 16 },
  verifiedText: { fontSize: 18, fontWeight: '700', color: colors.success },
  resend: { alignSelf: 'center', marginTop: 48 },
  resendText: { fontSize: 16, color: colors.brandLight, fontWeight: '600' },
})
