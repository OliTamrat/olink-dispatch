import { NextRequest, NextResponse } from 'next/server'

/**
 * Routing rules by hostname:
 *
 *   olinkgo.us / www.olinkgo.us  →  landing page at /  (pass through)
 *   dispatch.olinkgo.us          →  / redirects to /login (app-only domain)
 *   anything else (preview URLs) →  pass through as-is
 */
export function middleware(req: NextRequest) {
  const host = req.headers.get('host') ?? ''
  const isDispatch = host.startsWith('dispatch.')

  // On the dispatch subdomain, redirect root to /login
  if (isDispatch && req.nextUrl.pathname === '/') {
    return NextResponse.redirect(new URL('/login', req.url))
  }

  return NextResponse.next()
}

export const config = {
  matcher: ['/'],
}
