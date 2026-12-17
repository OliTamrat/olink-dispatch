import { textSize, leading, colors, fonts } from '../../lib/theme';
import { useEffect, useState } from 'react'
import { View, StyleSheet, ScrollView, Linking } from 'react-native';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Constants from 'expo-constants'
import { useTranslation } from 'react-i18next'
import { Phone, Mail } from 'lucide-react-native'
import { Screen, BackBar, PageHeader, SectionLabel, Panel, ListRow, IconTile, GUTTER } from '../../components/ui'
import { getCarrierInfo, type CarrierInfo } from '@/lib/api'

// English fallbacks; Spanish lives under help.faqs.<id> in locales/es.json.
const FAQ = [
  { id: 'status', q: 'How do I update my load status?', a: 'On the Home screen, tap the big button under your load. It moves the load to the next step: arrived at pickup, loaded, arrived at delivery, delivered.' },
  { id: 'navigate', q: 'How do I navigate to pickup or delivery?', a: 'On Home or the load page, tap Navigate next to the address. It opens Apple Maps or Google Maps with turn-by-turn directions.' },
  { id: 'fuel', q: 'How do I log a fuel purchase?', a: 'Open the Fuel tab and tap +. Enter the gallons, price per gallon, station and odometer, and add a photo of the receipt.' },
  { id: 'pay', q: 'Where do I see my earnings?', a: 'Open the Pay tab for your estimated earnings, delivered loads with rates, and your pay statements.' },
  { id: 'dispatch', q: 'How do I contact my dispatcher?', a: 'Tap Call dispatch above, or Account > Safety for the dispatch office number.' },
]

export default function HelpScreen() {
  const insets = useSafeAreaInsets()
  const { t } = useTranslation()
  const [carrier, setCarrier] = useState<CarrierInfo | null>(null)
  useEffect(() => { getCarrierInfo().then(setCarrier) }, [])

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: insets.bottom + 40 }}>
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
            <View key={item.id} style={s.faq}>
              <Text style={s.q}>{t(`help.faqs.${item.id}.q`, item.q)}</Text>
              <Text style={s.a}>{t(`help.faqs.${item.id}.a`, item.a)}</Text>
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
  a: { fontSize: textSize.secondary, color: colors.textMuted, lineHeight: leading.secondary },
  info: { fontSize: textSize.min, color: colors.textMuted, textAlign: 'center', marginTop: 28 },
})
