import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { mockApi } from './mock'

/**
 * Home, looked at the way a person sees it: screenshots in Daylight and Blue Hour,
 * and every piece of text measured against what is really behind it (WCAG AA:
 * 4.5:1, or 3:1 for large text). Screenshots and the measurements are written to
 * look/ so CI can keep them as an artifact.
 */
const OUT = path.join(__dirname, '..', 'look')

const FRAUD_WARNING = {
  id: 'f0000000-0000-4000-8000-000000000001',
  thread_id: 'f0000000-0000-4000-8000-000000000002',
  broker_email: 'billing@example-broker.com',
  subject: 'Updated remit-to details for load 4471',
  intent: 'other',
  draft_reply: null,
  action_summary: '[SECURITY] Possible fraud: This email talks about new or changed payment, bank or remit-to details. Call the company on a number you already had before you change anything.',
  context: {
    source: 'fraud_shield',
    fraud_flags: [{ code: 'payment_change', severity: 'high', text: 'This email talks about new or changed payment, bank or remit-to details.' }],
  },
  created_at: new Date(Date.now() - 18 * 3600_000).toISOString(),
}

type Miss = { text: string; ratio: number; need: number; size: string; weight: string; fg: string; bg: string; cls: string }

/** Every visible piece of text whose contrast is under AA, with what it was measured against. */
async function contrastMisses(page: Page): Promise<Miss[]> {
  return page.evaluate(() => {
    type C = [number, number, number, number]
    const parse = (s: string): C | null => {
      const m = s.match(/rgba?\(([^)]+)\)/)
      if (!m) return null
      const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number)
      return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]
    }
    const over = (top: C, under: C): C => {
      const a = top[3] + under[3] * (1 - top[3])
      if (a === 0) return [0, 0, 0, 0]
      const ch = (i: number) => (top[i] * top[3] + under[i] * under[3] * (1 - top[3])) / a
      return [ch(0), ch(1), ch(2), a]
    }
    const lum = (c: C) => {
      const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2])
    }
    const ratio = (a: C, b: C) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
    const layer = (el: Element): C | null => {
      const cs = getComputedStyle(el)
      const bc = parse(cs.backgroundColor)
      if (bc && bc[3] > 0) return bc
      const img = cs.backgroundImage
      if (img && img.startsWith('linear-gradient')) return parse(img)
      return null
    }
    const misses: Miss[] = []
    const seen = new Set<Element>()
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement
      if (!el || seen.has(el) || !n.textContent?.trim()) continue
      seen.add(el)
      if (el.closest('svg, .leaflet-container, [aria-hidden="true"], script, style')) continue
      const r = el.getBoundingClientRect()
      if (r.width < 1 || r.height < 1) continue
      const cs = getComputedStyle(el)
      if (cs.visibility !== 'visible') continue
      if (el.closest('[class*="sr-only"]')) continue
      // Ancestors from the page down; opacity multiplies on the way.
      const chain: Element[] = []
      for (let a: Element | null = el; a; a = a.parentElement) chain.unshift(a)
      let bg: C = [255, 255, 255, 1]
      let opacity = 1
      for (const a of chain) {
        const l = layer(a)
        if (l) bg = over(l, bg)
        opacity *= Number(getComputedStyle(a).opacity || 1)
      }
      if (opacity < 0.05) continue // hidden until hover
      const c = parse(cs.color)
      if (!c) continue
      const fg = over([c[0], c[1], c[2], c[3] * opacity], bg)
      const size = parseFloat(cs.fontSize)
      const weight = Number(cs.fontWeight) || 400
      const large = size >= 24 || (size >= 18.66 && weight >= 700)
      const need = large ? 3 : 4.5
      const got = ratio(fg, bg)
      if (got < need) {
        misses.push({
          text: n.textContent.trim().slice(0, 60), ratio: Math.round(got * 100) / 100, need,
          size: cs.fontSize, weight: String(weight),
          fg: `rgb(${fg.slice(0, 3).map(Math.round).join(',')})`, bg: `rgb(${bg.slice(0, 3).map(Math.round).join(',')})`,
          cls: (typeof el.className === 'string' ? el.className : '').slice(0, 120),
        })
      }
    }
    return misses
  })
}

