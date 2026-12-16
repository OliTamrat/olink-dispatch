'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Check, ChevronDown, ChevronRight, Loader2, Pencil, Plus, Printer,
  RefreshCw, Settings2, Trash2, Undo2, X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useScrollLock } from '@/lib/scrollLock'
import { tone, alpha } from '@/lib/palette'
import { SectionLabel, Panel, StatRow, StatusDot, Avatar, btn } from '@/components/ui'
import {
  api, type StaffPayLine, type StaffPayMember, type StaffPayPreview, type StaffPayProfileIn,
  type StaffPayStatus, type StaffPayStub, type StaffRole,
} from '@/lib/api'
import { printPaymentSummary, printStaffStub, type StubCompany } from '@/lib/staffPayStub'
import { t, dateLocale } from '@/lib/i18n'

// ── Helpers ───────────────────────────────────────────────────────────────────

// English here; translated at render time (t() at module level would freeze to English).
const ROLE_LABEL: Record<StaffRole, string> = {
  owner: 'Owner', dispatcher: 'Dispatcher', driver_manager: 'Driver manager',
  accountant: 'Accountant', read_only: 'Read-only',
}

function money(n: number) {
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
}

function round2(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

function isoDay(d: Date) {
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

function fmtDay(iso: string) {
  return new Date(`${iso}T12:00:00`).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' })
}

/** Last completed Monday–Sunday week. */
function lastWeek(): { start: string; end: string } {
  const now = new Date()
  const sinceMonday = (now.getDay() + 6) % 7
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - sinceMonday - 7)
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6)
  return { start: isoDay(monday), end: isoDay(sunday) }
}

/** Mirrors the server: hourly = hours × rate, commission = total × %. The server recomputes anyway. */
function lineAmount(l: StaffPayLine): number {
  if (l.kind === 'hourly') return round2((l.quantity ?? 0) * (l.rate ?? 0))
  if (l.kind === 'commission') return round2(((l.quantity ?? 0) * (l.rate ?? 0)) / 100)
  return round2(l.amount || 0)
}

function stubTotals(lines: StaffPayLine[]) {
  let gross = 0, ded = 0
  for (const l of lines) {
    if (l.kind === 'deduction') ded += lineAmount(l)
    else gross += lineAmount(l)
  }
  return { gross: round2(gross), ded: round2(ded), net: round2(gross - ded) }
}

function paySummary(m: StaffPayMember): string {
  const p = m.profile
  if (!p) return t('Pay not set up')
  const parts: string[] = []
  if (p.weekly_salary != null) parts.push(t('{amount}/week', { amount: money(p.weekly_salary) }))
  if (p.hourly_rate != null) parts.push(t('{amount}/hr', { amount: money(p.hourly_rate) }))
  if (p.commission_pct != null) {
    parts.push(p.commission_scope === 'all_loads'
      ? t('{pct}% of all loads', { pct: p.commission_pct })
      : t('{pct}% of loads they dispatch', { pct: p.commission_pct }))
  }
  return parts.join(' + ')
}

const STATUS_COLOR: Record<StaffPayStatus, string> = {
  draft:     tone.warning,
  finalized: tone.info,
  paid:      tone.success,
}
const STATUS_WORD: Record<StaffPayStatus, string> = { draft: 'Draft', finalized: 'Finalized', paid: 'Paid' }

function initialsOf(name: string) {
  return (name || '?').split(/\s+/).filter(Boolean).map(n => n[0]).join('').slice(0, 2).toUpperCase() || '?'
}

/** Quiet input inside a label/value row; the row is the frame. */
const fieldCls =
  'dark:[color-scheme:dark] h-9 w-full rounded-md border border-transparent bg-transparent px-2.5 text-[15.5px] text-t-primary placeholder:text-subtle ' +
  'hover:bg-raised/60 focus:bg-surface focus:border-accent/50 focus:outline-none transition-colors'
/** Free-standing input: a hairline box. */
const inputCls =
  'dark:[color-scheme:dark] h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[15px] text-t-primary placeholder:text-subtle ' +
  'focus:border-accent/50 focus:outline-none transition-colors'
const smallBtn = 'h-8 px-3 text-[14.5px]'
const iconBtn = 'p-2 rounded-md text-t-subtle hover:text-t-primary hover:bg-raised transition-colors disabled:opacity-40'

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[150px_minmax(0,1fr)] items-center gap-3 px-4 py-1.5 min-h-[48px]">
      <span className="text-[14.5px] text-t-subtle">
        {label}
        {hint && <span className="block text-[13px] text-t-subtle">{hint}</span>}
      </span>
      {children}
    </div>
  )
}

