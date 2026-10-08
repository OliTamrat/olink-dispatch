import { colors, fonts } from '../../lib/theme';
import { useEffect, useState } from 'react'
import { View, StyleSheet, ScrollView } from 'react-native';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import { Truck } from 'lucide-react-native'
import { Screen, BackBar, Eyebrow, Panel, InfoRow, EmptyState, GUTTER } from '../../components/ui'
import { getDriverProfile, type DriverProfile } from '@/lib/api'

export default function TruckScreen() {
  const insets = useSafeAreaInsets()
  const { t } = useTranslation()
  const [profile, setProfile] = useState<DriverProfile | null>(null)

  useEffect(() => { getDriverProfile().then(p => { if (p) setProfile(p) }) }, [])

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: 60 }}>
        <BackBar label={t('truck.title')} />
        {profile?.truck_unit ? (
          <>
            <View style={s.hero}>
              <Eyebrow>{t('truck.unitNumber')}</Eyebrow>
              <Text style={s.unit}>{profile.truck_unit}</Text>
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