for (const theme of ['light', 'dark'] as const) {
  test(`Home in ${theme}: screenshots and text contrast`, async ({ page }, info) => {
    await mockApi(page, { overrides: { '/operator/approvals': [FRAUD_WARNING] } })
    await page.addInitScript(t => localStorage.setItem('olink_theme', t), theme)
    await page.goto('/dashboard')
    await expect(page.locator('h1').first()).toHaveText(/Good (morning|afternoon|evening)/)
    await page.waitForLoadState('networkidle')
    // A fraud warning shows on Home as plainly as on Approvals, and goes to that email's phone check.
    const card = page.getByTestId('needs-you-fraud')
    await expect(card).toContainText('Possible fraud')
    await expect(card.getByRole('link', { name: 'Check this email' })).toHaveAttribute('href', `/approvals?open=${FRAUD_WARNING.id}`)
    await expect(card.getByRole('link', { name: /Review and send/ })).toHaveCount(0)
    await page.waitForTimeout(800)
    fs.mkdirSync(OUT, { recursive: true })
    const widths = info.project.name === 'laptop' ? [1280, 1600] : [390]
    for (const w of widths) {
      await page.setViewportSize({ width: w, height: info.project.name === 'laptop' ? 900 : 844 })
      await page.waitForTimeout(400)
      await page.screenshot({ path: path.join(OUT, `home-${theme}-${w}.png`), fullPage: true })
      if (process.env.LOOK_PRINT?.includes('home')) {
        // CI artifacts aren't always reachable, so the picture also goes into the log in chunks.
        const b64 = (await page.screenshot({ type: 'jpeg', quality: 55, fullPage: true })).toString('base64')
        const name = `home-${theme}-${w}`
        for (let i = 0; i * 8000 < b64.length; i++) console.log(`LOOKIMG ${name} ${i} ${b64.slice(i * 8000, (i + 1) * 8000)}`)
      }
    }
    const misses = await contrastMisses(page)
    console.log(`LOOKMISSES ${theme} ${info.project.name} ${JSON.stringify(misses)}`)
    fs.writeFileSync(path.join(OUT, `contrast-${theme}-${info.project.name}.json`), JSON.stringify(misses, null, 2))
    expect(misses, `text under WCAG AA on Home (${theme})`).toEqual([])
  })
}

test('Home fraud card opens that email on Approvals', async ({ page }) => {
  await mockApi(page, { overrides: { '/operator/approvals': [FRAUD_WARNING] } })
  await page.goto(`/approvals?open=${FRAUD_WARNING.id}`)
  await expect(page.getByText('Updated remit-to details for load 4471').filter({ visible: true }).first()).toBeVisible()
  await expect(page.getByText(/fraud/i).filter({ visible: true }).first()).toBeVisible()
  await expect(page).not.toHaveURL(/open=/)
})

// Every dialog is a panel from the right, and the page behind it holds still.
for (const theme of ['light', 'dark'] as const) {
  test(`Panels in ${theme}: slide out from the right and hold the page still`, async ({ page }, info) => {
    await mockApi(page)
    await page.addInitScript(t => localStorage.setItem('olink_theme', t), theme)
    await page.goto('/drivers')
    await page.getByText('Kebede Haile').filter({ visible: true }).first().click()
    const driver = page.getByRole('dialog', { name: 'Kebede Haile' })
    await expect(driver).toBeVisible()
    await driver.getByRole('button', { name: 'Edit' }).click()
    const form = page.getByRole('dialog', { name: 'Edit driver' })
    await expect(form).toBeVisible()
    await page.waitForTimeout(500)
    const vw = page.viewportSize()!.width
    const box = (await form.boundingBox())!
    // Full screen on a phone; from 640px up it floats 10px in from the edges.
    const inset = vw >= 640 ? 10 : 0
    expect(Math.round(box.x + box.width), 'panel sits on the right edge').toBe(vw - inset)
    expect(Math.round(box.y), 'panel runs from the top').toBe(inset)
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow), 'page held still').toBe('hidden')
    fs.mkdirSync(OUT, { recursive: true })
    const name = `panel-${theme}-${vw}`
    await page.screenshot({ path: path.join(OUT, `${name}.png`) })
    if (process.env.LOOK_PRINT?.includes('panel')) {
      const b64 = (await page.screenshot({ type: 'jpeg', quality: 55 })).toString('base64')
      for (let i = 0; i * 8000 < b64.length; i++) console.log(`LOOKIMG ${name} ${i} ${b64.slice(i * 8000, (i + 1) * 8000)}`)
    }
    const misses = await contrastMisses(page)
    console.log(`LOOKMISSES panel-${theme} ${info.project.name} ${JSON.stringify(misses)}`)
    expect(misses, `text under WCAG AA in the panel (${theme})`).toEqual([])
    // Closing both panels lets the page scroll again.
    await page.keyboard.press('Escape')
    await expect(form).toHaveCount(0)
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden')
    await page.keyboard.press('Escape')
    await expect(driver).toBeHidden()
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).overflow)).not.toBe('hidden')
  })
}

