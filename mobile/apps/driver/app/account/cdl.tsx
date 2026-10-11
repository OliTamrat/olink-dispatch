import { colors, fonts } from '../../lib/theme';
import { useEffect, useState } from 'react'
import { View, StyleSheet, ScrollView } from 'react-native';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import { IdCard } from 'lucide-react-native'
import { Screen, BackBar, Eyebrow, Panel, InfoRow, Notice, EmptyState, GUTTER } from '../../components/ui'
import { getDriverProfile, type DriverProfile } from '@/lib/api'
import { dateLocale } from '@/lib/format'

export default function CdlScreen() {
  const insets = useSafeAreaInsets()
  const { t } = useTranslation()
  const [profile, setProfile] = useState<DriverProfile | null>(null)

  useEffect(() => { getDriverProfile().then(p => { if (p) setProfile(p) }) }, [])

  const expiryDate = profile?.cdl_expiry ? new Date(profile.cdl_expiry) : null
  const isExpired = expiryDate ? expiryDate < new Date() : false
  const daysUntilExpiry = expiryDate ? Math.ceil((expiryDate.getTime() - Date.now()) / 86400000) : null

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: 60 }}>
        <BackBar label={t('cdl.title')} />
        {profile?.cdl_number ? (
          <>
            <View style={s.hero}>
              <Eyebrow>{t('cdl.commercialLicense')}</Eyebrow>
              <Text style={s.number}>{profile.cdl_number}</Text>
            </View>
            {isExpired ? <Notice tone="error">{t('cdl.cdlExpired')}</Notice> : null}
            {daysUntilExpiry !== null && daysUntilExpiry > 0 && daysUntilExpiry < 90 ? (
              <Notice>{t('cdl.cdlExpiresSoon', { days: daysUntilExpiry })}</Notice>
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
