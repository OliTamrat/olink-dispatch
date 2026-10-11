import { toast } from '../../components/Toast';
import { textSize, colors, fonts } from '../../lib/theme';
import { Screen, PageHeader, IconButton, StatRow, SectionLabel, Panel, ListRow, InfoRow, IconTile, Sheet, Field, Button, EmptyState, GUTTER } from '../../components/ui';
import { money, shortDate } from '../../lib/format';
import { useEffect, useState, useCallback } from 'react'
import { View, StyleSheet, ScrollView, RefreshControl, Switch } from 'react-native';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { useRouter } from 'expo-router'
import * as ImagePicker from 'expo-image-picker'
import { Fuel, Plus, CreditCard, Droplets, Camera } from 'lucide-react-native'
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
    if (!gallons || !price) { toast.error(t('fuel.required', 'Gallons and price are required')); return }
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
    } catch { toast.error(t('fuel.saveFailed', 'Could not save the fuel entry')) }
    setSubmitting(false)
  }

  const totalGallons = entries.reduce((s, e) => s + (e.gallons || 0), 0)
  const totalSpent = entries.reduce((s, e) => s + (e.amount || 0), 0)
  const avgPrice = entries.length > 0 ? totalSpent / totalGallons : 0
  const fleetCardEntries = entries.filter(e => e.fleet_card)
  const personalEntries = entries.filter(e => !e.fleet_card)

  const fleetTotal = fleetCardEntries.reduce((sum, e) => sum + (e.amount || 0), 0)

  async function captureReceipt() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    const { status } = await ImagePicker.requestCameraPermissionsAsync()
    if (status !== 'granted') { toast.info(t('fuel.cameraNeeded', 'Camera access is needed for receipt photos.')); return }
    const result = await ImagePicker.launchCameraAsync({ quality: 0.8 })
    if (!result.canceled && result.assets[0]) {
      setForm({ ...form, receiptUri: result.assets[0].uri })
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    }
  }

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: 110 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
      >
        <PageHeader
          title={t('fuel.title')}
          subtitle={`${entries.length} ${t('fuel.fillUps').toLowerCase()}`}
          right={<IconButton icon={Plus} label={t('fuel.logPurchase')} onPress={() => setShowAdd(true)} />}
        />
        <StatRow items={[
          { value: money(totalSpent), label: t('fuel.totalSpend') },
          { value: totalGallons.toFixed(1), label: t('fuel.gallons') },
          { value: money(avgPrice || 0, { cents: true }), label: t('fuel.avgPerGal') },
        ]} />

        <SectionLabel action={t('fuel.manageCards')} onAction={() => router.push('/account/fuelcard')}>{t('fuel.fuelCard')}</SectionLabel>
        <Panel>
          <InfoRow label={t('fuel.fleetFills', 'Fleet card fill-ups')} value={String(fleetCardEntries.length)} />
          <InfoRow label={t('fuel.personalFills', 'Personal fill-ups')} value={String(personalEntries.length)} />
          <InfoRow label={t('fuel.fleetTotal', 'Fleet card total')} value={money(fleetTotal, { cents: true })} />
        </Panel>

        <SectionLabel>{t('fuel.fuelLog')}</SectionLabel>
        {entries.length === 0 ? (
          <Panel>
            <EmptyState
              icon={Droplets}
              title={t('fuel.noEntries')}
              body={t('fuel.tapToLog')}
              action={<Button label={t('fuel.logPurchase')} variant="ghost" icon={Plus} onPress={() => setShowAdd(true)} style={{ marginTop: 10 }} />}
            />
          </Panel>
        ) : (
          <Panel>
            {entries.map((entry, i) => (
              <ListRow
                key={entry.id || i}
                leading={<IconTile icon={entry.fleet_card ? CreditCard : Fuel} tone={entry.fleet_card ? colors.accent : colors.textSecondary} />}
                title={`${entry.gallons.toFixed(1)} gal${entry.fleet_card ? ` · ${t('fuel.fleet', 'Fleet card')}` : ''}`}
                trailing={<Text style={s.amount}>{money(entry.amount, { cents: true })}</Text>}
                subtitle={[entry.station, entry.date ? shortDate(entry.date) : null, entry.odometer_miles ? `${entry.odometer_miles} mi` : null].filter(Boolean).join(' · ') || '—'}
                trailingSub={<Text style={s.rate}>{money(entry.price_per_gallon, { cents: true })}/gal</Text>}
              />
            ))}
          </Panel>
        )}
      </ScrollView>

      <Sheet
        visible={showAdd}
        eyebrow={t('fuel.title')}
        title={t('fuel.logPurchase')}
        onClose={() => setShowAdd(false)}
        footer={<Button size="lg" label={submitting ? t('fuel.saving') : t('fuel.saveEntry')} loading={submitting} onPress={handleSubmit} style={s.big} />}
      >
        <View style={s.two}>
          <Field style={{ flex: 1 }} label={t('fuel.gallons')} value={form.gallons} onChangeText={(v) => setForm({ ...form, gallons: v })} placeholder="0.0" keyboardType="decimal-pad" />
          <Field style={{ flex: 1 }} label={t('fuel.pricePerGal', 'Price per gallon')} prefix="$" value={form.price} onChangeText={(v) => setForm({ ...form, price: v })} placeholder="0.00" keyboardType="decimal-pad" />
        </View>
        <View style={s.two}>
          <Field style={{ flex: 1 }} label={t('fuel.station', 'Station')} value={form.station} onChangeText={(v) => setForm({ ...form, station: v })} placeholder="Pilot, Love's…" />
          <Field style={{ flex: 1 }} label={t('fuel.odometer', 'Odometer')} value={form.odometer} onChangeText={(v) => setForm({ ...form, odometer: v })} placeholder="Miles" keyboardType="decimal-pad" />
        </View>
        <Panel style={{ marginTop: 16 }}>
          <View style={s.toggleRow}>
            <CreditCard size={18} color={colors.accent} />
            <Text style={s.toggleLabel}>{t('fuel.paidWithFleetCard')}</Text>
            <Switch
              value={form.fleetCard}
              onValueChange={(v) => setForm({ ...form, fleetCard: v })}
              trackColor={{ false: colors.border, true: colors.accent }}
              thumbColor={colors.white}
              accessibilityLabel={t('fuel.paidWithFleetCard')}
            />
          </View>
          <ListRow
            leading={<IconTile icon={Camera} tone={form.receiptUri ? colors.success : colors.accent} />}
            title={form.receiptUri ? t('fuel.receiptCaptured') : t('fuel.captureReceipt')}
            titleStyle={form.receiptUri ? { color: colors.success } : undefined}
            onPress={captureReceipt}
            chevron
          />
        </Panel>
      </Sheet>
    </Screen>
  )
}

const s = StyleSheet.create({
  amount: { fontSize: textSize.body, fontWeight: '600', color: colors.textPrimary, fontVariant: ['lining-nums'] },
  rate: { fontSize: textSize.secondary, color: colors.textMuted, fontVariant: ['lining-nums'] },
  two: { flexDirection: 'row', gap: 10 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  toggleLabel: { flex: 1, fontSize: textSize.body, color: colors.textPrimary },
  big: { height: 56, borderRadius: 16 },
})
