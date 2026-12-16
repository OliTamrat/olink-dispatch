'use client'

import { tone, alpha } from '@/lib/palette'
import { useEffect, useMemo, useState, useCallback } from 'react'
import { Plus, Printer, Trash2, X, Check, CalendarDays, Sparkles, Loader2, Fuel, FileText, Search, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useScrollLock } from '@/lib/scrollLock'
import { ListCard, Toolbar, Chips, GroupHeader, EmptyState, ErrorBanner, SkeletonRows, optionsFrom, dateWindowOptions, inWindow, matches } from '@/components/ListKit'
import { PageHeader, SectionLabel, Panel, StatRow, StatusDot, Avatar, btn } from '@/components/ui'
import { api, fuelFromPay, type ApiDriver, type ApiSettlement, type SettlementLoad, type SettlementDeduction, type StaffRole } from '@/lib/api'
import StaffPayroll from '@/components/StaffPayroll'
import { driverSettlementStatement, type StatementCompany } from '@/lib/payStatement'
import { t, dateLocale } from '@/lib/i18n'

// ── Types ─────────────────────────────────────────────────────────────────────

type LoadLine = SettlementLoad
type DeductionLine = SettlementDeduction

interface Settlement {
  id: string
  driverName: string
  driverPhone: string
  truckUnit: string
  carrierName: string
  periodStart: string
  periodEnd: string
  loads: LoadLine[]
  deductions: DeductionLine[]
  createdAt: string
  status: 'draft' | 'finalized'
  notes?: string | null
  taxIdMasked?: string | null
}

// ── API ↔ Local mapping ───────────────────────────────────────────────────────

function fromApi(s: ApiSettlement): Settlement {
  return {
    id: s.id,
    driverName: s.driver_name,
    driverPhone: s.driver_phone ?? '',
    truckUnit: s.truck_unit ?? '',
    carrierName: s.carrier_name ?? '',
    periodStart: s.period_start,
    periodEnd: s.period_end,
    loads: (s.loads ?? []) as LoadLine[],
    deductions: (s.deductions ?? []) as DeductionLine[],
    createdAt: s.created_at ?? '',
    status: (s.status as 'draft' | 'finalized') ?? 'draft',
    notes: s.notes,
    taxIdMasked: s.driver_tax_id_masked ?? null,
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function uid() { return Math.random().toString(36).slice(2, 10) }

function fmtDate(iso: string) {
  if (!iso) return ''
  const [y, m, d] = iso.split('-')
  return `${m}/${d}/${y.slice(2)}`
}

function fmtMoney(n: number) {
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
}

function calcGross(loads: LoadLine[]) {
  return loads.reduce((s, l) => s + (l.amount || 0), 0)
}
function calcDeductions(ded: DeductionLine[]) {
  return ded.reduce((s, d) => s + (d.amount || 0), 0)
}

const emptySettlement = (): Omit<Settlement, 'id' | 'createdAt'> => ({
  driverName: '',
  driverPhone: '',
  truckUnit: '',
  carrierName: '',
  periodStart: '',
  periodEnd: '',
  loads: [{ id: uid(), route: '', pickDate: '', delDate: '', amount: 0 }],
  deductions: [
    { id: uid(), label: 'Dispatch Fee', amount: 0 },
    { id: uid(), label: 'Fuel',         amount: 0 },
  ],
  status: 'draft',
})

// ── Print function ─────────────────────────────────────────────────────────────

function printSettlement(s: Settlement, company: StatementCompany) {
  // Same Lyft-style statement as the driver app and dispatch app (src/lib/payStatement.ts).
  const html = driverSettlementStatement({
    id: s.id,
    period_start: s.periodStart,
    period_end: s.periodEnd,
    loads: s.loads,
    deductions: s.deductions,
    gross_pay: calcGross(s.loads),
    net_pay: calcGross(s.loads) - calcDeductions(s.deductions),
    status: s.status,
    notes: s.notes,
    truck_unit: s.truckUnit,
    driver_name: s.driverName,
    driver_phone: s.driverPhone,
    tax_id_masked: s.taxIdMasked,
  }, { ...company, name: company.name || s.carrierName })

  const printBar = `<div id="pbar" style="background:#111;color:#fff;padding:10px 20px;display:flex;gap:10px;align-items:center;font-family:'IBM Plex Sans','Segoe UI',system-ui,sans-serif;border-bottom:1px solid #333;"><span style="flex:1;font-weight:700;font-size:13px;">Settlement Preview</span><button onclick="window.print()" style="padding:7px 16px;background:#06b6d4;color:#000;border:none;border-radius:6px;font-weight:700;cursor:pointer;font-size:12px;">Print, save as PDF or share</button><button onclick="window.close()" style="padding:7px 14px;background:#333;color:#aaa;border:none;border-radius:6px;cursor:pointer;font-size:12px;">Close</button></div>`
  const fullHtml = html.replace('<style>', '<style>@media print { #pbar { display:none!important; } }\n  ')
  const w = window.open('', '_blank', 'width=900,height=750')
  if (!w) return
  // The bar goes inside <body>: written before <!DOCTYPE> it put the page in quirks mode.
  w.document.write(fullHtml.replace('<body>', `<body>${printBar}`))
  w.document.close()
}

/** "Sep 28 – Oct 4"; the year is added only when the period is not this year. */
function fmtRange(start: string, end: string) {
  if (!start && !end) return t('No period set')
  const day = (iso: string) =>
    iso ? new Date(`${iso}T12:00:00`).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' }) : '—'
  const yr = (end || start).slice(0, 4)
  const tail = yr && yr !== String(new Date().getFullYear()) ? `, ${yr}` : ''
  return `${day(start)} – ${day(end)}${tail}`
}

function initialsOf(name: string) {
  return (name || '?').split(/\s+/).filter(Boolean).map(n => n[0]).join('').slice(0, 2).toUpperCase() || '?'
}

const netOf = (s: { loads: LoadLine[]; deductions: DeductionLine[] }) => calcGross(s.loads) - calcDeductions(s.deductions)

// ── Editor parts ──────────────────────────────────────────────────────────────

/** Quiet input that sits inside a label/value row; the row is the frame. */
const fieldCls =
  'dark:[color-scheme:dark] h-9 w-full rounded-md border border-transparent bg-transparent px-2.5 text-[15.5px] text-t-primary placeholder:text-subtle ' +
  'hover:bg-raised/60 focus:bg-surface focus:border-accent/50 focus:outline-none transition-colors'

/** Input on its own (line items): a hairline box. */
const boxCls =
  'dark:[color-scheme:dark] h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[15px] text-t-primary placeholder:text-subtle ' +
  'focus:border-accent/50 focus:outline-none transition-colors'

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[132px_minmax(0,1fr)] items-center gap-3 px-4 py-1.5 min-h-[48px]">
      <span className="text-[14.5px] text-t-subtle">{label}</span>
      {children}
    </div>
  )
}

