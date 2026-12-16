import { expect, test } from '@playwright/test'
import { collectErrors, mockApi } from './mock'
import fixtures from './fixtures/api.json'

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
  // The driver's panel opens on the drivers page (the list also has a phone-only copy of the name, hidden on laptop).
  await expect(page.getByRole('dialog', { name: 'Kebede Haile' })).toBeVisible()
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

test('profit: totals, the truck breakdown and the costs list', async ({ page }) => {
  const errors = collectErrors(page)
  await mockApi(page)
  await page.goto('/profit')
  await expect(page.locator('h1').first()).toHaveText(/Profit/)
  await expect(page.getByText('$6,200').first()).toBeVisible()
  await expect(page.getByText('Truck GIT-101').filter({ visible: true }).first()).toBeVisible()
  await expect(page.getByText('No truck or whole fleet').filter({ visible: true }).first()).toBeVisible()
  await expect(page.getByText('1 load has no miles, so it isn’t in profit per mile.')).toBeVisible()
  await page.getByRole('tab', { name: /^By load/ }).click()
  await expect(page.getByText(/TST-9001/).filter({ visible: true }).first()).toBeVisible()
  await page.getByRole('tab', { name: /^Truck costs/ }).click()
  await expect(page.getByText('Fleet liability').filter({ visible: true }).first()).toBeVisible()
  await expect(page.getByText('$736 this period')).toBeVisible()
  await page.getByRole('button', { name: 'Add cost' }).first().click()
  const form = page.getByRole('dialog', { name: 'Add a cost' })
  await expect(form.getByLabel('How often')).toBeVisible()
  expect(errors, 'uncaught errors').toEqual([])
})

