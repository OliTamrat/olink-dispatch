import { colors } from '../../lib/theme';
import { useState } from 'react'
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { useTranslation } from 'react-i18next'
import { Check } from 'lucide-react-native'
import { Screen, BackBar, PageHeader, Panel, ListRow, GUTTER } from '../../components/ui'
import { setLanguage } from '@/lib/i18n'

const LANGUAGES = [
  { code: 'en' as const, label: 'English', native: 'English' },
  { code: 'es' as const, label: 'Spanish', native: 'Español' },
]

export default function LanguageScreen() {
  const insets = useSafeAreaInsets()
  const { i18n, t } = useTranslation()
  const [selected, setSelected] = useState(i18n.language)

  async function selectLang(code: 'en' | 'es') {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    setSelected(code)
    await setLanguage(code)
  }

  return (
    <Screen>
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER }}>
        <BackBar label={t('account.language')} />
        <PageHeader title={t('account.language')} subtitle={selected === 'es' ? 'El idioma de la aplicación cambia de inmediato.' : 'The app language changes right away.'} />
        <Panel>
          {LANGUAGES.map((lang) => (
            <ListRow
              key={lang.code}
              title={lang.native}
              titleStyle={selected === lang.code ? { color: colors.accent } : undefined}
              subtitle={lang.label}
              trailing={selected === lang.code ? <Check size={20} color={colors.accent} /> : undefined}
              onPress={() => selectLang(lang.code)}
            />
          ))}
        </Panel>
      </View>
    </Screen>
  )
}
