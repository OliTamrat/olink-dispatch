import { textSize, leading, colors, fonts } from '../../lib/theme';
import { Screen, BackBar, Eyebrow, SectionLabel, Panel, ListRow, InfoRow, IconTile, Button, Notice, EmptyState, GUTTER } from '../../components/ui';
import StatusBadge from '../../components/StatusBadge';
import { money, dateLocale } from '../../lib/format';
import { useEffect, useState } from 'react'
import { View, StyleSheet, ScrollView, Pressable, Alert, ActivityIndicator } from 'react-native';
import Text from '../../components/AppText';
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { useTranslation } from 'react-i18next'
import { Phone, Mail, FileText, Navigation, CheckCircle2, Camera, Package } from 'lucide-react-native'
import * as ImagePicker from 'expo-image-picker'
import { toast } from '@/components/Toast'
import {
  getLoadById, updateLoadStatus, navigateTo, callNumber, sendEmail,
  getLoadDocuments, uploadLoadDocument,
  type DriverLoad, type LoadDocument, type DriverDocType,
} from '@/lib/api'
import { STATUS_META, STATUS_ACTION, PIPELINE, getPipelineIndex, isActiveStatus } from '@/lib/loadStatus'

export default function LoadDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { t } = useTranslation()
  const [load, setLoad] = useState<DriverLoad | null>(null)
  const [updating, setUpdating] = useState(false)
  const [loading, setLoading] = useState(true)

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
      const data = await getLoadById(id || '')
      setLoad(data)
    } catch {}
    setLoading(false)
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
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
        }
        setUpdating(false)
      }},
    ])
  }

  const isActive = load ? isActiveStatus(load.status) : false
  const isDelivered = load?.status === 'delivered'

  if (!load) {
    return (
      <Screen>
        <View style={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER }}>
          <BackBar />
          {loading ? <ActivityIndicator color={colors.accent} style={{ marginTop: 80 }} /> : (
            <EmptyState icon={Package} title={t('loadDetail.loadNotFound')} />
          )}
        </View>
      </Screen>
    )
  }

  const meta = STATUS_META[load.status] || { label: load.status, color: colors.textSecondary, description: '' }
  const action = STATUS_ACTION[load.status]
  const pIdx = getPipelineIndex(load.status)
  const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString(dateLocale(), { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : null)

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: insets.bottom + 40 }}>
        <BackBar label={load.load_number || 'Load'} right={<StatusBadge status={load.status} />} />

        <View style={s.hero}>
          <Eyebrow>{isDelivered ? t('loadDetail.earned') : t('loadDetail.rate')}</Eyebrow>
          <Text style={s.rate}>{load.rate != null ? money(load.rate) : '—'}</Text>
          <Text style={s.lane} numberOfLines={2}>{load.pickup_location || 'TBD'}  →  {load.delivery_location || 'TBD'}</Text>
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
          <ListRow
            leading={<View style={[s.stop, { backgroundColor: colors.success }]} />}
            title={load.pickup_location || 'TBD'}
            subtitle={[t('loadDetail.pickup'), fmt(load.pickup_time)].filter(Boolean).join(' · ')}
            trailing={isActive && load.pickup_location ? (
              <Pressable accessibilityRole="button" accessibilityLabel={t('loadDetail.navigateToPickup')} onPress={() => navigateTo(load.pickup_location!)} style={s.nav} hitSlop={6}>
                <Navigation size={17} color={colors.accent} />
              </Pressable>
            ) : undefined}
          />
          <ListRow
            leading={<View style={[s.stop, { backgroundColor: colors.warning }]} />}
            title={load.delivery_location || 'TBD'}
            subtitle={[t('loadDetail.delivery'), fmt(load.delivery_time)].filter(Boolean).join(' · ')}
            trailing={isActive && load.delivery_location ? (
              <Pressable accessibilityRole="button" accessibilityLabel={t('loadDetail.navigateToDelivery')} onPress={() => navigateTo(load.delivery_location!)} style={s.nav} hitSlop={6}>
                <Navigation size={17} color={colors.accent} />
              </Pressable>
            ) : undefined}
          />
        </Panel>

        <SectionLabel>{t('loadDetail.loadDetails')}</SectionLabel>
        <Panel>
          {load.commodity ? <InfoRow label={t('loadDetail.commodity')} value={load.commodity} /> : null}
          {load.weight_lbs ? <InfoRow label={t('loadDetail.weight')} value={`${load.weight_lbs.toLocaleString('en-US')} lbs`} /> : null}
          {load.miles != null ? <InfoRow label={t('loadDetail.distance')} value={`${load.miles} mi`} /> : null}
          {load.rate != null ? <InfoRow label={t('loadDetail.rate')} value={money(load.rate)} /> : null}
          {load.rate != null && load.miles ? <InfoRow label={t('pay.perMile', 'per mile')} value={money(load.rate / load.miles, { cents: true })} /> : null}
        </Panel>

        {load.driver_instructions ? (
          <>
            <SectionLabel>{t('loadDetail.driverInstructions')}</SectionLabel>
            <Panel><Text style={s.note}>{load.driver_instructions}</Text></Panel>
          </>
        ) : null}

        {/* Documents can be filed any time, including after delivery: the POD
            is what the carrier bills against. */}
        <SectionLabel>{docsLoading ? `${t('loadDetail.documents', 'Documents')} · …` : t('loadDetail.documents', 'Documents')}</SectionLabel>
        <Panel>
          {docs.length === 0 && !docsLoading ? (
            <Text style={[s.note, { color: colors.textMuted }]}>{t('loadDetail.noDocuments', 'Nothing filed yet. Add the BOL, POD, lumper receipt or scale ticket.')}</Text>
          ) : docs.map((d) => (
            <ListRow
              key={d.id}
              leading={<IconTile icon={FileText} tone={colors.success} />}
              title={d.file_name}
              subtitle={d.created_at ? new Date(d.created_at).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' }) : undefined}
              trailing={<CheckCircle2 size={16} color={colors.success} />}
            />
          ))}
        </Panel>
        <Button
          variant="ghost"
          icon={Camera}
          label={uploadingDoc ? t('loadDetail.uploading', 'Uploading…') : t('loadDetail.addDocument', 'Add document')}
          loading={uploadingDoc}
          onPress={promptForDocument}
          style={[s.big, { marginTop: 10 }]}
        />

        <SectionLabel>{t('loadDetail.contact')}</SectionLabel>
        {load.broker_name || load.broker_email || load.broker_phone ? (
          <Panel>
            {load.broker_name ? <InfoRow label={t('loadDetail.broker')} value={load.broker_name} /> : null}
            {load.broker_email ? <InfoRow label={t('loadDetail.email')} value={load.broker_email} /> : null}
            {load.broker_phone ? <InfoRow label={t('loadDetail.phone')} value={load.broker_phone} /> : null}
          </Panel>
        ) : (
          <Notice tone="info">{t('loadDetail.noBrokerContact')}</Notice>
        )}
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
    </Screen>
  )
}

