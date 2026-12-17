/**
 * Screen check for the Dispatch and Driver apps (CI only).
 *
 * Renders every screen of one app (LOOK_APP) at one phone size (LOOK_DEVICE)
 * from the web export, answers every API call from recorded data, draws the
 * phone's own status bar / Dynamic Island / home indicator / Android buttons
 * over the page, and prints JPEG screenshots plus axe and measurement results
 * into the job log, where the review reads them.
 */
import { test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

type Insets = { top: number; bottom: number; left: number; right: number }
const DEVICES: Record<string, { w: number; h: number; insets: Insets; kind: 'home-button' | 'island' | 'android' }> = {
  se: { w: 375, h: 667, insets: { top: 20, bottom: 0, left: 0, right: 0 }, kind: 'home-button' },
  pro: { w: 402, h: 874, insets: { top: 62, bottom: 34, left: 0, right: 0 }, kind: 'island' },
  android: { w: 360, h: 800, insets: { top: 28, bottom: 48, left: 0, right: 0 }, kind: 'android' },
}
const APP = (process.env.LOOK_APP || 'dispatch') as 'dispatch' | 'driver'
const DEV_NAME = process.env.LOOK_DEVICE || 'pro'
const DEV = DEVICES[DEV_NAME]
const SIDE = process.env.LOOK_SIDE ? `${process.env.LOOK_SIDE}-` : ''
const SCALE = Number(process.env.LOOK_SCALE || 1.5)
const ONLY = process.env.LOOK_ONLY ? new RegExp(process.env.LOOK_ONLY) : null

const fx = (f: string) => JSON.parse(readFileSync(join(__dirname, f), 'utf8'))
const FIXTURES: Record<string, unknown> = APP === 'dispatch'
  ? { ...fx('../../operator-dashboard/e2e/fixtures/api.json'), ...fx('fixtures/dispatch-extra.json') }
  : fx('fixtures/driver.json')

// A token the driver app can read the expiry of (far future), so it never tries to renew it.
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
const DRIVER_TOKEN = `${b64({ alg: 'none' })}.${b64({ sub: 'look', exp: 4102444800 })}.look`

type State = 'new' | 'out' | 'in'
type Shot = { name: string; path: string; state: State }
const L1 = '53ff5496-530d-4ad9-a082-bc4f7a293a3c'
const ROUTES: Shot[] = APP === 'dispatch' ? [
  { name: 'onboarding', path: '/onboarding', state: 'new' },
  { name: 'sign-in', path: '/', state: 'out' },
  { name: 'command', path: '/command', state: 'in' },
  { name: 'inbox', path: '/inbox', state: 'in' },
  { name: 'loads', path: '/loads', state: 'in' },
  { name: 'fleet', path: '/fleet', state: 'in' },
  { name: 'business', path: '/activity', state: 'in' },
  { name: 'find-loads', path: '/find-loads', state: 'in' },
  { name: 'load-detail', path: `/load/${L1}`, state: 'in' },
  { name: 'driver-detail', path: '/driver/ba256810-ae1c-4f7c-b2a6-383753109f4f', state: 'in' },
  { name: 'thread', path: '/thread/05c69042-2c8a-46cc-934b-d1ee8a13a7d7', state: 'in' },
  { name: 'approval', path: '/approval/bcf13a38-d469-453c-b31b-ba449670f498', state: 'in' },
  { name: 'renewals', path: '/renewals', state: 'in' },
  { name: 'maintenance', path: '/maintenance', state: 'in' },
  { name: 'deductions', path: '/deductions', state: 'in' },
  { name: 'profit', path: '/profit', state: 'in' },
  { name: 'team', path: '/team', state: 'in' },
  { name: 'brokers', path: '/brokers', state: 'in' },
] : [
  { name: 'onboarding', path: '/onboarding', state: 'new' },
  { name: 'sign-in', path: '/', state: 'out' },
  { name: 'otp', path: '/otp?phone=%2B14045550187', state: 'out' },
  // Sign-in design options for Oli to pick from (Dec 17); dropped once he picks.
  { name: 'design-a', path: '/design-a', state: 'out' },
  { name: 'design-a-filled', path: '/design-a?phone=4045550187', state: 'out' },
  { name: 'design-a-code', path: '/design-a-code?phone=4045550187&code=4821', state: 'out' },
  { name: 'design-a-intro1', path: '/design-a-intro', state: 'out' },
  { name: 'design-a-intro2', path: '/design-a-intro?p=1', state: 'out' },
  { name: 'design-a-intro3', path: '/design-a-intro?p=2', state: 'out' },
  { name: 'design-b', path: '/design-b', state: 'out' },
  { name: 'design-b-filled', path: '/design-b?phone=4045550187', state: 'out' },
  { name: 'design-b-code', path: '/design-b-code?phone=4045550187&code=4821', state: 'out' },
  { name: 'design-b-intro1', path: '/design-b-intro', state: 'out' },
  { name: 'design-b-intro2', path: '/design-b-intro?p=1', state: 'out' },
  { name: 'design-b-intro3', path: '/design-b-intro?p=2', state: 'out' },
  { name: 'design-c', path: '/design-c', state: 'out' },
  { name: 'design-c-filled', path: '/design-c?phone=4045550187', state: 'out' },
  { name: 'design-c-code', path: '/design-c-code?phone=4045550187&code=4821', state: 'out' },
  { name: 'design-c-intro', path: '/design-c-intro', state: 'out' },
  { name: 'home', path: '/', state: 'in' },
  { name: 'loads', path: '/loads', state: 'in' },
  { name: 'fuel', path: '/fuel', state: 'in' },
  { name: 'pay', path: '/pay', state: 'in' },
  { name: 'account', path: '/account', state: 'in' },
  { name: 'load-detail', path: `/load/${L1}`, state: 'in' },
  ...['profile', 'truck', 'cdl', 'insurance', 'fuelcard', 'gps', 'notifications', 'language', 'safety', 'settings', 'help', 'legal']
    .map((n) => ({ name: `account-${n}`, path: `/account/${n}`, state: 'in' as State })),
]

function print(kind: string, name: string, data: string) {
  const size = 60_000
  const n = Math.ceil(data.length / size)
  for (let i = 0; i < n; i++) console.log(`${kind} ${name} ${i + 1}/${n} ${data.slice(i * size, (i + 1) * size)}`)
}

async function prepare(page: Page, state: State) {
  await page.clock.setFixedTime(new Date('2026-10-09T14:30:00Z'))
  await page.addInitScript(([app, state, insets, token]) => {
    ;(window as any).__LOOK = { insets }
    localStorage.clear()
    if (app === 'dispatch') {
      if (state !== 'new') localStorage.setItem('ss:olink_dispatch_onboarded', '1')
      if (state === 'in') { localStorage.setItem('ss:auth_token', 'look-token'); localStorage.setItem('ss:user_role', 'owner') }
    } else {
      if (state !== 'new') localStorage.setItem('olink_onboarding_complete', 'true')
      if (state === 'in') localStorage.setItem('ss:olink_token', token as string)
    }
  }, [APP, state, DEV.insets, DRIVER_TOKEN] as const)

  await page.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const isApi = /run\.app$|olink/i.test(url.hostname)
    if (!isApi) return route.abort()
    if (req.method() !== 'GET') return route.fulfill({ json: {} })
    const path = url.pathname
    if (path in FIXTURES) return route.fulfill({ json: FIXTURES[path] })
    const m = path.match(/^(.*)\/([^/]+)$/)
    const list = m ? FIXTURES[m[1]] : undefined
    const arr = Array.isArray(list) ? list : list && typeof list === 'object' ? Object.values(list).find(Array.isArray) : undefined
    const hit = (arr as { id?: string }[] | undefined)?.find((x) => x?.id === m![2])
    if (hit) return route.fulfill({ json: hit })
    console.log(`LOOKMISS ${SIDE}${APP} ${path}`)
    return route.fulfill({ json: [] })
  })
}

