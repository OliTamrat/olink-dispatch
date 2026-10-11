import { toast } from '../../components/Toast';
import { textSize, leading, colors, fonts } from '../../lib/theme';
import { Eyebrow, Panel, ListRow, StatRow, SectionLabel, Button, Notice } from '../../components/ui';
import { money } from '../../lib/format';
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
import { Navigation, Power, LocateFixed, Layers, CheckCircle2 } from 'lucide-react-native'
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
      {/* Full-bleed map; the sheet floats over it so the driver decides how
          much road to see. */}
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        mapType={mapType}
        initialRegion={{ latitude: location?.lat ?? 38.9, longitude: location?.lng ?? -77.0, latitudeDelta: 0.04, longitudeDelta: 0.04 }}
        // Not bound to `region`: snapping back on every GPS tick made it
        // impossible to look ahead. Recentring is the driver's choice.
        showsUserLocation showsMyLocationButton={false} userInterfaceStyle="dark"
      />

      <View style={[s.topBar, { top: insets.top + 8 }]}>
        <View style={s.badge}>
          <View style={[s.dot, { backgroundColor: location ? colors.success : colors.warning }]} />
          <Text style={s.badgeText}>{location ? t('home.gpsActive') : t('home.locating')}</Text>
        </View>
        <View style={s.badge}>
          <View style={[s.dot, { backgroundColor: load ? colors.accent : driverOnline ? colors.success : colors.textMuted }]} />
          <Text style={s.badgeText}>{load ? t('home.onLoad') : driverOnline ? t('home.online') : t('home.offline')}</Text>
        </View>
      </View>

      <View style={[s.mapControls, { top: insets.top + 60 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('home.recenter', 'Recenter map on my location')}
          onPress={() => {
            if (!location) return
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
            mapRef.current?.animateToRegion({ latitude: location.lat, longitude: location.lng, latitudeDelta: 0.02, longitudeDelta: 0.02 }, 400)
          }}
          style={({ pressed }) => [s.mapBtn, pressed && { opacity: 0.7 }]}
        >
          <LocateFixed size={19} color={location ? colors.textPrimary : colors.textMuted} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('home.mapType', 'Switch between map and satellite')}
          onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); setMapType((prev) => (prev === 'standard' ? 'hybrid' : 'standard')) }}
          style={({ pressed }) => [s.mapBtn, pressed && { opacity: 0.7 }]}
        >
          <Layers size={19} color={mapType === 'hybrid' ? colors.accent : colors.textPrimary} />
        </Pressable>
      </View>

      <BottomSheet
        ref={sheetRef}
        index={1}
        snapPoints={snapPoints}
        enableDynamicSizing={false}
        handleIndicatorStyle={s.sheetHandle}
        backgroundStyle={s.sheetBackground}
        animateOnMount={false}
      >
        <BottomSheetScrollView
          style={s.sheetScroll}
          contentContainerStyle={{ paddingBottom: insets.bottom + 108 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); await fetchLoad(); setRefreshing(false) }} tintColor={colors.accent} />}
        >
          {offline && !loading ? (
            <Notice>
              {lastSynced
                ? t('home.offlineSynced', 'Offline — last synced {{mins}}m ago', { mins: Math.max(1, Math.round((Date.now() - lastSynced) / 60000)) })
                : t('home.offlineNoData', 'Offline — cannot reach dispatch')}
            </Notice>
          ) : null}

          {loading ? (
            /* Never show "waiting for dispatch" before the first answer: it would
               tell a driver with a live load that they have none. */
            <View style={{ gap: 12, paddingTop: 4 }}>
              <View style={[s.skeleton, { height: 70 }]} />
              <View style={[s.skeleton, { height: 120 }]} />
              <View style={[s.skeleton, { height: 56 }]} />
            </View>
          ) : load ? (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('home.viewLoadDetails', 'View load details')}
                onPress={() => router.push(`/load/${load.id}`)}
                style={s.loadHead}
              >
                <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                  <Eyebrow>{load.load_number || t('home.activeLoad', 'Active Load')}</Eyebrow>
                  <Text style={s.lane} numberOfLines={2}>
                    {(load.pickup_location || 'TBD').split(',')[0]} → {(load.delivery_location || 'TBD').split(',')[0]}
                  </Text>
                  {meta ? <Text style={[s.statusText, { color: meta.color }]}>{meta.description}</Text> : null}
                </View>
                {load.rate != null ? <Text style={s.rate}>{money(load.rate)}</Text> : null}
              </Pressable>

              <Panel>
                <ListRow
                  leading={<View style={[s.stop, { backgroundColor: colors.success }]} />}
                  title={load.pickup_location || 'TBD'}
                  subtitle={t('home.pickup')}
                  trailing={load.pickup_location ? (
                    <Pressable accessibilityRole="button" accessibilityLabel={t('home.navigateToPickup', 'Navigate to pickup')} onPress={() => navigateTo(load.pickup_location!)} style={s.navBtn} hitSlop={6}>
                      <Navigation size={17} color={colors.accent} />
                    </Pressable>
                  ) : undefined}
                />
                <ListRow
                  leading={<View style={[s.stop, { backgroundColor: colors.warning }]} />}
                  title={load.delivery_location || 'TBD'}
                  subtitle={`${t('home.delivery')}${load.miles != null ? ` · ${load.miles} mi` : ''}`}
                  trailing={load.delivery_location ? (
                    <Pressable accessibilityRole="button" accessibilityLabel={t('home.navigateToDelivery', 'Navigate to delivery')} onPress={() => navigateTo(load.delivery_location!)} style={s.navBtn} hitSlop={6}>
                      <Navigation size={17} color={colors.accent} />
                    </Pressable>
                  ) : undefined}
                />
              </Panel>

              {/* HOS above the action: whether the driver has hours decides
                  whether the next status change should happen at all. */}
              <HosClocks hos={hos} />

              {pIdx >= 0 ? (
                <View style={s.progress}>
                  <View style={s.track}>
                    {PIPELINE.map((st, i) => <View key={st} style={[s.seg, i <= pIdx && s.segOn]} />)}
                  </View>
                  <Text style={s.progressText}>
                    {t(`pipeline.${PIPELINE[pIdx]}`, PIPELINE_LABEL[PIPELINE[pIdx]])} · {pIdx + 1}/{PIPELINE.length}
                  </Text>
                </View>
              ) : null}

              {action && load.status !== 'delivered' ? (
                <Button size="lg" label={action.label} loading={updating} onPress={handleStatusUpdate} style={s.big} />
              ) : null}
              {load.status === 'delivered' ? (
                <View style={s.delivered}>
                  <CheckCircle2 size={20} color={colors.success} />
                  <Text style={s.deliveredText}>{t('home.loadDelivered')}</Text>
                </View>
              ) : null}
              {uploadingPod ? <Text style={s.muted}>{t('home.uploadingPod', 'Uploading proof of delivery…')}</Text> : null}
            </>
          ) : (
            <>
              <View style={{ marginBottom: 16 }}>
                <Eyebrow>{driverOnline ? t('home.online') : t('home.offline')}</Eyebrow>
                <Text style={s.availTitle}>{driverOnline ? t('home.youreOnline') : t('home.youreOffline')}</Text>
                <Text style={s.availSub}>{driverOnline ? t('home.waitingForDispatch') : t('home.goOnlineToReceive')}</Text>
              </View>

              <HosClocks hos={hos} />

              <SectionLabel>{t('home.last7Days', 'Last 7 days')}</SectionLabel>
              <StatRow items={[
                { value: stats ? stats.miles.toLocaleString('en-US') : '—', label: t('home.miles', 'Miles') },
                { value: stats ? String(stats.loads) : '—', label: t('home.loads', 'Loads') },
                { value: stats ? money(stats.earned) : '—', label: t('home.earned', 'Earned') },
              ]} />

              {/* Pulses only while offline, to draw the eye to the way back on. */}
              <Animated.View style={{ transform: [{ scale: driverOnline ? 1 : pulseAnim }], marginTop: 24 }}>
                <Button
                  size="lg"
                  variant={driverOnline ? 'secondary' : 'primary'}
                  icon={Power}
                  label={driverOnline ? t('home.goOffline') : t('home.goOnline')}
                  loading={dutyBusy}
                  style={s.big}
                  accessibilityLabel={driverOnline ? t('home.goOffline') : t('home.goOnline')}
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
                />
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
  topBar: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between', zIndex: 10 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: 'rgba(10,11,14,0.84)', paddingHorizontal: 13, paddingVertical: 8, borderRadius: 999, borderWidth: 0.5, borderColor: colors.border },
  dot: { width: 7, height: 7, borderRadius: 3.5 },
  badgeText: { fontSize: textSize.secondary, color: colors.textBody, fontWeight: '500' },
  mapControls: { position: 'absolute', right: 16, gap: 10, zIndex: 10 },
  mapBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(10,11,14,0.84)', borderWidth: 0.5, borderColor: colors.border },
  sheetBackground: { backgroundColor: colors.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 0.5, borderColor: colors.border },
  sheetHandle: { backgroundColor: colors.textTertiary, width: 40, height: 4, borderRadius: 2 },
  sheetScroll: { paddingHorizontal: 20, paddingTop: 6 },
  skeleton: { backgroundColor: colors.panel, borderRadius: 14 },

  loadHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 14 },
  lane: { fontFamily: fonts.display, fontSize: 30, lineHeight: 34, color: colors.textPrimary },
  statusText: { fontSize: textSize.secondary, fontWeight: '500' },
  rate: { fontSize: 20, fontWeight: '600', color: colors.textPrimary, fontVariant: ['lining-nums'], marginTop: 18 },
  stop: { width: 10, height: 10, borderRadius: 5, marginHorizontal: 4 },
  navBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 0.5, borderColor: colors.accentLine, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' },

  progress: { gap: 8, marginTop: 4, marginBottom: 16 },
  track: { flexDirection: 'row', gap: 4 },
  seg: { flex: 1, height: 5, borderRadius: 3, backgroundColor: colors.border },
  segOn: { backgroundColor: colors.accent },
  progressText: { fontSize: textSize.secondary, color: colors.textMuted },
  // Cab use: the primary action is taller than anywhere else in the apps.
  big: { height: 58, borderRadius: 16 },
  delivered: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: colors.successSoft, borderRadius: 16, padding: 18 },
  deliveredText: { fontSize: textSize.body, fontWeight: '600', color: colors.success },
  muted: { fontSize: textSize.secondary, color: colors.textMuted, textAlign: 'center', marginTop: 10 },

  availTitle: { fontFamily: fonts.display, fontSize: 34, lineHeight: 38, color: colors.textPrimary, marginTop: 4 },
  availSub: { fontSize: textSize.body, color: colors.textMuted, marginTop: 6, lineHeight: leading.body },
})
