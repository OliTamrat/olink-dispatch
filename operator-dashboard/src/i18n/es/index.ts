/**
 * Spanish dictionary: English text → Spanish. One JSON file per area so
 * parallel edits don't collide. Keys must match the English passed to t()
 * exactly; scripts/check-i18n.mjs enforces it in CI.
 *
 * Glossary (keep these consistent): load = carga · driver = conductor ·
 * broker = bróker · dispatch = despacho · settlement = liquidación ·
 * payroll = nómina · approval = aprobación · rate confirmation = confirmación
 * de tarifa · check call = llamada de seguimiento · pickup = recogida ·
 * delivery = entrega · truck = camión · trailer = remolque · lane = ruta ·
 * rate = tarifa · deduction = deducción · fuel = combustible · inbox = bandeja
 * de entrada · pay stub = talón de pago. Use "tú", short and plain.
 */
import common from './common.json'
import dispatch from './dispatch.json'
import loads from './loads.json'
import fleet from './fleet.json'
import payroll from './payroll.json'
import settings from './settings.json'
import tools from './tools.json'
import auth from './auth.json'
import redesign from './redesign.json'
import listkit from './listkit.json'
import sweepHome from './sweep-home.json'
import sweepQueue from './sweep-queue.json'
import sweepFleet from './sweep-fleet.json'
import sweepMoney from './sweep-money.json'
import sweepTools from './sweep-tools.json'
import sweepSettings from './sweep-settings.json'
import fleetManage from './fleet-manage.json'
import loadManage from './load-manage.json'
import invoices from './invoices.json'
import brokers from './brokers.json'
import ownerTools from './owner-tools.json'
import rateCons from './rate-cons.json'
import fraud from './fraud.json'
import fasterPay from './faster-pay.json'
import mailbox from './mailbox.json'
import payTypes from './pay-types.json'
import quickbooks from './quickbooks.json'
import loadboards from './loadboards.json'
import legal from './legal.json'
import invoiceDetails from './invoice-details.json'
import branding from './branding.json'

const es: Record<string, string> = {
  ...common, ...dispatch, ...loads, ...fleet, ...payroll, ...settings, ...tools, ...auth, ...redesign, ...listkit,
  ...sweepHome, ...sweepQueue, ...sweepFleet, ...sweepMoney, ...sweepTools, ...sweepSettings, ...fleetManage, ...loadManage, ...invoices, ...brokers, ...ownerTools, ...rateCons, ...fraud, ...fasterPay, ...mailbox, ...payTypes, ...quickbooks, ...loadboards, ...legal, ...invoiceDetails, ...branding,
}

export default es
