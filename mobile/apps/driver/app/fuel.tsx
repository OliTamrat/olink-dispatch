/**
 * Fuel Log — driver records fill-ups and (optionally) photographs the receipt.
 *
 * Fuel DATA (gallons, price, odometer, station, fleet card) persists to the
 * backend via POST/GET /driver/fuel-entries. The receipt PHOTO is captured with
 * the camera and shown locally for the session — the backend has no receipt-image
 * column yet, so images are not uploaded. See FUEL_RECEIPT follow-up note below.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  View, Text, ScrollView, Pressable, TextInput, Switch, Modal, Image,
  RefreshControl, useColorScheme, Alert, KeyboardAvoidingView, Platform,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import * as ImagePicker from 'expo-image-picker'
import {
  ChevronLeft, Fuel, Plus, Camera, Image as ImageIcon, X, Check,
  Gauge, Receipt, CreditCard,
} from 'lucide-react-native'
import { palette, spacing, typography, radius, light, dark } from '@olink/ui'
import { api, type FuelEntry } from '@olink/shared'

function money(n: number) {
  return `$${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function todayISO() {
  // Local calendar date as YYYY-MM-DD (avoids UTC off-by-one near midnight).
  const d = new Date()
  const m = `${d.getMonth() + 1}`.padStart(2, '0')
  const day = `${d.getDate()}`.padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

function shiftISO(iso: string, days: number) {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(y, m - 1, d + days)
  const mm = `${dt.getMonth() + 1}`.padStart(2, '0')
  const dd = `${dt.getDate()}`.padStart(2, '0')
  return `${dt.getFullYear()}-${mm}-${dd}`
}

function prettyDate(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  if (iso === todayISO()) return 'Today'
  return dt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
}

/** Tank-to-tank estimate: miles between first and last odometer reading
 *  divided by the gallons burned to cover them (all fills after the first). */
function estimateMpg(entries: FuelEntry[]): number | null {
  const withOdo = entries
    .filter((e) => e.odometer_miles != null)
    .sort((a, b) => (a.odometer_miles as number) - (b.odometer_miles as number))
  if (withOdo.length < 2) return null
  const miles = (withOdo[withOdo.length - 1].odometer_miles as number) - (withOdo[0].odometer_miles as number)
  const gallons = withOdo.slice(1).reduce((s, e) => s + e.gallons, 0)
  if (miles <= 0 || gallons <= 0) return null
  return miles / gallons
}

