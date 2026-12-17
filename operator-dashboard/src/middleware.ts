import { NextRequest, NextResponse } from 'next/server'

/**
 * Routing rules by hostname:
 *
 *   www.olinkgo.us               →  301 to the apex olinkgo.us (canonical host)
 *   olinkgo.us                   →  landing page at /  (pass through)
 *   dispatch.olinkgo.us          →  / redirects to /login (app-only domain)
 *   anything else (preview URLs) →  pass through as-is
 */
export function middleware(req: NextRequest) {
  const host = req.headers.get('host') ?? ''

  // One canonical host, so ranking never splits between www and apex copies.
  if (host === 'www.olinkgo.us') {
    const url = req.nextUrl.clone()
    url.host = 'olinkgo.us'
    url.protocol = 'https:'
    url.port = ''
    return NextResponse.redirect(url, 301)
  }

  const isDispatch = host.startsWith('dispatch.')

  // On the dispatch subdomain, redirect root to /login
  if (isDispatch && req.nextUrl.pathname === '/') {
    return NextResponse.redirect(new URL('/login', req.url))
  }

  return NextResponse.next()
}

export const config = {
  // Skip static assets and API routes; host routing only matters for pages.
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|brand/|.*\\.(?:png|jpg|jpeg|svg|ico|mp4|txt|xml|webmanifest)$).*)'],
}
