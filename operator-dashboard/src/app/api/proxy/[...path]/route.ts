/**
 * Proxy all /api/proxy/** requests to the Cloud Run API.
 * This avoids CORS issues when static HTML pages call the API from the browser.
 *
 * Usage from olink.js:
 *   fetch('/api/proxy/operator/inbox', { headers: { Authorization: 'Bearer ...' } })
 *   → proxied to process.env.API_URL + '/operator/inbox'
 */

import { NextRequest, NextResponse } from 'next/server'

const API_URL = process.env.API_URL || 'http://localhost:8000'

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

  const upstream_res = await fetch(`${upstream}${search}`, {
    method,
    headers,
    body,
  })

  const data = await upstream_res.text()
  return new NextResponse(data, {
    status: upstream_res.status,
    headers: { 'content-type': upstream_res.headers.get('content-type') || 'application/json' },
  })
}
