import type { Page, Route } from '@playwright/test'
import fixtures from './fixtures/api.json'

type Fixtures = Record<string, unknown>
const data = fixtures as Fixtures

export interface MockOptions {
  /** Override any GET response by path, e.g. { '/operator/subscription': {...} }. */
  overrides?: Fixtures
  /** UI language stored on the device before the page loads. */
  lang?: 'en' | 'es'
}

/**
 * Signs the browser in with a fake token and answers every /api/proxy call from
 * the recorded fixtures. Writes (POST/PUT/PATCH/DELETE) succeed with `{}`. The
 * live event stream and third-party map tiles are blocked so runs are stable.
 */
export async function mockApi(page: Page, opts: MockOptions = {}) {
  await page.addInitScript(([lang]) => {
    localStorage.setItem('olink_token', 'e2e-token')
    localStorage.setItem('olink_user', 'Demo Owner')
    localStorage.setItem('olink_theme', 'dark')
    if (lang) localStorage.setItem('olink_lang', lang)
  }, [opts.lang ?? 'en'])

  await page.route('**/api/proxy/**', async (route: Route) => {
    const url = new URL(route.request().url())
    const path = url.pathname.replace(/^\/api\/proxy/, '')
    if (path.endsWith('/stream')) return route.abort()
    if (route.request().method() !== 'GET') return route.fulfill({ json: {} })
    const all = { ...data, ...(opts.overrides ?? {}) }
    if (path in all) return route.fulfill({ json: all[path] })
    // Detail routes fall back to the matching item in the list fixture.
    const m = path.match(/^(\/operator\/(?:loads|inbox|settlements))\/([^/]+)$/)
    if (m && Array.isArray(all[m[1]])) {
      const hit = (all[m[1]] as { id: string }[]).find(x => x.id === m[2])
      if (hit) return route.fulfill({ json: hit })
    }
    return route.fulfill({ json: [] })
  })

  // Keep runs offline and deterministic: no map tiles or other third parties
  // (Google Fonts are allowed so text measures the same as in production).
  await page.route(/^https?:\/\/(?!localhost|127\.0\.0\.1|fonts\.(googleapis|gstatic)\.com)/, r => r.abort())
}

/** Fail the test on uncaught page errors (React crashes, bad JSON, …). */
export function collectErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  return errors
}
