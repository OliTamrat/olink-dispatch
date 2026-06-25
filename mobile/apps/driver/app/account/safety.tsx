import { View, Text, StyleSheet, Pressable, ScrollView, Linking, Alert } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, Phone, AlertTriangle, Shield, FileText, Heart, ChevronRight } from 'lucide-react-native'

export default function SafetyScreen() {
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { t } = useTranslation()

  function emergencyCall() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)
    Alert.alert(t('safety.emergencyCall'), 'Call 911?', [
      { text: t('common.cancel'), style: 'cancel' },
      { text: 'Call 911', style: 'destructive', onPress: () => Linking.openURL('tel:911') },
    ])
  }

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} style={s.backBtn}>
          <ChevronLeft size={22} color="#FAFAFA" />
        </Pressable>
        <Text style={s.title}>{t('safety.title')}</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 60 }}>
        {/* Emergency */}
        <Pressable onPress={emergencyCall} style={s.emergencyCard}>
          <View style={s.emergencyIcon}>
            <Phone size={28} color="#fff" />
          </View>
          <Text style={s.emergencyTitle}>{t('safety.emergencyCall')}</Text>
          <Text style={s.emergencySub}>{t('safety.emergencyTap')}</Text>
        </Pressable>

        {/* Quick contacts */}
        <Text style={s.sectionTitle}>{t('safety.quickContacts')}</Text>
        <View style={s.card}>
          <Pressable style={s.contactRow} onPress={() => Linking.openURL('tel:+12029458518')}>
            <View style={[s.contactIcon, { backgroundColor: 'rgba(16,185,129,0.12)' }]}>
              <Phone size={18} color="#10B981" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.contactLabel}>{t('safety.dispatchOffice')}</Text>
              <Text style={s.contactSub}>{t('safety.available247')}</Text>
            </View>
            <ChevronRight size={16} color="#71717A" />
          </Pressable>
          <View style={s.divider} />
          <Pressable style={s.contactRow} onPress={() => Linking.openURL('tel:18003684357')}>
            <View style={[s.contactIcon, { backgroundColor: 'rgba(59,130,246,0.12)' }]}>
              <Shield size={18} color="#3B82F6" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.contactLabel}>{t('safety.fmcsaHotline')}</Text>
              <Text style={s.contactSub}>1-800-DOT-HELP</Text>
            </View>
            <ChevronRight size={16} color="#71717A" />
          </Pressable>
        </View>

        {/* Safety tips */}
        <Text style={[s.sectionTitle, { marginTop: 24 }]}>{t('safety.safetyGuidelines')}</Text>
        {[
          { icon: AlertTriangle, title: 'Pre-Trip Inspection', body: 'Complete a thorough pre-trip inspection before every trip. Check tires, brakes, lights, mirrors, and fluid levels. Document any defects.' },
          { icon: Shield, title: 'Hours of Service', body: 'Follow FMCSA HOS regulations: 11-hour driving limit, 14-hour on-duty limit, 30-minute break after 8 hours driving. Use your ELD to track compliance.' },
          { icon: Heart, title: 'Health & Wellness', body: 'Stay hydrated, take regular breaks, and get adequate sleep (7-8 hours). Watch for signs of fatigue: frequent yawning, lane drifting, or difficulty focusing.' },
          { icon: FileText, title: 'Accident Procedures', body: '1) Call 911 if injuries\n2) Secure the scene with triangles\n3) Exchange information\n4) Take photos of all damage\n5) Call dispatch immediately\n6) Do NOT admit fault' },
        ].map((item, i) => (
          <View key={i} style={s.tipCard}>
            <View style={s.tipIcon}>
              <item.icon size={20} color="#7c3aed" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.tipTitle}>{item.title}</Text>
              <Text style={s.tipBody}>{item.body}</Text>
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#09090B' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12 },
  backBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: '#1E1E22', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '700', color: '#FAFAFA' },
  emergencyCard: { alignItems: 'center', gap: 12, backgroundColor: '#EF4444', borderRadius: 20, padding: 28, marginTop: 8, marginBottom: 24 },
  emergencyIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(0,0,0,0.2)', alignItems: 'center', justifyContent: 'center' },
  emergencyTitle: { fontSize: 20, fontWeight: '800', color: '#fff' },
  emergencySub: { fontSize: 14, color: 'rgba(255,255,255,0.8)', textAlign: 'center' },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: '#A1A1AA', letterSpacing: 1.5, marginBottom: 10 },
  card: { backgroundColor: '#1E1E22', borderRadius: 16, overflow: 'hidden', borderWidth: 0.5, borderColor: '#27272A' },
  contactRow: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16 },
  contactIcon: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  contactLabel: { fontSize: 16, fontWeight: '600', color: '#FAFAFA' },
  contactSub: { fontSize: 14, color: '#A1A1AA', marginTop: 2 },
  divider: { height: 0.5, backgroundColor: '#27272A', marginLeft: 72 },
  tipCard: { flexDirection: 'row', gap: 14, backgroundColor: '#1E1E22', borderRadius: 16, padding: 18, marginBottom: 10, borderWidth: 0.5, borderColor: '#27272A' },
  tipIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: 'rgba(124,58,237,0.1)', alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  tipTitle: { fontSize: 16, fontWeight: '700', color: '#FAFAFA', marginBottom: 6 },
  tipBody: { fontSize: 14, color: '#D4D4D8', lineHeight: 22 },
})
