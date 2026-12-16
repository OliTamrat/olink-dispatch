import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { mockApi } from './mock'

/**
 * WCAG 2.1 A and AA rules that a browser can check by itself (axe-core), on every
 * page, in light and dark, at phone and laptop width. Keyboard use, screen-reader
 * wording and zoom still need a person.
 */
const PAGES = [
  '/dashboard', '/approvals', '/inbox', '/loads', '/find-loads', '/drivers', '/fleet-map',
  '/payroll', '/analytics', '/eld', '/ifta', '/audit', '/failed-emails', '/settings',
  '/support', '/brokers', '/billing', '/profit', '/maintenance', '/renewals', '/', '/login',
  '/terms', '/privacy',
]

for (const theme of ['light', 'dark'] as const) {
  for (const path of PAGES) {
    test(`${path} in ${theme} meets WCAG 2.1 AA checks`, async ({ page }, info) => {
      await mockApi(page)
      await page.addInitScript(t => localStorage.setItem('olink_theme', t), theme)
      await page.goto(path)
      await expect(page.locator('h1').first()).toBeVisible()
      await page.waitForLoadState('networkidle')
      await page.waitForTimeout(500)
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze()
      const found = violations.map(v => ({
        rule: v.id, impact: v.impact, help: v.help,
        nodes: v.nodes.slice(0, 6).map(n => ({ target: n.target.join(' '), summary: (n.failureSummary ?? '').slice(0, 240), html: n.html.slice(0, 160) })),
        count: v.nodes.length,
      }))
      if (found.length) console.log(`A11Y ${theme} ${info.project.name} ${path} ${JSON.stringify(found)}`)
      if (!process.env.A11Y_REPORT_ONLY) expect(found, `WCAG AA problems on ${path} (${theme})`).toEqual([])
    })
  }
}
