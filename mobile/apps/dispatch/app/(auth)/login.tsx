import { useState } from 'react'
import { View, Text, KeyboardAvoidingView, Platform, ScrollView, Pressable } from 'react-native'
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Truck, Mail, Lock, Eye, EyeOff, ArrowRight } from 'lucide-react-native'
import { Button, Input, palette, spacing, typography, radius } from '@olink/ui'
import { api, useAuthStore } from '@olink/shared'

export default function LoginScreen() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const setAuth = useAuthStore((s) => s.setAuth)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleLogin() {
    if (!email.trim() || !password) return
    setError(null)
    setLoading(true)
    try {
      const data = await api.login(email, password)
      const me = await api.getMe()
      setAuth({
        role: data.role,
        userName: me.full_name,
        carrierName: me.carrier_name,
        carrierId: data.carrier_id,
      })
    } catch (e: any) {
      setError(e?.response?.data?.detail || 'Invalid email or password')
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
            width: 72, height: 72, borderRadius: radius.xl,
            backgroundColor: palette.brand,
            alignItems: 'center', justifyContent: 'center',
            marginBottom: spacing.lg,
          }}>
            <Truck size={32} color="#fff" />
          </View>
          <Text style={{ ...typography.title1, color: '#FAFAFA', textAlign: 'center' }}>
            Olink Dispatch
          </Text>
          <Text style={{ ...typography.subhead, color: '#52525B', marginTop: spacing.xs, textAlign: 'center' }}>
            Dispatch management for your fleet
          </Text>
        </View>

        {/* Email */}
        <Input
          label="Email"
          placeholder="operator@carrier.com"
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          value={email}
          onChangeText={setEmail}
          icon={<Mail size={18} color="#9CA3AF" />}
          style={{ backgroundColor: '#18181B', borderColor: '#27272A' }}
          containerStyle={{ marginBottom: spacing.lg }}
        />

        {/* Password */}
        <Input
          label="Password"
          placeholder="Enter your password"
          secureTextEntry={!showPw}
          autoComplete="password"
          value={password}
          onChangeText={setPassword}
          icon={<Lock size={18} color="#9CA3AF" />}
          iconRight={
            <Pressable onPress={() => setShowPw(v => !v)}>
              {showPw ? <EyeOff size={18} color="#9CA3AF" /> : <Eye size={18} color="#9CA3AF" />}
            </Pressable>
          }
          error={error || undefined}
          style={{ backgroundColor: '#18181B', borderColor: '#27272A' }}
          containerStyle={{ marginBottom: spacing.xxl }}
        />

        {/* Login Button */}
        <Button
          label="Sign In"
          onPress={handleLogin}
          loading={loading}
          disabled={!email.trim() || !password}
          fullWidth
          size="lg"
          iconRight={<ArrowRight size={18} color="#fff" />}
        />

        {/* Footer */}
        <Text style={{
          ...typography.caption1, color: '#52525B',
          textAlign: 'center', marginTop: spacing.xxxl,
        }}>
          Olink Dispatch v1.0.0{'\n'}olinkgo.us
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}
