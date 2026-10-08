import { colors, fonts } from '../../lib/theme';
import { useEffect, useState } from 'react'
import { View, StyleSheet, ScrollView, Linking } from 'react-native';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Constants from 'expo-constants'
import { useTranslation } from 'react-i18next'
import { Phone, Mail } from 'lucide-react-native'
import { Screen, BackBar, PageHeader, SectionLabel, Panel, ListRow, IconTile, GUTTER } from '../../components/ui'
import { getCarrierInfo, type CarrierInfo } from '@/lib/api'

const FAQ = [
  { q: 'How do I update my load status?', a: 'On the Home screen, tap the action button at the bottom to advance through each status: Arrived at Pickup, Loaded, Arrived at Delivery, Complete Delivery.' },
  { q: 'How do I navigate to pickup or delivery?', a: 'On the Home screen or Load Detail, tap the Navigate button next to the pickup or delivery address. It will open Apple Maps or Google Maps with turn-by-turn directions.' },
  { q: 'How do I log a fuel purchase?', a: 'Go to the Fuel tab and tap the + button. Enter gallons, price per gallon, station name, and odometer reading.' },
  { q: 'Where do I see my earnings?', a: 'Go to the Pay tab to see your weekly earnings, delivered loads with rates, and settlement history.' },
  { q: 'How do I contact my dispatcher?', a: 'Go to Account > Contact Dispatch, or call the dispatch office directly.' },
]

export default function HelpScreen() {
  const insets = useSafeAreaInsets()
  const { t } = useTranslation()
  const [carrier, setCarrier] = useState<CarrierInfo | null>(null)
  useEffect(() => { getCarrierInfo().then(setCarrier) }, [])

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: 60 }}>
        <BackBar label={t('help.title')} />
        <PageHeader title={t('help.title')} />

        <SectionLabel style={{ marginTop: 0 }}>{t('help.contactUs')}</SectionLabel>
        <Panel>
          {carrier?.phone ? (
            <ListRow
              leading={<IconTile icon={Phone} />}
              title={t('help.callDispatch')}
              subtitle={`${carrier.name} · ${carrier.phone}`}
              chevron
              onPress={() => Linking.openURL(`tel:${carrier.phone}`)}
            />
          ) : null}
          <ListRow
            leading={<IconTile icon={Mail} />}
            title={t('help.emailSupport')}
            subtitle="support@olinkgo.us"
            chevron
            onPress={() => Linking.openURL('mailto:support@olinkgo.us')}
          />
        </Panel>

        <SectionLabel>{t('help.faq')}</SectionLabel>
        <Panel>
          {FAQ.map((item) => (
            <View key={item.q} style={s.faq}>
              <Text style={s.q}>{item.q}</Text>
              <Text style={s.a}>{item.a}</Text>
            </View>
          ))}
        </Panel>

        <Text style={s.info}>Olink Driver v{Constants.expoConfig?.version ?? '?'} · olinkgo.us</Text>
      </ScrollView>
    </Screen>
  )
}

const s = StyleSheet.create({
  faq: { padding: 16, gap: 6 },
  q: { fontFamily: fonts.display, fontSize: 19, lineHeight: 24, color: colors.textPrimary },
  a: { fontSize: 14, color: colors.textMuted, lineHeight: 20 },
  info: { fontSize: 12, color: colors.textTertiary, textAlign: 'center', marginTop: 28 },
})
