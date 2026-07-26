/**
 * Generate a settlement PDF from load earnings data.
 * Uses expo-print to create PDF from HTML, then expo-sharing to share/save.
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
  const netEarnings = grossEarnings - dispatchFee - fuelTotal
  const totalMiles = loads.reduce((sum, l) => sum + (l.miles || 0), 0)

  const dateRange = loads.length > 0
    ? `${formatDate(loads[loads.length - 1].delivery_time || loads[loads.length - 1].pickup_time)} - ${formatDate(loads[0].delivery_time || loads[0].pickup_time)}`
    : 'N/A'

  const issued = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })

  const html = `
    <html>
    <head>
      <style>
        * { box-sizing: border-box; margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        body { font-family: -apple-system, 'Segoe UI', Arial, sans-serif; font-size: 13px; color: #18181b; background: #fff; padding: 0 40px 32px; }
        .num { text-align: right; font-variant-numeric: tabular-nums; }
        .brand-strip { height: 6px; background: linear-gradient(90deg, #5b21b6 0%, #7c3aed 55%, #a78bfa 100%); margin: 0 -40px 24px; }
        .header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 24px; }
        .title { font-size: 24px; font-weight: 800; letter-spacing: -0.5px; line-height: 1.1; }
        .title-sub { font-size: 11px; color: #71717a; margin-top: 5px; }
        .doc-block { text-align: right; }
        .doc-type { display: inline-block; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 2px; color: #7c3aed; border: 1.5px solid #7c3aed; border-radius: 100px; padding: 4px 14px; }
        .doc-meta { margin-top: 9px; font-size: 11px; color: #71717a; line-height: 1.7; }
        .doc-meta b { color: #18181b; font-weight: 600; }
        .meta-row { display: flex; gap: 10px; margin-bottom: 24px; }
        .meta-item { flex: 1; background: #fafafa; border: 1px solid #e4e4e7; border-left: 3px solid #7c3aed; border-radius: 6px; padding: 10px 12px; }
        .meta-item label { display: block; font-size: 8.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 1px; color: #a1a1aa; }
        .meta-item span { display: block; font-size: 13px; font-weight: 700; margin-top: 3px; }
        .section-title { display: flex; align-items: center; gap: 8px; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 8px; }
        .section-title:after { content: ''; flex: 1; height: 1px; background: #e4e4e7; }
        table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 20px; }
        thead th { padding: 7px 10px; text-align: left; font-size: 9.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px; color: #71717a; border-bottom: 2px solid #18181b; }
        thead th.num { text-align: right; }
        td { padding: 7px 10px; border-bottom: 1px solid #e4e4e7; }
        tbody tr:nth-child(even) td { background: #fafafa; }
        .total-cell { border-top: 2px solid #18181b; border-bottom: none; font-weight: 800; background: none !important; padding-top: 9px; }
        .summary-wrap { display: flex; justify-content: flex-end; margin-bottom: 24px; }
        .summary { width: 300px; }
        .summary-line { display: flex; justify-content: space-between; padding: 6px 14px; font-size: 12.5px; }
        .summary-line .lbl { color: #71717a; }
        .summary-line .val { font-weight: 700; font-variant-numeric: tabular-nums; }
        .ded { color: #b91c1c; }
        .net-box { display: flex; justify-content: space-between; align-items: center; margin-top: 8px; background: linear-gradient(135deg, #5b21b6, #7c3aed); color: #fff; border-radius: 8px; padding: 14px 16px; }
        .net-box .lbl { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 1.5px; color: rgba(255,255,255,0.75); }
        .net-box .val { font-size: 22px; font-weight: 800; font-variant-numeric: tabular-nums; letter-spacing: -0.5px; }
        .fine-print { margin-top: 26px; padding-top: 10px; border-top: 1px solid #e4e4e7; display: flex; justify-content: space-between; font-size: 9px; color: #a1a1aa; }
        .fine-print .brand { font-weight: 700; color: #7c3aed; }
      </style>
    </head>
    <body>
      <div class="brand-strip"></div>

      <div class="header">
        <div>
          <div class="title">${driverName}</div>
          <div class="title-sub">Driver Settlement Statement</div>
        </div>
        <div class="doc-block">
          <span class="doc-type">Settlement</span>
          <div class="doc-meta">
            Period <b>${dateRange}</b><br/>
            Issued <b>${issued}</b>
          </div>
        </div>
      </div>

      <div class="meta-row">
        <div class="meta-item"><label>Loads Hauled</label><span>${loads.length}</span></div>
        <div class="meta-item"><label>Total Miles</label><span>${totalMiles.toLocaleString()}</span></div>
        <div class="meta-item"><label>Gross</label><span>$${grossEarnings.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span></div>
        <div class="meta-item"><label>Net Pay</label><span>$${netEarnings.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span></div>
      </div>

      <div class="section-title">Earnings</div>
      <table>
        <thead>
          <tr>
            <th>Load #</th>
            <th>Route</th>
            <th class="num">Miles</th>
            <th>Commodity</th>
            <th class="num">Rate</th>
          </tr>
        </thead>
        <tbody>
          ${loads.map(l => `
            <tr>
              <td style="font-weight:600">${l.load_number || '—'}</td>
              <td>${(l.pickup_location || '?').split(',')[0]} → ${(l.delivery_location || '?').split(',')[0]}</td>
              <td class="num">${l.miles ? l.miles.toLocaleString() : '—'}</td>
              <td>${l.commodity || '—'}</td>
              <td class="num">$${(l.rate || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
            </tr>
          `).join('')}
          <tr>
            <td colspan="4" class="total-cell" style="text-align:right">Gross Earnings</td>
            <td class="num total-cell">$${grossEarnings.toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
          </tr>
        </tbody>
      </table>

      <div class="summary-wrap">
        <div class="summary">
          <div class="summary-line"><span class="lbl">Gross earnings</span><span class="val">$${grossEarnings.toFixed(2)}</span></div>
          <div class="summary-line"><span class="lbl">Dispatch fee (${(dispatchFeeRate * 100).toFixed(0)}%)</span><span class="val ded">($${dispatchFee.toFixed(2)})</span></div>
          <div class="summary-line"><span class="lbl">Fuel expenses</span><span class="val ded">($${fuelTotal.toFixed(2)})</span></div>
          <div class="net-box"><span class="lbl">Net Pay</span><span class="val">$${netEarnings.toFixed(2)}</span></div>
        </div>
      </div>

      <div class="fine-print">
        <span>System-generated document. For disputes, contact your dispatcher.</span>
        <span>Generated by <span class="brand">Olink Dispatch</span> · olinkgo.us</span>
      </div>
    </body>
    </html>
  `

  const { uri } = await Print.printToFileAsync({ html })
  await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: `Settlement - ${driverName}` })
}

function formatDate(d: string | null): string {
  if (!d) return '--'
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}
