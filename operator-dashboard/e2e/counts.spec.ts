import { expect, test } from '@playwright/test'
import fixtures from './fixtures/api.json'
import { mockApi } from './mock'

/**
 * The Loads status tabs count each load once. 'Delivered' and 'Cancelled' are
 * both a stage and a status, and a shared counter once counted them twice
 * (27 delivered showed as 54).
 */
type Load = { id: string; status: string }
const recorded = (fixtures as Record<string, unknown>)['/operator/loads'] as Load[]

test('Loads tabs count delivered and cancelled loads once', async ({ page }) => {
  const cancelled = { ...recorded[0], id: 'c0000000-0000-4000-8000-000000000001', load_number: 'OLK-CANCEL-1', status: 'cancelled' }
  const loads = [...recorded, cancelled]
  const n = (s: string) => loads.filter(l => l.status === s).length

  await mockApi(page, { overrides: { '/operator/loads': loads } })
  await page.goto('/loads')
  const tabs = page.getByRole('tablist', { name: 'Filter by status' })
  await expect(tabs.getByRole('tab', { name: /^All/ })).toContainText(String(loads.length))
  await expect(tabs.getByRole('tab', { name: /^Delivered/ })).toHaveText(`Delivered${n('delivered')}`)
  await expect(tabs.getByRole('tab', { name: /^Cancelled/ })).toHaveText(`Cancelled${n('cancelled')}`)

  // On the road: the tab and its "Every step" chip agree, and the steps add up to it.
  const road = loads.filter(l => ['dispatched', 'at_pickup', 'picked_up', 'in_transit', 'at_delivery'].includes(l.status)).length
  await tabs.getByRole('tab', { name: /^On the road/ }).click()
  const steps = page.getByRole('tablist', { name: 'Step on the road' })
  await expect(steps.getByRole('tab', { name: /^Every step/ })).toHaveText(`Every step${road}`)
  const stepNums = await steps.getByRole('tab').evaluateAll(els => els.slice(1).map(e => Number(e.textContent?.match(/(\d+)$/)?.[1] ?? 0)))
  expect(stepNums.reduce((a, b) => a + b, 0)).toBe(road)
})
