import { useState } from 'react'
import { View, Text, StyleSheet, Pressable, ScrollView, Switch, Alert } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { useTranslation } from 'react-i18next'
import {
  ChevronLeft, ChevronRight, Globe, Bell, MapPin, Moon,
  Volume2, Vibrate, Shield, Trash2,
} from 'lucide-react-native'

export default function SettingsScreen() {
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { t } = useTranslation()
  const [darkMode, setDarkMode] = useState(true)
  const [sounds, setSounds] = useState(true)
  const [haptics, setHaptics] = useState(true)

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} style={s.backBtn}>
          <ChevronLeft size={22} color="#FAFAFA" />
        </Pressable>
        <Text style={s.title}>{t('settings.title')}</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 60 }}>
        {/* General */}
        <Text style={s.sectionTitle}>{t('settings.general')}</Text>
        <View style={s.card}>
          <Pressable style={s.row} onPress={() => { Haptics.selectionAsync(); router.push('/account/language') }}>
            <Globe size={20} color="#A1A1AA" />
            <Text style={s.label}>{t('account.language')}</Text>
            <Text style={s.value}>English</Text>
            <ChevronRight size={16} color="#71717A" />
          </Pressable>
          <View style={s.divider} />
          <View style={s.row}>
            <Moon size={20} color="#A1A1AA" />
            <Text style={s.label}>{t('settings.darkMode')}</Text>
            <Switch value={darkMode} onValueChange={v => { Haptics.selectionAsync(); setDarkMode(v) }} trackColor={{ false: '#27272A', true: '#7c3aed' }} thumbColor="#fff" />
          </View>
          <View style={s.divider} />
          <View style={s.row}>
            <Volume2 size={20} color="#A1A1AA" />
            <Text style={s.label}>{t('settings.sounds')}</Text>
            <Switch value={sounds} onValueChange={v => { Haptics.selectionAsync(); setSounds(v) }} trackColor={{ false: '#27272A', true: '#7c3aed' }} thumbColor="#fff" />
          </View>
          <View style={s.divider} />
          <View style={s.row}>
            <Vibrate size={20} color="#A1A1AA" />
            <Text style={s.label}>{t('settings.hapticFeedback')}</Text>
            <Switch value={haptics} onValueChange={v => { Haptics.selectionAsync(); setHaptics(v) }} trackColor={{ false: '#27272A', true: '#7c3aed' }} thumbColor="#fff" />
          </View>
        </View>

        {/* Privacy */}
        <Text style={[s.sectionTitle, { marginTop: 24 }]}>{t('settings.privacyData')}</Text>
        <View style={s.card}>
          <Pressable style={s.row} onPress={() => { Haptics.selectionAsync(); router.push('/account/notifications') }}>
            <Bell size={20} color="#A1A1AA" />
            <Text style={s.label}>{t('settings.notifications')}</Text>
            <ChevronRight size={16} color="#71717A" />
          </Pressable>
          <View style={s.divider} />
          <Pressable style={s.row} onPress={() => { Haptics.selectionAsync(); router.push('/account/gps') }}>
            <MapPin size={20} color="#A1A1AA" />
            <Text style={s.label}>{t('settings.gpsLocation')}</Text>
            <ChevronRight size={16} color="#71717A" />
          </Pressable>
          <View style={s.divider} />
          <Pressable style={s.row} onPress={() => { Haptics.selectionAsync(); router.push({ pathname: '/account/legal', params: { type: 'privacy' } }) }}>
            <Shield size={20} color="#A1A1AA" />
            <Text style={s.label}>{t('settings.privacyPolicy')}</Text>
            <ChevronRight size={16} color="#71717A" />
          </Pressable>
        </View>

        {/* Danger zone */}
        <Text style={[s.sectionTitle, { marginTop: 24 }]}>{t('settings.account')}</Text>
        <Pressable style={s.deleteBtn} onPress={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)
          Alert.alert(t('settings.deleteAccount'), t('settings.deleteWarning'), [
            { text: t('common.cancel'), style: 'cancel' },
            { text: t('settings.contactSupport'), onPress: () => router.push('/account/help') },
          ])
        }}>
          <Trash2 size={18} color="#EF4444" />
          <Text style={s.deleteText}>{t('settings.deleteAccount')}</Text>
        </Pressable>

        <Text style={s.version}>Olink Driver v1.0.0{'\n'}Build 6 - June 2026{'\n'}olinkgo.us</Text>
      </ScrollView>
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#09090B' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12 },
  backBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: '#1E1E22', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '700', color: '#FAFAFA' },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: '#A1A1AA', letterSpacing: 1.5, marginBottom: 10, marginTop: 8 },
  card: { backgroundColor: '#1E1E22', borderRadius: 16, overflow: 'hidden', borderWidth: 0.5, borderColor: '#27272A' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18, paddingVertical: 16 },
  divider: { height: 0.5, backgroundColor: '#27272A', marginLeft: 52 },
  label: { fontSize: 16, fontWeight: '600', color: '#FAFAFA', flex: 1 },
  value: { fontSize: 15, color: '#A1A1AA', marginRight: 4 },
  deleteBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: 'rgba(239,68,68,0.08)', borderRadius: 16, paddingVertical: 18, borderWidth: 0.5, borderColor: 'rgba(239,68,68,0.2)' },
  deleteText: { fontSize: 16, fontWeight: '700', color: '#EF4444' },
  version: { fontSize: 13, color: '#71717A', textAlign: 'center', marginTop: 28, lineHeight: 20 },
})
