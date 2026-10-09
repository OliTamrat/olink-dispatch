import { colors } from '../../lib/theme';
import { useState, useEffect } from 'react'
import { View, StyleSheet, Pressable } from 'react-native';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, Check, Globe } from 'lucide-react-native'
import { setLanguage } from '@/lib/i18n'

const LANGUAGES = [
  { code: 'en' as const, label: 'English', native: 'English' },
  { code: 'es' as const, label: 'Spanish', native: 'Espanol' },
]

export default function LanguageScreen() {
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { i18n, t } = useTranslation()
  const [selected, setSelected] = useState(i18n.language)

  async function selectLang(code: 'en' | 'es') {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    setSelected(code)
    await setLanguage(code)
  }

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} style={s.backBtn}>
          <ChevronLeft size={22} color={colors.textPrimary} />
        </Pressable>
        <Text style={s.title}>{t('account.language')}</Text>
        <View style={{ width: 44 }} />
      </View>

      <View style={s.card}>
        {LANGUAGES.map((lang, i) => (
          <Pressable key={lang.code} onPress={() => selectLang(lang.code)}
            style={[s.row, i > 0 && s.divider]}>
            <Globe size={20} color={colors.textSecondary} />
            <View style={{ flex: 1 }}>
              <Text style={s.label}>{lang.label}</Text>
              <Text style={s.native}>{lang.native}</Text>
            </View>
            {selected === lang.code && <Check size={20} color={colors.brandLight} />}
          </Pressable>
        ))}
      </View>

      <Text style={s.hint}>
        {selected === 'es' ? 'El idioma de la aplicacion cambiara inmediatamente' : 'App language will change immediately'}
      </Text>
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: 16 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12 },
  backBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '700', color: colors.textPrimary },
  card: { backgroundColor: colors.card, borderRadius: 16, overflow: 'hidden', borderWidth: 0.5, borderColor: colors.border, marginTop: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18 },
  divider: { borderTopWidth: 0.5, borderTopColor: colors.border },
  label: { fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  native: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
  hint: { fontSize: 14, color: colors.textMuted, textAlign: 'center', marginTop: 24 },
})
