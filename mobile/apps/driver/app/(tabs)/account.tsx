import { toast } from '../../components/Toast';
import { colors } from '../../lib/theme';
import { useEffect, useState } from 'react'
import { View, StyleSheet, Pressable, Alert, ScrollView, RefreshControl, Linking, Image } from 'react-native';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import * as ImagePicker from 'expo-image-picker'
import {
  User, Truck, Phone, Globe, Bell, Shield, HelpCircle, LogOut,
  ChevronRight, Mail, IdCard, Settings, FileText, Camera,
} from 'lucide-react-native'
import { useTranslation } from 'react-i18next'
import { getDriverProfile, logout, type DriverProfile } from '@/lib/api'
import { saveProfilePhoto, loadProfilePhoto } from '@/lib/photo'

export default function AccountScreen() {
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const [profile, setProfile] = useState<DriverProfile | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [photoUri, setPhotoUri] = useState<string | null>(null)

  async function fetchProfile() {
    const p = await getDriverProfile()
    if (p) setProfile(p)
  }

  useEffect(() => {
    fetchProfile()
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
      toast.info('Permission needed: ' + 'Please allow photo access to set your profile picture.')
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
    Alert.alert('Sign Out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign Out', style: 'destructive', onPress: async () => {
        await logout()
        router.replace('/(auth)')
      }},
    ])
  }

  const name = profile?.full_name || 'Driver'
  const initials = name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()
  const statusLabel = profile?.status === 'available' ? 'Available' : profile?.status === 'on_load' ? 'On Load' : 'Off Duty'
  const statusColor = profile?.status === 'available' ? colors.success : profile?.status === 'on_load' ? colors.info : colors.textMuted

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <ScrollView contentContainerStyle={{ paddingBottom: 100 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brandLight} />}>

        {/* Profile header — Uber style with photo */}
        <Pressable
          style={s.profileCard}
          onPress={() => { Haptics.selectionAsync(); router.push('/account/profile') }}
        >
          <View style={s.avatarWrap}>
            {photoUri ? (
              <Image source={{ uri: photoUri }} style={s.avatarImage} />
            ) : (
              <View style={s.avatar}>
                <Text style={s.avatarText}>{initials}</Text>
              </View>
            )}
            {/* Status ring around photo */}
            <View style={[s.avatarRing, { borderColor: statusColor }]} />
            {/* Camera button overlay */}
            <Pressable onPress={pickPhoto} style={s.cameraBtn} hitSlop={8}>
              <Camera size={12} color={colors.white} />
            </Pressable>
            {/* Status badge below photo */}
            <View style={[s.statusBadge, { backgroundColor: statusColor }]}>
              <Text style={s.statusBadgeText}>{statusLabel}</Text>
            </View>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.name}>{name}</Text>
            {profile?.phone && <Text style={s.phone}>{profile.phone}</Text>}
          </View>
          <ChevronRight size={20} color={colors.textMuted} />
        </Pressable>

        {/* Quick action buttons — 3 in a row like Uber */}
        <View style={s.quickActions}>
          {[
            { icon: HelpCircle, label: t('common.help'), color: colors.textSecondary, route: '/account/help' },
            { icon: Shield, label: t('account.safety'), color: colors.textSecondary, route: '/account/safety' },
            { icon: Settings, label: t('account.settings'), color: colors.textSecondary, route: '/account/settings' },
          ].map(item => (
            <Pressable key={item.label} style={s.quickBtn}
              onPress={() => { Haptics.selectionAsync(); if (item.route) router.push(item.route as any) }}>
              <View style={s.quickIcon}>
                <item.icon size={24} color={item.color} />
              </View>
              <Text style={s.quickLabel}>{item.label}</Text>
            </Pressable>
          ))}
        </View>

        {/* Manage section */}
        <View style={s.section}>
          <Text style={s.sectionHeader}>{t('account.manage')}</Text>
          <View style={s.menuCard}>
            <MenuItem
              icon={Truck} label={t('account.vehicles')}
              subtitle={profile?.truck_unit ? `Unit ${profile.truck_unit}` : 'No truck assigned'}
              onPress={() => { Haptics.selectionAsync(); router.push('/account/truck') }}
            />
            <MenuItem
              icon={IdCard} label={t('account.documents')}
              subtitle={profile?.cdl_number ? `CDL: ${profile.cdl_number}` : 'CDL information'}
              onPress={() => { Haptics.selectionAsync(); router.push('/account/cdl') }}
            />
            <MenuItem
              icon={Shield} label={t('account.insurance')}
              subtitle="View insurance details"
              onPress={() => { Haptics.selectionAsync(); router.push('/account/insurance') }}
              isLast
            />
          </View>
        </View>

        {/* Preferences section */}
        <View style={s.section}>
          <Text style={s.sectionHeader}>{t('account.preferences')}</Text>
          <View style={s.menuCard}>
            <MenuItem
              icon={Globe} label={t('account.language')}
              subtitle={profile?.preferred_language === 'es' ? 'Spanish' : 'English'}
              onPress={() => { Haptics.selectionAsync(); router.push('/account/language') }}
            />
            <MenuItem icon={Bell} label={t('account.notifications')} subtitle="Push notification settings"
              onPress={() => { Haptics.selectionAsync(); router.push('/account/notifications') }} />
            <MenuItem icon={Shield} label={t('account.gpsPrivacy')} subtitle="Location sharing"
              onPress={() => { Haptics.selectionAsync(); router.push('/account/gps') }} isLast />
          </View>
        </View>

        {/* Support */}
        <View style={s.section}>
          <Text style={s.sectionHeader}>{t('account.support')}</Text>
          <View style={s.menuCard}>
            <MenuItem icon={HelpCircle} label={t('account.helpSupport')} subtitle="FAQs and contact"
              onPress={() => { Haptics.selectionAsync(); router.push('/account/help') }} />
            <MenuItem
              icon={Mail} label={t('account.contactDispatch')} subtitle="Reach your dispatcher"
              onPress={() => Linking.openURL('tel:+12025551234')}
              isLast
            />
          </View>
        </View>

        {/* Legal */}
        <View style={s.section}>
          <View style={s.menuCard}>
            <MenuItem icon={FileText} label={t('account.termsOfService')}
              onPress={() => { Haptics.selectionAsync(); router.push({ pathname: '/account/legal', params: { type: 'terms' } }) }} />
            <MenuItem icon={Shield} label={t('account.privacyPolicy')}
              onPress={() => { Haptics.selectionAsync(); router.push({ pathname: '/account/legal', params: { type: 'privacy' } }) }}
              isLast />
          </View>
        </View>

        {/* Sign out */}
        <Pressable onPress={handleLogout} style={s.signOut}>
          <LogOut size={16} color={colors.error} />
          <Text style={s.signOutText}>{t('common.signOut')}</Text>
        </Pressable>

        <Text style={s.version}>Olink Driver v1.0.0{'\n'}olinkgo.us</Text>
      </ScrollView>
    </View>
  )
}

