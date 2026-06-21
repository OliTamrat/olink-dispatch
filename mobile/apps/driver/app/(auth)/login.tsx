import { useState } from 'react'
import { View, Text, KeyboardAvoidingView, Platform, ScrollView } from 'react-native'
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Truck, Phone, ArrowRight } from 'lucide-react-native'
import { Button, Input, palette, spacing, typography, radius } from '@olink/ui'
import { api, useAuthStore } from '@olink/shared'

export default function LoginScreen() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const [phone, setPhone] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleRequestOtp() {
    if (!phone.trim()) return
    setError(null)
    setLoading(true)
    try {
      await api.requestOtp(phone)
      router.push({ pathname: '/(auth)/otp', params: { phone } })
    } catch (e: any) {
      setError(e?.response?.data?.detail || 'Failed to send code. Check your number.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: '#09090B' }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: 'center',
          paddingHorizontal: spacing.xxl,
          paddingTop: insets.top + spacing.huge,
          paddingBottom: insets.bottom + spacing.huge,
        }}
        keyboardShouldPersistTaps="handled"
      >
        {/* Logo */}
        <View style={{ alignItems: 'center', marginBottom: spacing.section }}>
          <View style={{
            width: 72,
            height: 72,
            borderRadius: radius.xl,
            backgroundColor: palette.brand,
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: spacing.lg,
          }}>
            <Truck size={32} color="#fff" />
          </View>
          <Text style={{ ...typography.title1, color: '#FAFAFA', textAlign: 'center' }}>
            Olink Driver
          </Text>
          <Text style={{ ...typography.subhead, color: '#52525B', marginTop: spacing.xs, textAlign: 'center' }}>
            Sign in with your phone number
          </Text>
        </View>

        {/* Phone Input */}
        <Input
          label="Phone Number"
          placeholder="+1 (202) 555-0100"
          keyboardType="phone-pad"
          autoComplete="tel"
          value={phone}
          onChangeText={setPhone}
          icon={<Phone size={18} color="#9CA3AF" />}
          error={error || undefined}
          style={{ backgroundColor: '#18181B', borderColor: '#27272A' }}
          containerStyle={{ marginBottom: spacing.xxl }}
        />

        {/* Send OTP Button */}
        <Button
          label="Send Verification Code"
          onPress={handleRequestOtp}
          loading={loading}
          disabled={!phone.trim()}
          fullWidth
          size="lg"
          iconRight={<ArrowRight size={18} color="#fff" />}
        />

        {/* Footer */}
        <Text style={{
          ...typography.caption1,
          color: '#52525B',
          textAlign: 'center',
          marginTop: spacing.xxxl,
        }}>
          A 6-digit code will be sent via SMS{'\n'}to verify your identity.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}
