'use client'

import type { StaffPayStub } from '@/lib/api'

// Printable office-staff pay stub. Styled to match the driver settlement
// (payroll printSettlement): violet strip, badge, bordered net-pay panel.
// The issuer block comes from the carrier profile (Settings → Carrier), so the
// stub carries the business's real legal details rather than just a name.

export interface StubCompany {
  name: string
  address: string | null
  phone: string | null
  email: string | null
  mc_number: string | null
  dot_number: string | null
}

/** "+12029458518" → "(202) 945-8518"; anything else is printed as entered. */
function usPhone(p: string): string {
  const d = p.replace(/\D/g, '')
  const ten = d.length === 11 && d.startsWith('1') ? d.slice(1) : d
  return ten.length === 10 ? `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}` : p
}

/** Drop a stored "MC-"/"DOT " prefix so it isn't printed twice. */
function bare(id: string, prefix: RegExp): string {
  return id.trim().replace(prefix, '').trim()
}

function companyBlock(c: StubCompany, subtitle: string): string {
  const contact = [c.phone && usPhone(c.phone), c.email].filter(Boolean).map(v => esc(v)).join(' · ')
  const ids = [
    c.dot_number && `USDOT ${esc(bare(c.dot_number, /^(us)?dot[\s#:-]*/i))}`,
    c.mc_number && `MC ${esc(bare(c.mc_number, /^mc[\s#:-]*/i))}`,
  ].filter(Boolean).join(' · ')
  return `
    <div class="carrier-name">${esc(c.name)}</div>
    ${c.address ? `<div class="carrier-line">${esc(c.address)}</div>` : ''}
    ${contact ? `<div class="carrier-line">${contact}</div>` : ''}
    ${ids ? `<div class="carrier-line">${ids}</div>` : ''}
    <div class="carrier-sub">${subtitle}</div>`
}

function signatures(c: StubCompany, is1099: boolean): string {
  return `
<div class="footer">
  <div>
    <div class="sig-head">Authorized By — ${esc(c.name)}</div>
    <div class="sig-line">Signature</div>
    <div class="sig-line">Printed Name, Title &amp; Date</div>
  </div>
  <div>
    <div class="sig-head">${is1099 ? 'Contractor' : 'Employee'} Acknowledgment</div>
    <div class="sig-line">Signature</div>
    <div class="sig-line">Printed Name &amp; Date</div>
  </div>
</div>`
}

function finePrint(c: StubCompany): string {
  return `
<div class="fine-print">
  <span>Issued by ${esc(c.name)}. Please retain this statement for your records.</span>
  <span>Prepared with <span class="brand">Olink Dispatch</span></span>
</div>`
}

function esc(v: string | null | undefined): string {
  return String(v ?? '').replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string
  ))
}

function money(n: number): string {
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
}

function day(iso: string): string {
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso)
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

function detail(line: StaffPayStub['lines'][number]): string {
  if (line.kind === 'hourly' && line.quantity != null && line.rate != null) {
    return `${line.quantity} hrs × ${money(line.rate)}/hr`
  }
  if (line.kind === 'commission' && line.quantity != null && line.rate != null) {
    return `${line.rate}% of ${money(line.quantity)}`
  }
  return ''
}