function MenuItem({ icon: Icon, label, subtitle, value, onPress, isLast }: {
  icon: any; label: string; subtitle?: string; value?: string; onPress?: () => void; isLast?: boolean
}) {
  return (
    <Pressable onPress={onPress} style={[s.menuItem, !isLast && s.menuBorder]}>
      <View style={s.menuIconWrap}>
        <Icon size={20} color={colors.textSecondary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.menuLabel}>{label}</Text>
        {subtitle && <Text style={s.menuSub}>{subtitle}</Text>}
      </View>
      {value && <Text style={s.menuValue}>{value}</Text>}
      <ChevronRight size={16} color={colors.textMuted} />
    </Pressable>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },

  // Profile card — matches Uber
  profileCard: {
    marginHorizontal: 16, marginTop: 16, marginBottom: 16, backgroundColor: colors.card, borderRadius: 16,
    padding: 20, flexDirection: 'row', alignItems: 'center', gap: 16,
    borderWidth: 0.5, borderColor: colors.border,
  },
  avatarWrap: { position: 'relative', width: 76, height: 76 },
  avatar: { width: 72, height: 72, borderRadius: 36, backgroundColor: 'rgba(124,58,237,0.15)', alignItems: 'center', justifyContent: 'center' },
  avatarImage: { width: 72, height: 72, borderRadius: 36 },
  avatarRing: { position: 'absolute', top: -2, left: -2, width: 76, height: 76, borderRadius: 38, borderWidth: 2.5, borderColor: colors.success },
  avatarText: { fontSize: 28, fontWeight: '800', color: colors.brandLight },
  cameraBtn: {
    position: 'absolute', bottom: 0, right: -2, width: 26, height: 26, borderRadius: 13,
    backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: colors.card,
  },
  statusBadge: {
    position: 'absolute', bottom: -4, left: '50%', marginLeft: -28,
    paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10,
    borderWidth: 2, borderColor: colors.card,
  },
  statusBadgeText: { fontSize: 9, fontWeight: '700', color: colors.white, letterSpacing: 0.3 },
  name: { fontSize: 24, fontWeight: '800', color: colors.textPrimary, letterSpacing: -0.3 },
  phone: { fontSize: 14, color: colors.textSecondary, marginTop: 2 },

  // Quick actions — matches Uber's 3-button row
  quickActions: { flexDirection: 'row', paddingHorizontal: 16, gap: 10, marginBottom: 24 },
  quickBtn: { flex: 1, alignItems: 'center', gap: 8, backgroundColor: colors.card, borderRadius: 14, paddingVertical: 16, borderWidth: 0.5, borderColor: colors.border },
  quickIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  quickLabel: { fontSize: 13, fontWeight: '600', color: colors.textPrimary },

  // Sections
  section: { paddingHorizontal: 16, marginBottom: 20 },
  sectionHeader: { fontSize: 20, fontWeight: '800', color: colors.textPrimary, letterSpacing: -0.3, marginBottom: 12 },

  // Menu
  menuCard: { backgroundColor: colors.card, borderRadius: 16, overflow: 'hidden', borderWidth: 0.5, borderColor: colors.border },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 16 },
  menuBorder: { borderBottomWidth: 0.5, borderBottomColor: colors.border },
  menuIconWrap: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  menuLabel: { fontSize: 16, color: colors.textPrimary, fontWeight: '600' },
  menuSub: { fontSize: 13, color: colors.textSecondary, marginTop: 1 },
  menuValue: { fontSize: 14, color: colors.textSecondary, fontWeight: '600' },

  // Sign out
  signOut: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    marginHorizontal: 16, marginTop: 8, backgroundColor: colors.card, borderRadius: 14, paddingVertical: 16,
    borderWidth: 0.5, borderColor: colors.border,
  },
  signOutText: { fontSize: 16, color: colors.error, fontWeight: '700' },
  version: { fontSize: 12, color: colors.textMuted, textAlign: 'center', marginTop: 20, lineHeight: 18 },
})
