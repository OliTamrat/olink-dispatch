import Link from 'next/link'
import '../legal.css'
import { Truck, ArrowLeft, Mail, Phone, LifeBuoy } from 'lucide-react'

export const metadata = {
  title: 'Support — Olink Dispatch',
  description: 'Get help with Olink Dispatch — email, phone, and answers to the questions carriers ask most.',
}

const CHANNELS = [
  {
    icon: Mail,
    title: 'Email support',
    body: 'Send us a message and a person answers within 24 hours — there is no chatbot on the other end.',
    href: 'mailto:support@olinkgo.us',
    label: 'support@olinkgo.us',
    primary: true,
  },
  {
    icon: Phone,
    title: 'Phone',
    body: 'Call or text during business hours, Monday to Friday, 9am–6pm Eastern.',
    href: 'tel:+12022945648',
    label: '+1 (202) 294-5648',
    primary: false,
  },
  {
    icon: LifeBuoy,
    title: 'Operator dashboard',
    body: 'Sign in to manage drivers, loads, approvals and settlements, or start your seven-day trial.',
    href: 'https://dispatch.olinkgo.us',
    label: 'Open dashboard',
    primary: false,
  },
]

const FAQ = [
  {
    q: 'How do I add drivers to my fleet?',
    a: 'Open the Drivers page in your dashboard and click Invite Driver. Enter the driver’s name and phone number — they receive an SMS invite with a link to the Olink Driver app.',
  },
  {
    q: 'How does the AI email processing work?',
    a: 'Connect your dispatch Gmail inbox in Settings. Olink reads incoming broker email, extracts the load details — origin, destination, rate, dates — drafts a professional reply, and queues it. Info requests, check calls and document requests send on their own; load offers and rate confirmations always wait for your approval.',
  },
  {
    q: 'Will Olink ever accept a load or commit to a rate?',
    a: 'Never. It is a hard rule in the system, not a setting. Olink will not accept a rate, commit to a pickup date, or sign a document without your explicit approval.',
  },
  {
    q: 'Is my data secure?',
    a: 'Yes. All data is encrypted in transit over TLS and at rest. Passwords are hashed with bcrypt and authentication tokens are stored in your device’s secure keychain. We never sell your data.',
    link: { href: '/privacy', label: 'Read the full Privacy Policy' },
  },
  {
    q: 'How does GPS tracking work?',
    a: 'Drivers share their location through the Olink Driver app. GPS updates are sent every 60 seconds while the app is active. Location data is visible only to your carrier account — no one else can see your fleet.',
  },
  {
    q: 'Can I cancel my subscription?',
    a: 'Yes. Open Settings in your dashboard, go to the Billing tab, and manage the subscription through Stripe. You can cancel any time and your access continues to the end of the billing period.',
  },
  {
    q: 'What languages are supported?',
    a: 'The operator dashboard and the driver app both support English and Spanish. Broker email is processed and replied to in English, because that is what brokers expect.',
  },
]

export default function SupportPage() {
  return (
    <div className="legal min-h-screen">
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
          Support
        </h1>
        <p className="text-[15.5px] text-gray-400 mb-12">
          Mon&ndash;Fri &middot; 9am&ndash;6pm ET
        </p>

        <div className="space-y-10 text-[16.5px] text-gray-600 leading-relaxed">

          <section>
            <h2 className="text-[22px] font-bold text-gray-900 mb-3">Reach a person</h2>
            <p className="mb-5">
              Every message goes to the team that builds the product. We answer email within one business day
              and usually a great deal faster.
            </p>
            <div className="grid gap-4 sm:grid-cols-3">
              {CHANNELS.map(({ icon: Icon, title, body, href, label, primary }) => (
                <div key={title} className="bg-white border border-gray-200 rounded-lg p-5 flex flex-col">
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center mb-4"
                    style={{ background: primary ? '#b8501f' : 'rgba(184,80,31,0.10)' }}
                  >
                    <Icon size={16} color={primary ? '#ffffff' : '#b8501f'} />
                  </div>
                  <h3 className="text-[17px] font-semibold text-gray-900 mb-1.5">{title}</h3>
                  <p className="text-[15.5px] mb-4 flex-1">{body}</p>
                  <a href={href} className="legal-link text-[15.5px]">{label}</a>
                </div>
              ))}
            </div>
          </section>

          <section>
            <h2 className="text-[22px] font-bold text-gray-900 mb-3">Frequently asked</h2>
            <div className="space-y-6">
              {FAQ.map(({ q, a, link }) => (
                <div key={q}>
                  <h3 className="text-[17px] font-semibold text-gray-900 mb-1.5">{q}</h3>
                  <p>
                    {a}
                    {link && (
                      <>
                        {' '}
                        <Link href={link.href} className="legal-link">{link.label}</Link>.
                      </>
                    )}
                  </p>
                </div>
              ))}
            </div>
          </section>

          <section>
            <h2 className="text-[22px] font-bold text-gray-900 mb-3">Still stuck?</h2>
            <p>Write to us with the carrier name on the account and what you were trying to do:</p>
            <div className="mt-3 bg-white border border-gray-200 rounded-lg p-5">
              <p className="font-semibold text-gray-900">Olink Technologies LLC</p>
              <p className="mt-1">Website: <a href="https://olinkgo.us" className="legal-link">olinkgo.us</a></p>
              <p>Email: <a href="mailto:support@olinkgo.us" className="legal-link">support@olinkgo.us</a></p>
              <p>Phone: <a href="tel:+12022945648" className="legal-link">+1 (202) 294-5648</a></p>
            </div>
          </section>

        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-gray-200 bg-white">
        <div className="max-w-3xl mx-auto px-6 py-6 text-center text-[13.5px] text-gray-400">
          &copy; 2026 Olink Technologies LLC. All rights reserved. &nbsp;&middot;&nbsp;{' '}
          <Link href="/terms" className="legal-link">Terms</Link> &nbsp;&middot;&nbsp;{' '}
          <Link href="/privacy" className="legal-link">Privacy</Link>
        </div>
      </footer>
    </div>
  )
}
