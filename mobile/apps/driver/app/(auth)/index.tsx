import { colors, fonts } from '../../lib/theme';
import { useState } from 'react'
import { View, TextInput, Pressable, StyleSheet, KeyboardAvoidingView, Platform, ActivityIndicator } from 'react-native';
import Text from '../../components/AppText';
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { Truck, Shield, Zap } from 'lucide-react-native'
import { useTranslation } from 'react-i18next'
import { requestOtp } from '@/lib/api'

export default function LoginScreen() {
  const { t } = useTranslation()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const [phone, setPhone] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSend() {
    if (!phone.trim()) return
    setError(null)
    setLoading(true)
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    try {
      await requestOtp(phone)
      router.push({ pathname: '/(auth)/otp', params: { phone } })
    } catch (e: any) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      setError(e?.response?.data?.detail || 'Failed to send code. Check your number.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <KeyboardAvoidingView style={s.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[s.inner, { paddingTop: insets.top + 40, paddingBottom: insets.bottom + 24 }]}>

        {/* Hero section */}
        <View style={s.heroSection}>
          <View style={s.logoRow}>
            <View style={s.logo}>
              <Truck size={32} color={colors.white} strokeWidth={1.5} />
            </View>
          </View>
          <Text style={s.appName}>{t('auth.appName')}</Text>
          <Text style={s.tagline}>{t('auth.signInTitle')}</Text>

          {/* Trust badges */}
          <View style={s.badges}>
            <View style={s.badge}>
              <Shield size={14} color={colors.success} />
              <Text style={s.badgeText}>Secure</Text>
            </View>
            <View style={s.badge}>
              <Zap size={14} color={colors.warning} />
              <Text style={s.badgeText}>Real-time</Text>
            </View>
            <View style={s.badge}>
              <Truck size={14} color={colors.brandLight} />
              <Text style={s.badgeText}>Built for truckers</Text>
            </View>
          </View>
        </View>

        {/* Login form */}
        <View style={s.formSection}>
          <Text style={s.formTitle}>Sign in to your account</Text>
          <View>
            <Text style={s.label}>{t('auth.phoneLabel')}</Text>
            <TextInput
              value={phone}
              onChangeText={setPhone}
              placeholder="+1 (202) 555-0100"
              placeholderTextColor={colors.textMuted}
              keyboardType="phone-pad"
              autoComplete="tel"
              textContentType="telephoneNumber"
              style={s.input}
            />
          </View>

          {error && <Text style={s.error}>{error}</Text>}

          <Pressable
            onPress={handleSend}
            disabled={loading || !phone.trim()}
            style={({ pressed }) => [
              s.button,
              { opacity: loading || !phone.trim() ? 0.4 : pressed ? 0.85 : 1 },
            ]}
          >
            {loading ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Text style={s.buttonText}>{t('auth.sendCode')}</Text>
            )}
          </Pressable>
        </View>

        {/* Footer */}
        <View style={s.footer}>
          <Text style={s.footerText}>
            By continuing, you agree to our{' '}
            <Text style={s.footerLink}>Terms of Service</Text>
            {' '}and{' '}
            <Text style={s.footerLink}>Privacy Policy</Text>
          </Text>
          <Text style={s.footerBrand}>Olink Technologies PLC</Text>
        </View>
      </View>
    </KeyboardAvoidingView>
  )
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  inner: { flex: 1, justifyContent: 'space-between', paddingHorizontal: 24 },
  heroSection: { alignItems: 'center' },
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 16 },
  logo: {
    width: 72, height: 72, borderRadius: 22,
    backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center',
    shadowColor: colors.brand, shadowOpacity: 0.5, shadowRadius: 24, elevation: 12,
  },
  appName: { fontSize: 36, fontFamily: fonts.display, color: colors.textPrimary, letterSpacing: -0.2 },
  tagline: { fontSize: 16, color: colors.textSecondary, marginTop: 8, textAlign: 'center', lineHeight: 24 },
  badges: { flexDirection: 'row', gap: 10, marginTop: 24 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: colors.card, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20, borderWidth: 0.5, borderColor: colors.border },
  badgeText: { fontSize: 12, fontWeight: '600', color: '#D4D4D8' },
  formSection: { gap: 16 },
  formTitle: { fontSize: 20, fontWeight: '700', color: colors.textPrimary, marginBottom: 4 },
  label: { fontSize: 13, fontWeight: '600', color: colors.textSecondary, marginBottom: 8, letterSpacing: 0.3 },
  input: {
    height: 56, borderRadius: 16, paddingHorizontal: 20,
    fontSize: 18, color: colors.textPrimary, fontWeight: '500',
    backgroundColor: colors.card, borderWidth: 1.5, borderColor: colors.border,
  },
  error: { fontSize: 14, color: colors.error, textAlign: 'center' },
  button: {
    height: 56, borderRadius: 16, backgroundColor: colors.brand,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: colors.brand, shadowOpacity: 0.4, shadowRadius: 16, elevation: 8,
  },
  buttonText: { fontSize: 17, fontWeight: '700', color: colors.white },
  footer: { alignItems: 'center', gap: 8 },
  footerText: { fontSize: 12, color: colors.textMuted, textAlign: 'center', lineHeight: 18 },
  footerLink: { color: colors.brandLight, fontWeight: '600' },
  footerBrand: { fontSize: 11, color: colors.textMuted, fontWeight: '600', letterSpacing: 0.5 },
})
