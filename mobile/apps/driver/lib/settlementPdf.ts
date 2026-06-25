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

  const html = `
    <html>
    <head>
      <style>
        body { font-family: -apple-system, Arial, sans-serif; padding: 40px; color: #1a1a1a; }
        .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #7c3aed; padding-bottom: 16px; margin-bottom: 24px; }
        .logo { font-size: 24px; font-weight: 800; color: #7c3aed; }
        .subtitle { font-size: 12px; color: #666; }
        .info-row { display: flex; justify-content: space-between; margin-bottom: 8px; }
        .info-label { color: #666; font-size: 13px; }
        .info-value { font-weight: 600; font-size: 13px; }
        table { width: 100%; border-collapse: collapse; margin: 16px 0; }
        th { background: #f5f5f5; text-align: left; padding: 10px 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; color: #666; border-bottom: 1px solid #ddd; }
        td { padding: 10px 12px; border-bottom: 1px solid #eee; font-size: 13px; }
        .amount { text-align: right; font-weight: 600; }
        .totals { background: #fafafa; border-radius: 8px; padding: 16px; margin-top: 20px; }
        .total-row { display: flex; justify-content: space-between; padding: 6px 0; font-size: 14px; }
        .total-label { color: #666; }
        .deduction { color: #dc2626; }
        .net-row { border-top: 2px solid #7c3aed; margin-top: 8px; padding-top: 12px; font-size: 18px; font-weight: 800; }
        .net-amount { color: #16a34a; }
        .footer { margin-top: 40px; text-align: center; color: #999; font-size: 11px; border-top: 1px solid #eee; padding-top: 16px; }
      </style>
    </head>
    <body>
      <div class="header">
        <div>
          <div class="logo">OLINK DISPATCH</div>
          <div class="subtitle">Settlement Statement</div>
        </div>
        <div style="text-align: right;">
          <div class="subtitle">Generated ${new Date().toLocaleDateString()}</div>
        </div>
      </div>

      <div class="info-row"><span class="info-label">Driver</span><span class="info-value">${driverName}</span></div>
      <div class="info-row"><span class="info-label">Period</span><span class="info-value">${dateRange}</span></div>
      <div class="info-row"><span class="info-label">Total Loads</span><span class="info-value">${loads.length}</span></div>
      <div class="info-row"><span class="info-label">Total Miles</span><span class="info-value">${totalMiles.toLocaleString()}</span></div>

      <table>
        <thead>
          <tr>
            <th>Load #</th>
            <th>Route</th>
            <th>Miles</th>
            <th>Commodity</th>
            <th class="amount">Rate</th>
          </tr>
        </thead>
        <tbody>
          ${loads.map(l => `
            <tr>
              <td>${l.load_number || '--'}</td>
              <td>${(l.pickup_location || '?').split(',')[0]} → ${(l.delivery_location || '?').split(',')[0]}</td>
              <td>${l.miles || '--'}</td>
              <td>${l.commodity || '--'}</td>
              <td class="amount">$${(l.rate || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>

      <div class="totals">
        <div class="total-row"><span class="total-label">Gross Earnings</span><span>$${grossEarnings.toFixed(2)}</span></div>
        <div class="total-row"><span class="total-label deduction">Dispatch Fee (${(dispatchFeeRate * 100).toFixed(0)}%)</span><span class="deduction">-$${dispatchFee.toFixed(2)}</span></div>
        <div class="total-row"><span class="total-label deduction">Fuel Expenses</span><span class="deduction">-$${fuelTotal.toFixed(2)}</span></div>
        <div class="total-row net-row"><span>Net Pay</span><span class="net-amount">$${netEarnings.toFixed(2)}</span></div>
      </div>

      <div class="footer">
        Olink Technologies PLC · olinkgo.us<br/>
        This is a system-generated document. For disputes, contact your dispatcher.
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
