/**
 * Proxy /api/proxy/** → Cloud Run API.
 * Avoids CORS on mobile browsers — all driver API calls go server-to-server.
 */
import { NextRequest, NextResponse } from 'next/server'

const API_URL = process.env.API_URL || 'http://localhost:8000'

export async function GET(req: NextRequest, { params }: { params: { path: string[] } }) {
  return proxy(req, params.path, 'GET')
}
export async function POST(req: NextRequest, { params }: { params: { path: string[] } }) {
  return proxy(req, params.path, 'POST')
}
export async function PUT(req: NextRequest, { params }: { params: { path: string[] } }) {
  return proxy(req, params.path, 'PUT')
}
export async function DELETE(req: NextRequest, { params }: { params: { path: string[] } }) {
  return proxy(req, params.path, 'DELETE')
}

async function proxy(req: NextRequest, pathSegments: string[], method: string) {
  const upstream = `${API_URL}/${pathSegments.join('/')}${req.nextUrl.search}`
  const headers: Record<string, string> = {}
  const auth = req.headers.get('authorization')
  if (auth) headers['authorization'] = auth
  const ct = req.headers.get('content-type')
  if (ct) headers['content-type'] = ct

  let body: string | undefined
  if (method !== 'GET' && method !== 'DELETE') {
    body = await req.text().catch(() => undefined)
  }

  const res = await fetch(upstream, { method, headers, body })
  const data = await res.text()
  return new NextResponse(data, {
    status: res.status,
    headers: { 'content-type': res.headers.get('content-type') || 'application/json' },
  })
}
