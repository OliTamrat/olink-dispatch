// ─────────────────────────────────────────────────────────────────────────────
// Pay statement template — ONE design for every pay document Olink prints:
// office-staff pay stubs and driver settlements, on the web dashboard, the
// driver app and the dispatch app.
//
// This file is copied byte-for-byte to:
//   operator-dashboard/src/lib/payStatement.ts
//   mobile/apps/driver/lib/payStatement.ts
//   mobile/apps/dispatch/src/lib/payStatement.ts
// api/tests/test_pay_statement_sync.py fails if the copies drift. Edit one,
// then copy it to the other two.
//
// It is deliberately dependency-free (no React, no Expo, no DOM calls) so the
// same function runs in a browser print window and in expo-print.
// ─────────────────────────────────────────────────────────────────────────────

export interface StatementCompany {
  name: string
  address: string | null
  phone: string | null
  email: string | null
  mc_number: string | null
  dot_number: string | null
  /** The carrier's own logo (a signed https link) and colour (#rrggbb). Both optional:
   *  without them the statement keeps Olink Dispatch's violet and the name alone. */
  logo_url?: string | null
  brand_color?: string | null
}

export interface StatementLine {
  label: string
  amount: number
  /** One plain-language sentence under the label, e.g. "Your fixed pay for this week." */
  note?: string | null
}

export interface StatementStat {
  label: string
  value: string
  icon?: 'truck' | 'clock' | 'box' | 'percent' | 'calendar' | 'id' | 'dollar' | 'user'
}

export interface PayStatementInput {
  company: StatementCompany
  periodStart: string            // YYYY-MM-DD
  periodEnd: string              // YYYY-MM-DD
  generatedAt: Date
  statementNo: string
  status: 'draft' | 'finalized' | 'paid'
  paidAt?: string | null
  payee: {
    name: string
    taxIdMasked?: string | null  // "SSN xxx-xx-1234" — never a full number
    details: string[]            // e.g. ["Dispatcher", "1099 contractor", "name@email.com"]
  }
  totalsTitle: string            // "Dispatch totals" / "Driving totals"
  totalsIntro: string
  stats: StatementStat[]         // up to 4
  earnings: StatementLine[]
  deductions: StatementLine[]
  grossPay: number
  deductionsTotal: number
  netPay: number
  notes?: string | null
  taxNote: string
  glossary: { term: string; meaning: string }[]
}

// ── Formatting ───────────────────────────────────────────────────────────────

export function esc(v: string | null | undefined): string {
  return String(v ?? '').replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string
  ))
}

export function money(n: number): string {
  const abs = Math.abs(n).toLocaleString('en-US', { style: 'currency', currency: 'USD' })
  return n < 0 ? `-${abs}` : abs
}

function dayDate(iso: string): Date {
  return new Date(iso.length === 10 ? `${iso}T12:00:00` : iso)
}

