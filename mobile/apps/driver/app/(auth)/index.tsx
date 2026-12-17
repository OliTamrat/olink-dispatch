// Sign-in, "Night route" (Oli's pick, Dec 17 2026): Design's 3D logo in the calm space at the top,
// the form on a sheet at the thumb.
import { useState } from 'react'
import { View, StyleSheet, KeyboardAvoidingView, Platform, ScrollView, useWindowDimensions } from 'react-native'
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { useTranslation } from 'react-i18next'
import Text from '../../components/AppText'
import { Screen } from '../../components/ui'
import Logo3D from '@/components/brand/Logo3D'
import { heroCenter } from '@/components/auth/hero'
import { PhoneField, GoButton, Legal, LaneText, LangSwitch, display, SHEET } from '@/components/auth/kit'
import { requestOtp } from '@/lib/api'
import { colors } from '../../lib/theme'

export default function LoginScreen() {
  const { t } = useTranslation()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const short = height < 700
  const [heroH, setHeroH] = useState(0)
  const [phone, setPhone] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSend() {
    if (loading) return
    if (phone.length < 10) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
      return setError(t('auth.badNumber', 'Enter your 10-digit mobile number.'))
    }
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

  const topBar = insets.top + 44
  const cy = heroCenter(heroH, topBar, SHEET.overlap)
  const logo = short ? 72 : 96
  const size = short ? 26 : 30
  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" bounces={false} contentContainerStyle={{ flexGrow: 1 }}>
          <View style={[s.hero, { minHeight: topBar + logo * 2.4 }]} onLayout={(e) => setHeroH(Math.round(e.nativeEvent.layout.height))}>
            <View style={[s.topRow, { paddingTop: insets.top }]}><LangSwitch /></View>
            {heroH ? <View style={[s.logo, { top: cy - logo * 0.86 }]}><Logo3D size={logo} /></View> : null}
          </View>
          <View style={[s.sheet, { paddingBottom: insets.bottom + 16, paddingTop: short ? 20 : 26 }]}>
            <LaneText text={t('auth.lane', 'Your loads.')} size={size} />
            <Text style={display(size)} accessibilityRole="header">{t('auth.headline', 'Your route. Your pay.')}</Text>
            <Text style={s.sub}>{t('auth.signInSub', "Sign in with your mobile number. We'll text you a code, no password.")}</Text>
            <PhoneField value={phone} onChange={(d) => { setPhone(d); setError(null) }} error={error} onSubmit={handleSend} style={{ marginTop: short ? 14 : 20 }} />
            <GoButton label={t('auth.textMeCode', 'Text me a code')} loading={loading} onPress={handleSend} style={{ marginTop: 14 }} />
            <Legal style={{ marginTop: 12 }} />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  )
}

const s = StyleSheet.create({
  hero: { flex: 1 },
  topRow: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 14 },
  logo: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  sheet: { marginTop: -SHEET.overlap, paddingHorizontal: 20, borderTopLeftRadius: SHEET.radius, borderTopRightRadius: SHEET.radius, backgroundColor: SHEET.bg, borderTopWidth: 1, borderColor: SHEET.line },
  sub: { fontSize: 15, lineHeight: 21, color: colors.textMuted, marginTop: 6 },
})
