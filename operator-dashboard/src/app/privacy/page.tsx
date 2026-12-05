import Link from 'next/link'
import '../legal.css'
import { Truck, ArrowLeft } from 'lucide-react'

export const metadata = {
  title: 'Privacy Policy — Olink Dispatch',
  description: 'Privacy Policy for Olink Dispatch by Olink Technologies PLC.',
}

export default function PrivacyPage() {
  return (
    <div
      className="legal min-h-screen"
    >
      {/* Header */}
      <header className="border-b border-gray-200 bg-white">
        <div className="max-w-3xl mx-auto px-6 py-4 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: '#b8501f' }}>
              <Truck size={15} color="white" />
            </div>
            <span className="text-[15.5px] font-bold text-gray-900">Olink Dispatch</span>
          </Link>
          <Link href="/" className="flex items-center gap-1.5 text-[14.5px] text-gray-500 hover:text-gray-900 transition-colors">
            <ArrowLeft size={14} /> Back to home
          </Link>
        </div>
      </header>

      {/* Content */}
      <main className="max-w-3xl mx-auto px-6 py-16">
        <h1 className="text-[42px] font-extrabold text-gray-900 mb-2" style={{ letterSpacing: '-0.03em' }}>
          Privacy Policy
        </h1>
        <p className="text-[15.5px] text-gray-400 mb-12">
          Last updated: December 5, 2026
        </p>

        <div className="space-y-10 text-[16.5px] text-gray-600 leading-relaxed">

          <section>
            <h2 className="text-[22px] font-bold text-gray-900 mb-3">1. Introduction</h2>
            <p>
              Olink Technologies PLC (&quot;Olink,&quot; &quot;we,&quot; &quot;us,&quot; or &quot;our&quot;) operates the Olink Dispatch platform
              (&quot;Service&quot;), an AI-powered dispatch management system for trucking carriers. This Privacy Policy
              describes how we collect, use, store, and protect your information when you use our website
              at olinkgo.us, our mobile applications (Olink Driver and Olink Dispatch), and our API services.
            </p>
          </section>

          <section>
            <h2 className="text-[22px] font-bold text-gray-900 mb-3">2. Information We Collect</h2>

            <h3 className="text-[17px] font-semibold text-gray-800 mt-5 mb-2">2.1 Account Information</h3>
            <p>When you create an account, we collect:</p>
            <ul className="list-disc pl-6 mt-2 space-y-1">
              <li>Company name, MC number, DOT number</li>
              <li>Contact name, email address, phone number</li>
              <li>Login credentials (password is stored as a salted hash, never in plaintext)</li>
            </ul>

            <h3 className="text-[17px] font-semibold text-gray-800 mt-5 mb-2">2.2 Gmail Data (via Google OAuth)</h3>
            <p>
              When you connect your Gmail account to Olink Dispatch, we access the following data
              through the Gmail API with your explicit authorization:
            </p>
            <ul className="list-disc pl-6 mt-2 space-y-1">
              <li><strong>Email messages</strong> — We read incoming emails to your connected dispatch inbox to classify broker communications (load offers, rate confirmations, document requests, check calls) and draft professional replies.</li>
              <li><strong>Email metadata</strong> — Subject lines, sender addresses, timestamps, and thread identifiers to organize email conversations.</li>
              <li><strong>Email sending</strong> — We send email replies from your connected Gmail address on your behalf. Replies to routine messages (information requests, check calls and document requests) can send on their own, but only when the classifier is at least as confident as the level you set (85% unless you change it) and every MC, DOT, EIN, phone number, dollar amount, date and link in the reply matches your carrier record. Load offers, rate confirmations and anything we cannot classify are never sent until you approve the reply in the approval queue.</li>
            </ul>
            <p className="mt-3">
              <strong>We do not:</strong>
            </p>
            <ul className="list-disc pl-6 mt-2 space-y-1">
              <li>Access or store your Gmail password</li>
              <li>Read emails unrelated to dispatch operations</li>
              <li>Share your email content with third parties</li>
              <li>Use your email data for advertising purposes</li>
              <li>Retain email content after processing (only structured extracted data is stored)</li>
            </ul>

            <h3 className="text-[17px] font-semibold text-gray-800 mt-5 mb-2">2.3 Driver Location Data</h3>
            <p>
              When drivers use the Olink Driver app, we collect GPS location data to provide real-time
              fleet tracking. Location is collected only while the app is open and the driver has granted
              location permission. The app does not collect location in the background. Drivers can turn
              location sharing off at any time in the app or in their phone&apos;s settings.
            </p>

            <h3 className="text-[17px] font-semibold text-gray-800 mt-5 mb-2">2.4 Load and Financial Data</h3>
            <p>
              We store load details (origin, destination, rates, dates, commodity information),
              driver settlement records, fuel transaction data, and documents (rate confirmations,
              bills of lading) that you upload or that are extracted from broker communications. In the
              mobile apps, this includes photos you choose to take or attach, such as proof of delivery,
              bills of lading and fuel receipts. The apps only use the camera or photo library when you
              ask them to.
            </p>

            <h3 className="text-[17px] font-semibold text-gray-800 mt-5 mb-2">2.5 Usage and Technical Data</h3>
            <p>
              We collect standard technical data including IP addresses, browser type, device information,
              and usage patterns to maintain and improve our Service. The mobile apps send crash reports
              and diagnostics (device model, operating system and app version) so we can fix problems,
              and register a push notification token so we can send you notifications. We do not use
              advertising identifiers and we do not track you across other companies&apos; apps or websites.
            </p>
          </section>

          <section>
            <h2 className="text-[22px] font-bold text-gray-900 mb-3">3. How We Use Your Information</h2>
            <p>We use the information we collect to:</p>
            <ul className="list-disc pl-6 mt-2 space-y-1">
              <li>Classify incoming broker emails and draft contextual replies using AI</li>
              <li>Provide rate intelligence by analyzing historical lane data</li>
              <li>Track driver locations and load status in real time</li>
              <li>Calculate driver settlements and dispatch fees</li>
              <li>Send you notifications about pending approvals and system events</li>
              <li>Improve our AI models and service quality</li>
              <li>Comply with legal obligations</li>
            </ul>
          </section>

          <section>
            <h2 className="text-[22px] font-bold text-gray-900 mb-3">4. AI Processing and Google API Services</h2>
            <p>
              Olink Dispatch uses Google Gemini AI to process email content for classification and reply
              drafting. Email content is sent to Google&apos;s Gemini API for processing and is subject to
              Google&apos;s API terms of service. We do not use email content to train AI models.
            </p>
            <p className="mt-3">
              Our use and transfer of information received from Google APIs adheres to the{' '}
              <a
                href="https://developers.google.com/terms/api-services-user-data-policy"
                target="_blank"
                rel="noopener noreferrer"
                className="legal-link"
              >
                Google API Services User Data Policy
              </a>
              , including the Limited Use requirements.
            </p>
          </section>

          <section>
            <h2 className="text-[22px] font-bold text-gray-900 mb-3">5. Data Storage and Security</h2>
            <p>Your data is stored securely using the following measures:</p>
            <ul className="list-disc pl-6 mt-2 space-y-1">
              <li><strong>Database</strong> — PostgreSQL hosted on Supabase with encrypted connections (TLS/SSL)</li>
              <li><strong>API server</strong> — Google Cloud Run with HTTPS enforcement</li>
              <li><strong>Authentication</strong> — JWT Bearer tokens with HS256 signing; passwords hashed with bcrypt</li>
              <li><strong>OAuth tokens</strong> — Gmail OAuth refresh tokens stored in encrypted JSONB columns</li>
              <li><strong>Secrets</strong> — API keys and credentials managed via Google Cloud Secret Manager</li>
              <li><strong>Documents</strong> — Stored in Supabase Storage with signed URLs (time-limited access)</li>
            </ul>
          </section>

          <section>
            <h2 className="text-[22px] font-bold text-gray-900 mb-3">6. Data Sharing</h2>
            <p>We do not sell your personal information. We share data only in these circumstances:</p>
            <ul className="list-disc pl-6 mt-2 space-y-1">
              <li><strong>Service providers</strong> — Google Cloud (hosting, AI), Google Maps Platform (routes and arrival times), Supabase (database), Twilio (SMS), Resend (email notifications), Expo (mobile push notifications), Sentry (crash reporting) and Stripe (subscription billing) — only as necessary to operate the Service</li>
              <li><strong>At your direction</strong> — We send email replies to brokers through your Gmail account: routine replies under the rules in section 2.2, and every other reply only after you approve it</li>
              <li><strong>Legal requirements</strong> — When required by law, subpoena, or government request</li>
            </ul>
          </section>

          <section>
            <h2 className="text-[22px] font-bold text-gray-900 mb-3">7. Data Retention</h2>
            <p>
              We retain your account data for as long as your account is active. Email content is processed
              in real time and only structured extracted data (load details, classification results) is stored
              long-term. Raw email bodies are stored as previews (up to 1,500 characters) in the approval
              queue for operator review, then retained for audit purposes for 90 days.
            </p>
            <p className="mt-3">
              You may request deletion of your account and associated data at any time by contacting us.
              Drivers can also request deletion in the Olink Driver app, under Account → Settings → Delete
              Account.
            </p>
          </section>

          <section>
            <h2 className="text-[22px] font-bold text-gray-900 mb-3">8. Your Rights</h2>
            <p>You have the right to:</p>
            <ul className="list-disc pl-6 mt-2 space-y-1">
              <li><strong>Access</strong> — Request a copy of the personal data we hold about you</li>
              <li><strong>Correction</strong> — Update or correct inaccurate information</li>
              <li><strong>Deletion</strong> — Request deletion of your account and data</li>
              <li><strong>Revoke access</strong> — Disconnect your Gmail account at any time through your Google Account settings or through the Olink Dispatch settings page</li>
              <li><strong>Data portability</strong> — Request your data in a machine-readable format</li>
              <li><strong>Opt out</strong> — Disable location tracking, email notifications, or any optional feature</li>
            </ul>
          </section>

          <section>
            <h2 className="text-[22px] font-bold text-gray-900 mb-3">9. Children&apos;s Privacy</h2>
            <p>
              Our Service is designed for business use by trucking carriers and their employees. We do not
              knowingly collect personal information from children under 13. If you believe a child has
              provided us with personal information, please contact us immediately.
            </p>
          </section>

          <section>
            <h2 className="text-[22px] font-bold text-gray-900 mb-3">10. Changes to This Policy</h2>
            <p>
              We may update this Privacy Policy from time to time. We will notify you of any material
              changes by posting the updated policy on this page with a revised &quot;Last updated&quot; date.
              Your continued use of the Service after changes constitutes acceptance of the updated policy.
            </p>
          </section>

          <section>
            <h2 className="text-[22px] font-bold text-gray-900 mb-3">11. Contact Us</h2>
            <p>If you have questions about this Privacy Policy or our data practices, contact us at:</p>
            <div className="mt-3 bg-white border border-gray-200 rounded-lg p-5">
              <p className="font-semibold text-gray-900">Olink Technologies PLC</p>
              <p className="mt-1">Website: <a href="https://olinkgo.us" className="legal-link">olinkgo.us</a></p>
              <p>Email: <a href="mailto:support@olinkgo.us" className="legal-link">support@olinkgo.us</a></p>
            </div>
          </section>

        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-gray-200 bg-white">
        <div className="max-w-3xl mx-auto px-6 py-6 text-center text-[13.5px] text-gray-400">
          &copy; 2026 Olink Technologies PLC. All rights reserved.
        </div>
      </footer>
    </div>
  )
}
