import { colors } from '../../lib/theme';
import { View, StyleSheet, Pressable, ScrollView } from 'react-native';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { ChevronLeft } from 'lucide-react-native'

const CONTENT: Record<string, { title: string; sections: { heading: string; body: string }[] }> = {
  terms: {
    title: 'Terms of Service',
    sections: [
      { heading: '1. Acceptance of Terms', body: 'By downloading, installing, or using the Olink Driver application ("App"), you agree to be bound by these Terms of Service ("Terms"). The App is operated by Olink Technologies PLC ("Company", "we", "our"). If you do not agree to these Terms, do not use the App.' },
      { heading: '2. Eligibility & Account', body: 'You must be at least 21 years old, hold a valid Commercial Driver\'s License (CDL), and be authorized to work in the United States. You are responsible for maintaining the confidentiality of your account credentials and for all activities conducted through your account. You must immediately notify your dispatcher of any unauthorized access.' },
      { heading: '3. Driver Responsibilities', body: 'As a driver using the App, you agree to: (a) maintain a valid CDL and all required endorsements; (b) comply with all federal, state, and local laws including FMCSA Hours of Service regulations; (c) provide accurate and timely load status updates; (d) follow all safety protocols and driver instructions; (e) maintain required insurance coverage; (f) report accidents, incidents, or cargo damage immediately to your dispatcher.' },
      { heading: '4. Load Management', body: 'Load information including pickup/delivery locations, rates, commodity details, and broker contact information is provided through your carrier\'s dispatch system. The Company facilitates the display of this information but does not guarantee its accuracy. Rate agreements are between you and your carrier. The Company is not a party to any freight brokerage or carrier-driver employment relationship.' },
      { heading: '5. GPS & Location Data', body: 'The App collects GPS location data while you are on duty to: (a) provide navigation assistance; (b) enable your dispatcher to track fleet operations; (c) provide estimated arrival times to brokers and shippers. You may disable location sharing through the App\'s GPS & Privacy settings, but this may limit functionality and your carrier\'s ability to assign loads.' },
      { heading: '6. Payment & Settlements', body: 'The App displays settlement information provided by your carrier. The Company does not process payments directly. Settlement amounts, deductions (including dispatch fees, fuel advances, and insurance), and payment schedules are governed by your agreement with your carrier. Disputes regarding pay should be directed to your carrier\'s payroll department.' },
      { heading: '7. Fuel & Expense Tracking', body: 'Fuel purchase logging is provided for your convenience and your carrier\'s fleet management. The Company does not guarantee tax deductibility of logged expenses. Consult a tax professional for guidance on deductible expenses.' },
      { heading: '8. Intellectual Property', body: 'The App, including its design, code, features, and content, is the intellectual property of Olink Technologies PLC. You are granted a limited, non-exclusive, non-transferable license to use the App for its intended purpose. You may not reverse engineer, decompile, or create derivative works from the App.' },
      { heading: '9. Limitation of Liability', body: 'The App is provided "as is" without warranties of any kind. The Company is not liable for: (a) losses arising from inaccurate load information; (b) navigation errors or route suggestions; (c) disputes between drivers and carriers or brokers; (d) loss of data due to device failure. Our total liability shall not exceed the amount paid by your carrier for App services in the preceding 12 months.' },
      { heading: '10. Termination', body: 'Your access to the App may be terminated by your carrier at any time. The Company may suspend or terminate accounts that violate these Terms or engage in fraudulent activity. Upon termination, your right to use the App ceases immediately.' },
      { heading: '11. Governing Law', body: 'These Terms are governed by the laws of the State of Maryland, United States. Any disputes shall be resolved through binding arbitration in Montgomery County, Maryland.' },
      { heading: '12. Contact', body: 'For questions about these Terms, contact us at legal@olinkgo.us or write to: Olink Technologies PLC, Burtonsville, MD 20866.' },
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    sections: [
      { heading: '1. Information We Collect', body: 'We collect the following categories of information:\n\nPersonal Information: Full name, phone number, email address (if provided), CDL number, CDL state, and CDL expiration date.\n\nLocation Data: GPS coordinates, heading, and speed while you are on duty and the App is active. Location is collected approximately every 60 seconds.\n\nLoad Activity: Load status updates, pickup/delivery confirmations, and timestamps of status changes.\n\nFuel Records: Fuel purchase amounts, gallons, station names, odometer readings, and transaction dates.\n\nDevice Information: Device model, operating system version, and App version for troubleshooting purposes.' },
      { heading: '2. How We Use Your Information', body: 'Your information is used to:\n\n- Display your active and completed loads\n- Provide turn-by-turn navigation to pickup and delivery locations\n- Share your real-time location with your carrier\'s dispatch team on the fleet map\n- Calculate and display your earnings and settlement information\n- Track fuel expenses for fleet management\n- Send push notifications about new loads, status changes, and safety alerts\n- Improve App performance and fix bugs' },
      { heading: '3. Information Sharing', body: 'We share your information with:\n\nYour Carrier/Dispatcher: Your location, load status, and activity data are visible to your carrier\'s dispatch team through the Olink Dispatch operator dashboard.\n\nBrokers: Your carrier may share your ETA and location with load brokers for shipment tracking purposes.\n\nWe DO NOT sell your personal information to third parties. We DO NOT share your information with advertisers.' },
      { heading: '4. Data Retention', body: 'Location history: Retained for 90 days, then automatically deleted.\nLoad history: Retained for 2 years for settlement and compliance purposes.\nFuel records: Retained for 2 years for fleet management and tax purposes.\nAccount information: Retained while your account is active and for 30 days after deactivation.\n\nYou may request early deletion by contacting support@olinkgo.us.' },
      { heading: '5. Data Security', body: 'We protect your data using:\n\n- TLS 1.3 encryption for all data in transit\n- AES-256 encryption for stored credentials on your device\n- Secure cloud infrastructure (Google Cloud Platform) with SOC 2 compliance\n- JWT token-based authentication with automatic expiration\n- Role-based access controls ensuring only your carrier can view your data' },
      { heading: '6. Your Rights', body: 'You have the right to:\n\n- Access: Request a copy of all personal data we hold about you\n- Correction: Request correction of inaccurate information\n- Deletion: Request deletion of your personal data (subject to legal retention requirements)\n- Portability: Receive your data in a machine-readable format\n- Opt-out: Disable push notifications and background location tracking through App settings\n\nTo exercise these rights, contact support@olinkgo.us or call your dispatch office.' },
      { heading: '7. Children\'s Privacy', body: 'The App is not intended for use by individuals under 21 years of age. We do not knowingly collect information from minors.' },
      { heading: '8. Changes to This Policy', body: 'We may update this Privacy Policy periodically. Material changes will be communicated through an in-app notification. Continued use of the App after changes constitutes acceptance.' },
      { heading: '9. Contact Us', body: 'For privacy-related inquiries:\n\nEmail: support@olinkgo.us\nPhone: Contact your dispatch office\nMail: Olink Technologies PLC, Burtonsville, MD 20866\n\nData Protection Officer: privacy@olinkgo.us' },
    ],
  },
}

export default function LegalScreen() {
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { type } = useLocalSearchParams<{ type: string }>()
  const content = CONTENT[type || 'terms'] || CONTENT.terms

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} style={s.backBtn}>
          <ChevronLeft size={22} color={colors.textPrimary} />
        </Pressable>
        <Text style={s.title}>{content.title}</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 60 }}>
        {content.sections.map((section, i) => (
          <View key={i} style={s.sectionCard}>
            <Text style={s.sectionHeading}>{section.heading}</Text>
            <Text style={s.sectionBody}>{section.body}</Text>
          </View>
        ))}
        <Text style={s.footer}>Effective Date: June 1, 2026{'\n'}Olink Technologies PLC{'\n'}olinkgo.us</Text>
      </ScrollView>
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12 },
  backBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '700', color: colors.textPrimary },
  sectionCard: { backgroundColor: colors.card, borderRadius: 14, padding: 18, marginBottom: 10, borderWidth: 0.5, borderColor: colors.border },
  sectionHeading: { fontSize: 16, fontWeight: '700', color: colors.textPrimary, marginBottom: 10 },
  sectionBody: { fontSize: 14, color: colors.textSecondary, lineHeight: 22 },
  footer: { fontSize: 12, color: colors.textMuted, textAlign: 'center', marginTop: 20, lineHeight: 18 },
})
