'use client'

import { useEffect, useState } from 'react'
import Modal from '@/components/Modal'
import { btn } from '@/components/ui'
import { Field, FormError, Select, Text, day, inputCls, numOrNull, orNull } from '@/components/FleetForms'
import { cn } from '@/lib/utils'
import { t } from '@/lib/i18n'
import {
  api,
  type ApiTrailer, type ApiTruck, type CostRepeats, type RenewalItem, type RenewalState,
  type ServiceInput, type ServiceKind, type ServiceRecord, type StaffRole, type TruckCost,
  type TruckCostCategory, type TruckCostInput,
} from '@/lib/api'

/**
 * Owner tools: labels and the add/edit forms for truck costs and the service
 * log. As with the fleet forms, the server judges every field (amounts, dates
 * in order, one truck or trailer per service) and these forms show its
 * sentence when it says no.
 */

/** Roles the server lets see profit and add truck costs. */
export const MONEY_VIEWERS: StaffRole[] = ['owner', 'accountant']
/** Roles the server lets add to the service log and set the insurance date. */
export const UPKEEP_EDITORS: StaffRole[] = ['owner', 'dispatcher', 'driver_manager', 'accountant']

export const COST_CATEGORIES: Exclude<TruckCostCategory, 'maintenance'>[] = [
  'truck_payment', 'insurance', 'repair', 'tires', 'tolls', 'permits', 'parking', 'registration', 'other',
]

export function categoryLabel(c: TruckCostCategory | string): string {
  switch (c) {
    case 'truck_payment': return t('Truck payment')
    case 'insurance': return t('Insurance')
    case 'repair': return t('Repair')
    case 'tires': return t('Tires')
    case 'tolls': return t('Tolls')
    case 'permits': return t('Permits')
    case 'parking': return t('Parking')
    case 'registration': return t('Registration')
    case 'maintenance': return t('Service log')
    default: return t('Other')
  }
}

export function repeatsLabel(r: CostRepeats): string {
  switch (r) {
    case 'weekly': return t('Every week')
    case 'monthly': return t('Every month')
    default: return t('One time')
  }
}

export const SERVICES: ServiceKind[] = ['oil_change', 'pm_service', 'tires', 'brakes', 'inspection', 'repair', 'other']

export function serviceLabel(s: ServiceKind | string | null | undefined): string {
  switch (s) {
    case 'oil_change': return t('Oil change')
    case 'pm_service': return t('PM service')
    case 'tires': return t('Tires')
    case 'brakes': return t('Brakes')
    case 'inspection': return t('Inspection')
    case 'repair': return t('Repair')
    default: return t('Other')
  }
}

/** What a renewal is, in words: "CDL", "Registration", "Oil change". */
export function renewalWhat(r: RenewalItem): string {
  switch (r.kind) {
    case 'cdl': return t('CDL')
    case 'medical_card': return t('Medical card')
    case 'registration_truck':
    case 'registration_trailer': return t('Registration')
    case 'inspection_truck':
    case 'inspection_trailer': return t('Annual inspection')
    case 'insurance': return t('Insurance')
    case 'maintenance': return serviceLabel(r.service)
    default: return t('Renewal')
  }
}

export function renewalWhen(r: RenewalItem): string {
  const d = r.days_left
  if (d == null) return t('No date on file')
  if (d < -1) return t('{n} days overdue', { n: -d })
  if (d === -1) return t('1 day overdue')
  if (d === 0) return t('Due today')
  if (d === 1) return t('Due tomorrow')
  return t('Due in {n} days', { n: d })
}

export const STATE_LABEL: Record<RenewalState, string> = {
  overdue: 'Overdue', soon: 'Next 30 days', missing: 'No date on file', later: 'Later',
}

/** Where a renewal is fixed: the driver, the truck or trailer, or here. */
export function renewalHref(r: RenewalItem): string | null {
  if (r.subject_type === 'driver') return `/drivers?open=${r.subject_id}`
  if (r.kind === 'maintenance') return null
  if (r.subject_type === 'truck' || r.subject_type === 'trailer') return '/equipment'
  return null
}

// --------------------------------------------------------------------------- //
// Truck cost                                                                   //
// --------------------------------------------------------------------------- //

