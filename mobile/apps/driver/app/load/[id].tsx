import { textSize, leading, colors, fonts, touch } from '../../lib/theme';
import { Screen, BackBar, Eyebrow, SectionLabel, Panel, ListRow, IconTile, Button, EmptyState, GUTTER } from '../../components/ui';
import StatusBadge from '../../components/StatusBadge';
import LoadFacts from '../../components/LoadFacts';
import { money, dateLocale } from '../../lib/format';
import { useEffect, useState } from 'react'
import { View, StyleSheet, ScrollView, Pressable, Alert, RefreshControl, Linking, Platform } from 'react-native';
import Text from '../../components/AppText';
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { useTranslation } from 'react-i18next'
import { Phone, Mail, FileText, Navigation, CheckCircle2, Camera, Package, Check, ExternalLink } from 'lucide-react-native'
import * as ImagePicker from 'expo-image-picker'
import { toast, Toaster } from '@/components/Toast'
import {
  getLoadById, updateLoadStatus, navigateTo, callNumber, sendEmail,
  getLoadDocuments, uploadLoadDocument,
  type DriverLoad, type LoadDocument, type DriverDocType,
} from '@/lib/api'
import { STATUS_META, STATUS_ACTION, PIPELINE, getPipelineIndex, isActiveStatus } from '@/lib/loadStatus'
import { cityLine } from '@/lib/stops'
import { ListSkeleton, ErrorRetry, StaleNotice, perMile, groupBy, dayLabel, toTime, reachable } from '@/components/ListKit'

