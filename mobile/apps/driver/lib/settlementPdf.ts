/**
 * Generate a settlement PDF from load earnings data.
 * Uses expo-print to create PDF from HTML, then expo-sharing to share/save.
 * Styled to match the professional settlement document used by the dispatch app
 * (activity.tsx generatePaystubHTML) and web payroll printSettlement.
 */
import * as Print from 'expo-print'
import * as Sharing from 'expo-sharing'
import type { DriverLoad } from './api'

export async function generateSettlementPdf(
  driverName: string,
  loads: DriverLoad[],
  fuelTotal: number,
  dispatchFeeRate: number,
) {
  const grossEarnings = loads.reduce((sum, l) => sum + (l.rate || 0), 0)
  const dispatchFee = grossEarnings * dispatchFeeRate
  const totalDed = dispatchFee + fuelTotal
  const netEarnings = grossEarnings - totalDed
  const totalMiles = loads.reduce((sum, l) => sum + (l.miles || 0), 0)
  const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

  const dateRange = loads.length > 0
    ? `${formatDate(loads[loads.length - 1].delivery_time || loads[loads.length - 1].pickup_time)} – ${formatDate(loads[0].delivery_time || loads[0].pickup_time)}`
    : 'N/A'

  const issued = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  const stmtNo = `D${Date.now().toString(36).toUpperCase()}`

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500;600&display=swap">
<style>
*{margin:0;padding:0;box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font-family:'IBM Plex Sans','Segoe UI',system-ui,sans-serif;padding:0 34px 28px;color:#18181b;font-size:11.5px;line-height:1.45}
.num{text-align:right;font-variant-numeric:tabular-nums}
.strip{height:4px;background:linear-gradient(90deg,#4c1d95,#7c3aed);margin:0 -34px 22px}
.header{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:20px}
.carrier{font-size:19px;font-weight:800;letter-spacing:-.4px}
.carrier-sub{font-size:9.5px;color:#52525b;margin-top:4px;line-height:1.6}
.doc-title{font-size:13px;font-weight:800;letter-spacing:2.5px;text-transform:uppercase;color:#4c1d95;text-align:right}
.doc-meta{margin-top:8px;font-size:9.5px;color:#52525b;text-align:right;line-height:1.8}
.doc-meta b{color:#18181b;font-weight:700;font-variant-numeric:tabular-nums}
.info-band{display:flex;border-top:2px solid #18181b;border-bottom:1px solid #d4d4d8;margin-bottom:20px}
.info-cell{flex:1;padding:9px 12px 9px 0}
.info-cell+.info-cell{border-left:1px solid #e4e4e7;padding-left:12px}
.info-cell label{display:block;font-size:7.5px;font-weight:800;text-transform:uppercase;letter-spacing:1.2px;color:#71717a;margin-bottom:2px}
.info-cell span{font-size:12px;font-weight:700}
.sec{background:#f4f4f5;border-left:3px solid #7c3aed;padding:5px 10px;font-size:9px;font-weight:800;text-transform:uppercase;letter-spacing:1.6px;color:#18181b;margin:16px 0 0}
table{width:100%;border-collapse:collapse}
thead th{padding:7px 8px;font-size:8px;font-weight:800;text-transform:uppercase;letter-spacing:1px;color:#71717a;text-align:left;border-bottom:1.5px solid #18181b}
thead th.num{text-align:right}
td{padding:7px 8px;border-bottom:1px solid #ececef;font-size:11px;vertical-align:top}
tbody tr:nth-child(even) td{background:#fafafa}
.subtotal td{border-top:1.5px solid #18181b;border-bottom:none;background:none!important;font-weight:800;font-size:11.5px;padding-top:9px}
.ded{color:#b91c1c}
.bottom{display:flex;justify-content:flex-end;margin-top:22px}
.summary{width:265px}
.sum-line{display:flex;justify-content:space-between;padding:5px 12px;font-size:11px}
.sum-line .l{color:#52525b}.sum-line b{font-variant-numeric:tabular-nums;font-weight:700}
.net{display:flex;justify-content:space-between;align-items:baseline;margin-top:7px;border:2px solid #18181b;border-left:5px solid #7c3aed;border-radius:6px;padding:11px 14px}
.net .l{font-size:9px;font-weight:800;text-transform:uppercase;letter-spacing:1.6px}
.net b{font-size:21px;font-weight:800;letter-spacing:-.5px;font-variant-numeric:tabular-nums}
.sigs{display:flex;gap:44px;margin-top:30px}
.sig{flex:1}
.sig-line{border-top:1px solid #a1a1aa;padding-top:4px;font-size:8.5px;color:#71717a;margin-top:32px}
.fine{margin-top:22px;padding-top:9px;border-top:1px solid #e4e4e7;display:flex;justify-content:space-between;font-size:7.8px;color:#a1a1aa}
.fine .brand{font-weight:800;color:#7c3aed}
</style></head><body>
<div class="strip"></div>

<div class="header">
  <div>
    <div class="carrier">${driverName}</div>
    <div class="carrier-sub">Driver earnings summary · self-generated from the Olink Driver app</div>
  </div>
  <div>
    <div class="doc-title">Driver Settlement</div>
    <div class="doc-meta">
      Statement № <b>${stmtNo}</b><br/>
      Pay Period <b>${dateRange}</b><br/>
      Issue Date <b>${issued}</b>
    </div>
  </div>
</div>

<div class="info-band">
  <div class="info-cell"><label>Driver</label><span>${driverName}</span></div>
  <div class="info-cell"><label>Loads Hauled</label><span>${loads.length}</span></div>
  <div class="info-cell"><label>Total Miles</label><span>${totalMiles.toLocaleString()}</span></div>
  <div class="info-cell"><label>Gross</label><span>$${money(grossEarnings)}</span></div>
  <div class="info-cell"><label>Net Pay</label><span>$${money(netEarnings)}</span></div>
</div>

<div class="sec">Earnings</div>
<table>
  <thead><tr>
    <th style="width:24px">#</th><th style="width:80px">Load #</th><th>Route</th><th style="width:64px" class="num">Miles</th><th style="width:92px" class="num">Rate</th>
  </tr></thead>
  <tbody>
    ${loads.map((l, i) => `<tr>
      <td style="color:#a1a1aa">${String(i + 1).padStart(2, '0')}</td>
      <td style="font-weight:600">${l.load_number || '—'}</td>
      <td style="font-weight:600">${(l.pickup_location || '?').split(',')[0]} → ${(l.delivery_location || '?').split(',')[0]}${l.commodity ? `<br/><span style="color:#a1a1aa;font-weight:400;font-size:9.5px">${l.commodity}</span>` : ''}</td>
      <td class="num">${l.miles ? l.miles.toLocaleString() : '—'}</td>
      <td class="num" style="font-weight:700">$${money(l.rate || 0)}</td>
    </tr>`).join('')}
    <tr class="subtotal"><td colspan="4" style="text-align:right">Gross Earnings</td><td class="num">$${money(grossEarnings)}</td></tr>
  </tbody>
</table>

<div class="sec">Deductions</div>
<table>
  <thead><tr><th>Description</th><th style="width:92px" class="num">Amount</th></tr></thead>
  <tbody>
    <tr><td style="font-weight:600">Dispatch fee (${(dispatchFeeRate * 100).toFixed(0)}%)</td><td class="num ded" style="font-weight:700">($${money(dispatchFee)})</td></tr>
    <tr><td style="font-weight:600">Fuel expenses</td><td class="num ded" style="font-weight:700">($${money(fuelTotal)})</td></tr>
    <tr class="subtotal"><td style="text-align:right">Total Deductions</td><td class="num ded">($${money(totalDed)})</td></tr>
  </tbody>
</table>

<div class="bottom">
  <div class="summary">
    <div class="sum-line"><span class="l">Gross earnings</span><b>$${money(grossEarnings)}</b></div>
    <div class="sum-line"><span class="l">Total deductions</span><b class="ded">($${money(totalDed)})</b></div>
    <div class="net"><span class="l">Net Pay</span><b>$${money(netEarnings)}</b></div>
  </div>
</div>

<div class="sigs">
  <div class="sig"><div class="sig-line">Driver Signature &nbsp;·&nbsp; Date</div></div>
  <div class="sig"><div class="sig-line">Authorized Signature &nbsp;·&nbsp; Date</div></div>
</div>

<div class="fine">
  <span>Statement ${stmtNo} · Estimate generated in-app. The carrier's official settlement governs. For disputes, contact your dispatcher.</span>
  <span>Generated by <span class="brand">Olink Dispatch</span> · olinkgo.us</span>
</div>
</body></html>`

  const { uri } = await Print.printToFileAsync({ html })
  await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: `Settlement - ${driverName}` })
}

function formatDate(d: string | null): string {
  if (!d) return '--'
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}