type CostDraft = {
  category: string; label: string; amount: string; repeats: CostRepeats
  starts_on: string; ends_on: string; truck_id: string; vendor: string; notes: string
}

const today = () => new Date().toLocaleDateString('en-CA')

function costDraft(c?: TruckCost | null): CostDraft {
  return {
    category: c?.category ?? 'truck_payment',
    label: c?.label ?? '',
    amount: c ? String(c.amount) : '',
    repeats: c?.repeats ?? 'once',
    starts_on: day(c?.starts_on) || today(),
    ends_on: day(c?.ends_on),
    truck_id: c?.truck_id ?? '',
    vendor: c?.vendor ?? '',
    notes: c?.notes ?? '',
  }
}

export function TruckCostFormModal({ open, onClose, cost, trucks, onSaved }: {
  open: boolean
  onClose: () => void
  cost?: TruckCost | null
  trucks: ApiTruck[]
  onSaved: (c: TruckCost) => void
}) {
  const editing = !!cost
  const [f, setF] = useState<CostDraft>(() => costDraft(cost))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { if (open) { setF(costDraft(cost)); setError(null) } }, [open, cost])
  const set = <K extends keyof CostDraft>(k: K) => (v: string) => setF(prev => ({ ...prev, [k]: v }))
  const forLoad = !!cost?.load_id

  async function save() {
    const amount = Number(f.amount.replace(/[$,\s]/g, ''))
    if (!f.amount.trim() || !Number.isFinite(amount) || amount <= 0) { setError(t('Enter what it costs, more than $0.')); return }
    if (!f.starts_on) { setError(t('Pick the date it was paid or starts.')); return }
    if (f.repeats !== 'once' && f.ends_on && f.ends_on < f.starts_on) { setError(t('The end date can’t be before the start.')); return }
    const body: TruckCostInput = {
      category: f.category as TruckCostCategory,
      label: orNull(f.label),
      amount,
      repeats: f.repeats,
      starts_on: f.starts_on,
      ends_on: f.repeats === 'once' ? null : orNull(f.ends_on),
      truck_id: orNull(f.truck_id),
      vendor: orNull(f.vendor),
      notes: orNull(f.notes),
    }
    setBusy(true); setError(null)
    try {
      if (editing && cost) {
        const before = costDraft(cost)
        const patch: Partial<TruckCostInput> = {}
        for (const k of Object.keys(before) as (keyof CostDraft)[]) {
          if (before[k] !== f[k]) (patch as Record<string, unknown>)[k] = body[k as keyof TruckCostInput]
        }
        if ('repeats' in patch && f.repeats === 'once') patch.ends_on = null
        onSaved(Object.keys(patch).length ? await api.editTruckCost(cost.id, patch) : cost)
      } else {
        onSaved(await api.createTruckCost(body))
      }
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  const active = trucks.filter(x => !x.archived_at || x.id === f.truck_id)

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? t('Edit cost') : t('Add a cost')}
      subtitle={forLoad ? t('Tagged to load {n}', { n: cost?.load_number ?? '' }) : t('Truck payments, insurance, repairs and the rest. Fuel on fleet cards is already counted.')}
      width="max-w-xl"
      footer={<>
        <button type="button" onClick={onClose} className={btn.secondary}>{t('Cancel')}</button>
        <button type="button" onClick={save} disabled={busy} className={btn.primary}>
          {busy ? t('Saving…') : editing ? t('Save changes') : t('Add cost')}
        </button>
      </>}
    >
      <form className="px-6 py-5 space-y-4 overflow-y-auto" onSubmit={e => { e.preventDefault(); save() }}>
        <FormError text={error} />
        <div className="grid grid-cols-2 gap-4">
          <Field label={t('What it is')}>
            <Select value={f.category} onChange={set('category')} ariaLabel={t('What it is')}>
              {COST_CATEGORIES.map(c => <option key={c} value={c}>{categoryLabel(c)}</option>)}
            </Select>
          </Field>
          <Field label={t('Amount')}>
            <Text value={f.amount} onChange={set('amount')} inputMode="decimal" placeholder="0.00" autoComplete="off" />
          </Field>
          <Field label={t('How often')}>
            <Select value={f.repeats} onChange={set('repeats')} ariaLabel={t('How often')}>
              <option value="once">{repeatsLabel('once')}</option>
              {!forLoad && <option value="weekly">{repeatsLabel('weekly')}</option>}
              {!forLoad && <option value="monthly">{repeatsLabel('monthly')}</option>}
            </Select>
          </Field>
          <Field label={t('Truck')}>
            <Select value={f.truck_id} onChange={set('truck_id')} ariaLabel={t('Truck')}>
              <option value="">{t('Whole fleet')}</option>
              {active.map(x => <option key={x.id} value={x.id}>{x.unit_number}</option>)}
            </Select>
          </Field>
          <Field label={f.repeats === 'once' ? t('Date paid') : t('Starts')}>
            <Text value={f.starts_on} onChange={set('starts_on')} type="date" />
          </Field>
          {f.repeats !== 'once' && (
            <Field label={t('Ends')} hint={t('Leave empty if it keeps going.')}>
              <Text value={f.ends_on} onChange={set('ends_on')} type="date" />
            </Field>
          )}
          <Field label={t('Description')} className="col-span-2">
            <Text value={f.label} onChange={set('label')} placeholder={t('For example, steer tires')} />
          </Field>
          <Field label={t('Paid to')} className="col-span-2">
            <Text value={f.vendor} onChange={set('vendor')} autoComplete="off" />
          </Field>
        </div>
        <Field label={t('Notes')} hint={t('Only your office sees these.')}>
          <textarea value={f.notes} onChange={e => set('notes')(e.target.value)} rows={2} className={cn(inputCls, 'h-auto py-2 resize-y')} />
        </Field>
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  )
}

