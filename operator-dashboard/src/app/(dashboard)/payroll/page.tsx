'use client'

import { useEffect, useState, useCallback } from 'react'
import {
  Plus, Printer, Trash2, FileText,
  X, Check, DollarSign, Truck, CalendarDays, Calendar, Sparkles, Loader2, Briefcase,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import DataTable from '@/components/DataTable'
import { api, type ApiDriver, type ApiSettlement, type SettlementLoad, type SettlementDeduction, type StaffRole } from '@/lib/api'
import StaffPayroll from '@/components/StaffPayroll'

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

function printSettlement(s: Settlement, carrierName: string) {
  const gross = calcGross(s.loads)
  const totalDed = calcDeductions(s.deductions)
  const net = gross - totalDed
  const issued = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
  const settlementNo = s.id.slice(0, 8).toUpperCase()

  const html = `<!DOCTYPE html>
<html>
<head>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500;600&display=swap">
<meta charset="utf-8">
<title>Driver Settlement — ${s.driverName}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  :root { --purple: #7c3aed; --purple-dark: #5b21b6; --ink: #18181b; --muted: #71717a; --faint: #a1a1aa; --line: #e4e4e7; --wash: #fafafa; }
  body { font-family: 'IBM Plex Sans','Segoe UI',system-ui,sans-serif; font-size: 10.5pt; color: var(--ink); background: #fff; max-width: 820px; margin: 0 auto; padding: 0 40px 32px; }
  .num { text-align: right; font-variant-numeric: tabular-nums; font-family: 'IBM Plex Mono','Consolas',ui-monospace,monospace; }

  /* Brand strip + header */
  .brand-strip { height: 6px; background: linear-gradient(90deg, var(--purple-dark) 0%, var(--purple) 55%, #a78bfa 100%); margin: 0 -40px 26px; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 26px; }
  .carrier-name { font-size: 20pt; font-weight: 800; letter-spacing: -0.6px; line-height: 1.1; }
  .carrier-sub { font-size: 9pt; color: var(--muted); margin-top: 5px; }
  .doc-block { text-align: right; }
  .doc-type { font-size: 12pt; font-weight: 800; letter-spacing: 2.5px; text-transform: uppercase; color: var(--purple-dark); }
  .doc-meta { margin-top: 10px; font-size: 9pt; color: var(--muted); line-height: 1.7; }
  .doc-meta b { color: var(--ink); font-weight: 600; font-variant-numeric: tabular-nums; }

  /* Info band */
  .meta-row { display: flex; border-top: 2px solid var(--ink); border-bottom: 1px solid #d4d4d8; margin-bottom: 26px; }
  .meta-item { flex: 1; padding: 9px 12px 9px 0; }
  .meta-item + .meta-item { border-left: 1px solid var(--line); padding-left: 12px; }
  .meta-item label { font-size: 7.5pt; font-weight: 800; text-transform: uppercase; letter-spacing: 1.2px; color: var(--muted); }
  .meta-item span { display: block; font-size: 10.5pt; font-weight: 700; margin-top: 3px; letter-spacing: -0.2px; }

  /* Sections + tables */
  .section-title { background: #f4f4f5; border-left: 3px solid var(--purple); padding: 5px 10px; font-size: 8.5pt; font-weight: 800; text-transform: uppercase; letter-spacing: 1.6px; color: var(--ink); margin-bottom: 0; }
  table { width: 100%; border-collapse: collapse; font-size: 9.5pt; margin-bottom: 22px; }
  thead th { padding: 7px 10px; text-align: left; font-size: 8pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px; color: var(--muted); border-bottom: 2px solid var(--ink); }
  thead th.num { text-align: right; }
  td { padding: 7px 10px; border-bottom: 1px solid var(--line); vertical-align: top; }
  tbody tr:nth-child(even) td { background: var(--wash); }
  .total-row td { border-top: 2px solid var(--ink); border-bottom: none; font-weight: 800; background: none !important; padding-top: 9px; }
  .ded { color: #b91c1c; }

  /* Summary */
  .summary-wrap { display: flex; justify-content: flex-end; margin-bottom: 28px; }
  .summary { width: 320px; }
  .summary-line { display: flex; justify-content: space-between; padding: 6px 14px; font-size: 10pt; }
  .summary-line .lbl { color: var(--muted); }
  .summary-line .val { font-weight: 700; font-variant-numeric: tabular-nums; }
  .net-box { display: flex; justify-content: space-between; align-items: baseline; margin-top: 8px; border: 2px solid var(--ink); border-left: 5px solid var(--purple); border-radius: 6px; padding: 12px 15px; }
  .net-box .lbl { font-size: 8.5pt; font-weight: 800; text-transform: uppercase; letter-spacing: 1.6px; color: var(--ink); }
  .net-box .val { font-size: 18pt; font-weight: 800; font-variant-numeric: tabular-nums; letter-spacing: -0.5px; }

  /* Signatures + footer */
  .footer { display: grid; grid-template-columns: 1fr 1fr; gap: 48px; margin-top: 14px; page-break-inside: avoid; }
  .sig-head { font-size: 8.5pt; font-weight: 800; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 2px; }
  .sig-line { border-top: 1px solid var(--faint); padding-top: 4px; font-size: 8.5pt; color: var(--muted); margin-top: 34px; }
  .fine-print { margin-top: 28px; padding-top: 10px; border-top: 1px solid var(--line); display: flex; justify-content: space-between; align-items: center; font-size: 7.5pt; color: var(--faint); }
  .fine-print .brand { font-weight: 700; color: var(--purple); }
  @page { margin: 14mm 0; }
  @media print { body { padding: 0 40px; } button { display: none; } .brand-strip { margin-top: 0; } }
</style>
</head>
<body>
<div class="brand-strip"></div>

<div class="header">
  <div>
    <div class="carrier-name">${s.carrierName || carrierName}</div>
    <div class="carrier-sub">Driver Settlement Statement</div>
  </div>
  <div class="doc-block">
    <span class="doc-type">Settlement</span>
    <div class="doc-meta">
      Statement <b>#${settlementNo}</b><br>
      Pay period <b>${fmtDate(s.periodStart)} – ${fmtDate(s.periodEnd)}</b><br>
      Issued <b>${issued}</b>
    </div>
  </div>
</div>

<div class="meta-row">
  <div class="meta-item"><label>Driver</label><span>${s.driverName}</span></div>
  <div class="meta-item"><label>Phone</label><span>${s.driverPhone || '—'}</span></div>
  <div class="meta-item"><label>Truck Unit</label><span>${s.truckUnit || '—'}</span></div>
  <div class="meta-item"><label>Loads Hauled</label><span>${s.loads.length}</span></div>
</div>

<div class="section-title">Earnings</div>
<table>
  <thead>
    <tr>
      <th style="width:28px">#</th>
      <th>Route</th>
      <th style="width:86px">Picked Up</th>
      <th style="width:86px">Delivered</th>
      <th style="width:100px" class="num">Amount</th>
    </tr>
  </thead>
  <tbody>
    ${s.loads.map((l, i) => `
    <tr>
      <td style="color:var(--faint)">${String(i + 1).padStart(2, '0')}</td>
      <td style="font-weight:600">${l.route || '—'}</td>
      <td>${fmtDate(l.pickDate)}</td>
      <td>${fmtDate(l.delDate)}</td>
      <td class="num">${fmtMoney(l.amount)}</td>
    </tr>`).join('')}
    <tr class="total-row">
      <td colspan="4" style="text-align:right">Gross Pay</td>
      <td class="num">${fmtMoney(gross)}</td>
    </tr>
  </tbody>
</table>

<div class="section-title">Deductions</div>
<table>
  <thead>
    <tr>
      <th>Description</th>
      <th style="width:120px" class="num">Amount</th>
    </tr>
  </thead>
  <tbody>
    ${s.deductions.filter(d => d.amount > 0).map(d => `
    <tr>
      <td style="font-weight:600">${d.label}</td>
      <td class="num ded">(${fmtMoney(d.amount)})</td>
    </tr>`).join('') || '<tr><td colspan="2" style="color:var(--faint)">No deductions this period</td></tr>'}
    <tr class="total-row">
      <td style="text-align:right">Total Deductions</td>
      <td class="num ded">(${fmtMoney(totalDed)})</td>
    </tr>
  </tbody>
</table>

<div class="summary-wrap">
  <div class="summary">
    <div class="summary-line"><span class="lbl">Gross pay</span><span class="val">${fmtMoney(gross)}</span></div>
    <div class="summary-line"><span class="lbl">Deductions</span><span class="val ded">(${fmtMoney(totalDed)})</span></div>
    <div class="net-box"><span class="lbl">Net Pay</span><span class="val">${fmtMoney(net)}</span></div>
  </div>
</div>

<div class="footer">
  <div>
    <div class="sig-head">Driver Acknowledgment</div>
    <div class="sig-line">Driver Signature</div>
    <div class="sig-line">Printed Name &amp; Date</div>
  </div>
  <div>
    <div class="sig-head">Authorized By</div>
    <div class="sig-line">Carrier Signature</div>
    <div class="sig-line">Title &amp; Date</div>
  </div>
</div>

<div class="fine-print">
  <span>This is an official settlement document. Please retain for your records.</span>
  <span>Generated by <span class="brand">Olink Dispatch</span> · olinkgo.us</span>
</div>
</body>
</html>`

  const printBar = `<div id="pbar" style="background:#111;color:#fff;padding:10px 20px;display:flex;gap:10px;align-items:center;font-family:'IBM Plex Sans','Segoe UI',system-ui,sans-serif;border-bottom:1px solid #333;"><span style="flex:1;font-weight:700;font-size:13px;">Settlement Preview</span><button onclick="window.print()" style="padding:7px 16px;background:#555;color:#fff;border:none;border-radius:6px;font-weight:700;cursor:pointer;font-size:12px;">Print</button><button onclick="window.print()" style="padding:7px 16px;background:#06b6d4;color:#000;border:none;border-radius:6px;font-weight:700;cursor:pointer;font-size:12px;">Save as PDF</button><button onclick="window.close()" style="padding:7px 14px;background:#333;color:#aaa;border:none;border-radius:6px;cursor:pointer;font-size:12px;">Close</button></div>`

  const fullHtml = html.replace(
    '<style>',
    '<style>#pbar { } @media print { #pbar { display:none!important; } }\n  '
  )

  const w = window.open('', '_blank', 'width=900,height=750')
  if (!w) return
  w.document.write(printBar + fullHtml)
  w.document.close()
}

// ── Settlement form ───────────────────────────────────────────────────────────

function SettlementForm({
  initial, drivers, onSave, onCancel, saving,
}: {
  initial: Omit<Settlement, 'id' | 'createdAt'>
  drivers: ApiDriver[]
  onSave: (s: Omit<Settlement, 'id' | 'createdAt'>) => void
  onCancel: () => void
  saving?: boolean
}) {
  const [form, setForm] = useState(initial)
  const [selectedDriverId, setSelectedDriverId] = useState('')
  const [autoFilling, setAutoFilling] = useState(false)
  const [fuelCard, setFuelCard] = useState<{ total: number; count: number } | null>(null)
  const [fuelCardAdded, setFuelCardAdded] = useState(false)
  const [warnings, setWarnings] = useState<string[]>([])

  const set = (k: keyof typeof form, v: unknown) => setForm(f => ({ ...f, [k]: v }))

  // If driver selected from dropdown, autofill name/phone + fetch fleet card charges
  function selectDriver(driverId: string) {
    setSelectedDriverId(driverId)
    setFuelCard(null); setFuelCardAdded(false); setWarnings([])
    const d = drivers.find(d => d.id === driverId)
    if (d) {
      setForm(f => ({ ...f, driverName: d.full_name, driverPhone: d.phone }))
    }
    if (driverId) {
      api.fuelCardCharges(driverId, form.periodStart || undefined, form.periodEnd || undefined)
        .then(r => { if (r.count > 0) setFuelCard({ total: r.total, count: r.count }) })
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

  // Auto-Fill shows as soon as driver is selected; dates default to last 7 days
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
      // The suggestion already carries actual fleet-card fuel as its own line.
      // Adding it again from the Fleet Card card would charge the driver twice.
      if ((suggestion.fuel?.total ?? 0) > 0) {
        setFuelCard({ total: suggestion.fuel.total, count: suggestion.fuel.count })
        setFuelCardAdded(true)
      }
    } catch (e) {
      alert(`Auto-fill failed: ${(e as Error).message}`)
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

  const inputCls = 'bg-raised border border-border rounded px-2.5 py-1.5 text-[12px] text-t-primary placeholder:text-t-subtle focus:outline-none focus:border-cyan/50 w-full'
  const labelCls = 'text-[10px] font-bold uppercase tracking-wider text-t-subtle mb-1 block'

  return (
    <div className="flex flex-col h-full">
      {/* Scrollable form body */}
      <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">

        {/* Driver & Carrier */}
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Driver</label>
            {drivers.length > 0 ? (
              <select className={inputCls} defaultValue=""
                onChange={e => selectDriver(e.target.value)}>
                <option value="">Select driver…</option>
                {drivers.map(d => (
                  <option key={d.id} value={d.id}>{d.full_name}</option>
                ))}
              </select>
            ) : (
              <input className={inputCls} placeholder="Driver name"
                value={form.driverName} onChange={e => set('driverName', e.target.value)} />
            )}
          </div>
          <div>
            <label className={labelCls}>Phone</label>
            <input className={inputCls} placeholder="+1 (xxx) xxx-xxxx"
              value={form.driverPhone} onChange={e => set('driverPhone', e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Truck Unit #</label>
            <input className={inputCls} placeholder="e.g. 1616"
              value={form.truckUnit} onChange={e => set('truckUnit', e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Carrier Name</label>
            <input className={inputCls} placeholder="Nehm Trucking LLC"
              value={form.carrierName} onChange={e => set('carrierName', e.target.value)} />
          </div>
        </div>

        {/* AI Auto-Fill — shows as soon as driver is selected */}
        {canAutoFill && (
          <button
            onClick={autoFill}
            disabled={autoFilling}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-lg border border-cyan/40 bg-cyan/5 text-cyan text-[12px] font-bold hover:bg-cyan/10 transition-colors disabled:opacity-50"
          >
            {autoFilling
              ? <><Loader2 size={13} className="animate-spin" /> Pulling loads from database…</>
              : <><Sparkles size={13} /> AI Auto-Fill — pull this week&apos;s loads &amp; suggest deductions</>
            }
          </button>
        )}

        {/* Paystub header — mirrors the Dispatch app's Settlement Statement card:
            20px/800 title over a 2px violet rule, avatar, driver, truck chip. */}
        <div className="pb-4 mb-1" style={{ borderBottom: '2px solid #7c3aed' }}>
          <p className="text-[20px] font-extrabold text-t-primary" style={{ letterSpacing: '-0.3px' }}>
            Settlement Statement
          </p>
          <div className="flex items-center gap-2.5 mt-2">
            <div className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
              style={{ background: 'rgba(124,58,237,0.12)' }}>
              <span className="text-[13px] font-extrabold" style={{ color: '#a78bfa' }}>
                {(form.driverName || '?').split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()}
              </span>
            </div>
            <div className="min-w-0">
              <p className="text-[16px] font-bold text-t-primary truncate">
                {form.driverName || 'Select a driver'}
              </p>
              <p className="text-[12px] text-t-subtle truncate">
                {form.driverPhone || '—'}
                {form.periodStart && form.periodEnd ? ` · ${form.periodStart} → ${form.periodEnd}` : ''}
              </p>
            </div>
            {form.truckUnit && (
              <span className="ml-auto inline-flex items-center gap-1 px-2 py-[3px] rounded-md text-[11px] font-semibold shrink-0"
                style={{ background: 'rgba(124,58,237,0.10)', color: '#a78bfa' }}>
                {form.truckUnit}
              </span>
            )}
          </div>
        </div>

        {/* Pay period */}
        <div>
          <label className={labelCls}>Pay Period</label>
          <div className="grid grid-cols-2 gap-3">
            {(['periodStart', 'periodEnd'] as const).map((field, i) => (
              <div key={field}>
                <span className="text-[10px] text-t-subtle mb-1 block">{i === 0 ? 'From' : 'To'}</span>
                <div className="relative">
                  <input
                    id={`date-${field}`}
                    type="date"
                    className={inputCls + ' pr-8'}
                    value={form[field]}
                    onChange={e => set(field, e.target.value)}
                  />
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => (document.getElementById(`date-${field}`) as HTMLInputElement | null)?.showPicker()}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-t-subtle hover:text-cyan transition-colors"
                  >
                    <CalendarDays size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
          {/* Quick periods — same three the mobile app offers */}
          <div className="flex gap-2 mt-2">
            {([
              { l: 'This Week', back: 6,  endOffset: 0 },
              { l: 'Last Week', back: 6,  endOffset: 7 },
              { l: 'Bi-Weekly', back: 13, endOffset: 0 },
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
                className="flex-1 py-1.5 rounded-md border border-border text-[11px] font-medium text-t-muted hover:text-t-primary hover:bg-raised transition-colors"
              >
                {q.l}
              </button>
            ))}
          </div>
        </div>

        {/* Load lines */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-[14px] font-extrabold text-t-secondary mb-0" style={{ letterSpacing: '0.3px' }}>
              Loads ({form.loads.length})
            </label>
            <button onClick={addLoad}
              className="flex items-center gap-1 text-[11px] text-cyan hover:text-cyan/80 transition-colors">
              <Plus size={12} /> Add load
            </button>
          </div>

          {/* Column headers */}
          <div className="grid gap-2 mb-1.5" style={{ gridTemplateColumns: '1fr 90px 90px 80px 28px' }}>
            {['Route', 'Pick Date', 'Del Date', 'Amount', ''].map(h => (
              <span key={h} className="text-[9px] font-bold uppercase tracking-wider text-t-subtle">{h}</span>
            ))}
          </div>

          <div className="space-y-2">
            {form.loads.map((l, i) => (
              <div key={l.id} className="grid gap-2 items-center" style={{ gridTemplateColumns: '1fr 90px 90px 80px 28px' }}>
                <input className={inputCls} placeholder={`Load ${i + 1} route (e.g. Sterling VA → York PA)`}
                  value={l.route} onChange={e => updateLoad(l.id, 'route', e.target.value)} />
                <input type="date" className={inputCls}
                  value={l.pickDate} onChange={e => updateLoad(l.id, 'pickDate', e.target.value)} />
                <input type="date" className={inputCls}
                  value={l.delDate} onChange={e => updateLoad(l.id, 'delDate', e.target.value)} />
                <input type="number" className={inputCls} placeholder="$0"
                  value={l.amount || ''} onChange={e => updateLoad(l.id, 'amount', parseFloat(e.target.value) || 0)} />
                <button onClick={() => removeLoad(l.id)} className="text-t-subtle hover:text-red-400 transition-colors">
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>

          {/* Gross subtotal */}
          <div className="flex justify-between items-center mt-3 pt-3 border-t border-border">
            <span className="text-[11px] font-bold uppercase tracking-wider text-t-subtle">Gross Pay</span>
            <span className="font-mono font-bold text-available text-[14px]">{fmtMoney(gross)}</span>
          </div>
        </div>

        {/* Anything the settlement could not compute — e.g. a driver with no
            commission rate on file, so no dispatch fee was charged. Shown rather
            than silently substituting a default rate. */}
        {warnings.length > 0 && (
          <div className="rounded-lg border px-3 py-2.5 mb-3"
            style={{ background: 'rgba(217,119,6,0.06)', borderColor: 'rgba(217,119,6,0.25)' }}>
            {warnings.map((w, i) => (
              <p key={i} className="text-[12px] leading-relaxed" style={{ color: '#B45309' }}>{w}</p>
            ))}
          </div>
        )}

        {/* Fleet Card Charges — auto-fetched when driver is selected */}
        {fuelCard && !fuelCardAdded && (
          <div className="flex items-center justify-between px-3.5 py-3 rounded-lg border"
            style={{ background: 'rgba(37,99,235,0.06)', borderColor: 'rgba(37,99,235,0.25)' }}>
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                style={{ background: 'rgba(37,99,235,0.12)' }}>
                <DollarSign size={13} color="#2563EB" />
              </div>
              <div>
                <p className="text-[12px] font-bold" style={{ color: '#2563EB' }}>
                  Fleet Card Charges · {fuelCard.count} fill-up{fuelCard.count > 1 ? 's' : ''}
                </p>
                <p className="text-[10px]" style={{ color: '#93C5FD' }}>
                  {fmtMoney(fuelCard.total)} logged by driver this period
                </p>
              </div>
            </div>
            <button
              onClick={addFuelCardDeduction}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold text-white transition-colors"
              style={{ background: '#2563EB' }}
            >
              <Plus size={11} /> Add
            </button>
          </div>
        )}
        {fuelCard && fuelCardAdded && (
          <p className="text-[11px] flex items-center gap-1.5 px-1" style={{ color: '#22C55E' }}>
            <Check size={12} /> Fleet Card Fuel ({fmtMoney(fuelCard.total)}) added to deductions
          </p>
        )}

        {/* Deductions */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-[14px] font-extrabold text-t-secondary mb-0" style={{ letterSpacing: '0.3px' }}>
              Deductions
            </label>
            <button onClick={addDeduction}
              className="flex items-center gap-1 text-[11px] text-cyan hover:text-cyan/80 transition-colors">
              <Plus size={12} /> Add deduction
            </button>
          </div>
          <div className="space-y-2">
            {form.deductions.map(d => (
              <div key={d.id} className="grid gap-2 items-center" style={{ gridTemplateColumns: '1fr 100px 28px' }}>
                <input className={inputCls} placeholder="Description (e.g. Fuel)"
                  value={d.label} onChange={e => updateDed(d.id, 'label', e.target.value)} />
                <input type="number" className={inputCls} placeholder="$0"
                  value={d.amount || ''} onChange={e => updateDed(d.id, 'amount', parseFloat(e.target.value) || 0)} />
                <button onClick={() => removeDed(d.id)} className="text-t-subtle hover:text-red-400 transition-colors">
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
          <div className="flex justify-between items-center mt-3 pt-3 border-t border-border">
            <span className="text-[11px] font-bold uppercase tracking-wider text-t-subtle">Total Deductions</span>
            <span className="font-mono font-bold text-red-400 text-[14px]">({fmtMoney(totDed)})</span>
          </div>
        </div>

        {/* Net pay summary */}
        <div className="bg-raised border border-border rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <p className="text-[11px] font-bold uppercase tracking-widest text-t-subtle">Summary</p>
          </div>
          <div className="space-y-2">
            <div className="flex justify-between text-[12px]">
              <span className="text-t-subtle">Gross Pay</span>
              <span className="font-mono text-t-muted">{fmtMoney(gross)}</span>
            </div>
            <div className="flex justify-between text-[12px]">
              <span className="text-t-subtle">Deductions</span>
              <span className="font-mono text-red-400">({fmtMoney(totDed)})</span>
            </div>
            {/* Net pay — the mobile app's emphasis: 28px, green, 2px green rule */}
            <div className="flex justify-between items-baseline pt-3 mt-3"
              style={{ borderTop: '2px solid var(--available, #10b981)' }}>
              <span className="text-[15px] font-bold text-available">Net Pay</span>
              <span className="font-mono font-extrabold text-available"
                style={{ fontSize: '28px', letterSpacing: '-0.5px' }}>{fmtMoney(net)}</span>
            </div>
          </div>
        </div>

      </div>

      {/* Footer actions */}
      <div className="shrink-0 border-t border-border px-6 py-4 flex items-center gap-3">
        <button onClick={onCancel}
          className="flex-1 py-2 rounded border border-border text-[12px] text-t-muted hover:text-t-primary hover:bg-raised transition-colors">
          Cancel
        </button>
        <button
          onClick={() => onSave({ ...form, status: 'draft' })}
          disabled={saving}
          className="flex-1 py-2 rounded border border-border text-[12px] text-t-muted hover:text-t-primary hover:bg-raised transition-colors disabled:opacity-50">
          {saving ? 'Saving…' : 'Save Draft'}
        </button>
        <button
          onClick={() => onSave({ ...form, status: 'finalized' })}
          disabled={saving}
          className="flex-1 py-2 rounded bg-cyan text-black text-[12px] font-bold hover:opacity-90 transition-opacity flex items-center justify-center gap-1.5 disabled:opacity-50">
          <Check size={13} /> {saving ? 'Saving…' : 'Finalize'}
        </button>
      </div>
    </div>
  )
}

// ── Paystub preview card ───────────────────────────────────────────────────────


function FormPanel({ open, onClose, title, children }: {
  open: boolean; onClose: () => void; title: string; children: React.ReactNode
}) {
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
      <button type="button" aria-label="Close panel" tabIndex={-1}
        className="fixed inset-0 bg-black/50 z-[9998] cursor-default" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label={title}
        className="fixed right-0 top-0 h-screen w-[620px] bg-surface border-l border-border z-[9999] flex flex-col shadow-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-border shrink-0">
          <p className="text-[14px] font-bold text-t-primary">{title}</p>
          <button onClick={onClose} aria-label="Close panel"
            className="text-t-subtle hover:text-t-primary transition-colors">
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

export default function PayrollPage() {
  const [settlements, setSettlements] = useState<Settlement[]>([])
  const [drivers,     setDrivers]     = useState<ApiDriver[]>([])
  const [carrierName, setCarrierName] = useState('')
  const [showForm,    setShowForm]    = useState(false)
  const [editing,     setEditing]     = useState<Settlement | null>(null)
  const [saving,      setSaving]      = useState(false)
  const [view,        setView]        = useState<'drivers' | 'staff'>('drivers')
  const [myRole,      setMyRole]      = useState<StaffRole | null>(null)

  useEffect(() => {
    api.settlements.list().then(list => setSettlements(list.map(fromApi))).catch(() => {})
    api.drivers().then(setDrivers).catch(() => {})
    api.me().then(me => { setCarrierName(me.carrier_name || ''); setMyRole(me.role) }).catch(() => {})
  }, [])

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
      alert(`Save failed: ${(e as Error).message}`)
    } finally {
      setSaving(false)
    }
  }, [editing])

  async function del(id: string) {
    if (!confirm('Delete this settlement?')) return
    try {
      await api.settlements.delete(id)
      setSettlements(prev => prev.filter(s => s.id !== id))
    } catch (e) {
      alert(`Delete failed: ${(e as Error).message}`)
    }
  }

  const formInitial = editing
    ? { driverName: editing.driverName, driverPhone: editing.driverPhone, truckUnit: editing.truckUnit,
        carrierName: editing.carrierName || carrierName,
        periodStart: editing.periodStart, periodEnd: editing.periodEnd,
        loads: editing.loads, deductions: editing.deductions, status: editing.status }
    : { ...emptySettlement(), carrierName }

  return (
    <div className="h-[calc(100vh-48px)] overflow-y-auto">
      <div className="p-6">

        {/* Drivers | Office staff */}
        <div className="inline-flex rounded-md border border-border bg-card p-0.5 mb-5">
          {([['drivers', 'Drivers', Truck], ['staff', 'Office staff', Briefcase]] as const).map(([key, label, Icon]) => (
            <button key={key} type="button" onClick={() => setView(key)}
              className={cn(
                'flex items-center gap-1.5 px-3.5 py-1.5 rounded text-[12px] font-semibold transition-colors',
                view === key ? 'bg-cyan/10 text-cyan' : 'text-t-muted hover:text-t-primary'
              )}>
              <Icon size={13} /> {label}
            </button>
          ))}
        </div>

        {view === 'staff' ? (
          <StaffPayroll myRole={myRole} carrierName={carrierName} />
        ) : (<>

        {/* Page header */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-[16px] font-bold text-t-primary flex items-center gap-2">
              <DollarSign size={16} className="text-available" /> Driver Payroll
            </h1>
            <p className="text-[12px] text-t-subtle mt-0.5">
              Generate weekly settlement statements for your drivers
            </p>
          </div>
          <button
            onClick={() => { setEditing(null); setShowForm(true) }}
            className="flex items-center gap-2 px-4 py-2 bg-cyan text-black text-[12px] font-bold rounded hover:opacity-90 transition-opacity"
          >
            <Plus size={14} /> New Settlement
          </button>
        </div>

        {/* Stats row */}
        {settlements.length > 0 && (
          <div className="grid grid-cols-4 gap-4 mb-6">
            {[
              { label: 'Total Settlements', value: settlements.length, color: 'text-cyan' },
              { label: 'Finalized',         value: settlements.filter(s => s.status === 'finalized').length, color: 'text-available' },
              { label: 'Drafts',            value: settlements.filter(s => s.status === 'draft').length, color: 'text-amber-400' },
              {
                label: 'Total Net Paid',
                value: fmtMoney(settlements.filter(s => s.status === 'finalized').reduce((sum, s) => sum + calcGross(s.loads) - calcDeductions(s.deductions), 0)),
                color: 'text-available',
              },
            ].map(stat => (
              <div key={stat.label} className="bg-card border border-border rounded-lg px-4 py-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-t-subtle mb-1">{stat.label}</p>
                <p className={cn('text-xl font-bold font-mono', stat.color)}>{stat.value}</p>
              </div>
            ))}
          </div>
        )}

        {/* Settlement grid */}
        {settlements.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24 border border-dashed border-border rounded-xl">
            <FileText size={36} className="text-t-subtle mb-4" />
            <p className="text-[14px] font-semibold text-t-muted mb-1">No settlements yet</p>
            <p className="text-[12px] text-t-subtle mb-5">Create your first driver settlement statement</p>
            <button
              onClick={() => { setEditing(null); setShowForm(true) }}
              className="flex items-center gap-2 px-4 py-2 bg-cyan text-black text-[12px] font-bold rounded hover:opacity-90 transition-opacity"
            >
              <Plus size={13} /> New Settlement
            </button>
          </div>
        ) : (
          /* A three-across card grid meant one settlement per driver per week
             filled the page and then some. A fleet of 100 produces 100 a week;
             this has to be scannable and sortable by who has not been paid. */
          <div className="border border-border rounded-xl overflow-hidden" style={{ height: 'calc(100vh - 260px)' }}>
            <DataTable
              rows={settlements}
              rowKey={s => s.id}
              onRowClick={s => { setEditing(s); setShowForm(true) }}
              searchText={s => `${s.driverName} ${s.truckUnit} ${s.periodStart} ${s.periodEnd}`}
              searchPlaceholder="Search driver, truck, period…"
              attention={s => s.status === 'draft'}
              attentionLabel="in draft"
              emptyTitle="No settlements match"
              emptyHint="Clear the search to see the full history."
              columns={[
                {
                  key: 'driver',
                  header: 'Driver',
                  sortValue: s => s.driverName,
                  render: s => (
                    <div className="min-w-0">
                      <p className="font-medium text-t-primary truncate">{s.driverName || '—'}</p>
                      {s.truckUnit && <p className="text-[11px] text-t-subtle">Unit {s.truckUnit}</p>}
                    </div>
                  ),
                },
                {
                  key: 'period',
                  header: 'Period',
                  width: 'w-44',
                  sortValue: s => s.periodEnd || '',
                  render: s => (
                    <span className="text-t-muted text-[12px]">
                      {s.periodStart || '—'} &rarr; {s.periodEnd || '—'}
                    </span>
                  ),
                },
                {
                  key: 'loads',
                  header: 'Loads',
                  width: 'w-20',
                  numeric: true,
                  sortValue: s => s.loads.length,
                  render: s => <span className="text-t-muted">{s.loads.length}</span>,
                },
                {
                  key: 'gross',
                  header: 'Gross',
                  width: 'w-28',
                  numeric: true,
                  secondary: true,
                  sortValue: s => calcGross(s.loads),
                  render: s => <span className="text-t-muted">{fmtMoney(calcGross(s.loads))}</span>,
                },
                {
                  key: 'deductions',
                  header: 'Deductions',
                  width: 'w-28',
                  numeric: true,
                  secondary: true,
                  sortValue: s => calcDeductions(s.deductions),
                  render: s => (
                    <span className="text-red-400">({fmtMoney(calcDeductions(s.deductions))})</span>
                  ),
                },
                {
                  key: 'net',
                  header: 'Net pay',
                  width: 'w-32',
                  numeric: true,
                  sortValue: s => calcGross(s.loads) - calcDeductions(s.deductions),
                  render: s => (
                    <span className="font-semibold text-available">
                      {fmtMoney(calcGross(s.loads) - calcDeductions(s.deductions))}
                    </span>
                  ),
                },
                {
                  key: 'status',
                  header: 'Status',
                  width: 'w-24',
                  sortValue: s => s.status,
                  render: s => (
                    <span className={cn(
                      'inline-block px-2 py-0.5 rounded text-[11px] font-medium',
                      s.status === 'finalized'
                        ? 'bg-available/15 text-available'
                        : 'bg-idle/15 text-idle',
                    )}>
                      {s.status === 'finalized' ? 'Finalized' : 'Draft'}
                    </span>
                  ),
                },
                {
                  key: 'actions',
                  header: '',
                  width: 'w-24',
                  render: s => (
                    <div className="flex items-center gap-0.5 justify-end">
                      <button
                        type="button"
                        onClick={e => { e.stopPropagation(); printSettlement(s, carrierName) }}
                        aria-label={`Print settlement for ${s.driverName}`}
                        className="p-1.5 rounded text-t-subtle hover:text-cyan hover:bg-raised transition-colors"
                      >
                        <Printer size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={e => { e.stopPropagation(); del(s.id) }}
                        aria-label={`Delete settlement for ${s.driverName}`}
                        className="p-1.5 rounded text-t-subtle hover:text-red-400 hover:bg-raised transition-colors"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ),
                },
              ]}
            />
          </div>
        )}

        </>)}
      </div>

      {/* Form panel */}
      <FormPanel
        open={showForm}
        onClose={() => { setShowForm(false); setEditing(null) }}
        title={editing ? `Edit — ${editing.driverName}` : 'New Settlement Statement'}
      >
        <SettlementForm
          key={editing?.id ?? 'new'}
          initial={formInitial}
          drivers={drivers}
          onSave={save}
          onCancel={() => { setShowForm(false); setEditing(null) }}
          saving={saving}
        />
      </FormPanel>
    </div>
  )
}
