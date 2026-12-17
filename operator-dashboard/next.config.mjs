/** @type {import('next').NextConfig} */
const nextConfig = {
  // API_URL is read at runtime by app/api/proxy only. Do not copy it into
  // `env` here: that baked 'http://localhost:8000' into every build without
  // it (Vercel previews), so preview sign-in failed with HTTP 500.
  // Reduce concurrent static page generation to avoid OOM on Windows
  // Signed-in console screens stay out of search results; public pages
  // (landing, help, privacy, terms) carry the brand in search.
  async headers() {
    return [
      { source: '/analytics/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/approvals/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/audit/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/billing/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/brokers/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/dashboard/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/drivers/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/eld/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/equipment/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/failed-emails/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/find-loads/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/fleet-map/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/ifta/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/inbox/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/loads/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/maintenance/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/payroll/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/profit/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/renewals/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/settings/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/support/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/accept-invite/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/analytics', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/approvals', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/audit', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/billing', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/brokers', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/dashboard', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/drivers', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/eld', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/equipment', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/failed-emails', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/find-loads', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/fleet-map', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/ifta', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/inbox', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/loads', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/maintenance', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/payroll', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/profit', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/renewals', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/settings', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/support', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/accept-invite', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
    ]
  },
  experimental: {
    workerThreads: false,
    cpus: 1,
  },
}

export default nextConfig
