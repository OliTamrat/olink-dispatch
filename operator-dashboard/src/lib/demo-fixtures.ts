// Demo data for landing-page screenshots only. Lives on the shots/ branch, never on main.
const now = Date.now()
const ago = (min: number) => new Date(now - min * 60000).toISOString()
const day = (d: number) => new Date(now + d * 86400000).toISOString()
const dstr = (d: number) => new Date(now + d * 86400000).toISOString().slice(0, 10)

const drivers = [
  { id: 'd1', full_name: 'Jordan Hale',    phone: '+1 (410) 555-0141', status: 'on_load',   lat: 35.23, lng: -80.84, load_status: 'in_transit', last_ping: ago(2),  gps_source: 'pwa', preferred_language: 'en', commission_rate: 12 },
  { id: 'd2', full_name: 'Maria Delgado',  phone: '+1 (404) 555-0186', status: 'on_load',   lat: 33.75, lng: -84.39, load_status: 'at_pickup',  last_ping: ago(4),  gps_source: 'pwa', preferred_language: 'es', commission_rate: 12 },
  { id: 'd3', full_name: 'Andre Wallace',  phone: '+1 (615) 555-0123', status: 'available', lat: 36.16, lng: -86.78, load_status: null,         last_ping: ago(11), gps_source: 'pwa', preferred_language: 'en', commission_rate: 10 },
  { id: 'd4', full_name: 'Luis Romero',    phone: '+1 (803) 555-0177', status: 'on_load',   lat: 34.0,  lng: -81.03, load_status: 'loaded',     last_ping: ago(6),  gps_source: 'pwa', preferred_language: 'es', commission_rate: 12 },
  { id: 'd5', full_name: 'Keisha Morgan',  phone: '+1 (757) 555-0159', status: 'on_load',   lat: 37.54, lng: -77.43, load_status: 'at_delivery',last_ping: ago(3),  gps_source: 'pwa', preferred_language: 'en', commission_rate: 11 },
  { id: 'd6', full_name: 'Sam Okafor',     phone: '+1 (912) 555-0102', status: 'available', lat: 32.08, lng: -81.09, load_status: null,         last_ping: ago(25), gps_source: 'sms', preferred_language: 'en', commission_rate: 12 },
].map(d => ({ email: null, eld_provider: null, eld_driver_id: null, cdl_number: null, cdl_state: null, cdl_expiry: null, tax_id_type: null, tax_id_last4: null, ...d }))

const trucks = [
  ['t1', '101', 2022, 'Freightliner', 'Cascadia', 'Jordan Hale', 'd1'],
  ['t2', '102', 2021, 'Volvo', 'VNL 760', 'Maria Delgado', 'd2'],
  ['t3', '103', 2023, 'Kenworth', 'T680', 'Andre Wallace', 'd3'],
  ['t4', '104', 2020, 'Peterbilt', '579', 'Luis Romero', 'd4'],
  ['t5', '105', 2022, 'Freightliner', 'Cascadia', 'Keisha Morgan', 'd5'],
  ['t6', '106', 2019, 'International', 'LT625', 'Sam Okafor', 'd6'],
].map(([id, unit, year, make, model, dn, di]) => ({ id, unit_number: unit, year, make, model, vin: null, plate: null, plate_state: null, trailer_tag: null, trailer_type: 'Dry van', gross_weight_lbs: 80000, eld_provider: null, current_driver_name: dn, current_driver_id: di }))

