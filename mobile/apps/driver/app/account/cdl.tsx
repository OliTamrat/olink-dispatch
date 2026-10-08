import { colors } from '../../lib/theme';
import { useEffect, useState } from 'react'
import { View, StyleSheet, ScrollView, Pressable } from 'react-native';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, IdCard, MapPin, Calendar, AlertTriangle } from 'lucide-react-native'
import { getDriverProfile, type DriverProfile } from '@/lib/api'

function Row({ icon: Icon, label, value, valueColor }: { icon: any; label: string; value: string; valueColor?: string }) {
  return (
    <View style={s.row}>
      <Icon size={18} color={colors.textMuted} />
      <View style={{ flex: 1 }}>
        <Text style={s.rowLabel}>{label}</Text>
        <Text style={[s.rowValue, valueColor ? { color: valueColor } : {}]}>{value}</Text>
      </View>
    </View>
  )
}

export default function CdlScreen() {
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { t } = useTranslation()
  const [profile, setProfile] = useState<DriverProfile | null>(null)

  useEffect(() => { getDriverProfile().then(p => { if (p) setProfile(p) }) }, [])

  const expiryDate = profile?.cdl_expiry ? new Date(profile.cdl_expiry) : null
  const isExpired = expiryDate ? expiryDate < new Date() : false
  const daysUntilExpiry = expiryDate ? Math.ceil((expiryDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24)) : null

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} style={s.backBtn}>
          <ChevronLeft size={22} color={colors.textPrimary} />
        </Pressable>
        <Text style={s.title}>{t('cdl.title')}</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 60 }}>
        {/* CDL card */}
        <View style={s.cdlCard}>
          <View style={s.cdlIcon}>
            <IdCard size={32} color={colors.brandLight} />
          </View>
          <Text style={s.cdlTitle}>{t('cdl.commercialLicense')}</Text>
          {profile?.cdl_number ? (
            <Text style={s.cdlNumber}>{profile.cdl_number}</Text>
          ) : (
            <Text style={s.noCdl}>{t('cdl.noCdlOnFile')}</Text>
          )}
        </View>

        {profile?.cdl_number && (
          <View style={s.card}>
            <Row icon={IdCard} label={t('cdl.licenseNumber')} value={profile.cdl_number} />
            <View style={s.divider} />
            <Row icon={MapPin} label={t('cdl.issuingState')} value={profile.cdl_state || '--'} />
            <View style={s.divider} />
            <Row
              icon={isExpired ? AlertTriangle : Calendar}
              label={t('cdl.expirationDate')}
              value={expiryDate ? expiryDate.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }) : '--'}
              valueColor={isExpired ? colors.error : daysUntilExpiry && daysUntilExpiry < 90 ? colors.warning : undefined}
            />
          </View>
        )}

        {isExpired && (
          <View style={s.warningCard}>
            <AlertTriangle size={18} color={colors.error} />
            <Text style={s.warningText}>{t('cdl.cdlExpired')}</Text>
          </View>
        )}

        {daysUntilExpiry !== null && daysUntilExpiry > 0 && daysUntilExpiry < 90 && (
          <View style={[s.warningCard, { backgroundColor: 'rgba(245,158,11,0.08)', borderColor: 'rgba(245,158,11,0.2)' }]}>
            <AlertTriangle size={18} color={colors.warning} />
            <Text style={[s.warningText, { color: colors.warning }]}>
              {t('cdl.cdlExpiresSoon', { days: daysUntilExpiry })}
            </Text>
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
  cdlCard: { alignItems: 'center', paddingVertical: 36, gap: 12, backgroundColor: colors.card, borderRadius: 20, marginBottom: 20, borderWidth: 0.5, borderColor: colors.border },
  cdlIcon: { width: 72, height: 72, borderRadius: 22, backgroundColor: 'rgba(124,58,237,0.12)', alignItems: 'center', justifyContent: 'center' },
  cdlTitle: { fontSize: 14, color: colors.textSecondary, fontWeight: '600', letterSpacing: 0.3 },
  cdlNumber: { fontSize: 28, fontWeight: '800', color: colors.textPrimary, letterSpacing: 1 },
  noCdl: { fontSize: 16, color: colors.textMuted },
  card: { backgroundColor: colors.card, borderRadius: 16, overflow: 'hidden', borderWidth: 0.5, borderColor: colors.border, marginBottom: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18 },
  rowLabel: { fontSize: 13, color: colors.textSecondary, fontWeight: '600', letterSpacing: 0.3 },
  rowValue: { fontSize: 16, color: colors.textPrimary, fontWeight: '600', marginTop: 2 },
  divider: { height: 0.5, backgroundColor: colors.border, marginLeft: 50 },
  warningCard: { flexDirection: 'row', gap: 12, backgroundColor: 'rgba(239,68,68,0.08)', borderRadius: 14, padding: 16, borderWidth: 0.5, borderColor: 'rgba(239,68,68,0.2)' },
  warningText: { fontSize: 14, color: colors.error, flex: 1, lineHeight: 20 },
})