const STUB_HTML_HEAD = (title: string): string => `<!DOCTYPE html>
<html>
<head>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500;600&display=swap">
<meta charset="utf-8">
<title>${title}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  :root { --purple: #7c3aed; --purple-dark: #5b21b6; --ink: #18181b; --muted: #71717a; --faint: #a1a1aa; --line: #e4e4e7; --wash: #fafafa; }
  body { font-family: 'IBM Plex Sans','Segoe UI',system-ui,sans-serif; font-size: 10.5pt; color: var(--ink); background: #fff; max-width: 820px; margin: 0 auto; padding: 0 40px 32px; }
  .num { text-align: right; font-variant-numeric: tabular-nums; font-family: 'IBM Plex Mono','Consolas',ui-monospace,monospace; }
  .brand-strip { height: 6px; background: linear-gradient(90deg, var(--purple-dark) 0%, var(--purple) 55%, #a78bfa 100%); margin: 0 -40px 26px; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 26px; }
  .carrier-name { font-size: 20pt; font-weight: 800; letter-spacing: -0.6px; line-height: 1.1; }
  .carrier-line { font-size: 9pt; color: #3f3f46; margin-top: 3px; }
  .carrier-sub { font-size: 8.5pt; font-weight: 700; text-transform: uppercase; letter-spacing: 1.2px; color: var(--purple-dark); margin-top: 8px; }
  .footer { display: grid; grid-template-columns: 1fr 1fr; gap: 48px; margin-top: 8px; page-break-inside: avoid; }
  .sig-head { font-size: 8.5pt; font-weight: 800; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 2px; }
  .sig-line { border-top: 1px solid var(--faint); padding-top: 4px; font-size: 8.5pt; color: var(--muted); margin-top: 34px; }
  .doc-block { text-align: right; }
  .doc-type { font-size: 12pt; font-weight: 800; letter-spacing: 2.5px; text-transform: uppercase; color: var(--purple-dark); }
  .doc-meta { margin-top: 10px; font-size: 9pt; color: var(--muted); line-height: 1.7; }
  .doc-meta b { color: var(--ink); font-weight: 600; font-variant-numeric: tabular-nums; }
  .meta-row { display: flex; border-top: 2px solid var(--ink); border-bottom: 1px solid #d4d4d8; margin-bottom: 26px; }
  .meta-item { flex: 1; padding: 9px 12px 9px 0; }
  .meta-item + .meta-item { border-left: 1px solid var(--line); padding-left: 12px; }
  .meta-item label { font-size: 7.5pt; font-weight: 800; text-transform: uppercase; letter-spacing: 1.2px; color: var(--muted); }
  .meta-item span { display: block; font-size: 10.5pt; font-weight: 700; margin-top: 3px; letter-spacing: -0.2px; }
  .section-title { background: #f4f4f5; border-left: 3px solid var(--purple); padding: 5px 10px; font-size: 8.5pt; font-weight: 800; text-transform: uppercase; letter-spacing: 1.6px; }
  table { width: 100%; border-collapse: collapse; font-size: 9.5pt; margin-bottom: 22px; }
  thead th { padding: 7px 10px; text-align: left; font-size: 8pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px; color: var(--muted); border-bottom: 2px solid var(--ink); }
  thead th.num { text-align: right; }
  td { padding: 7px 10px; border-bottom: 1px solid var(--line); vertical-align: top; }
  tbody tr:nth-child(even) td { background: var(--wash); }
  .total-row td { border-top: 2px solid var(--ink); border-bottom: none; font-weight: 800; background: none !important; padding-top: 9px; }
  .ded { color: #b91c1c; }
  .sub { color: var(--muted); font-size: 8.5pt; }
  .summary-wrap { display: flex; justify-content: space-between; align-items: flex-end; margin-bottom: 28px; gap: 24px; }
  .tax-note { font-size: 8.5pt; color: var(--muted); max-width: 340px; line-height: 1.5; }
  .summary { width: 320px; }
  .summary-line { display: flex; justify-content: space-between; padding: 6px 14px; font-size: 10pt; }
  .summary-line .lbl { color: var(--muted); }
  .summary-line .val { font-weight: 700; font-variant-numeric: tabular-nums; }
  .net-box { display: flex; justify-content: space-between; align-items: baseline; margin-top: 8px; border: 2px solid var(--ink); border-left: 5px solid var(--purple); border-radius: 6px; padding: 12px 15px; }
  .net-box .lbl { font-size: 8.5pt; font-weight: 800; text-transform: uppercase; letter-spacing: 1.6px; }
  .net-box .val { font-size: 18pt; font-weight: 800; font-variant-numeric: tabular-nums; letter-spacing: -0.5px; }
  .fine-print { margin-top: 28px; padding-top: 10px; border-top: 1px solid var(--line); display: flex; justify-content: space-between; font-size: 7.5pt; color: var(--faint); }
  .fine-print .brand { font-weight: 700; color: var(--purple); }
  @page { margin: 14mm 0; }
  @media print { body { padding: 0 40px; } .brand-strip { margin-top: 0; } }
</style>
</head>
`

function schedule(s: StaffPayStub): string {
  const days = Math.round((Date.parse(s.period_end) - Date.parse(s.period_start)) / 86_400_000) + 1
  return days === 7 ? 'Weekly' : `${days}-day period`
}

