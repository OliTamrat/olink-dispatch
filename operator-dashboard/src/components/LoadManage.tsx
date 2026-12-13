'use client'

import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, ArrowDown, ArrowUp, Clock, Plus, Trash2 } from 'lucide-react'
import Modal from '@/components/Modal'
import { Panel, SectionLabel, btn } from '@/components/ui'
import { cn } from '@/lib/utils'
import { tone } from '@/lib/palette'
import { t, dateLocale } from '@/lib/i18n'
import {
  api,
  type ApiLoad, type LoadEdit, type LoadStop, type LoadStopInput, type LumperPayer,
  type StaffRole, type StopKind,
} from '@/lib/api'
import { EQUIPMENT, equipmentLabel } from '@/components/FleetForms'

/**
 * Changing a load after it is booked: edit, stops, times at a stop, charges,
 * the step it is on, cancel and reopen.
 *
 * The server judges every field and returns the whole load after each change;
 * these forms only catch the obvious first and show the server's sentence when
 * it says no. Appointment times are wall-clock times as typed. Arrival and
 * departure are real moments: typed in this browser's time, sent as UTC.
 */

/** Roles the server lets edit, re-stop, cancel and reopen a load. */
export const LOAD_EDITORS: StaffRole[] = ['owner', 'dispatcher']
/** Roles that may move the step and record times at a stop. */
export const DESK_ROLES: StaffRole[] = ['owner', 'dispatcher', 'driver_manager']
/** Roles that may set detention, lumper and TONU. */
export const CHARGE_ROLES: StaffRole[] = ['owner', 'dispatcher', 'accountant']

export const STEPS = [
  'offered', 'booked', 'dispatched', 'at_pickup', 'picked_up', 'in_transit', 'at_delivery', 'delivered',
] as const

export function stepLabel(s: string): string {
  switch (s) {
    case 'offered': return t('Offered')
    case 'booked': return t('Booked')
    case 'dispatched': return t('Dispatched')
    case 'at_pickup': return t('At pickup')
    case 'picked_up': return t('Picked up')
    case 'in_transit': return t('In transit')
    case 'at_delivery': return t('At delivery')
    case 'delivered': return t('Delivered')
    case 'cancelled': return t('Cancelled')
    default: return s
  }
}

const inputCls = 'h-10 w-full min-w-0 rounded-lg border border-border bg-bg px-3 text-[15px] text-t-primary placeholder:text-subtle focus:border-accent/60 focus:outline-none disabled:opacity-60'
const areaCls = 'w-full min-w-0 rounded-lg border border-border bg-bg px-3 py-2 text-[15px] text-t-primary placeholder:text-subtle focus:border-accent/60 focus:outline-none'

function Field({ label, hint, children, className }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn('block min-w-0', className)}>
      <span className="block text-[13.5px] font-medium text-t-muted mb-1.5">{label}</span>
      {children}
      {hint && <span className="block text-[12.5px] text-t-subtle mt-1">{hint}</span>}
    </label>
  )
}

function FormError({ text }: { text: string | null }) {
  if (!text) return null
  return (
    <div role="alert" className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/[0.08] px-3.5 py-2.5 text-[14px] text-danger">
      <AlertTriangle size={15} className="mt-0.5 shrink-0" />
      <span>{text}</span>
    </div>
  )
}

