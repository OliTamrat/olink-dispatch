import { toast } from '../../components/Toast';
import { textSize, leading, colors, touch } from '../../lib/theme';
import { Eyebrow, Panel, ListRow, SectionLabel, Button, Notice } from '../../components/ui';
import HosClocks, { HosLine, HosStrip } from '../../components/HosClocks';
import LoadFacts from '../../components/LoadFacts';
import SlideToConfirm from '../../components/SlideToConfirm';
import { useEffect, useState, useCallback, useRef, useMemo } from 'react'
import { View, StyleSheet, Pressable, RefreshControl, Linking, Platform, type LayoutChangeEvent } from 'react-native';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import MapView, { Marker, Polyline } from 'react-native-maps'
import BottomSheet, { BottomSheetScrollView } from '@gorhom/bottom-sheet'
import * as Location from 'expo-location'
import * as Haptics from 'expo-haptics'
import { Navigation, Power, LocateFixed, Layers, Phone, Camera, CheckCircle2, Plus, ChevronRight, FileText } from 'lucide-react-native'
import * as ImagePicker from 'expo-image-picker'
import { useTranslation } from 'react-i18next'
import {
  getCurrentLoadOrThrow, reportLocation, navigateTo, callNumber, getDriverProfile, setDutyStatus, failureKind, failureCode, getHos, getCarrierInfo,
  getNextStop, getLoadDocuments, uploadLoadDocument,
  type DriverLoad, type Hos, type NextStop, type LoadDocument, type DriverDocType,
} from '@/lib/api'
import { STATUS_META, STATUS_ACTION, PIPELINE, getPipelineIndex } from '@/lib/loadStatus'
import { cacheCurrentLoad, getCachedCurrentLoad } from '@/lib/cache'
import { DARK_MAP_STYLE } from '@/lib/darkMap'
import { cityLine, durationText, milesText, appointmentTime } from '@/lib/stops'
import { usePendingStatus, UNDO_MS, type Pending } from '@/lib/pendingStatus'
import { useDrivingMode } from '@/lib/driving'

/** The load status a driver_status slide moves to, so Home can show it before it is sent. */
const SHOW_AS: Record<string, string> = {
  at_pickup: 'at_pickup',
  loaded: 'picked_up',
  at_delivery: 'at_delivery',
  empty: 'delivered',
}

// Peek is the one next step; half is the working view; full is the whole load.
// The peek is sized from its measured content (plus the handle) so it fits
// whatever the language wraps to; these are the fallbacks before it is measured.
const PEEK_FALLBACK = 240
const HANDLE_H = 28

