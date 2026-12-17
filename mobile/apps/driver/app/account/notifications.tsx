import { textSize, leading, colors } from '../../lib/theme';
import { useEffect, useState, useCallback } from 'react'
import { StyleSheet, ScrollView, Linking, AppState } from 'react-native';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Notifications from 'expo-notifications'
import { useTranslation } from 'react-i18next'
import { Bell, Truck, Wallet, AlertTriangle, Settings } from 'lucide-react-native'
import { Screen, BackBar, PageHeader, SectionLabel, Panel, ListRow, IconTile, Button, Notice, GUTTER } from '../../components/ui'

/**
 * Notifications. The per-type switches that used to be here were not saved
 * and changed nothing. This page now shows the one switch that is real (the
 * phone's own permission) and lists what Olink sends.
 */
export default function NotificationsScreen() {
  const insets = useSafeAreaInsets()
  const { t } = useTranslation()
  const [allowed, setAllowed] = useState<boolean | null>(null)

  const check = useCallback(() => {
    Notifications.getPermissionsAsync().then(({ status }) => setAllowed(status === 'granted')).catch(() => setAllowed(null))
  }, [])
  useEffect(() => {
    check()
    // Coming back from the phone's Settings app re-reads the permission.
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') check() })
    return () => sub.remove()
  }, [check])

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: insets.bottom + 40 }}>
        <BackBar label={t('notifications.title')} />
        <PageHeader title={t('notifications.title')} />

        {allowed === false ? (
          <Notice>{t('notifications.off', 'Notifications are off for Olink Driver. Turn them on to hear about new loads.')}</Notice>
        ) : allowed ? (
          <Notice tone="info">{t('notifications.on', 'Notifications are on.')}</Notice>
        ) : null}
        <Button
          variant={allowed ? 'secondary' : 'primary'}
          icon={Settings}
          label={t('notifications.openSettings', 'Open phone settings')}
          onPress={() => Linking.openSettings()}
        />

        <SectionLabel>{t('notifications.pushNotifications')}</SectionLabel>
        <Panel>
          <ListRow leading={<IconTile icon={Truck} />} title={t('notifications.newLoadAssigned')} subtitle={t('notifications.newLoadSub')} />
          <ListRow leading={<IconTile icon={Bell} />} title={t('notifications.statusUpdates')} subtitle={t('notifications.statusUpdatesSub')} />
          <ListRow leading={<IconTile icon={Wallet} />} title={t('notifications.earningsPay')} subtitle={t('notifications.earningsPaySub')} />
          <ListRow leading={<IconTile icon={AlertTriangle} />} title={t('notifications.safetyAlerts')} subtitle={t('notifications.safetyAlertsSub')} />
        </Panel>
        <Text style={s.hint}>{t('notifications.hint', 'Choose sounds and banners for Olink Driver in your phone settings.')}</Text>
      </ScrollView>
    </Screen>
  )
}

const s = StyleSheet.create({
  hint: { fontSize: textSize.secondary, color: colors.textMuted, marginTop: 12, lineHeight: leading.secondary },
})
