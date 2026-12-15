/**
 * Proxy all /api/proxy/** requests to the Cloud Run API.
 * This avoids CORS issues when static HTML pages call the API from the browser.
 *
 * Usage from olink.js:
 *   fetch('/api/proxy/operator/inbox', { headers: { Authorization: 'Bearer ...' } })
 *   → proxied to process.env.API_URL + '/operator/inbox'
 */

import { NextRequest, NextResponse } from 'next/server'

// Production sets API_URL. Vercel preview builds often do not, and falling back
// to localhost there made every request (sign-in included) fail with a bare
// HTTP 500. On Vercel, fall back to the live API — the same default sse.ts uses.
const API_URL =
  process.env.API_URL ||
  (process.env.VERCEL ? 'https://olink-dispatch-api-77787515848.us-east1.run.app' : 'http://localhost:8000')

export async function GET(
  request: NextRequest,
  { params }: { params: { path: string[] } }
) {
  return proxy(request, params.path, 'GET')
}

export async function POST(
  request: NextRequest,
  { params }: { params: { path: string[] } }
) {
  return proxy(request, params.path, 'POST')
}

export async function PUT(
  request: NextRequest,
  { params }: { params: { path: string[] } }
) {
  return proxy(request, params.path, 'PUT')
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: { path: string[] } }
) {
  return proxy(request, params.path, 'PATCH')
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: { path: string[] } }
) {
  return proxy(request, params.path, 'DELETE')
}

async function proxy(
  request: NextRequest,
  pathSegments: string[],
  method: string
): Promise<NextResponse> {
  const upstream = `${API_URL}/${pathSegments.join('/')}`
  const search = request.nextUrl.search

  const headers: Record<string, string> = {}
  const auth = request.headers.get('authorization')
  if (auth) headers['authorization'] = auth
  // Pass through content-type from client (form-urlencoded for /auth/token, json elsewhere)
  const ct = request.headers.get('content-type')
  if (ct) headers['content-type'] = ct

  let body: string | undefined
  if (method !== 'GET' && method !== 'DELETE') {
    try {
      body = await request.text()
    } catch {
      body = undefined
    }
  }

  let upstream_res: Response
  try {
    upstream_res = await fetchApi(`${upstream}${search}`, { method, headers, body })
  } catch {
    return NextResponse.json(
      { detail: 'Could not reach the Olink server. Check your connection and try again.' },
      { status: 502 },
    )
  }

  // A redirect to another site (Google's sign-in for Connect Gmail) has to
  // reach the browser. Followed here, the page came back under this site's
  // address and Google refused the sign-in with "400 malformed request".
  const location = upstream_res.headers.get('location')
  if (location && upstream_res.status >= 300 && upstream_res.status < 400) {
    return NextResponse.redirect(location, upstream_res.status)
  }

  const type = upstream_res.headers.get('content-type') || 'application/json'
  const out: Record<string, string> = { 'content-type': type }
  const disposition = upstream_res.headers.get('content-disposition')
  if (disposition) out['content-disposition'] = disposition
  const cache = upstream_res.headers.get('cache-control')
  if (cache) out['cache-control'] = cache
  // Text and JSON pass through as text; anything else (an invoice PDF) as bytes,
  // because reading a binary body as text corrupts it.
  const isText = /^(text\/|application\/(json|problem\+json|javascript|xml))/i.test(type)
  const data = isText ? await upstream_res.text() : await upstream_res.arrayBuffer()
  return new NextResponse(data, { status: upstream_res.status, headers: out })
}

/**
 * Fetch from the API without following redirects to other sites. A redirect
 * that stays on the API (a trailing-slash fix) is still followed here, as
 * fetch did before; one that leaves it is handed back for the browser.
 */
async function fetchApi(url: string, init: RequestInit): Promise<Response> {
  const apiOrigin = new URL(API_URL).origin
  let current = url
  let opts = init
  for (let hop = 0; hop < 5; hop++) {
    const res = await fetch(current, { ...opts, redirect: 'manual' })
    const location = res.headers.get('location')
    if (res.status < 300 || res.status >= 400 || !location) return res
    const next = new URL(location, current)
    if (next.origin !== apiOrigin) {
      return new Response(null, { status: res.status, headers: { location: next.toString() } })
    }
    current = next.toString()
    // 303, and 301/302 after a POST, become a GET without a body, as browsers do.
    if (res.status === 303 || ((res.status === 301 || res.status === 302) && opts.method !== 'GET')) {
      opts = { ...opts, method: 'GET', body: undefined }
    }
  }
  return new Response(JSON.stringify({ detail: 'The Olink server redirected too many times.' }), {
    status: 502,
    headers: { 'content-type': 'application/json' },
  })
}