/** The phone's own chrome, drawn over the page where the real one would sit. */
async function drawChrome(page: Page) {
  await page.evaluate(([kind, w, h, ins]) => {
    const root = document.createElement('div')
    root.id = 'look-chrome'
    root.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;font-family:-apple-system,Roboto,sans-serif'
    const add = (css: string, html = '') => { const d = document.createElement('div'); d.style.cssText = 'position:absolute;' + css; d.innerHTML = html; root.appendChild(d) }
    const status = (top: number, height: number, pad: number) => add(`top:${top}px;left:0;right:0;height:${height}px;display:flex;align-items:center;justify-content:space-between;padding:0 ${pad}px;color:#fff;font-size:15px;font-weight:600`, '<span>9:41</span><span style="font-size:12px">▮▮▮ ◠ ▭</span>')
    if (kind === 'island') {
      status(14, 26, 34)
      add('top:11px;left:50%;width:124px;height:36px;margin-left:-62px;border-radius:20px;background:#000')
      add(`bottom:8px;left:50%;width:140px;height:5px;margin-left:-70px;border-radius:3px;background:#fff`)
    } else if (kind === 'home-button') {
      status(0, 20, 8)
    } else {
      add(`top:0;left:0;right:0;height:${ins.top}px;display:flex;align-items:center;justify-content:space-between;padding:0 16px;color:#fff;font-size:13px;font-family:Roboto,sans-serif`, '<span>9:41</span><span style="font-size:11px">▼◢ ▮</span>')
      add(`bottom:0;left:0;right:0;height:${ins.bottom}px;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:space-around;color:#fff;font-size:18px`, '<span>◁</span><span>○</span><span>□</span>')
    }
    document.body.appendChild(root)
  }, [DEV.kind, DEV.w, DEV.h, DEV.insets] as const)
}

