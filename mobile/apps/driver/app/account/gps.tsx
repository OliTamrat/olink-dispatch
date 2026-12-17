import { textSize, leading, colors } from '../../lib/theme';
import { Screen, BackBar, PageHeader, SectionLabel, Panel, IconTile, GUTTER } from '../../components/ui';
import { useState, useEffect } from 'react'
import { View, StyleSheet, Pressable, Switch, ScrollView, Alert } from 'react-native';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import * as Location from 'expo-location'
import { useTranslation } from 'react-i18next'
import { MapPin, Shield, Clock } from 'lucide-react-native'

export default function GpsScreen() {
  const insets = useSafeAreaInsets()
  const { t } = useTranslation()
  const [locationEnabled, setLocationEnabled] = useState(false)

  useEffect(() => {
    Location.getForegroundPermissionsAsync().then(({ status }) => {
      setLocationEnabled(status === 'granted')
    })
  }, [])

  async function toggleLocation() {
    Haptics.selectionAsync()
    if (!locationEnabled) {
      const { status } = await Location.requestForegroundPermissionsAsync()
      setLocationEnabled(status === 'granted')
      if (status !== 'granted') {
        Alert.alert(t('gps.permissionRequired'), t('gps.locationNeeded'))
      }
    } else {
      Alert.alert(t('gps.locationSharingAlert'), t('gps.disableInSettings'))
    }
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: insets.bottom + 40 }}>
        <BackBar label={t('gps.title')} />
        <PageHeader
          eyebrow={t('gps.title')}
          title={locationEnabled ? t('gps.locationEnabled') : t('gps.locationDisabled')}
          subtitle={locationEnabled ? t('gps.dispatcherCanSee') : t('gps.enableToReceive')}
        />

        <SectionLabel style={{ marginTop: 0 }}>{t('gps.locationSettings')}</SectionLabel>
        <Panel>
          <View style={s.row}>
            <IconTile icon={MapPin} tone={locationEnabled ? colors.success : colors.textMuted} />
            <View style={{ flex: 1 }}>
              <Text style={s.label}>{t('gps.locationSharing')}</Text>
              <Text style={s.sub}>{t('gps.locationSharingSub')}</Text>
            </View>
            <Switch value={locationEnabled} onValueChange={toggleLocation} trackColor={{ false: colors.border, true: colors.accent }} thumbColor={colors.white} accessibilityLabel={t('gps.locationSharing')} />
          </View>
          {/* Location is read only while the app is open (foreground permission,
              every 60 s from Home). Say exactly that — App Review compares this
              screen with the permission the app asks for. */}
          <InfoItem icon={Clock} title={t('gps.foregroundOnly')} body={t('gps.foregroundOnlySub')} />
        </Panel>

        <SectionLabel>{t('gps.howWeUse')}</SectionLabel>
        <Panel>
          <InfoItem icon={MapPin} title={t('gps.navigation')} body={t('gps.navigationBody')} />
          <InfoItem icon={Shield} title={t('gps.dispatchTracking')} body={t('gps.dispatchTrackingBody')} />
          <InfoItem icon={Clock} title={t('gps.dataRetention')} body={t('gps.dataRetentionBody')} />
        </Panel>
      </ScrollView>
    </Screen>
  )
}

function InfoItem({ icon, title, body }: { icon: React.ComponentType<{ size?: number; color?: string }>; title: string; body: string }) {
  return (
    <View style={s.row}>
      <IconTile icon={icon} tone={colors.textSecondary} />
      <View style={{ flex: 1 }}>
        <Text style={s.label}>{title}</Text>
        <Text style={s.sub}>{body}</Text>
      </View>
    </View>
  )
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 14, padding: 16 },
  label: { fontSize: textSize.body, fontWeight: '600', color: colors.textPrimary },
  sub: { fontSize: textSize.secondary, color: colors.textMuted, marginTop: 3, lineHeight: leading.secondary },
})
