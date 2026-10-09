import { colors, fonts } from '../../lib/theme';
import { useEffect, useState } from 'react'
import { View, StyleSheet, ScrollView, Pressable, Alert } from 'react-native';
import Text from '../../components/AppText';
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import MapView from 'react-native-maps'
import * as Haptics from 'expo-haptics'
import { useTranslation } from 'react-i18next'
import {
  ChevronLeft, MapPin, Clock, Package, DollarSign, Truck, Weight,
  Phone, Mail, FileText, ArrowRight, Navigation, ExternalLink, CheckCircle, Camera,
} from 'lucide-react-native'
import * as ImagePicker from 'expo-image-picker'
import { toast } from '@/components/Toast'
import {
  getLoadById, updateLoadStatus, navigateTo, callNumber, sendEmail,
  getLoadDocuments, uploadLoadDocument,
  type DriverLoad, type LoadDocument, type DriverDocType,
} from '@/lib/api'
import { STATUS_META, STATUS_ACTION, PIPELINE, getPipelineIndex, isActiveStatus } from '@/lib/loadStatus'

function ContactButton({ icon: Icon, label, color, onPress }: { icon: any; label: string; color: string; onPress: () => void }) {
  return (
    <Pressable onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onPress() }}
      style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, borderRadius: 12, backgroundColor: `${color}12`, borderWidth: 1, borderColor: `${color}30` }}>
      <Icon size={18} color={color} />
      <Text style={{ fontSize: 15, fontWeight: '700', color }}>{label}</Text>
    </Pressable>
  )
}

