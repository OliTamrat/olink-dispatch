import { useEffect, useState, useCallback, useRef } from 'react'
import { View, Text, StyleSheet, Pressable, Animated, Dimensions, Alert, ScrollView, RefreshControl } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import MapView from 'react-native-maps'
import * as Location from 'expo-location'
import * as Haptics from 'expo-haptics'
import {
  MapPin, Truck, Navigation, ArrowRight, Clock, Package,
  Zap, ChevronRight, Phone, ExternalLink, Weight,
  ChevronUp, Power,
} from 'lucide-react-native'
import * as ImagePicker from 'expo-image-picker'
import { useTranslation } from 'react-i18next'
import { getCurrentLoad, updateLoadStatus, reportLocation, navigateTo, type DriverLoad } from '@/lib/api'
import { STATUS_META, STATUS_ACTION, PIPELINE, getPipelineIndex } from '@/lib/loadStatus'
import { cacheCurrentLoad, getCachedCurrentLoad } from '@/lib/cache'

const { height: SCREEN_H } = Dimensions.get('window')

export default function HomeScreen() {
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const [load, setLoad] = useState<DriverLoad | null>(null)
  const [location, setLocation] = useState<{ lat: number; lng: number } | null>(null)
  const [updating, setUpdating] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [driverOnline, setDriverOnline] = useState(true)
  const pulseAnim = useRef(new Animated.Value(1)).current

  const fetchLoad = useCallback(async () => {
    try {
      const current = await getCurrentLoad()
      setLoad(current)
      cacheCurrentLoad(current)
    } catch {
      // Offline fallback — load from cache
      const cached = await getCachedCurrentLoad()
      if (cached.load && !load) setLoad(cached.load)
    }
  }, [])

  useEffect(() => { fetchLoad(); const i = setInterval(fetchLoad, 30000); return () => clearInterval(i) }, [fetchLoad])

  useEffect(() => {
    async function gps() {
      const { status } = await Location.requestForegroundPermissionsAsync()
      if (status !== 'granted') return
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })
      setLocation({ lat: loc.coords.latitude, lng: loc.coords.longitude })
      reportLocation(loc.coords.latitude, loc.coords.longitude, loc.coords.heading ?? undefined, loc.coords.speed ? loc.coords.speed * 2.237 : undefined).catch(() => {})
    }
    gps(); const i = setInterval(gps, 60000); return () => clearInterval(i)
  }, [])

  // Pulse animation for Go Online button
  useEffect(() => {
    if (!load && driverOnline) {
      const anim = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.06, duration: 1200, useNativeDriver: true }),
          Animated.timing(pulseAnim, { toValue: 1, duration: 1200, useNativeDriver: true }),
        ])
      )
      anim.start()
      return () => anim.stop()
    }
  }, [load, driverOnline])

  async function executeStatusUpdate(driverStatus: string) {
    setUpdating(true)
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)
    try {
      await updateLoadStatus(driverStatus)
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      await fetchLoad()
    } catch {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
    }
    setUpdating(false)
  }

  async function captureProofOfDelivery() {
    const { status } = await ImagePicker.requestCameraPermissionsAsync()
    if (status !== 'granted') {
      Alert.alert('Camera Required', 'Camera access is needed for proof-of-delivery photos.')
      return
    }
    const result = await ImagePicker.launchCameraAsync({ quality: 0.8 })
    if (!result.canceled && result.assets[0]) {
      // TODO: Upload POD photo to backend when endpoint is ready
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    }
  }

  function handleStatusUpdate() {
    if (!load) return
    const action = STATUS_ACTION[load.status]
    if (!action) return

    // Special flow for delivery completion — capture POD photo
    if (action.driverStatus === 'empty') {
      Alert.alert(t('home.completeDelivery'), t('home.podPrompt'), [
        { text: t('home.skip'), style: 'cancel', onPress: () => executeStatusUpdate('empty') },
        { text: t('home.takePhoto'), style: 'default', onPress: async () => {
          await captureProofOfDelivery()
          await executeStatusUpdate('empty')
        }},
      ])
      return
    }

    Alert.alert(action.label, `Are you sure you want to mark "${action.label}"?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Confirm', style: 'default', onPress: () => executeStatusUpdate(action.driverStatus) },
    ])
  }

  const action = load ? STATUS_ACTION[load.status] : null
  const meta = load ? STATUS_META[load.status] : null
  const pIdx = load ? getPipelineIndex(load.status) : -1

  return (
    <View style={s.root}>
      {/* Full-height map */}
      <MapView
        style={[s.map, { height: load ? SCREEN_H * 0.42 : SCREEN_H * 0.62 }]}
        initialRegion={{ latitude: location?.lat ?? 38.9, longitude: location?.lng ?? -77.0, latitudeDelta: 0.04, longitudeDelta: 0.04 }}
        region={location ? { latitude: location.lat, longitude: location.lng, latitudeDelta: 0.03, longitudeDelta: 0.03 } : undefined}
        showsUserLocation showsMyLocationButton={false} userInterfaceStyle="dark"
      />

      {/* Top bar overlay */}
      <View style={[s.topBar, { top: insets.top + 8 }]}>
        <View style={s.badge}>
          <Navigation size={11} color={location ? '#10B981' : '#F59E0B'} />
          <Text style={s.badgeText}>{location ? t('home.gpsActive') : t('home.locating')}</Text>
        </View>
        <View style={[s.badge, { backgroundColor: load ? 'rgba(124,58,237,0.25)' : driverOnline ? 'rgba(16,185,129,0.25)' : 'rgba(113,113,122,0.25)' }]}>
          <Zap size={11} color={load ? '#a78bfa' : driverOnline ? '#10B981' : '#94949F'} />
          <Text style={s.badgeText}>{load ? t('home.onLoad') : driverOnline ? t('home.online') : t('home.offline')}</Text>
        </View>
      </View>

      {/* Bottom sheet */}
      <ScrollView style={[s.sheet, { paddingBottom: insets.bottom + 90 }]}
        contentContainerStyle={{ paddingBottom: insets.bottom + 100 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); await fetchLoad(); setRefreshing(false) }} tintColor="#7c3aed" />}>
        {load ? (
          <>
            {/* Load header — tap for details */}
            <Pressable onPress={() => router.push(`/load/${load.id}`)} style={s.loadHeader}>
              <View style={[s.loadStatusIcon, { backgroundColor: `${meta?.color ?? '#7c3aed'}15` }]}>
                <Truck size={20} color={meta?.color ?? '#7c3aed'} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.loadNum}>{load.load_number || 'Active Load'}</Text>
                {meta && <Text style={[s.loadStatusText, { color: meta.color }]}>{meta.description}</Text>}
              </View>
              {load.rate != null && <Text style={s.rate}>${load.rate.toLocaleString()}</Text>}
              <ChevronRight size={18} color="#A1A1AA" />
            </Pressable>

            {/* Route card */}
            <View style={s.routeCard}>
              <View style={s.routeRow}>
                <View style={[s.routeMarker, { backgroundColor: 'rgba(16,185,129,0.12)' }]}>
                  <MapPin size={15} color="#10B981" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.routeLabel}>{t('home.pickup')}</Text>
                  <Text style={s.routeAddr} numberOfLines={1}>{load.pickup_location || 'TBD'}</Text>
                </View>
                {load.pickup_location && (
                  <Pressable onPress={() => navigateTo(load.pickup_location!)} style={s.navBtn} hitSlop={8}>
                    <Navigation size={14} color="#10B981" />
                  </Pressable>
                )}
              </View>

              <View style={s.routeConnector}>
                <View style={s.routeLine} />
                {load.miles != null && (
                  <View style={s.milesChip}>
                    <ArrowRight size={10} color="#94949F" />
                    <Text style={s.milesText}>{load.miles} mi</Text>
                  </View>
                )}
              </View>

              <View style={s.routeRow}>
                <View style={[s.routeMarker, { backgroundColor: 'rgba(239,68,68,0.12)' }]}>
                  <MapPin size={15} color="#EF4444" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.routeLabel}>{t('home.delivery')}</Text>
                  <Text style={s.routeAddr} numberOfLines={1}>{load.delivery_location || 'TBD'}</Text>
                </View>
                {load.delivery_location && (
                  <Pressable onPress={() => navigateTo(load.delivery_location!)} style={[s.navBtn, { borderColor: 'rgba(239,68,68,0.3)' }]} hitSlop={8}>
                    <Navigation size={14} color="#EF4444" />
                  </Pressable>
                )}
              </View>
            </View>

            {/* Pipeline dots */}
            <View style={s.pipelineWrap}>
              <View style={s.pipeline}>
                {PIPELINE.map((st, i) => (
                  <View key={st} style={{ flexDirection: 'row', alignItems: 'center', flex: i < PIPELINE.length - 1 ? 1 : 0 }}>
                    <View style={{
                      width: i === pIdx ? 14 : 6, height: i === pIdx ? 14 : 6, borderRadius: 7,
                      backgroundColor: i <= pIdx ? '#7c3aed' : '#27272A',
                      ...(i === pIdx ? { shadowColor: '#7c3aed', shadowOpacity: 0.6, shadowRadius: 8, elevation: 4 } : {}),
                    }} />
                    {i < PIPELINE.length - 1 && <View style={{ flex: 1, height: 2.5, backgroundColor: i < pIdx ? '#7c3aed' : '#27272A', marginHorizontal: 2, borderRadius: 2 }} />}
                  </View>
                ))}
              </View>
              <View style={s.pipeLabels}>
                <Text style={[s.pipeLabel, pIdx >= 0 && s.pipeLabelActive]}>Dispatch</Text>
                <Text style={[s.pipeLabel, pIdx >= 1 && s.pipeLabelActive]}>Pickup</Text>
                <Text style={[s.pipeLabel, pIdx >= 2 && s.pipeLabelActive]}>Loaded</Text>
                <Text style={[s.pipeLabel, pIdx >= 4 && s.pipeLabelActive]}>Delivery</Text>
                <Text style={[s.pipeLabel, pIdx >= 5 && s.pipeLabelActive]}>Done</Text>
              </View>
            </View>

            {/* Action button */}
            {action && load.status !== 'delivered' && (
              <Pressable onPress={handleStatusUpdate} disabled={updating}
                style={({ pressed }) => [s.actionBtn, { backgroundColor: action.color, opacity: updating ? 0.5 : pressed ? 0.85 : 1 }]}>
                <Text style={s.actionText}>{action.label}</Text>
              </Pressable>
            )}

            {load.status === 'delivered' && (
              <View style={s.deliveredCard}>
                <Truck size={22} color="#10B981" />
                <Text style={s.deliveredText}>{t('home.loadDelivered')}</Text>
              </View>
            )}
          </>
        ) : (
          /* ── Available / Offline state ── */
          <>
            <View style={s.availHeader}>
              <Text style={s.availTitle}>
                {driverOnline ? t('home.youreOnline') : t('home.youreOffline')}
              </Text>
              <Text style={s.availSub}>
                {driverOnline ? t('home.waitingForDispatch') : t('home.goOnlineToReceive')}
              </Text>
            </View>

            {/* Stats row */}
            <View style={s.statsRow}>
              {[
                { label: 'Today', value: '0 mi', color: '#7c3aed' },
                { label: 'Week', value: '0 loads', color: '#3B82F6' },
                { label: 'Earned', value: '$0', color: '#10B981' },
              ].map(st => (
                <View key={st.label} style={s.stat}>
                  <Text style={[s.statV, { color: st.color }]}>{st.value}</Text>
                  <Text style={s.statL}>{st.label}</Text>
                </View>
              ))}
            </View>

            {/* Go Online/Offline toggle */}
            <Animated.View style={{ transform: [{ scale: driverOnline ? 1 : pulseAnim }] }}>
              <Pressable
                onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy); setDriverOnline(!driverOnline) }}
                style={[s.goBtn, { backgroundColor: driverOnline ? '#27272A' : '#7c3aed' }]}
              >
                <Power size={20} color={driverOnline ? '#A1A1AA' : '#fff'} />
                <Text style={[s.goBtnText, { color: driverOnline ? '#A1A1AA' : '#fff' }]}>
                  {driverOnline ? t('home.goOffline') : t('home.goOnline')}
                </Text>
              </Pressable>
            </Animated.View>
          </>
        )}
      </ScrollView>
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#09090B' },
  map: { width: '100%' },
  topBar: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between', zIndex: 10 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(0,0,0,0.75)', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20 },
  badgeText: { fontSize: 12, color: '#E4E4E7', fontWeight: '600' },

  // Bottom sheet
  sheet: { flex: 1, backgroundColor: '#09090B', borderTopLeftRadius: 24, borderTopRightRadius: 24, marginTop: -24, paddingHorizontal: 20, paddingTop: 20 },

  // Load header
  loadHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  loadStatusIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  loadNum: { fontSize: 20, fontWeight: '800', color: '#FAFAFA', letterSpacing: -0.3 },
  loadStatusText: { fontSize: 13, fontWeight: '600', marginTop: 2 },
  rate: { fontSize: 24, fontWeight: '800', color: '#10B981', letterSpacing: -0.5, marginRight: 2 },

  // Route
  routeCard: { backgroundColor: '#1E1E22', borderRadius: 16, padding: 14, marginBottom: 14, borderWidth: 0.5, borderColor: '#27272A' },
  routeRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  routeMarker: { width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  routeLabel: { fontSize: 10, fontWeight: '700', color: '#A1A1AA', letterSpacing: 1 },
  routeAddr: { fontSize: 14, fontWeight: '600', color: '#FAFAFA', marginTop: 1 },
  routeConnector: { flexDirection: 'row', alignItems: 'center', marginLeft: 17, paddingVertical: 4, gap: 8 },
  routeLine: { width: 2, height: 20, backgroundColor: '#27272A', borderRadius: 1 },
  milesChip: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: '#27272A', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  milesText: { fontSize: 11, color: '#94949F', fontWeight: '600' },
  navBtn: { width: 36, height: 36, borderRadius: 10, borderWidth: 1, borderColor: 'rgba(16,185,129,0.3)', alignItems: 'center', justifyContent: 'center' },

  // Pipeline
  pipelineWrap: { marginBottom: 14 },
  pipeline: { flexDirection: 'row', alignItems: 'center' },
  pipeLabels: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  pipeLabel: { fontSize: 9, color: '#94949F', fontWeight: '600', letterSpacing: 0.3 },
  pipeLabelActive: { color: '#a78bfa' },

  // Action
  actionBtn: { height: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center', shadowOpacity: 0.4, shadowRadius: 16, elevation: 8 },
  actionText: { fontSize: 17, fontWeight: '800', color: '#fff', letterSpacing: -0.3 },

  // Delivered
  deliveredCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: 'rgba(16,185,129,0.1)', borderRadius: 16, padding: 18, borderWidth: 0.5, borderColor: 'rgba(16,185,129,0.3)' },
  deliveredText: { fontSize: 16, fontWeight: '700', color: '#10B981' },

  // Available state
  availHeader: { marginBottom: 20 },
  availTitle: { fontSize: 28, fontWeight: '800', color: '#FAFAFA', letterSpacing: -0.5 },
  availSub: { fontSize: 15, color: '#A1A1AA', marginTop: 4 },

  statsRow: { flexDirection: 'row', gap: 10, marginBottom: 20 },
  stat: { flex: 1, backgroundColor: '#1E1E22', borderRadius: 14, padding: 16, alignItems: 'center', borderWidth: 0.5, borderColor: '#27272A' },
  statV: { fontSize: 22, fontWeight: '700' },
  statL: { fontSize: 11, color: '#A1A1AA', marginTop: 4, fontWeight: '600' },

  goBtn: { height: 56, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  goBtnText: { fontSize: 17, fontWeight: '800' },

})