function TotalRow({ label, value, tone: color, big }: { label: string; value: string; tone?: string; big?: boolean }) {
  return (
    <div className={cn('flex items-baseline justify-between gap-3 px-4', big ? 'py-4' : 'py-3')}>
      <span className={cn(big ? 'text-[15.5px] font-medium text-t-primary' : 'text-[14.5px] text-t-subtle')}>{label}</span>
      <span
        className={cn('font-display tabular-nums', big ? 'text-[34px] leading-none' : 'text-[19.5px] text-t-primary')}
        style={color ? { color } : undefined}
      >
        {value}
      </span>
    </div>
  )
}

// ── Settlement form ───────────────────────────────────────────────────────────

function SettlementForm({
  initial, drivers, onSave, onCancel, onView, saving,
}: {
  initial: Omit<Settlement, 'id' | 'createdAt'>
  drivers: ApiDriver[]
  onSave: (s: Omit<Settlement, 'id' | 'createdAt'>) => void
  onCancel: () => void
  /** Opens the saved statement to print, save as PDF or share. Only for saved ones. */
  onView?: () => void
  saving?: boolean
}) {
  const [form, setForm] = useState(initial)
  const [selectedDriverId, setSelectedDriverId] = useState('')
  const [autoFilling, setAutoFilling] = useState(false)
  const [fuelCard, setFuelCard] = useState<{ total: number; count: number } | null>(null)
  const [fuelCardAdded, setFuelCardAdded] = useState(false)
  const [warnings, setWarnings] = useState<string[]>([])
  /** How the driver is paid when it isn't a dispatch fee, from the last auto-fill. */
  const [payNote, setPayNote] = useState<{ label: string; loadGross: number } | null>(null)
  /** Fleet-card fuel the company pays for this driver: shown, never deducted. */
  const [companyFuel, setCompanyFuel] = useState<number | null>(null)

  const set = (k: keyof typeof form, v: unknown) => setForm(f => ({ ...f, [k]: v }))

  // If driver selected from dropdown, autofill name/phone + fetch fleet card charges
  function selectDriver(driverId: string) {
    setSelectedDriverId(driverId)
    setFuelCard(null); setFuelCardAdded(false); setWarnings([]); setPayNote(null); setCompanyFuel(null)
    const d = drivers.find(d => d.id === driverId)
    if (d) {
      setForm(f => ({ ...f, driverName: d.full_name, driverPhone: d.phone }))
    }
    // A driver whose fuel the company pays never gets the offer to deduct it.
    const fuelOffPay = !d || fuelFromPay(d.pay_type, d.fuel_from_pay)
    if (driverId) {
      api.fuelCardCharges(driverId, form.periodStart || undefined, form.periodEnd || undefined)
        .then(r => {
          if (r.count <= 0) return
          if (fuelOffPay) setFuelCard({ total: r.total, count: r.count })
          else setCompanyFuel(r.total)
        })
        .catch(() => {})
    }
  }

  function addFuelCardDeduction() {
    if (!fuelCard) return
    set('deductions', [
      ...form.deductions,
      { id: uid(), label: 'Fleet Card Fuel', amount: fuelCard.total },
    ])
    setFuelCardAdded(true)
  }

  // Auto-fill shows as soon as a driver is selected; dates default to the last 7 days
  function lastSevenDays(): { start: string; end: string } {
    const fmt = (d: Date) => d.toISOString().slice(0, 10)
    const end = new Date()
    const start = new Date()
    start.setDate(end.getDate() - 6)
    return { start: fmt(start), end: fmt(end) }
  }

  const canAutoFill = !!selectedDriverId

  async function autoFill() {
    if (!selectedDriverId) return
    setAutoFilling(true)
    try {
      // If no dates set, default to last 7 days
      let start = form.periodStart
      let end   = form.periodEnd
      if (!start || !end) {
        const wk = lastSevenDays()
        start = wk.start
        end   = wk.end
        setForm(f => ({ ...f, periodStart: start, periodEnd: end }))
      }
      const suggestion = await api.settlements.suggest(selectedDriverId, start, end)
      setForm(f => ({
        ...f,
        periodStart: start,
        periodEnd:   end,
        driverName:  suggestion.driver_name,
        driverPhone: suggestion.driver_phone || f.driverPhone,
        loads:       suggestion.loads.length > 0 ? suggestion.loads : f.loads,
        deductions:  suggestion.deductions.length > 0 ? suggestion.deductions : f.deductions,
      }))
      setWarnings(suggestion.warnings ?? [])
      setPayNote(suggestion.pay_label
        ? { label: suggestion.pay_label, loadGross: suggestion.load_gross ?? 0 }
        : null)
      // The suggestion already carries actual fleet-card fuel as its own line.
      // Adding it again from the Fleet Card card would charge the driver twice.
      if ((suggestion.fuel?.total ?? 0) > 0) {
        if (suggestion.fuel_deducted === false) {
          setFuelCard(null)
          setCompanyFuel(suggestion.fuel.total)
        } else {
          setFuelCard({ total: suggestion.fuel.total, count: suggestion.fuel.count })
          setFuelCardAdded(true)
          setCompanyFuel(null)
        }
      }
    } catch (e) {
      alert(t('Auto-fill failed: {error}', { error: (e as Error).message }))
    } finally {
      setAutoFilling(false)
    }
  }

  // Load lines
  function addLoad() {
    set('loads', [...form.loads, { id: uid(), route: '', pickDate: '', delDate: '', amount: 0 }])
  }
  function updateLoad(id: string, k: keyof LoadLine, v: string | number) {
    set('loads', form.loads.map(l => l.id === id ? { ...l, [k]: v } : l))
  }
  function removeLoad(id: string) {
    set('loads', form.loads.filter(l => l.id !== id))
  }

  // Deduction lines
  function addDeduction() {
    set('deductions', [...form.deductions, { id: uid(), label: '', amount: 0 }])
  }
  function updateDed(id: string, k: keyof DeductionLine, v: string | number) {
    set('deductions', form.deductions.map(d => d.id === id ? { ...d, [k]: v } : d))
  }
  function removeDed(id: string) {
    set('deductions', form.deductions.filter(d => d.id !== id))
  }

  const gross  = calcGross(form.loads)
  const totDed = calcDeductions(form.deductions)
  const net    = gross - totDed

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto px-6 pt-5 pb-8">

        {/* Statement header — who this is for, at a glance */}
        <div className="flex items-center gap-3">
          <Avatar initials={initialsOf(form.driverName)} ring={form.driverName ? tone.accent : undefined} size={40} />
          <div className="min-w-0 flex-1">
            <p className="font-display text-[24px] leading-tight text-t-primary truncate">
              {form.driverName || t('Select a driver')}
            </p>
            <p className="text-[14.5px] text-t-subtle truncate mt-0.5">
              {[form.driverPhone, form.truckUnit ? t('Unit {unit}', { unit: form.truckUnit }) : null, form.periodStart || form.periodEnd ? fmtRange(form.periodStart, form.periodEnd) : null]
                .filter(Boolean).join(' · ') || t('No phone or period yet')}
            </p>
          </div>
          {/* A quiet pill, like the header's round buttons: the statement is one
              tap away without a full-width box shouting over the form. */}
          {onView && (
            <button
              type="button"
              onClick={onView}
              aria-label={t('View, print or share statement')}
              title={t('View, print, save as PDF or share')}
              className="shrink-0 inline-flex items-center gap-1.5 h-9 pl-3 pr-3.5 rounded-full border border-border bg-card/40 text-[14px] font-medium text-t-primary hover:bg-raised transition-colors"
            >
              <FileText size={14} className="text-accent" /> {t('Statement')}
            </button>
          )}
        </div>

        {/* AI auto-fill — appears as soon as a driver is selected */}
        {canAutoFill && (
          <button type="button" onClick={autoFill} disabled={autoFilling} className={cn(btn.ghost, 'w-full mt-5')}>
            {autoFilling
              ? <><Loader2 size={14} className="animate-spin" /> {t('Pulling loads from the database…')}</>
              : <><Sparkles size={14} /> {t("Auto-fill this period's loads and suggest deductions")}</>}
          </button>
        )}

        <SectionLabel className="mt-6">{t('Driver')}</SectionLabel>
        <Panel>
          <Field label={t('Driver')}>
            {drivers.length > 0 ? (
              <select className={fieldCls} defaultValue="" onChange={e => selectDriver(e.target.value)}>
                <option value="">{form.driverName ? t('{name} (choose to refill)', { name: form.driverName }) : t('Select driver…')}</option>
                {drivers.map(d => (
                  <option key={d.id} value={d.id}>{d.full_name}</option>
                ))}
              </select>
            ) : (
              <input className={fieldCls} placeholder={t('Driver name')}
                value={form.driverName} onChange={e => set('driverName', e.target.value)} />
            )}
          </Field>
          <Field label={t('Phone')}>
            <input className={fieldCls} placeholder="+1 (xxx) xxx-xxxx"
              value={form.driverPhone} onChange={e => set('driverPhone', e.target.value)} />
          </Field>
          <Field label={t('Truck unit')}>
            <input className={cn(fieldCls, 'font-mono')} placeholder={t('e.g. {n}', { n: '1616' })}
              value={form.truckUnit} onChange={e => set('truckUnit', e.target.value)} />
          </Field>
          <Field label={t('Carrier')}>
            <input className={fieldCls} placeholder="Nehm Trucking LLC"
              value={form.carrierName} onChange={e => set('carrierName', e.target.value)} />
          </Field>
        </Panel>

        <SectionLabel className="mt-6">{t('Pay period')}</SectionLabel>
        <Panel>
          {(['periodStart', 'periodEnd'] as const).map((field, i) => (
            <Field key={field} label={i === 0 ? t('From') : t('To')}>
              <div className="relative">
                <input
                  id={`date-${field}`}
                  type="date"
                  className={cn(fieldCls, 'pr-9 [&::-webkit-calendar-picker-indicator]:hidden')}
                  value={form[field]}
                  onChange={e => set(field, e.target.value)}
                />
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label={t('Open calendar')}
                  onClick={() => (document.getElementById(`date-${field}`) as HTMLInputElement | null)?.showPicker()}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-t-subtle hover:text-accent transition-colors"
                >
                  <CalendarDays size={15} />
                </button>
              </div>
            </Field>
          ))}
          {/* Quick periods — the same three the mobile app offers */}
          <div className="px-4 py-3">
            <div className="grid grid-cols-3 p-[3px] rounded-xl bg-surface border border-border">
              {([
                { l: t('This week'), back: 6,  endOffset: 0 },
                { l: t('Last week'), back: 6,  endOffset: 7 },
                { l: t('Two weeks'), back: 13, endOffset: 0 },
              ] as const).map(q => (
                <button
                  key={q.l} type="button"
                  onClick={() => {
                    const fmt = (d: Date) => d.toISOString().slice(0, 10)
                    const end = new Date(Date.now() - q.endOffset * 86400000)
                    const start = new Date(end.getTime() - q.back * 86400000)
                    set('periodStart', fmt(start))
                    set('periodEnd', fmt(end))
                  }}
                  className="py-1.5 rounded-[9px] text-[14.5px] text-t-subtle hover:bg-raised hover:text-t-primary transition-colors"
                >
                  {q.l}
                </button>
              ))}
            </div>
          </div>
        </Panel>

        {/* Anything the settlement could not compute — e.g. a driver with no
            commission rate on file, so no dispatch fee was charged. Shown rather
            than silently substituting a default rate. */}
        {warnings.length > 0 && (
          <div className="mt-4 rounded-xl border px-4 py-3 space-y-1"
            style={{ background: alpha(tone.warning, 0.07), borderColor: alpha(tone.warning, 0.3) }}>
            {warnings.map((w, i) => (
              <p key={i} className="flex gap-2 text-[14.5px] leading-relaxed" style={{ color: tone.warning }}>
                <span className="mt-[7px] w-[6px] h-[6px] rounded-full shrink-0" style={{ background: tone.warning }} />
                {w}
              </p>
            ))}
          </div>
        )}

        <SectionLabel className="mt-6" action={t('Add load')} onAction={addLoad}>{t('Loads · {n}', { n: form.loads.length })}</SectionLabel>
        <Panel>
          {form.loads.map((l, i) => (
            <div key={l.id} className="px-4 py-3 space-y-2">
              <div className="grid gap-2 items-center" style={{ gridTemplateColumns: 'minmax(0,1fr) 104px 28px' }}>
                <input className={boxCls} placeholder={t('Load {n} route, e.g. Sterling VA → York PA', { n: i + 1 })} aria-label={t('Route')}
                  value={l.route} onChange={e => updateLoad(l.id, 'route', e.target.value)} />
                <input type="number" className={cn(boxCls, 'text-right tabular-nums')} placeholder="$0" aria-label={t('Amount')}
                  value={l.amount || ''} onChange={e => updateLoad(l.id, 'amount', parseFloat(e.target.value) || 0)} />
                <button type="button" onClick={() => removeLoad(l.id)} aria-label={t('Remove load')}
                  className="flex items-center justify-center h-8 rounded-md text-t-subtle hover:text-danger hover:bg-raised transition-colors">
                  <X size={14} />
                </button>
              </div>
              {/* One date per line on phones so the fields never run past the panel edge. */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pr-[36px]">
                <label className="flex items-center gap-2">
                  <span className="w-[68px] shrink-0 text-[13.5px] text-t-subtle">{t('Picked up')}</span>
                  <input type="date" className={cn(boxCls, 'min-w-0 flex-1')}
                    value={l.pickDate} onChange={e => updateLoad(l.id, 'pickDate', e.target.value)} />
                </label>
                <label className="flex items-center gap-2">
                  <span className="w-[68px] shrink-0 text-[13.5px] text-t-subtle">{t('Delivered')}</span>
                  <input type="date" className={cn(boxCls, 'min-w-0 flex-1')}
                    value={l.delDate} onChange={e => updateLoad(l.id, 'delDate', e.target.value)} />
                </label>
              </div>
            </div>
          ))}
          {form.loads.length === 0 && (
            <p className="px-4 py-4 text-[14.5px] text-t-subtle">{t('No loads on this statement. Add one, or auto-fill from the period.')}</p>
          )}
          <TotalRow label={t('Gross pay')} value={fmtMoney(gross)} />
        </Panel>
        {payNote && (
          <p className="mt-3 px-1 text-[14px] text-t-muted">
            {t('Paid {label}. Each line is their pay, from loads that paid {amount} in all.', { label: payNote.label, amount: fmtMoney(payNote.loadGross) })}
          </p>
        )}
        {companyFuel !== null && (
          <p className="mt-3 px-1 flex items-center gap-1.5 text-[14px] text-t-muted">
            <Fuel size={13} className="shrink-0" style={{ color: tone.info }} />
            {t('The company pays this driver’s fleet-card fuel ({amount}), so it isn’t taken off their pay.', { amount: fmtMoney(companyFuel) })}
          </p>
        )}

        {/* Fleet card charges — fetched when a driver is selected */}
        {fuelCard && !fuelCardAdded && (
          <Panel className="mt-4">
            <div className="flex items-center gap-3 px-4 py-3">
              <Fuel size={16} className="shrink-0" style={{ color: tone.info }} />
              <div className="min-w-0 flex-1">
                <p className="text-[15.5px] font-medium text-t-primary">
                  {fuelCard.count > 1 ? t('Fleet card · {n} fill-ups', { n: fuelCard.count }) : t('Fleet card · 1 fill-up')}
                </p>
                <p className="text-[14px] text-t-subtle">{t('{amount} logged by the driver this period', { amount: fmtMoney(fuelCard.total) })}</p>
              </div>
              <button type="button" onClick={addFuelCardDeduction} className={cn(btn.secondary, 'h-8 px-3 text-[14.5px]')}>
                <Plus size={13} /> {t('Add as deduction')}
              </button>
            </div>
          </Panel>
        )}
        {fuelCard && fuelCardAdded && (
          <p className="mt-3 px-1 flex items-center gap-1.5 text-[14px]" style={{ color: tone.success }}>
            <Check size={13} /> {t('Fleet card fuel ({amount}) is in the deductions', { amount: fmtMoney(fuelCard.total) })}
          </p>
        )}

        <SectionLabel className="mt-6" action={t('Add deduction')} onAction={addDeduction}>{t('Deductions')}</SectionLabel>
        <Panel>
          {form.deductions.map(d => (
            <div key={d.id} className="grid gap-2 items-center px-4 py-2" style={{ gridTemplateColumns: 'minmax(0,1fr) 104px 28px' }}>
              <input className={boxCls} placeholder={t('Description, e.g. Fuel')}
                value={d.label} onChange={e => updateDed(d.id, 'label', e.target.value)} />
              <input type="number" className={cn(boxCls, 'text-right tabular-nums')} placeholder="$0" aria-label={t('Deduction amount')}
                value={d.amount || ''} onChange={e => updateDed(d.id, 'amount', parseFloat(e.target.value) || 0)} />
              <button type="button" onClick={() => removeDed(d.id)} aria-label={t('Remove deduction')}
                className="flex items-center justify-center h-8 rounded-md text-t-subtle hover:text-danger hover:bg-raised transition-colors">
                <X size={14} />
              </button>
            </div>
          ))}
          {form.deductions.length === 0 && (
            <p className="px-4 py-4 text-[14.5px] text-t-subtle">{t('No deductions.')}</p>
          )}
          <TotalRow label={t('Total deductions')} value={`(${fmtMoney(totDed)})`} tone={totDed > 0 ? tone.error : undefined} />
        </Panel>

        <SectionLabel className="mt-6">{t('Summary')}</SectionLabel>
        <Panel>
          <TotalRow label={t('Gross pay')} value={fmtMoney(gross)} />
          <TotalRow label={t('Deductions')} value={`(${fmtMoney(totDed)})`} />
          <TotalRow label={t('Net pay')} value={fmtMoney(net)} tone={net < 0 ? tone.error : tone.success} big />
        </Panel>
        {gross === 0 && (
          <p className="mt-2 px-1 flex items-center gap-1.5 text-[14px]" style={{ color: tone.warning }}>
            <span className="w-[7px] h-[7px] rounded-full" style={{ background: tone.warning }} />
            {t('Nothing earned on this statement yet. Check the loads before finalizing.')}
          </p>
        )}
      </div>

      {/* Footer actions — one filled button */}
      <div className="shrink-0 border-t border-border px-6 py-4 flex items-center gap-2 bg-surface">
        <button type="button" onClick={onCancel} className={cn(btn.secondary, 'hidden sm:inline-flex')}>{t('Cancel')}</button>
        <span className="flex-1" />
        <button type="button" onClick={() => onSave({ ...form, status: 'draft' })} disabled={saving} className={cn(btn.secondary, 'whitespace-nowrap')}>
          {saving ? t('Saving…') : t('Save draft')}
        </button>
        <button type="button" onClick={() => onSave({ ...form, status: 'finalized' })} disabled={saving} className={btn.primary}>
          <Check size={15} /> {saving ? t('Saving…') : t('Finalize')}
        </button>
      </div>
    </div>
  )
}

