import { textSize, colors } from '../../lib/theme';
import { StyleSheet, ScrollView, Alert } from 'react-native';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import Constants from 'expo-constants'
import * as Haptics from 'expo-haptics'
import { useTranslation } from 'react-i18next'
import { Globe, Bell, MapPin, Shield, Trash2 } from 'lucide-react-native'
import { Screen, BackBar, PageHeader, SectionLabel, Panel, ListRow, IconTile, Button, GUTTER } from '../../components/ui'
import { requestAccountDeletion } from '../../lib/api'
import { toast } from '../../components/Toast'

/**
 * Settings. Only things that actually do something are here: the dark-mode,
 * sound and haptics switches that used to sit on this page changed nothing.
 */
export default function SettingsScreen() {
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { t, i18n } = useTranslation()
  const go = (path: string) => () => { Haptics.selectionAsync(); router.push(path as never) }

  const confirmDelete = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)
    Alert.alert(t('settings.deleteAccount'), t('settings.deleteWarning'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('settings.requestDeletion'),
        style: 'destructive',
        onPress: async () => {
          try {
            await requestAccountDeletion()
            toast.success(t('settings.deletionRequested'))
          } catch {
            toast.error(t('settings.deletionFailed'))
          }
        },
      },
    ])
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: insets.bottom + 40 }}>
        <BackBar label={t('settings.title')} />
        <PageHeader title={t('settings.title')} />

        <SectionLabel style={{ marginTop: 0 }}>{t('settings.general')}</SectionLabel>
        <Panel>
          <ListRow leading={<IconTile icon={Globe} />} title={t('account.language')} subtitle={i18n.language === 'es' ? 'Español' : 'English'} chevron onPress={go('/account/language')} />
          <ListRow leading={<IconTile icon={Bell} />} title={t('settings.notifications')} chevron onPress={go('/account/notifications')} />
        </Panel>

        <SectionLabel>{t('settings.privacyData')}</SectionLabel>
        <Panel>
          <ListRow leading={<IconTile icon={MapPin} />} title={t('settings.gpsLocation')} chevron onPress={go('/account/gps')} />
          <ListRow leading={<IconTile icon={Shield} />} title={t('settings.privacyPolicy')} chevron onPress={() => router.push({ pathname: '/account/legal', params: { type: 'privacy' } })} />
        </Panel>

        <SectionLabel>{t('settings.account')}</SectionLabel>
        <Button label={t('settings.deleteAccount')} variant="danger" icon={Trash2} onPress={confirmDelete} />

        <Text style={s.version}>Olink Driver v{Constants.expoConfig?.version ?? '?'} · olinkgo.us</Text>
      </ScrollView>
    </Screen>
  )
}

const s = StyleSheet.create({
  version: { fontSize: textSize.min, color: colors.textMuted, textAlign: 'center', marginTop: 28 },
})