test('Load form slides out from the right', async ({ page }) => {
  await mockApi(page)
  await page.goto('/loads?create=1')
  const form = page.getByRole('dialog', { name: 'Load' })
  await expect(form).toBeVisible()
  await page.waitForTimeout(400)
  const box = (await form.boundingBox())!
  const vw = page.viewportSize()!.width
  expect(Math.round(box.x + box.width)).toBe(vw - (vw >= 640 ? 10 : 0))
})

// A panel opened from inside another panel (Send invoice from an open invoice)
// covers the whole window and keeps its fields inside its own margins.
const INV_LOOK = {
  id: 'fa500000-0000-4000-8000-0000000000b1', invoice_number: '1003', status: 'draft', load_id: 'fa500000-0000-4000-8000-0000000000b2',
  load_number: 'OLK-0623', load_status: 'delivered', route: 'Baltimore, MD to New York, NY', delivered_at: '2026-12-14T18:00:00+00:00',
  bill_to_name: 'Northeast Freight Solutions', bill_to_email: 'ap@northeast-freight.example', bill_to_address: null, reference: 'NFS-1003',
  lines: [{ label: 'Linehaul', amount: 3800, detail: null }], linehaul: 3800, fuel_surcharge: null, detention_amount: null,
  detention_detail: null, lumper_amount: null, tonu_amount: null, other_amount: null, other_label: null, total: 3800,
  factoring_company: null, factoring_fee_pct: null, factoring_fee: null, net_amount: null, terms_days: 30,
  created_at: '2026-12-14T18:05:00+00:00', submitted_at: null, sent_to: null, due_at: null, overdue_days: 0,
  factored_at: null, paid_at: null, paid_amount: null, short_paid: null, disputed_reason: null, void_reason: null,
  voided_at: null, notes: null, editable: true, next: ['submitted', 'factored', 'void'],
}

for (const theme of ['light', 'dark'] as const) {
  test(`Invoice panels in ${theme}: Send invoice covers the window, fields inside the margins`, async ({ page }, info) => {
    await mockApi(page, {
      overrides: {
        '/operator/invoices': { invoices: [INV_LOOK], totals: {}, counts: {} },
        [`/operator/invoices/${INV_LOOK.id}`]: { ...INV_LOOK, documents: [], mailbox_connected: true },
      },
    })
    await page.addInitScript(t => localStorage.setItem('olink_theme', t), theme)
    await page.goto(`/billing?invoice=${INV_LOOK.id}`)
    await expect(page.getByRole('button', { name: 'Send to the broker' })).toBeVisible()
    await page.waitForTimeout(600)
    const vw = page.viewportSize()!.width
    const shots: [string, Buffer][] = [[`invoice-${theme}-${vw}`, await page.screenshot({ type: 'jpeg', quality: 55 })]]
    let misses = await contrastMisses(page)
    await page.getByRole('button', { name: 'Send to the broker' }).click()
    const send = page.getByRole('dialog', { name: 'Send invoice 1003' })
    await expect(send).toBeVisible()
    await page.waitForTimeout(600)
    const inset = vw >= 640 ? 10 : 0
    const box = (await send.boundingBox())!
    expect(Math.round(box.x + box.width), 'panel sits on the window edge').toBe(vw - inset)
    expect(Math.round(box.y), 'panel runs from the top of the window').toBe(inset)
    expect(Math.round(box.y + box.height), 'panel runs to the bottom of the window').toBe(page.viewportSize()!.height - inset)
    const label = (await send.getByText('To', { exact: true }).boundingBox())!
    expect(label.x - box.x, 'field labels keep the panel margin').toBeGreaterThanOrEqual(20)
    shots.push([`invoice-send-${theme}-${vw}`, await page.screenshot({ type: 'jpeg', quality: 55 })])
    misses = misses.concat(await contrastMisses(page))
    fs.mkdirSync(OUT, { recursive: true })
    for (const [name, buf] of shots) {
      fs.writeFileSync(path.join(OUT, `${name}.jpg`), buf)
      if (process.env.LOOK_PRINT?.includes('invoice')) {
        const b64 = buf.toString('base64')
        for (let i = 0; i * 8000 < b64.length; i++) console.log(`LOOKIMG ${name} ${i} ${b64.slice(i * 8000, (i + 1) * 8000)}`)
      }
    }
    console.log(`LOOKMISSES invoice-${theme} ${info.project.name} ${JSON.stringify(misses)}`)
    expect(misses, `text under WCAG AA on the invoice panels (${theme})`).toEqual([])
    await page.keyboard.press('Escape')
    await expect(send).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Send to the broker' })).toBeVisible()
  })
}
