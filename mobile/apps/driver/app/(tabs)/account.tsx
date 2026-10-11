import { toast } from '../../components/Toast';
import { textSize, colors, fonts } from '../../lib/theme';
import { Screen, PageHeader, SectionLabel, Panel, ListRow, IconTile, Avatar, Button, GUTTER } from '../../components/ui';
import StatusBadge from '../../components/StatusBadge';
import { useEffect, useState } from 'react'
import { View, StyleSheet, Pressable, Alert, ScrollView, RefreshControl, Linking, Image } from 'react-native';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import * as ImagePicker from 'expo-image-picker'
import {
  Truck, Phone, Globe, Bell, Shield, HelpCircle, LogOut, IdCard, Settings, FileText, Camera, MapPin,
} from 'lucide-react-native'
import { useTranslation } from 'react-i18next'
import { getDriverProfile, getCarrierInfo, logout, type DriverProfile, type CarrierInfo } from '@/lib/api'
import { saveProfilePhoto, loadProfilePhoto } from '@/lib/photo'

export default function AccountScreen() {
  const { t, i18n } = useTranslation()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const [profile, setProfile] = useState<DriverProfile | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [photoUri, setPhotoUri] = useState<string | null>(null)
  const [carrier, setCarrier] = useState<CarrierInfo | null>(null)

  async function fetchProfile() {
    const p = await getDriverProfile()
    if (p) setProfile(p)
  }

  useEffect(() => {
    fetchProfile()
    getCarrierInfo().then(setCarrier)
    loadProfilePhoto().then(uri => { if (uri) setPhotoUri(uri) })
  }, [])

  async function onRefresh() {
    setRefreshing(true)
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    await fetchProfile()
    setRefreshing(false)
  }

  async function pickPhoto() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (status !== 'granted') {
      toast.info(t('account.photoPermission', 'Allow photo access to set your profile picture.'))
      return
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
    })
    if (!result.canceled && result.assets[0]) {
      const permanentUri = await saveProfilePhoto(result.assets[0].uri)
      setPhotoUri(permanentUri)
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    }
  }

  function handleLogout() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    Alert.alert(t('common.signOut'), t('account.signOutBody', 'You will need your phone number and a code to sign back in.'), [
      { text: t('common.cancel', 'Cancel'), style: 'cancel' },
      { text: t('common.signOut'), style: 'destructive', onPress: async () => {
        await logout()
        router.replace('/(auth)')
      }},
    ])
  }

  const name = profile?.full_name || 'Driver'

  const go = (route: string) => () => { Haptics.selectionAsync(); router.push(route as never) }

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: 110 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
      >
        <PageHeader eyebrow={carrier?.name || undefined} title={t('account.title', 'Account')} />

        {/* Two separate tap targets side by side: a button inside a button is
            ambiguous for screen readers and invalid on web. */}
        <View style={s.profile}>
          <View>
            <Pressable accessibilityRole="button" accessibilityLabel={t('account.editProfile', 'Edit profile')} onPress={go('/account/profile')}>
              {photoUri ? <Image source={{ uri: photoUri }} style={s.photo} /> : <Avatar name={name} size={64} ring={colors.accentLine} />}
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={t('account.changePhoto', 'Change photo')} onPress={pickPhoto} style={s.camera} hitSlop={8}>
              <Camera size={13} color={colors.accentInk} />
            </Pressable>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={t('account.editProfile', 'Edit profile')} onPress={go('/account/profile')} style={{ flex: 1, minWidth: 0, gap: 5 }}>
            <Text style={s.name} numberOfLines={1}>{name}</Text>
            {profile?.phone ? <Text style={s.phone}>{profile.phone}</Text> : null}
            <StatusBadge status={profile?.status || 'off_duty'} />
          </Pressable>
        </View>

        <SectionLabel>{t('account.manage')}</SectionLabel>
        <Panel>
          <ListRow leading={<IconTile icon={Truck} />} title={t('account.vehicles')} subtitle={profile?.truck_unit ? t('truck.unit', 'Unit {{unit}}', { unit: profile.truck_unit }) : t('account.noTruck', 'No truck assigned')} chevron onPress={go('/account/truck')} />
          <ListRow leading={<IconTile icon={IdCard} />} title={t('account.documents')} subtitle={profile?.cdl_number ? `CDL ${profile.cdl_number}` : t('account.cdlInfo', 'CDL information')} chevron onPress={go('/account/cdl')} />
          <ListRow leading={<IconTile icon={Shield} />} title={t('account.insurance')} subtitle={t('account.insuranceSub', 'Insurance details')} chevron onPress={go('/account/insurance')} />
        </Panel>

        <SectionLabel>{t('account.preferences')}</SectionLabel>
        <Panel>
          <ListRow leading={<IconTile icon={Globe} />} title={t('account.language')} subtitle={i18n.language === 'es' ? 'Español' : 'English'} chevron onPress={go('/account/language')} />
          <ListRow leading={<IconTile icon={Bell} />} title={t('account.notifications')} subtitle={t('account.notificationsSub', 'Push notifications')} chevron onPress={go('/account/notifications')} />
          <ListRow leading={<IconTile icon={MapPin} />} title={t('account.gpsPrivacy')} subtitle={t('account.gpsSub', 'Location sharing')} chevron onPress={go('/account/gps')} />
        </Panel>

        <SectionLabel>{t('account.support')}</SectionLabel>
        <Panel>
          <ListRow leading={<IconTile icon={HelpCircle} />} title={t('account.helpSupport')} subtitle={t('account.helpSub', 'Questions and contact')} chevron onPress={go('/account/help')} />
          <ListRow leading={<IconTile icon={Shield} />} title={t('account.safety')} subtitle={t('account.safetySub', 'Emergency numbers and safety tips')} chevron onPress={go('/account/safety')} />
          <ListRow leading={<IconTile icon={Settings} />} title={t('account.settings')} subtitle={t('account.settingsSub', 'Language, privacy and account')} chevron onPress={go('/account/settings')} />
          {carrier?.phone ? (
            <ListRow
              leading={<IconTile icon={Phone} />}
              title={t('account.contactDispatch')}
              subtitle={`${carrier.name} · ${carrier.phone}`}
              chevron
              onPress={() => Linking.openURL(`tel:${carrier.phone}`)}
            />
          ) : null}
        </Panel>

        <SectionLabel>{t('account.legal', 'Legal')}</SectionLabel>
        <Panel>
          <ListRow leading={<IconTile icon={FileText} />} title={t('account.termsOfService')} chevron onPress={() => router.push({ pathname: '/account/legal', params: { type: 'terms' } })} />
          <ListRow leading={<IconTile icon={Shield} />} title={t('account.privacyPolicy')} chevron onPress={() => router.push({ pathname: '/account/legal', params: { type: 'privacy' } })} />
        </Panel>

        <Button label={t('common.signOut')} variant="danger" icon={LogOut} onPress={handleLogout} style={{ marginTop: 24 }} />
      </ScrollView>
    </Screen>
  )
}

const s = StyleSheet.create({
  profile: { flexDirection: 'row', alignItems: 'center', gap: 16, marginBottom: 16 },
  photo: { width: 64, height: 64, borderRadius: 32, borderWidth: 1.5, borderColor: colors.accentLine },
  camera: { position: 'absolute', right: -2, bottom: -2, width: 24, height: 24, borderRadius: 12, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.bg },
  name: { fontFamily: fonts.display, fontSize: 28, color: colors.textPrimary },
  phone: { fontSize: textSize.secondary, color: colors.textMuted },
})
