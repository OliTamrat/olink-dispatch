import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { collectErrors, mockApi } from './mock'
import { driverSettlementStatement, type StatementCompany } from '../src/lib/payStatement'

/**
 * A carrier's own logo and colour (ADR-0022): the Settings card, the logo in the
 * top bar and the account menu (never in the sidebar, which keeps Olink Dispatch's
 * mark to itself), and a driver pay statement printed with them.
 * Screenshots go to look/ (kept as a CI artifact) for review.
 */
const OUT = path.join(__dirname, '..', 'look')
const LOGO_URL = 'https://storage.example.test/sign/carrier/branding/logo-test.png?token=t'
const LOGO = fs.readFileSync(path.join(__dirname, 'fixtures', 'sample-carrier-logo.png'))

const BRANDED = {
  logo_url: LOGO_URL,
  brand_color: '#1f4e79',
  has_logo: true,
  default_brand_color: '#6d28d9',
  min_contrast: 4.5,
  logo_max_bytes: 5242880,
}

async function serveLogo(page: Page) {
  // Registered after mockApi, so it wins over its "no third parties" rule for this one file.
  await page.route('https://storage.example.test/**', r => r.fulfill({ body: LOGO, contentType: 'image/png' }))
}

type Clip = { x: number; y: number; width: number; height: number }

async function shot(page: Page, name: string, target?: ReturnType<Page['locator']>, clip?: Clip) {
  fs.mkdirSync(OUT, { recursive: true })
  const file = path.join(OUT, `branding-${name}.png`)
  if (target) await target.screenshot({ path: file })
  else await page.screenshot({ path: file, clip })
  if (process.env.LOOK_PRINT?.includes('branding')) {
    const jpg = target ? await target.screenshot({ type: 'jpeg', quality: 70 }) : await page.screenshot({ type: 'jpeg', quality: 70, clip })
    const b64 = jpg.toString('base64')
    for (let i = 0; i * 8000 < b64.length; i++) console.log(`LOOKIMG branding-${name} ${i} ${b64.slice(i * 8000, (i + 1) * 8000)}`)
  }
}

for (const theme of ['dark', 'light'] as const) {
  test(`Settings shows the carrier's logo and colour; the top bar and account menu show the logo (${theme})`, async ({ page }, info) => {
    const errors = collectErrors(page)
    await mockApi(page, { overrides: { '/operator/branding': BRANDED } })
    await serveLogo(page)
    await page.addInitScript(t => localStorage.setItem('olink_theme', t), theme)
    await page.goto('/settings?tab=carrier')

    const card = page.getByRole('region', { name: 'Your logo and colour' })
    await expect(page.getByRole('heading', { name: 'Your logo and colour' })).toBeVisible()
    const logo = page.getByRole('img', { name: 'Your logo' })
    await expect(logo).toBeVisible()
    expect(await logo.evaluate(e => (e as HTMLImageElement).naturalWidth), 'logo file loaded').toBeGreaterThan(0)
    await expect(page.getByRole('button', { name: 'Replace logo' })).toBeVisible()
    await expect(page.getByText('Using your colour.')).toBeVisible()

    // A colour too light for white paper is caught before it can be saved.
    const hex = page.getByLabel('Brand colour', { exact: true })
    await hex.fill('#ffd400')
    await expect(page.getByText(/too light to read on white paper/)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Save colour' })).toBeDisabled()
    await hex.fill('#1f4e79')

    await card.scrollIntoViewIfNeeded()
    await page.waitForTimeout(300)
    await shot(page, `settings-${theme}-${info.project.name}`, card)

    // The sidebar keeps Olink Dispatch's mark alone.
    await expect(page.locator(`aside img[src="${LOGO_URL}"]`)).toHaveCount(0)

    const laptop = info.project.name === 'laptop'
    if (laptop) {
      const badge = page.getByTestId('carrier-badge')
      await expect(badge).toBeVisible()
      await expect(badge).toContainText('Get It Trucking LLC')
      const barLogo = badge.locator('img')
      expect(await barLogo.evaluate(e => (e as HTMLImageElement).naturalWidth), 'top bar logo loaded').toBeGreaterThan(0)
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.waitForTimeout(200)
      await shot(page, `topbar-${theme}`, undefined, { x: 0, y: 0, width: 1280, height: 170 })
    } else {
      // No room on a phone's bar: the logo waits in the account menu.
      await expect(page.getByTestId('carrier-badge')).toHaveCount(0)
    }

    await page.locator('header').getByRole('button', { name: /, Account$/ }).click()
    const inMenu = page.getByTestId('carrier-account')
    await expect(inMenu).toBeVisible()
    await expect(inMenu).toContainText('Get It Trucking LLC')
    expect(await inMenu.locator('img').evaluate(e => (e as HTMLImageElement).naturalWidth), 'account menu logo loaded').toBeGreaterThan(0)
    await page.waitForTimeout(200)
    await shot(page, `account-${theme}-${info.project.name}`, undefined,
      laptop ? { x: 760, y: 0, width: 520, height: 400 } : { x: 0, y: 0, width: 390, height: 460 })
    expect(errors).toEqual([])
  })
}

test('Without a logo, Settings offers the upload and keeps Olink Dispatch violet', async ({ page }) => {
  const errors = collectErrors(page)
  await mockApi(page)
  await page.goto('/settings?tab=carrier')
  await expect(page.getByRole('heading', { name: 'Your logo and colour' })).toBeVisible()
  await expect(page.getByText('No logo yet')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Upload logo' })).toBeVisible()
  await expect(page.getByText('Using Olink Dispatch’s violet until you pick your own.')).toBeVisible()
  await expect(page.locator('img[src^="https://storage."]')).toHaveCount(0)
  await expect(page.getByTestId('carrier-badge')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('A driver pay statement prints with the carrier logo and colour', async ({ page }, info) => {
  test.skip(info.project.name !== 'laptop', 'one paper size is enough')
  await serveLogo(page)
  const company: StatementCompany = {
    name: 'Harbor Line Freight (test)',
    address: '100 Example Way, Baltimore, MD 21201',
    phone: '+14105550100',
    email: 'billing@example.test',
    mc_number: 'MC-000000',
    dot_number: '0000000',
  }
  const settlement = {
    id: '7c1e2a90-0000-4000-8000-000000000001',
    period_start: '2026-12-07',
    period_end: '2026-12-13',
    loads: [
      { route: 'Baltimore, MD → Columbus, OH', pickDate: '2026-12-08', delDate: '2026-12-09', amount: 1800 },
      { route: 'Columbus, OH → Richmond, VA', pickDate: '2026-12-10', delDate: '2026-12-11', amount: 1450 },
    ],
    deductions: [{ label: 'Fuel', amount: 412.5 }, { label: 'Dispatch fee', amount: 260 }],
    gross_pay: 3250,
    net_pay: 2577.5,
    status: 'finalized',
    truck_unit: '12',
    driver_name: 'Sample Driver',
  }
  const when = new Date('2026-12-18T15:00:00Z')
  for (const [name, c] of [
    ['plain', company],
    ['branded', { ...company, logo_url: LOGO_URL, brand_color: '#1f4e79' }],
  ] as const) {
    await page.setContent(driverSettlementStatement(settlement, c, when), { waitUntil: 'load' })
    const img = page.locator('img.brand-logo')
    if (name === 'branded') {
      await expect(img).toBeVisible()
      expect(await img.evaluate(e => (e as HTMLImageElement).naturalWidth), 'statement logo loaded').toBeGreaterThan(0)
    } else {
      await expect(img).toHaveCount(0)
    }
    await shot(page, `pay-statement-${name}`)
  }
})