const s = StyleSheet.create({
  hero: { gap: 6, marginTop: 10, marginBottom: 18 },
  rate: { fontFamily: fonts.display, fontSize: 48, lineHeight: 52, color: colors.textPrimary, fontVariant: ['lining-nums'] },
  lane: { fontSize: textSize.body, color: colors.textBody, fontWeight: '500', lineHeight: leading.body },
  delivered: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.successSoft, borderRadius: 14, padding: 16 },
  deliveredText: { flex: 1, fontSize: textSize.body, fontWeight: '500', color: colors.success },
  progress: { gap: 8 },
  track: { flexDirection: 'row', gap: 4 },
  seg: { flex: 1, height: 5, borderRadius: 3, backgroundColor: colors.border },
  segOn: { backgroundColor: colors.accent },
  progressText: { fontSize: textSize.secondary, fontWeight: '500' },
  stop: { width: 10, height: 10, borderRadius: 5, marginHorizontal: 4 },
  nav: { width: 44, height: 44, borderRadius: 22, borderWidth: 0.5, borderColor: colors.accentLine, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' },
  note: { fontSize: textSize.body, color: colors.textBody, lineHeight: leading.body, padding: 16 },
  two: { flexDirection: 'row', gap: 8, marginTop: 10 },
  big: { height: 54, borderRadius: 15 },
})
