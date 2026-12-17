import { textSize, leading, colors, fonts } from '../../lib/theme';
import { useEffect, useState } from 'react'
import { View, StyleSheet, ScrollView, Pressable, Image, Alert } from 'react-native';
import Text from '../../components/AppText';
import { Screen, BackBar, Avatar, Panel, InfoRow, GUTTER } from '../../components/ui';
import StatusBadge from '../../components/StatusBadge';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import * as ImagePicker from 'expo-image-picker'
import { useTranslation } from 'react-i18next'
import { Camera } from 'lucide-react-native'
import { getDriverProfile, type DriverProfile } from '@/lib/api'
import { ListSkeleton, ErrorRetry } from '@/components/ListKit'
import { saveProfilePhoto, loadProfilePhoto } from '@/lib/photo'

export default function ProfileScreen() {
  const insets = useSafeAreaInsets()
  const { t } = useTranslation()
  const [profile, setProfile] = useState<DriverProfile | null>(null)
  const [photoUri, setPhotoUri] = useState<string | null>(null)

  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const fetchProfile = () => getDriverProfile().then(p => { if (p) setProfile(p); setFailed(!p); setLoaded(true) })

  useEffect(() => {
    fetchProfile()
    loadProfilePhoto().then(uri => { if (uri) setPhotoUri(uri) })
  }, [])

  async function pickPhoto() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)

    Alert.alert(t('profile.profilePhoto'), t('profile.chooseSource'), [
      {
        text: t('profile.camera'),
        onPress: async () => {
          const { status } = await ImagePicker.requestCameraPermissionsAsync()
          if (status !== 'granted') { Alert.alert(t('profile.permissionNeeded'), t('profile.cameraAccessRequired')); return }
          const result = await ImagePicker.launchCameraAsync({
            allowsEditing: true, aspect: [1, 1], quality: 0.7,
          })
          if (!result.canceled && result.assets[0]) {
            const permanentUri = await saveProfilePhoto(result.assets[0].uri)
            setPhotoUri(permanentUri)
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
          }
        },
      },
      {
        text: t('profile.photoLibrary'),
        onPress: async () => {
          const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync()
          if (status !== 'granted') { Alert.alert(t('profile.permissionNeeded'), t('profile.photoAccessRequired')); return }
          const result = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.7,
          })
          if (!result.canceled && result.assets[0]) {
            const permanentUri = await saveProfilePhoto(result.assets[0].uri)
            setPhotoUri(permanentUri)
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
          }
        },
      },
      { text: t('common.cancel'), style: 'cancel' },
    ])
  }

  const name = profile?.full_name || t('v5.me.driver', 'Driver')

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: insets.bottom + 40 }}>
        <BackBar label={t('profile.title')} />
        <View style={s.hero}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('profile.profilePhoto')} onPress={pickPhoto}>
            {photoUri ? <Image source={{ uri: photoUri }} style={s.photo} /> : <Avatar name={name} size={96} ring={colors.accentLine} />}
            <View style={s.camera}><Camera size={15} color={colors.accentInk} /></View>
          </Pressable>
          {loaded || profile ? <Text style={s.name}>{name}</Text> : <View style={s.nameSk} />}
          {profile ? <StatusBadge status={profile.status || 'off_duty'} /> : null}
        </View>

        {!loaded ? <ListSkeleton count={4} /> : failed && !profile ? <Panel><ErrorRetry onRetry={fetchProfile} /></Panel> : (
        <Panel>
          <InfoRow label={t('profile.phone')} value={profile?.phone || '—'} />
          <InfoRow label={t('profile.language')} value={profile?.preferred_language === 'es' ? t('profile.spanish') : t('profile.english')} />
          <InfoRow label={t('profile.cdl')} value={profile?.cdl_number ? `${profile.cdl_number}${profile.cdl_state ? ` · ${profile.cdl_state}` : ''}` : t('profile.notOnFile')} mono={!!profile?.cdl_number} />
          <InfoRow label={t('profile.truck')} value={profile?.truck_unit ? t('truck.unit', 'Unit {{unit}}', { unit: profile.truck_unit }) : t('profile.notAssigned')} />
        </Panel>
        )}
        <Text style={s.hint}>{t('profile.contactDispatcher')}</Text>
      </ScrollView>
    </Screen>
  )
}

const s = StyleSheet.create({
  hero: { alignItems: 'center', gap: 12, marginTop: 14, marginBottom: 22 },
  photo: { width: 96, height: 96, borderRadius: 48, borderWidth: 1.5, borderColor: colors.accentLine },
  camera: { position: 'absolute', right: 0, bottom: 0, width: 30, height: 30, borderRadius: 15, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.bg },
  name: { fontFamily: fonts.display, fontSize: 32, color: colors.textPrimary, textAlign: 'center' },
  nameSk: { height: 32, width: 180, borderRadius: 8, backgroundColor: colors.panel },
  hint: { fontSize: textSize.secondary, color: colors.textMuted, textAlign: 'center', marginTop: 14, lineHeight: leading.secondary },
})
