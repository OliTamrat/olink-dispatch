import { expect, test } from '@playwright/test'
import { collectErrors, mockApi } from './mock'

/**
 * Every dashboard page renders without crashing and without sideways scroll,
 * at phone and laptop width. The page title (serif h1) proves it rendered.
 */
const PAGES = [
  ['/dashboard', /Good (morning|afternoon|evening)/],
  ['/approvals', /Approvals/],
  ['/inbox', /Inbox/],
  ['/loads', /Loads/],
  ['/find-loads', /Find loads/],
  ['/drivers', /Drivers/],
  ['/fleet-map', /Fleet/],
  ['/payroll', /Payroll/],
  ['/analytics', /Analytics/],
  ['/eld', /ELD/],
  ['/ifta', /IFTA/],
  ['/audit', /Audit/],
  ['/failed-emails', /Failed emails/],
  ['/settings', /Settings/],
  ['/support', /Support/],
  ['/brokers', /Brokers/],
  ['/billing', /Billing/],
  ['/profit', /Profit/],
  ['/maintenance', /Service log/],
  ['/renewals', /Renewals/],
  ['/terms', /Terms of Service/],
  ['/privacy', /Privacy Policy/],
] as const

for (const [path, title] of PAGES) {
  test(`${path} renders and fits the screen`, async ({ page }) => {
    const errors = collectErrors(page)
    await mockApi(page)
    await page.goto(path)
    await expect(page.locator('h1').first()).toHaveText(title)
    await page.waitForLoadState('networkidle')
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow, 'page scrolls sideways').toBeLessThanOrEqual(1)
    expect(errors, 'uncaught errors').toEqual([])
  })
}

test('landing page renders and fits the screen', async ({ page }) => {
  const errors = collectErrors(page)
  await page.goto('/')
  await expect(page.locator('h1').first()).toContainText('Every broker email.')
  await expect(page.getByRole('contentinfo')).toContainText('Olink Technologies LLC')
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow, 'page scrolls sideways').toBeLessThanOrEqual(1)
  expect(errors).toEqual([])
})

test('sign-in page renders', async ({ page }) => {
  const errors = collectErrors(page)
  await page.goto('/login')
  await expect(page.getByRole('button', { name: /sign in/i })).toBeVisible()
  expect(errors).toEqual([])
})

// Spanish runs ~20–30% longer than English: the same pages must still fit.
for (const [path] of PAGES) {
  test(`${path} in Spanish renders and fits the screen`, async ({ page }) => {
    const errors = collectErrors(page)
    await mockApi(page, { lang: 'es' })
    await page.goto(path)
    await expect(page.locator('h1').first()).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('lang', 'es')
    await page.waitForLoadState('networkidle')
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow, 'page scrolls sideways').toBeLessThanOrEqual(1)
    expect(errors, 'uncaught errors').toEqual([])
  })
}

test('Terms and Privacy show the published text, with none of the drafting notes', async ({ page }) => {
  for (const path of ['/terms', '/privacy']) {
    await page.goto(path)
    const text = await page.locator('main').innerText()
    expect(text).toContain('Olink Technologies LLC')
    expect(text).toContain('Last updated: 16 December 2026'.toUpperCase())
    for (const draft of ['FOR COUNSEL', 'OLINK TO CONFIRM', 'date of publication', 'Draft for legal review', 'Drafting notes']) {
      expect(text, `${path} still shows "${draft}"`).not.toContain(draft)
    }
    expect(text).not.toMatch(/\bN\d{1,2}\b/)
  }
})