export default function HomeScreen() {
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const [load, setLoad] = useState<DriverLoad | null>(null)
  const [location, setLocation] = useState<{ lat: number; lng: number } | null>(null)
  // 'off' when the driver said no to location, so the badge stops saying
  // "Locating" forever and offers the setting instead.
  const [gpsOff, setGpsOff] = useState(false)
  const [nextStop, setNextStop] = useState<NextStop | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [driverOnline, setDriverOnline] = useState(true)
  const [dutyBusy, setDutyBusy] = useState(false)
  const [hos, setHos] = useState<Hos | null>(null)
  const [dispatchPhone, setDispatchPhone] = useState<string | null>(null)
  const [docs, setDocs] = useState<LoadDocument[]>([])
  const [uploading, setUploading] = useState<DriverDocType | null>(null)
  // A driver must be able to tell "no load assigned" from "the request failed".
  const [loading, setLoading] = useState(true)
  const [offline, setOffline] = useState(false)
  const [lastSynced, setLastSynced] = useState<number | null>(null)
  const sheetRef = useRef<BottomSheet>(null)
  const mapRef = useRef<MapView>(null)
  // Satellite is how a driver finds which gate of a facility to enter.
  const [mapType, setMapType] = useState<'standard' | 'hybrid'>('standard')
  // Read inside fetchLoad without making it a dependency, so the poll interval
  // is not torn down and rebuilt on every load change.
  const loadRef = useRef<DriverLoad | null>(null)
  loadRef.current = load

  const fetchLoad = useCallback(async () => {
    try {
      const current = await getCurrentLoadOrThrow()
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

  const { pending, schedule, undo } = usePendingStatus(
    fetchLoad,
    () => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      toast.error(t('home.statusFailed', 'Could not reach dispatch. Slide again when you have signal.'))
    },
  )

  useEffect(() => { fetchLoad(); const i = setInterval(fetchLoad, 30000); return () => clearInterval(i) }, [fetchLoad])

  // HOS clocks move in real time, so they are polled alongside the load.
  useEffect(() => {
    const pull = () => { getHos().then(setHos) }
    pull()
    const i = setInterval(pull, 60000)
    return () => clearInterval(i)
  }, [])

  // Duty status lives on the server; reading it on mount stops the toggle
  // from resetting to "online" on every launch.
  useEffect(() => {
    getDriverProfile().then((p) => { if (p) setDriverOnline(p.status !== 'off_duty') })
    getCarrierInfo().then((c) => setDispatchPhone(c?.phone ?? null))
  }, [])

  useEffect(() => {
    async function gps() {
      const { status } = await Location.requestForegroundPermissionsAsync()
      setGpsOff(status !== 'granted')
      if (status !== 'granted') return
      // No fix (tunnel, location services off) throws; try again next minute.
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null)
      if (!loc) return
      setLocation({ lat: loc.coords.latitude, lng: loc.coords.longitude })
      reportLocation(loc.coords.latitude, loc.coords.longitude, loc.coords.heading ?? undefined, loc.coords.speed ? loc.coords.speed * 2.237 : undefined).catch(() => {})
    }
    gps(); const i = setInterval(gps, 60000); return () => clearInterval(i)
  }, [])

  // The shown status runs ahead of the server while a slide can still be undone.
  const status = pending && load && pending.loadId === load.id ? pending.showAs : load?.status
  const loadId = load?.id ?? null

  // Distance and time to the next stop come from a real road route (API →
  // Google Directions); refreshed when the stop or the truck's fix changes.
  useEffect(() => {
    if (!loadId) { setNextStop(null); return }
    let cancelled = false
    getNextStop(location?.lat, location?.lng).then((ns) => { if (!cancelled) setNextStop(ns) })
    return () => { cancelled = true }
  }, [loadId, load?.status, location?.lat, location?.lng])

  const fetchDocs = useCallback(async () => {
    if (!loadId) { setDocs([]); return }
    setDocs(await getLoadDocuments(loadId))
  }, [loadId])
  useEffect(() => { fetchDocs() }, [fetchDocs])

  // Frame the route once per stop, not on every GPS tick: a driver looking
  // ahead must not be snapped back.
  const route = nextStop?.load_id === loadId ? nextStop?.route ?? null : null
  const framed = useRef<string | null>(null)
  useEffect(() => {
    if (!route || !nextStop?.stop) return
    const key = `${loadId}:${nextStop.stop}`
    if (framed.current === key) return
    framed.current = key
    mapRef.current?.fitToCoordinates(
      route.points.map(([latitude, longitude]) => ({ latitude, longitude })),
      { edgePadding: { top: insets.top + 80, right: 48, bottom: 260, left: 48 }, animated: true },
    )
  }, [route, nextStop?.stop, loadId])

  // The sheet's snaps change with the state, so return to the peek (or the
  // idle half) when a load arrives or goes.
  useEffect(() => { sheetRef.current?.snapToIndex(0) }, [!!load])

  function onSlide() {
    if (!load || !status) return
    const action = STATUS_ACTION[status]
    if (!action) return
    const p: Pending = { loadId: load.id, driverStatus: action.driverStatus, showAs: SHOW_AS[action.driverStatus] ?? status }
    p.dismiss = toast.action(
      t('home.statusSending', '{{status}} · sending in {{s}} s', { status: STATUS_META[p.showAs]?.label ?? action.label, s: UNDO_MS / 1000 }),
      { label: t('home.undo', 'Undo'), durationMs: UNDO_MS, onPress: () => { undo(p); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light) } },
    )
    schedule(p)
  }

  /** Photograph a BOL or POD straight from Home. Success only after it lands. */
  async function capture(docType: DriverDocType) {
    if (!loadId) return
    const { status: perm } = await ImagePicker.requestCameraPermissionsAsync()
    if (perm !== 'granted') {
      toast.info(t('loadDetail.cameraRequired', 'Camera access is needed to photograph documents.'))
      return
    }
    const result = await ImagePicker.launchCameraAsync({ quality: 0.8 })
    if (result.canceled || !result.assets[0]) return
    setUploading(docType)
    try {
      await uploadLoadDocument(loadId, result.assets[0].uri, docType, result.assets[0].mimeType || 'image/jpeg')
      toast.success(docType === 'pod' ? t('home.podSaved', 'Proof of delivery saved') : t('loadDetail.documentSaved', 'Document filed'))
      await fetchDocs()   // prove it landed rather than claiming it did
    } catch {
      toast.error(t('loadDetail.documentFailed', 'Upload failed. Tap to try again.'))
    } finally {
      setUploading(null)
    }
  }

  async function toggleDuty() {
    if (dutyBusy) return
    const next = !driverOnline
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)
    setDutyBusy(true)
    setDriverOnline(next)          // optimistic
    try {
      await setDutyStatus(next ? 'available' : 'off_duty')
    } catch (e) {
      // Revert rather than leave the driver believing dispatch knows.
      setDriverOnline(!next)
      const kind = failureKind(e)
      // Signed out is handled by the sign-in screen; say the other two plainly.
      if (kind === 'offline') toast.error(t('home.dutyFailed', 'Could not reach dispatch. Status unchanged.'))
      else if (kind === 'server') toast.error(`${t('home.dutyServerError', 'Dispatch could not save your status. Try again in a minute.')} (${failureCode(e)})`)
    } finally {
      setDutyBusy(false)
    }
  }

  const action = status ? STATUS_ACTION[status] : null
  const hasDoc = (type: DriverDocType) => docs.some((d) => d.doc_type === type)
  const stopKind = status === 'dispatched' || status === 'at_pickup' ? 'pickup' : 'delivery'
  const stopAddress = load ? (stopKind === 'pickup' ? load.pickup_location : load.delivery_location) : null
  const stopTime = load ? (stopKind === 'pickup' ? load.pickup_time : load.delivery_time) : null
  const atStop = status === 'at_pickup' || status === 'at_delivery'
  // The hours strip floats over the map only with a real ELD reading.
  const showStrip = !!hos && hos.source === 'eld' && hos.drive_remaining_min !== null
  const step = status ? getPipelineIndex(status) : -1
  const delivered = status === 'delivered'

  // Driving mode: while the truck moves, the sheet locks to a peek with the
  // next stop, the ETA and one big Call dispatch — nothing to read or tap at
  // speed. It opens back to where the driver had it when the truck stops.
  const driving = useDrivingMode(!!load && !delivered)
  const sheetIndex = useRef(0)
  useEffect(() => {
    sheetRef.current?.snapToIndex(driving ? 0 : sheetIndex.current)
  }, [driving])

  // "Pickup by 8:00 AM · 42 mi · 51 min" — each part only when it is real.
  const etaParts = [
    atStop
      ? t(stopKind === 'pickup' ? 'home.atPickupNow' : 'home.atDeliveryNow', stopKind === 'pickup' ? 'You are at the pickup' : 'You are at the delivery')
      : stopTime
        ? t(stopKind === 'pickup' ? 'home.pickupBy' : 'home.deliverBy', stopKind === 'pickup' ? 'Pickup by {{time}}' : 'Deliver by {{time}}', { time: appointmentTime(stopTime) })
        : t(stopKind === 'pickup' ? 'home.nextPickup' : 'home.nextDelivery', stopKind === 'pickup' ? 'Next: pickup' : 'Next: delivery'),
    !atStop && route && nextStop?.stop === stopKind ? milesText(route.distance_miles) : null,
    !atStop && route && nextStop?.stop === stopKind ? durationText(route.duration_min) : null,
  ].filter(Boolean)

  const [peekH, setPeekH] = useState(0)
  // The offline notice sits above the peek, so its height is added; without
  // it the notice pushes the next step out of the resting sheet.
  const [noticeH, setNoticeH] = useState(0)
  // With no load on screen the peek itself says dispatch is out of reach.
  const showOffline = offline && !loading && !!load
  const peek = peekH ? Math.round(peekH + (showOffline ? noticeH : 0) + HANDLE_H + 12) : PEEK_FALLBACK
  const snapPoints = useMemo(() => (load ? [peek, '55%', '92%'] : [peek, '60%']), [!!load, peek])
  const measurePeek = (e: LayoutChangeEvent) => setPeekH(e.nativeEvent.layout.height)

  function stopRow(kind: 'pickup' | 'delivery') {
    if (!load) return null
    const address = kind === 'pickup' ? load.pickup_location : load.delivery_location
    const time = kind === 'pickup' ? load.pickup_time : load.delivery_time
    const done = kind === 'pickup' && !['dispatched', 'at_pickup'].includes(status ?? '')
    return (
      <ListRow
        leading={<View style={[s.stopDot, { backgroundColor: kind === 'pickup' ? colors.success : colors.warning }, done && s.stopDone]} />}
        title={cityLine(address)}
        subtitle={[
          kind === 'pickup' ? t('home.pickupLabel', 'Pickup') : t('home.deliveryLabel', 'Delivery'),
          time ? appointmentTime(time) : null,
        ].filter(Boolean).join(' · ')}
        trailing={address ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={kind === 'pickup' ? t('home.navigateToPickup') : t('home.navigateToDelivery')}
            onPress={() => navigateTo(address)}
            style={({ pressed }) => [s.roundBtn, pressed && { opacity: 0.75 }]}
          >
            <Navigation size={20} color={colors.accent} />
          </Pressable>
        ) : undefined}
      >
        {/* The full street address, when the title had to shorten it. */}
        {address && address !== cityLine(address) ? <Text style={s.address} numberOfLines={2}>{address}</Text> : null}
      </ListRow>
    )
  }

  function docChip(type: DriverDocType, label: string) {
    const on = hasDoc(type)
    const busy = uploading === type
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={on ? t('home.docOnFile', '{{doc}} on file', { doc: label }) : t('home.docAdd', 'Photograph the {{doc}}', { doc: label })}
        disabled={busy}
        onPress={() => capture(type)}
        style={({ pressed }) => [s.docChip, on && s.docChipOn, pressed && { opacity: 0.75 }]}
      >
        {on ? <CheckCircle2 size={18} color={colors.success} /> : busy ? <Camera size={18} color={colors.textMuted} /> : <Plus size={18} color={colors.accent} />}
        <Text style={[s.docChipText, on && { color: colors.success }]}>{busy ? t('loadDetail.uploading', 'Uploading…') : label}</Text>
      </Pressable>
    )
  }

  return (
    <View style={s.root}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        mapType={mapType}
        initialRegion={{ latitude: location?.lat ?? 38.9, longitude: location?.lng ?? -77.0, latitudeDelta: 0.04, longitudeDelta: 0.04 }}
        // Not bound to `region`: snapping back on every GPS tick made it
        // impossible to look ahead. Recentring is the driver's choice.
        showsUserLocation showsMyLocationButton={false} userInterfaceStyle="dark"
        customMapStyle={Platform.OS === 'android' ? DARK_MAP_STYLE : undefined}
      >
        {/* The route to the next stop only — the trip after it is one tap down. */}
        {route ? (
          <>
            <Polyline
              coordinates={route.points.map(([latitude, longitude]) => ({ latitude, longitude }))}
              strokeColor={colors.accent}
              strokeWidth={5}
            />
            <Marker coordinate={{ latitude: route.dest[0], longitude: route.dest[1] }} pinColor={stopKind === 'pickup' ? colors.success : colors.warning} />
          </>
        ) : null}
      </MapView>

      <View style={[s.topBar, { top: insets.top + 8 }]}>
        {showStrip ? <HosStrip hos={hos} /> : null}
        <View style={s.badges}>
        {gpsOff && !location ? (
          <Pressable
            accessibilityRole="button"
            accessibilityHint={t('home.locationOffHint', 'Opens settings to turn on location')}
            onPress={() => Linking.openSettings()}
            style={({ pressed }) => [s.badge, pressed && { opacity: 0.75 }]}
          >
            <View style={[s.dot, { backgroundColor: colors.error }]} />
            <Text style={s.badgeText}>{t('home.locationOff', 'Location off')}</Text>
          </Pressable>
        ) : (
          <View style={s.badge}>
            <View style={[s.dot, { backgroundColor: location ? colors.success : colors.warning }]} />
            <Text style={s.badgeText}>{location ? t('home.gpsActive') : t('home.locating')}</Text>
          </View>
        )}
        <View style={s.badge}>
          <View style={[s.dot, { backgroundColor: load ? colors.accent : driverOnline ? colors.success : colors.textMuted }]} />
          <Text style={s.badgeText}>{load ? t('home.onLoad') : driverOnline ? t('home.online') : t('home.offline')}</Text>
        </View>
        </View>
      </View>

      <View style={[s.mapControls, { top: insets.top + (showStrip ? 122 : 64) }]}>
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
          <LocateFixed size={20} color={location ? colors.textPrimary : colors.textMuted} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('home.mapType', 'Switch between map and satellite')}
          onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); setMapType((prev) => (prev === 'standard' ? 'hybrid' : 'standard')) }}
          style={({ pressed }) => [s.mapBtn, pressed && { opacity: 0.7 }]}
        >
          <Layers size={20} color={mapType === 'hybrid' ? colors.accent : colors.textPrimary} />
        </Pressable>
      </View>

      <BottomSheet
        ref={sheetRef}
        index={0}
        snapPoints={snapPoints}
        enableDynamicSizing={false}
        handleIndicatorStyle={s.sheetHandle}
        backgroundStyle={s.sheetBackground}
        animateOnMount={false}
        // Keeps the top snap point clear of the status bar and Dynamic Island.
        topInset={insets.top}
        onChange={(i) => { if (!driving && i >= 0) sheetIndex.current = i }}
        enableHandlePanningGesture={!driving}
        enableContentPanningGesture={!driving}
      >
        <BottomSheetScrollView
          style={s.sheetScroll}
          contentContainerStyle={{ paddingBottom: insets.bottom + 108 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await fetchLoad(); await fetchDocs(); setRefreshing(false) }} tintColor={colors.accent} />}
        >
          {showOffline ? (
            <View onLayout={(e) => setNoticeH(e.nativeEvent.layout.height)}>
              <Notice>
                {lastSynced
                  ? t('home.offlineSynced', 'Offline — last synced {{mins}}m ago', { mins: Math.max(1, Math.round((Date.now() - lastSynced) / 60000)) })
                  : t('home.offlineNoData', 'Offline — cannot reach dispatch')}
              </Notice>
            </View>
          ) : null}

          {loading ? (
            /* Never show "no load" before the first answer: it would tell a
               driver with a live load that they have none. */
            <View style={{ gap: 12, paddingTop: 4 }}>
              <View style={[s.skeleton, { height: 28, width: '60%' }]} />
              <View style={[s.skeleton, { height: 20, width: '80%' }]} />
              <View style={[s.skeleton, { height: touch.cab }]} />
            </View>
          ) : load ? (
            <>
              {/* ── Peek: the one next step ─────────────────────────── */}
              {driving ? (
                <View style={s.peek} onLayout={measurePeek}>
                  <Eyebrow style={{ color: colors.info }}>
                    {[t('home.driving', 'Driving'), stopKind === 'pickup' ? t('home.toPickup', 'To pickup') : t('home.toDelivery', 'To delivery')].join(' · ')}
                  </Eyebrow>
                  <Text style={s.stopTitle} numberOfLines={1}>{cityLine(stopAddress)}</Text>
                  <Text style={s.eta} numberOfLines={2}>{etaParts.join(' · ')}</Text>
                  {dispatchPhone ? (
                    <Button size="lg" icon={Phone} label={t('home.callDispatch', 'Call dispatch')} onPress={() => callNumber(dispatchPhone)} style={{ marginTop: 14 }} />
                  ) : null}
                  <Text style={s.drivingNote}>{t('home.drivingNote', 'The full screen comes back when you stop.')}</Text>
                </View>
              ) : delivered ? (
                <View style={s.peek} onLayout={measurePeek}>
                  <Eyebrow>{load.load_number || t('home.activeLoad', 'Active Load')}</Eyebrow>
                  <View style={s.deliveredRow}>
                    <CheckCircle2 size={24} color={colors.success} />
                    <Text style={s.stopTitle}>{t('home.deliveryDone', 'Delivery complete')}</Text>
                  </View>
                  <Text style={s.etaMuted}>{t('home.deliveryDoneSub', 'Dispatch will close the load and send your next one.')}</Text>
                </View>
              ) : (
                <View style={s.peek} onLayout={measurePeek}>
                  <Eyebrow>
                    {[load.load_number, atStop
                      ? (stopKind === 'pickup' ? t('status.at_pickup') : t('status.at_delivery'))
                      : (stopKind === 'pickup' ? t('home.toPickup', 'To pickup') : t('home.toDelivery', 'To delivery'))].filter(Boolean).join(' · ')}
                  </Eyebrow>
                  <Text style={s.stopTitle} numberOfLines={1}>{cityLine(stopAddress)}</Text>
                  <Text style={s.eta} numberOfLines={2}>{etaParts.join(' · ')}</Text>
                  {step >= 0 ? (
                    <View
                      style={s.prog}
                      accessible
                      accessibilityRole="progressbar"
                      accessibilityLabel={t('v5.drive.step', 'Step {{n}} of {{total}}: {{status}}', { n: step + 1, total: PIPELINE.length, status: STATUS_META[status ?? '']?.label ?? '' })}
                    >
                      {PIPELINE.map((st, i) => <View key={st} style={[s.progSeg, i <= step && s.progSegOn]} />)}
                    </View>
                  ) : null}
                  {/* No POD yet at the delivery: offer it before the slide, never block it. */}
                  {status === 'at_delivery' && !hasDoc('pod') ? (
                    <Button
                      variant="ghost"
                      icon={Camera}
                      label={uploading === 'pod' ? t('loadDetail.uploading', 'Uploading…') : t('home.takePod', 'Photograph the POD')}
                      loading={uploading === 'pod'}
                      onPress={() => capture('pod')}
                      style={{ marginTop: 12 }}
                    />
                  ) : null}
                  {action ? (
                    <SlideToConfirm
                      label={t('home.slideTo', 'Slide: {{action}}', { action: action.label.toLowerCase() })}
                      onConfirm={onSlide}
                      style={{ marginTop: 14 }}
                    />
                  ) : null}
                </View>
              )}

              {/* ── Half and full are hidden while driving ─────────── */}
              {driving ? null : (<>
                {/* ── Half: both stops, calls, hours, papers ──────────── */}
                <SectionLabel>{t('home.route', 'Route')}</SectionLabel>
                <Panel>
                  {stopRow('pickup')}
                  {stopRow('delivery')}
                </Panel>

                {/* One-thumb tiles: the calls a driver makes and the load's papers. */}
                <View style={s.tiles}>
                  {dispatchPhone ? (
                    <Pressable accessibilityRole="button" accessibilityLabel={t('home.callDispatch', 'Call dispatch')} onPress={() => callNumber(dispatchPhone)} style={({ pressed }) => [s.tile, pressed && { opacity: 0.75 }]}>
                      <Phone size={22} color={colors.textPrimary} />
                      <Text style={s.tileText} numberOfLines={2}>{t('home.callDispatch', 'Call dispatch')}</Text>
                    </Pressable>
                  ) : null}
                  {load.broker_phone ? (
                    <Pressable accessibilityRole="button" accessibilityLabel={t('home.callBroker', 'Call broker')} onPress={() => callNumber(load.broker_phone!)} style={({ pressed }) => [s.tile, pressed && { opacity: 0.75 }]}>
                      <Phone size={22} color={colors.textPrimary} />
                      <Text style={s.tileText} numberOfLines={2}>{t('home.callBroker', 'Call broker')}</Text>
                    </Pressable>
                  ) : null}
                  <Pressable accessibilityRole="button" accessibilityLabel={t('v5.drive.loadPapers', 'Load papers')} onPress={() => router.push(`/load/${load.id}`)} style={({ pressed }) => [s.tile, pressed && { opacity: 0.75 }]}>
                    <FileText size={22} color={colors.textPrimary} />
                    <Text style={s.tileText} numberOfLines={2}>{t('v5.drive.loadPapers', 'Load papers')}</Text>
                  </Pressable>
                </View>

                <SectionLabel>{t('hos.title', 'Hours of Service')}</SectionLabel>
                <HosLine hos={hos} />

                <SectionLabel action={t('home.allDocuments', 'All documents')} onAction={() => router.push(`/load/${load.id}`)}>
                  {t('loadDetail.documents', 'Documents')}
                </SectionLabel>
                <View style={s.docs}>
                  {docChip('bol', t('home.bol', 'BOL'))}
                  {docChip('pod', t('home.pod', 'POD'))}
                </View>

                {/* ── Full: the whole load ────────────────────────────── */}
                <HosClocks hos={hos} />
                <LoadFacts load={load} />
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push(`/load/${load.id}`)}
                  style={({ pressed }) => [s.openLoad, pressed && { opacity: 0.75 }]}
                >
                  <Text style={s.openLoadText}>{t('home.viewLoadDetails', 'View load details')}</Text>
                  <ChevronRight size={18} color={colors.accent} />
                </Pressable>
              </>)}
            </>
          ) : (
            /* No load: say so plainly, with the one thing the driver can do.
               If dispatch could not be reached, we don't know that there is no
               load, so say that instead. */
            <View>
              {offline ? (
              <View style={s.peek} onLayout={measurePeek}>
                <Eyebrow>{t('home.offline')}</Eyebrow>
                <Text style={s.stopTitle}>{t('home.cantCheckLoad', "Can't check for a load")}</Text>
                <Text style={s.etaMuted}>{t('home.cantCheckLoadBody', 'Dispatch is out of reach. Your load shows here as soon as you have signal.')}</Text>
                <Button
                  size="lg"
                  variant="primary"
                  label={t('common.retry', 'Try again')}
                  loading={refreshing}
                  onPress={async () => { setRefreshing(true); await fetchLoad(); setRefreshing(false) }}
                  style={{ marginTop: 16 }}
                />
              </View>
              ) : (
              <View style={s.peek} onLayout={measurePeek}>
                <Eyebrow>{driverOnline ? t('home.online') : t('home.offline')}</Eyebrow>
                <Text style={s.stopTitle}>{t('home.noLoad', 'No load right now')}</Text>
                <Text style={s.etaMuted}>
                  {driverOnline ? t('home.dispatchWillText', 'Dispatch will text you when a load is assigned.') : t('home.goOnlineToReceive')}
                </Text>
                <Button
                  size="lg"
                  variant={driverOnline ? 'secondary' : 'primary'}
                  icon={Power}
                  label={driverOnline ? t('home.goOffline') : t('home.goOnline')}
                  loading={dutyBusy}
                  onPress={toggleDuty}
                  style={{ marginTop: 16 }}
                />
              </View>
              )}
              <SectionLabel>{t('hos.title', 'Hours of Service')}</SectionLabel>
              <HosLine hos={hos} />
            </View>
          )}
        </BottomSheetScrollView>
      </BottomSheet>
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  // No zIndex on the floating map parts: the sheet is drawn after them, so a
  // raised sheet covers them instead of the buttons sitting on its content.
  topBar: { position: 'absolute', left: 12, right: 12, gap: 8 },
  badges: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.tabSurface, paddingHorizontal: 14, minHeight: touch.min - 4, borderRadius: 999, borderWidth: 0.5, borderColor: colors.border },
  dot: { width: 8, height: 8, borderRadius: 4 },
  badgeText: { fontSize: textSize.secondary, color: colors.textBody, fontWeight: '500' },
  mapControls: { position: 'absolute', right: 16, gap: 10 },
  mapBtn: { width: touch.action, height: touch.action, borderRadius: touch.action / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.tabSurface, borderWidth: 0.5, borderColor: colors.border },
  sheetBackground: { backgroundColor: colors.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 0.5, borderColor: colors.border },
  sheetHandle: { backgroundColor: colors.textTertiary, width: 40, height: 4, borderRadius: 2 },
  sheetScroll: { paddingHorizontal: 20, paddingTop: 2 },
  skeleton: { backgroundColor: colors.panel, borderRadius: 14 },

  peek: { gap: 4 },
  stopTitle: { fontSize: textSize.stopTitle, lineHeight: leading.stopTitle, fontWeight: '600', color: colors.textPrimary, marginTop: 2 },
  eta: { fontSize: textSize.eta, lineHeight: leading.body, fontWeight: '600', color: colors.textBody, fontVariant: ['lining-nums'] },
  etaMuted: { fontSize: textSize.body, lineHeight: leading.body, color: colors.textMuted },
  deliveredRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },

  stopDot: { width: 12, height: 12, borderRadius: 6, marginHorizontal: 4 },
  stopDone: { opacity: 0.4 },
  drivingNote: { fontSize: textSize.secondary, lineHeight: leading.secondary, color: colors.textMuted, marginTop: 10, textAlign: 'center' },
  address: { fontSize: textSize.secondary, lineHeight: leading.secondary, color: colors.textMuted },
  roundBtn: { width: touch.action, height: touch.action, borderRadius: touch.action / 2, borderWidth: 0.5, borderColor: colors.accentLine, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' },
  tiles: { flexDirection: 'row', gap: 8, marginTop: 10 },
  tile: { flex: 1, minHeight: 68, borderRadius: 18, borderWidth: 0.5, borderColor: colors.border, backgroundColor: colors.panel, alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 6 },
  tileText: { fontSize: textSize.secondary, fontWeight: '600', color: colors.textSecondary, textAlign: 'center' },
  prog: { flexDirection: 'row', gap: 4, marginTop: 10 },
  progSeg: { flex: 1, height: 6, borderRadius: 3, backgroundColor: colors.border },
  progSegOn: { backgroundColor: colors.accent },

  docs: { flexDirection: 'row', gap: 8 },
  docChip: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: touch.action, borderRadius: 12, borderWidth: 0.5, borderColor: colors.accentLine, backgroundColor: colors.accentSoft },
  docChipOn: { borderColor: 'rgba(95,207,155,0.35)', backgroundColor: colors.successSoft },
  docChipText: { fontSize: textSize.body, fontWeight: '600', color: colors.accent },

  openLoad: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: touch.action, marginTop: 16 },
  openLoadText: { fontSize: textSize.body, fontWeight: '600', color: colors.accent },
})