const L = (id: string, num: string, status: string, broker: string, from: string, to: string, pu: number, del: number, rate: number, miles: number, commodity: string, eq: string, dn: string | null, di: string | null) => ({
  id, load_number: num, status, broker_name: broker, broker_email: null, pickup_location: from, pickup_time: day(pu), delivery_location: to, delivery_time: day(del), rate, commodity, weight_lbs: 38000, equipment_type: eq, miles, pickup_number: null, delivery_number: null, temperature_f: eq === 'Reefer' ? 34 : null, driver_name: dn, driver_id: di, driver_instructions: null, special_requirements: null, created_at: ago(60 * 30), updated_at: ago(30),
})
const loads = [
  L('l1', 'ODF-24187', 'in_transit', 'Summit Logistics',   'Atlanta, GA',      'Charlotte, NC',   -0.3, 0.2, 1180, 245, 'Paper goods',     'Dry van', 'Jordan Hale',   'd1'),
  L('l2', 'ODF-24191', 'at_pickup',  'Blue Ridge Brokerage','Atlanta, GA',     'Nashville, TN',   0, 0.5, 1050, 250, 'Beverages',       'Dry van', 'Maria Delgado', 'd2'),
  L('l3', 'ODF-24188', 'loaded',     'Coastal Freight Co.', 'Columbia, SC',    'Jacksonville, FL',-0.1, 0.4, 960, 290, 'Building supply', 'Dry van', 'Luis Romero',   'd4'),
  L('l4', 'ODF-24183', 'at_delivery','Harbor Point Logistics','Baltimore, MD', 'Richmond, VA',   -0.6, 0, 720, 152, 'Retail goods',    'Dry van', 'Keisha Morgan', 'd5'),
  L('l5', 'ODF-24195', 'booked',     'Summit Logistics',    'Nashville, TN',   'Louisville, KY', 1, 1.4, 850, 175, 'Auto parts',      'Dry van', null, null),
  L('l6', 'ODF-24196', 'offered',    'Peachtree Freight',   'Savannah, GA',    'Birmingham, AL', 1, 1.6, 1420, 390, 'Produce',         'Reefer', null, null),
  L('l7', 'ODF-24179', 'delivered',  'Blue Ridge Brokerage','Charlotte, NC',   'Atlanta, GA',    -3, -2.6, 1100, 245, 'Paper goods',     'Dry van', 'Jordan Hale',   'd1'),
  L('l8', 'ODF-24176', 'delivered',  'Coastal Freight Co.', 'Jacksonville, FL','Columbia, SC',   -4, -3.5, 940, 290, 'Flooring',        'Dry van', 'Luis Romero',   'd4'),
  L('l9', 'ODF-24172', 'delivered',  'Harbor Point Logistics','Richmond, VA',  'Baltimore, MD',  -5, -4.6, 700, 152, 'Retail goods',    'Dry van', 'Keisha Morgan', 'd5'),
]

const inbox = [
  ['th1', 'loads@peachtree-freight.example',   'Reefer load SAV to BHM tomorrow, $1,420', 'awaiting_approval', 'load_offer', 0.96, 6],
  ['th2', 'ops@summit-logistics.example',      'Check call: ODF-24187 ETA into Charlotte', 'auto_replied', 'check_call', 0.98, 14],
  ['th3', 'carriers@blueridge-brokerage.example','Need your W-9 and insurance certificate', 'awaiting_approval', 'document_request', 0.94, 32],
  ['th4', 'tracking@coastal-freight.example',  'Where is ODF-24188? Customer asking', 'auto_replied', 'check_call', 0.97, 48],
  ['th5', 'dispatch@harborpoint.example',      'Rate con attached: ODF-24183 BAL to RIC', 'auto_replied', 'rate_confirmation', 0.95, 95],
  ['th6', 'capacity@summit-logistics.example', 'Do you run Nashville to Louisville?', 'auto_replied', 'info_request', 0.93, 130],
  ['th7', 'loads@midsouth-brokers.example',    'Dry van ATL to MEM, can you do $1,350?', 'awaiting_approval', 'load_offer', 0.91, 180],
  ['th8', 'newsletter@freight-news.example',   'This week in freight', 'ignored', 'other', 0.99, 240],
].map(([id, from, subject, status, intent, conf, m]) => ({ id, broker_email: from, subject, status, intent, confidence: conf, created_at: ago(m as number) }))

