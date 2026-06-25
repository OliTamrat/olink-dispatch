import { useState } from 'react'
import { View, Text, StyleSheet, Pressable, Switch, ScrollView } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, Bell, Truck, DollarSign, AlertTriangle } from 'lucide-react-native'

export default function NotificationsScreen() {
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { t } = useTranslation()
  const [settings, setSettings] = useState({
    newLoad: true,
    statusUpdates: true,
    earnings: true,
    alerts: true,
  })

  function toggle(key: keyof typeof settings) {
    Haptics.selectionAsync()
    setSettings(prev => ({ ...prev, [key]: !prev[key] }))
  }

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} style={s.backBtn}>
          <ChevronLeft size={22} color="#FAFAFA" />
        </Pressable>
        <Text style={s.title}>{t('notifications.title')}</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 60 }}>
        <Text style={s.sectionTitle}>{t('notifications.pushNotifications')}</Text>
        <View style={s.card}>
          <ToggleRow icon={Truck} label={t('notifications.newLoadAssigned')} sub={t('notifications.newLoadSub')} value={settings.newLoad} onToggle={() => toggle('newLoad')} />
          <View style={s.divider} />
          <ToggleRow icon={Bell} label={t('notifications.statusUpdates')} sub={t('notifications.statusUpdatesSub')} value={settings.statusUpdates} onToggle={() => toggle('statusUpdates')} />
          <View style={s.divider} />
          <ToggleRow icon={DollarSign} label={t('notifications.earningsPay')} sub={t('notifications.earningsPaySub')} value={settings.earnings} onToggle={() => toggle('earnings')} />
          <View style={s.divider} />
          <ToggleRow icon={AlertTriangle} label={t('notifications.safetyAlerts')} sub={t('notifications.safetyAlertsSub')} value={settings.alerts} onToggle={() => toggle('alerts')} />
        </View>
      </ScrollView>
    </View>
  )
}

function ToggleRow({ icon: Icon, label, sub, value, onToggle }: { icon: any; label: string; sub: string; value: boolean; onToggle: () => void }) {
  return (
    <View style={s.row}>
      <Icon size={20} color="#A1A1AA" />
      <View style={{ flex: 1 }}>
        <Text style={s.label}>{label}</Text>
        <Text style={s.sub}>{sub}</Text>
      </View>
      <Switch value={value} onValueChange={onToggle} trackColor={{ false: '#27272A', true: '#7c3aed' }} thumbColor="#fff" />
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#09090B' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12 },
  backBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: '#1E1E22', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '700', color: '#FAFAFA' },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: '#A1A1AA', letterSpacing: 1.5, marginBottom: 10, marginTop: 16 },
  card: { backgroundColor: '#1E1E22', borderRadius: 16, overflow: 'hidden', borderWidth: 0.5, borderColor: '#27272A' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18 },
  divider: { height: 0.5, backgroundColor: '#27272A', marginLeft: 52 },
  label: { fontSize: 16, fontWeight: '600', color: '#FAFAFA' },
  sub: { fontSize: 13, color: '#A1A1AA', marginTop: 2 },
})
