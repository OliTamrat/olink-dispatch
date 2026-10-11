/**
 * Settlement PDFs in the driver app. The design is the shared Lyft-style pay
 * statement (lib/payStatement.ts — the same file the web dashboard and the
 * dispatch app use), rendered with expo-print and handed to the share sheet.
 */
import * as Print from 'expo-print'
import * as Sharing from 'expo-sharing'
import { getCarrierInfo, getDriverProfile, type PaySummary, type Settlement } from './api'
import { driverSettlementStatement, type SettlementForStatement, type StatementCompany } from './payStatement'

async function company(): Promise<StatementCompany> {
  const c = await getCarrierInfo()
  return c ?? { name: 'Your carrier', address: null, phone: null, email: null, mc_number: null, dot_number: null }
}

async function share(html: string, title: string) {
  const { uri } = await Print.printToFileAsync({ html })
  await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: title })
}

/** The official settlement your carrier issued — what the office sees on its dashboard. */
export async function shareSettlementPdf(st: Settlement) {
  const [profile, carrier] = await Promise.all([getDriverProfile(), company()])
  const input: SettlementForStatement = {
    id: st.id,
    period_start: st.period_start,
    period_end: st.period_end,
    loads: st.loads ?? [],
    deductions: st.deductions ?? [],
    gross_pay: st.gross_pay,
    net_pay: st.net_pay,
    status: st.status,
    notes: st.notes,
    truck_unit: st.truck_unit ?? profile?.truck_unit ?? null,
    driver_name: profile?.full_name || 'Driver',
    driver_phone: profile?.phone ?? null,
    tax_id_masked: profile?.tax_id_masked ?? null,
  }
  await share(driverSettlementStatement(input, carrier), `Settlement ${st.period_start} – ${st.period_end}`)
}

/**
 * This week's estimate, from the API's pay summary (the same waterfall the
 * office settles with). Printed as a draft so it is never mistaken for the
 * official settlement.
 */
export async function shareEstimatePdf(summary: PaySummary) {
  const [carrier, profile] = await Promise.all([company(), getDriverProfile()])
  const w = summary.this_week
  const deductions = [
    w.dispatch_fee > 0 ? { label: `Dispatch fee (${w.dispatch_fee_rate}%)`, amount: w.dispatch_fee } : null,
    w.fuel > 0 ? { label: `Fuel — fleet card (${w.fuel_count})`, amount: w.fuel } : null,
    w.other_deductions > 0 ? { label: 'Recurring deductions', amount: w.other_deductions } : null,
  ].filter((d): d is { label: string; amount: number } => d !== null)
  const name = profile?.full_name || 'Driver'
  const input: SettlementForStatement = {
    id: `EST${Date.now().toString(36)}`,
    period_start: summary.week_start,
    period_end: summary.week_end,
    loads: summary.week_loads.map(l => ({
      route: `${l.pickup_location || '?'} → ${l.delivery_location || '?'}`,
      pickDate: l.pickup_time,
      delDate: l.delivery_time,
      amount: l.rate || 0,
    })),
    deductions,
    gross_pay: w.gross,
    net_pay: w.net,
    status: 'draft',
    notes: `Estimate for this week. Your official settlement comes from ${carrier.name}.`,
    truck_unit: profile?.truck_unit ?? null,
    driver_name: name,
    driver_phone: profile?.phone ?? null,
    tax_id_masked: profile?.tax_id_masked ?? null,
  }
  await share(driverSettlementStatement(input, carrier), `Pay estimate - ${name}`)
}