const errText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback)
const orNull = (v: string) => (v.trim() ? v.trim() : null)
const numOrNull = (v: string) => (v.trim() === '' ? null : Number(v))
/** "2027-01-15T08:00:00" → "2027-01-15T08:00" for a datetime-local box (wall time). */
const wallInput = (iso: string | null | undefined) => (iso ? iso.slice(0, 16) : '')
/** A UTC moment from the server → the same moment in this browser's clock, for a datetime-local box. */
function momentInput(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso.endsWith('Z') || /[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
/** A datetime-local value typed in this browser → a UTC ISO string. */
const momentOut = (v: string) => (v ? new Date(v).toISOString() : null)

export function fmtMoney(n: number | null | undefined, cents = true): string {
  if (n == null) return '—'
  return new Intl.NumberFormat('en-US', {
    style: 'currency', currency: 'USD', minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0,
  }).format(n)
}

function fmtWall(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleString(dateLocale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

function fmtMoment(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso.endsWith('Z') ? iso : `${iso}Z`)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleString(dateLocale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

function hoursText(h: number): string {
  const whole = Math.floor(h)
  const mins = Math.round((h - whole) * 60)
  if (whole === 0) return t('{m} min', { m: mins })
  return mins ? t('{h} h {m} min', { h: whole, m: mins }) : t('{h} h', { h: whole })
}

// --------------------------------------------------------------------------- //
// Stops and charges on the load panel                                          //
// --------------------------------------------------------------------------- //

export function StopsPanel({ load, canDesk, canEdit, onEditStops, onTimes }: {
  load: ApiLoad
  canDesk: boolean
  canEdit: boolean
  onEditStops: () => void
  onTimes: (stop: LoadStop) => void
}) {
  const stops = load.stops ?? []
  const perStop = new Map((load.charges?.detention.per_stop ?? []).map(p => [p.stop_id, p]))
  const cancelled = load.status === 'cancelled'
  return (
    <>
      <SectionLabel onAction={canEdit && !cancelled ? onEditStops : undefined}
        action={canEdit && !cancelled ? t('Edit stops') : undefined}>
        {t('Stops')}
      </SectionLabel>
      <Panel>
        {stops.length === 0 && <p className="px-4 py-3.5 text-[15px] text-t-subtle">{t('No stops yet.')}</p>}
        {stops.map((s, i) => {
          const time = perStop.get(s.id)
          const pickup = s.kind === 'pickup'
          return (
            <div key={s.id} className="flex gap-3 px-4 py-3.5">
              <span className="mt-[7px] w-[7px] h-[7px] rounded-full shrink-0" style={{ background: pickup ? tone.info : tone.success }} />
              <div className="min-w-0 flex-1">
                <p className="text-[14px] text-t-subtle">
                  {pickup ? t('Pickup') : t('Delivery')} · {t('Stop {n}', { n: i + 1 })}
                  {s.reference && <span className="font-mono"> · {s.reference}</span>}
                </p>
                <p className="text-[16.5px] font-medium text-t-primary mt-0.5">{s.location}</p>
                {s.appt_start && (
                  <p className="text-[14px] text-t-muted mt-1">
                    {fmtWall(s.appt_start)}{s.appt_end ? ` – ${fmtWall(s.appt_end)}` : ''}
                  </p>
                )}
                {(s.arrived_at || s.departed_at) && (
                  <p className="text-[14px] text-t-muted mt-1">
                    {s.arrived_at && t('Arrived {when}', { when: fmtMoment(s.arrived_at) ?? '' })}
                    {s.departed_at && ` · ${t('Left {when}', { when: fmtMoment(s.departed_at) ?? '' })}`}
                    {time && ` · ${hoursText(time.hours_on_site)}`}
                  </p>
                )}
                {time && time.billable_hours > 0 && (
                  <p className="text-[14px] mt-1" style={{ color: tone.warning }}>
                    {t('{h} past free time', { h: hoursText(time.billable_hours) })}
                  </p>
                )}
                {s.notes && <p className="text-[14px] text-t-subtle mt-1 whitespace-pre-line">{s.notes}</p>}
              </div>
              {canDesk && !cancelled && (
                <button onClick={() => onTimes(s)} className="self-start inline-flex items-center gap-1.5 text-[14px] text-accent hover:underline shrink-0">
                  <Clock size={13} /> {t('Times')}
                </button>
              )}
            </div>
          )
        })}
      </Panel>
    </>
  )
}

export function ChargesPanel({ load, canCharge, onEdit }: { load: ApiLoad; canCharge: boolean; onEdit: () => void }) {
  const c = load.charges
  if (!c) return null
  const det = c.detention
  const cancelled = load.status === 'cancelled'
  const Row = ({ label, value, sub }: { label: string; value: string; sub?: string }) => (
    <div className="flex items-start justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <p className="text-[15px] text-t-muted">{label}</p>
        {sub && <p className="text-[13.5px] text-t-subtle mt-0.5">{sub}</p>}
      </div>
      <p className="text-[15.5px] text-t-primary tabular-nums shrink-0">{value}</p>
    </div>
  )
  const detSub = det.rate == null
    ? t('No hourly rate set')
    : det.typed_in
      ? t('Typed in. Worked out from times: {amt}', { amt: fmtMoney(det.computed_amount) })
      : t('{rate}/h after {free} h free · {h} billable', {
        rate: fmtMoney(det.rate), free: det.free_hours, h: hoursText(det.billable_hours),
      })
  const payer = c.lumper_paid_by ? lumperPayerLabel(c.lumper_paid_by) : null
  return (
    <>
      <div className="flex items-center justify-between px-1 mb-3 mt-10">
        <p className="eyebrow">{t('Charges')}</p>
        {canCharge && <button onClick={onEdit} className="text-[14.5px] text-accent hover:underline">{t('Edit charges')}</button>}
      </div>
      <Panel>
        {cancelled ? (
          <Row label={t('Truck order not used')} value={fmtMoney(c.tonu_amount)} />
        ) : (
          <>
            <Row label={t('Linehaul')} value={fmtMoney(c.linehaul)} />
            <Row label={t('Detention')} value={fmtMoney(det.amount)} sub={detSub} />
            <Row
              label={t('Lumper')}
              value={fmtMoney(c.lumper_amount)}
              sub={payer ? (c.lumper_billable > 0 ? t('Paid by {who} · billed to the broker', { who: payer }) : t('Paid by {who}', { who: payer })) : undefined}
            />
          </>
        )}
        <div className="flex items-baseline justify-between gap-3 px-4 py-3.5">
          <p className="text-[15px] font-medium text-t-primary">{t('Total to bill')}</p>
          <p className="font-display text-[24px] leading-none text-t-primary tabular-nums">{fmtMoney(c.total_billable)}</p>
        </div>
      </Panel>
    </>
  )
}

export function lumperPayerLabel(p: LumperPayer): string {
  switch (p) {
    case 'driver': return t('the driver')
    case 'carrier': return t('the company')
    case 'broker': return t('the broker')
    case 'shipper': return t('the shipper or receiver')
  }
}

// --------------------------------------------------------------------------- //
// Edit                                                                         //
// --------------------------------------------------------------------------- //

type EditDraft = {
  load_number: string; broker_name: string; broker_email: string
  pickup_location: string; pickup_time: string; delivery_location: string; delivery_time: string
  rate: string; miles: string; weight_lbs: string; commodity: string; equipment_type: string
  temperature_f: string; pickup_number: string; delivery_number: string
  driver_instructions: string; special_requirements: string
}

function editDraft(l: ApiLoad): EditDraft {
  const s = (v: string | number | null | undefined) => (v == null ? '' : String(v))
  return {
    load_number: s(l.load_number), broker_name: s(l.broker_name), broker_email: s(l.broker_email),
    pickup_location: s(l.pickup_location), pickup_time: wallInput(l.pickup_time),
    delivery_location: s(l.delivery_location), delivery_time: wallInput(l.delivery_time),
    rate: s(l.rate), miles: s(l.miles), weight_lbs: s(l.weight_lbs), commodity: s(l.commodity),
    equipment_type: s(l.equipment_type), temperature_f: s(l.temperature_f),
    pickup_number: s(l.pickup_number), delivery_number: s(l.delivery_number),
    driver_instructions: s(l.driver_instructions), special_requirements: s(l.special_requirements),
  }
}

export function EditLoadModal({ open, onClose, load, onSaved }: {
  open: boolean; onClose: () => void; load: ApiLoad; onSaved: (l: ApiLoad) => void
}) {
  const [f, setF] = useState<EditDraft>(() => editDraft(load))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { if (open) { setF(editDraft(load)); setError(null) } }, [open, load])
  const set = <K extends keyof EditDraft>(k: K, v: string) => setF(p => ({ ...p, [k]: v }))
  const manyStops = (load.stops ?? []).filter(s => !s.derived).length > 2

  async function save() {
    if (!f.pickup_location.trim() || !f.delivery_location.trim()) {
      setError(t('Pickup and delivery are both needed.'))
      return
    }
    const was = editDraft(load)
    const body: LoadEdit = {}
    const changed = (k: keyof EditDraft) => f[k] !== was[k]
    if (changed('load_number')) body.load_number = orNull(f.load_number)
    if (changed('broker_name')) body.broker_name = orNull(f.broker_name)
    if (changed('broker_email')) body.broker_email = orNull(f.broker_email)
    if (changed('pickup_location')) body.pickup_location = f.pickup_location.trim()
    if (changed('pickup_time')) body.pickup_time = orNull(f.pickup_time)
    if (changed('delivery_location')) body.delivery_location = f.delivery_location.trim()
    if (changed('delivery_time')) body.delivery_time = orNull(f.delivery_time)
    if (changed('rate')) body.rate = numOrNull(f.rate)
    if (changed('miles')) body.miles = numOrNull(f.miles)
    if (changed('weight_lbs')) body.weight_lbs = numOrNull(f.weight_lbs)
    if (changed('commodity')) body.commodity = orNull(f.commodity)
    if (changed('equipment_type')) body.equipment_type = orNull(f.equipment_type)
    if (changed('temperature_f')) body.temperature_f = numOrNull(f.temperature_f)
    if (changed('pickup_number')) body.pickup_number = orNull(f.pickup_number)
    if (changed('delivery_number')) body.delivery_number = orNull(f.delivery_number)
    if (changed('driver_instructions')) body.driver_instructions = orNull(f.driver_instructions)
    if (changed('special_requirements')) body.special_requirements = orNull(f.special_requirements)
    if (Object.keys(body).length === 0) { onClose(); return }
    setBusy(true); setError(null)
    try {
      onSaved(await api.editLoad(load.id, body))
      onClose()
    } catch (e) {
      setError(errText(e, t('Could not save the load. Try again.')))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open} onClose={onClose} width="max-w-2xl"
      title={t('Edit load')}
      subtitle={load.load_number ? t('Load {ref}', { ref: load.load_number }) : undefined}
      footer={<>
        <button onClick={onClose} className={btn.secondary}>{t('Cancel')}</button>
        <button onClick={save} disabled={busy} className={btn.primary}>{busy ? t('Saving…') : t('Save changes')}</button>
      </>}
    >
      <div className="px-6 py-5 space-y-5">
        <FormError text={error} />
        {manyStops && (
          <p className="text-[14px] text-t-subtle">
            {t('This load has more than two stops. Pickup here is the first pickup and delivery is the last drop; change the others under Edit stops.')}
          </p>
        )}
        <div className="grid grid-cols-2 gap-4">
          <Field label={t('Load number')}><input className={inputCls} value={f.load_number} onChange={e => set('load_number', e.target.value)} /></Field>
          <Field label={t('Rate')}><input className={inputCls} inputMode="decimal" value={f.rate} onChange={e => set('rate', e.target.value)} placeholder="0.00" /></Field>
          <Field label={t('Pickup')} className="col-span-2"><input className={inputCls} value={f.pickup_location} onChange={e => set('pickup_location', e.target.value)} /></Field>
          <Field label={t('Pickup time')}><input type="datetime-local" className={inputCls} value={f.pickup_time} onChange={e => set('pickup_time', e.target.value)} /></Field>
          <Field label={t('Pickup number')}><input className={inputCls} value={f.pickup_number} onChange={e => set('pickup_number', e.target.value)} /></Field>
          <Field label={t('Delivery')} className="col-span-2"><input className={inputCls} value={f.delivery_location} onChange={e => set('delivery_location', e.target.value)} /></Field>
          <Field label={t('Delivery time')}><input type="datetime-local" className={inputCls} value={f.delivery_time} onChange={e => set('delivery_time', e.target.value)} /></Field>
          <Field label={t('Delivery number')}><input className={inputCls} value={f.delivery_number} onChange={e => set('delivery_number', e.target.value)} /></Field>
          <Field label={t('Equipment')}>
            <select className={inputCls} value={f.equipment_type} onChange={e => set('equipment_type', e.target.value)}>
              <option value="">—</option>
              {EQUIPMENT.map(v => <option key={v} value={v}>{equipmentLabel(v)}</option>)}
            </select>
          </Field>
          {f.equipment_type === 'reefer'
            ? <Field label={t('Temperature (°F)')}><input className={inputCls} inputMode="numeric" value={f.temperature_f} onChange={e => set('temperature_f', e.target.value)} /></Field>
            : <Field label={t('Commodity')}><input className={inputCls} value={f.commodity} onChange={e => set('commodity', e.target.value)} /></Field>}
          {f.equipment_type === 'reefer' && (
            <Field label={t('Commodity')} className="col-span-2"><input className={inputCls} value={f.commodity} onChange={e => set('commodity', e.target.value)} /></Field>
          )}
          <Field label={t('Miles')}><input className={inputCls} inputMode="numeric" value={f.miles} onChange={e => set('miles', e.target.value)} /></Field>
          <Field label={t('Weight (lbs)')}><input className={inputCls} inputMode="numeric" value={f.weight_lbs} onChange={e => set('weight_lbs', e.target.value)} /></Field>
          <Field label={t('Broker')}><input className={inputCls} value={f.broker_name} onChange={e => set('broker_name', e.target.value)} /></Field>
          <Field label={t('Broker email')}><input className={inputCls} type="email" value={f.broker_email} onChange={e => set('broker_email', e.target.value)} /></Field>
          <Field label={t('Driver instructions')} className="col-span-2">
            <textarea rows={3} className={areaCls} value={f.driver_instructions} onChange={e => set('driver_instructions', e.target.value)} />
          </Field>
          <Field label={t('Special requirements')} className="col-span-2">
            <textarea rows={2} className={areaCls} value={f.special_requirements} onChange={e => set('special_requirements', e.target.value)} />
          </Field>
        </div>
      </div>
    </Modal>
  )
}

// --------------------------------------------------------------------------- //
// Stops                                                                        //
// --------------------------------------------------------------------------- //

type StopDraft = {
  key: string; id: string | null; kind: StopKind; location: string
  appt_start: string; appt_end: string; reference: string; contact_phone: string; notes: string
}

let draftKey = 0
function stopDraft(s?: LoadStop, kind: StopKind = 'delivery'): StopDraft {
  draftKey += 1
  return {
    key: `s${draftKey}`,
    id: s && !s.derived ? s.id : null,
    kind: s?.kind ?? kind,
    location: s?.location ?? '',
    appt_start: wallInput(s?.appt_start),
    appt_end: wallInput(s?.appt_end),
    reference: s?.reference ?? '',
    contact_phone: s?.contact_phone ?? '',
    notes: s?.notes ?? '',
  }
}

export function StopsModal({ open, onClose, load, onSaved }: {
  open: boolean; onClose: () => void; load: ApiLoad; onSaved: (l: ApiLoad) => void
}) {
  const initial = useMemo(() => (load.stops ?? []).map(s => stopDraft(s)), [load.stops])
  const [rows, setRows] = useState<StopDraft[]>(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { if (open) { setRows(initial); setError(null) } }, [open, initial])

  const update = (key: string, patch: Partial<StopDraft>) => setRows(rs => rs.map(r => (r.key === key ? { ...r, ...patch } : r)))
  const move = (i: number, by: number) => setRows(rs => {
    const j = i + by
    if (j < 0 || j >= rs.length) return rs
    const next = [...rs]
    ;[next[i], next[j]] = [next[j], next[i]]
    return next
  })
  const remove = (key: string) => setRows(rs => rs.filter(r => r.key !== key))
  const addStop = (kind: StopKind) => setRows(rs => {
    if (kind === 'pickup') {
      // A new pickup goes after the last pickup, before the drops.
      const lastPickup = rs.map(r => r.kind).lastIndexOf('pickup')
      const next = [...rs]
      next.splice(lastPickup + 1, 0, stopDraft(undefined, 'pickup'))
      return next
    }
    return [...rs, stopDraft(undefined, 'delivery')]
  })

  async function save() {
    if (rows.length < 2) { setError(t('A load needs at least a pickup and a delivery.')); return }
    if (rows[0].kind !== 'pickup') { setError(t('The first stop has to be a pickup.')); return }
    if (rows[rows.length - 1].kind !== 'delivery') { setError(t('The last stop has to be a delivery.')); return }
    const empty = rows.findIndex(r => !r.location.trim())
    if (empty >= 0) { setError(t('Stop {n} needs an address.', { n: empty + 1 })); return }
    const body: LoadStopInput[] = rows.map(r => ({
      id: r.id,
      kind: r.kind,
      location: r.location.trim(),
      appt_start: orNull(r.appt_start),
      appt_end: orNull(r.appt_end),
      reference: orNull(r.reference),
      contact_phone: orNull(r.contact_phone),
      notes: orNull(r.notes),
    }))
    setBusy(true); setError(null)
    try {
      onSaved(await api.setLoadStops(load.id, body))
      onClose()
    } catch (e) {
      setError(errText(e, t('Could not save the stops. Try again.')))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open} onClose={onClose} width="max-w-3xl"
      title={t('Edit stops')}
      subtitle={t('In the order the truck will run them. The first is a pickup and the last is a delivery.')}
      footer={<>
        <button onClick={onClose} className={btn.secondary}>{t('Cancel')}</button>
        <button onClick={save} disabled={busy} className={btn.primary}>{busy ? t('Saving…') : t('Save stops')}</button>
      </>}
    >
      <div className="px-6 py-5 space-y-4">
        <FormError text={error} />
        {rows.map((r, i) => (
          <div key={r.key} className="rounded-xl border border-border p-4 space-y-3">
            <div className="flex items-center gap-2">
              <span className="text-[14px] font-medium text-t-muted w-16 shrink-0">{t('Stop {n}', { n: i + 1 })}</span>
              <select aria-label={t('Stop type')} className={cn(inputCls, 'w-40')} value={r.kind}
                onChange={e => update(r.key, { kind: e.target.value as StopKind })}>
                <option value="pickup">{t('Pickup')}</option>
                <option value="delivery">{t('Delivery')}</option>
              </select>
              <div className="ml-auto flex items-center gap-1">
                <button onClick={() => move(i, -1)} disabled={i === 0} aria-label={t('Move up')} className="p-2 rounded-lg text-t-subtle hover:bg-raised disabled:opacity-30"><ArrowUp size={15} /></button>
                <button onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label={t('Move down')} className="p-2 rounded-lg text-t-subtle hover:bg-raised disabled:opacity-30"><ArrowDown size={15} /></button>
                <button onClick={() => remove(r.key)} disabled={rows.length <= 2} aria-label={t('Remove stop')} className="p-2 rounded-lg text-danger hover:bg-danger/10 disabled:opacity-30"><Trash2 size={15} /></button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('Address')} className="col-span-2">
                <input className={inputCls} value={r.location} onChange={e => update(r.key, { location: e.target.value })} placeholder={t('Street, city, state')} />
              </Field>
              <Field label={t('Appointment from')}>
                <input type="datetime-local" className={inputCls} value={r.appt_start} onChange={e => update(r.key, { appt_start: e.target.value })} />
              </Field>
              <Field label={t('Appointment to')} hint={t('Leave empty for a set time')}>
                <input type="datetime-local" className={inputCls} value={r.appt_end} onChange={e => update(r.key, { appt_end: e.target.value })} />
              </Field>
              <Field label={r.kind === 'pickup' ? t('Pickup number') : t('Delivery number')}>
                <input className={inputCls} value={r.reference} onChange={e => update(r.key, { reference: e.target.value })} />
              </Field>
              <Field label={t('Dock phone')}>
                <input className={inputCls} type="tel" value={r.contact_phone} onChange={e => update(r.key, { contact_phone: e.target.value })} />
              </Field>
              <Field label={t('Notes for this stop')} className="col-span-2">
                <input className={inputCls} value={r.notes} onChange={e => update(r.key, { notes: e.target.value })} />
              </Field>
            </div>
          </div>
        ))}
        <div className="flex gap-2">
          <button onClick={() => addStop('pickup')} className={btn.secondary}><Plus size={14} /> {t('Add pickup')}</button>
          <button onClick={() => addStop('delivery')} className={btn.secondary}><Plus size={14} /> {t('Add delivery')}</button>
        </div>
      </div>
    </Modal>
  )
}

// --------------------------------------------------------------------------- //
// Times at a stop                                                              //
// --------------------------------------------------------------------------- //

function nowInput(): string {
  return momentInput(new Date().toISOString())
}

export function StopTimesModal({ open, onClose, load, stop, onSaved }: {
  open: boolean; onClose: () => void; load: ApiLoad; stop: LoadStop | null; onSaved: (l: ApiLoad) => void
}) {
  const [arrived, setArrived] = useState('')
  const [left, setLeft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (open && stop) { setArrived(momentInput(stop.arrived_at)); setLeft(momentInput(stop.departed_at)); setError(null) }
  }, [open, stop])
  if (!stop) return null

  async function save() {
    if (left && !arrived) { setError(t('Add the arrival time before the time they left.')); return }
    if (arrived && left && new Date(left) < new Date(arrived)) { setError(t('They can\'t leave before they arrived.')); return }
    setBusy(true); setError(null)
    try {
      onSaved(await api.setStopTimes(load.id, stop!.id, { arrived_at: momentOut(arrived), departed_at: momentOut(left) }))
      onClose()
    } catch (e) {
      setError(errText(e, t('Could not save the times. Try again.')))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open} onClose={onClose}
      title={stop.kind === 'pickup' ? t('Times at pickup') : t('Times at delivery')}
      subtitle={stop.location}
      footer={<>
        <button onClick={onClose} className={btn.secondary}>{t('Cancel')}</button>
        <button onClick={save} disabled={busy} className={btn.primary}>{busy ? t('Saving…') : t('Save times')}</button>
      </>}
    >
      <div className="px-6 py-5 space-y-4">
        <FormError text={error} />
        <p className="text-[14px] text-t-subtle">{t('In your own time. Detention is worked out from these two times.')}</p>
        <Field label={t('Arrived')}>
          <div className="flex gap-2">
            <input type="datetime-local" className={inputCls} value={arrived} onChange={e => setArrived(e.target.value)} />
            <button onClick={() => setArrived(nowInput())} className={cn(btn.secondary, 'h-10 px-3')}>{t('Now')}</button>
          </div>
        </Field>
        <Field label={t('Left')}>
          <div className="flex gap-2">
            <input type="datetime-local" className={inputCls} value={left} onChange={e => setLeft(e.target.value)} />
            <button onClick={() => setLeft(nowInput())} className={cn(btn.secondary, 'h-10 px-3')}>{t('Now')}</button>
          </div>
        </Field>
      </div>
    </Modal>
  )
}

// --------------------------------------------------------------------------- //
// Charges                                                                      //
// --------------------------------------------------------------------------- //

const PAYERS: LumperPayer[] = ['driver', 'carrier', 'broker', 'shipper']

export function ChargesModal({ open, onClose, load, onSaved }: {
  open: boolean; onClose: () => void; load: ApiLoad; onSaved: (l: ApiLoad) => void
}) {
  const c = load.charges
  const cancelled = load.status === 'cancelled'
  const start = () => ({
    rate: c?.detention.rate != null ? String(c.detention.rate) : '',
    free: c && !c.detention.free_hours_default ? String(c.detention.free_hours) : '',
    typed: c?.detention.typed_in && c.detention.amount != null ? String(c.detention.amount) : '',
    lumper: c?.lumper_amount != null ? String(c.lumper_amount) : '',
    payer: (c?.lumper_paid_by ?? '') as LumperPayer | '',
    tonu: c?.tonu_amount != null ? String(c.tonu_amount) : '',
  })
  const [f, setF] = useState(start)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (open) { setF(start()); setError(null) } }, [open, load])

  async function save() {
    if (f.lumper.trim() && !f.payer) { setError(t('Say who paid the lumper.')); return }
    setBusy(true); setError(null)
    try {
      const body = cancelled
        ? { tonu_amount: numOrNull(f.tonu) }
        : {
          detention_rate: numOrNull(f.rate),
          detention_free_hours: numOrNull(f.free),
          detention_amount: numOrNull(f.typed),
          lumper_amount: numOrNull(f.lumper),
          lumper_paid_by: f.payer || null,
        }
      onSaved(await api.setLoadCharges(load.id, body))
      onClose()
    } catch (e) {
      setError(errText(e, t('Could not save the charges. Try again.')))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open} onClose={onClose}
      title={t('Edit charges')}
      subtitle={cancelled ? t('This load is cancelled.') : t('Billed to the broker on top of the linehaul.')}
      footer={<>
        <button onClick={onClose} className={btn.secondary}>{t('Cancel')}</button>
        <button onClick={save} disabled={busy} className={btn.primary}>{busy ? t('Saving…') : t('Save charges')}</button>
      </>}
    >
      <div className="px-6 py-5 space-y-4">
        <FormError text={error} />
        {cancelled ? (
          <Field label={t('Truck order not used fee')} hint={t('What the broker pays for cancelling after the truck was sent.')}>
            <input className={inputCls} inputMode="decimal" value={f.tonu} onChange={e => setF({ ...f, tonu: e.target.value })} placeholder="0.00" />
          </Field>
        ) : (
          <>
            <p className="eyebrow">{t('Detention')}</p>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('Rate per hour')}>
                <input className={inputCls} inputMode="decimal" value={f.rate} onChange={e => setF({ ...f, rate: e.target.value })} placeholder="0.00" />
              </Field>
              <Field label={t('Free hours')} hint={t('2 if left empty')}>
                <input className={inputCls} inputMode="decimal" value={f.free} onChange={e => setF({ ...f, free: e.target.value })} placeholder="2" />
              </Field>
              <Field label={t('Agreed total')} className="col-span-2"
                hint={c?.detention.computed_amount != null
                  ? t('Leave empty to use the times: {amt}', { amt: fmtMoney(c.detention.computed_amount) })
                  : t('Leave empty to work it out from the times at each stop')}>
                <input className={inputCls} inputMode="decimal" value={f.typed} onChange={e => setF({ ...f, typed: e.target.value })} />
              </Field>
            </div>
            <p className="eyebrow pt-2">{t('Lumper')}</p>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('Amount')}>
                <input className={inputCls} inputMode="decimal" value={f.lumper} onChange={e => setF({ ...f, lumper: e.target.value })} placeholder="0.00" />
              </Field>
              <Field label={t('Who paid it')} hint={t('Paid by the driver or the company: billed to the broker')}>
                <select className={inputCls} value={f.payer} onChange={e => setF({ ...f, payer: e.target.value as LumperPayer | '' })}>
                  <option value="">—</option>
                  {PAYERS.map(p => <option key={p} value={p}>{lumperPayerLabel(p)}</option>)}
                </select>
              </Field>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}

// --------------------------------------------------------------------------- //
// Step, cancel, reopen                                                         //
// --------------------------------------------------------------------------- //

export function StepModal({ open, onClose, load, onSaved }: {
  open: boolean; onClose: () => void; load: ApiLoad; onSaved: (l: ApiLoad) => void
}) {
  const [step, setStep] = useState(load.status)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { if (open) { setStep(load.status); setError(null) } }, [open, load.status])
  const needsDriver = !load.driver_id && STEPS.indexOf(step as typeof STEPS[number]) >= STEPS.indexOf('dispatched')

  async function save() {
    if (step === load.status) { onClose(); return }
    setBusy(true); setError(null)
    try {
      onSaved(await api.setLoadStatus(load.id, step))
      onClose()
    } catch (e) {
      setError(errText(e, t('Could not change the step. Try again.')))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open} onClose={onClose}
      title={t('Change step')}
      subtitle={t('For when the driver can\'t tap it in the app.')}
      footer={<>
        <button onClick={onClose} className={btn.secondary}>{t('Cancel')}</button>
        <button onClick={save} disabled={busy || needsDriver} className={btn.primary}>{busy ? t('Saving…') : t('Save step')}</button>
      </>}
    >
      <div className="px-6 py-5 space-y-2">
        <FormError text={error} />
        {STEPS.map(s => (
          <label key={s} className={cn('flex items-center gap-3 rounded-lg px-3 py-2.5 cursor-pointer hover:bg-raised', step === s && 'bg-accent/10')}>
            <input type="radio" name="step" checked={step === s} onChange={() => setStep(s)} />
            <span className="text-[15px] text-t-primary">{stepLabel(s)}</span>
            {s === load.status && <span className="text-[13px] text-t-subtle">{t('now')}</span>}
          </label>
        ))}
        {needsDriver && <p className="text-[14px] text-t-subtle pt-2">{t('Give the load a driver first.')}</p>}
        <p className="text-[13.5px] text-t-subtle pt-2">{t('Moving forward records the time at the stop. Going back never erases a time.')}</p>
      </div>
    </Modal>
  )
}