// ── Slide-out frame ───────────────────────────────────────────────────────────

function FormPanel({ open, onClose, eyebrow, title, children }: {
  open: boolean; onClose: () => void; eyebrow: string; title: string; children: React.ReactNode
}) {
  useScrollLock(open)
  // Escape closes the panel. Without it the only way out is a mouse click on the
  // backdrop or the X, which strands anyone working from the keyboard.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null
  return (
    <>
      <button type="button" aria-label={t('Close panel')} tabIndex={-1}
        className="fixed inset-0 bg-black/50 backdrop-blur-[2px] z-[9998] cursor-default animate-backdrop-in" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label={title}
        className="fixed right-0 top-0 h-screen w-full max-w-[680px] bg-bg border-l border-border z-[9999] flex flex-col shadow-2xl animate-panel-in">
        <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-4 border-b border-border shrink-0">
          <div className="min-w-0">
            <p className="eyebrow mb-1.5">{eyebrow}</p>
            <h2 className="font-display text-[29px] leading-tight text-t-primary truncate">{title}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label={t('Close panel')}
            className="mt-1 p-1.5 rounded-md text-t-subtle hover:text-t-primary hover:bg-raised transition-colors">
            <X size={18} />
          </button>
        </div>
        <div className="flex-1 overflow-hidden flex flex-col">
          {children}
        </div>
      </div>
    </>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────

/** A settlement with nothing earned on it is worth a second look, draft or not. */
const needsLook = (s: Settlement) => calcGross(s.loads) === 0

type StatusKey = 'all' | 'draft' | 'finalized' | 'check'
const STATUS_LABEL: Record<StatusKey, string> = {
  all: 'All', draft: 'Drafts', finalized: 'Finalized', check: 'Needs a look',
}
type SortKey = 'period' | 'status' | 'net' | 'driver' | 'oldest'
type Group = 'check' | 'draft' | 'finalized'
const GROUP_ORDER: Group[] = ['check', 'draft', 'finalized']
const GROUP_LABEL: Record<Group, string> = { check: 'Needs a look', draft: 'Drafts', finalized: 'Finalized' }
const GROUP_COLOR: Record<Group, string> = { check: tone.warning, draft: tone.muted, finalized: tone.success }
const groupOf = (s: Settlement): Group => (needsLook(s) ? 'check' : s.status === 'finalized' ? 'finalized' : 'draft')
const periodKey = (s: Settlement) => `${s.periodStart}|${s.periodEnd}`
/** Noon on the period's last day, so the date window doesn't slip a day across time zones. */
const periodEndIso = (s: Settlement) => (s.periodEnd ? `${s.periodEnd}T12:00:00` : null)

export default function PayrollPage() {
  const [settlements, setSettlements] = useState<Settlement[]>([])
  const [loaded,      setLoaded]      = useState(false)
  const [failed,      setFailed]      = useState(false)
  const [drivers,     setDrivers]     = useState<ApiDriver[]>([])
  const [carrierName, setCarrierName] = useState('')
  const [company,     setCompany]     = useState<StatementCompany>({ name: '', address: null, phone: null, email: null, mc_number: null, dot_number: null })
  const [showForm,    setShowForm]    = useState(false)
  const [editing,     setEditing]     = useState<Settlement | null>(null)
  const [saving,      setSaving]      = useState(false)
  const [view,        setView]        = useState<'drivers' | 'staff'>('drivers')
  const [myRole,      setMyRole]      = useState<StaffRole | null>(null)
  const [status,      setStatus]      = useState<StatusKey>('all')
  const [driverF,     setDriverF]     = useState('')
  const [periodF,     setPeriodF]     = useState('')
  const [when,        setWhen]        = useState('')
  const [sort,        setSort]        = useState<SortKey>('period')
  const [search,      setSearch]      = useState('')

  const loadSettlements = useCallback(() => {
    setLoaded(false)
    api.settlements.list()
      .then(list => { setSettlements(list.map(fromApi)); setFailed(false) })
      .catch(() => setFailed(true))
      .finally(() => setLoaded(true))
  }, [])

  useEffect(() => {
    loadSettlements()
    api.drivers().then(setDrivers).catch(() => {})
    api.me().then(me => { setCarrierName(me.carrier_name || ''); setMyRole(me.role) }).catch(() => {})
    api.carrier.get().then(c => setCompany({
      name: c.name, address: c.address, phone: c.contact_phone, email: c.contact_email,
      mc_number: c.mc_number, dot_number: c.dot_number,
    })).catch(() => {})
  }, [loadSettlements])

  const save = useCallback(async (data: Omit<Settlement, 'id' | 'createdAt'>) => {
    setSaving(true)
    try {
      const body = {
        driver_name:  data.driverName,
        driver_phone: data.driverPhone || undefined,
        truck_unit:   data.truckUnit   || undefined,
        carrier_name: data.carrierName || undefined,
        period_start: data.periodStart,
        period_end:   data.periodEnd,
        loads:        data.loads,
        deductions:   data.deductions,
        gross_pay:    calcGross(data.loads),
        net_pay:      calcGross(data.loads) - calcDeductions(data.deductions),
        status:       data.status,
      }
      if (editing) {
        const updated = await api.settlements.update(editing.id, body)
        setSettlements(prev => prev.map(s => s.id === editing.id ? fromApi(updated) : s))
      } else {
        const created = await api.settlements.create(body)
        setSettlements(prev => [fromApi(created), ...prev])
      }
      setShowForm(false)
      setEditing(null)
    } catch (e) {
      alert(t('Save failed: {error}', { error: (e as Error).message }))
    } finally {
      setSaving(false)
    }
  }, [editing])

  async function del(id: string) {
    if (!confirm(t('Delete this settlement?'))) return
    try {
      await api.settlements.delete(id)
      setSettlements(prev => prev.filter(s => s.id !== id))
    } catch (e) {
      alert(t('Delete failed: {error}', { error: (e as Error).message }))
    }
  }

  const closeForm = useCallback(() => { setShowForm(false); setEditing(null) }, [])
  const openNew = () => { setEditing(null); setShowForm(true) }
  const openOne = (s: Settlement) => { setEditing(s); setShowForm(true) }
  const printOne = (s: Settlement) => printSettlement(s, { ...company, name: company.name || carrierName })

  const formInitial = editing
    ? { driverName: editing.driverName, driverPhone: editing.driverPhone, truckUnit: editing.truckUnit,
        carrierName: editing.carrierName || carrierName,
        periodStart: editing.periodStart, periodEnd: editing.periodEnd,
        loads: editing.loads, deductions: editing.deductions, status: editing.status }
    : { ...emptySettlement(), carrierName }

  // Header numbers come from every settlement, whatever is filtered.
  const finalized = settlements.filter(s => s.status === 'finalized')
  const drafts    = settlements.filter(s => s.status === 'draft')
  const netPaid   = finalized.reduce((sum, s) => sum + netOf(s), 0)
  const grossPaid = finalized.reduce((sum, s) => sum + calcGross(s.loads), 0)
  const money0    = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })

  // Everything but the status chip, so the chip counts answer "how many of these are drafts?".
  const narrowed = useMemo(() => settlements.filter(s =>
    (!driverF || (driverF === '__none' ? !s.driverName : s.driverName === driverF)) &&
    (!periodF || periodKey(s) === periodF) &&
    inWindow(periodEndIso(s), when) &&
    matches(search, s.driverName, s.truckUnit, s.driverPhone, s.periodStart, s.periodEnd, fmtRange(s.periodStart, s.periodEnd)),
  ), [settlements, driverF, periodF, when, search])

  const counts = useMemo(() => {
    const c: Record<StatusKey, number> = { all: narrowed.length, draft: 0, finalized: 0, check: 0 }
    for (const s of narrowed) { c[s.status === 'finalized' ? 'finalized' : 'draft']++; if (needsLook(s)) c.check++ }
    return c
  }, [narrowed])

  const filtered = useMemo(() => {
    const out = narrowed.filter(s => status === 'all' || (status === 'check' ? needsLook(s) : (s.status === 'finalized' ? 'finalized' : 'draft') === status))
    const newest = (a: Settlement, b: Settlement) =>
      (b.periodEnd || '').localeCompare(a.periodEnd || '') || (b.periodStart || '').localeCompare(a.periodStart || '')
    const byName = (a: Settlement, b: Settlement) => (a.driverName || '~').localeCompare(b.driverName || '~')
    const by: Record<SortKey, (a: Settlement, b: Settlement) => number> = {
      period: (a, b) => newest(a, b) || byName(a, b),
      status: (a, b) => GROUP_ORDER.indexOf(groupOf(a)) - GROUP_ORDER.indexOf(groupOf(b)) || newest(a, b) || byName(a, b),
      net:    (a, b) => netOf(b) - netOf(a),
      driver: (a, b) => byName(a, b) || newest(a, b),
      oldest: (a, b) => -newest(a, b) || byName(a, b),
    }
    return [...out].sort(by[sort])
  }, [narrowed, status, sort])

  const driverOpts = useMemo(() => {
    const o = optionsFrom(settlements, s => s.driverName, t('All drivers'))
    if (settlements.some(s => !s.driverName)) o.splice(1, 0, { value: '__none', label: t('Unnamed driver') })
    return o
  }, [settlements])
  // Pay periods, newest first.
  const periodOpts = useMemo(() => {
    const seen = new Map<string, Settlement>()
    for (const s of settlements) if (!seen.has(periodKey(s))) seen.set(periodKey(s), s)
    return [
      { value: '', label: t('All pay periods') },
      ...Array.from(seen.values())
        .sort((a, b) => (b.periodEnd || '').localeCompare(a.periodEnd || ''))
        .map(s => ({ value: periodKey(s), label: fmtRange(s.periodStart, s.periodEnd) })),
    ]
  }, [settlements])
  const windowOpts = dateWindowOptions().filter(o => o.value !== 'next7' && o.value !== 'today')

  function clearAll() {
    setStatus('all'); setDriverF(''); setPeriodF(''); setWhen(''); setSearch('')
  }

  // Group headers for the two grouped orders: by pay period, or by status.
  const rows: ({ kind: 'group'; key: string; label: string; n: number; color?: string } | { kind: 'row'; s: Settlement })[] = []
  if (sort === 'period' || sort === 'status') {
    const keyOf = (s: Settlement) => (sort === 'period' ? periodKey(s) : groupOf(s))
    let last: string | null = null
    for (const s of filtered) {
      const k = keyOf(s)
      if (k !== last) {
        const g = groupOf(s)
        rows.push(sort === 'period'
          ? { kind: 'group', key: k, label: fmtRange(s.periodStart, s.periodEnd), n: filtered.filter(x => keyOf(x) === k).length }
          : { kind: 'group', key: k, label: t(GROUP_LABEL[g]) /* i18n-ok */, n: filtered.filter(x => keyOf(x) === k).length, color: GROUP_COLOR[g] })
        last = k
      }
      rows.push({ kind: 'row', s })
    }
  } else {
    for (const s of filtered) rows.push({ kind: 'row', s })
  }

  const statusChips = (Object.keys(STATUS_LABEL) as StatusKey[])
    .filter(k => k !== 'check' || counts.check > 0 || status === 'check')
    .map(k => ({ key: k, label: t(STATUS_LABEL[k]) /* i18n-ok */, count: counts[k] }))

  const filteredNet = filtered.reduce((sum, s) => sum + netOf(s), 0)
  const manages = myRole === 'owner' || myRole === 'accountant'

  return (
    <div>
      <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1400px]">

        <PageHeader
          eyebrow={view === 'drivers' ? t('Drivers · settlements') : t('Office staff · pay stubs')}
          title={t('Payroll')}
          subtitle={view === 'drivers'
            ? t('Weekly settlement statements for your drivers: loads in, deductions out, net pay.')
            : manages
              ? t('Weekly pay for dispatchers and office staff: salary, hours, commission on loads, bonuses.')
              : t('Your pay stubs from the company.')}
          right={view === 'drivers'
            ? <>
                <button type="button" onClick={loadSettlements} disabled={!loaded} className={btn.secondary} aria-label={t('Refresh settlements')}>
                  <RefreshCw size={14} className={cn(!loaded && 'animate-spin')} /> {t('Refresh')}
                </button>
                <button type="button" onClick={openNew} className={btn.primary}><Plus size={15} /> {t('New settlement')}</button>
              </>
            : undefined}
        />

        {/* Drivers | Office staff */}
        <div className="mb-5">
          <Chips
            label={t('Payroll for')}
            value={view}
            onChange={k => setView(k as 'drivers' | 'staff')}
            items={[{ key: 'drivers', label: t('Drivers') }, { key: 'staff', label: t('Office staff') }]}
          />
        </div>

        {view === 'staff' ? (
          <StaffPayroll myRole={myRole} carrierName={carrierName} />
        ) : (<>

        <StatRow items={[
          { value: money0(netPaid), label: t('net paid, finalized') },
          { value: money0(grossPaid), label: t('gross, finalized') },
          { value: settlements.length, label: settlements.length === 1 ? t('statement') : t('statements') },
          { value: drafts.length, label: t('in draft'), color: drafts.length ? tone.warning : undefined },
        ]} />

        {failed && (
          <div className="mt-6">
            <ErrorBanner
              title={t('Settlements didn’t load')}
              body={settlements.length ? t('The server didn’t answer. What you see may be out of date.') : undefined}
              onRetry={loadSettlements}
            />
          </div>
        )}

        {!(failed && settlements.length === 0) && (<>
          <Toolbar
            className="mt-7 mb-3"
            chips={{ items: statusChips, value: status, onChange: k => setStatus(k as StatusKey), label: t('Filter by status') }}
            search={{ value: search, onChange: setSearch, placeholder: t('Search driver, truck, period…') }}
            filters={[
              { key: 'driver', label: t('Driver'), value: driverF, onChange: setDriverF, options: driverOpts },
              { key: 'period', label: t('Pay period'), value: periodF, onChange: setPeriodF, options: periodOpts },
              { key: 'when', label: t('Period ending'), value: when, onChange: setWhen, options: windowOpts },
            ]}
            sort={{ value: sort, onChange: v => setSort(v as SortKey), options: [
              { value: 'period', label: t('By pay period, newest first') },
              { value: 'status', label: t('By status') },
              { value: 'net', label: t('Net pay, highest first') },
              { value: 'driver', label: t('Driver, A to Z') },
              { value: 'oldest', label: t('Pay period, oldest first') },
            ] }}
            onClear={clearAll}
            shown={filtered.length}
            total={settlements.length}
          />

          <ListCard ariaLabel={t('Statements')}>
            {!loaded && settlements.length === 0 ? <SkeletonRows n={6} /> : filtered.length === 0 ? (
              settlements.length === 0
                ? <EmptyState
                    icon={FileText}
                    title={t('No settlements yet')}
                    body={t('Pick a driver and a week, and auto-fill pulls their delivered loads.')}
                    action={<button type="button" onClick={openNew} className={cn(btn.secondary, 'mt-3')}><Plus size={15} /> {t('New settlement')}</button>}
                  />
                : <EmptyState icon={Search} title={t('No settlements match')} body={t('Try another status or clear the search.')} onClear={clearAll} />
            ) : (
              <>
                <div className={cn('hidden lg:grid gap-4 px-5 py-3 border-b border-border', PAY_COLS)}>
                  {['Driver', 'Period', 'Gross', 'Deductions', 'Net pay', 'Status', ''].map((h, i) => (
                    <p key={i} className={cn('eyebrow', ['Gross', 'Deductions', 'Net pay'].includes(h) && 'text-right')}>{h && t(h) /* i18n-ok */}</p>
                  ))}
                </div>
                <div>
                  {rows.map(r => r.kind === 'group'
                    ? <GroupHeader key={'g' + r.key} label={r.label} count={r.n} color={r.color} />
                    : <SettlementRow
                        key={r.s.id}
                        s={r.s}
                        active={editing?.id === r.s.id && showForm}
                        onOpen={() => openOne(r.s)}
                        onPrint={() => printOne(r.s)}
                        onDelete={() => del(r.s.id)}
                      />)}
                </div>
              </>
            )}

            {settlements.length > 0 && (
              <div className="px-5 py-3 border-t border-border flex flex-wrap items-center justify-between gap-3 text-[14px] text-t-subtle">
                <p>
                  {filtered.length === settlements.length
                    ? (settlements.length === 1 ? t('1 statement') : t('{n} statements', { n: settlements.length }))
                    : t('{shown} of {n} statements', { shown: filtered.length, n: settlements.length })}
                </p>
                <p>
                  {t('Net pay shown')} <span className="text-t-muted tabular-nums">{fmtMoney(filteredNet)}</span>
                </p>
              </div>
            )}
          </ListCard>
        </>)}

        </>)}
      </div>

      <FormPanel
        open={showForm}
        onClose={closeForm}
        eyebrow={editing ? (editing.status === 'finalized' ? t('Settlement · finalized') : t('Settlement · draft')) : t('New settlement')}
        title={editing ? (editing.driverName || t('Settlement')) : t('Settlement statement')}
      >
        <SettlementForm
          key={editing?.id ?? 'new'}
          initial={formInitial}
          drivers={drivers}
          onSave={save}
          onCancel={closeForm}
          onView={editing ? () => printOne(editing) : undefined}
          saving={saving}
        />
      </FormPanel>
    </div>
  )
}

