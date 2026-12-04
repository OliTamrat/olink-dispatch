import type { Metadata } from 'next'
import LandingClient from './landing-client'

const TITLE = 'Olink Dispatch · AI dispatch for small trucking fleets'
const DESC =
  'Olink Dispatch reads every broker email, checks the sender, answers routine check calls and paperwork, and lines up load offers for your yes. Driver app, settlements and documents on the same board. Seven days free, no card to start.'

export const metadata: Metadata = {
  metadataBase: new URL('https://olinkgo.us'),
  title: TITLE,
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
    title: TITLE,
    description: DESC,
    images: [{ url: '/og.jpg', width: 1200, height: 630, alt: 'Olink Dispatch: every broker email read, sorted and drafted' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: TITLE,
    description: DESC,
    images: ['/og.jpg'],
  },
  robots: { index: true, follow: true },
}

export default function Page() {
  return <LandingClient />
}
