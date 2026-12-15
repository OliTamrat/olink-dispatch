'use client'

import { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import Modal from '@/components/Modal'
import { btn } from '@/components/ui'
import { cn } from '@/lib/utils'
import { t } from '@/lib/i18n'
import {
  api,
  type ApiDriver, type ApiTruck, type ApiTrailer, type StaffRole,
  type DriverInput, type TruckInput, type TrailerInput, type EquipmentType,
  type PayType, fuelFromPay,
} from '@/lib/api'

/**
 * Add, edit and remove forms for drivers, trucks and trailers.
 *
 * The server is the judge of every field (phone format, VIN, unique unit
 * numbers, a driver still on a load); these forms only catch the obvious
 * before a round trip and show the server's sentence when it says no.
 * Removing is a soft remove: history, settlements and loads keep the name,
 * and the record can be brought back from the Removed list.
 */

export const US_STATES = [
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS',
  'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC',
  'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY', 'PR',
]

/** Roles the server lets add, edit and remove drivers and equipment. */
export const FLEET_EDITORS: StaffRole[] = ['owner', 'dispatcher', 'driver_manager']
/** Roles the server lets change a driver's dispatch fee. */
export const FEE_EDITORS: StaffRole[] = ['owner', 'dispatcher', 'accountant']

export function equipmentLabel(v: string | null | undefined): string {
  switch (v) {
    case 'dry_van': return t('Dry van')
    case 'reefer': return t('Reefer')
    case 'flatbed': return t('Flatbed')
    case 'step_deck': return t('Step deck')
    case 'other': return t('Other')
    default: return v ? v.replace(/_/g, ' ') : '—'
  }
}

export const EQUIPMENT: EquipmentType[] = ['dry_van', 'reefer', 'flatbed', 'step_deck', 'other']

/** (555) 010-0123 style while typing; the server stores +1XXXXXXXXXX. */
export function prettyPhone(p: string | null | undefined): string {
  if (!p) return ''
  const d = p.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')
  if (d.length !== 10) return p
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`
}

export const inputCls = 'h-10 w-full min-w-0 rounded-lg border border-border bg-bg px-3 text-[15px] text-t-primary placeholder:text-subtle focus:border-accent/60 focus:outline-none disabled:opacity-60'

export function Field({ label, hint, children, className }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn('block min-w-0', className)}>
      <span className="block text-[13.5px] font-medium text-t-muted mb-1.5">{label}</span>
      {children}
      {hint && <span className="block text-[12.5px] text-t-subtle mt-1">{hint}</span>}
    </label>
  )
}

export function Text({ value, onChange, ...rest }: { value: string; onChange: (v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  return <input {...rest} value={value} onChange={e => onChange(e.target.value)} className={cn(inputCls, rest.className)} />
}

export function Select({ value, onChange, children, ariaLabel, disabled }: { value: string; onChange: (v: string) => void; children: React.ReactNode; ariaLabel?: string; disabled?: boolean }) {
  return (
    <select value={value} onChange={e => onChange(e.target.value)} aria-label={ariaLabel} disabled={disabled} className={inputCls}>
      {children}
    </select>
  )
}

function StateSelect({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <Select value={value} onChange={onChange} ariaLabel={label}>
      <option value="">—</option>
      {US_STATES.map(s => <option key={s} value={s}>{s}</option>)}
    </Select>
  )
}

export function FormError({ text }: { text: string | null }) {
  if (!text) return null
  return (
    <div role="alert" className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/[0.08] px-3.5 py-2.5 text-[14px] text-danger">
      <AlertTriangle size={15} className="mt-0.5 shrink-0" />
      <span>{text}</span>
    </div>
  )
}

export const orNull = (v: string) => (v.trim() ? v.trim() : null)
export const numOrNull = (v: string) => (v.trim() === '' ? null : Number(v))
export const day = (v: string | null | undefined) => (v ? v.slice(0, 10) : '')

// --------------------------------------------------------------------------- //
// Driver                                                                       //
// --------------------------------------------------------------------------- //

type DriverDraft = {
  full_name: string; phone: string; email: string; cdl_number: string; cdl_state: string
  cdl_expiry: string; medical_card_expiry: string; preferred_language: 'en' | 'es'
  commission_rate: string; notes: string
  pay_type: PayType; pay_rate: string
  /** Who pays fleet-card fuel: taken out of the driver's pay, or paid by the company. */
  fuel_from_pay: 'pay' | 'company'
}

/** How a driver is paid, in a few words, for the driver list and profile. */
export function payText(d: Pick<ApiDriver, 'commission_rate' | 'pay_type' | 'pay_rate'>): string {
  const kind = d.pay_type ?? 'dispatch_fee'
  if (kind === 'dispatch_fee') {
    return d.commission_rate != null ? t('{rate}% dispatch fee', { rate: d.commission_rate }) : t('No fee set')
  }
  if (d.pay_rate == null) return t('No pay rate set')
  if (kind === 'percent') return t('{rate}% of each load', { rate: d.pay_rate })
  if (kind === 'per_mile') return t('${rate} a mile', { rate: d.pay_rate.toFixed(2) })
  return t('${rate} a week', { rate: d.pay_rate.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) })
}

const PAY_RATE_LIMIT: Record<Exclude<PayType, 'dispatch_fee'>, number> = { percent: 100, per_mile: 20, salary: 100_000 }

function payRateLabel(kind: PayType): string {
  if (kind === 'percent') return t('Their share of each load (%)')
  if (kind === 'per_mile') return t('Pay per loaded mile ($)')
  return t('Weekly salary ($)')
}

function payRateError(kind: Exclude<PayType, 'dispatch_fee'>): string {
  if (kind === 'percent') return t('A percent of the load must be between 0 and 100.')
  if (kind === 'per_mile') return t('A per-mile rate must be between $0 and $20 a mile.')
  return t('A weekly salary must be between $0 and $100,000.')
}

function driverDraft(d?: ApiDriver | null): DriverDraft {
  return {
    full_name: d?.full_name ?? '',
    phone: prettyPhone(d?.phone),
    email: d?.email ?? '',
    cdl_number: d?.cdl_number ?? '',
    cdl_state: d?.cdl_state ?? '',
    cdl_expiry: day(d?.cdl_expiry),
    medical_card_expiry: day(d?.medical_card_expiry),
    preferred_language: d?.preferred_language === 'es' ? 'es' : 'en',
    commission_rate: d?.commission_rate != null ? String(d.commission_rate) : '',
    notes: d?.notes ?? '',
    pay_type: d?.pay_type ?? 'dispatch_fee',
    pay_rate: d?.pay_rate != null ? String(d.pay_rate) : '',
    fuel_from_pay: fuelFromPay(d?.pay_type, d?.fuel_from_pay) ? 'pay' : 'company',
  }
}

export function DriverFormModal({ open, onClose, driver, role, onSaved }: {
  open: boolean
  onClose: () => void
  /** Present to edit; absent to add. */
  driver?: ApiDriver | null
  role: StaffRole | null
  onSaved: (d: ApiDriver, note?: string) => void
}) {
  const editing = !!driver
  const [f, setF] = useState<DriverDraft>(() => driverDraft(driver))
  const [sendInvite, setSendInvite] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const canFee = !!role && FEE_EDITORS.includes(role)

  useEffect(() => {
    if (open) { setF(driverDraft(driver)); setError(null); setSendInvite(true) }
  }, [open, driver])

  const set = <K extends keyof DriverDraft>(k: K) => (v: DriverDraft[K]) => setF(prev => ({ ...prev, [k]: v }))

  async function save() {
    if (!f.full_name.trim()) { setError(t('Enter the driver’s name.')); return }
    if (f.phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '').length !== 10) {
      setError(t('Enter a 10-digit US mobile number. The driver signs in with a code sent to it.'))
      return
    }
    const fee = numOrNull(f.commission_rate)
    if (fee !== null && (Number.isNaN(fee) || fee < 0 || fee > 100)) { setError(t('Dispatch fee must be between 0 and 100 percent.')); return }
    const payRate = f.pay_type === 'dispatch_fee' ? null : numOrNull(f.pay_rate)
    if (f.pay_type !== 'dispatch_fee' && canFee) {
      if (payRate === null) { setError(t('Enter their pay rate. Without one their pay statement shows $0.')); return }
      if (Number.isNaN(payRate) || payRate < 0 || payRate > PAY_RATE_LIMIT[f.pay_type]) { setError(payRateError(f.pay_type)); return }
    }
    // Only send a fuel choice that differs from the pay type's usual rule, so
    // the rule keeps applying if the pay type changes later.
    const fuelChoice = f.fuel_from_pay === 'pay'
    const fuelFromPayValue = fuelChoice === fuelFromPay(f.pay_type, null) ? null : fuelChoice

    const body: DriverInput = {
      full_name: f.full_name.trim(),
      phone: f.phone.trim(),
      email: orNull(f.email),
      cdl_number: orNull(f.cdl_number),
      cdl_state: orNull(f.cdl_state),
      cdl_expiry: orNull(f.cdl_expiry),
      medical_card_expiry: orNull(f.medical_card_expiry),
      preferred_language: f.preferred_language,
      commission_rate: fee,
      pay_type: f.pay_type,
      pay_rate: payRate,
      fuel_from_pay: fuelFromPayValue,
      notes: orNull(f.notes),
    }
    setBusy(true); setError(null)
    try {
      if (editing && driver) {
        // Send only what changed, so a fee the user may not touch is never sent.
        const before = driverDraft(driver)
        const patch: Partial<DriverInput> = {}
        for (const k of Object.keys(before) as (keyof DriverDraft)[]) {
          if (before[k] !== f[k]) (patch as Record<string, unknown>)[k] = body[k as keyof DriverInput]
        }
        if (!canFee) {
          delete patch.commission_rate
          delete patch.pay_type
          delete patch.pay_rate
          delete patch.fuel_from_pay
        }
        const saved = Object.keys(patch).length ? await api.updateDriver(driver.id, patch) : driver
        onSaved(saved, patch.phone !== undefined ? t('Phone changed. The driver signs in with the new number from now on.') : undefined)
      } else {
        const payload = { ...body, send_invite: sendInvite }
        if (!canFee) {
          payload.commission_rate = null
          payload.pay_type = 'dispatch_fee'
          payload.pay_rate = null
          payload.fuel_from_pay = null
        }
        const created = await api.createDriver(payload)
        const note = created.invite === 'sent'
          ? t('Added. {name} got a text with the app link.', { name: created.full_name })
          : created.invite === 'failed'
            ? t('Added, but the invite text didn’t send. You can send it again from their profile.')
            : t('Added. Send the app invite from their profile when they’re ready.')
        onSaved(created, note)
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? t('Edit driver') : t('Add a driver')}
      subtitle={editing ? driver?.full_name : t('Name and mobile number are enough to start. The rest can wait.')}
      width="max-w-xl"
      footer={<>
        <button type="button" onClick={onClose} className={btn.secondary}>{t('Cancel')}</button>
        <button type="button" onClick={save} disabled={busy} className={btn.primary}>
          {busy ? t('Saving…') : editing ? t('Save changes') : t('Add driver')}
        </button>
      </>}
    >
      <form className="px-6 py-5 space-y-4 overflow-y-auto" onSubmit={e => { e.preventDefault(); save() }}>
        <FormError text={error} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label={t('Full name')} className="sm:col-span-2">
            <Text value={f.full_name} onChange={set('full_name')} autoComplete="off" required />
          </Field>
          <Field label={t('Mobile phone')} hint={t('They sign in to the driver app with a code sent here.')}>
            <Text value={f.phone} onChange={set('phone')} inputMode="tel" placeholder="(555) 010-0123" autoComplete="off" />
          </Field>
          <Field label={t('Email')} hint={t('Optional')}>
            <Text value={f.email} onChange={set('email')} type="email" autoComplete="off" />
          </Field>
          <Field label={t('Language')}>
            <Select value={f.preferred_language} onChange={v => set('preferred_language')(v as 'en' | 'es')} ariaLabel={t('Language')}>
              <option value="en">{t('English')}</option>
              <option value="es">{t('Spanish')}</option>
            </Select>
          </Field>
        </div>

        <p className="eyebrow pt-2">{t('Pay')}</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label={t('How they are paid')} hint={canFee ? undefined : t('Only an owner, dispatcher or accountant can change pay.')}>
            <Select
              value={f.pay_type}
              ariaLabel={t('How they are paid')}
              disabled={!canFee}
              onChange={v => {
                const kind = v as PayType
                // A new pay type starts with an empty rate (28% is not $28 a mile)
                // and the usual fuel rule for that type.
                setF(prev => ({
                  ...prev,
                  pay_type: kind,
                  pay_rate: kind === prev.pay_type ? prev.pay_rate : '',
                  fuel_from_pay: fuelFromPay(kind, null) ? 'pay' : 'company',
                }))
              }}
            >
              <option value="dispatch_fee">{t('Owner-operator: load pay minus a dispatch fee')}</option>
              <option value="percent">{t('Company driver: percent of each load')}</option>
              <option value="per_mile">{t('Company driver: by the loaded mile')}</option>
              <option value="salary">{t('Company driver: weekly salary')}</option>
            </Select>
          </Field>
          {f.pay_type === 'dispatch_fee' ? (
            <Field label={t('Dispatch fee (%)')} hint={canFee ? t('Taken from each load on their settlement.') : undefined}>
              <Text value={f.commission_rate} onChange={set('commission_rate')} inputMode="decimal" disabled={!canFee} placeholder="10" />
            </Field>
          ) : (
            <Field label={payRateLabel(f.pay_type)} hint={f.pay_type === 'salary' ? t('Paid for each day of the pay period, loads or not.') : f.pay_type === 'per_mile' ? t('Uses the miles on each load.') : undefined}>
              <Text value={f.pay_rate} onChange={set('pay_rate')} inputMode="decimal" disabled={!canFee}
                placeholder={f.pay_type === 'percent' ? '28' : f.pay_type === 'per_mile' ? '0.65' : '1200'} />
            </Field>
          )}
          <Field label={t('Fleet-card fuel')} className="sm:col-span-2"
            hint={f.fuel_from_pay === 'pay' ? t('Fuel on the company card comes off their settlement.') : t('The company pays it. It shows as a cost on the profit report.')}>
            <Select value={f.fuel_from_pay} onChange={v => set('fuel_from_pay')(v as 'pay' | 'company')} ariaLabel={t('Fleet-card fuel')} disabled={!canFee}>
              <option value="pay">{t('Comes out of their pay')}</option>
              <option value="company">{t('The company pays it')}</option>
            </Select>
          </Field>
        </div>

        <p className="eyebrow pt-2">{t('Credentials')}</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
          <Field label={t('CDL number')} className="col-span-2 sm:col-span-1">
            <Text value={f.cdl_number} onChange={set('cdl_number')} autoComplete="off" className="font-mono" />
          </Field>
          <Field label={t('CDL state')}>
            <StateSelect value={f.cdl_state} onChange={set('cdl_state')} label={t('CDL state')} />
          </Field>
          <Field label={t('CDL expires')}>
            <Text value={f.cdl_expiry} onChange={set('cdl_expiry')} type="date" />
          </Field>
          <Field label={t('Medical card expires')} className="col-span-2 sm:col-span-1">
            <Text value={f.medical_card_expiry} onChange={set('medical_card_expiry')} type="date" />
          </Field>
        </div>

        <Field label={t('Notes')} hint={t('Only your office sees these.')}>
          <textarea value={f.notes} onChange={e => set('notes')(e.target.value)} rows={3}
            className={cn(inputCls, 'h-auto py-2 resize-y')} />
        </Field>

        {!editing && (
          <label className="flex items-start gap-3 rounded-xl border border-border bg-raised/40 px-4 py-3 cursor-pointer">
            <input type="checkbox" checked={sendInvite} onChange={e => setSendInvite(e.target.checked)} className="mt-1 accent-[rgb(var(--accent))]" />
            <span>
              <span className="block text-[14.5px] text-t-primary">{t('Text them the driver app link now')}</span>
              <span className="block text-[13px] text-t-subtle mt-0.5">{t('One text with the download link and how to sign in.')}</span>
            </span>
          </label>
        )}
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  )
}

// --------------------------------------------------------------------------- //
// Truck                                                                        //
// --------------------------------------------------------------------------- //

type TruckDraft = {
  unit_number: string; vin: string; plate: string; plate_state: string; year: string; make: string
  model: string; current_driver_id: string; registration_expiry: string; inspection_due: string; notes: string
}

function truckDraft(x?: ApiTruck | null): TruckDraft {
  return {
    unit_number: x?.unit_number ?? '',
    vin: x?.vin ?? '',
    plate: x?.plate ?? '',
    plate_state: x?.plate_state ?? '',
    year: x?.year != null ? String(x.year) : '',
    make: x?.make ?? '',
    model: x?.model ?? '',
    current_driver_id: x?.current_driver_id ?? '',
    registration_expiry: day(x?.registration_expiry),
    inspection_due: day(x?.inspection_due),
    notes: x?.notes ?? '',
  }
}

export function TruckFormModal({ open, onClose, truck, drivers, onSaved }: {
  open: boolean
  onClose: () => void
  truck?: ApiTruck | null
  drivers: ApiDriver[]
  onSaved: (x: ApiTruck) => void
}) {
  const editing = !!truck
  const [f, setF] = useState<TruckDraft>(() => truckDraft(truck))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { if (open) { setF(truckDraft(truck)); setError(null) } }, [open, truck])
  const set = <K extends keyof TruckDraft>(k: K) => (v: string) => setF(prev => ({ ...prev, [k]: v }))

  async function save() {
    if (!f.unit_number.trim()) { setError(t('Enter the truck’s unit number.')); return }
    if (f.vin.trim() && f.vin.trim().length !== 17) { setError(t('A VIN has 17 characters.')); return }
    const body: TruckInput = {
      unit_number: f.unit_number.trim(),
      vin: orNull(f.vin.toUpperCase()),
      plate: orNull(f.plate.toUpperCase()),
      plate_state: orNull(f.plate_state),
      trailer_type: null,
      year: numOrNull(f.year),
      make: orNull(f.make),
      model: orNull(f.model),
      current_driver_id: orNull(f.current_driver_id),
      registration_expiry: orNull(f.registration_expiry),
      inspection_due: orNull(f.inspection_due),
      notes: orNull(f.notes),
    }
    setBusy(true); setError(null)
    try {
      if (editing && truck) {
        const before = truckDraft(truck)
        const patch: Partial<TruckInput> = {}
        for (const k of Object.keys(before) as (keyof TruckDraft)[]) {
          if (before[k] !== f[k]) (patch as Record<string, unknown>)[k] = body[k as keyof TruckInput]
        }
        onSaved(Object.keys(patch).length ? await api.updateTruck(truck.id, patch) : truck)
      } else {
        onSaved(await api.createTruck(body))
      }
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  const active = drivers.filter(d => !d.archived_at)

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? t('Edit truck') : t('Add a truck')}
      subtitle={editing ? t('Unit {unit}', { unit: truck?.unit_number ?? '' }) : t('A unit number is enough to start.')}
      width="max-w-xl"
      footer={<>
        <button type="button" onClick={onClose} className={btn.secondary}>{t('Cancel')}</button>
        <button type="button" onClick={save} disabled={busy} className={btn.primary}>
          {busy ? t('Saving…') : editing ? t('Save changes') : t('Add truck')}
        </button>
      </>}
    >
      <form className="px-6 py-5 space-y-4 overflow-y-auto" onSubmit={e => { e.preventDefault(); save() }}>
        <FormError text={error} />
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
          <Field label={t('Unit number')}>
            <Text value={f.unit_number} onChange={set('unit_number')} autoComplete="off" placeholder="101" />
          </Field>
          <Field label={t('Driver')} className="sm:col-span-2">
            <Select value={f.current_driver_id} onChange={set('current_driver_id')} ariaLabel={t('Driver')}>
              <option value="">{t('No driver assigned')}</option>
              {active.map(d => <option key={d.id} value={d.id}>{d.full_name}</option>)}
            </Select>
          </Field>
          <Field label={t('Year')}>
            <Text value={f.year} onChange={set('year')} inputMode="numeric" maxLength={4} />
          </Field>
          <Field label={t('Make')}>
            <Text value={f.make} onChange={set('make')} />
          </Field>
          <Field label={t('Model')}>
            <Text value={f.model} onChange={set('model')} />
          </Field>
          <Field label={t('VIN')} className="col-span-2 sm:col-span-3">
            <Text value={f.vin} onChange={set('vin')} maxLength={17} autoComplete="off" className="font-mono uppercase" />
          </Field>
          <Field label={t('Plate')}>
            <Text value={f.plate} onChange={set('plate')} autoComplete="off" className="font-mono uppercase" />
          </Field>
          <Field label={t('Plate state')}>
            <StateSelect value={f.plate_state} onChange={set('plate_state')} label={t('Plate state')} />
          </Field>
          <div className="hidden sm:block" />
          <Field label={t('Registration expires')}>
            <Text value={f.registration_expiry} onChange={set('registration_expiry')} type="date" />
          </Field>
          <Field label={t('Annual inspection due')}>
            <Text value={f.inspection_due} onChange={set('inspection_due')} type="date" />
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
// Trailer                                                                      //
// --------------------------------------------------------------------------- //

type TrailerDraft = {
  unit_number: string; trailer_type: string; length_ft: string; vin: string; plate: string; plate_state: string
  year: string; make: string; registration_expiry: string; inspection_due: string; current_truck_id: string; notes: string
}

function trailerDraft(x?: ApiTrailer | null): TrailerDraft {
  return {
    unit_number: x?.unit_number ?? '',
    trailer_type: x?.trailer_type ?? '',
    length_ft: x?.length_ft != null ? String(x.length_ft) : '',
    vin: x?.vin ?? '',
    plate: x?.plate ?? '',
    plate_state: x?.plate_state ?? '',
    year: x?.year != null ? String(x.year) : '',
    make: x?.make ?? '',
    registration_expiry: day(x?.registration_expiry),
    inspection_due: day(x?.inspection_due),
    current_truck_id: x?.current_truck_id ?? '',
    notes: x?.notes ?? '',
  }
}

export function TrailerFormModal({ open, onClose, trailer, trucks, onSaved }: {
  open: boolean
  onClose: () => void
  trailer?: ApiTrailer | null
  trucks: ApiTruck[]
  onSaved: (x: ApiTrailer) => void
}) {
  const editing = !!trailer
  const [f, setF] = useState<TrailerDraft>(() => trailerDraft(trailer))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { if (open) { setF(trailerDraft(trailer)); setError(null) } }, [open, trailer])
  const set = <K extends keyof TrailerDraft>(k: K) => (v: string) => setF(prev => ({ ...prev, [k]: v }))

  async function save() {
    if (!f.unit_number.trim()) { setError(t('Enter the trailer’s unit number.')); return }
    if (f.vin.trim() && f.vin.trim().length !== 17) { setError(t('A VIN has 17 characters.')); return }
    const body: TrailerInput = {
      unit_number: f.unit_number.trim(),
      trailer_type: (orNull(f.trailer_type) as EquipmentType | null),
      length_ft: numOrNull(f.length_ft),
      vin: orNull(f.vin.toUpperCase()),
      plate: orNull(f.plate.toUpperCase()),
      plate_state: orNull(f.plate_state),
      year: numOrNull(f.year),
      make: orNull(f.make),
      registration_expiry: orNull(f.registration_expiry),
      inspection_due: orNull(f.inspection_due),
      current_truck_id: orNull(f.current_truck_id),
      notes: orNull(f.notes),
    }
    setBusy(true); setError(null)
    try {
      if (editing && trailer) {
        const before = trailerDraft(trailer)
        const patch: Partial<TrailerInput> = {}
        for (const k of Object.keys(before) as (keyof TrailerDraft)[]) {
          if (before[k] !== f[k]) (patch as Record<string, unknown>)[k] = body[k as keyof TrailerInput]
        }
        onSaved(Object.keys(patch).length ? await api.updateTrailer(trailer.id, patch) : trailer)
      } else {
        onSaved(await api.createTrailer(body))
      }
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  const active = trucks.filter(x => !x.archived_at)

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? t('Edit trailer') : t('Add a trailer')}
      subtitle={editing ? t('Unit {unit}', { unit: trailer?.unit_number ?? '' }) : t('A unit number is enough to start.')}
      width="max-w-xl"
      footer={<>
        <button type="button" onClick={onClose} className={btn.secondary}>{t('Cancel')}</button>
        <button type="button" onClick={save} disabled={busy} className={btn.primary}>
          {busy ? t('Saving…') : editing ? t('Save changes') : t('Add trailer')}
        </button>
      </>}
    >
      <form className="px-6 py-5 space-y-4 overflow-y-auto" onSubmit={e => { e.preventDefault(); save() }}>
        <FormError text={error} />
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
          <Field label={t('Unit number')}>
            <Text value={f.unit_number} onChange={set('unit_number')} autoComplete="off" placeholder="T-201" />
          </Field>
          <Field label={t('Type')}>
            <Select value={f.trailer_type} onChange={set('trailer_type')} ariaLabel={t('Type')}>
              <option value="">—</option>
              {EQUIPMENT.map(e => <option key={e} value={e}>{equipmentLabel(e)}</option>)}
            </Select>
          </Field>
          <Field label={t('Length (ft)')}>
            <Text value={f.length_ft} onChange={set('length_ft')} inputMode="numeric" placeholder="53" />
          </Field>
          <Field label={t('Hooked to truck')} className="col-span-2 sm:col-span-3">
            <Select value={f.current_truck_id} onChange={set('current_truck_id')} ariaLabel={t('Hooked to truck')}>
              <option value="">{t('Not hooked to a truck')}</option>
              {active.map(x => <option key={x.id} value={x.id}>{t('Unit {unit}', { unit: x.unit_number })}{x.current_driver_name ? ` · ${x.current_driver_name}` : ''}</option>)}
            </Select>
          </Field>
          <Field label={t('Year')}>
            <Text value={f.year} onChange={set('year')} inputMode="numeric" maxLength={4} />
          </Field>
          <Field label={t('Make')} className="sm:col-span-2">
            <Text value={f.make} onChange={set('make')} />
          </Field>
          <Field label={t('VIN')} className="col-span-2 sm:col-span-3">
            <Text value={f.vin} onChange={set('vin')} maxLength={17} autoComplete="off" className="font-mono uppercase" />
          </Field>
          <Field label={t('Plate')}>
            <Text value={f.plate} onChange={set('plate')} autoComplete="off" className="font-mono uppercase" />
          </Field>
          <Field label={t('Plate state')}>
            <StateSelect value={f.plate_state} onChange={set('plate_state')} label={t('Plate state')} />
          </Field>
          <div className="hidden sm:block" />
          <Field label={t('Registration expires')}>
            <Text value={f.registration_expiry} onChange={set('registration_expiry')} type="date" />
          </Field>
          <Field label={t('Annual inspection due')}>
            <Text value={f.inspection_due} onChange={set('inspection_due')} type="date" />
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
// Remove                                                                       //
// --------------------------------------------------------------------------- //

/** Confirm a soft remove. Shows the server's reason when it refuses (a driver still on a load). */
export function RemoveModal({ open, onClose, title, body, confirmLabel, onConfirm, note }: {
  open: boolean
  onClose: () => void
  title: string
  body: string
  confirmLabel: string
  onConfirm: () => Promise<void>
  /** The small print under the body; null hides it. Defaults to the soft-remove note. */
  note?: string | null
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { if (open) setError(null) }, [open])

  async function go() {
    setBusy(true); setError(null)
    try { await onConfirm() } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      width="max-w-md"
      footer={<>
        <button type="button" onClick={onClose} className={btn.secondary}>{t('Cancel')}</button>
        <button type="button" onClick={go} disabled={busy} className={btn.danger}>{busy ? t('Removing…') : confirmLabel}</button>
      </>}
    >
      <div className="px-6 py-5 space-y-3">
        <FormError text={error} />
        <p className="text-[15px] text-t-muted">{body}</p>
        {note !== null && <p className="text-[13.5px] text-t-subtle">{note ?? t('Past loads, settlements and the audit log keep the record. You can bring it back from Removed.')}</p>}
      </div>
    </Modal>
  )
}

/** Days from today to an ISO date; negative when it has passed. */
export function daysTo(iso: string | null | undefined): number | null {
  if (!iso) return null
  const d = new Date(iso.slice(0, 10) + 'T12:00:00')
  if (Number.isNaN(d.getTime())) return null
  return Math.round((d.getTime() - Date.now()) / 86_400_000)
}
