import { toast } from '../../components/Toast';
import { colors, onColor, fonts } from '../../lib/theme';
import HosClocks from '../../components/HosClocks';
import { useEffect, useState, useCallback, useRef, useMemo } from 'react'
import { View, StyleSheet, Pressable, Animated, Alert, RefreshControl } from 'react-native';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import MapView from 'react-native-maps'
import BottomSheet, { BottomSheetScrollView } from '@gorhom/bottom-sheet'
import * as Location from 'expo-location'
import * as Haptics from 'expo-haptics'
import {
  MapPin, Truck, Navigation, ArrowRight, Clock, Package,
  Zap, ChevronRight, Phone, ExternalLink, Weight,
  ChevronUp, Power, LocateFixed, Layers,
} from 'lucide-react-native'
import * as ImagePicker from 'expo-image-picker'
import { useTranslation } from 'react-i18next'
import { getCurrentLoad, updateLoadStatus, reportLocation, navigateTo, uploadPod, getDriverProfile, setDutyStatus, getLoadHistory, getSettlements, getHos, type DriverLoad, type Hos } from '@/lib/api'
import { STATUS_META, STATUS_ACTION, PIPELINE, PIPELINE_LABEL, getPipelineIndex } from '@/lib/loadStatus'
import { cacheCurrentLoad, getCachedCurrentLoad } from '@/lib/cache'