export function shortDay(iso: string): string {
  return dayDate(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

export function longDay(iso: string): string {
  return dayDate(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export function periodDays(start: string, end: string): number {
  return Math.round((dayDate(end).getTime() - dayDate(start).getTime()) / 86_400_000) + 1
}

/** "+12029458518" → "(202) 945-8518"; anything else as entered. */
export function usPhone(p: string): string {
  const d = p.replace(/\D/g, '')
  const ten = d.length === 11 && d.startsWith('1') ? d.slice(1) : d
  return ten.length === 10 ? `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}` : p
}

function bareId(id: string, prefix: RegExp): string {
  return id.trim().replace(prefix, '').trim()
}

/** The carrier's colour, if it is a plain #rrggbb; the server already checked it reads on white. */
function brandColor(c: StatementCompany): string | null {
  return c.brand_color && /^#[0-9a-f]{6}$/i.test(c.brand_color) ? c.brand_color.toLowerCase() : null
}

/** A pale wash of the colour (12% on white) for the panels, as a hex every print engine reads. */
function tintOf(hex: string): string {
  const mix = (i: number) => Math.round(255 - (255 - parseInt(hex.slice(i, i + 2), 16)) * 0.12)
  return `#${[1, 3, 5].map(i => mix(i).toString(16).padStart(2, '0')).join('')}`
}

/** Only an https link to a picture; anything else is left off the page. */
function logoUrl(c: StatementCompany): string | null {
  return c.logo_url && /^https:\/\/[^\s"'<>]+$/.test(c.logo_url) ? c.logo_url : null
}

function brandCss(c: StatementCompany): string {
  const color = brandColor(c)
  return color ? `:root { --violet: ${color}; --violet-soft: ${color}; --tint: ${tintOf(color)}; }` : ''
}

function companyIds(c: StatementCompany): string {
  return [
    c.dot_number && `USDOT ${esc(bareId(c.dot_number, /^(us)?dot[\s#:-]*/i))}`,
    c.mc_number && `MC ${esc(bareId(c.mc_number, /^mc[\s#:-]*/i))}`,
  ].filter(Boolean).join(' · ')
}

function generated(d: Date): string {
  const date = d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })
  return `${date} at ${time}`
}

// ── Icons (inline SVG, stroke = currentColor) ────────────────────────────────

const ICON_PATHS: Record<NonNullable<StatementStat['icon']>, string> = {
  truck: '<path d="M3 7h11v9H3z"/><path d="M14 10h4l3 3v3h-7z"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  box: '<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/>',
  percent: '<path d="M6 18L18 6"/><circle cx="7.5" cy="7.5" r="2"/><circle cx="16.5" cy="16.5" r="2"/>',
  calendar: '<rect x="4" y="5.5" width="16" height="14" rx="2"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
  id: '<rect x="3.5" y="6" width="17" height="12" rx="2"/><circle cx="9" cy="12" r="2"/><path d="M13.5 10.5h4M13.5 13.5h3"/>',
  dollar: '<path d="M12 3.5v17"/><path d="M16.5 7.5c-.8-1.3-2.4-2-4.5-2-2.6 0-4.3 1.3-4.3 3.2 0 4.4 9 2.3 9 6.8 0 2-1.9 3.3-4.7 3.3-2.2 0-4-.8-4.8-2.3"/>',
  user: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 19.5c1.2-3.3 4-5 7-5s5.8 1.7 7 5"/>',
}

function icon(name: StatementStat['icon'] | 'cash', size = 22): string {
  const inner = name === 'cash'
    ? '<rect x="2.5" y="6" width="19" height="12" rx="1.5"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9.5v5M18 9.5v5"/>'
    : ICON_PATHS[name ?? 'dollar']
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`
}

// ── Template ─────────────────────────────────────────────────────────────────

const CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  :root { --violet: #6d28d9; --violet-soft: #7c3aed; --tint: #efeaff; --ink: #111114; --body: #3a3a44; --muted: #6b6b76; --line: #d9d6e3; --ok: #047857; --warn: #b45309; }
  html, body { background: #fff; }
  body { font-family: 'IBM Plex Sans', -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: var(--ink); font-size: 10.5pt; line-height: 1.4; }
  .sheet { max-width: 760px; margin: 0 auto; padding: 32px 44px 20px; }
  .num { font-variant-numeric: tabular-nums; }

  .top { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; }
  .period { font-size: 13pt; font-weight: 800; letter-spacing: -0.2px; }
  .period .accent { color: var(--violet-soft); }
  .generated { color: var(--muted); font-size: 9.5pt; margin-top: 4px; }
  .brand { text-align: right; }
  .brand-logo { display: block; margin: 0 0 6px auto; max-height: 44px; max-width: 180px; object-fit: contain; }
  .brand-name { font-size: 16pt; font-weight: 800; color: var(--violet); letter-spacing: -0.4px; line-height: 1.1; }
  .brand-ids { color: var(--muted); font-size: 8.5pt; margin-top: 4px; }

  .payee { margin: 20px 0 14px; display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; }
  .payee h1 { font-size: 20pt; font-weight: 800; letter-spacing: -0.6px; line-height: 1.05; }
  .payee .sub { color: var(--muted); font-size: 10pt; margin-top: 5px; }
  .chip { display: inline-block; font-size: 8.5pt; font-weight: 700; padding: 4px 10px; border-radius: 999px; white-space: nowrap; }
  .chip.paid { background: #d1fae5; color: var(--ok); }
  .chip.finalized { background: var(--tint); color: var(--violet); }
  .chip.draft { background: #fef3c7; color: var(--warn); }

  .panel { background: var(--tint); border-radius: 6px; padding: 18px 26px 16px; }
  .hero { display: flex; align-items: center; justify-content: center; gap: 14px; padding: 0 0 14px; border-bottom: 1.5px solid var(--ink); }
  .hero .amount { font-size: 24pt; font-weight: 800; letter-spacing: -0.8px; line-height: 1; }
  .hero .caption { font-size: 10.5pt; margin-top: 4px; color: var(--body); }
  .totals { display: flex; gap: 24px; padding: 14px 0 16px; }
  .totals .intro { flex: 1 1 42%; }
  .totals h2 { font-size: 15pt; font-weight: 800; letter-spacing: -0.3px; }
  .totals p { margin-top: 4px; color: var(--body); }
  .stats { flex: 1 1 58%; display: grid; grid-template-columns: 1fr 1fr; gap: 12px 18px; align-content: center; }
  .stat { display: flex; gap: 9px; align-items: flex-start; }
  .stat svg { flex: none; margin-top: 2px; color: var(--body); }
  .stat .v { font-weight: 800; font-size: 11pt; }
  .stat .l { color: var(--body); font-size: 9.5pt; }

  .section-head { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 1.5px solid var(--ink); padding-bottom: 6px; }
  .section-head h2 { font-size: 15pt; font-weight: 800; letter-spacing: -0.3px; }
  .section-head .num { font-size: 15pt; font-weight: 800; }
  .line { display: flex; justify-content: space-between; gap: 18px; padding-top: 9px; }
  .line .label { font-size: 11pt; }
  .line .amt { font-weight: 800; font-size: 11pt; white-space: nowrap; }
  .line .note { color: var(--muted); font-size: 8.5pt; margin-top: 1px; }
  .empty { color: var(--muted); padding-top: 11px; font-size: 10pt; }

  .split { display: grid; grid-template-columns: 1fr 1fr; gap: 0; margin-top: 16px; page-break-inside: avoid; }
  .split > div { padding: 10px 22px 10px 0; }
  .split > div + div { padding: 10px 0 10px 22px; border-left: 1px solid var(--line); }
  .math .row { display: flex; justify-content: space-between; padding: 7px 0; font-size: 10.5pt; color: var(--body); }
  .math .row.net { color: var(--ink); font-weight: 800; font-size: 13pt; border-top: 1.5px solid var(--ink); margin-top: 6px; padding-top: 10px; }
  .notes { margin-top: 16px; font-size: 9.5pt; color: var(--body); }

  .glossary { margin-top: 14px; page-break-inside: avoid; }
  .glossary h3 { font-size: 10pt; font-weight: 800; margin-bottom: 6px; }
  .glossary dl { display: grid; grid-template-columns: 1fr 1fr; gap: 3px 26px; }
  .glossary dt { font-weight: 700; font-size: 9pt; display: inline; }
  .glossary dd { display: inline; font-size: 9pt; color: var(--muted); }

  .foot { margin-top: 14px; padding-top: 8px; border-top: 1.5px solid var(--ink); font-size: 8pt; line-height: 1.5; color: var(--muted); page-break-inside: avoid; }
  .foot b { color: var(--body); }

  @page { size: letter; margin: 8mm 0 10mm; @bottom-center { content: "Page " counter(page) " of " counter(pages); font: 8pt -apple-system, 'Segoe UI', Helvetica, sans-serif; color: #6b6b76; } }
  @media print { .sheet { padding-top: 6px; padding-bottom: 0; } }
`

function lineHtml(l: StatementLine, negative: boolean): string {
  return `<div class="line">
    <div><div class="label">${esc(l.label)}</div>${l.note ? `<div class="note">${esc(l.note)}</div>` : ''}</div>
    <div class="amt num">${money(negative ? -Math.abs(l.amount) : l.amount)}</div>
  </div>`
}

export function payStatementHtml(d: PayStatementInput): string {
  const days = periodDays(d.periodStart, d.periodEnd)
  const periodLabel = days === 7 ? 'Weekly summary' : 'Pay period'
  const statusChip = d.status === 'paid'
    ? `<span class="chip paid">Paid${d.paidAt ? ` ${esc(longDay(d.paidAt))}` : ''}</span>`
    : d.status === 'finalized'
      ? '<span class="chip finalized">Finalized</span>'
      : '<span class="chip draft">Draft — not final</span>'
  const contact = [d.company.phone && usPhone(d.company.phone), d.company.email]
    .filter(Boolean).map(v => esc(v as string)).join(' · ')
  const ids = companyIds(d.company)
  const logo = logoUrl(d.company)

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(periodLabel)} ${esc(shortDay(d.periodStart))} – ${esc(shortDay(d.periodEnd))} · ${esc(d.payee.name)}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;700;800&display=swap">
<style>${CSS}${brandCss(d.company)}</style>
</head>
<body>
<div class="sheet">

  <div class="top">
    <div>
      <div class="period">${periodLabel} <span class="accent">${esc(shortDay(d.periodStart))} – ${esc(shortDay(d.periodEnd))}</span></div>
      <div class="generated">Generated ${esc(generated(d.generatedAt))} · Statement #${esc(d.statementNo)}</div>
    </div>
    <div class="brand">
      ${logo ? `<img class="brand-logo" src="${esc(logo)}" alt="">` : ''}
      <div class="brand-name">${esc(d.company.name)}</div>
      ${ids ? `<div class="brand-ids">${ids}</div>` : ''}
    </div>
  </div>

  <div class="payee">
    <div>
      <h1>${esc(d.payee.name)}</h1>
      ${d.payee.taxIdMasked ? `<div class="sub">${esc(d.payee.taxIdMasked.replace(/^(SSN|EIN) /, '$1: '))}</div>` : ''}
      ${d.payee.details.length ? `<div class="sub">${d.payee.details.map(esc).join(' · ')}</div>` : ''}
    </div>
    ${statusChip}
  </div>

  <div class="panel">
    <div class="hero">
      ${icon('cash', 30)}
      <div>
        <div class="amount num">${money(d.netPay)}</div>
        <div class="caption">Net pay</div>
      </div>
    </div>

    <div class="totals">
      <div class="intro">
        <h2>${esc(d.totalsTitle)}</h2>
        <p>${esc(d.totalsIntro)}</p>
      </div>
      <div class="stats">
        ${d.stats.slice(0, 4).map(s => `<div class="stat">${icon(s.icon, 20)}<div><div class="v num">${esc(s.value)}</div><div class="l">${esc(s.label)}</div></div></div>`).join('')}
      </div>
    </div>

    <div class="section-head"><h2>Earnings</h2><span class="num">${money(d.grossPay)}</span></div>
    ${d.earnings.length ? d.earnings.map(l => lineHtml(l, false)).join('') : '<div class="empty">No earnings this period.</div>'}
  </div>

  <div class="split">
    <div>
      <div class="section-head"><h2>Deductions</h2><span class="num">${money(-Math.abs(d.deductionsTotal))}</span></div>
      ${d.deductions.length ? d.deductions.map(l => lineHtml(l, true)).join('') : '<div class="empty">No deductions this period.</div>'}
    </div>
    <div class="math">
      <div class="section-head"><h2>Summary</h2></div>
      <div class="row"><span>Earnings</span><span class="num">${money(d.grossPay)}</span></div>
      <div class="row"><span>Deductions</span><span class="num">${money(-Math.abs(d.deductionsTotal))}</span></div>
      <div class="row net"><span>Net pay</span><span class="num">${money(d.netPay)}</span></div>
    </div>
  </div>

  ${d.notes ? `<div class="notes"><b>Notes:</b> ${esc(d.notes)}</div>` : ''}

  ${d.glossary.length ? `<div class="glossary">
    <h3>What these terms mean</h3>
    <dl>${d.glossary.map(g => `<div><dt>${esc(g.term)}:</dt> <dd>${esc(g.meaning)}</dd></div>`).join('')}</dl>
  </div>` : ''}

  <div class="foot">
    <div><b>${esc(d.company.name)}</b>${[d.company.address ? esc(d.company.address) : '', contact, ids].filter(Boolean).map(v => ` · ${v}`).join('')}</div>
    <div>${esc(d.taxNote)}</div>
  </div>

</div>
</body>
</html>`
}

// ── Explanations for common lines ────────────────────────────────────────────

/** A one-sentence explanation for a deduction label, or null when we don't recognise it. */
export function deductionNote(label: string): string | null {
  const l = label.toLowerCase()
  if (/fuel/.test(l)) return 'Fuel purchased on the company fuel card during this period.'
  if (/dispatch/.test(l)) return 'The dispatch service fee, a percentage of your load pay.'
  if (/insur|occ acc|occupational/.test(l)) return 'Your share of insurance coverage for this period.'
  if (/trailer/.test(l)) return 'Weekly rental for the trailer assigned to you.'
  if (/truck (rent|lease|payment)|lease/.test(l)) return 'Weekly lease or rental payment for the truck.'
  if (/escrow/.test(l)) return 'Held in escrow for maintenance or security and returned per your agreement.'
  if (/advance/.test(l)) return 'Repayment of a cash advance paid to you earlier.'
  if (/eld|prepass|ifta|toll/.test(l)) return 'Equipment, toll or tax-filing costs recovered this period.'
  if (/maint|repair/.test(l)) return 'Maintenance or repair costs recovered this period.'
  return null
}

// ── Driver settlements (same data on web, driver app and dispatch app) ───────

export interface SettlementForStatement {
  id: string
  period_start: string
  period_end: string
  loads: { route: string; pickDate?: string | null; delDate?: string | null; amount: number }[]
  deductions: { label: string; amount: number }[]
  gross_pay: number
  net_pay: number
  status: string
  notes?: string | null
  truck_unit?: string | null
  driver_name: string
  driver_phone?: string | null
  tax_id_masked?: string | null
}

export function driverSettlementStatement(
  s: SettlementForStatement,
  company: StatementCompany,
  generatedAt: Date = new Date(),
): string {
  const loads = s.loads.filter(l => l.route || l.amount)
  const deductions = s.deductions.filter(d => d.amount > 0)
  const loadPay = loads.reduce((sum, l) => sum + (Number(l.amount) || 0), 0)
  const dedTotal = deductions.reduce((sum, d) => sum + (Number(d.amount) || 0), 0)
  const gross = s.gross_pay || loadPay
  const net = s.net_pay || gross - dedTotal
  const avg = loads.length ? loadPay / loads.length : 0
  const status = s.status === 'finalized' || s.status === 'paid' ? (s.status as 'finalized' | 'paid') : 'draft'

  return payStatementHtml({
    company,
    periodStart: s.period_start.slice(0, 10),
    periodEnd: s.period_end.slice(0, 10),
    generatedAt,
    statementNo: s.id.replace(/-/g, '').slice(0, 8).toUpperCase(),
    status,
    payee: {
      name: s.driver_name,
      taxIdMasked: s.tax_id_masked ?? null,
      details: ['Driver', s.truck_unit ? `Truck ${s.truck_unit}` : '', s.driver_phone ? usPhone(s.driver_phone) : '']
        .filter(Boolean),
    },
    totalsTitle: 'Driving totals',
    totalsIntro: `Here is a summary of your loads and pay for this period. Thanks for driving with ${company.name}!`,
    stats: [
      { icon: 'box', value: String(loads.length), label: loads.length === 1 ? 'Load hauled' : 'Loads hauled' },
      { icon: 'truck', value: s.truck_unit || '—', label: 'Truck' },
      { icon: 'dollar', value: money(avg), label: 'Average per load' },
      { icon: 'calendar', value: `${periodDays(s.period_start.slice(0, 10), s.period_end.slice(0, 10))} days`, label: 'Pay period' },
    ],
    earnings: loads.map(l => ({
      label: l.route || 'Load',
      amount: Number(l.amount) || 0,
      note: [l.pickDate && `Picked up ${shortDay(l.pickDate)}`, l.delDate && `Delivered ${shortDay(l.delDate)}`]
        .filter(Boolean).join(' · ') || null,
    })),
    deductions: deductions.map(d => ({ label: d.label, amount: Number(d.amount) || 0, note: deductionNote(d.label) })),
    grossPay: gross,
    deductionsTotal: dedTotal,
    netPay: net,
    notes: s.notes,
    taxNote: "This isn't a tax document. Keep it for your records; your year-end tax form reports the annual total.",
    glossary: [
      { term: 'Earnings', meaning: 'What you earned for the loads you hauled, before deductions.' },
      { term: 'Deductions', meaning: 'Charges taken out of your pay, such as fuel, dispatch fee or rentals.' },
      { term: 'Net pay', meaning: 'What you are paid for this period, after deductions.' },
      { term: 'Average per load', meaning: 'Your earnings divided by the number of loads hauled.' },
    ],
  })
}

// ── Office staff pay stub ─────────────────────────────────────────────────────
// The web Payroll page and the dispatch app both print stubs through this, so a
// stub looks the same wherever it is opened (ADR-0016).

export interface StaffStubForStatement {
  id: string
  employee_name: string
  employee_email?: string | null
  position?: string | null
  tax_id_masked?: string | null
  worker_type: string
  period_start: string
  period_end: string
  lines: { kind: string; label: string; quantity: number | null; rate: number | null; amount: number; load_ids?: string[] }[]
  gross_pay: number
  deductions_total: number
  net_pay: number
  status: string
  paid_at?: string | null
  notes?: string | null
}

type StubLine = StaffStubForStatement['lines'][number]

const EARNING_NOTE: Record<string, (l: StubLine, company: string) => string> = {
  salary: () => 'Your fixed pay for this period.',
  hourly: l => `${l.quantity ?? 0} hrs × ${money(l.rate ?? 0)}/hr for the time you worked.`,
  commission: l => `${l.rate ?? 0}% of ${money(l.quantity ?? 0)} in loads you dispatched.`,
  bonus: (_l, company) => `Extra pay from ${company}.`,
  reimbursement: () => 'Repayment of expenses you covered for the company.',
}

export function staffStubStatement(
  s: StaffStubForStatement,
  company: StatementCompany,
  generatedAt: Date = new Date(),
): string {
  const is1099 = s.worker_type === '1099'
  const earnings = s.lines.filter(l => l.kind !== 'deduction')
  const deductions = s.lines.filter(l => l.kind === 'deduction')
  const hours = s.lines.find(l => l.kind === 'hourly')
  const commission = s.lines.find(l => l.kind === 'commission')
  const days = periodDays(s.period_start.slice(0, 10), s.period_end.slice(0, 10))

  // Activity first (what they did), then who they are — at most four tiles.
  const stats: StatementStat[] = []
  if (commission) {
    stats.push({ icon: 'box', value: String(commission.load_ids?.length ?? 0), label: 'Loads dispatched' })
    stats.push({ icon: 'dollar', value: money(commission.quantity ?? 0), label: 'Load revenue' })
  }
  if (hours) stats.push({ icon: 'clock', value: `${hours.quantity ?? 0} hrs`, label: 'Hours worked' })
  stats.push({ icon: 'user', value: s.position || 'Staff', label: 'Position' })
  stats.push({ icon: 'calendar', value: days === 7 ? 'Weekly' : `${days} days`, label: 'Pay schedule' })
  stats.push({ icon: 'id', value: is1099 ? '1099' : 'W-2', label: 'Classification' })

  const glossary = [
    { term: 'Earnings', meaning: 'Everything you earned this period, before deductions.' },
    { term: 'Deductions', meaning: 'Amounts taken out of this payment.' },
    { term: 'Net pay', meaning: 'What you are paid for this period, after deductions.' },
  ]
  if (commission) glossary.push({ term: 'Commission', meaning: 'A percentage of the revenue of loads you dispatched.' })
  if (is1099) glossary.push({ term: '1099 contractor', meaning: 'Paid as an independent contractor; no taxes are withheld.' })

  const status = s.status === 'finalized' || s.status === 'paid' ? (s.status as 'finalized' | 'paid') : 'draft'

  return payStatementHtml({
    company,
    periodStart: s.period_start.slice(0, 10),
    periodEnd: s.period_end.slice(0, 10),
    generatedAt,
    statementNo: s.id.replace(/-/g, '').slice(0, 8).toUpperCase(),
    status,
    paidAt: s.paid_at ?? null,
    payee: {
      name: s.employee_name,
      taxIdMasked: s.tax_id_masked ?? null,
      details: [s.position || '', is1099 ? '1099 contractor' : 'W-2 employee', s.employee_email || ''].filter(Boolean),
    },
    totalsTitle: s.position === 'Dispatcher' ? 'Dispatch totals' : 'Work totals',
    totalsIntro: `Here is a summary of your pay for this period. Thanks for being part of ${company.name}!`,
    stats: stats.slice(0, 4),
    earnings: earnings.map(l => ({ label: l.label, amount: l.amount, note: EARNING_NOTE[l.kind]?.(l, company.name) ?? null })),
    deductions: deductions.map(l => ({ label: l.label, amount: l.amount, note: deductionNote(l.label) ?? 'Taken out of this payment.' })),
    grossPay: s.gross_pay,
    deductionsTotal: s.deductions_total,
    netPay: s.net_pay,
    notes: s.notes,
    taxNote: is1099
      ? "This isn't a tax document. No taxes were withheld; annual totals are reported on Form 1099-NEC."
      : "This isn't a tax document. Tax withholding is handled by the employer's payroll provider.",
    glossary,
  })
}
