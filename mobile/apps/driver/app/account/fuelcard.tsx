import { colors } from '../../lib/theme';
import { useState, useEffect } from 'react'
import { View, StyleSheet, Pressable, ScrollView, TextInput, Alert } from 'react-native';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import * as SecureStore from 'expo-secure-store'
import { CameraView, useCameraPermissions } from 'expo-camera'
import { useTranslation } from 'react-i18next'
import {
  ChevronLeft, CreditCard, ScanLine, Edit3, Trash2, Plus, Check, X,
} from 'lucide-react-native'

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
  const router = useRouter()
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
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} style={s.backBtn}>
          <ChevronLeft size={22} color={colors.textPrimary} />
        </Pressable>
        <Text style={s.title}>{t('fuelcard.title')}</Text>
        <Pressable onPress={() => { Haptics.selectionAsync(); setShowAdd(!showAdd) }} style={s.addHeaderBtn}>
          {showAdd ? <X size={18} color={colors.textPrimary} /> : <Plus size={18} color={colors.textPrimary} />}
        </Pressable>
      </View>

      {/* Scanner overlay */}
      {showScanner && (
        <View style={s.scannerWrap}>
          <CameraView
            style={s.scanner}
            barcodeScannerSettings={{ barcodeTypes: ['code128', 'code39', 'ean13', 'qr'] }}
            onBarcodeScanned={({ data }) => handleBarcode(data)}
          />
          <View style={s.scannerOverlay}>
            <View style={s.scanFrame} />
            <Text style={s.scanText}>{t('fuelcard.scanCardText')}</Text>
            <Pressable onPress={() => setShowScanner(false)} style={s.scanCancelBtn}>
              <Text style={s.scanCancelText}>{t('common.cancel')}</Text>
            </Pressable>
          </View>
        </View>
      )}

      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 60 }}>
        {/* Add card form */}
        {showAdd && (
          <View style={s.formCard}>
            <Text style={s.formTitle}>{t('fuelcard.addFuelCard')}</Text>

            {/* Scan button */}
            <Pressable style={s.scanBtn} onPress={async () => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
              if (!permission?.granted) {
                const result = await requestPermission()
                if (!result.granted) { Alert.alert(t('fuelcard.cameraRequired'), t('fuelcard.cameraNeeded')); return }
              }
              setShowScanner(true)
            }}>
              <ScanLine size={20} color={colors.warning} />
              <Text style={s.scanBtnText}>{t('fuelcard.scanCardBarcode')}</Text>
            </Pressable>

            <Text style={s.formLabel}>{t('fuelcard.cardProvider')}</Text>
            <View style={s.providerRow}>
              {PROVIDERS.map(p => (
                <Pressable key={p} onPress={() => { Haptics.selectionAsync(); setForm({ ...form, provider: p }) }}
                  style={[s.providerChip, form.provider === p && s.providerChipActive]}>
                  <Text style={[s.providerChipText, form.provider === p && s.providerChipTextActive]}>{p}</Text>
                </Pressable>
              ))}
            </View>

            <Text style={s.formLabel}>{t('fuelcard.cardNumber')}</Text>
            <TextInput value={form.number} onChangeText={v => setForm({ ...form, number: v })}
              placeholder={t('fuelcard.enterOrScan')} placeholderTextColor={colors.textMuted}
              keyboardType="number-pad" style={s.input} />

            <Text style={s.formLabel}>{t('fuelcard.cardName')}</Text>
            <TextInput value={form.name} onChangeText={v => setForm({ ...form, name: v })}
              placeholder={t('fuelcard.cardNamePlaceholder')} placeholderTextColor={colors.textMuted} style={s.input} />

            <Pressable onPress={addCard} style={s.saveBtn}>
              <Check size={18} color={colors.black} />
              <Text style={s.saveBtnText}>{t('fuelcard.addCard')}</Text>
            </Pressable>
          </View>
        )}

        {/* Cards list */}
        <Text style={s.sectionTitle}>{t('fuelcard.yourFuelCards')}</Text>
        {cards.length === 0 ? (
          <View style={s.empty}>
            <View style={s.emptyIcon}><CreditCard size={32} color={colors.textMuted} strokeWidth={1.5} /></View>
            <Text style={s.emptyTitle}>{t('fuelcard.noFuelCards')}</Text>
            <Text style={s.emptySub}>{t('fuelcard.addFleetCard')}</Text>
          </View>
        ) : cards.map(card => (
          <Pressable key={card.id} onPress={() => setDefault(card.id)} style={s.cardItem}>
            {/* Mini card visual */}
            <View style={[s.miniCard, card.isDefault && s.miniCardDefault]}>
              <Text style={s.miniCardProvider}>{card.provider}</Text>
              <Text style={s.miniCardNum}>**** {card.number.slice(-4)}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.cardName}>{card.name}</Text>
              <Text style={s.cardNum}>{card.number.replace(/(.{4})/g, '$1 ').trim()}</Text>
              {card.isDefault && (
                <View style={s.defaultBadge}><Text style={s.defaultBadgeText}>{t('fuelcard.default')}</Text></View>
              )}
            </View>
            <Pressable onPress={() => deleteCard(card.id)} hitSlop={12}>
              <Trash2 size={18} color={colors.error} />
            </Pressable>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12 },
  backBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '700', color: colors.textPrimary },
  addHeaderBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.warning, alignItems: 'center', justifyContent: 'center' },

  // Scanner
  scannerWrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 100 },
  scanner: { flex: 1 },
  scannerOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.6)' },
  scanFrame: { width: 280, height: 180, borderWidth: 2, borderColor: colors.warning, borderRadius: 16 },
  scanText: { fontSize: 16, color: colors.textPrimary, fontWeight: '600', marginTop: 24 },
  scanCancelBtn: { marginTop: 32, paddingHorizontal: 32, paddingVertical: 14, backgroundColor: colors.border, borderRadius: 12 },
  scanCancelText: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },

  // Form
  formCard: { backgroundColor: colors.card, borderRadius: 18, padding: 18, marginTop: 8, marginBottom: 20, gap: 14, borderWidth: 0.5, borderColor: colors.border },
  formTitle: { fontSize: 18, fontWeight: '700', color: colors.textPrimary },
  formLabel: { fontSize: 13, fontWeight: '600', color: colors.textSecondary },
  input: { height: 48, borderRadius: 12, paddingHorizontal: 14, fontSize: 16, color: colors.textPrimary, backgroundColor: colors.border, borderWidth: 0.5, borderColor: '#3F3F46' },
  scanBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, height: 52, borderRadius: 14, backgroundColor: 'rgba(245,158,11,0.08)', borderWidth: 1, borderColor: 'rgba(245,158,11,0.2)' },
  scanBtnText: { fontSize: 16, fontWeight: '700', color: colors.warning },
  providerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  providerChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, backgroundColor: colors.border, borderWidth: 1, borderColor: colors.border },
  providerChipActive: { backgroundColor: 'rgba(245,158,11,0.12)', borderColor: colors.warning },
  providerChipText: { fontSize: 14, fontWeight: '600', color: colors.textSecondary },
  providerChipTextActive: { color: colors.warning },
  saveBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 52, borderRadius: 14, backgroundColor: colors.warning },
  saveBtnText: { fontSize: 17, fontWeight: '800', color: colors.black },

  // Section
  sectionTitle: { fontSize: 11, fontWeight: '700', color: colors.textSecondary, letterSpacing: 1.5, marginBottom: 10, marginTop: 8 },

  // Empty
  empty: { alignItems: 'center', paddingVertical: 40, gap: 10 },
  emptyIcon: { width: 64, height: 64, borderRadius: 20, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  emptyTitle: { fontSize: 17, fontWeight: '600', color: colors.textSecondary },
  emptySub: { fontSize: 14, color: colors.textMuted },

  // Card items
  cardItem: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.card, borderRadius: 16, padding: 16, marginBottom: 10, borderWidth: 0.5, borderColor: colors.border },
  miniCard: { width: 56, height: 38, borderRadius: 8, backgroundColor: colors.border, padding: 6, justifyContent: 'space-between' },
  miniCardDefault: { backgroundColor: colors.warning },
  miniCardProvider: { fontSize: 7, fontWeight: '700', color: colors.textSecondary, letterSpacing: 0.5 },
  miniCardNum: { fontSize: 9, fontWeight: '600', color: colors.textPrimary },
  cardName: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  cardNum: { fontSize: 14, color: colors.textSecondary, marginTop: 2, letterSpacing: 1 },
  defaultBadge: { backgroundColor: 'rgba(245,158,11,0.12)', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 4, alignSelf: 'flex-start', marginTop: 4 },
  defaultBadgeText: { fontSize: 9, fontWeight: '700', color: colors.warning, letterSpacing: 0.5 },
})
