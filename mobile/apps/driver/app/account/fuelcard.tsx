import { textSize, colors, fonts } from '../../lib/theme';
import { Screen, BackBar, PageHeader, IconButton, Panel, ListRow, IconTile, Field, Chips, Button, Sheet, EmptyState, GUTTER } from '../../components/ui';
import { useState, useEffect } from 'react'
import { View, StyleSheet, Pressable, ScrollView, Alert } from 'react-native';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import * as SecureStore from 'expo-secure-store'
import { CameraView, useCameraPermissions } from 'expo-camera'
import { useTranslation } from 'react-i18next'
import { CreditCard, ScanLine, Trash2, Plus, Check } from 'lucide-react-native'
import { GroupHeader } from '@/components/ListKit'

const CARD_KEY = 'olink_fuel_cards'

interface FuelCard {
  id: string
  name: string
  number: string
  provider: string
  isDefault: boolean
}

const PROVIDERS = ['EFS', 'Comdata', 'WEX', 'Fleet One', 'T-Chek', 'Other']

export default function FuelCardScreen() {
  const insets = useSafeAreaInsets()
  const { t } = useTranslation()
  const [cards, setCards] = useState<FuelCard[]>([])
  const [showAdd, setShowAdd] = useState(false)
  const [showScanner, setShowScanner] = useState(false)
  const [form, setForm] = useState({ name: '', number: '', provider: 'EFS' })
  const [permission, requestPermission] = useCameraPermissions()

  useEffect(() => {
    SecureStore.getItemAsync(CARD_KEY).then(data => {
      if (data) setCards(JSON.parse(data))
    }).catch(() => {})
  }, [])

  async function saveCards(updated: FuelCard[]) {
    setCards(updated)
    await SecureStore.setItemAsync(CARD_KEY, JSON.stringify(updated))
  }

  async function addCard() {
    if (!form.number.trim()) { Alert.alert(t('common.error'), t('fuelcard.cardNumberRequired')); return }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    const newCard: FuelCard = {
      id: Date.now().toString(),
      name: form.name || `${form.provider} Card`,
      number: form.number.trim(),
      provider: form.provider,
      isDefault: cards.length === 0,
    }
    await saveCards([...cards, newCard])
    setForm({ name: '', number: '', provider: 'EFS' })
    setShowAdd(false)
  }

  function deleteCard(id: string) {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    Alert.alert(t('fuelcard.removeCard'), t('fuelcard.removeCardConfirm'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('fuelcard.remove'), style: 'destructive', onPress: async () => {
        await saveCards(cards.filter(c => c.id !== id))
      }},
    ])
  }

  async function setDefault(id: string) {
    Haptics.selectionAsync()
    await saveCards(cards.map(c => ({ ...c, isDefault: c.id === id })))
  }

  function handleBarcode(data: string) {
    setShowScanner(false)
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    setForm({ ...form, number: data })
    setShowAdd(true)
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: insets.bottom + 40 }}>
        <BackBar label={t('fuelcard.title')} />
        <PageHeader
          title={t('fuelcard.title')}
          subtitle={t('fuelcard.storedOnPhone', 'Card numbers are kept encrypted on this phone only.')}
          right={<IconButton icon={Plus} label={t('fuelcard.addFuelCard')} onPress={() => setShowAdd(true)} />}
        />

        <GroupHeader first label={t('fuelcard.yourFuelCards')} count={cards.length} />
        {cards.length === 0 ? (
          <Panel>
            <EmptyState
              icon={CreditCard}
              title={t('fuelcard.noFuelCards')}
              body={t('fuelcard.addFleetCard')}
              action={<Button label={t('fuelcard.addFuelCard')} variant="ghost" icon={Plus} onPress={() => setShowAdd(true)} style={{ marginTop: 10 }} />}
            />
          </Panel>
        ) : (
          <Panel>
            {cards.map((card) => (
              <ListRow
                key={card.id}
                leading={<IconTile icon={CreditCard} tone={card.isDefault ? colors.accent : colors.textSecondary} />}
                title={card.name}
                subtitle={`${card.provider} · •••• ${card.number.slice(-4)}`}
                trailing={(
                  <Pressable accessibilityRole="button" accessibilityLabel={t('fuelcard.removeCard')} onPress={() => deleteCard(card.id)} hitSlop={14}>
                    <Trash2 size={17} color={colors.textMuted} />
                  </Pressable>
                )}
                trailingSub={card.isDefault ? <Text style={s.default}>{t('fuelcard.default')}</Text> : undefined}
                onPress={() => setDefault(card.id)}
                accessibilityLabel={`${card.name}, ${t('fuelcard.setDefault', 'set as default')}`}
              />
            ))}
          </Panel>
        )}
      </ScrollView>

      <Sheet
        visible={showAdd && !showScanner}
        eyebrow={t('fuelcard.title')}
        title={t('fuelcard.addFuelCard')}
        onClose={() => setShowAdd(false)}
        footer={<Button size="lg" icon={Check} label={t('fuelcard.addCard')} onPress={addCard} />}
      >
        <Button
          variant="ghost"
          icon={ScanLine}
          label={t('fuelcard.scanCardBarcode')}
          style={{ marginTop: 4 }}
          onPress={async () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
            if (!permission?.granted) {
              const result = await requestPermission()
              if (!result.granted) { Alert.alert(t('fuelcard.cameraRequired'), t('fuelcard.cameraNeeded')); return }
            }
            setShowScanner(true)
          }}
        />
        <Text style={s.label}>{t('fuelcard.cardProvider')}</Text>
        <Chips value={form.provider} onChange={(p) => setForm({ ...form, provider: p })} options={PROVIDERS.map((p) => ({ key: p, label: p }))} />
        <Field label={t('fuelcard.cardNumber')} value={form.number} onChangeText={(v) => setForm({ ...form, number: v })} placeholder={t('fuelcard.enterOrScan')} keyboardType="number-pad" />
        <Field label={t('fuelcard.cardName')} value={form.name} onChangeText={(v) => setForm({ ...form, name: v })} placeholder={t('fuelcard.cardNamePlaceholder')} />
      </Sheet>

      {showScanner ? (
        <View style={s.scannerWrap}>
          <CameraView
            style={StyleSheet.absoluteFill}
            barcodeScannerSettings={{ barcodeTypes: ['code128', 'code39', 'ean13', 'qr'] }}
            onBarcodeScanned={({ data }) => handleBarcode(data)}
          />
          <View style={s.scanOverlay}>
            <View style={s.scanFrame} />
            <Text style={s.scanText}>{t('fuelcard.scanCardText')}</Text>
            <Button label={t('common.cancel')} variant="secondary" onPress={() => setShowScanner(false)} style={{ paddingHorizontal: 28 }} />
          </View>
        </View>
      ) : null}
    </Screen>
  )
}

const s = StyleSheet.create({
  default: { fontSize: textSize.secondary, color: colors.accent },
  label: { fontSize: textSize.secondary, color: colors.textMuted, marginTop: 14, marginBottom: 6 },
  scannerWrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.black, zIndex: 50 },
  scanOverlay: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 22 },
  scanFrame: { width: 260, height: 160, borderRadius: 16, borderWidth: 2, borderColor: colors.accent },
  scanText: { fontFamily: fonts.display, fontSize: 22, color: colors.white, textAlign: 'center', paddingHorizontal: 32 },
})
