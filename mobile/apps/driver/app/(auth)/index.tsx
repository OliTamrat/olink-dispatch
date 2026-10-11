import { textSize, leading, colors, fonts } from '../../lib/theme';
import { useState } from 'react'
import { View, StyleSheet, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { Screen, Eyebrow, Field, Button } from '../../components/ui';
import Text from '../../components/AppText';
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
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
      setError(e?.response?.data?.detail || t('auth.sendFailed', 'Could not send the code. Check the number and try again.'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[s.inner, { paddingTop: insets.top + 48, paddingBottom: insets.bottom + 24 }]} keyboardShouldPersistTaps="handled">
          <View style={s.brand}>
            <View style={s.mark}><Text style={s.markText}>O</Text></View>
            <Eyebrow>{t('auth.appName')}</Eyebrow>
          </View>
          <Text style={s.title}>{t('auth.heroTitle', 'Your loads, your route,')} <Text style={s.titleEm}>{t('auth.heroEm', 'your pay.')}</Text></Text>
          <Text style={s.sub}>{t('auth.signInTitle')}</Text>

          <View style={{ marginTop: 28 }}>
            <Field
              label={t('auth.phoneLabel')}
              value={phone}
              onChangeText={setPhone}
              placeholder="+1 (202) 555-0100"
              keyboardType="phone-pad"
              autoComplete="tel"
              textContentType="telephoneNumber"
              style={{ marginTop: 0 }}
            />
            {error ? <Text style={s.error}>{error}</Text> : null}
            <Button size="lg" label={t('auth.sendCode')} loading={loading} disabled={!phone.trim()} onPress={handleSend} style={s.big} />
          </View>

          <View style={s.footer}>
            <Text style={s.footerText}>{t('auth.agree', 'By continuing you agree to the Terms of Service and Privacy Policy.')}</Text>
            <Text style={s.footerText}>Olink Technologies PLC</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  )
}

const s = StyleSheet.create({
  inner: { flexGrow: 1, paddingHorizontal: 24 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 28 },
  mark: { width: 34, height: 34, borderRadius: 10, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  markText: { fontFamily: fonts.display, fontSize: 22, color: colors.accentInk, marginTop: -2 },
  title: { fontFamily: fonts.display, fontSize: 42, lineHeight: 46, color: colors.textPrimary, letterSpacing: -0.4 },
  titleEm: { fontFamily: fonts.displayItalic, color: colors.accent },
  sub: { fontSize: textSize.body, color: colors.textMuted, marginTop: 14, lineHeight: leading.body },
  error: { fontSize: textSize.secondary, color: colors.error, marginTop: 12 },
  big: { height: 58, borderRadius: 16, marginTop: 20 },
  footer: { marginTop: 'auto', paddingTop: 40, alignItems: 'center', gap: 6 },
  footerText: { fontSize: textSize.min, color: colors.textMuted, textAlign: 'center', lineHeight: leading.min },
})
