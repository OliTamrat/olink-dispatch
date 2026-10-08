import { colors } from '../../lib/theme';
import { useEffect, useState } from 'react'
import { View, StyleSheet, ScrollView, Pressable } from 'react-native';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, Truck, Hash } from 'lucide-react-native'
import { getDriverProfile, type DriverProfile } from '@/lib/api'

export default function TruckScreen() {
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { t } = useTranslation()
  const [profile, setProfile] = useState<DriverProfile | null>(null)

  useEffect(() => { getDriverProfile().then(p => { if (p) setProfile(p) }) }, [])

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} style={s.backBtn}>
          <ChevronLeft size={22} color={colors.textPrimary} />
        </Pressable>
        <Text style={s.title}>{t('truck.title')}</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 60 }}>
        <View style={s.truckCard}>
          <View style={s.truckIcon}>
            <Truck size={36} color={colors.brandLight} />
          </View>
          {profile?.truck_unit ? (
            <>
              <Text style={s.unitLabel}>{t('truck.unitNumber')}</Text>
              <Text style={s.unitNumber}>{profile.truck_unit}</Text>
            </>
          ) : (
            <>
              <Text style={s.noTruck}>{t('truck.noTruckAssigned')}</Text>
              <Text style={s.noTruckSub}>{t('truck.contactForAssignment')}</Text>
            </>
          )}
        </View>

        {profile?.truck_unit && (
          <View style={s.infoCard}>
            <View style={s.infoRow}>
              <Hash size={18} color={colors.textMuted} />
              <View style={{ flex: 1 }}>
                <Text style={s.infoLabel}>{t('truck.unitNumber')}</Text>
                <Text style={s.infoValue}>{profile.truck_unit}</Text>
              </View>
            </View>
            <View style={s.divider} />
            <View style={s.infoRow}>
              <Truck size={18} color={colors.textMuted} />
              <View style={{ flex: 1 }}>
                <Text style={s.infoLabel}>{t('truck.status')}</Text>
                <Text style={[s.infoValue, { color: colors.success }]}>{t('truck.active')}</Text>
              </View>
            </View>
          </View>
        )}
      </ScrollView>
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12 },
  backBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '700', color: colors.textPrimary },
  truckCard: { alignItems: 'center', paddingVertical: 40, gap: 12, backgroundColor: colors.card, borderRadius: 20, marginBottom: 20, borderWidth: 0.5, borderColor: colors.border },
  truckIcon: { width: 80, height: 80, borderRadius: 24, backgroundColor: 'rgba(124,58,237,0.12)', alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  unitLabel: { fontSize: 12, color: colors.textSecondary, fontWeight: '700', letterSpacing: 1.5 },
  unitNumber: { fontSize: 36, fontWeight: '800', color: colors.textPrimary, letterSpacing: 2 },
  noTruck: { fontSize: 18, fontWeight: '600', color: colors.textMuted },
  noTruckSub: { fontSize: 14, color: colors.textMuted, textAlign: 'center', paddingHorizontal: 40 },
  infoCard: { backgroundColor: colors.card, borderRadius: 16, overflow: 'hidden', borderWidth: 0.5, borderColor: colors.border },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18 },
  infoLabel: { fontSize: 13, color: colors.textSecondary, fontWeight: '600', letterSpacing: 0.3 },
  infoValue: { fontSize: 16, color: colors.textPrimary, fontWeight: '600', marginTop: 2 },
  divider: { height: 0.5, backgroundColor: colors.border, marginLeft: 50 },
})