// --------------------------------------------------------------------------- //
// Service log                                                                  //
// --------------------------------------------------------------------------- //

type ServiceDraft = {
  service: string; label: string; unit: string; performed_on: string; odometer_miles: string
  cost: string; vendor: string; notes: string; next_due_on: string; next_due_miles: string
}

function serviceDraft(r?: ServiceRecord | null, unit?: string): ServiceDraft {
  return {
    service: r?.service ?? 'oil_change',
    label: r?.label ?? '',
    unit: r ? (r.truck_id ? 'truck:' + r.truck_id : 'trailer:' + r.trailer_id) : (unit ?? ''),
    performed_on: day(r?.performed_on) || today(),
    odometer_miles: r?.odometer_miles != null ? String(r.odometer_miles) : '',
    cost: r?.cost != null ? String(r.cost) : '',
    vendor: r?.vendor ?? '',
    notes: r?.notes ?? '',
    next_due_on: day(r?.next_due_on),
    next_due_miles: r?.next_due_miles != null ? String(r.next_due_miles) : '',
  }
}

const digits = (v: string) => numOrNull(v.replace(/[,\s]/g, ''))

export function ServiceFormModal({ open, onClose, record, unit, trucks, trailers, onSaved }: {
  open: boolean
  onClose: () => void
  record?: ServiceRecord | null
  /** 'truck:<id>' or 'trailer:<id>' to start a new record on that unit. */
  unit?: string
  trucks: ApiTruck[]
  trailers: ApiTrailer[]
  onSaved: (r: ServiceRecord) => void
}) {
  const editing = !!record
  const [f, setF] = useState<ServiceDraft>(() => serviceDraft(record, unit))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { if (open) { setF(serviceDraft(record, unit)); setError(null) } }, [open, record, unit])
  const set = <K extends keyof ServiceDraft>(k: K) => (v: string) => setF(prev => ({ ...prev, [k]: v }))

  async function save() {
    if (!f.unit) { setError(t('Pick the truck or trailer.')); return }
    if (!f.performed_on) { setError(t('Pick the date it was done.')); return }
    if (f.next_due_on && f.next_due_on < f.performed_on) { setError(t('The next service can’t be before this one.')); return }
    const cost = f.cost.trim() ? Number(f.cost.replace(/[$,\s]/g, '')) : null
    if (cost != null && (!Number.isFinite(cost) || cost < 0)) { setError(t('Enter the cost as a number.')); return }
    const [kind, id] = f.unit.split(':')
    const body: ServiceInput = {
      service: f.service as ServiceKind,
      label: orNull(f.label),
      truck_id: kind === 'truck' ? id : null,
      trailer_id: kind === 'trailer' ? id : null,
      performed_on: f.performed_on,
      odometer_miles: digits(f.odometer_miles),
      cost,
      vendor: orNull(f.vendor),
      notes: orNull(f.notes),
      next_due_on: orNull(f.next_due_on),
      next_due_miles: digits(f.next_due_miles),
    }
    setBusy(true); setError(null)
    try {
      if (editing && record) {
        const before = serviceDraft(record)
        const patch: Partial<ServiceInput> = {}
        for (const k of Object.keys(before) as (keyof ServiceDraft)[]) {
          if (before[k] === f[k]) continue
          if (k === 'unit') { patch.truck_id = body.truck_id; patch.trailer_id = body.trailer_id }
          else (patch as Record<string, unknown>)[k] = body[k as keyof ServiceInput]
        }
        onSaved(Object.keys(patch).length ? await api.editService(record.id, patch) : record)
      } else {
        onSaved(await api.createService(body))
      }
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  const unitId = f.unit.split(':')[1]
  const liveTrucks = trucks.filter(x => !x.archived_at || x.id === unitId)
  const liveTrailers = trailers.filter(x => !x.archived_at || x.id === unitId)

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? t('Edit service') : t('Log a service')}
      subtitle={t('Add the next due date and it shows on Renewals with a reminder.')}
      width="max-w-xl"
      footer={<>
        <button type="button" onClick={onClose} className={btn.secondary}>{t('Cancel')}</button>
        <button type="button" onClick={save} disabled={busy} className={btn.primary}>
          {busy ? t('Saving…') : editing ? t('Save changes') : t('Log service')}
        </button>
      </>}
    >
      <form className="px-6 py-5 space-y-4 overflow-y-auto" onSubmit={e => { e.preventDefault(); save() }}>
        <FormError text={error} />
        <div className="grid grid-cols-2 gap-4">
          <Field label={t('Service')}>
            <Select value={f.service} onChange={set('service')} ariaLabel={t('Service')}>
              {SERVICES.map(s => <option key={s} value={s}>{serviceLabel(s)}</option>)}
            </Select>
          </Field>
          <Field label={t('Truck or trailer')}>
            <Select value={f.unit} onChange={set('unit')} ariaLabel={t('Truck or trailer')}>
              <option value="">—</option>
              {liveTrucks.length > 0 && (
                <optgroup label={t('Trucks')}>
                  {liveTrucks.map(x => <option key={x.id} value={'truck:' + x.id}>{x.unit_number}</option>)}
                </optgroup>
              )}
              {liveTrailers.length > 0 && (
                <optgroup label={t('Trailers')}>
                  {liveTrailers.map(x => <option key={x.id} value={'trailer:' + x.id}>{x.unit_number}</option>)}
                </optgroup>
              )}
            </Select>
          </Field>
          <Field label={t('Date done')}>
            <Text value={f.performed_on} onChange={set('performed_on')} type="date" />
          </Field>
          <Field label={t('Odometer')}>
            <Text value={f.odometer_miles} onChange={set('odometer_miles')} inputMode="numeric" placeholder={t('miles')} />
          </Field>
          <Field label={t('Cost')}>
            <Text value={f.cost} onChange={set('cost')} inputMode="decimal" placeholder="0.00" />
          </Field>
          <Field label={t('Shop')}>
            <Text value={f.vendor} onChange={set('vendor')} autoComplete="off" />
          </Field>
          <Field label={t('Next due')}>
            <Text value={f.next_due_on} onChange={set('next_due_on')} type="date" />
          </Field>
          <Field label={t('Next due at')}>
            <Text value={f.next_due_miles} onChange={set('next_due_miles')} inputMode="numeric" placeholder={t('miles')} />
          </Field>
          <Field label={t('Description')} className="col-span-2">
            <Text value={f.label} onChange={set('label')} placeholder={t('For example, replaced front brake pads')} />
          </Field>
        </div>
        <Field label={t('Notes')} hint={t('Only your office sees these.')}>
          <textarea value={f.notes} onChange={e => set('notes')(e.target.value)} rows={2} className={cn(inputCls, 'h-auto py-2 resize-y')} />
        </Field>
        <p className="text-[13px] text-t-subtle">{t('A service with a cost counts toward that truck’s profit.')}</p>
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  )
}