const CANCEL_REASONS = ['Broker cancelled', 'Shipper cancelled', 'Load not ready', 'No truck available', 'Rate fell through'] as const

function cancelReasonLabel(r: typeof CANCEL_REASONS[number]): string {
  switch (r) {
    case 'Broker cancelled': return t('Broker cancelled')
    case 'Shipper cancelled': return t('Shipper cancelled')
    case 'Load not ready': return t('Load not ready')
    case 'No truck available': return t('No truck available')
    case 'Rate fell through': return t('Rate fell through')
  }
}

export function CancelLoadModal({ open, onClose, load, onSaved }: {
  open: boolean; onClose: () => void; load: ApiLoad; onSaved: (l: ApiLoad) => void
}) {
  const [reason, setReason] = useState('')
  const [tonu, setTonu] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { if (open) { setReason(''); setTonu(''); setError(null) } }, [open])
  const truckSent = STEPS.indexOf(load.status as typeof STEPS[number]) >= STEPS.indexOf('dispatched')

  async function save() {
    if (reason.trim().length < 3) { setError(t('Give a short reason, so the team knows why.')); return }
    setBusy(true); setError(null)
    try {
      onSaved(await api.cancelLoad(load.id, reason.trim(), numOrNull(tonu)))
      onClose()
    } catch (e) {
      setError(errText(e, t('Could not cancel the load. Try again.')))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open} onClose={onClose}
      title={t('Cancel this load?')}
      subtitle={load.driver_name && truckSent ? t('{name} gets a message that it is off.', { name: load.driver_name }) : t('It stays in your records, marked cancelled.')}
      footer={<>
        <button onClick={onClose} className={btn.secondary}>{t('Keep the load')}</button>
        <button onClick={save} disabled={busy} className={btn.danger}>{busy ? t('Cancelling…') : t('Cancel load')}</button>
      </>}
    >
      <div className="px-6 py-5 space-y-4">
        <FormError text={error} />
        <div className="flex flex-wrap gap-2">
          {CANCEL_REASONS.map(r => {
            const label = cancelReasonLabel(r)
            return (
              <button key={r} onClick={() => setReason(label)}
                className={cn('h-9 px-3 rounded-full border text-[14px]', reason === label ? 'border-accent bg-accent/10 text-accent' : 'border-border text-t-muted hover:bg-raised')}>
                {label}
              </button>
            )
          })}
        </div>
        <Field label={t('Reason')}>
          <input className={inputCls} value={reason} onChange={e => setReason(e.target.value)} />
        </Field>
        {truckSent && (
          <Field label={t('Truck order not used fee')} hint={t('If the broker agreed to pay for cancelling after the truck was sent.')}>
            <input className={inputCls} inputMode="decimal" value={tonu} onChange={e => setTonu(e.target.value)} placeholder="0.00" />
          </Field>
        )}
      </div>
    </Modal>
  )
}
