import { useEffect, useState } from 'react'
import { View, Text, StyleSheet, ScrollView, Pressable, Image, Alert } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import * as ImagePicker from 'expo-image-picker'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, Camera, Phone, Globe, Truck, IdCard } from 'lucide-react-native'
import { getDriverProfile, type DriverProfile } from '@/lib/api'
import { saveProfilePhoto, loadProfilePhoto } from '@/lib/photo'

function Row({ icon: Icon, label, value }: { icon: any; label: string; value: string }) {
  return (
    <View style={s.row}>
      <Icon size={18} color="#71717A" />
      <View style={{ flex: 1 }}>
        <Text style={s.rowLabel}>{label}</Text>
        <Text style={s.rowValue}>{value}</Text>
      </View>
    </View>
  )
}

export default function ProfileScreen() {
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { t } = useTranslation()
  const [profile, setProfile] = useState<DriverProfile | null>(null)
  const [photoUri, setPhotoUri] = useState<string | null>(null)

  useEffect(() => {
    getDriverProfile().then(p => { if (p) setProfile(p) })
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

  const name = profile?.full_name || 'Driver'
  const initials = name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()
  const statusColor = profile?.status === 'available' ? '#10B981' : profile?.status === 'on_load' ? '#3B82F6' : '#71717A'
  const statusLabel = profile?.status === 'available' ? t('profile.available') : profile?.status === 'on_load' ? t('profile.onLoad') : t('profile.offDuty')

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} style={s.backBtn}>
          <ChevronLeft size={22} color="#FAFAFA" />
        </Pressable>
        <Text style={s.title}>{t('profile.title')}</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 60 }}>
        {/* Photo + name section */}
        <View style={s.photoSection}>
          <Pressable onPress={pickPhoto} style={s.photoWrap}>
            {photoUri ? (
              <Image source={{ uri: photoUri }} style={s.photo} />
            ) : (
              <View style={s.photoPlaceholder}>
                <Text style={s.photoInitials}>{initials}</Text>
              </View>
            )}
            <View style={[s.photoRing, { borderColor: statusColor }]} />
            <View style={s.cameraBtnLg}>
              <Camera size={16} color="#fff" />
            </View>
          </Pressable>
          <Text style={s.profileName}>{name}</Text>
          <View style={[s.statusPill, { backgroundColor: `${statusColor}15` }]}>
            <View style={[s.statusDot, { backgroundColor: statusColor }]} />
            <Text style={[s.statusText, { color: statusColor }]}>{statusLabel}</Text>
          </View>
        </View>

        {/* Info card */}
        <View style={s.card}>
          <Row icon={Phone} label={t('profile.phone')} value={profile?.phone || '--'} />
          <View style={s.divider} />
          <Row icon={Globe} label={t('profile.language')} value={profile?.preferred_language === 'es' ? t('profile.spanish') : t('profile.english')} />
          <View style={s.divider} />
          <Row icon={IdCard} label={t('profile.cdl')} value={profile?.cdl_number ? `${profile.cdl_number} (${profile.cdl_state})` : t('profile.notOnFile')} />
          <View style={s.divider} />
          <Row icon={Truck} label={t('profile.truck')} value={profile?.truck_unit ? `Unit ${profile.truck_unit}` : t('profile.notAssigned')} />
        </View>

        <Text style={s.hint}>{t('profile.contactDispatcher')}</Text>
      </ScrollView>
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#09090B' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12 },
  backBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: '#1E1E22', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '700', color: '#FAFAFA' },

  // Photo section
  photoSection: { alignItems: 'center', paddingVertical: 28, gap: 12 },
  photoWrap: { position: 'relative', width: 110, height: 110 },
  photo: { width: 104, height: 104, borderRadius: 52, marginTop: 3, marginLeft: 3 },
  photoPlaceholder: { width: 104, height: 104, borderRadius: 52, backgroundColor: 'rgba(124,58,237,0.15)', alignItems: 'center', justifyContent: 'center', marginTop: 3, marginLeft: 3 },
  photoInitials: { fontSize: 40, fontWeight: '800', color: '#7c3aed' },
  photoRing: { position: 'absolute', top: 0, left: 0, width: 110, height: 110, borderRadius: 55, borderWidth: 3, borderColor: '#10B981' },
  cameraBtnLg: {
    position: 'absolute', bottom: 2, right: 2, width: 34, height: 34, borderRadius: 17,
    backgroundColor: '#7c3aed', alignItems: 'center', justifyContent: 'center',
    borderWidth: 3, borderColor: '#09090B',
    shadowColor: '#7c3aed', shadowOpacity: 0.4, shadowRadius: 8, elevation: 4,
  },
  profileName: { fontSize: 28, fontWeight: '800', color: '#FAFAFA', letterSpacing: -0.5 },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 6, borderRadius: 20 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { fontSize: 14, fontWeight: '600' },

  // Info card
  card: { backgroundColor: '#1E1E22', borderRadius: 16, overflow: 'hidden', borderWidth: 0.5, borderColor: '#27272A', marginBottom: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18 },
  rowLabel: { fontSize: 13, color: '#A1A1AA', fontWeight: '600', letterSpacing: 0.3 },
  rowValue: { fontSize: 16, color: '#FAFAFA', fontWeight: '600', marginTop: 2 },
  divider: { height: 0.5, backgroundColor: '#27272A', marginLeft: 50 },

  hint: { fontSize: 13, color: '#71717A', textAlign: 'center', lineHeight: 18, paddingHorizontal: 20 },
})