const PAY_COLS = 'grid-cols-[minmax(0,2.2fr)_minmax(0,1.2fr)_112px_112px_128px_128px_84px]'

/** One settlement. Opens its statement editor; print and delete sit at the end of the row on a laptop. */
function SettlementRow({ s, active, onOpen, onPrint, onDelete }: {
  s: Settlement; active: boolean; onOpen: () => void; onPrint: () => void; onDelete: () => void
}) {
  const gross = calcGross(s.loads)
  const ded = calcDeductions(s.deductions)
  const net = netOf(s)
  const statusText = gross === 0
    ? (s.status === 'finalized' ? t('$0 · check') : t('Draft · $0'))
    : s.status === 'finalized' ? t('Finalized') : t('Draft')
  const statusColor = gross === 0 ? tone.warning : s.status === 'finalized' ? tone.success : tone.muted
  const sub = [
    s.truckUnit ? t('Unit {unit}', { unit: s.truckUnit }) : t('No unit'),
    s.loads.length === 1 ? t('1 load') : t('{n} loads', { n: s.loads.length }),
  ].join(' · ')
  return (
    // The whole row opens on click; for the keyboard the driver's name is the button,
    // so the print and delete buttons aren't nested inside another control.
    <div
      onClick={onOpen}
      className={cn(
        'w-full text-left border-t border-border first:border-t-0 cursor-pointer hover:bg-raised/70 transition-colors has-[:focus-visible]:bg-raised has-[:focus-visible]:shadow-[inset_2px_0_0_rgb(var(--accent))]',
        active && 'bg-raised/70 shadow-[inset_2px_0_0_rgb(var(--accent))]',
      )}
    >
      {/* Phone and tablet: driver and net pay on top, period and status below */}
      <div className="lg:hidden px-4 py-3">
        <div className="flex items-baseline justify-between gap-3">
          <button type="button" onClick={e => { e.stopPropagation(); onOpen() }} className="min-w-0 max-w-full truncate text-left focus:outline-none text-[15.5px] font-medium text-t-primary">{s.driverName || t('Unnamed driver')}</button>
          <span className="text-[15.5px] font-semibold text-t-primary tabular-nums shrink-0">{fmtMoney(net)}</span>
        </div>
        <div className="flex items-center justify-between gap-3 mt-1">
          <span className="min-w-0 flex-1 truncate text-[13.5px] text-t-subtle">{fmtRange(s.periodStart, s.periodEnd)} · {sub}</span>
          <span className="shrink-0 text-[13px]" style={{ color: statusColor }}>{statusText}</span>
        </div>
      </div>

      {/* Laptop */}
      <div className={cn('hidden lg:grid gap-4 px-5 min-h-[60px] py-2.5 items-center', PAY_COLS)}>
        <div className="flex items-center gap-3 min-w-0">
          <Avatar initials={initialsOf(s.driverName)} size={30} />
          <div className="min-w-0">
            <button type="button" onClick={e => { e.stopPropagation(); onOpen() }} className="block min-w-0 max-w-full truncate text-left focus:outline-none text-[15.5px] font-medium text-t-primary">{s.driverName || t('Unnamed driver')}</button>
            <p className="text-[13.5px] text-t-subtle truncate">{sub}</p>
          </div>
        </div>
        <span className="text-[14.5px] text-t-muted tabular-nums truncate">{fmtRange(s.periodStart, s.periodEnd)}</span>
        <span className="text-right text-[14.5px] text-t-muted tabular-nums">{fmtMoney(gross)}</span>
        <span className="text-right text-[14.5px] tabular-nums" style={{ color: ded ? tone.error : tone.muted }}>({fmtMoney(ded)})</span>
        <span className="text-right font-display text-[18px] font-medium text-t-primary tabular-nums">{fmtMoney(net)}</span>
        <StatusDot color={statusColor} label={statusText} />
        <div className="flex items-center gap-0.5 justify-end">
          <button
            type="button"
            onClick={e => { e.stopPropagation(); onPrint() }}
            aria-label={t('Print settlement for {name}', { name: s.driverName })}
            title={t('Print or save as PDF')}
            className="p-2 rounded-md text-t-subtle hover:text-accent hover:bg-raised transition-colors"
          >
            <Printer size={15} />
          </button>
          <button
            type="button"
            onClick={e => { e.stopPropagation(); onDelete() }}
            aria-label={t('Delete settlement for {name}', { name: s.driverName })}
            title={t('Delete')}
            className="p-2 rounded-md text-t-subtle hover:text-danger hover:bg-raised transition-colors"
          >
            <Trash2 size={15} />
          </button>
        </div>
      </div>
    </div>
  )
}
