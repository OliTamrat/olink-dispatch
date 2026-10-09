import { colors } from '../../lib/theme';
import { useState } from 'react'
import { View, StyleSheet, Pressable, ScrollView, Alert } from 'react-native';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import * as ImagePicker from 'expo-image-picker'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, Shield, Plus, FileText, Camera, Image as ImageIcon, Calendar } from 'lucide-react-native'

interface DocItem { name: string; uploaded: boolean; uri?: string }

export default function InsuranceScreen() {
  const insets = useSafeAreaInsets()
  const router = useRouter()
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
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} style={s.backBtn}>
          <ChevronLeft size={22} color={colors.textPrimary} />
        </Pressable>
        <Text style={s.title}>{t('insurance.title')}</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 60 }}>
        <View style={s.heroCard}>
          <Shield size={36} color={colors.brandLight} />
          <Text style={s.heroTitle}>{t('insurance.keepDocsCurrent')}</Text>
          <Text style={s.heroSub}>{t('insurance.uploadPhotos')}</Text>
        </View>

        <Text style={s.sectionTitle}>{t('insurance.documents')}</Text>
        {docs.map((doc, i) => (
          <Pressable key={doc.name} onPress={() => uploadDoc(i)} style={s.docCard}>
            <View style={[s.docIcon, { backgroundColor: doc.uploaded ? 'rgba(16,185,129,0.1)' : 'rgba(113,113,122,0.1)' }]}>
              {doc.uploaded ? <FileText size={20} color={colors.success} /> : <Plus size={20} color={colors.textMuted} />}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.docName}>{doc.name}</Text>
              <Text style={[s.docStatus, { color: doc.uploaded ? colors.success : colors.textSecondary }]}>
                {doc.uploaded ? t('insurance.uploaded') : t('insurance.tapToUpload')}
              </Text>
            </View>
            <Camera size={18} color={colors.textSecondary} />
          </Pressable>
        ))}
      </ScrollView>
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12 },
  backBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '700', color: colors.textPrimary },
  heroCard: { alignItems: 'center', gap: 12, backgroundColor: colors.card, borderRadius: 20, padding: 28, marginTop: 16, marginBottom: 20, borderWidth: 0.5, borderColor: colors.border },
  heroTitle: { fontSize: 18, fontWeight: '700', color: colors.textPrimary, textAlign: 'center' },
  heroSub: { fontSize: 14, color: colors.textSecondary, textAlign: 'center', lineHeight: 20 },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: colors.textSecondary, letterSpacing: 1.5, marginBottom: 10 },
  docCard: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.card, borderRadius: 14, padding: 16, marginBottom: 8, borderWidth: 0.5, borderColor: colors.border },
  docIcon: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  docName: { fontSize: 15, fontWeight: '600', color: colors.textPrimary },
  docStatus: { fontSize: 13, marginTop: 2 },
})