const approvals = [
  { id: 'a1', thread_id: 'th1', broker_email: 'loads@peachtree-freight.example', subject: 'Reefer load SAV to BHM tomorrow, $1,420', intent: 'load_offer',
    action_summary: 'Accept load offer at the posted rate ($1,420)',
    draft_reply: "Hi,\n\nThanks for the Savannah to Birmingham reefer. We have a truck open in Savannah tomorrow morning and can cover it at $1,420 all-in as posted.\n\nPlease send the rate confirmation and we'll dispatch.\n\nThanks,\nOlink Demo Freight",
    context: { intent: 'load_offer', body_preview: 'Reefer, 38,000 lbs produce, pick up Savannah GA 8 AM, deliver Birmingham AL next day. Paying $1,420.', load_data: { origin_city: 'Savannah, GA', destination_city: 'Birmingham, AL', pickup_date: dstr(1), delivery_date: dstr(2), rate_usd: 1420, rate_per_mile: 3.64, miles: 390, commodity: 'Produce', trailer_type: 'Reefer' }, lane_history: { load_count: 4, avg_rate: 1385, min_rate: 1300, max_rate: 1450 }, available_drivers: [{ id: 'd6', name: 'Sam Okafor', phone: '+1 (912) 555-0102' }] },
    created_at: ago(6) },
  { id: 'a2', thread_id: 'th3', broker_email: 'carriers@blueridge-brokerage.example', subject: 'Need your W-9 and insurance certificate', intent: 'document_request',
    action_summary: 'Send W-9 and certificate of insurance (sensitive: needs your OK)',
    draft_reply: "Hi,\n\nAttached are our W-9 and current certificate of insurance.\n\nThanks,\nOlink Demo Freight",
    context: { intent: 'document_request', body_preview: 'Please send your W-9 and COI so we can set you up.' }, created_at: ago(32) },
  { id: 'a3', thread_id: 'th7', broker_email: 'loads@midsouth-brokers.example', subject: 'Dry van ATL to MEM, can you do $1,350?', intent: 'load_offer',
    action_summary: 'Counter at $1,520 (lane average $1,560)',
    draft_reply: "Hi,\n\nThanks for thinking of us on Atlanta to Memphis. We can cover it at $1,520 all-in.\n\nLet us know and we'll send a truck.\n\nThanks,\nOlink Demo Freight",
    context: { intent: 'load_offer', body_preview: 'Dry van, 42,000 lbs, ATL to MEM, pick up Monday. $1,350.', load_data: { origin_city: 'Atlanta, GA', destination_city: 'Memphis, TN', pickup_date: dstr(3), delivery_date: dstr(4), rate_usd: 1350, rate_per_mile: 3.43, miles: 394, commodity: 'Consumer goods', trailer_type: 'Dry van' }, lane_history: { load_count: 6, avg_rate: 1560, min_rate: 1480, max_rate: 1650 }, counter_rate: 1520, available_drivers: [{ id: 'd3', name: 'Andre Wallace', phone: '+1 (615) 555-0123' }] },
    created_at: ago(180) },
]

const activity = [
  ['ai', 'auto_reply', 'Answered a check call', 'ODF-24187, ETA Charlotte 4:10 PM', 'Olink', 14],
  ['approval', 'queued', 'Draft waiting for you', 'Peachtree Freight, SAV to BHM $1,420', 'Olink', 6],
  ['driver', 'status', 'Maria Delgado arrived at pickup', 'ODF-24191, Atlanta GA', 'Maria Delgado', 21],
  ['load', 'status', 'Keisha Morgan at delivery', 'ODF-24183, Richmond VA', 'Keisha Morgan', 27],
  ['ai', 'auto_reply', 'Answered a check call', 'ODF-24188 for Coastal Freight', 'Olink', 48],
  ['rate', 'counter', 'Counter drafted at $1,520', 'Midsouth Brokers, ATL to MEM', 'Olink', 180],
  ['load', 'created', 'Rate con read and load created', 'ODF-24183 from Harbor Point', 'Olink', 95],
  ['email', 'filtered', 'Skipped a newsletter', 'Not a load email, no AI used', 'Olink', 240],
].map(([kind, action, label, detail, actor, m], i) => ({ id: i + 1, kind, action, label, detail, actor, entity_type: null, entity_id: null, created_at: ago(m as number) }))

