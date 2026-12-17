import { toast } from '../../components/Toast';
import { textSize, colors, fonts } from '../../lib/theme';
import { Screen, PageHeader, IconButton, StatRow, SectionLabel, Panel, ListRow, InfoRow, IconTile, Sheet, Field, Button, EmptyState, GUTTER, TAB_SCREEN_BOTTOM } from '../../components/ui';
import { money } from '../../lib/format';
import { useEffect, useState, useCallback, useMemo, useRef } from 'react'
import { View, StyleSheet, ScrollView, RefreshControl, Switch, Image, Linking } from 'react-native';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { useRouter } from 'expo-router'
import * as ImagePicker from 'expo-image-picker'
import { Fuel, Plus, CreditCard, Droplets, Camera, ExternalLink } from 'lucide-react-native'
import { useTranslation } from 'react-i18next'
import { getFuelEntries, createFuelEntry, uploadFuelReceipt, type FuelEntry } from '@/lib/api'
import {
  Toolbar, GroupHeader, ListSkeleton, ErrorRetry, StaleNotice, NoMatches,
  matches, inWindow, optionsFrom, weekStart, dayLabel, toTime, reachable,
} from '@/components/ListKit'

export default function FuelScreen() {
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const [entries, setEntries] = useState<FuelEntry[]>([])
  const [refreshing, setRefreshing] = useState(false)
  const [showAdd, setShowAdd] = useState(false)
  const [form, setForm] = useState({ gallons: '', price: '', station: '', odometer: '', fleetCard: false, receiptUri: '' })
  const [submitting, setSubmitting] = useState(false)
  const [open, setOpen] = useState<FuelEntry | null>(null)
  const [attaching, setAttaching] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const hasData = useRef(false)

  const [q, setQ] = useState('')
  const [chip, setChip] = useState('all')
  const [win, setWin] = useState('')
  const [station, setStation] = useState('')
  const [sort, setSort] = useState('newest')

  const fetch = useCallback(async () => {
    const [ok, list] = await Promise.all([reachable(), getFuelEntries()])
    // No signal reads as an empty list from the API; keep the last one on screen.
    if (ok || !hasData.current) {
      setEntries(list)
      if (list.length) hasData.current = true
    }
    setFailed(!ok)
    setLoaded(true)
  }, [])
  useEffect(() => { fetch() }, [fetch])
  async function onRefresh() { setRefreshing(true); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); await fetch(); setRefreshing(false) }
  const retry = () => { Haptics.selectionAsync(); fetch() }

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
  const avgPrice = totalGallons > 0 ? totalSpent / totalGallons : 0
  const fleetCardEntries = entries.filter(e => e.fleet_card)
  const personalEntries = entries.filter(e => !e.fleet_card)

  const fleetTotal = fleetCardEntries.reduce((sum, e) => sum + (e.amount || 0), 0)

  const shown = useMemo(() => {
    const rows = entries.filter((e) =>
      (chip === 'all' || (chip === 'fleet' ? e.fleet_card : !e.fleet_card))
      && (!win || inWindow(e.date, win))
      && (!station || e.station === station)
      && matches(q, e.station, e.date ? dayLabel(toTime(e.date)) : null, e.amount.toFixed(2)))
    const time = (e: FuelEntry) => { const v = toTime(e.date); return Number.isNaN(v) ? 0 : v }
    const by: Record<string, (a: FuelEntry, b: FuelEntry) => number> = {
      newest: (a, b) => time(b) - time(a) || b.id - a.id,
      oldest: (a, b) => time(a) - time(b) || a.id - b.id,
      amount: (a, b) => b.amount - a.amount,
      price: (a, b) => a.price_per_gallon - b.price_per_gallon,
    }
    return [...rows].sort(by[sort] ?? by.newest)
  }, [entries, chip, win, station, q, sort])

  // Grouped by pay week (Monday start): fleet-card fuel comes off that week's pay.
  // Under a price or amount sort the order is the point, so there is one group.
  const groups = useMemo(() => {
    if (sort === 'amount' || sort === 'price') return [{ key: 'all', label: t('v5.fuel.allFills', 'All fill-ups'), items: shown }]
    const out: { key: string; label: string; items: FuelEntry[] }[] = []
    const at = new Map<string, number>()
    for (const e of shown) {
      const tm = toTime(e.date)
      const k = Number.isNaN(tm) ? 'none' : String(weekStart(tm))
      let i = at.get(k)
      if (i === undefined) {
        i = out.length
        at.set(k, i)
        out.push({ key: k, label: k === 'none' ? t('v5.fuel.noDate', 'No date') : t('v5.fuel.weekOf', 'Week of {{date}}', { date: dayLabel(Number(k)) }), items: [] })
      }
      out[i].items.push(e)
    }
    return out
  }, [shown, sort, t])

  const clear = () => { setQ(''); setChip('all'); setWin(''); setStation(''); setSort('newest') }

  /** Opens the camera; resolves to the photo's local uri, or null if cancelled or refused. */
  async function takePhoto(): Promise<string | null> {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    const { status } = await ImagePicker.requestCameraPermissionsAsync()
    if (status !== 'granted') { toast.info(t('fuel.cameraNeeded', 'Camera access is needed for receipt photos.')); return null }
    const result = await ImagePicker.launchCameraAsync({ quality: 0.8 })
    return !result.canceled && result.assets[0] ? result.assets[0].uri : null
  }

  async function captureReceipt() {
    const uri = await takePhoto()
    if (uri) {
      setForm({ ...form, receiptUri: uri })
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    }
  }

  /** Adds a receipt to a fill-up that was saved without one. */
  async function attachReceipt(entry: FuelEntry) {
    const uri = await takePhoto()
    if (!uri) return
    setAttaching(true)
    try {
      const { receipt_url } = await uploadFuelReceipt(entry.id, uri)
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      setOpen({ ...entry, receipt_url })
      toast.success(t('fuel.receiptSaved', 'Receipt saved'))
      fetch()
    } catch { toast.error(t('fuel.receiptFailed', 'Could not upload the receipt. Try again.')) }
    setAttaching(false)
  }

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: TAB_SCREEN_BOTTOM }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
      >
        <PageHeader
          title={t('fuel.title')}
          subtitle={loaded ? `${entries.length} ${t('fuel.fillUps').toLowerCase()}` : undefined}
          right={<IconButton icon={Plus} label={t('fuel.logPurchase')} onPress={() => setShowAdd(true)} />}
        />
        <StatRow items={[
          { value: loaded ? money(totalSpent) : '—', label: t('fuel.totalSpend') },
          { value: loaded ? totalGallons.toFixed(1) : '—', label: t('fuel.gallons') },
          { value: loaded && avgPrice > 0 ? money(avgPrice, { cents: true }) : '—', label: t('fuel.avgPerGal') },
        ]} />

        <SectionLabel action={t('fuel.manageCards')} onAction={() => router.push('/account/fuelcard')}>{t('fuel.fuelCard')}</SectionLabel>
        <Panel>
          <InfoRow label={t('fuel.fleetFills', 'Fleet card fill-ups')} value={String(fleetCardEntries.length)} />
          <InfoRow label={t('fuel.personalFills', 'Personal fill-ups')} value={String(personalEntries.length)} />
          <InfoRow label={t('fuel.fleetTotal', 'Fleet card total')} value={money(fleetTotal, { cents: true })} />
        </Panel>

        <SectionLabel>{t('fuel.fuelLog')}</SectionLabel>
        {failed && loaded && entries.length > 0 ? <StaleNotice onRetry={retry} /> : null}
        {!loaded ? (
          <ListSkeleton count={4} />
        ) : failed && entries.length === 0 ? (
          <Panel><ErrorRetry onRetry={retry} title={t('v5.fuel.errorTitle', 'Could not load your fill-ups')} /></Panel>
        ) : entries.length === 0 ? (
          <Panel>
            <EmptyState
              icon={Droplets}
              title={t('fuel.noEntries')}
              body={t('fuel.tapToLog')}
              action={<Button label={t('fuel.logPurchase')} variant="ghost" icon={Plus} onPress={() => setShowAdd(true)} style={{ marginTop: 10 }} />}
            />
          </Panel>
        ) : (
          <>
            <Toolbar
              search={{ value: q, onChange: setQ, placeholder: t('v5.fuel.search', 'Search station or date') }}
              chips={{
                value: chip,
                onChange: setChip,
                items: [
                  { key: 'all', label: t('v5.list.all', 'All'), count: entries.length },
                  { key: 'fleet', label: t('fuel.fleet', 'Fleet card'), count: fleetCardEntries.length },
                  { key: 'own', label: t('fuel.personalCard', 'Your own card'), count: personalEntries.length },
                ],
              }}
              sort={{
                value: sort,
                onChange: setSort,
                options: [
                  { value: 'newest', label: t('v5.list.newest', 'Newest first') },
                  { value: 'oldest', label: t('v5.list.oldest', 'Oldest first') },
                  { value: 'amount', label: t('v5.fuel.sortAmount', 'Biggest total') },
                  { value: 'price', label: t('v5.fuel.sortPrice', 'Cheapest per gallon') },
                ],
              }}
              filters={[
                {
                  key: 'win', label: t('v5.list.date', 'Date'), value: win, onChange: setWin,
                  options: [
                    { value: '', label: t('v5.list.anyTime', 'Any time') },
                    { value: 'past7', label: t('v5.list.past7', 'Last 7 days') },
                    { value: 'past30', label: t('v5.list.past30', 'Last 30 days') },
                    { value: 'past90', label: t('v5.list.past90', 'Last 90 days') },
                  ],
                },
                ...(entries.some((e) => e.station) ? [{
                  key: 'station', label: t('fuel.station', 'Station'), value: station, onChange: setStation,
                  options: optionsFrom(entries, (e) => e.station, t('v5.fuel.anyStation', 'Any station')),
                }] : []),
              ]}
              onClear={clear}
              shown={shown.length}
              total={entries.length}
            />
            {shown.length === 0 ? (
              <Panel><NoMatches onClear={clear} /></Panel>
            ) : groups.map((g, gi) => (
              <View key={g.key}>
                <GroupHeader
                  first={gi === 0}
                  label={g.label}
                  count={g.items.length}
                  trailing={money(g.items.reduce((sum, e) => sum + (e.amount || 0), 0), { cents: true })}
                />
                <Panel>
                  {g.items.map((entry, i) => (
                    <ListRow
                      key={entry.id || i}
                      leading={<IconTile icon={entry.fleet_card ? CreditCard : Fuel} tone={entry.fleet_card ? colors.accent : colors.textSecondary} />}
                      title={entry.station || `${entry.gallons.toFixed(1)} gal`}
                      trailing={<Text style={s.amount}>{money(entry.amount, { cents: true })}</Text>}
                      subtitle={[
                        entry.date ? dayLabel(toTime(entry.date)) : null,
                        entry.station ? `${entry.gallons.toFixed(1)} gal` : null,
                        entry.fleet_card ? t('fuel.fleet', 'Fleet card') : null,
                        entry.odometer_miles ? `${Math.round(entry.odometer_miles).toLocaleString('en-US')} mi` : null,
                      ].filter(Boolean).join(' · ') || '—'}
                      trailingSub={<Text style={s.rate}>{money(entry.price_per_gallon, { cents: true })}/gal</Text>}
                      onPress={() => { Haptics.selectionAsync(); setOpen(entry) }}
                      accessibilityLabel={t('fuel.openEntry', 'Fill-up details')}
                      chevron
                    />
                  ))}
                </Panel>
              </View>
            ))}
          </>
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
          <Field style={{ flex: 1 }} label={t('fuel.odometer', 'Odometer')} value={form.odometer} onChangeText={(v) => setForm({ ...form, odometer: v })} placeholder={t('fuel.odometerPlaceholder', 'Miles')} keyboardType="decimal-pad" />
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

      <Sheet
        visible={open !== null}
        eyebrow={open?.date ? dayLabel(toTime(open.date)) : t('fuel.title')}
        title={open ? `${open.gallons.toFixed(1)} gal · ${money(open.amount, { cents: true })}` : ''}
        onClose={() => setOpen(null)}
      >
        {open ? (
          <>
            <Panel>
              <InfoRow label={t('fuel.station', 'Station')} value={open.station || '—'} />
              <InfoRow label={t('fuel.gallons')} value={open.gallons.toFixed(1)} />
              <InfoRow label={t('fuel.pricePerGal', 'Price per gallon')} value={money(open.price_per_gallon, { cents: true })} />
              <InfoRow label={t('fuel.total', 'Total')} value={money(open.amount, { cents: true })} />
              <InfoRow label={t('fuel.odometer', 'Odometer')} value={open.odometer_miles ? `${Math.round(open.odometer_miles).toLocaleString('en-US')} mi` : '—'} />
              <InfoRow label={t('fuel.paidWith', 'Paid with')} value={open.fleet_card ? t('fuel.fleetCard', 'Fleet card') : t('fuel.personalCard', 'Your own card')} />
            </Panel>
            <Text style={s.payNote}>
              {open.fleet_card
                ? t('fuel.fleetNote', 'Fleet card fuel comes off your pay.')
                : t('fuel.personalNote', 'Fuel on your own card does not come off your pay.')}
            </Text>

            <SectionLabel>{t('fuel.receipt', 'Receipt')}</SectionLabel>
            {open.receipt_url ? (
              <>
                <Image source={{ uri: open.receipt_url }} style={s.receipt} resizeMode="contain" accessibilityLabel={t('fuel.receipt', 'Receipt')} />
                <Button
                  style={{ marginTop: 10 }}
                  variant="ghost"
                  icon={ExternalLink}
                  label={t('fuel.openReceipt', 'Open full size')}
                  onPress={() => { if (open.receipt_url) Linking.openURL(open.receipt_url) }}
                />
              </>
            ) : (
              <Panel>
                <ListRow
                  leading={<IconTile icon={Camera} tone={colors.accent} />}
                  title={attaching ? t('fuel.uploading', 'Uploading…') : t('fuel.addReceipt', 'Add a receipt photo')}
                  subtitle={t('fuel.noReceipt', 'No receipt yet')}
                  onPress={attaching ? undefined : () => attachReceipt(open)}
                  chevron
                />
              </Panel>
            )}
          </>
        ) : null}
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
  big: { minHeight: 56, borderRadius: 16 },
  payNote: { fontSize: textSize.secondary, color: colors.textMuted, marginTop: 8, marginHorizontal: 4 },
  receipt: { width: '100%', height: 360, borderRadius: 16, backgroundColor: colors.panel },
})