test('profit: a dispatcher is told profit is for owners and accountants', async ({ page }) => {
  await mockApi(page, { overrides: { '/auth/me': { user_id: 'u-test', email: 'dispatch@example.com', full_name: 'Test Dispatcher', phone: null, carrier_name: 'Test Carrier', role: 'dispatcher' } } })
  await page.goto('/profit')
  await expect(page.getByText('Only owners and accountants see profit')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Profit' })).toHaveCount(0)
})

test('service log: records show the next due date, and a service can be logged', async ({ page }) => {
  const errors = collectErrors(page)
  await mockApi(page)
  await page.goto('/maintenance')
  await expect(page.locator('h1').first()).toHaveText(/Service log/)
  await expect(page.getByText('Oil change').filter({ visible: true }).first()).toBeVisible()
  await expect(page.getByText(/next Dec 20, 2026/)).toBeVisible()
  await page.getByRole('button', { name: 'Log service' }).first().click()
  const form = page.getByRole('dialog', { name: 'Log a service' })
  await form.getByLabel('Truck or trailer').selectOption({ label: 'GIT-101' })
  await form.getByRole('button', { name: 'Log service' }).click()
  await expect(form).toBeHidden()
  expect(errors, 'uncaught errors').toEqual([])
})

test('renewals: overdue first, and the insurance date can be set', async ({ page }) => {
  const errors = collectErrors(page)
  await mockApi(page)
  await page.goto('/renewals')
  await expect(page.locator('h1').first()).toHaveText(/Renewals/)
  await expect(page.getByText('1 overdue and 2 due in the next 30 days.')).toBeVisible()
  await expect(page.getByText('4 days overdue')).toBeVisible()
  await expect(page.getByText('Oil change · Truck GIT-101')).toBeVisible()
  await page.getByRole('tab', { name: /^No date on file/ }).click()
  await expect(page.getByText('Medical card · Jordan Test')).toBeVisible()
  await page.getByRole('button', { name: 'Insurance date' }).click()
  const form = page.getByRole('dialog', { name: 'Insurance expiry' })
  await form.getByLabel('Expires on').fill('2027-06-30')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(form).toBeHidden()
  expect(errors, 'uncaught errors').toEqual([])
})

test('rate con: a PDF that pays less than agreed is flagged and needs a second look to accept', async ({ page }) => {
  const errors = collectErrors(page)
  await mockApi(page, {
    overrides: {
      '/operator/approvals': [{
        id: 'a7d1c0de-0000-4000-8000-000000000001',
        thread_id: '05afe074-84dc-4f16-b025-92b6039cfbbf',
        broker_email: 'loads@summittransport.com',
        subject: 'Rate confirmation load 88-123',
        intent: 'rate_confirmation',
        draft_reply: 'Hi,\n\nThanks for the rate confirmation for load 88-123. It shows $1,250.00, but we agreed $1,350.00.\n\nBest regards,\nGet It Trucking Dispatch',
        action_summary: 'Rate con for load 88-123 has 1 difference from what you agreed.',
        created_at: '2026-10-09T15:00:00+00:00',
        context: {
          intent: 'rate_confirmation',
          source: 'pdf',
          rate_con_id: 'rc-0001',
          file_name: 'RateCon_88-123.pdf',
          load_number: '88-123',
          extracted: {
            is_rate_confirmation: true, load_number: '88-123', total_rate_usd: 1250, equipment: 'dry_van',
            payment_terms_days: 30, broker_name: 'Summit Transport Brokers', broker_mc: '123456',
            stops: [
              { kind: 'pickup', city_state: 'Jacksonville, FL', date: '2026-10-10' },
              { kind: 'delivery', city_state: 'Columbia, SC', date: '2026-10-11' },
            ],
          },
          agreed: { source: 'load', rate_usd: 1350 },
          differences: [{ code: 'rate_lower', severity: 'high', on_con: 1250, agreed: 1350 }],
        },
      }],
    },
  })
  let acceptBody: unknown = null
  await page.route('**/api/proxy/operator/rate-cons/rc-0001/accept', async route => {
    acceptBody = route.request().postDataJSON()
    await route.fulfill({ json: { status: 'accepted', load_id: 'load-88', load_created: false } })
  })
  await page.goto('/approvals')
  const panel = page.getByTestId('rate-con-panel')
  await expect(panel.getByText('RateCon_88-123.pdf')).toBeVisible()
  await expect(panel.getByText('Compared with your saved load')).toBeVisible()
  await expect(panel.getByText('The rate is $1,250.00, lower than the $1,350.00 you agreed.')).toBeVisible()
  const accept = panel.getByRole('button', { name: 'Accept rate con' })
  await expect(accept).toBeDisabled()
  await panel.getByLabel('I’ve read the differences and want to accept it anyway').check()
  await accept.click()
  await expect(panel.getByRole('link', { name: 'Open the load' })).toHaveAttribute('href', '/loads?open=load-88')
  expect(acceptBody).toEqual({ differences_seen: true })
  expect(errors, 'uncaught errors').toEqual([])
})

const LOOKALIKE = {
  code: 'lookalike_domain', severity: 'high',
  text: 'surnmittransport.com is made to look like summittransport.com (Summit Transport Brokers).',
  detail: {
    sender: 'surnmittransport.com', real: 'surnmittransport.com', looks_like: 'summittransport.com',
    owner: 'Summit Transport Brokers', how: 'look_alike_letters', source: 'saved_broker',
  },
}

test('fraud shield: a look-alike sender blocks sending until the office checks by phone', async ({ page }) => {
  const errors = collectErrors(page)
  await mockApi(page, {
    overrides: {
      '/operator/approvals': [{
        id: 'f1a00000-0000-4000-8000-000000000001',
        thread_id: 'f1a00000-0000-4000-8000-0000000000aa',
        broker_email: 'dana@surnmittransport.com',
        subject: 'Truck for Friday?',
        intent: 'info_request',
        draft_reply: 'Hi Dana,\n\nYes, we have a dry van open Friday.\n\nBest regards,\nGet It Trucking Dispatch',
        action_summary: '[SECURITY] Possible fraud: surnmittransport.com is made to look like summittransport.com (Summit Transport Brokers).',
        created_at: '2026-12-15T15:00:00+00:00',
        context: { intent: 'info_request', body_preview: 'Do you have a truck Friday?', fraud_flags: [LOOKALIKE] },
      }],
    },
  })
  let verdict: unknown = null
  await page.route('**/api/proxy/operator/approvals/*/fraud', async route => {
    verdict = route.request().postDataJSON()
    await route.fulfill({ json: { status: 'safe', approval_id: 'f1a00000-0000-4000-8000-000000000001', closed: false, blocked_domain: null } })
  })
  await page.goto('/approvals')
  const panel = page.getByTestId('fraud-panel')
  await expect(panel.getByText('surnmittransport.com is made to look like summittransport.com (Summit Transport Brokers).')).toBeVisible()
  const send = page.getByRole('button', { name: 'Approve and send' })
  await expect(send).toBeDisabled()
  await panel.getByRole('button', { name: 'I called them, it’s real' }).click()
  await expect(panel.getByText('Checked by phone')).toBeVisible()
  await expect(send).toBeEnabled()
  expect(verdict).toEqual({ verdict: 'safe' })
  expect(errors, 'uncaught errors').toEqual([])
})

test('fraud shield: a bank-change warning has nothing to send and can be marked as fraud', async ({ page }) => {
  const errors = collectErrors(page)
  await mockApi(page, {
    lang: 'es',
    overrides: {
      '/operator/approvals': [{
        id: 'f1a00000-0000-4000-8000-000000000002',
        thread_id: 'f1a00000-0000-4000-8000-0000000000bb',
        broker_email: 'ap@summittransport.com',
        subject: 'Updated remit info',
        intent: 'other',
        draft_reply: '',
        action_summary: '[SECURITY] Possible fraud: This email talks about new or changed payment, bank or remit-to details.',
        created_at: '2026-12-15T15:05:00+00:00',
        context: {
          source: 'fraud_shield', intent: 'other', from: 'AP <ap@summittransport.com>',
          body_preview: 'Our bank account has changed. Please update your records.',
          fraud_flags: [
            { code: 'payment_change', severity: 'high', text: 'This email talks about new or changed payment, bank or remit-to details.', detail: {} },
            { code: 'payment_papers', severity: 'medium', text: 'It has a file named like banking or payment papers (new_ACH_form.pdf).', detail: { files: ['new_ACH_form.pdf'] } },
          ],
        },
      }],
    },
  })
  let verdict: unknown = null
  await page.route('**/api/proxy/operator/approvals/*/fraud', async route => {
    verdict = route.request().postDataJSON()
    await route.fulfill({ json: { status: 'fraud', approval_id: 'f1a00000-0000-4000-8000-000000000002', closed: true, blocked_domain: null } })
  })
  await page.goto('/approvals')
  const panel = page.getByTestId('fraud-panel')
  await expect(panel.getByText('Este correo habla de datos de pago, de banco o de dirección de cobro nuevos o cambiados.')).toBeVisible()
  await expect(panel.getByText('Trae un archivo con nombre de papeles de banco o de pago (new_ACH_form.pdf).')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Aprobar y enviar' })).toHaveCount(0)
  await panel.getByRole('button', { name: 'Es fraude' }).click()
  // The phone keeps the item open; the laptop moves on to what is still waiting. Both show the toast.
  await expect(page.getByText('Marcado como fraude. No se envió nada.').first()).toBeVisible()
  expect(verdict).toEqual({ verdict: 'fraud' })
  expect(errors, 'uncaught errors').toEqual([])
})

// ── Faster pay ───────────────────────────────────────────────────────────────

const INV_ID = 'fa500000-0000-4000-8000-000000000001'
const INVOICE = {
  id: INV_ID, invoice_number: '1042', status: 'draft', load_id: 'fa500000-0000-4000-8000-0000000000aa',
  load_number: '4471', load_status: 'delivered', route: 'Dallas, TX to Memphis, TN', delivered_at: '2026-12-14T18:00:00+00:00',
  bill_to_name: 'Summit Transport Brokers', bill_to_email: 'ap@summittransport.com', bill_to_address: null, reference: 'SUM-88123',
  lines: [{ label: 'Linehaul', amount: 2100, detail: null }], linehaul: 2100, fuel_surcharge: null, detention_amount: null,
  detention_detail: null, lumper_amount: null, tonu_amount: null, other_amount: null, other_label: null, total: 2100,
  factoring_company: null, factoring_fee_pct: null, factoring_fee: null, net_amount: null, terms_days: 30,
  created_at: '2026-12-14T18:05:00+00:00', submitted_at: null, sent_to: null, due_at: null, overdue_days: 0,
  factored_at: null, paid_at: null, paid_amount: null, short_paid: null, disputed_reason: null, void_reason: null,
  voided_at: null, notes: null, editable: true, next: ['submitted', 'factored', 'void'],
}

test('faster pay: an invoice drafted from the POD goes to the factoring company with the right papers', async ({ page }) => {
  const errors = collectErrors(page)
  await mockApi(page, {
    overrides: {
      '/operator/invoices': { invoices: [INVOICE], totals: {}, counts: {} },
      [`/operator/invoices/${INV_ID}`]: {
        ...INVOICE,
        documents: [
          { id: 'd1', file_name: 'RateCon_SUM-88123.pdf', size: 1000, kind: 'ratecon', in_packet: true },
          { id: 'd2', file_name: 'bol-4471.jpg', size: 1000, kind: 'bol', in_packet: true },
          { id: 'd3', file_name: 'pod-4471.jpg', size: 1000, kind: 'pod', in_packet: true },
          { id: 'd4', file_name: 'damage-4471.jpg', size: 1000, kind: 'damage', in_packet: false },
        ],
        pod_on_file: true, auto_drafted: true, factoring_ready: true,
        factoring_company_default: 'RTS Financial', factoring_email_default: 'docs@rtsfinancial.com',
        factoring_fee_pct_default: 3, mailbox_connected: true,
      },
    },
  })
  let factored = false
  await page.route(`**/api/proxy/operator/invoices/${INV_ID}/factor`, async route => {
    factored = true
    await route.fulfill({ json: { ...INVOICE, status: 'factored', factoring_company: 'RTS Financial', sent: { to: 'docs@rtsfinancial.com', subject: 'x', documents: ['a', 'b', 'c'] } } })
  })
  await page.goto(`/billing?invoice=${INV_ID}`)
  await expect(page.getByText('Olink drafted this invoice when the POD came in. Check the charges, then send it.')).toBeVisible()
  await page.getByRole('button', { name: 'Send to RTS Financial' }).click()
  const confirm = page.getByTestId('factor-confirm')
  await expect(confirm.getByText('Invoice 1042 goes to RTS Financial at docs@rtsfinancial.com, with these papers:')).toBeVisible()
  await expect(confirm.getByText('pod-4471.jpg')).toBeVisible()
  await expect(confirm.getByText('damage-4471.jpg')).toHaveCount(0)
  await confirm.getByRole('button', { name: 'Send now' }).click()
  await expect(page.getByText('Sent to RTS Financial: the invoice and 3 documents.')).toBeVisible()
  expect(factored).toBe(true)
  expect(errors, 'uncaught errors').toEqual([])
})

test('billing: with no factoring company yet, a draft says how to set one up and where QuickBooks comes in', async ({ page }) => {
  const errors = collectErrors(page)
  const settings = {
    company_name: 'Get It Trucking LLC', mc_number: null, dot_number: null, address: '12 Main St, Dallas, TX',
    contact_email: null, contact_phone: null, invoice_prefix: '', invoice_next_number: 1043, invoice_terms_days: 30,
    remit_to: null, factoring_company: null, factoring_email: null, factoring_fee_pct: null, factoring_remit_to: null,
    mailbox_connected: true,
  }
  let factoringSet = false
  await mockApi(page, {
    overrides: {
      '/operator/accounting': {
        provider: 'quickbooks', connected: true, company_name: 'Sandbox Company US 1d9c', connected_at: '2026-12-16T16:10:00',
        last_sync_at: null, problem: null, available: true, sandbox: true,
      },
      '/operator/invoices': { invoices: [INVOICE], totals: {}, counts: {} },
      '/operator/billing-settings': settings,
    },
  })
  // The invoice is ready to factor once billing settings have a company and an email.
  await page.route(`**/api/proxy/operator/invoices/${INV_ID}`, async route => {
    if (route.request().method() !== 'GET') return route.fallback()
    await route.fulfill({ json: {
      ...INVOICE, documents: [], pod_on_file: true, mailbox_connected: true, factoring_ready: factoringSet,
      factoring_company_default: factoringSet ? 'RTS Financial' : null,
      factoring_email_default: factoringSet ? 'docs@rtsfinancial.com' : null,
    } })
  })
  let saved: Record<string, unknown> | null = null
  await page.route('**/api/proxy/operator/billing-settings', async route => {
    if (route.request().method() !== 'PUT') return route.fallback()
    saved = route.request().postDataJSON()
    factoringSet = true
    await route.fulfill({ json: { ...settings, factoring_company: 'RTS Financial', factoring_email: 'docs@rtsfinancial.com' } })
  })
  await page.goto(`/billing?invoice=${INV_ID}`)
  await expect(page.getByText('Send it to the broker first, or mark it sent. Then it can go to QuickBooks from here.')).toBeVisible()
  await page.getByRole('button', { name: 'Send to factoring' }).click()
  await expect(page.getByTestId('factor-setup').getByText('Add your factoring company and the email they take packets at.', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Set up factoring' }).click()
  const form = page.getByRole('dialog', { name: 'Invoice settings' })
  await form.getByLabel('Factoring company').fill('RTS Financial')
  await form.getByLabel('Their email for packets').fill('docs@rtsfinancial.com')
  const save = form.getByRole('button', { name: 'Save' })
  // The form fits a phone screen: nothing wider than the window, so the page doesn't zoom out.
  // Measure once the panel has finished sliding in, or its own transform pushes it past the edge.
  await form.evaluate(dlg => Promise.all(dlg.getAnimations({ subtree: true }).map(a => a.finished)))
  const wide = await form.evaluate((dlg, w) => Array.from(dlg.querySelectorAll('*'))
    .filter(e => e.getBoundingClientRect().right > w + 1)
    .slice(0, 3).map(e => `${e.tagName}.${(e as HTMLElement).className}`.slice(0, 80)), page.viewportSize()!.width)
  expect(wide, 'wider than the window').toEqual([])
  expect(await page.evaluate(() => window.innerWidth)).toBe(page.viewportSize()!.width)
  await save.click()
  expect(saved).toMatchObject({ factoring_company: 'RTS Financial', factoring_email: 'docs@rtsfinancial.com' })
  await expect(save).toBeEnabled()
  await form.getByRole('button', { name: 'Close', exact: true }).click()
  // Back on the invoice, the factoring step is there now.
  await expect(page.getByRole('button', { name: 'Send to RTS Financial' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Send to factoring' })).toHaveCount(0)
  expect(errors, 'uncaught errors').toEqual([])
})

test('billing: a dispatcher without settings access is told who adds the factoring company', async ({ page }) => {
  const errors = collectErrors(page)
  await mockApi(page, {
    overrides: {
      '/auth/me': { ...((fixtures as Record<string, unknown>)['/auth/me'] as Record<string, unknown>), role: 'dispatcher' },
      '/operator/invoices': { invoices: [INVOICE], totals: {}, counts: {} },
      [`/operator/invoices/${INV_ID}`]: { ...INVOICE, documents: [], pod_on_file: true, mailbox_connected: true, factoring_ready: false },
    },
  })
  await page.goto(`/billing?invoice=${INV_ID}`)
  await page.getByRole('button', { name: 'Send to factoring' }).click()
  await expect(page.getByText('An owner or accountant can add it in Billing settings.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Set up factoring' })).toHaveCount(0)
  expect(errors, 'uncaught errors').toEqual([])
})

test('faster pay: a payment reminder can be edited and sent, in Spanish', async ({ page }) => {
  const errors = collectErrors(page)
  await mockApi(page, {
    lang: 'es',
    overrides: {
      '/operator/invoices': { invoices: [{ ...INVOICE, status: 'submitted', overdue_days: 9 }], totals: {}, counts: {} },
      '/operator/invoice-followups': {
        followups: [{
          id: 'fu1', invoice_id: INV_ID, invoice_number: '1042', load_id: INVOICE.load_id, load_number: '4471',
          bill_to_name: 'Summit Transport Brokers', total: 2100, due_at: '2026-12-06T00:00:00', overdue_days: 9,
          step: 2, status: 'pending', to: 'ap@summittransport.com',
          subject: 'Payment follow-up: invoice 1042, load 4471',
          body: 'Hi Summit Transport Brokers,\n\nInvoice 1042 was due December 6.\n\nThank you,\nNehm Trucking',
          created_at: '2026-12-15T09:00:00',
        }],
      },
    },
  })
  let sent: { body?: string } | null = null
  await page.route('**/api/proxy/operator/invoice-followups/fu1/send', async route => {
    sent = route.request().postDataJSON()
    await route.fulfill({ json: { id: 'fu1', invoice_id: INV_ID, invoice_number: '1042', status: 'sent', to: 'ap@summittransport.com', step: 2 } })
  })
  await page.goto('/billing')
  const list = page.getByRole('region', { name: 'Seguimiento de pagos' })
  await expect(list.getByText('Segundo recordatorio', { exact: false })).toBeVisible()
  await list.getByRole('button', { name: 'Revisar' }).click()
  const box = page.getByRole('textbox', { name: 'Mensaje' })
  await box.fill('Hi Summit, could you check on invoice 1042? Thank you, Nehm')
  await page.getByRole('button', { name: 'Enviar', exact: true }).click()
  await expect(page.getByText('Recordatorio de la factura 1042 enviado a ap@summittransport.com.')).toBeVisible()
  expect(sent).toMatchObject({ body: 'Hi Summit, could you check on invoice 1042? Thank you, Nehm' })
  expect(errors, 'uncaught errors').toEqual([])
})

test('settings: the owner connects a Yahoo inbox and Gmail shows as not in use', async ({ page }) => {
  const errors = collectErrors(page)
  await mockApi(page)
  let sent: Record<string, unknown> | null = null
  await page.route('**/api/proxy/operator/mailbox/imap', async route => {
    sent = route.request().postDataJSON()
    await route.fulfill({
      json: {
        provider: 'imap', connected: true, address: 'dispatch@yahoo.com',
        last_checked_at: null, problem: null, imap_host: 'imap.mail.yahoo.com', smtp_host: 'smtp.mail.yahoo.com',
      },
    })
  })
  await page.goto('/settings?tab=connections')
  const card = page.getByRole('region', { name: 'Other mailbox', exact: true })
  await card.getByRole('button', { name: 'Use another mailbox' }).click()
  await card.getByLabel('Email address').fill('dispatch@yahoo.com')
  await card.getByLabel('App password').fill('abcd efgh ijkl mnop')
  await card.getByRole('button', { name: 'Connect mailbox' }).click()
  await expect(card.getByText('Reading dispatch@yahoo.com every few minutes')).toBeVisible()
  await expect(page.getByText('Not in use while another mailbox is connected')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Switch back to Gmail' })).toBeVisible()
  // The password is sent once to connect and is not left in the form.
  expect(sent).toEqual({ address: 'dispatch@yahoo.com', password: 'abcd efgh ijkl mnop' })
  await expect(card.getByLabel('App password')).toHaveCount(0)
  expect(errors, 'uncaught errors').toEqual([])
})

test('settings: switching back to Gmail uses the saved Gmail sign-in, with no Google page', async ({ page }) => {
  const errors = collectErrors(page)
  const carrier = (fixtures as Record<string, unknown>)['/operator/carrier'] as Record<string, unknown>
  const base = (fixtures as Record<string, unknown>)['/operator/mailbox'] as Record<string, unknown>
  await mockApi(page, { overrides: { '/operator/carrier': { ...carrier, email_provider: 'outlook', gmail_connected: true } } })
  let provider = 'outlook'
  await page.route(/\/api\/proxy\/operator\/mailbox$/, async route => {
    if (route.request().method() !== 'GET') return route.fallback()
    await route.fulfill({ json: provider === 'outlook'
      ? { ...base, provider: 'outlook', connected: true, address: 'dispatch@getittrucking.com', outlook_available: true }
      : { ...base, provider: 'gmail', connected: true, outlook_available: true } })
  })
  let switched = 0
  await page.route('**/api/proxy/operator/mailbox/gmail', async route => {
    switched += 1
    provider = 'gmail'
    await route.fulfill({ json: { ...base, provider: 'gmail', connected: true } })
  })
  await page.goto('/settings?tab=connections')
  await expect(page.getByText('Not in use while another mailbox is connected')).toBeVisible()
  await page.getByRole('button', { name: 'Switch back to Gmail' }).click()
  await expect(page.getByText('Watching dispatch@getittrucking.com for broker emails')).toBeVisible()
  expect(switched).toBe(1)
  await expect(page.getByRole('button', { name: 'Reconnect Gmail' })).toBeVisible()
  const outlook = page.getByRole('region', { name: 'Outlook', exact: true })
  await expect(outlook.getByRole('button', { name: 'Connect Outlook' })).toBeVisible()
  expect(errors, 'uncaught errors').toEqual([])
})

test('settings: Connect Gmail asks the server for a sign-in tied to this owner and shows the result', async ({ page }) => {
  const errors = collectErrors(page)
  await mockApi(page)
  let asked: Record<string, unknown> | null = null
  await page.route('**/api/proxy/operator/mailbox/gmail/start', async route => {
    asked = route.request().postDataJSON()
    // Stands in for Google sending the browser back after the sign-in.
    await route.fulfill({ json: { url: '/settings?tab=connections&gmail=connected' } })
  })
  await page.goto('/settings?tab=connections')
  await page.getByRole('button', { name: 'Connect Gmail', exact: true }).click()
  await expect(page.getByText('Gmail is connected. Dispatch is reading the inbox now.')).toBeVisible()
  expect(asked).toMatchObject({ back_to: new URL(page.url()).origin })
  // The result is shown once; the address bar no longer carries it.
  expect(new URL(page.url()).searchParams.get('gmail')).toBeNull()
  expect(errors, 'uncaught errors').toEqual([])
})

test('settings: coming back from a Google sign-in that was not the owner says nothing changed', async ({ page }) => {
  await mockApi(page)
  await page.goto('/settings?tab=connections&gmail=not_owner')
  await expect(page.getByText('Only the account owner can connect Gmail. Nothing changed.')).toBeVisible()
})

test('settings: the owner connects Outlook through the Microsoft sign-in and comes back to a result', async ({ page }) => {
  const errors = collectErrors(page)
  await mockApi(page)
  const base = (fixtures as Record<string, unknown>)['/operator/mailbox'] as Record<string, unknown>
  await page.route(/\/api\/proxy\/operator\/mailbox$/, async route => {
    if (route.request().method() !== 'GET') return route.fallback()
    await route.fulfill({ json: { ...base, outlook_available: true } })
  })
  // Stand-in for Microsoft: send the browser straight back with a code.
  await page.route('**/api/proxy/operator/mailbox/outlook/start', async route => {
    const origin = new URL(route.request().url()).origin
    await route.fulfill({ json: {
      url: `${origin}/settings/outlook?code=test-code&state=test-state`,
      return_to: `${origin}/settings/outlook`,
    } })
  })
  let finished: Record<string, unknown> | null = null
  await page.route('**/api/proxy/operator/mailbox/outlook/finish', async route => {
    finished = route.request().postDataJSON()
    await route.fulfill({ json: {
      provider: 'outlook', connected: true, address: 'dispatch@getittrucking.com',
      last_checked_at: null, problem: null,
    } })
  })
  await page.goto('/settings?tab=connections')
  const card = page.getByRole('region', { name: 'Outlook', exact: true })
  await expect(card.getByText('Outlook, Hotmail or Microsoft 365 instead of Gmail')).toBeVisible()
  await card.getByRole('button', { name: 'Connect Outlook' }).click()
  await expect(page.getByText('Dispatch now reads and sends broker email from dispatch@getittrucking.com. It checks for new mail every few minutes.')).toBeVisible()
  expect(finished).toEqual({ code: 'test-code', state: 'test-state' })
  // The one-time code doesn't stay in the address bar.
  expect(page.url()).not.toContain('code=')
  await expect(page.getByRole('link', { name: 'Back to Settings' })).toBeVisible()
  expect(errors, 'uncaught errors').toEqual([])
})

test('settings: the owner connects QuickBooks through the Intuit sign-in and comes back to a result', async ({ page }) => {
  const errors = collectErrors(page)
  await mockApi(page, {
    overrides: {
      '/operator/accounting': {
        provider: null, connected: false, company_name: null, connected_at: null,
        last_sync_at: null, problem: null, available: true, sandbox: false,
      },
    },
  })
  // Stand-in for Intuit: send the browser straight back with a code and the company id.
  await page.route('**/api/proxy/operator/accounting/quickbooks/start', async route => {
    const origin = new URL(route.request().url()).origin
    await route.fulfill({ json: {
      url: `${origin}/settings/quickbooks?code=test-code&state=test-state&realmId=9130350000000000`,
      return_to: `${origin}/settings/quickbooks`,
    } })
  })
  let finished: Record<string, unknown> | null = null
  await page.route('**/api/proxy/operator/accounting/quickbooks/finish', async route => {
    finished = route.request().postDataJSON()
    await route.fulfill({ json: {
      provider: 'quickbooks', connected: true, company_name: 'Get It Trucking LLC',
      connected_at: '2026-12-15T21:00:00', last_sync_at: null, problem: null, available: true, sandbox: false,
    } })
  })
  await page.goto('/settings?tab=connections')
  const card = page.getByRole('region', { name: 'QuickBooks Online', exact: true })
  await expect(card.getByText('Send invoices and payments to your books')).toBeVisible()
  await card.getByRole('button', { name: 'Connect QuickBooks' }).click()
  await expect(page.getByText('QuickBooks is connected to Get It Trucking LLC. Send invoices from each invoice’s page.')).toBeVisible()
  expect(finished).toEqual({ code: 'test-code', state: 'test-state', realm_id: '9130350000000000' })
  expect(page.url()).not.toContain('code=')
  await expect(page.getByRole('link', { name: 'Back to Settings' })).toBeVisible()
  expect(errors, 'uncaught errors').toEqual([])
})

test('billing: a sent invoice goes to QuickBooks, and payments made there mark invoices paid here', async ({ page }) => {
  const errors = collectErrors(page)
  const sent = { ...INVOICE, status: 'submitted', submitted_at: '2026-12-14T19:00:00+00:00', editable: false,
    next: ['factored', 'paid', 'disputed', 'void'] }
  await mockApi(page, {
    overrides: {
      '/operator/accounting': {
        provider: 'quickbooks', connected: true, company_name: 'Get It Trucking LLC', connected_at: '2026-12-15T21:00:00',
        last_sync_at: null, problem: null, available: true, sandbox: false,
      },
      '/operator/invoices': { invoices: [sent], totals: {}, counts: {} },
      [`/operator/invoices/${INV_ID}`]: { ...sent, documents: [], mailbox_connected: true },
    },
  })
  let booked = 0
  await page.route(`**/api/proxy/operator/invoices/${INV_ID}/quickbooks`, async route => {
    booked++
    await route.fulfill({ json: {
      invoice: { ...sent, quickbooks_id: '145' },
      quickbooks: { id: '145', result: 'created', balance: 2100, payment_recorded: null },
    } })
  })
  let checked = false
  await page.route('**/api/proxy/operator/accounting/quickbooks/check-payments', async route => {
    checked = true
    await route.fulfill({ json: { checked: 1, marked_paid: ['1042'], not_in_quickbooks: [] } })
  })
  await page.goto(`/billing?invoice=${INV_ID}`)
  await expect(page.getByText('Not in QuickBooks yet.')).toBeVisible()
  await page.getByRole('button', { name: 'Send to QuickBooks' }).click()
  await expect(page.getByText('Invoice 1042 is in QuickBooks now.')).toBeVisible()
  expect(booked).toBe(1)

  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Check QuickBooks payments' }).click()
  await expect(page.getByText('Paid in QuickBooks, now marked paid here: 1042.')).toBeVisible()
  expect(checked).toBe(true)
  expect(errors, 'uncaught errors').toEqual([])
})

test('drivers: the owner pays a company driver by the mile and the carrier pays their fuel', async ({ page }) => {
  const errors = collectErrors(page)
  await mockApi(page)
  const id = '34e17d3b-5c4c-4c7c-a585-b7c4e02380ef'
  let sent: Record<string, unknown> | null = null
  const drivers = (fixtures as Record<string, unknown>)['/operator/drivers'] as Record<string, unknown>[]
  const paid = (d: Record<string, unknown>) => (d.id === id ? { ...d, pay_type: 'per_mile', pay_rate: 0.65, fuel_from_pay: null } : d)
  await page.route(`**/api/proxy/operator/drivers/${id}`, async route => {
    if (route.request().method() !== 'PATCH') return route.fallback()
    sent = route.request().postDataJSON()
    await route.fulfill({ json: paid(drivers.find(d => d.id === id)!) })
  })
  // The page reloads the list after a save: answer with the saved pay.
  await page.route(/\/api\/proxy\/operator\/drivers(\?.*)?$/, async route => {
    if (route.request().method() !== 'GET' || !sent) return route.fallback()
    await route.fulfill({ json: drivers.map(paid) })
  })
  await page.goto('/drivers')
  await page.getByText('Kebede Haile').filter({ visible: true }).first().click()
  await page.getByRole('dialog', { name: 'Kebede Haile' }).getByRole('button', { name: 'Edit' }).click()
  const form = page.getByRole('dialog', { name: 'Edit driver' })
  await form.getByLabel('How they are paid').selectOption('per_mile')
  // The dispatch fee gives way to a rate per mile, and fuel moves to the company.
  await expect(form.getByLabel('Dispatch fee (%)')).toHaveCount(0)
  await expect(form.getByLabel('Fleet-card fuel')).toHaveValue('company')
  // A slip of the keyboard is caught before it reaches a pay statement.
  await form.getByLabel('Pay per loaded mile ($)').fill('65')
  await form.getByRole('button', { name: 'Save changes' }).click()
  await expect(form.getByText('A per-mile rate must be between $0 and $20 a mile.')).toBeVisible()
  await form.getByLabel('Pay per loaded mile ($)').fill('0.65')
  await form.getByRole('button', { name: 'Save changes' }).click()
  await expect(form).toHaveCount(0)
  expect(sent).toEqual({ pay_type: 'per_mile', pay_rate: 0.65, fuel_from_pay: null })
  await expect(page.getByText('$0.65 a mile').filter({ visible: true }).first()).toBeVisible()
  expect(errors, 'uncaught errors').toEqual([])
})

test('find loads: an offer goes to Approvals and the page names boards not connected', async ({ page }) => {
  const errors = collectErrors(page)
  await mockApi(page)
  const offers: unknown[] = []
  await page.route('**/api/proxy/operator/loads/search', route => route.fulfill({ json: {
    query: 'Dry van from OH', parsed_params: { origin: 'OH' }, total: 1, sources: ['dat'],
    results: [{
      cache_id: 'c-1', source: 'dat', external_load_id: 'L-77', origin: 'Columbus, OH', destination: 'Dallas, TX',
      pickup_date: '2026-12-18', delivery_date: null, rate: 2100, rate_per_mile: 2.02, miles: 1040,
      weight_lbs: null, equipment_type: 'dry van', commodity: null, broker_name: 'Acme Logistics',
      broker_email: 'dana@acmelogistics.com', broker_phone: null, broker_mc: null, special_instructions: null,
      deadhead_miles: null, ai_score: 82, ai_verdict: 'recommended', market_rate_avg: null, driver_count: 2, status: 'new',
    }],
    boards: [
      { source: 'warp', name: 'Warp Freight', connected: true, needs: '' },
      { source: 'dat', name: 'DAT', connected: false, needs: 'Waiting on partner access.' },
      { source: 'truckstop', name: 'Truckstop', connected: false, needs: 'Waiting on partner access.' },
    ],
  } }))
  await page.route('**/api/proxy/operator/loads/search/c-1/offer', route => {
    offers.push(route.request().postDataJSON())
    return route.fulfill({ json: { approval_id: 'a-1', bid_id: 'b-1', draft: 'Hi Acme Logistics,\n\nWe can haul it for $2,300 all in.' } })
  })

  await page.goto('/find-loads')
  const box = page.getByRole('textbox', { name: 'Describe the loads you want' })
  await box.fill('Dry van from OH')
  await box.press('Enter')
  await expect(page.getByText('Not connected yet: DAT, Truckstop.')).toBeVisible()

  await page.getByRole('button', { name: /Columbus/ }).filter({ visible: true }).first().click()
  const panel = page.getByRole('dialog')
  await panel.getByRole('spinbutton').fill('2300')
  await panel.getByRole('button', { name: 'Send to approvals' }).click()
  await expect(panel.getByText('Waiting in Approvals')).toBeVisible()
  await expect(panel.getByText('Not sent yet')).toBeVisible()
  await expect(panel.getByRole('link', { name: /Open Approvals/ })).toHaveAttribute('href', '/approvals')
  expect(offers).toEqual([{ bid_rate: 2300 }])
  expect(errors).toEqual([])
})

test('keyboard: a driver row opens from its name with Enter', async ({ page }) => {
  await mockApi(page)
  await page.goto('/drivers')
  const name = page.getByRole('button', { name: 'Kebede Haile', exact: true }).filter({ visible: true }).first()
  await name.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Kebede Haile' })).toBeVisible()
})