export default function FuelScreen() {
  const insets = useSafeAreaInsets()
  const scheme = useColorScheme()
  const t = scheme === 'dark' ? dark : light
  const router = useRouter()

  const [entries, setEntries] = useState<FuelEntry[]>([])
  const [refreshing, setRefreshing] = useState(false)
  const [showForm, setShowForm] = useState(false)
  // Locally-captured receipts for instant display before the server round-trips.
  const [receipts, setReceipts] = useState<Record<number, string>>({})

  const fetchData = useCallback(async () => {
    try {
      const data = await api.getFuelEntries()
      setEntries(Array.isArray(data) ? data : [])
    } catch {
      /* network error — leave list as-is */
    }
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  async function onRefresh() {
    setRefreshing(true)
    await fetchData()
    setRefreshing(false)
  }

  const totals = useMemo(() => {
    const gallons = entries.reduce((s, e) => s + e.gallons, 0)
    const spent = entries.reduce((s, e) => s + e.amount, 0)
    const avgPrice = gallons > 0 ? spent / gallons : 0
    return { gallons, spent, avgPrice, mpg: estimateMpg(entries) }
  }, [entries])

  function handleSaved(id: number, receiptUri: string | null) {
    if (receiptUri) setReceipts((prev) => ({ ...prev, [id]: receiptUri }))
    setShowForm(false)
    fetchData()
  }

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top }}>
      {/* Header */}
      <View style={{
        flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
        paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.md,
      }}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={8}
          style={{
            width: 36, height: 36, borderRadius: 18,
            backgroundColor: t.surface, alignItems: 'center', justifyContent: 'center',
          }}
        >
          <ChevronLeft size={20} color={t.textPrimary} />
        </Pressable>
        <Text style={{ ...typography.title2, color: t.textPrimary, flex: 1 }}>Fuel Log</Text>
        <Pressable
          onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); setShowForm(true) }}
          style={{
            flexDirection: 'row', alignItems: 'center', gap: 4,
            backgroundColor: palette.brand, paddingHorizontal: spacing.md, paddingVertical: 8,
            borderRadius: radius.pill,
          }}
        >
          <Plus size={15} color="#fff" />
          <Text style={{ ...typography.subhead, fontWeight: '600', color: '#fff' }}>Add</Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: 60 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.brand} />}
      >
        {/* Summary */}
        <View style={{
          flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.xl,
        }}>
          {[
            { label: 'Total Spent', value: money(totals.spent), color: t.textPrimary },
            { label: 'Gallons', value: totals.gallons.toFixed(1), color: t.textPrimary },
            { label: 'Avg $/gal', value: totals.avgPrice > 0 ? money(totals.avgPrice) : '—', color: palette.brand },
            { label: 'Est. MPG', value: totals.mpg != null ? totals.mpg.toFixed(1) : '—', color: palette.success },
          ].map((s) => (
            <View key={s.label} style={{
              flexGrow: 1, flexBasis: '47%',
              backgroundColor: t.card, borderRadius: radius.md, padding: spacing.lg,
              borderWidth: 0.5, borderColor: t.border,
            }}>
              <Text style={{ fontSize: 24, fontWeight: '700', color: s.color }}>{s.value}</Text>
              <Text style={{ ...typography.caption1, color: t.textTertiary, marginTop: 2 }}>{s.label}</Text>
            </View>
          ))}
        </View>

        {/* Entries */}
        <Text style={{ ...typography.headline, color: t.textPrimary, marginBottom: spacing.md }}>
          History
        </Text>

        {entries.length === 0 ? (
          <View style={{ alignItems: 'center', paddingVertical: spacing.section, gap: spacing.md }}>
            <Fuel size={36} color={t.textTertiary} />
            <Text style={{ ...typography.subhead, color: t.textSecondary }}>No fuel entries yet</Text>
            <Text style={{ ...typography.caption1, color: t.textTertiary }}>Tap “Add” after your next fill-up</Text>
          </View>
        ) : (
          <View style={{ gap: spacing.sm }}>
            {entries.map((e) => (
              <View key={e.id} style={{
                flexDirection: 'row', alignItems: 'center', gap: spacing.md,
                backgroundColor: t.card, borderRadius: radius.md, padding: spacing.lg,
                borderWidth: 0.5, borderColor: t.border,
              }}>
                {(e.receipt_url || receipts[e.id]) ? (
                  <Image
                    source={{ uri: e.receipt_url || receipts[e.id] }}
                    style={{ width: 44, height: 44, borderRadius: radius.sm }}
                  />
                ) : (
                  <View style={{
                    width: 44, height: 44, borderRadius: radius.sm,
                    backgroundColor: `${palette.brand}12`,
                    alignItems: 'center', justifyContent: 'center',
                  }}>
                    <Fuel size={18} color={palette.brand} />
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                    <Text style={{ ...typography.subhead, fontWeight: '600', color: t.textPrimary }} numberOfLines={1}>
                      {e.station || 'Fuel stop'}
                    </Text>
                    {e.fleet_card && (
                      <View style={{
                        flexDirection: 'row', alignItems: 'center', gap: 3,
                        backgroundColor: `${palette.info}15`, paddingHorizontal: 6, paddingVertical: 1,
                        borderRadius: radius.pill,
                      }}>
                        <CreditCard size={9} color={palette.info} />
                        <Text style={{ fontSize: 10, fontWeight: '600', color: palette.info }}>Fleet</Text>
                      </View>
                    )}
                  </View>
                  <Text style={{ ...typography.caption1, color: t.textTertiary, marginTop: 2 }}>
                    {e.date ? prettyDate(e.date) : '—'} · {e.gallons.toFixed(1)} gal @ {money(e.price_per_gallon)}
                  </Text>
                </View>
                <Text style={{ ...typography.subhead, fontWeight: '700', color: t.textPrimary }}>
                  {money(e.amount)}
                </Text>
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      {/* Add form */}
      <AddFuelModal
        visible={showForm}
        colors={t}
        onClose={() => setShowForm(false)}
        onSaved={handleSaved}
      />
    </View>
  )
}

// ── Add fuel modal ────────────────────────────────────────────────────────────

function AddFuelModal({ visible, colors, onClose, onSaved }: {
  visible: boolean
  colors: typeof light
  onClose: () => void
  onSaved: (id: number, receiptUri: string | null) => void
}) {
  const [date, setDate] = useState(todayISO())
  const [gallons, setGallons] = useState('')
  const [ppg, setPpg] = useState('')
  const [odometer, setOdometer] = useState('')
  const [station, setStation] = useState('')
  const [fleetCard, setFleetCard] = useState(false)
  const [receiptUri, setReceiptUri] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  function reset() {
    setDate(todayISO()); setGallons(''); setPpg(''); setOdometer('')
    setStation(''); setFleetCard(false); setReceiptUri(null); setSaving(false)
  }

  const gal = parseFloat(gallons)
  const price = parseFloat(ppg)
  const total = Number.isFinite(gal) && Number.isFinite(price) ? gal * price : 0
  const valid = Number.isFinite(gal) && gal > 0 && Number.isFinite(price) && price > 0

  async function captureReceipt(fromLibrary: boolean) {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    try {
      const perm = fromLibrary
        ? await ImagePicker.requestMediaLibraryPermissionsAsync()
        : await ImagePicker.requestCameraPermissionsAsync()
      if (!perm.granted) {
        Alert.alert(
          fromLibrary ? 'Photos permission needed' : 'Camera permission needed',
          'Enable it in Settings to attach a receipt.',
        )
        return
      }
      const res = fromLibrary
        ? await ImagePicker.launchImageLibraryAsync({ quality: 0.5, mediaTypes: ['images'] })
        : await ImagePicker.launchCameraAsync({ quality: 0.5, allowsEditing: true })
      if (!res.canceled && res.assets[0]) setReceiptUri(res.assets[0].uri)
    } catch {
      Alert.alert('Could not open camera', 'Please try again.')
    }
  }

  async function save() {
    if (!valid || saving) return
    setSaving(true)
    try {
      const odo = parseFloat(odometer)
      const res = await api.createFuelEntry({
        date,
        gallons: gal,
        price_per_gallon: price,
        odometer_miles: Number.isFinite(odo) ? odo : null,
        station: station.trim() || null,
        fleet_card: fleetCard,
      })
      // Upload the receipt photo if one was captured. Best-effort — the entry
      // is already saved, so a failed upload shouldn't block or lose the entry.
      if (receiptUri) {
        try {
          await api.uploadFuelReceipt(res.id, receiptUri)
        } catch {
          Alert.alert('Receipt not uploaded', 'Your fuel entry was saved, but the receipt photo failed to upload.')
        }
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      const savedReceipt = receiptUri
      reset()
      onSaved(res.id, savedReceipt)
    } catch (e: any) {
      setSaving(false)
      Alert.alert('Could not save', e?.response?.data?.detail || e?.message || 'Please try again.')
    }
  }

  function close() { reset(); onClose() }

  const inputStyle = {
    backgroundColor: colors.surface, borderRadius: radius.sm,
    paddingHorizontal: spacing.md, paddingVertical: 12,
    ...typography.body, color: colors.textPrimary,
    borderWidth: 0.5, borderColor: colors.border,
  } as const

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={close}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' }}
      >
        <View style={{
          backgroundColor: colors.bg, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
          paddingBottom: 32, maxHeight: '92%',
        }}>
          {/* Modal header */}
          <View style={{
            flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
            paddingHorizontal: spacing.lg, paddingVertical: spacing.lg,
            borderBottomWidth: 0.5, borderBottomColor: colors.border,
          }}>
            <Text style={{ ...typography.headline, color: colors.textPrimary }}>Log Fuel</Text>
            <Pressable onPress={close} hitSlop={8}>
              <X size={22} color={colors.textSecondary} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.lg }} keyboardShouldPersistTaps="handled">
            {/* Receipt capture */}
            {receiptUri ? (
              <View style={{ alignItems: 'center', gap: spacing.sm }}>
                <Image source={{ uri: receiptUri }} style={{ width: '100%', height: 160, borderRadius: radius.md }} resizeMode="cover" />
                <Pressable onPress={() => setReceiptUri(null)} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <X size={13} color={palette.error} />
                  <Text style={{ ...typography.caption1, color: palette.error }}>Remove receipt</Text>
                </Pressable>
              </View>
            ) : (
              <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                <Pressable
                  onPress={() => captureReceipt(false)}
                  style={{
                    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
                    paddingVertical: 14, borderRadius: radius.md,
                    borderWidth: 1, borderColor: palette.brand, backgroundColor: `${palette.brand}10`,
                  }}
                >
                  <Camera size={16} color={palette.brand} />
                  <Text style={{ ...typography.subhead, fontWeight: '600', color: palette.brand }}>Photograph receipt</Text>
                </Pressable>
                <Pressable
                  onPress={() => captureReceipt(true)}
                  style={{
                    width: 50, alignItems: 'center', justifyContent: 'center',
                    borderRadius: radius.md, borderWidth: 0.5, borderColor: colors.border,
                  }}
                >
                  <ImageIcon size={18} color={colors.textSecondary} />
                </Pressable>
              </View>
            )}

            {/* Date stepper */}
            <View>
              <Label colors={colors} icon={<Receipt size={13} color={colors.textTertiary} />} text="Date" />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <Pressable onPress={() => setDate((d) => shiftISO(d, -1))} style={stepBtn(colors)}>
                  <Text style={{ ...typography.title3, color: colors.textPrimary }}>−</Text>
                </Pressable>
                <View style={{ flex: 1, alignItems: 'center' }}>
                  <Text style={{ ...typography.body, fontWeight: '600', color: colors.textPrimary }}>{prettyDate(date)}</Text>
                </View>
                <Pressable
                  onPress={() => setDate((d) => (d < todayISO() ? shiftISO(d, 1) : d))}
                  style={stepBtn(colors)}
                >
                  <Text style={{ ...typography.title3, color: colors.textPrimary }}>+</Text>
                </Pressable>
              </View>
            </View>

            {/* Gallons + price */}
            <View style={{ flexDirection: 'row', gap: spacing.md }}>
              <View style={{ flex: 1 }}>
                <Label colors={colors} icon={<Fuel size={13} color={colors.textTertiary} />} text="Gallons" />
                <TextInput
                  value={gallons} onChangeText={setGallons}
                  keyboardType="decimal-pad" placeholder="0.0" placeholderTextColor={colors.textTertiary}
                  style={inputStyle}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Label colors={colors} icon={<Text style={{ color: colors.textTertiary, fontSize: 13 }}>$</Text>} text="Price / gal" />
                <TextInput
                  value={ppg} onChangeText={setPpg}
                  keyboardType="decimal-pad" placeholder="0.00" placeholderTextColor={colors.textTertiary}
                  style={inputStyle}
                />
              </View>
            </View>

            {/* Odometer + station */}
            <View>
              <Label colors={colors} icon={<Gauge size={13} color={colors.textTertiary} />} text="Odometer (optional)" />
              <TextInput
                value={odometer} onChangeText={setOdometer}
                keyboardType="number-pad" placeholder="miles" placeholderTextColor={colors.textTertiary}
                style={inputStyle}
              />
            </View>
            <View>
              <Label colors={colors} icon={<Receipt size={13} color={colors.textTertiary} />} text="Station (optional)" />
              <TextInput
                value={station} onChangeText={setStation}
                placeholder="e.g. Pilot #421" placeholderTextColor={colors.textTertiary}
                style={inputStyle}
              />
            </View>

            {/* Fleet card */}
            <View style={{
              flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
              backgroundColor: colors.surface, borderRadius: radius.sm, padding: spacing.md,
              borderWidth: 0.5, borderColor: colors.border,
            }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <CreditCard size={16} color={colors.textSecondary} />
                <View>
                  <Text style={{ ...typography.subhead, color: colors.textPrimary }}>Paid with fleet card</Text>
                  <Text style={{ ...typography.caption2, color: colors.textTertiary }}>Counts toward payroll deductions</Text>
                </View>
              </View>
              <Switch
                value={fleetCard} onValueChange={setFleetCard}
                trackColor={{ true: palette.brand, false: colors.border }}
              />
            </View>

            {/* Total + save */}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.xs }}>
              <Text style={{ ...typography.subhead, color: colors.textTertiary }}>Total</Text>
              <Text style={{ fontSize: 28, fontWeight: '800', color: colors.textPrimary }}>{money(total)}</Text>
            </View>
            <Pressable
              onPress={save}
              disabled={!valid || saving}
              style={{
                flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
                paddingVertical: 16, borderRadius: radius.md,
                backgroundColor: valid && !saving ? palette.success : colors.border,
              }}
            >
              <Check size={18} color="#fff" />
              <Text style={{ ...typography.headline, color: '#fff' }}>{saving ? 'Saving…' : 'Save fill-up'}</Text>
            </Pressable>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

function Label({ colors, icon, text }: { colors: typeof light; icon: React.ReactNode; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 6 }}>
      {icon}
      <Text style={{ ...typography.caption1, color: colors.textTertiary, fontWeight: '600' }}>{text}</Text>
    </View>
  )
}

function stepBtn(colors: typeof light) {
  return {
    width: 48, height: 44, alignItems: 'center', justifyContent: 'center',
    borderRadius: radius.sm, backgroundColor: colors.surface,
    borderWidth: 0.5, borderColor: colors.border,
  } as const
}
