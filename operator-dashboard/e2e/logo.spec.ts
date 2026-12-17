import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { mockApi } from './mock'

/**
 * The approved Olink Dispatch logo shows, loaded, wherever the product names itself:
 * the landing page, sign-in, the dashboard (both themes), and the legal and help pages.
 * The browser tab icon, home-screen icon and share card point at the new files.
 * Screenshots of each spot go to look/ (kept as a CI artifact).
 */
const OUT = path.join(__dirname, '..', 'look')

async function logosLoaded(page: Page, selector: string) {
  const imgs = page.locator(selector)
  // In auto tone the light file comes first and is hidden in dark mode, so wait for a visible one.
  await expect(imgs.filter({ visible: true }).first()).toBeVisible()
  const sizes = await imgs.evaluateAll(els =>
    els.filter(e => (e as HTMLElement).offsetParent !== null).map(e => (e as HTMLImageElement).naturalWidth))
  expect(sizes.length, `visible logos for ${selector}`).toBeGreaterThan(0)
  for (const w of sizes) expect(w, 'logo file loaded').toBeGreaterThan(0)
}

async function shot(page: Page, name: string, clip?: { height: number }) {
  fs.mkdirSync(OUT, { recursive: true })
  const vp = page.viewportSize()!
  const opts = clip ? { clip: { x: 0, y: 0, width: vp.width, height: clip.height } } : {}
  await page.screenshot({ path: path.join(OUT, `logo-${name}.png`), ...opts })
  if (process.env.LOOK_PRINT?.includes('logo')) {
    const b64 = (await page.screenshot({ type: 'jpeg', quality: 60, ...opts })).toString('base64')
    for (let i = 0; i * 8000 < b64.length; i++) console.log(`LOOKIMG logo-${name} ${i} ${b64.slice(i * 8000, (i + 1) * 8000)}`)
  }
}

test('Landing: header and footer show the one-line logo, share card and icons are the new ones', async ({ page }, info) => {
  await page.goto('/')
  await logosLoaded(page, 'a.brand img[src="/brand/olink-dispatch-line-on-dark.svg"]')
  await expect(page.getByRole('link', { name: 'Olink Dispatch home' }).first()).toBeVisible()
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /\/brand\/olink-dispatch-share-1200x630\.png$/)
  await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute('content', /\/brand\/olink-dispatch-share-1200x630\.png$/)
  await expect(page.locator('link[rel="icon"][type="image/svg+xml"]')).toHaveAttribute('href', /^\/icon\.svg/)
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', /^\/apple-icon\.png/)
  await page.waitForTimeout(600)
  await shot(page, `landing-${info.project.name}`, { height: 140 })
  for (const p of ['/favicon.ico', '/icon.svg', '/apple-icon.png', '/brand/olink-dispatch-share-1200x630.png', '/brand/olink-dispatch-icon-512.png']) {
    const r = await page.request.get(p)
    expect(r.status(), p).toBe(200)
  }
})

test('Sign-in shows the logo', async ({ page }, info) => {
  await page.goto('/login')
  await logosLoaded(page, 'img[src^="/brand/olink-dispatch-line-on-"]')
  await shot(page, `login-${info.project.name}`, { height: 260 })
})

for (const theme of ['light', 'dark'] as const) {
  test(`Dashboard in ${theme}: the logo in the side bar or top bar matches the theme`, async ({ page }, info) => {
    await mockApi(page)
    await page.addInitScript(t => localStorage.setItem('olink_theme', t), theme)
    await page.goto('/dashboard')
    await expect(page.locator('h1').first()).toBeVisible()
    await logosLoaded(page, `img[src="/brand/olink-dispatch-line-on-${theme}.svg"]`)
    // the other tone's file stays hidden
    const other = theme === 'dark' ? 'light' : 'dark'
    const shown = await page.locator(`img[src="/brand/olink-dispatch-line-on-${other}.svg"]`).evaluateAll(
      els => els.filter(e => (e as HTMLElement).offsetParent !== null).length)
    expect(shown).toBe(0)
    await page.waitForTimeout(400)
    await shot(page, `dashboard-${theme}-${info.project.name}`, { height: 200 })
  })
}

for (const p of ['/terms', '/help']) {
  test(`${p} shows the logo on light`, async ({ page }, info) => {
    await page.goto(p)
    await logosLoaded(page, 'img[src="/brand/olink-dispatch-line-on-light.svg"]')
    await shot(page, `${p.slice(1)}-${info.project.name}`, { height: 120 })
  })
}
