import { useEffect, useState, useCallback } from 'react'
import { View, Text, StyleSheet, ScrollView, Pressable, RefreshControl, TextInput, Alert, Switch } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { useRouter } from 'expo-router'
import * as ImagePicker from 'expo-image-picker'
import { Fuel, Plus, CreditCard, DollarSign, Gauge, X, ChevronRight, Droplets, Edit3, Camera } from 'lucide-react-native'
import { useTranslation } from 'react-i18next'
import { getFuelEntries, createFuelEntry, uploadFuelReceipt, type FuelEntry } from '@/lib/api'

export default function FuelScreen() {
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const [entries, setEntries] = useState<FuelEntry[]>([])
  const [refreshing, setRefreshing] = useState(false)
  const [showAdd, setShowAdd] = useState(false)
  const [form, setForm] = useState({ gallons: '', price: '', station: '', odometer: '', fleetCard: false, receiptUri: '' })
  const [submitting, setSubmitting] = useState(false)

  const fetch = useCallback(async () => { setEntries(await getFuelEntries()) }, [])
  useEffect(() => { fetch() }, [fetch])
  async function onRefresh() { setRefreshing(true); await fetch(); setRefreshing(false) }

  async function handleSubmit() {
    const gallons = parseFloat(form.gallons)
    const price = parseFloat(form.price)
    if (!gallons || !price) { Alert.alert('Error', 'Gallons and price are required'); return }
    setSubmitting(true)
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    try {
      const entry = await createFuelEntry({
        date: new Date().toISOString().split('T')[0],
        gallons, price_per_gallon: price,
        odometer_miles: form.odometer ? parseFloat(form.odometer) : undefined,
        station: form.station || undefined,
        fleet_card: form.fleetCard,
      })
      // Upload receipt photo if captured
      if (form.receiptUri && entry?.id) {
        try { await uploadFuelReceipt(entry.id, form.receiptUri) } catch { /* receipt upload is best-effort */ }
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      setShowAdd(false)
      setForm({ gallons: '', price: '', station: '', odometer: '', fleetCard: false, receiptUri: '' })
      await fetch()
    } catch { Alert.alert('Error', 'Failed to save fuel entry') }
    setSubmitting(false)
  }

  const totalGallons = entries.reduce((s, e) => s + (e.gallons || 0), 0)
  const totalSpent = entries.reduce((s, e) => s + (e.amount || 0), 0)
  const avgPrice = entries.length > 0 ? totalSpent / totalGallons : 0
  const fleetCardEntries = entries.filter(e => e.fleet_card)
  const personalEntries = entries.filter(e => !e.fleet_card)

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.headerRow}>
        <Text style={s.title}>{t('fuel.title')}</Text>
        <Pressable onPress={() => { setShowAdd(!showAdd); Haptics.selectionAsync() }} style={s.addBtn}>
          {showAdd ? <X size={18} color="#fff" /> : <Plus size={18} color="#fff" />}
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 100 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#F59E0B" />}>

        {/* Summary card — amber theme */}
        <View style={s.summaryCard}>
          <View style={s.summaryRow}>
            <View style={{ flex: 1 }}>
              <Text style={s.summaryLabel}>{t('fuel.totalSpend')}</Text>
              <Text style={s.summaryAmount}>${totalSpent.toFixed(2)}</Text>
            </View>
            <View style={s.summaryIcon}>
              <Fuel size={28} color="#F59E0B" />
            </View>
          </View>
          <View style={s.summaryStats}>
            <View style={s.summaryStat}>
              <Text style={s.summaryStatVal}>{totalGallons.toFixed(1)}</Text>
              <Text style={s.summaryStatLabel}>{t('fuel.gallons')}</Text>
            </View>
            <View style={s.summaryStatDivider} />
            <View style={s.summaryStat}>
              <Text style={s.summaryStatVal}>${avgPrice.toFixed(2)}</Text>
              <Text style={s.summaryStatLabel}>{t('fuel.avgPerGal')}</Text>
            </View>
            <View style={s.summaryStatDivider} />
            <View style={s.summaryStat}>
              <Text style={s.summaryStatVal}>{entries.length}</Text>
              <Text style={s.summaryStatLabel}>{t('fuel.fillUps')}</Text>
            </View>
          </View>
        </View>

        {/* Fuel card section */}
        <View style={s.cardSection}>
          <View style={s.cardHeader}>
            <CreditCard size={18} color="#F59E0B" />
            <Text style={s.cardHeaderText}>{t('fuel.fuelCard')}</Text>
          </View>
          <Pressable style={s.fuelCardRow} onPress={() => { Haptics.selectionAsync(); router.push('/account/fuelcard') }}>
            <View style={s.fuelCardVisual}>
              <Text style={s.fuelCardType}>FLEET CARD</Text>
              <Text style={s.fuelCardNum}>**** **** **** {fleetCardEntries.length > 0 ? '4829' : '----'}</Text>
              <Text style={s.fuelCardName}>OLINK DRIVER</Text>
            </View>
            <View style={{ gap: 6 }}>
              <View style={s.cardStatRow}>
                <Text style={s.cardStatLabel}>Fleet Card Fills</Text>
                <Text style={s.cardStatVal}>{fleetCardEntries.length}</Text>
              </View>
              <View style={s.cardStatRow}>
                <Text style={s.cardStatLabel}>Personal Fills</Text>
                <Text style={s.cardStatVal}>{personalEntries.length}</Text>
              </View>
              <View style={s.cardStatRow}>
                <Text style={s.cardStatLabel}>Fleet Card Total</Text>
                <Text style={[s.cardStatVal, { color: '#F59E0B' }]}>
                  ${fleetCardEntries.reduce((s, e) => s + (e.amount || 0), 0).toFixed(2)}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 }}>
                <Edit3 size={14} color="#A1A1AA" />
                <Text style={{ fontSize: 13, color: '#A1A1AA', fontWeight: '600' }}>{t('fuel.manageCards')}</Text>
                <ChevronRight size={14} color="#94949F" />
              </View>
            </View>
          </Pressable>
        </View>

        {/* Add form */}
        {showAdd && (
          <View style={s.formCard}>
            <Text style={s.formTitle}>{t('fuel.logPurchase')}</Text>
            <View style={s.formRow}>
              <View style={{ flex: 1 }}>
                <Text style={s.formLabel}>Gallons</Text>
                <TextInput value={form.gallons} onChangeText={v => setForm({ ...form, gallons: v })}
                  placeholder="0.0" placeholderTextColor="#94949F" keyboardType="decimal-pad" style={s.input} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.formLabel}>Price/Gal</Text>
                <TextInput value={form.price} onChangeText={v => setForm({ ...form, price: v })}
                  placeholder="0.00" placeholderTextColor="#94949F" keyboardType="decimal-pad" style={s.input} />
              </View>
            </View>
            <View style={s.formRow}>
              <View style={{ flex: 1 }}>
                <Text style={s.formLabel}>Station</Text>
                <TextInput value={form.station} onChangeText={v => setForm({ ...form, station: v })}
                  placeholder="Station name" placeholderTextColor="#94949F" style={s.input} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.formLabel}>Odometer</Text>
                <TextInput value={form.odometer} onChangeText={v => setForm({ ...form, odometer: v })}
                  placeholder="Miles" placeholderTextColor="#94949F" keyboardType="decimal-pad" style={s.input} />
              </View>
            </View>
            {/* Fleet card toggle */}
            <View style={s.toggleRow}>
              <CreditCard size={18} color="#F59E0B" />
              <Text style={s.toggleLabel}>{t('fuel.paidWithFleetCard')}</Text>
              <Switch value={form.fleetCard} onValueChange={v => setForm({ ...form, fleetCard: v })}
                trackColor={{ false: '#27272A', true: '#F59E0B' }} thumbColor="#fff" />
            </View>
            {/* Receipt photo */}
            <Pressable style={s.receiptBtn} onPress={async () => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
              const { status } = await ImagePicker.requestCameraPermissionsAsync()
              if (status !== 'granted') { Alert.alert('Camera Required', 'Camera access needed for receipt photos.'); return }
              const result = await ImagePicker.launchCameraAsync({ quality: 0.8 })
              if (!result.canceled && result.assets[0]) {
                setForm({ ...form, receiptUri: result.assets[0].uri })
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
              }
            }}>
              <Camera size={18} color={form.receiptUri ? '#10B981' : '#A1A1AA'} />
              <Text style={[s.receiptBtnText, form.receiptUri ? { color: '#10B981' } : {}]}>
                {form.receiptUri ? t('fuel.receiptCaptured') : t('fuel.captureReceipt')}
              </Text>
            </Pressable>
            <Pressable onPress={handleSubmit} disabled={submitting}
              style={({ pressed }) => [s.submitBtn, { opacity: submitting ? 0.5 : pressed ? 0.85 : 1 }]}>
              <Text style={s.submitText}>{submitting ? t('fuel.saving') : t('fuel.saveEntry')}</Text>
            </Pressable>
          </View>
        )}

        {/* Entries list */}
        <Text style={s.sectionTitle}>{t('fuel.fuelLog')}</Text>
        {entries.length === 0 ? (
          <View style={s.empty}>
            <View style={s.emptyIcon}><Droplets size={32} color="#94949F" strokeWidth={1.5} /></View>
            <Text style={s.emptyTitle}>{t('fuel.noEntries')}</Text>
            <Text style={s.emptySub}>{t('fuel.tapToLog')}</Text>
          </View>
        ) : entries.map((entry, i) => (
          <View key={entry.id || i} style={s.entryCard}>
            <View style={[s.entryIcon, { backgroundColor: entry.fleet_card ? 'rgba(245,158,11,0.15)' : 'rgba(124,58,237,0.1)' }]}>
              {entry.fleet_card ? <CreditCard size={16} color="#F59E0B" /> : <Fuel size={16} color="#7c3aed" />}
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={s.entryAmount}>{entry.gallons.toFixed(1)} gal</Text>
                {entry.fleet_card && (
                  <View style={s.fleetBadge}><Text style={s.fleetBadgeText}>FLEET</Text></View>
                )}
              </View>
              <Text style={s.entryMeta}>
                {[entry.station, entry.date ? new Date(entry.date).toLocaleDateString() : null, entry.odometer_miles ? `${entry.odometer_miles} mi` : null].filter(Boolean).join(' · ')}
              </Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={s.entryTotal}>${entry.amount.toFixed(2)}</Text>
              <Text style={s.entryRate}>${entry.price_per_gallon.toFixed(2)}/gal</Text>
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#09090B' },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingTop: 16, paddingBottom: 12 },
  title: { fontSize: 34, fontWeight: '800', color: '#FAFAFA', letterSpacing: -0.5 },
  addBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#F59E0B', alignItems: 'center', justifyContent: 'center', shadowColor: '#F59E0B', shadowOpacity: 0.3, shadowRadius: 8, elevation: 4 },

  // Summary card
  summaryCard: { backgroundColor: '#1E1E22', borderRadius: 20, padding: 22, marginBottom: 16, borderWidth: 0.5, borderColor: '#27272A' },
  summaryRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 18 },
  summaryLabel: { fontSize: 14, color: '#A1A1AA', fontWeight: '600' },
  summaryAmount: { fontSize: 36, fontWeight: '800', color: '#FAFAFA', letterSpacing: -1, marginTop: 4 },
  summaryIcon: { width: 56, height: 56, borderRadius: 18, backgroundColor: 'rgba(245,158,11,0.12)', alignItems: 'center', justifyContent: 'center' },
  summaryStats: { flexDirection: 'row', backgroundColor: '#27272A', borderRadius: 14, padding: 14 },
  summaryStat: { flex: 1, alignItems: 'center' },
  summaryStatVal: { fontSize: 18, fontWeight: '700', color: '#FAFAFA' },
  summaryStatLabel: { fontSize: 12, color: '#A1A1AA', marginTop: 2, fontWeight: '500' },
  summaryStatDivider: { width: 1, backgroundColor: '#3F3F46', marginVertical: 2 },

  // Fuel card section
  cardSection: { backgroundColor: '#1E1E22', borderRadius: 18, padding: 18, marginBottom: 20, borderWidth: 0.5, borderColor: '#27272A' },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 14 },
  cardHeaderText: { fontSize: 16, fontWeight: '700', color: '#FAFAFA' },
  fuelCardRow: { gap: 14 },
  fuelCardVisual: { backgroundColor: '#F59E0B', borderRadius: 14, padding: 16, gap: 8 },
  fuelCardType: { fontSize: 10, fontWeight: '700', color: 'rgba(0,0,0,0.5)', letterSpacing: 1.5 },
  fuelCardNum: { fontSize: 18, fontWeight: '700', color: '#000', letterSpacing: 3, marginTop: 4 },
  fuelCardName: { fontSize: 12, fontWeight: '600', color: 'rgba(0,0,0,0.6)', letterSpacing: 1, marginTop: 4 },
  cardStatRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  cardStatLabel: { fontSize: 14, color: '#A1A1AA' },
  cardStatVal: { fontSize: 14, fontWeight: '700', color: '#FAFAFA' },

  // Form
  formCard: { backgroundColor: '#1E1E22', borderRadius: 18, padding: 18, marginBottom: 20, gap: 14, borderWidth: 0.5, borderColor: '#27272A' },
  formTitle: { fontSize: 18, fontWeight: '700', color: '#FAFAFA' },
  formRow: { flexDirection: 'row', gap: 10 },
  formLabel: { fontSize: 13, fontWeight: '600', color: '#A1A1AA', marginBottom: 6 },
  input: { height: 48, borderRadius: 12, paddingHorizontal: 14, fontSize: 16, color: '#FAFAFA', backgroundColor: '#27272A', borderWidth: 0.5, borderColor: '#3F3F46' },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: 'rgba(245,158,11,0.06)', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, borderWidth: 0.5, borderColor: 'rgba(245,158,11,0.15)' },
  toggleLabel: { fontSize: 15, fontWeight: '600', color: '#FAFAFA', flex: 1 },
  receiptBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, height: 48, borderRadius: 12, backgroundColor: '#27272A', borderWidth: 0.5, borderColor: '#3F3F46' },
  receiptBtnText: { fontSize: 15, fontWeight: '600', color: '#A1A1AA' },
  submitBtn: { height: 52, borderRadius: 14, backgroundColor: '#F59E0B', alignItems: 'center', justifyContent: 'center' },
  submitText: { fontSize: 17, fontWeight: '800', color: '#000' },

  // Section
  sectionTitle: { fontSize: 11, fontWeight: '700', color: '#A1A1AA', letterSpacing: 1.5, marginBottom: 10, marginTop: 4 },

  // Empty
  empty: { alignItems: 'center', paddingVertical: 50, gap: 12 },
  emptyIcon: { width: 64, height: 64, borderRadius: 20, backgroundColor: '#1E1E22', alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  emptyTitle: { fontSize: 17, fontWeight: '600', color: '#A1A1AA' },
  emptySub: { fontSize: 14, color: '#94949F' },

  // Entry cards
  entryCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#1E1E22', borderRadius: 14, padding: 16, marginBottom: 8, borderWidth: 0.5, borderColor: '#27272A' },
  entryIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  entryAmount: { fontSize: 16, fontWeight: '700', color: '#FAFAFA' },
  entryMeta: { fontSize: 13, color: '#A1A1AA', marginTop: 3 },
  entryTotal: { fontSize: 16, fontWeight: '700', color: '#F59E0B' },
  entryRate: { fontSize: 12, color: '#A1A1AA', marginTop: 2 },
  fleetBadge: { backgroundColor: 'rgba(245,158,11,0.15)', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  fleetBadgeText: { fontSize: 9, fontWeight: '700', color: '#F59E0B', letterSpacing: 0.5 },
})