async function shoot(page: Page, name: string) {
  await drawChrome(page)
  const buf = await page.screenshot({ type: 'jpeg', quality: 55 })
  await page.evaluate(() => document.getElementById('look-chrome')?.remove())
  print('LOOKIMG', `${SIDE}${APP}-${DEV_NAME}-${name}.jpg`, buf.toString('base64'))
}

/** Scroll the biggest scroller one screen at a time; returns false at the end. */
async function scrollStep(page: Page) {
  return page.evaluate(() => {
    const els = [...document.querySelectorAll<HTMLElement>('*')].filter((e) => {
      const s = getComputedStyle(e)
      return /(auto|scroll)/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 24 && e.clientHeight > 100
    })
    els.sort((a, b) => b.clientHeight * b.clientWidth - a.clientHeight * a.clientWidth)
    const e = els[0]
    if (!e) return false
    const before = e.scrollTop
    e.scrollTop = Math.min(e.scrollHeight - e.clientHeight, before + Math.round(e.clientHeight * 0.85))
    return e.scrollTop > before
  })
}

/** Small text, small tap targets and cut-off text on the current screen. */
async function measure(page: Page) {
  return page.evaluate(() => {
    const vis = (e: Element) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight }
    const small: Record<string, string[]> = {}
    for (const e of document.querySelectorAll<HTMLElement>('div[dir],span,div')) {
      const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent!.trim()).join(' ').trim()
      if (!own || !vis(e)) continue
      const fs = parseFloat(getComputedStyle(e).fontSize)
      if (fs < 13) (small[fs] ??= []).length < 6 && small[fs].push(own.slice(0, 40))
    }
    const taps: string[] = []
    for (const e of document.querySelectorAll<HTMLElement>('[role=button],[role=link],[role=tab],[role=switch],[role=checkbox],button,a,input,[tabindex="0"]')) {
      if (!vis(e) || e.id === 'look-chrome') continue
      const r = e.getBoundingClientRect()
      if (r.width < 44 || r.height < 44) taps.push(`${Math.round(r.width)}x${Math.round(r.height)} ${(e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 40)}`)
    }
    const cut: string[] = []
    for (const e of document.querySelectorAll<HTMLElement>('div,span')) {
      if (!vis(e)) continue
      const s = getComputedStyle(e)
      if ((s.textOverflow === 'ellipsis' || s.webkitLineClamp !== 'none') && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)) cut.push((e.textContent || '').trim().slice(0, 60))
    }
    return { small, taps: [...new Set(taps)].slice(0, 25), cut: [...new Set(cut)].slice(0, 25) }
  })
}

for (const r of ROUTES) {
  if (ONLY && !ONLY.test(r.name)) continue
  test(`${APP} ${DEV_NAME} ${r.name}`, async ({ browser }) => {
    const ctx = await browser.newContext({
      viewport: { width: DEV.w, height: DEV.h }, deviceScaleFactor: SCALE, isMobile: true, hasTouch: true,
      geolocation: { latitude: 34.48, longitude: -82.36 }, permissions: ['geolocation'], locale: 'en-US', timezoneId: 'America/New_York',
      colorScheme: 'dark',
    })
    const page = await ctx.newPage()
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)) })
    await prepare(page, r.state)
    await page.goto(r.path)
    // The launch animation, caught on the first screen only.
    if (r.name === 'onboarding') for (const ms of [350, 700, 1100]) { await page.waitForTimeout(ms === 350 ? 350 : 350); await shoot(page, `launch-${ms}`) }
    await page.waitForLoadState('networkidle').catch(() => {})
    await page.waitForTimeout(3200)
    console.log(`LOOKURL ${SIDE}${APP} ${DEV_NAME} ${r.name} ${new URL(page.url()).pathname}`)
    await shoot(page, `${r.name}-1`)
    if (DEV_NAME === 'pro') {
      const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
      print('LOOKAXE', `${SIDE}${APP}-${r.name}`, JSON.stringify(axe.violations.map((v) => ({
        id: v.id, impact: v.impact, n: v.nodes.length,
        nodes: v.nodes.slice(0, 4).map((n) => ({ t: n.target.join(' ').slice(0, 80), s: (n.failureSummary || '').slice(0, 160), h: n.html.slice(0, 120) })),
      }))))
    }
    print('LOOKMEAS', `${SIDE}${APP}-${DEV_NAME}-${r.name}`, JSON.stringify(await measure(page)))
    for (let i = 2; i <= 7; i++) {
      if (!(await scrollStep(page))) break
      await page.waitForTimeout(350)
      await shoot(page, `${r.name}-${i}`)
    }
    if (errors.length) print('LOOKERR', `${SIDE}${APP}-${DEV_NAME}-${r.name}`, JSON.stringify([...new Set(errors)].slice(0, 12)))
    await ctx.close()
  })
}