export function printStaffStub(s: StaffPayStub, company: StubCompany): void {
  const earnings = s.lines.filter(l => l.kind !== 'deduction')
  const deductions = s.lines.filter(l => l.kind === 'deduction')
  const issued = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
  const stubNo = s.id.slice(0, 8).toUpperCase()
  const is1099 = s.worker_type === '1099'

  const html = STUB_HTML_HEAD(`Pay Stub — ${esc(s.employee_name)}`) + `
<body>
<div class="brand-strip"></div>
<div class="header">
  <div>
    ${companyBlock(company, is1099 ? 'Contractor Payment Statement' : 'Employee Pay Statement')}
  </div>
  <div class="doc-block">
    <span class="doc-type">Pay Stub</span>
    <div class="doc-meta">
      Statement <b>#${stubNo}</b><br>
      Pay period <b>${day(s.period_start)} – ${day(s.period_end)}</b><br>
      Issued <b>${issued}</b>${s.paid_at ? `<br>Paid <b>${day(s.paid_at)}</b>` : ''}
    </div>
  </div>
</div>

<div class="meta-row">
  <div class="meta-item"><label>${is1099 ? 'Contractor' : 'Employee'}</label><span>${esc(s.employee_name)}</span>${s.employee_email ? `<div class="sub">${esc(s.employee_email)}</div>` : ''}</div>
  <div class="meta-item"><label>Position</label><span>${esc(s.position) || '—'}</span></div>
  <div class="meta-item"><label>Classification</label><span>${is1099 ? '1099 contractor' : 'W-2 employee'}</span></div>
  <div class="meta-item"><label>Pay schedule</label><span>${schedule(s)}</span></div>
</div>

<div class="section-title">Earnings</div>
<table>
  <thead><tr><th>Description</th><th>Detail</th><th style="width:120px" class="num">Amount</th></tr></thead>
  <tbody>
    ${earnings.map(l => `<tr><td style="font-weight:600">${esc(l.label)}</td><td class="sub">${esc(detail(l))}</td><td class="num">${money(l.amount)}</td></tr>`).join('')}
    <tr class="total-row"><td colspan="2" style="text-align:right">Gross Pay</td><td class="num">${money(s.gross_pay)}</td></tr>
  </tbody>
</table>

<div class="section-title">Deductions</div>
<table>
  <thead><tr><th>Description</th><th style="width:120px" class="num">Amount</th></tr></thead>
  <tbody>
    ${deductions.map(l => `<tr><td style="font-weight:600">${esc(l.label)}</td><td class="num ded">(${money(l.amount)})</td></tr>`).join('')
      || '<tr><td colspan="2" style="color:var(--faint)">No deductions this period</td></tr>'}
    <tr class="total-row"><td style="text-align:right">Total Deductions</td><td class="num ded">(${money(s.deductions_total)})</td></tr>
  </tbody>
</table>

<div class="summary-wrap">
  <div class="tax-note">
    ${is1099
      ? 'Paid as an independent contractor. No income tax, Social Security or Medicare was withheld; the contractor is responsible for their own taxes. Annual totals are reported on Form 1099-NEC.'
      : 'Tax withholding is handled outside Olink Dispatch by the employer’s payroll provider.'}
    ${s.notes ? `<br><br><b>Notes:</b> ${esc(s.notes)}` : ''}
  </div>
  <div class="summary">
    <div class="summary-line"><span class="lbl">Gross pay</span><span class="val">${money(s.gross_pay)}</span></div>
    <div class="summary-line"><span class="lbl">Deductions</span><span class="val ded">(${money(s.deductions_total)})</span></div>
    <div class="net-box"><span class="lbl">Net Pay</span><span class="val">${money(s.net_pay)}</span></div>
  </div>
</div>

${signatures(company, is1099)}
${finePrint(company)}
</body>
</html>`

  openPrintWindow('Pay Stub Preview', html)
}

function openPrintWindow(title: string, html: string): void {
  const printBar = `<div id="pbar" style="background:#111;color:#fff;padding:10px 20px;display:flex;gap:10px;align-items:center;font-family:'IBM Plex Sans','Segoe UI',system-ui,sans-serif;border-bottom:1px solid #333;"><span style="flex:1;font-weight:700;font-size:13px;">${title}</span><button onclick="window.print()" style="padding:7px 16px;background:#06b6d4;color:#000;border:none;border-radius:6px;font-weight:700;cursor:pointer;font-size:12px;">Print / Save as PDF</button><button onclick="window.close()" style="padding:7px 14px;background:#333;color:#aaa;border:none;border-radius:6px;cursor:pointer;font-size:12px;">Close</button></div>`
  const fullHtml = html.replace('<style>', '<style>@media print { #pbar { display:none!important; } }\n  ')
  const w = window.open('', '_blank', 'width=900,height=750')
  if (!w) return
  w.document.write(printBar + fullHtml)
  w.document.close()
}

