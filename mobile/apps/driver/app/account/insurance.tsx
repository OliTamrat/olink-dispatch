import { colors } from '../../lib/theme';
import { useState } from 'react'
import { View, StyleSheet, Pressable, ScrollView, Alert } from 'react-native';
import Text from '../../components/AppText';
import { Screen, BackBar, PageHeader, Panel, ListRow, IconTile, Notice, GUTTER } from '../../components/ui';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import * as ImagePicker from 'expo-image-picker'
import { useTranslation } from 'react-i18next'
import { FileText, Plus } from 'lucide-react-native'
import { GroupHeader } from '@/components/ListKit'

interface DocItem { name: string; uploaded: boolean; uri?: string }

export default function InsuranceScreen() {
  const insets = useSafeAreaInsets()
  const { t } = useTranslation()
  const [docs, setDocs] = useState<DocItem[]>([
    { name: t('insurance.coi'), uploaded: false },
    { name: t('insurance.vehicleRegistration'), uploaded: false },
    { name: t('insurance.cargoInsurance'), uploaded: false },
    { name: t('insurance.workersComp'), uploaded: false },
  ])

  async function uploadDoc(index: number) {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    Alert.alert(t('insurance.uploadDocument'), t('profile.chooseSource'), [
      {
        text: t('profile.camera'), onPress: async () => {
          const { status } = await ImagePicker.requestCameraPermissionsAsync()
          if (status !== 'granted') return
          const result = await ImagePicker.launchCameraAsync({ quality: 0.8 })
          if (!result.canceled && result.assets[0]) {
            const updated = [...docs]
            updated[index] = { ...updated[index], uploaded: true, uri: result.assets[0].uri }
            setDocs(updated)
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
          }
        }
      },
      {
        text: t('profile.photoLibrary'), onPress: async () => {
          const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync()
          if (status !== 'granted') return
          const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 })
          if (!result.canceled && result.assets[0]) {
            const updated = [...docs]
            updated[index] = { ...updated[index], uploaded: true, uri: result.assets[0].uri }
            setDocs(updated)
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
          }
        }
      },
      { text: t('common.cancel'), style: 'cancel' },
    ])
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: insets.bottom + 40 }}>
        <BackBar label={t('insurance.title')} />
        <PageHeader title={t('insurance.keepDocsCurrent')} subtitle={t('insurance.uploadPhotos')} />
        {/* Nothing here is sent to the server yet: say so, rather than tell a
            driver their insurance is "uploaded" when only the phone has it. */}
        <Notice tone="info">{t('insurance.phoneOnly', 'Photos stay on this phone for now. Send them to your dispatcher by email or text.')}</Notice>
        <GroupHeader
          first
          label={t('v5.me.insuranceDocs', 'Papers')}
          count={docs.length}
          trailing={t('v5.me.onPhoneCount', '{{n}} on this phone', { n: docs.filter((d) => d.uploaded).length })}
        />
        <Panel>
          {docs.map((doc, i) => (
            <ListRow
              key={doc.name}
              leading={<IconTile icon={doc.uploaded ? FileText : Plus} tone={doc.uploaded ? colors.success : colors.accent} />}
              title={doc.name}
              subtitle={doc.uploaded ? t('insurance.onPhone', 'Photo on this phone') : t('insurance.tapToAdd', 'Tap to add a photo')}
              chevron
              onPress={() => uploadDoc(i)}
            />
          ))}
        </Panel>
      </ScrollView>
    </Screen>
  )
}
