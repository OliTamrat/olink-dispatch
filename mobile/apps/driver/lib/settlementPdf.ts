/**
 * Settlement PDFs in the driver app. The design is the shared Lyft-style pay
 * statement (lib/payStatement.ts — the same file the web dashboard and the
 * dispatch app use), rendered with expo-print and handed to the share sheet.
 */
import * as Print from 'expo-print'
import * as Sharing from 'expo-sharing'
import { getCarrierInfo, getDriverProfile, type DriverLoad, type Settlement } from './api'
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
 * An estimate from delivered loads, for weeks the office hasn't settled yet.
 * Printed as a draft so it is never mistaken for the official settlement.
 */
export async function generateSettlementPdf(
  driverName: string,
  loads: DriverLoad[],
  fuelTotal: number,
  dispatchFeeRate: number,
) {
  const carrier = await company()
  const profile = await getDriverProfile()
  const dates = loads
    .map(l => (l.delivery_time || l.pickup_time || '').slice(0, 10))
    .filter(Boolean)
    .sort()
  const today = new Date().toISOString().slice(0, 10)
  const gross = loads.reduce((sum, l) => sum + (l.rate || 0), 0)
  const fee = Math.round(gross * dispatchFeeRate * 100) / 100
  const deductions = [
    { label: `Dispatch fee (${Math.round(dispatchFeeRate * 100)}%)`, amount: fee },
    { label: 'Fuel', amount: Math.round(fuelTotal * 100) / 100 },
  ]
  const input: SettlementForStatement = {
    id: `EST${Date.now().toString(36)}`,
    period_start: dates[0] || today,
    period_end: dates[dates.length - 1] || today,
    loads: loads.map(l => ({
      route: `${l.pickup_location || '?'} → ${l.delivery_location || '?'}`,
      pickDate: l.pickup_time,
      delDate: l.delivery_time,
      amount: l.rate || 0,
    })),
    deductions,
    gross_pay: gross,
    net_pay: gross - fee - fuelTotal,
    status: 'draft',
    notes: `Estimate from your delivered loads. Your official settlement comes from ${carrier.name}.`,
    truck_unit: profile?.truck_unit ?? null,
    driver_name: driverName,
    driver_phone: profile?.phone ?? null,
    tax_id_masked: profile?.tax_id_masked ?? null,
  }
  await share(driverSettlementStatement(input, carrier), `Pay estimate - ${driverName}`)
}