const settlements = [
  { id: 's1', driver_id: 'd1', driver_name: 'Jordan Hale', status: 'draft', gross: 3460, net: 2716 },
  { id: 's2', driver_id: 'd4', driver_name: 'Luis Romero', status: 'finalized', gross: 2840, net: 2203 },
  { id: 's3', driver_id: 'd5', driver_name: 'Keisha Morgan', status: 'paid', gross: 2120, net: 1690 },
  { id: 's4', driver_id: 'd2', driver_name: 'Maria Delgado', status: 'paid', gross: 3010, net: 2392 },
].map(s => ({ id: s.id, carrier_id: 'c1', driver_id: s.driver_id, driver_name: s.driver_name, driver_phone: null, driver_tax_id_masked: null, truck_unit: null, carrier_name: 'Olink Demo Freight', period_start: dstr(-7), period_end: dstr(-1), loads: [
  { id: 'sl1', route: 'Charlotte, NC → Atlanta, GA', pickDate: dstr(-3), delDate: dstr(-3), amount: 1100 },
  { id: 'sl2', route: 'Atlanta, GA → Charlotte, NC', pickDate: dstr(-5), delDate: dstr(-5), amount: 1180 },
], deductions: [{ id: 'sd1', label: 'Fuel card', amount: 412 }, { id: 'sd2', label: 'Insurance', amount: 125 }], gross_pay: s.gross, net_pay: s.net, status: s.status, notes: null, created_at: ago(600), updated_at: ago(300) }))

const stats = { threads: { total: 8, auto_replied: 4, pending: 3 }, approvals: { pending: 3 }, drivers: { total: 6, available: 2, on_load: 4, with_gps: 6 }, trucks: { total: 6 }, loads: { active: 6, delivered: 3, revenue: 8920 } }

export const NOFIX = Symbol('nofix')
export function demoFixture(path: string, opts: RequestInit): unknown {
  const p = path.split('?')[0]
  const m = (opts.method || 'GET').toUpperCase()
  if (m !== 'GET') return { ok: true, status: 'ok', draft_reply: '' }
  if (p === '/auth/me') return { user_id: 'u1', email: 'owner@demo.example', full_name: 'Dana Brooks', phone: null, carrier_name: 'Olink Demo Freight', role: 'owner' }
  if (p === '/operator/inbox') return inbox
  if (p.startsWith('/operator/inbox/')) { const t = inbox.find(x => x.id === p.split('/').pop()) || inbox[0]; const a = approvals.find(x => x.thread_id === t.id); return { ...t, messages: [{ id: 'm1', direction: 'inbound', from_addr: t.broker_email, body_text: a?.context?.body_preview || 'Hi, can you send an update on this load? Customer is asking for an ETA.\n\nThanks', sent_at: t.created_at }], draft_reply: a?.draft_reply || null, action_summary: a?.action_summary || null } }
  if (p === '/operator/approvals') return approvals
  if (p === '/operator/drivers') return drivers
  if (p.endsWith('/fuel-card-charges')) return { driver_id: 'd1', total: 412, total_gallons: 108.4, count: 3, entries: [{ id: 1, date: dstr(-6), gallons: 38.2, amount: 145.1, station: 'Pilot, Commerce GA' }, { id: 2, date: dstr(-4), gallons: 35.0, amount: 133.7, station: "Love's, Gaffney SC" }, { id: 3, date: dstr(-2), gallons: 35.2, amount: 133.2, station: 'Pilot, Lavonia GA' }] }
  if (p === '/operator/activity') return activity
  if (p === '/operator/loads') return loads
  if (p === '/operator/trucks') return trucks
  if (p === '/operator/stats') return stats
  if (p === '/operator/settlements') return settlements
  if (p === '/operator/carrier') return { id: 'c1', name: 'Olink Demo Freight', mc_number: 'MC-000000', dot_number: '0000000', contact_email: null, contact_phone: null, email_address: null, address: null, email_provider: 'gmail', gmail_connected: true, subscription_tier: 'growth' }
  if (p === '/operator/subscription') return { tier: 'growth', status: 'active', interval: 'monthly', current_period_end: day(20), days_remaining: 20, enforced: false, needs_renewal: false, plan: null, billing_enabled: false }
  if (p === '/billing/plans') return { plans: [], billing_enabled: false }
  if (typeof console !== 'undefined') console.warn('[demo] no fixture for', p)
  return []
}