function InfoRow({ icon: Icon, label, value, valueColor }: { icon: any; label: string; value: string; valueColor?: string }) {
  return (
    <View style={s.infoRow}>
      <Icon size={16} color={colors.textSecondary} />
      <Text style={s.infoLabel}>{label}</Text>
      <Text style={[s.infoValue, valueColor ? { color: valueColor } : {}]} numberOfLines={1}>{value}</Text>
    </View>
  )
}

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
    Alert.alert(action.label, `Are you sure you want to mark "${action.label}"?`, [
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
      <View style={[s.root, { paddingTop: insets.top }]}>
        <Pressable onPress={() => router.back()} style={[s.backBtn, { top: insets.top + 8 }]}>
          <ChevronLeft size={22} color={colors.textPrimary} />
        </Pressable>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 16, color: colors.textSecondary }}>{loading ? t('common.loading') : t('loadDetail.loadNotFound')}</Text>
        </View>
      </View>
    )
  }

  const meta = STATUS_META[load.status] || { label: load.status, color: colors.textSecondary, description: '' }
  const action = STATUS_ACTION[load.status]
  const pIdx = getPipelineIndex(load.status)

  return (
    <View style={s.root}>
      {/* Mini map */}
      <MapView style={s.miniMap} initialRegion={{ latitude: 38.9, longitude: -77.0, latitudeDelta: 3, longitudeDelta: 3 }}
        scrollEnabled={false} zoomEnabled={false} userInterfaceStyle="dark" showsUserLocation />

      <Pressable onPress={() => router.back()} style={[s.backBtn, { top: insets.top + 8 }]}>
        <ChevronLeft size={22} color={colors.textPrimary} />
      </Pressable>

      <ScrollView style={s.content} contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}>
        {/* Header */}
        <View style={s.header}>
          <View style={{ flex: 1 }}>
            <Text style={s.loadNum}>{load.load_number || 'Load'}</Text>
            <View style={[s.statusBadge, { backgroundColor: `${meta.color}18` }]}>
              <View style={[s.statusDot, { backgroundColor: meta.color }]} />
              <Text style={[s.statusLabel, { color: meta.color }]}>{meta.label}</Text>
            </View>
          </View>
          {load.rate != null && (
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={s.rateLabel}>{isDelivered ? t('loadDetail.earned') : t('loadDetail.rate')}</Text>
              <Text style={s.rateValue}>${load.rate.toLocaleString()}</Text>
            </View>
          )}
        </View>

        {/* Delivered banner */}
        {isDelivered && (
          <View style={s.deliveredBanner}>
            <CheckCircle size={22} color={colors.success} />
            <View style={{ flex: 1 }}>
              <Text style={s.deliveredTitle}>{t('loadDetail.loadDelivered')}</Text>
              <Text style={s.deliveredSub}>{t('loadDetail.completedSuccessfully')}</Text>
            </View>
          </View>
        )}

        {/* Pipeline — always show */}
        <View style={s.section}>
          <Text style={s.sectionTitle}>{t('loadDetail.progress')}</Text>
          <View style={s.pipeline}>
            {PIPELINE.map((st, i) => (
              <View key={st} style={{ flexDirection: 'row', alignItems: 'center', flex: i < PIPELINE.length - 1 ? 1 : 0 }}>
                <View style={{
                  width: i === pIdx ? 16 : 8, height: i === pIdx ? 16 : 8, borderRadius: 8,
                  backgroundColor: i <= pIdx ? (isDelivered ? colors.success : colors.brand) : colors.border,
                  ...(i === pIdx ? { shadowColor: isDelivered ? colors.success : colors.brand, shadowOpacity: 0.6, shadowRadius: 10, elevation: 5 } : {}),
                }} />
                {i < PIPELINE.length - 1 && <View style={{ flex: 1, height: 3, backgroundColor: i < pIdx ? (isDelivered ? colors.success : colors.brand) : colors.border, marginHorizontal: 2, borderRadius: 2 }} />}
              </View>
            ))}
          </View>
          <Text style={s.statusDesc}>{isDelivered ? t('loadDetail.allStepsCompleted') : meta.description}</Text>
        </View>

        {/* Route */}
        <View style={s.section}>
          <Text style={s.sectionTitle}>{t('loadDetail.route')}</Text>
          <View style={s.card}>
            <View style={s.routeRow}>
              <View style={[s.routeMarker, { backgroundColor: 'rgba(16,185,129,0.12)' }]}><MapPin size={18} color={colors.success} /></View>
              <View style={{ flex: 1 }}>
                <Text style={s.routeType}>{t('loadDetail.pickup')}</Text>
                <Text style={s.routeAddr}>{load.pickup_location || 'TBD'}</Text>
                {load.pickup_time && <Text style={s.routeTime}>{new Date(load.pickup_time).toLocaleString()}</Text>}
              </View>
            </View>
            {/* Navigate to pickup — only for active loads */}
            {isActive && load.pickup_location && (
              <Pressable onPress={() => navigateTo(load.pickup_location!)} style={[s.navigateBtn, { backgroundColor: 'rgba(16,185,129,0.1)', borderColor: 'rgba(16,185,129,0.3)' }]}>
                <ExternalLink size={16} color={colors.success} />
                <Text style={[s.navigateBtnText, { color: colors.success }]}>{t('loadDetail.navigateToPickup')}</Text>
              </Pressable>
            )}

            <View style={s.routeDivider} />

            <View style={s.routeRow}>
              <View style={[s.routeMarker, { backgroundColor: 'rgba(239,68,68,0.12)' }]}><Navigation size={18} color={colors.error} /></View>
              <View style={{ flex: 1 }}>
                <Text style={s.routeType}>{t('loadDetail.delivery')}</Text>
                <Text style={s.routeAddr}>{load.delivery_location || 'TBD'}</Text>
                {load.delivery_time && <Text style={s.routeTime}>{new Date(load.delivery_time).toLocaleString()}</Text>}
              </View>
            </View>
            {/* Navigate to delivery — only for active loads */}
            {isActive && load.delivery_location && (
              <Pressable onPress={() => navigateTo(load.delivery_location!)} style={[s.navigateBtn, { backgroundColor: 'rgba(239,68,68,0.1)', borderColor: 'rgba(239,68,68,0.3)' }]}>
                <ExternalLink size={16} color={colors.error} />
                <Text style={[s.navigateBtnText, { color: colors.error }]}>{t('loadDetail.navigateToDelivery')}</Text>
              </Pressable>
            )}
          </View>
        </View>

        {/* Load details */}
        <View style={s.section}>
          <Text style={s.sectionTitle}>{t('loadDetail.loadDetails')}</Text>
          <View style={s.card}>
            {load.commodity && <InfoRow icon={Package} label={t('loadDetail.commodity')} value={load.commodity} />}
            {load.weight_lbs && <InfoRow icon={Weight} label={t('loadDetail.weight')} value={`${load.weight_lbs.toLocaleString()} lbs`} />}
            {load.miles != null && <InfoRow icon={ArrowRight} label={t('loadDetail.distance')} value={`${load.miles} miles`} />}
            {load.rate != null && <InfoRow icon={DollarSign} label={t('loadDetail.rate')} value={`$${load.rate.toLocaleString()}`} valueColor={colors.success} />}
          </View>
        </View>

        {/* Driver instructions */}
        {load.driver_instructions && (
          <View style={s.section}>
            <Text style={s.sectionTitle}>{t('loadDetail.driverInstructions')}</Text>
            <View style={s.instructionCard}>
              <FileText size={16} color={colors.warning} />
              <Text style={s.instructionText}>{load.driver_instructions}</Text>
            </View>
          </View>
        )}

        {/* Documents — any type, any time.
            The POD was previously filable only from the "Complete Delivery"
            prompt, so a driver who tapped Skip, lost signal, or hit a failed
            upload had no way back — and the POD is what the carrier bills
            against. There is deliberately no status condition here: paperwork
            arrives when it arrives, including after a load is delivered. */}
        <View style={s.section}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
            <Text style={s.sectionTitle}>{t('loadDetail.documents', 'DOCUMENTS')}</Text>
            {docsLoading && <Text style={{ fontSize: 11, color: colors.textMuted }}>…</Text>}
          </View>

          {docs.length === 0 && !docsLoading ? (
            <View style={{ backgroundColor: colors.card, borderRadius: 12, padding: 16, alignItems: 'center', borderWidth: 0.5, borderColor: colors.border, marginBottom: 12 }}>
              <Text style={{ fontSize: 14, color: colors.textSecondary, textAlign: 'center' }}>
                {t('loadDetail.noDocuments', 'Nothing filed yet. Add the BOL, POD, lumper receipt or scale ticket.')}
              </Text>
            </View>
          ) : (
            <View style={[s.card, { marginBottom: 12 }]}>
              {docs.map((d, i) => (
                <View
                  key={d.id}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 13,
                           borderBottomWidth: i === docs.length - 1 ? 0 : 0.5, borderBottomColor: colors.border }}
                >
                  <FileText size={16} color={colors.success} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14, fontWeight: '600', color: colors.textPrimary }} numberOfLines={1}>
                      {d.file_name}
                    </Text>
                    {d.created_at && (
                      <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 2 }}>
                        {new Date(d.created_at).toLocaleDateString()}
                      </Text>
                    )}
                  </View>
                  <CheckCircle size={15} color={colors.success} />
                </View>
              ))}
            </View>
          )}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('loadDetail.addDocument', 'Add document')}
            accessibilityState={{ disabled: uploadingDoc }}
            disabled={uploadingDoc}
            onPress={promptForDocument}
            style={({ pressed }) => [{
              flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
              paddingVertical: 14, borderRadius: 12,
              backgroundColor: `${colors.brand}12`, borderWidth: 1, borderColor: `${colors.brand}30`,
              opacity: uploadingDoc || pressed ? 0.7 : 1,
            }]}
          >
            <Camera size={18} color={colors.brandLight} />
            <Text style={{ fontSize: 15, fontWeight: '700', color: colors.brandLight }}>
              {uploadingDoc
                ? t('loadDetail.uploading', 'Uploading…')
                : t('loadDetail.addDocument', 'Add document')}
            </Text>
          </Pressable>
        </View>

        {/* Contact — show for all loads */}
        <View style={s.section}>
          <Text style={s.sectionTitle}>{t('loadDetail.contact')}</Text>
          {(load.broker_name || load.broker_email) && (
            <View style={[s.card, { marginBottom: 12 }]}>
              {load.broker_name && <InfoRow icon={Truck} label={t('loadDetail.broker')} value={load.broker_name} />}
              {load.broker_email && <InfoRow icon={Mail} label={t('loadDetail.email')} value={load.broker_email} />}
              {load.broker_phone && <InfoRow icon={Phone} label={t('loadDetail.phone')} value={load.broker_phone} />}
            </View>
          )}
          {/* Contact buttons — only for active loads */}
          {isActive && (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {load.broker_phone && (
                <ContactButton icon={Phone} label={t('loadDetail.call')} color={colors.success} onPress={() => callNumber(load.broker_phone!)} />
              )}
              {load.broker_email && (
                <ContactButton icon={Mail} label={t('loadDetail.email')} color={colors.info}
                  onPress={() => sendEmail(load.broker_email!, `Re: Load ${load.load_number || ''}`)} />
              )}
            </View>
          )}
          {!load.broker_phone && !load.broker_email && (
            <View style={{ backgroundColor: colors.card, borderRadius: 12, padding: 16, alignItems: 'center', borderWidth: 0.5, borderColor: colors.border }}>
              <Text style={{ fontSize: 14, color: colors.textSecondary }}>{t('loadDetail.noBrokerContact')}</Text>
            </View>
          )}
        </View>

        {/* Status action — only for active, non-delivered loads */}
        {isActive && action && load.status !== 'delivered' && (
          <View style={s.section}>
            <Pressable onPress={handleStatusUpdate} disabled={updating}
              style={({ pressed }) => [s.actionBtn, { backgroundColor: action.color, opacity: updating ? 0.5 : pressed ? 0.85 : 1 }]}>
              <Text style={s.actionText}>{action.label}</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  miniMap: { height: 200 },
  backBtn: { position: 'absolute', left: 16, zIndex: 10, width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  content: { flex: 1, marginTop: -28, borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: colors.bg },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingHorizontal: 20, paddingTop: 32, paddingBottom: 8 },
  loadNum: { fontSize: 28, fontWeight: '800', color: colors.textPrimary, letterSpacing: -0.5 },
  statusBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20, marginTop: 8, alignSelf: 'flex-start' },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusLabel: { fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  rateLabel: { fontSize: 10, color: colors.textSecondary, fontWeight: '600', letterSpacing: 1 },
  rateValue: { fontSize: 34, fontFamily: fonts.display, color: colors.success, letterSpacing: -0.2 },

  // Delivered banner
  deliveredBanner: { flexDirection: 'row', alignItems: 'center', gap: 14, marginHorizontal: 20, marginBottom: 8, backgroundColor: 'rgba(16,185,129,0.08)', borderRadius: 16, padding: 16, borderWidth: 0.5, borderColor: 'rgba(16,185,129,0.2)' },
  deliveredTitle: { fontSize: 16, fontWeight: '700', color: colors.success },
  deliveredSub: { fontSize: 13, color: colors.textMuted, marginTop: 2 },

  section: { paddingHorizontal: 20, marginBottom: 20 },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: colors.textSecondary, letterSpacing: 1.5, marginBottom: 10 },
  pipeline: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  statusDesc: { fontSize: 14, color: colors.textSecondary, fontWeight: '500' },
  card: { backgroundColor: colors.card, borderRadius: 16, overflow: 'hidden', borderWidth: 0.5, borderColor: colors.border },
  routeRow: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, paddingBottom: 8 },
  routeMarker: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  routeType: { fontSize: 10, fontWeight: '700', color: colors.textSecondary, letterSpacing: 1 },
  routeAddr: { fontSize: 16, fontWeight: '600', color: colors.textPrimary, marginTop: 3 },
  routeTime: { fontSize: 13, color: colors.textMuted, marginTop: 2 },
  routeDivider: { height: 1, backgroundColor: colors.border, marginHorizontal: 16, marginVertical: 4 },
  navigateBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginHorizontal: 16, marginBottom: 12, paddingVertical: 12, borderRadius: 12, borderWidth: 1 },
  navigateBtnText: { fontSize: 15, fontWeight: '700' },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 0.5, borderBottomColor: colors.border },
  infoLabel: { fontSize: 14, color: colors.textMuted, flex: 1 },
  infoValue: { fontSize: 15, fontWeight: '600', color: colors.textPrimary },
  instructionCard: { flexDirection: 'row', gap: 12, backgroundColor: 'rgba(245,158,11,0.06)', borderRadius: 16, padding: 16, borderWidth: 0.5, borderColor: 'rgba(245,158,11,0.15)' },
  instructionText: { fontSize: 14, color: '#D4D4D8', flex: 1, lineHeight: 22 },
  actionBtn: { height: 60, borderRadius: 16, alignItems: 'center', justifyContent: 'center', shadowOpacity: 0.4, shadowRadius: 16, elevation: 8 },
  actionText: { fontSize: 18, fontWeight: '800', color: colors.white, letterSpacing: -0.3 },
})
