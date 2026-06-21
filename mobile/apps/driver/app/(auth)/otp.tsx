import { useState, useRef, useEffect } from 'react'
import { View, Text, TextInput, KeyboardAvoidingView, Platform, Pressable } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { ChevronLeft, CheckCircle } from 'lucide-react-native'
import { Button, palette, spacing, typography, radius } from '@olink/ui'
import { api, useAuthStore } from '@olink/shared'

const CODE_LENGTH = 6

export default function OtpScreen() {
  const { phone } = useLocalSearchParams<{ phone: string }>()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const setAuth = useAuthStore((s) => s.setAuth)

  const [code, setCode] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [verified, setVerified] = useState(false)
  const inputRef = useRef<TextInput>(null)

  // Auto-focus
  useEffect(() => {
    setTimeout(() => inputRef.current?.focus(), 300)
  }, [])

  // Auto-submit when 6 digits entered
  useEffect(() => {
    if (code.length === CODE_LENGTH) handleVerify()
  }, [code])

  async function handleVerify() {
    setError(null)
    setLoading(true)
    try {
      const data = await api.verifyOtp(phone || '', code)
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      setVerified(true)
      setAuth({ role: 'driver', driverId: data.driver_id })
      // Brief success state before navigation
      setTimeout(() => router.replace('/(tabs)'), 800)
    } catch (e: any) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      setError('Invalid code. Please try again.')
      setCode('')
    } finally {
      setLoading(false)
    }
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: '#09090B' }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={{
        flex: 1,
        paddingHorizontal: spacing.xxl,
        paddingTop: insets.top + spacing.lg,
      }}>
        {/* Back button */}
        <Pressable
          onPress={() => router.back()}
          style={{
            width: 40, height: 40, borderRadius: radius.md,
            backgroundColor: '#18181B', alignItems: 'center', justifyContent: 'center',
            marginBottom: spacing.xxxl,
          }}
        >
          <ChevronLeft size={20} color="#FAFAFA" />
        </Pressable>

        {/* Title */}
        <Text style={{ ...typography.title1, color: '#FAFAFA', marginBottom: spacing.sm }}>
          Enter verification code
        </Text>
        <Text style={{ ...typography.subhead, color: '#52525B', marginBottom: spacing.xxxl }}>
          Sent to {phone}
        </Text>

        {/* Code Display */}
        <Pressable
          onPress={() => inputRef.current?.focus()}
          style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.xxl, justifyContent: 'center' }}
        >
          {Array.from({ length: CODE_LENGTH }).map((_, i) => (
            <View
              key={i}
              style={{
                width: 48, height: 56,
                borderRadius: radius.md,
                borderWidth: 2,
                borderColor: verified ? palette.success : code.length === i ? palette.brand : '#27272A',
                backgroundColor: verified ? `${palette.success}15` : '#18181B',
                alignItems: 'center', justifyContent: 'center',
              }}
            >
              <Text style={{
                fontSize: 24, fontWeight: '700',
                color: verified ? palette.success : code[i] ? '#FAFAFA' : '#27272A',
              }}>
                {code[i] || ''}
              </Text>
            </View>
          ))}
        </Pressable>

        {/* Hidden input */}
        <TextInput
          ref={inputRef}
          value={code}
          onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, CODE_LENGTH))}
          keyboardType="number-pad"
          autoComplete="sms-otp"
          textContentType="oneTimeCode"
          style={{ position: 'absolute', opacity: 0 }}
        />

        {/* Error */}
        {error && (
          <Text style={{ ...typography.footnote, color: palette.error, textAlign: 'center', marginBottom: spacing.lg }}>
            {error}
          </Text>
        )}

        {/* Success */}
        {verified && (
          <View style={{ alignItems: 'center', gap: spacing.sm }}>
            <CheckCircle size={32} color={palette.success} />
            <Text style={{ ...typography.headline, color: palette.success }}>Verified</Text>
          </View>
        )}

        {/* Resend */}
        {!verified && (
          <Pressable onPress={() => api.requestOtp(phone || '')} style={{ alignSelf: 'center', marginTop: spacing.xxxl }}>
            <Text style={{ ...typography.subhead, color: palette.brand }}>
              Resend Code
            </Text>
          </Pressable>
        )}
      </View>
    </KeyboardAvoidingView>
  )
}
