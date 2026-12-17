import { colors, fonts } from '../../lib/theme';
import { useEffect, useState } from 'react'
import { View, StyleSheet, ScrollView } from 'react-native';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import { IdCard } from 'lucide-react-native'
import { Screen, BackBar, Eyebrow, Panel, InfoRow, Notice, EmptyState, GUTTER } from '../../components/ui'
import { getDriverProfile, type DriverProfile } from '@/lib/api'
import { ListSkeleton, ErrorRetry } from '@/components/ListKit'
import { dateLocale, calendarDate, daysUntil } from '@/lib/format'

export default function CdlScreen() {
  const insets = useSafeAreaInsets()
  const { t } = useTranslation()
  const [profile, setProfile] = useState<DriverProfile | null>(null)

  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const fetchProfile = () => getDriverProfile().then(p => { if (p) setProfile(p); setFailed(!p); setLoaded(true) })
  useEffect(() => { fetchProfile() }, [])

  // A CDL is good through its expiry day, in the driver's own time zone.
  const expiryDate = profile?.cdl_expiry ? calendarDate(profile.cdl_expiry) : null
  const daysUntilExpiry = expiryDate ? daysUntil(expiryDate) : null
  const isExpired = daysUntilExpiry !== null && daysUntilExpiry < 0

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: insets.bottom + 40 }}>
        <BackBar label={t('cdl.title')} />
        {!loaded ? (
          <View style={{ marginTop: 14, gap: 14 }}><View style={sk.hero} /><ListSkeleton count={3} /></View>
        ) : failed && !profile ? (
          <Panel><ErrorRetry onRetry={fetchProfile} /></Panel>
        ) : profile?.cdl_number ? (
          <>
            <View style={s.hero}>
              <Eyebrow>{t('cdl.commercialLicense')}</Eyebrow>
              <Text style={s.number}>{profile.cdl_number}</Text>
            </View>
            {isExpired ? <Notice tone="error">{t('cdl.cdlExpired')}</Notice> : null}
            {daysUntilExpiry !== null && daysUntilExpiry >= 0 && daysUntilExpiry < 90 ? (
              <Notice>{daysUntilExpiry === 0 ? t('cdl.cdlExpiresToday') : t('cdl.cdlExpiresSoon', { count: daysUntilExpiry, days: daysUntilExpiry })}</Notice>
            ) : null}
            <Panel>
              <InfoRow label={t('cdl.licenseNumber')} value={profile.cdl_number} mono />
              <InfoRow label={t('cdl.issuingState')} value={profile.cdl_state || '—'} />
              <InfoRow
                label={t('cdl.expirationDate')}
                value={expiryDate ? expiryDate.toLocaleDateString(dateLocale(), { year: 'numeric', month: 'long', day: 'numeric' }) : '—'}
                valueColor={isExpired ? colors.error : daysUntilExpiry !== null && daysUntilExpiry < 90 ? colors.warning : undefined}
              />
            </Panel>
          </>
        ) : (
          <EmptyState icon={IdCard} title={t('cdl.noCdlOnFile')} body={t('cdl.askDispatch', 'Ask your dispatcher to add your CDL details.')} />
        )}
      </ScrollView>
    </Screen>
  )
}

const s = StyleSheet.create({
  hero: { gap: 6, marginTop: 14, marginBottom: 18 },
  number: { fontFamily: fonts.mono, fontSize: 30, color: colors.textPrimary, letterSpacing: 0.8 },
})

const sk = StyleSheet.create({
  hero: { height: 64, width: '60%', borderRadius: 12, backgroundColor: colors.panel },
})