/** Right-hand slide-out with a serif header and a button footer. */
function Drawer({ open, eyebrow, title, subtitle, onClose, children, footer }: {
  open: boolean; eyebrow: string; title: string; subtitle?: string; onClose: () => void
  children: React.ReactNode; footer?: React.ReactNode
}) {
  useScrollLock(open)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null
  return (
    <>
      <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px] z-[9998] animate-backdrop-in" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label={title}
        className="fixed right-0 top-0 h-screen w-full max-w-[640px] bg-bg border-l border-border z-[9999] flex flex-col shadow-2xl animate-panel-in">
        <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-4 border-b border-border shrink-0">
          <div className="min-w-0">
            <p className="eyebrow mb-1.5">{eyebrow}</p>
            <h2 className="font-display text-[29px] leading-tight text-t-primary truncate">{title}</h2>
            {subtitle && <p className="text-[14.5px] text-t-subtle mt-1">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="mt-1 p-1.5 rounded-md text-t-subtle hover:text-t-primary hover:bg-raised transition-colors" aria-label={t('Close')}>
            <X size={18} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 pt-1 pb-8">{children}</div>
        {footer && <div className="shrink-0 px-6 py-4 border-t border-border bg-surface flex items-center gap-2">{footer}</div>}
      </div>
    </>
  )
}

function ErrorBar({ error, onClose }: { error: string | null; onClose: () => void }) {
  if (!error) return null
  return (
    <div className="mt-4 flex items-start gap-2 rounded-xl border px-4 py-3 text-[14.5px]"
      style={{ color: tone.error, background: alpha(tone.error, 0.07), borderColor: alpha(tone.error, 0.3) }}>
      <span className="mt-[6px] w-[7px] h-[7px] rounded-full shrink-0" style={{ background: tone.error }} />
      <span className="flex-1">{error}</span>
      <button onClick={onClose} aria-label={t('Dismiss')}><X size={14} /></button>
    </div>
  )
}

function Loading() {
  return (
    <Panel>
      {[0, 1, 2].map(i => (
        <div key={i} className="flex items-center gap-3 px-4 py-3.5">
          <div className="w-8 h-8 rounded-full bg-raised animate-pulse" />
          <div className="flex-1 space-y-2">
            <div className="h-3 rounded bg-raised animate-pulse" style={{ width: `${30 + i * 12}%` }} />
            <div className="h-2.5 rounded bg-raised/70 animate-pulse" style={{ width: `${20 + i * 8}%` }} />
          </div>
        </div>
      ))}
    </Panel>
  )
}

// ── Pay setup form ────────────────────────────────────────────────────────────

