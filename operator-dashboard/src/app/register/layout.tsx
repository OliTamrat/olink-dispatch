import type { Metadata } from 'next'

// Keep account screens out of search results so our pages consolidate under
// the landing page. noindex, not a robots.txt block: crawlers must be able
// to read this tag for it to take effect.
export const metadata: Metadata = {
  title: 'Create your account — Olink Dispatch',
  robots: { index: false, follow: false },
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