export default function HomeScreen() {
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const [load, setLoad] = useState<DriverLoad | null>(null)
  const [location, setLocation] = useState<{ lat: number; lng: number } | null>(null)
  const [updating, setUpdating] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [driverOnline, setDriverOnline] = useState(true)
  const [dutyBusy, setDutyBusy] = useState(false)
  const [hos, setHos] = useState<Hos | null>(null)
  // These three cards showed '0 mi' / '0 loads' / '$0' as hardcoded literals,
  // in prime position, permanently. A waiting driver was being shown
  // fabricated zeros that read as a failing week. Derived from real history
  // and settlements now, and null until they load rather than a fake zero.
  const [stats, setStats] = useState<{ miles: number; loads: number; earned: number } | null>(null)
  const [uploadingPod, setUploadingPod] = useState(false)
  // A driver must be able to tell "no load assigned" from "the request failed".
  // Rendering the waiting state for both told drivers in dead zones they had no
  // load, which is the failure that gets an app deleted.
  const [loading, setLoading] = useState(true)
  const [offline, setOffline] = useState(false)
  const [lastSynced, setLastSynced] = useState<number | null>(null)
  const pulseAnim = useRef(new Animated.Value(1)).current
  const sheetRef = useRef<BottomSheet>(null)
  const mapRef = useRef<MapView>(null)
  // Satellite is not decoration here: it is how a driver finds which gate
  // of a facility to enter, which the street map does not show.
  const [mapType, setMapType] = useState<'standard' | 'hybrid'>('standard')
  // Peek shows the status line and the primary action over the map; mid is
  // the working default; full is for reading the whole load. Three snaps
  // rather than two so the action is reachable without burying the road.
  const snapPoints = useMemo(() => ['26%', '58%', '92%'], [])
  // Read inside fetchLoad without making it a dependency, so the poll interval
  // is not torn down and rebuilt on every load change.
  const loadRef = useRef<DriverLoad | null>(null)
  loadRef.current = load

  const fetchLoad = useCallback(async () => {
    try {
      const current = await getCurrentLoad()
      setLoad(current)
      setOffline(false)
      setLastSynced(Date.now())
      cacheCurrentLoad(current)
    } catch {
      // Offline. Keep whatever is on screen — a live load must never be
      // replaced by stale cache — and surface that the data may be old.
      setOffline(true)
      if (!loadRef.current) {
        const cached = await getCachedCurrentLoad()
        if (cached.load) setLoad(cached.load)
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetchLoad(); const i = setInterval(fetchLoad, 30000); return () => clearInterval(i) }, [fetchLoad])

  // HOS clocks move in real time, so they are polled alongside the load.
  useEffect(() => {
    const pull = () => { getHos().then(setHos) }
    pull()
    const i = setInterval(pull, 60000)
    return () => clearInterval(i)
  }, [])

  // Week-to-date figures for the available/offline screen.
  useEffect(() => {
    let cancelled = false
    Promise.all([getLoadHistory(), getSettlements()]).then(([history, settlements]) => {
      if (cancelled) return
      const weekAgo = Date.now() - 7 * 86400000
      const recent = history.filter((l) => {
        const t = l.delivery_time ? Date.parse(l.delivery_time) : NaN
        return !Number.isNaN(t) && t >= weekAgo
      })
      const earned = settlements
        .filter((st) => {
          const t = st.period_end ? Date.parse(st.period_end) : NaN
          return !Number.isNaN(t) && t >= weekAgo
        })
        .reduce((sum, st) => sum + (st.net_pay || 0), 0)
      setStats({
        miles: recent.reduce((sum, l) => sum + (l.miles || 0), 0),
        loads: recent.length,
        earned,
      })
    })
    return () => { cancelled = true }
  }, [])

  // Duty status lives on the server. Reading it on mount stops the toggle from
  // resetting to "online" on every launch and telling the driver something
  // dispatch does not believe.
  useEffect(() => {
    getDriverProfile().then((p) => {
      if (p) setDriverOnline(p.status !== 'off_duty')
    })
  }, [])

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

  // Pulse animation for the Go Online button.
  // The loop ran while `driverOnline` was true, but the transform only binds
  // pulseAnim when it is false — so the scale was pinned to 1 exactly when the
  // loop ran, and frozen when it did not. It never animated. It should draw the
  // eye toward getting back online, so it runs while offline and idle.
  useEffect(() => {
    if (!load && !driverOnline) {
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

  /**
   * Capture and file proof of delivery.
   *
   * POD is a payment document and a legal artifact. This previously captured
   * the photo, discarded it, and fired a success haptic anyway — so the driver
   * believed it was filed and nothing existed. Success is now only reported
   * after the upload actually lands, and a failure says so and keeps the photo
   * retryable.
   */
  async function captureProofOfDelivery(loadId: string) {
    const { status } = await ImagePicker.requestCameraPermissionsAsync()
    if (status !== 'granted') {
      toast.info(t('home.cameraRequired', 'Camera access is needed for proof-of-delivery photos.'))
      return
    }
    const result = await ImagePicker.launchCameraAsync({ quality: 0.8 })
    if (result.canceled || !result.assets[0]) return

    setUploadingPod(true)
    try {
      await uploadPod(loadId, result.assets[0].uri)
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      toast.success(t('home.podSaved', 'Proof of delivery saved'))
    } catch {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      toast.error(t('home.podFailed', 'Could not upload the photo. Tap to try again.'))
    } finally {
      setUploadingPod(false)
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
          await captureProofOfDelivery(load.id)
          await executeStatusUpdate('empty')
        }},
      ])
      return
    }

    Alert.alert(action.label, t('home.confirmStatus', 'Mark this load as {{status}}?', { status: action.label }), [
      { text: t('common.cancel', 'Cancel'), style: 'cancel' },
      { text: t('common.confirm', 'Confirm'), style: 'default', onPress: () => executeStatusUpdate(action.driverStatus) },
    ])
  }

  const action = load ? STATUS_ACTION[load.status] : null
  const meta = load ? STATUS_META[load.status] : null
  const pIdx = load ? getPipelineIndex(load.status) : -1

  return (
    <View style={s.root}>
      {/* Full-bleed map. It used to be a fixed slice of the screen (42% with a
          load, 62% without) with an immovable panel underneath, so a driver
          could never see more road than we had decided for them. The map now
          fills the screen and the sheet floats over it. */}
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        mapType={mapType}
        initialRegion={{ latitude: location?.lat ?? 38.9, longitude: location?.lng ?? -77.0, latitudeDelta: 0.04, longitudeDelta: 0.04 }}
        // `region` was bound to the driver's position, which snapped the map
        // back on every GPS tick and made it impossible to look ahead down the
        // route. Recentring is now the driver's choice, via the button.
        showsUserLocation showsMyLocationButton={false} userInterfaceStyle="dark"
      />

      {/* Map controls, right side, clear of the sheet at its two lower snaps */}
      <View style={[s.mapControls, { top: insets.top + 64 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('home.recenter', 'Recenter map on my location')}
          onPress={() => {
            if (!location) return
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
            mapRef.current?.animateToRegion(
              { latitude: location.lat, longitude: location.lng, latitudeDelta: 0.02, longitudeDelta: 0.02 },
              400,
            )
          }}
          style={({ pressed }) => [s.mapBtn, pressed && { opacity: 0.7 }]}
        >
          <LocateFixed size={18} color={location ? colors.textPrimary : colors.textMuted} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('home.mapType', 'Switch between map and satellite')}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
            setMapType(prev => (prev === 'standard' ? 'hybrid' : 'standard'))
          }}
          style={({ pressed }) => [s.mapBtn, pressed && { opacity: 0.7 }]}
        >
          <Layers size={18} color={mapType === 'hybrid' ? colors.brandLight : colors.textPrimary} />
        </Pressable>
      </View>

      {/* Top bar overlay */}
      <View style={[s.topBar, { top: insets.top + 8 }]}>
        <View style={s.badge}>
          <Navigation size={11} color={location ? colors.success : colors.warning} />
          <Text style={s.badgeText}>{location ? t('home.gpsActive') : t('home.locating')}</Text>
        </View>
        <View style={[s.badge, { backgroundColor: load ? 'rgba(124,58,237,0.25)' : driverOnline ? 'rgba(16,185,129,0.25)' : 'rgba(113,113,122,0.25)' }]}>
          <Zap size={11} color={load ? colors.brandLight : driverOnline ? colors.success : colors.textMuted} />
          <Text style={s.badgeText}>{load ? t('home.onLoad') : driverOnline ? t('home.online') : t('home.offline')}</Text>
        </View>
      </View>

      {/* Bottom sheet */}
      {/* Padding belongs on the scroll content, not the sheet. Setting both
          once stacked ~230pt of dead space and pushed the primary action off
          small screens. */}
      <BottomSheet
        ref={sheetRef}
        index={1}
        snapPoints={snapPoints}
        enableDynamicSizing={false}
        handleIndicatorStyle={s.sheetHandle}
        backgroundStyle={s.sheetBackground}
        // The driver is holding a phone in a moving truck. Let them throw the
        // sheet down to see the road and pull it back up, the way Apple Maps
        // and every rideshare app behaves.
        animateOnMount={false}
      >
        <BottomSheetScrollView
          style={s.sheetScroll}
          contentContainerStyle={{ paddingBottom: insets.bottom + 108 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); await fetchLoad(); setRefreshing(false) }} tintColor={colors.brandLight} />}>
        {/* Offline banner — the load on screen may be stale. Shown above every
            branch so it is never mistaken for a data state. */}
        {offline && !loading && (
          <View style={s.offlineBar}>
            <Text style={s.offlineText}>
              {lastSynced
                ? t('home.offlineSynced', 'Offline — last synced {{mins}}m ago', {
                    mins: Math.max(1, Math.round((Date.now() - lastSynced) / 60000)),
                  })
                : t('home.offlineNoData', 'Offline — cannot reach dispatch')}
            </Text>
          </View>
        )}

        {loading ? (
          /* First fetch has not returned. Showing "waiting for dispatch" here
             would tell a driver with an active load that they have none. */
          <View style={s.loadingBlock}>
            <View style={[s.skeleton, { height: 64 }]} />
            <View style={[s.skeleton, { height: 128 }]} />
            <View style={[s.skeleton, { height: 56 }]} />
          </View>
        ) : load ? (
          <>
            {/* Load header — tap for details */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('home.viewLoadDetails', 'View load details')}
              onPress={() => router.push(`/load/${load.id}`)} style={s.loadHeader}>
              <View style={[s.loadStatusIcon, { backgroundColor: `${meta?.color ?? colors.brand}15` }]}>
                <Truck size={20} color={meta?.color ?? colors.brand} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.loadNum}>{load.load_number || t('home.activeLoad', 'Active Load')}</Text>
                {meta && <Text style={[s.loadStatusText, { color: meta.color }]}>{meta.description}</Text>}
              </View>
              {load.rate != null && <Text style={s.rate}>${load.rate.toLocaleString()}</Text>}
              <ChevronRight size={18} color={colors.textSecondary} />
            </Pressable>

            {/* Route card */}
            <View style={s.routeCard}>
              <View style={s.routeRow}>
                <View style={[s.routeMarker, { backgroundColor: 'rgba(16,185,129,0.12)' }]}>
                  <MapPin size={15} color={colors.success} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.routeLabel}>{t('home.pickup')}</Text>
                  <Text style={s.routeAddr} numberOfLines={1}>{load.pickup_location || 'TBD'}</Text>
                </View>
                {load.pickup_location && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('home.navigateToPickup', 'Navigate to pickup')}
                    onPress={() => navigateTo(load.pickup_location!)} style={s.navBtn} hitSlop={8}>
                    <Navigation size={14} color={colors.success} />
                  </Pressable>
                )}
              </View>

              <View style={s.routeConnector}>
                <View style={s.routeLine} />
                {load.miles != null && (
                  <View style={s.milesChip}>
                    <ArrowRight size={10} color={colors.textMuted} />
                    <Text style={s.milesText}>{load.miles} mi</Text>
                  </View>
                )}
              </View>

              <View style={s.routeRow}>
                <View style={[s.routeMarker, { backgroundColor: 'rgba(239,68,68,0.12)' }]}>
                  <MapPin size={15} color={colors.error} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.routeLabel}>{t('home.delivery')}</Text>
                  <Text style={s.routeAddr} numberOfLines={1}>{load.delivery_location || 'TBD'}</Text>
                </View>
                {load.delivery_location && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('home.navigateToDelivery', 'Navigate to delivery')}
                    onPress={() => navigateTo(load.delivery_location!)} style={[s.navBtn, { borderColor: 'rgba(239,68,68,0.3)' }]} hitSlop={8}>
                    <Navigation size={14} color={colors.error} />
                  </Pressable>
                )}
              </View>
            </View>

            {/* HOS sits above the action button: whether the driver has hours
                decides whether the next status change should happen at all. */}
            <HosClocks hos={hos} />

            {/* Pipeline dots */}
            <View style={s.pipelineWrap}>
              <View style={s.pipeline}>
                {PIPELINE.map((st, i) => (
                  <View key={st} style={{ flexDirection: 'row', alignItems: 'center', flex: i < PIPELINE.length - 1 ? 1 : 0 }}>
                    <View style={{
                      width: i === pIdx ? 14 : 6, height: i === pIdx ? 14 : 6, borderRadius: 7,
                      backgroundColor: i <= pIdx ? colors.brand : colors.border,
                      ...(i === pIdx ? { shadowColor: colors.brand, shadowOpacity: 0.6, shadowRadius: 8, elevation: 4 } : {}),
                    }} />
                    {i < PIPELINE.length - 1 && <View style={{ flex: 1, height: 2.5, backgroundColor: i < pIdx ? colors.brand : colors.border, marginHorizontal: 2, borderRadius: 2 }} />}
                  </View>
                ))}
              </View>
              {/* One label per dot, in the same flex weights as the dot row, so
                  they line up. Previously five hand-written labels sat under six
                  dots with space-between, leaving in_transit unlabelled and
                  every later label under the wrong dot. */}
              <View style={s.pipeLabels}>
                {PIPELINE.map((st, i) => (
                  <Text
                    key={st}
                    numberOfLines={1}
                    style={[
                      s.pipeLabel,
                      { flex: i < PIPELINE.length - 1 ? 1 : 0 },
                      i <= pIdx && s.pipeLabelActive,
                    ]}
                  >
                    {t(`pipeline.${st}`, PIPELINE_LABEL[st])}
                  </Text>
                ))}
              </View>
            </View>

            {/* Action button */}
            {action && load.status !== 'delivered' && (
              <Pressable onPress={handleStatusUpdate} disabled={updating}
                accessibilityRole="button"
                accessibilityLabel={action.label}
                accessibilityState={{ disabled: updating }}
                style={({ pressed }) => [s.actionBtn, { backgroundColor: action.color, opacity: updating ? 0.5 : pressed ? 0.85 : 1 }]}>
                <Text style={[s.actionText, { color: onColor(action.color) }]}>{action.label}</Text>
              </Pressable>
            )}

            {load.status === 'delivered' && (
              <View style={s.deliveredCard}>
                <Truck size={22} color={colors.success} />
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

            <HosClocks hos={hos} />

            {/* Stats row — last 7 days, from delivered loads and settlements */}
            <Text style={s.statsCaption}>{t('home.last7Days', 'Last 7 days')}</Text>
            <View style={s.statsRow}>
              {[
                { label: t('home.miles', 'Miles'), value: stats ? `${stats.miles.toLocaleString()}` : '—', color: colors.brandLight },
                { label: t('home.loads', 'Loads'), value: stats ? `${stats.loads}` : '—', color: colors.info },
                { label: t('home.earned', 'Earned'), value: stats ? `$${Math.round(stats.earned).toLocaleString()}` : '—', color: colors.success },
              ].map(st => (
                <View key={st.label} style={s.stat}>
                  <Text style={[s.statV, { color: st.color }]}>{st.value}</Text>
                  <Text style={s.statL}>{st.label}</Text>
                </View>
              ))}
            </View>

            {/* Go Online/Offline toggle */}
            {/* Pulses only while offline, to draw the eye to the way back on.
                The loop and the transform previously guarded on opposite
                conditions, so it never animated at all. */}
            <Animated.View style={{ transform: [{ scale: driverOnline ? 1 : pulseAnim }] }}>
              <Pressable
                accessibilityRole="switch"
                accessibilityState={{ checked: driverOnline }}
                accessibilityLabel={driverOnline ? t('home.goOffline') : t('home.goOnline')}
                disabled={dutyBusy}
                onPress={async () => {
                  if (dutyBusy) return
                  const next = !driverOnline
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)
                  setDutyBusy(true)
                  setDriverOnline(next)          // optimistic
                  try {
                    await setDutyStatus(next ? 'available' : 'off_duty')
                  } catch {
                    // Revert rather than leave the driver believing dispatch knows.
                    setDriverOnline(!next)
                    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
                    toast.error(t('home.dutyFailed', 'Could not reach dispatch. Status unchanged.'))
                  } finally {
                    setDutyBusy(false)
                  }
                }}
                style={[s.goBtn, { backgroundColor: driverOnline ? colors.border : colors.brand }]}
              >
                <Power size={20} color={driverOnline ? colors.textSecondary : colors.white} />
                <Text style={[s.goBtnText, { color: driverOnline ? colors.textSecondary : colors.white }]}>
                  {driverOnline ? t('home.goOffline') : t('home.goOnline')}
                </Text>
              </Pressable>
            </Animated.View>
          </>
        )}
        </BottomSheetScrollView>
      </BottomSheet>
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  map: { width: '100%' },
  topBar: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between', zIndex: 10 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(0,0,0,0.75)', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20 },
  badgeText: { fontSize: 12, color: colors.textBody, fontWeight: '600' },

  offlineBar: {
    backgroundColor: 'rgba(245,158,11,0.10)',
    borderWidth: 1, borderColor: 'rgba(245,158,11,0.30)',
    borderRadius: 8, paddingVertical: 8, paddingHorizontal: 12, marginBottom: 12,
  },
  offlineText: { fontSize: 12, fontWeight: '600', color: colors.warning },
  loadingBlock: { gap: 12, paddingTop: 4 },
  skeleton: { backgroundColor: colors.card, borderRadius: 12, opacity: 0.6 },

  // Bottom sheet
  mapControls: { position: 'absolute', right: 16, gap: 10, zIndex: 10 },
  mapBtn: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
            backgroundColor: 'rgba(0,0,0,0.72)', borderWidth: 0.5, borderColor: colors.border },
  sheetBackground: { backgroundColor: colors.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  sheetHandle: { backgroundColor: colors.textMuted, width: 40, height: 4, borderRadius: 2 },
  sheetScroll: { paddingHorizontal: 20, paddingTop: 4 },

  // Load header
  loadHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  loadStatusIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  loadNum: { fontSize: 20, fontWeight: '800', color: colors.textPrimary, letterSpacing: -0.3 },
  loadStatusText: { fontSize: 13, fontWeight: '600', marginTop: 2 },
  rate: { fontSize: 24, fontWeight: '800', color: colors.success, letterSpacing: -0.5, marginRight: 2 },

  // Route
  routeCard: { backgroundColor: colors.card, borderRadius: 16, padding: 14, marginBottom: 14, borderWidth: 0.5, borderColor: colors.border },
  routeRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  routeMarker: { width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  routeLabel: { fontSize: 10, fontWeight: '700', color: colors.textSecondary, letterSpacing: 1 },
  routeAddr: { fontSize: 14, fontWeight: '600', color: colors.textPrimary, marginTop: 1 },
  routeConnector: { flexDirection: 'row', alignItems: 'center', marginLeft: 17, paddingVertical: 4, gap: 8 },
  routeLine: { width: 2, height: 20, backgroundColor: colors.border, borderRadius: 1 },
  milesChip: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: colors.border, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  milesText: { fontSize: 11, color: colors.textMuted, fontWeight: '600' },
  navBtn: { width: 36, height: 36, borderRadius: 10, borderWidth: 1, borderColor: 'rgba(16,185,129,0.3)', alignItems: 'center', justifyContent: 'center' },

  // Pipeline
  pipelineWrap: { marginBottom: 14 },
  pipeline: { flexDirection: 'row', alignItems: 'center' },
  pipeLabels: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  // Was 9px at textMuted — unreadable through a windshield in daylight.
  pipeLabel: { fontSize: 11, color: colors.textMuted, fontWeight: '600', letterSpacing: 0.3 },
  pipeLabelActive: { color: colors.brandLight },

  // Action
  actionBtn: { height: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center', shadowOpacity: 0.4, shadowRadius: 16, elevation: 8 },
  // Colour comes from onColor(action.color) at the call site — white failed
  // on the amber and green fills (2.15:1 and 2.54:1 against a 3:1 floor).
  actionText: { fontSize: 17, fontWeight: '800', letterSpacing: -0.3 },

  // Delivered
  deliveredCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: 'rgba(16,185,129,0.1)', borderRadius: 16, padding: 18, borderWidth: 0.5, borderColor: 'rgba(16,185,129,0.3)' },
  deliveredText: { fontSize: 16, fontWeight: '700', color: colors.success },

  // Available state
  availHeader: { marginBottom: 20 },
  availTitle: { fontSize: 28, fontFamily: fonts.display, color: colors.textPrimary, letterSpacing: -0.2 },
  availSub: { fontSize: 15, color: colors.textSecondary, marginTop: 4 },

  statsRow: { flexDirection: 'row', gap: 10, marginBottom: 20 },
  stat: { flex: 1, backgroundColor: colors.card, borderRadius: 14, padding: 16, alignItems: 'center', borderWidth: 0.5, borderColor: colors.border },
  statV: { fontSize: 22, fontWeight: '700' },
  statsCaption: { fontSize: 11, fontWeight: '600', color: colors.textTertiary, letterSpacing: 0.3, marginBottom: 8 },
  statL: { fontSize: 11, color: colors.textSecondary, marginTop: 4, fontWeight: '600' },

  goBtn: { height: 56, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  goBtnText: { fontSize: 17, fontWeight: '800' },

})
