import { colors } from '../../lib/theme';
import { useState } from 'react'
import { View, StyleSheet, Pressable, Switch, ScrollView } from 'react-native';
import Text from '../../components/AppText';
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
          <ChevronLeft size={22} color={colors.textPrimary} />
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
      <Icon size={20} color={colors.textSecondary} />
      <View style={{ flex: 1 }}>
        <Text style={s.label}>{label}</Text>
        <Text style={s.sub}>{sub}</Text>
      </View>
      <Switch value={value} onValueChange={onToggle} trackColor={{ false: colors.border, true: colors.brand }} thumbColor={colors.white} />
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12 },
  backBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '700', color: colors.textPrimary },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: colors.textSecondary, letterSpacing: 1.5, marginBottom: 10, marginTop: 16 },
  card: { backgroundColor: colors.card, borderRadius: 16, overflow: 'hidden', borderWidth: 0.5, borderColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18 },
  divider: { height: 0.5, backgroundColor: colors.border, marginLeft: 52 },
  label: { fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  sub: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
})
