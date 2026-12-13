import { expect, test } from '@playwright/test'
import { collectErrors, mockApi } from './mock'

test('payroll: a settlement opens with its Statement action', async ({ page }) => {
  await mockApi(page)
  await page.goto('/payroll')
  // The driver filter also lists the name, as a hidden <option>: click the row.
  await page.getByText('Abebe Girma').filter({ visible: true }).first().click()
  await expect(page.getByRole('button', { name: /view, print or share statement/i })).toBeVisible()
})

test('search: Ctrl+K finds a driver and opens their panel', async ({ page }) => {
  await mockApi(page)
  await page.goto('/dashboard')
  await expect(page.locator('h1').first()).toBeVisible()
  await page.keyboard.press('Control+k')
  const box = page.getByRole('dialog', { name: 'Search' })
  await expect(box).toBeVisible()
  await box.getByRole('textbox').fill('kebede')
  // The driver, plus the loads they are on (matched by driver name).
  const driver = box.getByRole('button', { name: /^Kebede Haile/ })
  await expect(driver).toBeVisible()
  await expect(box.getByText('Drivers', { exact: true })).toBeVisible()
  await driver.click()
  await expect(page).toHaveURL(/\/drivers/)
  await expect(page.getByText('Kebede Haile').first()).toBeVisible()
})

test('spanish: the dashboard reads in Spanish when chosen', async ({ page }) => {
  const errors = collectErrors(page)
  await mockApi(page, { lang: 'es' })
  await page.goto('/dashboard')
  await expect(page.locator('h1').first()).toHaveText(/Buen(os|as) (días|tardes|noches)/)
  await expect(page.locator('html')).toHaveAttribute('lang', 'es')
  expect(errors).toEqual([])
})

test('trial: a locked trial shows the plan picker wall', async ({ page }) => {
  await mockApi(page, {
    overrides: {
      '/operator/subscription': {
        tier: 'trial', status: 'past_due', interval: 'monthly', current_period_end: '2026-10-01T00:00:00+00:00',
        days_remaining: 0, enforced: true, needs_renewal: true, plan: null, billing_enabled: true,
      },
    },
  })
  await page.goto('/dashboard')
  const wall = page.getByRole('alertdialog', { name: 'Free trial ended' })
  await expect(wall).toBeVisible()
  await expect(wall.getByRole('radio')).toHaveCount(3)
  await expect(wall.getByRole('button', { name: /Continue with Starter/ })).toBeEnabled()
})

test('trial: a running trial shows the countdown banner', async ({ page }) => {
  await mockApi(page, {
    overrides: {
      '/operator/subscription': {
        tier: 'trial', status: 'active', interval: 'monthly', current_period_end: '2026-12-01T00:00:00+00:00',
        days_remaining: 5, enforced: true, needs_renewal: false, plan: null, billing_enabled: true,
      },
    },
  })
  await page.goto('/dashboard')
  await expect(page.getByRole('status').filter({ hasText: 'Free trial' })).toContainText('5 days left')
})

test('brokers: a saved broker shows its FMCSA check, terms and days to pay', async ({ page }) => {
  const errors = collectErrors(page)
  await mockApi(page)
  await page.goto('/brokers')
  await expect(page.locator('h1').first()).toHaveText(/Brokers/)
  // The blocked chip narrows the list to the one blocked broker.
  await page.getByRole('tab', { name: /^Blocked/ }).first().click()
  await expect(page.getByText('Prime Routes LLC').filter({ visible: true }).first()).toBeVisible()
  await expect(page.getByText('Summit Transport Brokers').filter({ visible: true })).toHaveCount(0)
  await page.getByRole('tab', { name: /^All/ }).first().click()
  await page.getByText('Summit Transport Brokers').filter({ visible: true }).first().click()
  const panel = page.getByRole('dialog')
  await expect(panel.getByText('FMCSA: authorized')).toBeVisible()
  await expect(panel.getByText('Allowed to operate, with active broker authority.')).toBeVisible()
  await expect(panel.getByText('30 days')).toBeVisible()
  await expect(panel.getByText('24 days')).toBeVisible()
  await expect(panel.getByRole('button', { name: /check again/i })).toBeVisible()
  expect(errors, 'uncaught errors').toEqual([])
})

test('brokers: a broker only seen on loads offers to be saved', async ({ page }) => {
  await mockApi(page)
  await page.goto('/brokers')
  await page.getByRole('tab', { name: /^Not saved/ }).first().click()
  await page.getByText('Velocity Freight Services').filter({ visible: true }).first().click()
  await page.getByRole('button', { name: 'Save this broker' }).click()
  const form = page.getByRole('dialog', { name: 'Save broker' })
  await expect(form.getByLabel('Company name')).toHaveValue('Velocity Freight Services')
})
