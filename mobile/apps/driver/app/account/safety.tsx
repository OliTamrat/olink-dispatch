import { textSize, leading, colors, fonts } from '../../lib/theme';
import { useEffect, useState } from 'react'
import { View, StyleSheet, Pressable, ScrollView, Linking, Alert } from 'react-native';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { useTranslation } from 'react-i18next'
import { Phone, Shield } from 'lucide-react-native'
import { Screen, BackBar, PageHeader, SectionLabel, Panel, ListRow, IconTile, GUTTER } from '../../components/ui'
import { getCarrierInfo, type CarrierInfo } from '@/lib/api'

// English fallbacks; Spanish lives under safety.guides.<id> in locales/es.json.
const GUIDES = [
  { id: 'pretrip', title: 'Pre-trip inspection', body: 'Check tires, brakes, lights, mirrors and fluid levels before every trip. Write up any defect.' },
  { id: 'hos', title: 'Hours of Service', body: '11 hours driving, 14 hours on duty, a 30-minute break after 8 hours driving. Your ELD is the record.' },
  { id: 'rest', title: 'Health and rest', body: 'Drink water, take breaks and sleep 7 to 8 hours. Yawning, drifting and losing focus mean pull over.' },
  { id: 'accident', title: 'After an accident', body: '1. Call 911 if anyone is hurt.\n2. Set out triangles.\n3. Exchange information.\n4. Photograph all damage.\n5. Call dispatch.\n6. Do not admit fault.' },
]

export default function SafetyScreen() {
  const insets = useSafeAreaInsets()
  const { t } = useTranslation()
  const [carrier, setCarrier] = useState<CarrierInfo | null>(null)
  useEffect(() => { getCarrierInfo().then(setCarrier) }, [])

  function emergencyCall() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)
    Alert.alert(t('safety.emergencyCall'), t('safety.call911Confirm', 'Call 911?'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('safety.call911', 'Call 911'), style: 'destructive', onPress: () => Linking.openURL('tel:911') },
    ])
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: insets.bottom + 40 }}>
        <BackBar label={t('safety.title')} />
        <PageHeader title={t('safety.title')} />

        <Pressable accessibilityRole="button" accessibilityLabel={t('safety.emergencyCall')} onPress={emergencyCall} style={({ pressed }) => [s.sos, pressed && { opacity: 0.85 }]}>
          <View style={s.sosIcon}><Phone size={26} color={colors.white} /></View>
          <View style={{ flex: 1 }}>
            <Text style={s.sosTitle}>{t('safety.emergencyCall')}</Text>
            <Text style={s.sosSub}>{t('safety.emergencyTap')}</Text>
          </View>
        </Pressable>

        <SectionLabel>{t('safety.quickContacts')}</SectionLabel>
        <Panel>
          {carrier?.phone ? (
            <ListRow
              leading={<IconTile icon={Phone} />}
              title={t('safety.dispatchOffice')}
              subtitle={`${carrier.name} · ${carrier.phone}`}
              chevron
              onPress={() => Linking.openURL(`tel:${carrier.phone}`)}
            />
          ) : null}
          <ListRow
            leading={<IconTile icon={Shield} />}
            title={t('safety.fmcsaHotline')}
            subtitle="1-800-DOT-HELP"
            chevron
            onPress={() => Linking.openURL('tel:18003684357')}
          />
        </Panel>

        <SectionLabel>{t('safety.safetyGuidelines')}</SectionLabel>
        <Panel>
          {GUIDES.map((g, i) => (
            <View key={g.id} style={s.guide}>
              <Text style={s.guideNum}>{i + 1}</Text>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={s.guideTitle}>{t(`safety.guides.${g.id}.title`, g.title)}</Text>
                <Text style={s.guideBody}>{t(`safety.guides.${g.id}.body`, g.body)}</Text>
              </View>
            </View>
          ))}
        </Panel>
      </ScrollView>
    </Screen>
  )
}

const s = StyleSheet.create({
  sos: { flexDirection: 'row', alignItems: 'center', gap: 16, backgroundColor: colors.errorStrong, borderRadius: 18, padding: 20 },
  sosIcon: { width: 52, height: 52, borderRadius: 26, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  sosTitle: { fontFamily: fonts.display, fontSize: 26, color: colors.white },
  sosSub: { fontSize: textSize.secondary, color: colors.white, marginTop: 2 },
  guide: { flexDirection: 'row', gap: 14, padding: 16 },
  guideNum: { fontFamily: fonts.display, fontSize: 24, color: colors.accent, width: 18 },
  guideTitle: { fontSize: textSize.body, fontWeight: '600', color: colors.textPrimary },
  guideBody: { fontSize: textSize.secondary, color: colors.textMuted, lineHeight: leading.secondary },
})
