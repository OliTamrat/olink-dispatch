import type { Metadata } from 'next'
import LandingClient from './landing-client'

const DESC =
  'Olink Dispatch reads every broker email, drafts the reply in seconds, and queues load offers for your approval. AI dispatch for small US trucking fleets. Seven days free.'

export const metadata: Metadata = {
  metadataBase: new URL('https://olinkgo.us'),
  title: 'Olink Dispatch — Automate your dispatch. Win every load.',
  description: DESC,
  keywords: [
    'AI dispatch software',
    'trucking dispatch',
    'broker email automation',
    'load board',
    'fleet management',
    'driver settlements',
  ],
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    url: 'https://olinkgo.us',
    siteName: 'Olink Dispatch',
    title: 'Olink Dispatch — Automate your dispatch. Win every load.',
    description: DESC,
    images: [{ url: '/brand/olink-dispatch-share-1200x630.png', width: 1200, height: 630, alt: 'Olink Dispatch' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Olink Dispatch — Automate your dispatch. Win every load.',
    description: DESC,
    images: ['/brand/olink-dispatch-share-1200x630.png'],
  },
  robots: { index: true, follow: true },
}

export default function Page() {
  return <LandingClient />
}
