import { colors, fonts } from '../../lib/theme';
import { useEffect, useState } from 'react'
import { View, StyleSheet, ScrollView } from 'react-native';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import { Truck } from 'lucide-react-native'
import { Screen, BackBar, Eyebrow, Panel, InfoRow, EmptyState, GUTTER } from '../../components/ui'
import { getDriverProfile, type DriverProfile } from '@/lib/api'
import { ListSkeleton, ErrorRetry } from '@/components/ListKit'

export default function TruckScreen() {
  const insets = useSafeAreaInsets()
  const { t } = useTranslation()
  const [profile, setProfile] = useState<DriverProfile | null>(null)

  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const fetchProfile = () => getDriverProfile().then(p => { if (p) setProfile(p); setFailed(!p); setLoaded(true) })
  useEffect(() => { fetchProfile() }, [])

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: insets.bottom + 40 }}>
        <BackBar label={t('truck.title')} />
        {!loaded ? (
          <View style={{ marginTop: 14, gap: 14 }}><View style={sk.hero} /><ListSkeleton count={3} /></View>
        ) : failed && !profile ? (
          <Panel><ErrorRetry onRetry={fetchProfile} /></Panel>
        ) : profile?.truck_unit ? (
          <>
            <View style={s.hero}>
              <Eyebrow>{t('truck.unitNumber')}</Eyebrow>
              <Text style={s.unit} numberOfLines={1} adjustsFontSizeToFit>{profile.truck_unit}</Text>
            </View>
            <Panel>
              <InfoRow label={t('truck.unitNumber')} value={profile.truck_unit} mono />
              <InfoRow label={t('truck.status')} value={t('truck.active')} valueColor={colors.success} />
            </Panel>
          </>
        ) : (
          <EmptyState icon={Truck} title={t('truck.noTruckAssigned')} body={t('truck.contactForAssignment')} />
        )}
      </ScrollView>
    </Screen>
  )
}

const s = StyleSheet.create({
  hero: { gap: 6, marginTop: 14, marginBottom: 18 },
  unit: { fontFamily: fonts.mono, fontSize: 44, color: colors.textPrimary, letterSpacing: 1 },
})

const sk = StyleSheet.create({
  hero: { height: 64, width: '60%', borderRadius: 12, backgroundColor: colors.panel },
})