/** One page listing every paid stub for a person in a year, with the total — the 1099 backing sheet. */
export function printPaymentSummary(stubs: StaffPayStub[], company: StubCompany, year: number): void {
  const paid = stubs
    .filter(s => s.status === 'paid' && s.period_end.startsWith(String(year)))
    .sort((a, b) => a.period_start.localeCompare(b.period_start))
  if (paid.length === 0) return
  const first = paid[paid.length - 1]
  const is1099 = first.worker_type === '1099'
  const total = paid.reduce((sum, s) => sum + s.net_pay, 0)
  const gross = paid.reduce((sum, s) => sum + s.gross_pay, 0)
  const ded = paid.reduce((sum, s) => sum + s.deductions_total, 0)
  const issued = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })

  const html = STUB_HTML_HEAD(`Payment Summary — ${esc(first.employee_name)}`) + `
<body>
<div class="brand-strip"></div>
<div class="header">
  <div>
    ${companyBlock(company, `${is1099 ? 'Contractor' : 'Employee'} Payment Summary · ${year}`)}
  </div>
  <div class="doc-block">
    <span class="doc-type">Summary</span>
    <div class="doc-meta">
      Payments <b>${paid.length}</b><br>
      Covering <b>${day(paid[0].period_start)} – ${day(paid[paid.length - 1].period_end)}</b><br>
      Issued <b>${issued}</b>
    </div>
  </div>
</div>

<div class="meta-row">
  <div class="meta-item"><label>${is1099 ? 'Contractor' : 'Employee'}</label><span>${esc(first.employee_name)}</span>${first.employee_email ? `<div class="sub">${esc(first.employee_email)}</div>` : ''}</div>
  <div class="meta-item"><label>Position</label><span>${esc(first.position) || '—'}</span></div>
  <div class="meta-item"><label>Classification</label><span>${is1099 ? '1099 contractor' : 'W-2 employee'}</span></div>
  <div class="meta-item"><label>Pay schedule</label><span>${schedule(first)}</span></div>
</div>

<div class="section-title">Payments</div>
<table>
  <thead><tr><th style="width:28px">#</th><th>Pay period</th><th>Statement</th><th>Paid on</th><th style="width:110px" class="num">Gross</th><th style="width:110px" class="num">Net paid</th></tr></thead>
  <tbody>
    ${paid.map((s, i) => `<tr>
      <td style="color:var(--faint)">${String(i + 1).padStart(2, '0')}</td>
      <td style="font-weight:600">${day(s.period_start)} – ${day(s.period_end)}</td>
      <td class="sub">#${s.id.slice(0, 8).toUpperCase()}</td>
      <td>${s.paid_at ? day(s.paid_at) : '—'}</td>
      <td class="num">${money(s.gross_pay)}</td>
      <td class="num">${money(s.net_pay)}</td>
    </tr>`).join('')}
    <tr class="total-row"><td colspan="4" style="text-align:right">Total ${year}</td><td class="num">${money(gross)}</td><td class="num">${money(total)}</td></tr>
  </tbody>
</table>

<div class="summary-wrap">
  <div class="tax-note">
    ${is1099
      ? 'Payments to an independent contractor. No income tax, Social Security or Medicare was withheld. Total nonemployee compensation for the year is reported on Form 1099-NEC.'
      : 'Tax withholding is handled outside Olink Dispatch by the employer\u2019s payroll provider.'}
  </div>
  <div class="summary">
    <div class="summary-line"><span class="lbl">Gross pay</span><span class="val">${money(gross)}</span></div>
    <div class="summary-line"><span class="lbl">Deductions</span><span class="val ded">(${money(ded)})</span></div>
    <div class="net-box"><span class="lbl">Total Paid</span><span class="val">${money(total)}</span></div>
  </div>
</div>

${signatures(company, is1099)}
${finePrint(company)}
</body>
</html>`
  openPrintWindow('Payment Summary Preview', html)
}