export default function LoadDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { t } = useTranslation()
  const [load, setLoad] = useState<DriverLoad | null>(null)
  const [updating, setUpdating] = useState(false)
  const [loading, setLoading] = useState(true)
  const [offline, setOffline] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  const [docs, setDocs] = useState<LoadDocument[]>([])
  const [docsLoading, setDocsLoading] = useState(true)
  const [uploadingDoc, setUploadingDoc] = useState(false)

  async function fetchDocs() {
    if (!id) return
    setDocsLoading(true)
    try {
      setDocs(await getLoadDocuments(id))
    } finally {
      setDocsLoading(false)
    }
  }

  useEffect(() => { fetchDocs() }, [id])

  /**
   * File a document against this load.
   *
   * Two prompts rather than one screen: what it is, then where the image comes
   * from. A driver holding paper at a dock wants the camera; a driver who was
   * emailed a rate confirmation wants the library. The previous flow offered
   * only the camera and only for a POD.
   */
  async function uploadFrom(source: 'camera' | 'library', docType: DriverDocType) {
    let result
    if (source === 'camera') {
      const { status } = await ImagePicker.requestCameraPermissionsAsync()
      if (status !== 'granted') {
        toast.info(t('loadDetail.cameraRequired', 'Camera access is needed to photograph documents.'))
        return
      }
      result = await ImagePicker.launchCameraAsync({ quality: 0.8 })
    } else {
      result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 })
    }
    if (result.canceled || !result.assets[0]) return

    const asset = result.assets[0]
    setUploadingDoc(true)
    try {
      await uploadLoadDocument(id!, asset.uri, docType, asset.mimeType || 'image/jpeg')
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      toast.success(t('loadDetail.documentSaved', 'Document filed'))
      await fetchDocs()   // prove it landed rather than claiming it did
    } catch {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      toast.error(t('loadDetail.documentFailed', 'Upload failed. Tap to try again.'))
    } finally {
      setUploadingDoc(false)
    }
  }

  function promptForDocument() {
    const types: { key: DriverDocType; label: string }[] = [
      { key: 'pod', label: t('docType.pod', 'Proof of Delivery') },
      { key: 'bol', label: t('docType.bol', 'Bill of Lading') },
      { key: 'lumper', label: t('docType.lumper', 'Lumper Receipt') },
      { key: 'scale', label: t('docType.scale', 'Scale Ticket') },
      { key: 'other', label: t('docType.other', 'Other') },
    ]
    Alert.alert(
      t('loadDetail.addDocument', 'Add document'),
      t('loadDetail.whichDocument', 'What are you filing?'),
      [
        ...types.map(ty => ({
          text: ty.label,
          onPress: () => Alert.alert(
            ty.label,
            t('loadDetail.chooseSource', 'Take a photo or choose an existing one'),
            [
              { text: t('loadDetail.takePhoto', 'Take Photo'), onPress: () => uploadFrom('camera', ty.key) },
              { text: t('loadDetail.chooseExisting', 'Choose Existing'), onPress: () => uploadFrom('library', ty.key) },
              { text: t('common.cancel', 'Cancel'), style: 'cancel' as const },
            ],
          ),
        })),
        { text: t('common.cancel', 'Cancel'), style: 'cancel' as const },
      ],
    )
  }


  async function fetchLoad() {
    setLoading(true)
    try {
      // getLoadById answers null both for "no such load" and for no signal;
      // the probe tells the two apart so the screen can offer Try again.
      const [data, ok] = await Promise.all([getLoadById(id || ''), reachable()])
      if (data || ok) setLoad(data)
      setOffline(!data && !ok)
    } catch {}
    setLoading(false)
  }

  async function onRefresh() {
    setRefreshing(true)
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    await Promise.all([fetchLoad(), fetchDocs()])
    setRefreshing(false)
  }

  useEffect(() => { fetchLoad() }, [id])

  async function handleStatusUpdate() {
    if (!load) return
    const action = STATUS_ACTION[load.status]
    if (!action) return
    Alert.alert(action.label, t('home.confirmStatus', 'Mark this load as {{status}}?', { status: action.label }), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('common.confirm'), style: 'default', onPress: async () => {
        setUpdating(true)
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)
        try {
          await updateLoadStatus(action.driverStatus)
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
          await fetchLoad()
        } catch {
          // Said out loud, as on Home: a silent failure leaves the driver
          // thinking dispatch saw the change.
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
          toast.error(t('loadDetail.statusFailed', 'Could not reach dispatch. Try again when you have signal.'))
        }
        setUpdating(false)
      }},
    ])
  }

  // On iOS this screen opens as a page sheet that already starts below the
  // status bar, so the safe-area top would leave a second gap there.
  const topPad = Platform.OS === 'ios' ? 16 : insets.top + 8
  const isActive = load ? isActiveStatus(load.status) : false
  const isDelivered = load?.status === 'delivered'

  if (!load) {
    return (
      <Screen>
        <View style={{ paddingTop: topPad, paddingHorizontal: GUTTER }}>
          <BackBar label={t('loads.load', 'Load')} />
          {loading ? (
            <View style={{ marginTop: 18, gap: 14 }}>
              <View style={s.sk} />
              <ListSkeleton count={2} />
              <ListSkeleton count={3} />
            </View>
          ) : offline ? (
            <Panel><ErrorRetry onRetry={fetchLoad} title={t('v5.load.errorTitle', 'Could not open this load')} /></Panel>
          ) : (
            <EmptyState
              icon={Package}
              title={t('loadDetail.loadNotFound')}
              body={t('v5.load.notFoundBody', 'It may have been removed or given to another driver.')}
              action={<Button label={t('v5.load.toLoads', 'Back to Loads')} variant="ghost" onPress={() => router.replace('/(tabs)/loads' as never)} style={{ marginTop: 10, paddingHorizontal: 22 }} />}
            />
          )}
        </View>
      </Screen>
    )
  }

  const meta = STATUS_META[load.status] || { label: load.status, color: colors.textSecondary, description: '' }
  const action = STATUS_ACTION[load.status]
  const pIdx = getPipelineIndex(load.status)
  const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString(dateLocale(), { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : null)
  const rpm = perMile(load.rate, load.miles)
  const lane = `${load.pickup_location ? cityLine(load.pickup_location) : t('loads.pickupTbd', 'Pickup TBD')}  →  ${load.delivery_location ? cityLine(load.delivery_location) : t('loads.deliveryTbd', 'Delivery TBD')}`
  // Stop state from the pipeline: the pickup is done once loaded; the delivery once delivered.
  const pickupDone = pIdx >= getPipelineIndex('picked_up') || isDelivered
  const pickupNow = load.status === 'dispatched' || load.status === 'at_pickup'
  const deliveryNow = !isDelivered && pickupDone
  const docTypeLabel = (k?: string) => t(`docType.${k || 'other'}`, k ? k.charAt(0).toUpperCase() + k.slice(1) : 'Other')
  const docGroups = groupBy(docs, (d) => d.doc_type || 'other', (d) => docTypeLabel(d.doc_type))

  function stopRow(kind: 'pickup' | 'delivery', n: number, done: boolean, now: boolean) {
    if (!load) return null
    const address = kind === 'pickup' ? load.pickup_location : load.delivery_location
    const time = kind === 'pickup' ? load.pickup_time : load.delivery_time
    return (
      <ListRow
        leading={(
          <View style={[s.stopN, done && s.stopNDone, now && s.stopNNow]}>
            {done ? <Check size={16} color={colors.success} /> : <Text style={[s.stopNText, now && { color: colors.warning }]}>{n}</Text>}
          </View>
        )}
        title={address ? cityLine(address) : kind === 'pickup' ? t('loads.pickupTbd', 'Pickup TBD') : t('loads.deliveryTbd', 'Delivery TBD')}
        subtitle={[kind === 'pickup' ? t('loadDetail.pickup') : t('loadDetail.delivery'), fmt(time), done ? t('v5.load.done', 'Done') : now ? t('v5.load.now', 'Now') : null].filter(Boolean).join(' · ')}
        trailing={isActive && address ? (
          <Pressable accessibilityRole="button" accessibilityLabel={kind === 'pickup' ? t('loadDetail.navigateToPickup') : t('loadDetail.navigateToDelivery')} onPress={() => navigateTo(address)} style={s.nav} hitSlop={6}>
            <Navigation size={17} color={colors.accent} />
          </Pressable>
        ) : undefined}
      >
        {address && address !== cityLine(address) ? <Text style={s.address} numberOfLines={2}>{address}</Text> : null}
      </ListRow>
    )
  }

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ paddingTop: topPad, paddingHorizontal: GUTTER, paddingBottom: insets.bottom + 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
      >
        <BackBar label={load.load_number ? `#${load.load_number}` : t('loads.load', 'Load')} right={<StatusBadge status={load.status} />} />
        {offline ? <StaleNotice onRetry={fetchLoad} /> : null}

        <View style={s.hero}>
          <Eyebrow>{isDelivered ? t('loadDetail.earned') : t('loadDetail.rate')}</Eyebrow>
          <Text style={s.rate} numberOfLines={1} adjustsFontSizeToFit>{load.rate != null ? money(load.rate) : '—'}</Text>
          <Text style={s.lane} numberOfLines={2}>{lane}</Text>
          {[load.miles ? `${load.miles.toLocaleString('en-US')} mi` : null, rpm].filter(Boolean).length ? (
            <Text style={s.laneSub}>{[load.miles ? `${load.miles.toLocaleString('en-US')} mi` : null, rpm].filter(Boolean).join(' · ')}</Text>
          ) : null}
        </View>

        {isDelivered ? (
          <View style={s.delivered}>
            <CheckCircle2 size={20} color={colors.success} />
            <Text style={s.deliveredText}>{t('loadDetail.completedSuccessfully')}</Text>
          </View>
        ) : pIdx >= 0 ? (
          <View style={s.progress}>
            <View style={s.track}>{PIPELINE.map((st, i) => <View key={st} style={[s.seg, i <= pIdx && s.segOn]} />)}</View>
            <Text style={[s.progressText, { color: meta.color }]}>{meta.description}</Text>
          </View>
        ) : null}

        <SectionLabel>{t('loadDetail.route')}</SectionLabel>
        <Panel>
          {stopRow('pickup', 1, pickupDone, pickupNow)}
          {stopRow('delivery', 2, isDelivered, deliveryNow)}
        </Panel>

        {/* Documents can be filed any time, including after delivery: the POD
            is what the carrier bills against. */}
        <SectionLabel>{docs.length ? `${t('loadDetail.documents', 'Documents')} · ${docs.length}` : t('loadDetail.documents', 'Documents')}</SectionLabel>
        {docsLoading && docs.length === 0 ? (
          <ListSkeleton count={2} />
        ) : docs.length === 0 ? (
          <Panel><Text style={[s.note, { color: colors.textMuted }]}>{t('loadDetail.noDocuments', 'Nothing filed yet. Add the BOL, POD, lumper receipt or scale ticket.')}</Text></Panel>
        ) : (
          <Panel>
            {docGroups.flatMap((g) => g.items.map((d, i) => (
              <ListRow
                key={d.id}
                leading={<IconTile icon={FileText} tone={colors.success} />}
                title={g.items.length > 1 ? `${g.label} ${i + 1}` : g.label}
                subtitle={[d.created_at ? dayLabel(toTime(d.created_at)) : null, d.created_at ? new Date(d.created_at).toLocaleTimeString(dateLocale(), { hour: 'numeric', minute: '2-digit' }) : null].filter(Boolean).join(' · ') || undefined}
                trailing={d.url ? <ExternalLink size={16} color={colors.textMuted} /> : <CheckCircle2 size={16} color={colors.success} />}
                accessibilityLabel={t('v5.load.openDoc', 'Open {{doc}}', { doc: g.label })}
                onPress={d.url ? () => { Haptics.selectionAsync(); Linking.openURL(d.url) } : undefined}
              />
            )))}
          </Panel>
        )}
        <Button
          variant="ghost"
          icon={Camera}
          label={uploadingDoc ? t('loadDetail.uploading', 'Uploading…') : t('loadDetail.addDocument', 'Add document')}
          loading={uploadingDoc}
          onPress={promptForDocument}
          style={[s.big, { marginTop: 10 }]}
        />

        <LoadFacts load={load} />
        {isActive && (load.broker_phone || load.broker_email) ? (
          <View style={s.two}>
            {load.broker_phone ? <Button label={t('loadDetail.call')} variant="secondary" icon={Phone} style={[s.big, { flex: 1 }]} onPress={() => callNumber(load.broker_phone!)} /> : null}
            {load.broker_email ? <Button label={t('loadDetail.email')} variant="secondary" icon={Mail} style={[s.big, { flex: 1 }]} onPress={() => sendEmail(load.broker_email!, `Re: Load ${load.load_number || ''}`)} /> : null}
          </View>
        ) : null}

        {isActive && action && load.status !== 'delivered' ? (
          <Button size="lg" label={action.label} loading={updating} onPress={handleStatusUpdate} style={[s.big, { marginTop: 24 }]} />
        ) : null}
      </ScrollView>
      {/* This screen opens as a modal over the root toast host, so it carries its own. */}
      <Toaster top={topPad} />
    </Screen>
  )
}

