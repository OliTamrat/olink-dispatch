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

// Organization, WebSite and SoftwareApplication structured data, so search
// and AI answer engines group our pages under one Olink Dispatch entry and
// credit Olink Technologies LLC as the company behind the product.
const STRUCTURED_DATA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@id": "https://olinkgo.us/#organization",
      "@type": "Organization",
      "address": {
        "@type": "PostalAddress",
        "addressCountry": "US",
        "addressLocality": "Burtonsville",
        "addressRegion": "MD",
        "postalCode": "20866",
        "streetAddress": "14823 Cross Valley Rd"
      },
      "email": "support@olinkgo.us",
      "logo": {
        "@type": "ImageObject",
        "height": 512,
        "url": "https://olinkgo.us/brand/olink-dispatch-icon-512.png",
        "width": 512
      },
      "name": "Olink Technologies LLC",
      "sameAs": [],
      "telephone": "+1-202-294-5648",
      "url": "https://olinkgo.us/"
    },
    {
      "@id": "https://olinkgo.us/#website",
      "@type": "WebSite",
      "name": "Olink Dispatch",
      "publisher": {
        "@id": "https://olinkgo.us/#organization"
      },
      "url": "https://olinkgo.us/"
    },
    {
      "@type": "SoftwareApplication",
      "applicationCategory": "BusinessApplication",
      "description": "AI dispatch platform for small US trucking fleets: reads and classifies broker email, drafts replies, queues load offers for carrier approval, tracks drivers and loads, and prepares settlements. It never accepts a rate or commits to a date on its own.",
      "image": "https://olinkgo.us/brand/olink-dispatch-share-1200x630.png",
      "name": "Olink Dispatch",
      "offers": {
        "@type": "Offer",
        "description": "7-day free trial, no setup fee, no card, no contract. Plans priced by number of drivers; current price confirmed before any charge.",
        "url": "https://olinkgo.us/"
      },
      "operatingSystem": "Web, iOS, Android",
      "publisher": {
        "@id": "https://olinkgo.us/#organization"
      },
      "url": "https://olinkgo.us/"
    }
  ]
}

export default function Page() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(STRUCTURED_DATA) }}
      />
      <LandingClient />
    </>
  )
}