function ProfilePanel({ member, onClose, onSaved }: {
  member: StaffPayMember; onClose: () => void; onSaved: () => void
}) {
  const p = member.profile
  const [workerType, setWorkerType] = useState<'1099' | 'w2'>(p?.worker_type ?? '1099')
  const [salary, setSalary] = useState(p?.weekly_salary?.toString() ?? '')
  const [hourly, setHourly] = useState(p?.hourly_rate?.toString() ?? '')
  const [pct, setPct] = useState(p?.commission_pct?.toString() ?? '')
  const [scope, setScope] = useState<'dispatched_by' | 'all_loads'>(p?.commission_scope ?? 'dispatched_by')
  const [notes, setNotes] = useState(p?.notes ?? '')
  const [taxType, setTaxType] = useState<'ssn' | 'ein'>(p?.tax_id_type ?? 'ssn')
  const [last4, setLast4] = useState(p?.tax_id_last4 ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const num = (v: string) => (v.trim() === '' ? null : Number(v))

  async function save() {
    const body: StaffPayProfileIn = {
      worker_type: workerType,
      weekly_salary: num(salary), hourly_rate: num(hourly), commission_pct: num(pct),
      commission_scope: scope, notes: notes.trim() || null,
      tax_id_type: last4 ? taxType : null, tax_id_last4: last4 || null,
    }
    if (last4 && !/^\d{4}$/.test(last4)) { setError(t('Enter exactly the last 4 digits of the SSN or EIN.')); return }
    if ([body.weekly_salary, body.hourly_rate, body.commission_pct].some(v => v != null && (!Number.isFinite(v) || v < 0))) {
      setError(t('Amounts must be positive numbers.')); return
    }
    setBusy(true)
    try { await api.staffPay.saveProfile(member.user_id, body); onSaved() }
    catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }

  return (
    <Drawer open eyebrow={t('Pay setup')} title={member.full_name}
      subtitle={t("Fill in any combination. Leave a field blank if it doesn't apply.")}
      onClose={onClose}
      footer={<>
        <button onClick={onClose} className={btn.secondary}>{t('Cancel')}</button>
        <span className="flex-1" />
        <button onClick={save} disabled={busy} className={btn.primary}>
          {busy ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} {t('Save pay setup')}
        </button>
      </>}>
      <ErrorBar error={error} onClose={() => setError(null)} />

      <SectionLabel className="mt-6">{t('Classification')}</SectionLabel>
      <div className="grid grid-cols-2 p-[3px] rounded-xl bg-surface border border-border">
        {([['1099', t('1099 contractor'), t('No taxes withheld')], ['w2', t('W-2 employee'), t('Withholding handled outside Olink')]] as const).map(([v, title, d]) => (
          <button key={v} type="button" onClick={() => setWorkerType(v)} aria-pressed={workerType === v}
            className={cn('text-left rounded-[9px] px-3.5 py-2.5 transition-colors', workerType === v ? 'bg-raised' : 'hover:bg-raised/50')}>
            <p className={cn('text-[15px]', workerType === v ? 'text-t-primary font-medium' : 'text-t-muted')}>{title}</p>
            <p className="text-[13.5px] text-t-subtle">{d}</p>
          </button>
        ))}
      </div>

      <SectionLabel className="mt-6">{t('Pay')}</SectionLabel>
      <Panel>
        <Field label={t('Weekly salary')} hint={t('Dollars')}>
          <input className={cn(fieldCls, 'tabular-nums')} inputMode="decimal" value={salary} onChange={e => setSalary(e.target.value)} placeholder={t('e.g. {n}', { n: 500 })} />
        </Field>
        <Field label={t('Hourly rate')} hint={t('Dollars per hour')}>
          <input className={cn(fieldCls, 'tabular-nums')} inputMode="decimal" value={hourly} onChange={e => setHourly(e.target.value)} placeholder={t('e.g. {n}', { n: 20 })} />
        </Field>
        <Field label={t('Commission')} hint={t('% of load revenue')}>
          <input className={cn(fieldCls, 'tabular-nums')} inputMode="decimal" value={pct} onChange={e => setPct(e.target.value)} placeholder={t('e.g. {n}', { n: 5 })} />
        </Field>
        {pct.trim() !== '' && (
          <div className="px-4 py-3 space-y-2">
            <p className="text-[14px] text-t-subtle">{t('Commission counts')}</p>
            {([
              ['dispatched_by', t('Loads they dispatch'), t('Counts loads where they assigned the driver or created the load. Starts counting from today.')],
              ['all_loads', t('All company loads'), t('Every load the company moves in the period. Use this if they are the only dispatcher.')],
            ] as const).map(([v, title, d]) => (
              <label key={v} className={cn('flex gap-3 rounded-lg border px-3.5 py-2.5 cursor-pointer transition-colors',
                scope === v ? 'border-accent/40 bg-accent/[0.06]' : 'border-border hover:bg-raised/50')}>
                <input type="radio" name="scope" checked={scope === v} onChange={() => setScope(v)} className="mt-1 accent-accent" />
                <span>
                  <span className="block text-[15px] text-t-primary">{title}</span>
                  <span className="block text-[13.5px] text-t-subtle leading-relaxed">{d}</span>
                </span>
              </label>
            ))}
          </div>
        )}
      </Panel>

      <SectionLabel className="mt-6">{t('Tax ID on pay statements')}</SectionLabel>
      <Panel>
        <Field label={t('Type')}>
          <select value={taxType} onChange={e => setTaxType(e.target.value as 'ssn' | 'ein')} className={fieldCls}>
            <option value="ssn">SSN</option>
            <option value="ein">EIN</option>
          </select>
        </Field>
        <Field label={t('Last 4 digits')} hint={t('Optional')}>
          <input className={cn(fieldCls, 'font-mono tracking-widest')} inputMode="numeric" maxLength={4}
            value={last4} onChange={e => setLast4(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="1234" />
        </Field>
      </Panel>
      <p className="text-[14px] text-t-subtle mt-2 px-1">
        {t('Only the last 4 digits are stored. Statements print it masked, e.g.')} <span className="font-mono">{taxType === 'ein' ? 'EIN xx-xxx' : 'SSN xxx-xx-'}{last4 || '1234'}</span>.
      </p>

      <SectionLabel className="mt-6">{t('Notes')}</SectionLabel>
      <textarea className={cn(inputCls, 'h-auto min-h-[76px] py-2 rounded-xl')} value={notes} onChange={e => setNotes(e.target.value)} placeholder={t('Optional, e.g. paid Fridays by Zelle')} />
    </Drawer>
  )
}

// ── Pay stub builder ──────────────────────────────────────────────────────────

// English here; translated at render time.
const KIND_WORD: Record<string, string> = {
  salary: 'Salary', hourly: 'Hourly', commission: 'Commission', bonus: 'Bonus',
  reimbursement: 'Reimbursement', deduction: 'Deduction',
}

function StubPanel({ member, existing, onClose, onSaved }: {
  member: StaffPayMember; existing: StaffPayStub | null; onClose: () => void; onSaved: () => void
}) {
  const week = lastWeek()
  const [start, setStart] = useState(existing?.period_start ?? week.start)
  const [end, setEnd] = useState(existing?.period_end ?? week.end)
  const [lines, setLines] = useState<StaffPayLine[]>(existing?.lines ?? [])
  const [loads, setLoads] = useState<StaffPayPreview['loads']>([])
  const [showLoads, setShowLoads] = useState(false)
  const [notes, setNotes] = useState(existing?.notes ?? '')
  const [loadingPreview, setLoadingPreview] = useState(false)
  const [busy, setBusy] = useState<'draft' | 'finalized' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const requestSeq = useRef(0)
  const refresh = useCallback(async (s: string, e: string) => {
    const seq = ++requestSeq.current
    setLoadingPreview(true)
    try {
      const p = await api.staffPay.preview(member.user_id, s, e)
      if (seq !== requestSeq.current) return  // a newer request superseded this one
      setLines(prev => {
        // Hours are typed in by hand — don't lose them when salary/commission are rebuilt.
        const hours = prev.find(l => l.kind === 'hourly')?.quantity
        const rebuilt = p.lines.map(l => (l.kind === 'hourly' && hours ? { ...l, quantity: hours } : l))
        // Keep extras (bonuses, deductions) the user already added.
        return [...rebuilt, ...prev.filter(l => ['bonus', 'reimbursement', 'deduction'].includes(l.kind))]
      })
      setLoads(p.loads)
      setError(null)
    } catch (err) {
      if (seq === requestSeq.current) setError((err as Error).message)
    } finally {
      if (seq === requestSeq.current) setLoadingPreview(false)
    }
  }, [member.user_id])

  useEffect(() => { if (!existing) refresh(week.start, week.end) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  function update(i: number, patch: Partial<StaffPayLine>) {
    setLines(ls => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)))
  }
  function add(kind: 'bonus' | 'reimbursement' | 'deduction') {
    const label = { bonus: 'Bonus', reimbursement: 'Reimbursement', deduction: 'Deduction' }[kind]
    setLines(ls => [...ls, { kind, label, quantity: null, rate: null, amount: 0 }])
  }

  const tot = useMemo(() => stubTotals(lines), [lines])

  async function save(status: 'draft' | 'finalized') {
    const payload = lines.map(l => ({ ...l, amount: lineAmount(l) }))
    setBusy(status)
    try {
      if (existing) {
        await api.staffPay.updateStub(existing.id, { period_start: start, period_end: end, lines: payload, notes, status })
      } else {
        await api.staffPay.createStub({ user_id: member.user_id, period_start: start, period_end: end, lines: payload, notes, status })
      }
      onSaved()
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(null) }
  }

  const numInput = (label: string, value: number | null, onChange: (n: number) => void, placeholder = '0') => (
    <label className="block">
      <span className="block text-[13.5px] text-t-subtle mb-1">{label}</span>
      <input className={cn(inputCls, 'text-right tabular-nums')} inputMode="decimal" placeholder={placeholder}
        value={value ?? ''} onChange={e => onChange(e.target.value === '' ? 0 : Number(e.target.value))} />
    </label>
  )

  const cantSave = !!busy || lines.length === 0 || tot.net < 0

  return (
    <Drawer open eyebrow={existing ? t('Edit pay stub') : t('New pay stub')} title={member.full_name}
      subtitle={member.profile?.worker_type === 'w2' ? t('W-2 employee') : t('1099 contractor · no taxes withheld')}
      onClose={onClose}
      footer={<>
        <div className="mr-auto">
          <p className="text-[13.5px] text-t-subtle">{t('Net pay')}</p>
          <p className="font-display text-[24px] leading-none tabular-nums" style={{ color: tot.net < 0 ? tone.error : tone.success }}>{money(tot.net)}</p>
        </div>
        <button onClick={() => save('draft')} disabled={cantSave} className={btn.secondary}>
          {busy === 'draft' && <Loader2 size={15} className="animate-spin" />} {t('Save draft')}
        </button>
        <button onClick={() => save('finalized')} disabled={cantSave} className={btn.primary}>
          {busy === 'finalized' ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} {t('Save and finalize')}
        </button>
      </>}>
      <ErrorBar error={error} onClose={() => setError(null)} />

      <SectionLabel className="mt-6">{t('Pay period')}</SectionLabel>
      <Panel>
        <Field label={t('From')}>
          <input type="date" className={fieldCls} value={start} onChange={e => setStart(e.target.value)} />
        </Field>
        <Field label={t('To')}>
          <input type="date" className={fieldCls} value={end} onChange={e => setEnd(e.target.value)} />
        </Field>
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <p className="text-[14px] text-t-subtle">{t('Rebuild salary, hours and commission from the pay setup.')}</p>
          <button onClick={() => refresh(start, end)} disabled={loadingPreview} className={cn(btn.ghost, smallBtn, 'shrink-0')}>
            {loadingPreview ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} {t('Recalculate')}
          </button>
        </div>
      </Panel>

      <SectionLabel className="mt-6">{t('Lines')}</SectionLabel>
      <Panel>
        {lines.map((l, i) => {
          const isDed = l.kind === 'deduction'
          return (
            <div key={i} className="px-4 py-3">
              <div className="flex items-center gap-3">
                <span className="w-[104px] shrink-0 text-[14px]" style={{ color: isDed ? tone.error : tone.muted }}>
                  {KIND_WORD[l.kind] ? t(KIND_WORD[l.kind]) /* i18n-ok */ : l.kind}
                </span>
                <input className={cn(inputCls, 'flex-1')} value={l.label} aria-label={t('Line label')} onChange={e => update(i, { label: e.target.value })} />
                <span className="w-28 text-right text-[15.5px] font-medium tabular-nums shrink-0" style={{ color: isDed ? tone.error : undefined }}>
                  {isDed ? `(${money(lineAmount(l))})` : money(lineAmount(l))}
                </span>
                <button onClick={() => setLines(ls => ls.filter((_, j) => j !== i))} className={cn(iconBtn, 'hover:text-danger')} aria-label={t('Remove line')}><X size={14} /></button>
              </div>
              {l.kind === 'hourly' && (
                <div className="grid grid-cols-2 gap-3 mt-2.5 pl-[116px] pr-11">
                  {numInput(t('Hours worked'), l.quantity, n => update(i, { quantity: n }))}
                  {numInput(t('Rate, $/hr'), l.rate, n => update(i, { rate: n }))}
                </div>
              )}
              {l.kind === 'commission' && (
                <div className="mt-2.5 pl-[116px] pr-11 space-y-2.5">
                  <div className="grid grid-cols-2 gap-3">
                    {numInput(t('Load revenue, $'), l.quantity, n => update(i, { quantity: n }))}
                    {numInput(t('Commission, %'), l.rate, n => update(i, { rate: n }))}
                  </div>
                  {loads.length > 0 && (
                    <button onClick={() => setShowLoads(v => !v)} className="flex items-center gap-1 text-[14px] text-accent hover:underline">
                      {showLoads ? <ChevronDown size={13} /> : <ChevronRight size={13} />} {loads.length === 1 ? t('1 load in this period') : t('{n} loads in this period', { n: loads.length })}
                    </button>
                  )}
                  {showLoads && (
                    <div className="rounded-lg border border-border divide-y divide-border">
                      {loads.map(ld => (
                        <div key={ld.id} className="flex items-center gap-3 px-3 py-2 text-[14px]">
                          <span className="text-t-subtle w-14 shrink-0">{ld.date ? fmtDay(ld.date) : '—'}</span>
                          <span className="flex-1 truncate text-t-primary">
                            {ld.load_number && <span className="font-mono text-t-subtle">#{ld.load_number} · </span>}{ld.route}
                          </span>
                          <span className="text-t-muted tabular-nums">{money(ld.rate)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {loads.length === 0 && !existing && (
                    <p className="text-[14px] text-t-subtle">
                      {t('No loads credited to {name} in this period. Loads are credited when they assign a driver or create the load.', { name: member.full_name })}
                    </p>
                  )}
                </div>
              )}
              {['salary', 'bonus', 'reimbursement', 'deduction'].includes(l.kind) && (
                <div className="mt-2.5 pl-[116px] w-[calc(116px+11rem)]">
                  {numInput(t('Amount, $'), l.amount, n => update(i, { amount: n }))}
                </div>
              )}
            </div>
          )
        })}
        {lines.length === 0 && !loadingPreview && (
          <p className="px-4 py-4 text-[14.5px] text-t-subtle">{t('No lines yet. Recalculate from the pay setup or add one below.')}</p>
        )}
        {lines.length === 0 && loadingPreview && (
          <p className="px-4 py-4 text-[14.5px] text-t-subtle flex items-center gap-2"><Loader2 size={13} className="animate-spin" /> {t('Building from the pay setup…')}</p>
        )}
        <div className="flex flex-wrap gap-2 px-4 py-3">
          {(['bonus', 'reimbursement', 'deduction'] as const).map(k => (
            <button key={k} onClick={() => add(k)} className={cn(btn.secondary, smallBtn)}>
              <Plus size={13} /> {t(KIND_WORD[k]) /* i18n-ok */}
            </button>
          ))}
        </div>
      </Panel>

      <SectionLabel className="mt-6">{t('Summary')}</SectionLabel>
      <Panel>
        <div className="flex items-baseline justify-between px-4 py-3">
          <span className="text-[14.5px] text-t-subtle">{t('Gross pay')}</span>
          <span className="font-display text-[19.5px] tabular-nums text-t-primary">{money(tot.gross)}</span>
        </div>
        <div className="flex items-baseline justify-between px-4 py-3">
          <span className="text-[14.5px] text-t-subtle">{t('Deductions')}</span>
          <span className="font-display text-[19.5px] tabular-nums" style={{ color: tot.ded ? tone.error : undefined }}>({money(tot.ded)})</span>
        </div>
        <div className="flex items-baseline justify-between px-4 py-4">
          <span className="text-[15.5px] font-medium text-t-primary">{t('Net pay')}</span>
          <span className="font-display text-[34px] leading-none tabular-nums" style={{ color: tot.net < 0 ? tone.error : tone.success }}>{money(tot.net)}</span>
        </div>
      </Panel>

      <SectionLabel className="mt-6">{t('Notes')}</SectionLabel>
      <textarea className={cn(inputCls, 'h-auto min-h-[70px] py-2 rounded-xl')} value={notes} onChange={e => setNotes(e.target.value)}
        placeholder={t('Optional, printed on the stub')} />
    </Drawer>
  )
}

// ── Manager view (owner / accountant) ─────────────────────────────────────────

function ManageStaffPay({ myRole, company }: { myRole: StaffRole; company: StubCompany }) {
  const [members, setMembers] = useState<StaffPayMember[]>([])
  const [stubs, setStubs] = useState<StaffPayStub[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [setupFor, setSetupFor] = useState<StaffPayMember | null>(null)
  const [stubFor, setStubFor] = useState<{ member: StaffPayMember; stub: StaffPayStub | null } | null>(null)
  const [me, setMe] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const [m, s] = await Promise.all([api.staffPay.profiles(), api.staffPay.stubs()])
      setMembers(m); setStubs(s); setError(null)
    } catch (e) { setError((e as Error).message) }
    finally { setLoading(false) }
  }, [])

  useEffect(() => {
    load()
    api.me().then(u => setMe(u.user_id)).catch(() => {})
  }, [load])


  async function setStatus(s: StaffPayStub, status: StaffPayStatus) {
    if (status === 'paid' && !window.confirm(t("Mark {amount} to {name} as paid? A paid stub can't be edited.", { amount: money(s.net_pay), name: s.employee_name }))) return
    setBusy(s.id)
    try { await api.staffPay.updateStub(s.id, { status }); await load() }
    catch (e) { setError((e as Error).message) }
    finally { setBusy(null) }
  }

  async function del(s: StaffPayStub) {
    if (!window.confirm(t('Delete this draft for {name}?', { name: s.employee_name }))) return
    setBusy(s.id)
    try { await api.staffPay.deleteStub(s.id); await load() }
    catch (e) { setError((e as Error).message) }
    finally { setBusy(null) }
  }

  const closeSetup = useCallback(() => setSetupFor(null), [])
  const closeStub = useCallback(() => setStubFor(null), [])

  const isSelf = (m: StaffPayMember) => m.user_id === me && myRole !== 'owner'
  const ytdTotal = members.reduce((sum, m) => sum + (m.ytd_paid || 0), 0)
  const owed = stubs.filter(s => s.status === 'finalized')
  const drafts = stubs.filter(s => s.status === 'draft').length

  return (
    <div>
      <StatRow items={[
        { value: money0(ytdTotal), label: t('paid this year') },
        { value: money0(owed.reduce((sum, s) => sum + s.net_pay, 0)), label: t('finalized, not yet paid'), color: owed.length ? tone.warning : undefined },
        { value: drafts, label: t('in draft'), color: drafts ? tone.warning : undefined },
        { value: members.length, label: members.length === 1 ? t('person on the team') : t('people on the team') },
      ]} />

      <ErrorBar error={error} onClose={() => setError(null)} />

      <SectionLabel>{t('Office team')}</SectionLabel>
      {loading ? <Loading /> : members.length === 0 ? (
        <Panel>
          <div className="px-5 py-10 text-center">
            <p className="font-display text-[24px] text-t-primary">{t('No office staff yet')}</p>
            <p className="text-[15px] text-t-subtle mt-1">{t('Invite people from Settings → Team, then set up their pay here.')}</p>
          </div>
        </Panel>
      ) : (
        <Panel>
          {members.map(m => (
            <div key={m.user_id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5">
              <div className="flex items-center gap-3 min-w-0 flex-1 basis-[280px]">
                <Avatar initials={initialsOf(m.full_name)} ring={m.profile ? tone.accent : undefined} />
                <div className="min-w-0">
                  <p className="text-[15.5px] font-medium text-t-primary truncate">{m.full_name}</p>
                  <p className="text-[14px] text-t-subtle truncate">
                    {t(ROLE_LABEL[m.role]) /* i18n-ok */}{m.profile ? ` · ${m.profile.worker_type === '1099' ? t('1099 contractor') : t('W-2 employee')}` : ''}
                    {' · '}
                    <span className={m.profile ? 'text-t-muted' : 'italic'}>{paySummary(m)}</span>
                  </p>
                </div>
              </div>
              <div className="text-right shrink-0 w-[120px]">
                <p className="font-display text-[19.5px] leading-tight tabular-nums text-t-primary">{money(m.ytd_paid)}</p>
                <p className="text-[13.5px] text-t-subtle">{t('paid this year')}</p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0 justify-end min-w-[320px]">
                {isSelf(m) ? (
                  <p className="text-[14px] text-t-subtle">{t('The owner handles your pay.')}</p>
                ) : (<>
                  {m.ytd_paid > 0 && (
                    <button onClick={() => printPaymentSummary(stubs.filter(s => s.user_id === m.user_id), company, new Date().getFullYear())}
                      title={t('All payments this year with the total')} className={cn(btn.secondary, smallBtn)}>
                      <Printer size={13} /> {t('Year summary')}
                    </button>
                  )}
                  <button onClick={() => setSetupFor(m)} className={cn(btn.secondary, smallBtn)}>
                    <Settings2 size={13} /> {m.profile ? t('Edit pay') : t('Set up pay')}
                  </button>
                  <button onClick={() => setStubFor({ member: m, stub: null })} disabled={!m.profile}
                    title={m.profile ? '' : t('Set up pay first')} className={cn(btn.ghost, smallBtn, 'disabled:opacity-40')}>
                    <Plus size={13} /> {t('New pay stub')}
                  </button>
                </>)}
              </div>
            </div>
          ))}
        </Panel>
      )}

      <SectionLabel>{t('Pay stubs')}</SectionLabel>
      {loading ? <Loading /> : stubs.length === 0 ? (
        <Panel>
          <div className="px-5 py-10 text-center">
            <p className="font-display text-[24px] text-t-primary">{t('No pay stubs yet')}</p>
            <p className="text-[15px] text-t-subtle mt-1">{t("Set up someone's pay, then create their first weekly stub.")}</p>
          </div>
        </Panel>
      ) : (
        <Panel>
          {stubs.map(s => {
            const member = members.find(m => m.user_id === s.user_id)
            const locked = member ? isSelf(member) : false
            return (
              <div key={s.id} className="flex items-center gap-4 px-4 py-3 min-h-[60px]">
                <Avatar initials={initialsOf(s.employee_name)} size={30} />
                <div className="min-w-0 flex-1">
                  <p className="text-[15.5px] font-medium text-t-primary truncate">{s.employee_name}</p>
                  <p className="text-[14px] text-t-subtle truncate">
                    {fmtDay(s.period_start)} – {fmtDay(s.period_end)}
                    {s.position ? ` · ${s.position}` : ''} · {t('gross {amount}', { amount: money(s.gross_pay) })}
                  </p>
                </div>
                <span className="font-display text-[19.5px] font-medium tabular-nums text-t-primary w-[120px] text-right shrink-0">{money(s.net_pay)}</span>
                <span className="w-[92px] shrink-0"><StatusDot color={STATUS_COLOR[s.status]} label={t(STATUS_WORD[s.status]) /* i18n-ok */} /></span>
                <div className="flex items-center gap-1 justify-end shrink-0 w-[236px]">
                  {!locked && s.status === 'draft' && (
                    <button onClick={() => setStatus(s, 'finalized')} disabled={busy === s.id} className={cn(btn.ghost, smallBtn)}>{t('Finalize')}</button>
                  )}
                  {!locked && s.status === 'finalized' && (<>
                    <button onClick={() => setStatus(s, 'draft')} disabled={busy === s.id} title={t('Back to draft')} aria-label={t('Back to draft')} className={iconBtn}>
                      <Undo2 size={15} />
                    </button>
                    <button onClick={() => setStatus(s, 'paid')} disabled={busy === s.id} className={cn(btn.ghost, smallBtn)}>
                      <Check size={13} /> {t('Mark paid')}
                    </button>
                  </>)}
                  {!locked && s.status === 'draft' && member && (
                    <button onClick={() => setStubFor({ member, stub: s })} title={t('Edit')} aria-label={t('Edit')} className={iconBtn}><Pencil size={15} /></button>
                  )}
                  <button onClick={() => printStaffStub(s, company)} title={t('Print / PDF')} aria-label={t('Print')} className={iconBtn}><Printer size={15} /></button>
                  {!locked && s.status === 'draft' && (
                    <button onClick={() => del(s)} disabled={busy === s.id} title={t('Delete draft')} aria-label={t('Delete draft')}
                      className={cn(iconBtn, 'hover:text-danger')}><Trash2 size={15} /></button>
                  )}
                </div>
              </div>
            )
          })}
        </Panel>
      )}
      <p className="text-[14px] text-t-subtle mt-3 px-1">
        {t("Olink records pay; it doesn't send money or withhold tax. Pay the employee the usual way, then mark the stub paid.")}
      </p>

      {setupFor && (
        <ProfilePanel member={setupFor} onClose={closeSetup}
          onSaved={() => { setSetupFor(null); load() }} />
      )}
      {stubFor && (
        <StubPanel member={stubFor.member} existing={stubFor.stub} onClose={closeStub}
          onSaved={() => { setStubFor(null); load() }} />
      )}
    </div>
  )
}

function money0(n: number) {
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
}

// ── Employee view (everyone else) ─────────────────────────────────────────────

function MyPayStubs({ company }: { company: StubCompany }) {
  const [stubs, setStubs] = useState<StaffPayStub[]>([])
  const [ytd, setYtd] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api.staffPay.mine()
      .then(r => { setStubs(r.stubs); setYtd(r.ytd_paid) })
      .catch(e => setError((e as Error).message))
      .finally(() => setLoading(false))
  }, [])

  return (
    <div>
      <StatRow items={[
        { value: money(ytd), label: t('paid to you this year') },
        { value: stubs.length, label: stubs.length === 1 ? t('pay stub') : t('pay stubs') },
      ]} />
      <ErrorBar error={error} onClose={() => setError(null)} />

      <SectionLabel
        action={ytd > 0 ? t('Print year summary') : undefined}
        onAction={() => printPaymentSummary(stubs, company, new Date().getFullYear())}
      >
        {t('Your pay stubs')}
      </SectionLabel>
      {loading ? <Loading /> : stubs.length === 0 ? (
        <Panel>
          <div className="px-5 py-10 text-center">
            <p className="font-display text-[24px] text-t-primary">{t('No pay stubs yet')}</p>
            <p className="text-[15px] text-t-subtle mt-1">{t('They appear here once the owner finalizes them.')}</p>
          </div>
        </Panel>
      ) : (
        <Panel>
          {stubs.map(s => (
            <div key={s.id} className="flex items-center gap-4 px-4 py-3 min-h-[60px]">
              <div className="min-w-0 flex-1">
                <p className="text-[15.5px] font-medium text-t-primary">{fmtDay(s.period_start)} – {fmtDay(s.period_end)}</p>
                <p className="text-[14px] text-t-subtle">{t('Gross {amount}', { amount: money(s.gross_pay) })}</p>
              </div>
              <span className="font-display text-[19.5px] font-medium tabular-nums text-t-primary w-[120px] text-right">{money(s.net_pay)}</span>
              <span className="w-[92px]"><StatusDot color={STATUS_COLOR[s.status]} label={t(STATUS_WORD[s.status]) /* i18n-ok */} /></span>
              <button onClick={() => printStaffStub(s, company)} title={t('Print / PDF')} aria-label={t('Print')} className={iconBtn}><Printer size={15} /></button>
            </div>
          ))}
        </Panel>
      )}
    </div>
  )
}

// ── Entry ─────────────────────────────────────────────────────────────────────

/** The page header (PageHeader in payroll/page.tsx) carries the title and the who-sees-what sentence. */
export default function StaffPayroll({ myRole, carrierName }: { myRole: StaffRole | null; carrierName: string }) {
  // Pay stubs are issued under the carrier's real business details (Settings → Carrier).
  const [company, setCompany] = useState<StubCompany>({
    name: carrierName, address: null, phone: null, email: null, mc_number: null, dot_number: null,
  })
  useEffect(() => {
    api.carrier.get().then(c => setCompany({
      name: c.name || carrierName,
      address: c.address, phone: c.contact_phone, email: c.contact_email,
      mc_number: c.mc_number, dot_number: c.dot_number,
    })).catch(() => {})
  }, [carrierName])

  if (myRole === null) return <Loading />
  const manages = myRole === 'owner' || myRole === 'accountant'
  return manages ? <ManageStaffPay myRole={myRole} company={company} /> : <MyPayStubs company={company} />
}