const s = StyleSheet.create({
  hero: { gap: 6, marginTop: 10, marginBottom: 18 },
  rate: { fontFamily: fonts.display, fontSize: 48, lineHeight: 52, color: colors.textPrimary, fontVariant: ['lining-nums'] },
  lane: { fontSize: textSize.button, color: colors.textPrimary, fontWeight: '600', lineHeight: leading.button },
  laneSub: { fontSize: textSize.secondary, color: colors.textMuted, fontVariant: ['lining-nums'] },
  sk: { height: 120, borderRadius: 16, backgroundColor: colors.panel },
  stopN: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card },
  stopNDone: { backgroundColor: colors.successSoft },
  stopNNow: { backgroundColor: colors.warningSoft, borderWidth: 1, borderColor: colors.warning },
  stopNText: { fontFamily: fonts.mono, fontSize: textSize.min, color: colors.textSecondary },
  address: { fontSize: textSize.secondary, lineHeight: leading.secondary, color: colors.textMuted },
  delivered: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.successSoft, borderRadius: 14, padding: 16 },
  deliveredText: { flex: 1, fontSize: textSize.body, fontWeight: '500', color: colors.success },
  progress: { gap: 8 },
  track: { flexDirection: 'row', gap: 4 },
  seg: { flex: 1, height: 5, borderRadius: 3, backgroundColor: colors.border },
  segOn: { backgroundColor: colors.accent },
  progressText: { fontSize: textSize.secondary, fontWeight: '500' },
  nav: { width: touch.action, height: touch.action, borderRadius: touch.action / 2, borderWidth: 0.5, borderColor: colors.accentLine, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' },
  note: { fontSize: textSize.body, color: colors.textBody, lineHeight: leading.body, padding: 16 },
  two: { flexDirection: 'row', gap: 8, marginTop: 10 },
  big: { minHeight: touch.cab, borderRadius: 16 },
})
