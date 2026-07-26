import { View, Text, StyleSheet, Pressable, ScrollView, Linking } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, ChevronRight, Phone, Mail, Globe, MessageCircle, FileText } from 'lucide-react-native'

const FAQ = [
  { q: 'How do I update my load status?', a: 'On the Home screen, tap the action button at the bottom to advance through each status: Arrived at Pickup, Loaded, Arrived at Delivery, Complete Delivery.' },
  { q: 'How do I navigate to pickup or delivery?', a: 'On the Home screen or Load Detail, tap the Navigate button next to the pickup or delivery address. It will open Apple Maps or Google Maps with turn-by-turn directions.' },
  { q: 'How do I log a fuel purchase?', a: 'Go to the Fuel tab and tap the + button. Enter gallons, price per gallon, station name, and odometer reading.' },
  { q: 'Where do I see my earnings?', a: 'Go to the Pay tab to see your weekly earnings, delivered loads with rates, and settlement history.' },
  { q: 'How do I contact my dispatcher?', a: 'Go to Account > Contact Dispatch, or call the dispatch office directly.' },
]

export default function HelpScreen() {
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { t } = useTranslation()

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} style={s.backBtn}>
          <ChevronLeft size={22} color="#FAFAFA" />
        </Pressable>
        <Text style={s.title}>{t('help.title')}</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 60 }}>
        {/* Contact options */}
        <Text style={s.sectionTitle}>{t('help.contactUs')}</Text>
        <View style={s.card}>
          <Pressable style={s.contactRow} onPress={() => { Haptics.selectionAsync(); Linking.openURL('tel:+12029458518') }}>
            <View style={[s.contactIcon, { backgroundColor: 'rgba(16,185,129,0.1)' }]}>
              <Phone size={18} color="#10B981" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.contactLabel}>{t('help.callDispatch')}</Text>
              <Text style={s.contactSub}>{t('help.available247')}</Text>
            </View>
            <ChevronRight size={16} color="#94949F" />
          </Pressable>
          <View style={s.divider} />
          <Pressable style={s.contactRow} onPress={() => { Haptics.selectionAsync(); Linking.openURL('mailto:support@olinkgo.us') }}>
            <View style={[s.contactIcon, { backgroundColor: 'rgba(59,130,246,0.1)' }]}>
              <Mail size={18} color="#3B82F6" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.contactLabel}>{t('help.emailSupport')}</Text>
              <Text style={s.contactSub}>support@olinkgo.us</Text>
            </View>
            <ChevronRight size={16} color="#94949F" />
          </Pressable>
        </View>

        {/* FAQ */}
        <Text style={[s.sectionTitle, { marginTop: 28 }]}>{t('help.faq')}</Text>
        {FAQ.map((item, i) => (
          <View key={i} style={s.faqCard}>
            <Text style={s.faqQ}>{item.q}</Text>
            <Text style={s.faqA}>{item.a}</Text>
          </View>
        ))}

        {/* App info */}
        <Text style={s.appInfo}>Olink Driver v1.0.0{'\n'}olinkgo.us</Text>
      </ScrollView>
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#09090B' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12 },
  backBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: '#1E1E22', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '700', color: '#FAFAFA' },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: '#A1A1AA', letterSpacing: 1.5, marginBottom: 10, marginTop: 8 },
  card: { backgroundColor: '#1E1E22', borderRadius: 16, overflow: 'hidden', borderWidth: 0.5, borderColor: '#27272A' },
  contactRow: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16 },
  contactIcon: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  contactLabel: { fontSize: 16, fontWeight: '600', color: '#FAFAFA' },
  contactSub: { fontSize: 13, color: '#A1A1AA', marginTop: 1 },
  divider: { height: 0.5, backgroundColor: '#27272A', marginLeft: 72 },
  faqCard: { backgroundColor: '#1E1E22', borderRadius: 14, padding: 16, marginBottom: 8, borderWidth: 0.5, borderColor: '#27272A' },
  faqQ: { fontSize: 15, fontWeight: '700', color: '#FAFAFA', marginBottom: 8 },
  faqA: { fontSize: 14, color: '#94949F', lineHeight: 20 },
  appInfo: { fontSize: 12, color: '#94949F', textAlign: 'center', marginTop: 24, lineHeight: 18 },
})
