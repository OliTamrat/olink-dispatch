import { useState, useEffect } from 'react'
import { View, Text, StyleSheet, Pressable, Switch, ScrollView, Alert } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import * as Location from 'expo-location'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, MapPin, Navigation, Shield, Clock } from 'lucide-react-native'

export default function GpsScreen() {
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { t } = useTranslation()
  const [locationEnabled, setLocationEnabled] = useState(false)
  const [bgTracking, setBgTracking] = useState(false)

  useEffect(() => {
    Location.getForegroundPermissionsAsync().then(({ status }) => {
      setLocationEnabled(status === 'granted')
    })
  }, [])

  async function toggleLocation() {
    Haptics.selectionAsync()
    if (!locationEnabled) {
      const { status } = await Location.requestForegroundPermissionsAsync()
      setLocationEnabled(status === 'granted')
      if (status !== 'granted') {
        Alert.alert(t('gps.permissionRequired'), t('gps.locationNeeded'))
      }
    } else {
      Alert.alert(t('gps.locationSharingAlert'), t('gps.disableInSettings'))
    }
  }

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} style={s.backBtn}>
          <ChevronLeft size={22} color="#FAFAFA" />
        </Pressable>
        <Text style={s.title}>{t('gps.title')}</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 60 }}>
        <View style={s.statusCard}>
          <View style={[s.statusIcon, { backgroundColor: locationEnabled ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.12)' }]}>
            <Navigation size={24} color={locationEnabled ? '#10B981' : '#EF4444'} />
          </View>
          <Text style={s.statusTitle}>
            {locationEnabled ? t('gps.locationEnabled') : t('gps.locationDisabled')}
          </Text>
          <Text style={s.statusSub}>
            {locationEnabled
              ? t('gps.dispatcherCanSee')
              : t('gps.enableToReceive')}
          </Text>
        </View>

        <Text style={s.sectionTitle}>{t('gps.locationSettings')}</Text>
        <View style={s.card}>
          <View style={s.row}>
            <MapPin size={20} color="#A1A1AA" />
            <View style={{ flex: 1 }}>
              <Text style={s.label}>{t('gps.locationSharing')}</Text>
              <Text style={s.sub}>{t('gps.locationSharingSub')}</Text>
            </View>
            <Switch value={locationEnabled} onValueChange={toggleLocation} trackColor={{ false: '#27272A', true: '#7c3aed' }} thumbColor="#fff" />
          </View>
          <View style={s.divider} />
          <View style={s.row}>
            <Navigation size={20} color="#A1A1AA" />
            <View style={{ flex: 1 }}>
              <Text style={s.label}>{t('gps.backgroundTracking')}</Text>
              <Text style={s.sub}>{t('gps.backgroundTrackingSub')}</Text>
            </View>
            <Switch value={bgTracking} onValueChange={() => { Haptics.selectionAsync(); setBgTracking(!bgTracking) }} trackColor={{ false: '#27272A', true: '#7c3aed' }} thumbColor="#fff" />
          </View>
        </View>

        <Text style={[s.sectionTitle, { marginTop: 24 }]}>{t('gps.howWeUse')}</Text>
        <View style={s.card}>
          <InfoItem icon={MapPin} title={t('gps.navigation')} body="Provides turn-by-turn directions to pickup and delivery locations." />
          <View style={s.divider} />
          <InfoItem icon={Shield} title={t('gps.dispatchTracking')} body="Your dispatcher sees your location on the fleet map to assign loads efficiently and provide ETAs to brokers." />
          <View style={s.divider} />
          <InfoItem icon={Clock} title={t('gps.dataRetention')} body="Location history is retained for 90 days, then automatically deleted. You can request early deletion by contacting support." />
        </View>
      </ScrollView>
    </View>
  )
}

function InfoItem({ icon: Icon, title, body }: { icon: any; title: string; body: string }) {
  return (
    <View style={s.row}>
      <Icon size={20} color="#A1A1AA" />
      <View style={{ flex: 1 }}>
        <Text style={s.label}>{title}</Text>
        <Text style={s.infoBody}>{body}</Text>
      </View>
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#09090B' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12 },
  backBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: '#1E1E22', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '700', color: '#FAFAFA' },
  statusCard: { alignItems: 'center', gap: 10, backgroundColor: '#1E1E22', borderRadius: 20, padding: 28, marginTop: 16, marginBottom: 20, borderWidth: 0.5, borderColor: '#27272A' },
  statusIcon: { width: 64, height: 64, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  statusTitle: { fontSize: 18, fontWeight: '700', color: '#FAFAFA' },
  statusSub: { fontSize: 14, color: '#A1A1AA', textAlign: 'center', lineHeight: 20, paddingHorizontal: 16 },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: '#A1A1AA', letterSpacing: 1.5, marginBottom: 10 },
  card: { backgroundColor: '#1E1E22', borderRadius: 16, overflow: 'hidden', borderWidth: 0.5, borderColor: '#27272A' },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 14, padding: 18 },
  divider: { height: 0.5, backgroundColor: '#27272A', marginLeft: 52 },
  label: { fontSize: 16, fontWeight: '600', color: '#FAFAFA' },
  sub: { fontSize: 13, color: '#A1A1AA', marginTop: 2 },
  infoBody: { fontSize: 13, color: '#94949F', marginTop: 4, lineHeight: 19 },
})
