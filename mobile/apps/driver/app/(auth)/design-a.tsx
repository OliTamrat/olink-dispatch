// Design option A, "Brand kit": the Dispatch kit's first-run screen, sized like the dashboard. Review only.
import { useState } from 'react'
import { View, StyleSheet, KeyboardAvoidingView, Platform, ScrollView, useWindowDimensions } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { MessageCircle } from 'lucide-react-native'
import Text from '../../components/AppText'
import { Screen } from '../../components/ui'
import StackedLogo from '@/components/brand/StackedLogo'
import { PhoneField, GoButton, Legal, Card, LangSwitch, display } from '@/components/designs/kit'
import { colors } from '../../lib/theme'

export default function DesignA() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const short = height < 700
  const pre = useLocalSearchParams<{ phone?: string }>()
  const [phone, setPhone] = useState(pre.phone ?? '')
  const [error, setError] = useState<string | null>(null)
  const send = () => {
    if (phone.length < 10) return setError('Enter your 10-digit mobile number.')
    router.push({ pathname: '/(auth)/design-a-code', params: { phone } })
  }
  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[s.inner, { paddingTop: insets.top + (short ? 10 : 18), paddingBottom: insets.bottom + 18 }]}>
          <View style={s.top}>
            <StackedLogo height={38} />
            <LangSwitch />
          </View>
          <View style={{ marginTop: short ? 26 : 52 }}>
            <Text style={display(30)}>Sign in</Text>
            <Text style={s.sub}>Your stops, papers and pay in one place. We'll text you a code, no password.</Text>
          </View>
          <Card style={{ marginTop: short ? 18 : 26 }}>
            <View style={{ padding: 16 }}>
              <PhoneField value={phone} onChange={(d) => { setPhone(d); setError(null) }} error={error} onSubmit={send} />
              <GoButton label="Text me a code" onPress={send} style={{ marginTop: 14 }} />
            </View>
          </Card>
          <Legal style={{ marginTop: 14, paddingHorizontal: 6 }} />
          <View style={s.help}>
            <View style={s.helpIcon}><MessageCircle size={18} color={colors.accent} /></View>
            <Text style={s.helpText}><Text style={s.helpBold}>New driver? </Text>Your company adds you in Olink. Ask your dispatcher for the invite.</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  )
}

const s = StyleSheet.create({
  inner: { flexGrow: 1, paddingHorizontal: 20 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sub: { fontSize: 15.5, lineHeight: 22, color: colors.textMuted, marginTop: 8 },
  help: { marginTop: 'auto', flexDirection: 'row', gap: 12, alignItems: 'center', paddingTop: 20 },
  helpIcon: { width: 36, height: 36, borderRadius: 11, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' },
  helpText: { flex: 1, fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  helpBold: { fontWeight: '700', color: colors.textPrimary },
})
