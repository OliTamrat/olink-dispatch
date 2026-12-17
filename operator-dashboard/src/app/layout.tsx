import type { Metadata } from 'next'
import localFont from 'next/font/local'
import './globals.css'
import { I18nProvider } from '@/lib/i18n'

// Dispatch kit typefaces, kept in the repo (latin, variable weight; SIL OFL, see src/fonts).
// Builds no longer download from Google, and the browser never asks Google either.
const sans = localFont({ src: '../fonts/PlusJakartaSans-latin.woff2', weight: '200 800', variable: '--font-sans', display: 'swap' })
const mono = localFont({ src: '../fonts/JetBrainsMono-latin.woff2', weight: '100 800', variable: '--font-mono', display: 'swap' })

export const metadata: Metadata = {
  title: 'Olink Dispatch — Operator Console',
  description: 'AI-powered dispatch management for trucking fleets',
  metadataBase: new URL('https://olinkgo.us'),
  manifest: '/site.webmanifest',
  openGraph: {
    siteName: 'Olink Dispatch',
    images: [{ url: '/brand/olink-dispatch-share-1200x630.png', width: 1200, height: 630, alt: 'Olink Dispatch' }],
  },
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${sans.variable} ${mono.variable}`}>
      <head>
        {/* Apply saved theme before first paint — prevents flash */}
        <script dangerouslySetInnerHTML={{ __html: `(function(){try{var t=localStorage.getItem('olink_theme')||'dark';var d=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);}catch(e){}})()` }} />
      </head>
      <body className="antialiased">
        <I18nProvider>{children}</I18nProvider>
      </body>
    </html>
  )
}
