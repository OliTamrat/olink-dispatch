'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Briefcase, Check, ChevronDown, ChevronRight, Loader2, Pencil, Plus, Printer,
  RefreshCw, Settings2, Trash2, Undo2, Wallet, X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  api, type StaffPayLine, type StaffPayMember, type StaffPayPreview, type StaffPayProfileIn,
  type StaffPayStatus, type StaffPayStub, type StaffRole,
} from '@/lib/api'
import { printPaymentSummary, printStaffStub, type StubCompany } from '@/lib/staffPayStub'

// ── Helpers ───────────────────────────────────────────────────────────────────

const ROLE_LABEL: Record<StaffRole, string> = {
  owner: 'Owner', dispatcher: 'Dispatcher', driver_manager: 'Driver manager',
  accountant: 'Accountant', read_only: 'Read-only',
}

const STATUS_BADGE: Record<StaffPayStatus, string> = {
  draft:     'bg-warning/10 text-warning border-warning/30',
  finalized: 'bg-cyan/10 text-cyan border-cyan/30',
  paid:      'bg-available/10 text-available border-available/30',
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
  return new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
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
  if (!p) return 'Pay not set up'
  const parts: string[] = []
  if (p.weekly_salary != null) parts.push(`${money(p.weekly_salary)}/week`)
  if (p.hourly_rate != null) parts.push(`${money(p.hourly_rate)}/hr`)
  if (p.commission_pct != null) {
    parts.push(`${p.commission_pct}% of ${p.commission_scope === 'all_loads' ? 'all loads' : 'loads they dispatch'}`)
  }
  return parts.join(' + ')
}

const inputCls = 'w-full rounded-md border border-border bg-surface px-3 py-2 text-[13px] text-t-primary placeholder-t-subtle focus:border-cyan focus:outline-none transition-colors'
const labelCls = 'block text-[11px] font-semibold text-t-muted mb-1.5'

function Panel({ open, title, subtitle, onClose, children, footer }: {
  open: boolean; title: string; subtitle?: string; onClose: () => void
  children: React.ReactNode; footer?: React.ReactNode
}) {
  if (!open) return null
  return (
    <>
      <div className="fixed inset-0 bg-black/50 z-[9998]" onClick={onClose} />
      <div className="fixed right-0 top-0 h-screen w-full max-w-[620px] bg-surface border-l border-border z-[9999] flex flex-col shadow-2xl">
        <div className="flex items-start justify-between px-6 py-4 border-b border-border">
          <div>
            <h2 className="text-[15px] font-bold text-t-primary">{title}</h2>
            {subtitle && <p className="text-[12px] text-t-subtle mt-0.5">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="text-t-subtle hover:text-t-primary" aria-label="Close"><X size={16} /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">{children}</div>
        {footer && <div className="px-6 py-4 border-t border-border flex items-center gap-2">{footer}</div>}
      </div>
    </>
  )
}

function ErrorBar({ error, onClose }: { error: string | null; onClose: () => void }) {
  if (!error) return null
  return (
    <div className="flex items-start gap-2 rounded-md border border-critical/30 bg-critical/10 px-4 py-3 text-[13px] text-critical">
      <span className="flex-1">{error}</span>
      <button onClick={onClose} aria-label="Dismiss"><X size={14} /></button>
    </div>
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
    if (last4 && !/^\d{4}$/.test(last4)) { setError('Enter exactly the last 4 digits of the SSN or EIN.'); return }
    if ([body.weekly_salary, body.hourly_rate, body.commission_pct].some(v => v != null && (!Number.isFinite(v) || v < 0))) {
      setError('Amounts must be positive numbers.'); return
    }
    setBusy(true)
    try { await api.staffPay.saveProfile(member.user_id, body); onSaved() }
    catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }

  return (
    <Panel open title={`Pay setup — ${member.full_name}`} subtitle="Fill in any combination. Leave a field blank if it doesn't apply."
      onClose={onClose}
      footer={<>
        <button onClick={save} disabled={busy}
          className="flex items-center gap-1.5 px-4 py-2 bg-cyan text-accent-ink text-[12px] font-bold rounded-md hover:opacity-90 disabled:opacity-40">
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Save pay setup
        </button>
        <button onClick={onClose} className="px-4 py-2 border border-border text-t-muted text-[12px] rounded-md hover:bg-raised">Cancel</button>
      </>}>
      <ErrorBar error={error} onClose={() => setError(null)} />
      <div>
        <label className={labelCls}>Classification</label>
        <div className="grid grid-cols-2 gap-2">
          {([['1099', '1099 contractor', 'No taxes withheld'], ['w2', 'W-2 employee', 'Withholding handled outside Olink']] as const).map(([v, t, d]) => (
            <button key={v} type="button" onClick={() => setWorkerType(v)}
              className={cn('text-left rounded-md border px-3 py-2', workerType === v ? 'bg-cyan/10 border-cyan/40' : 'border-border hover:bg-raised')}>
              <p className={cn('text-[12px] font-semibold', workerType === v ? 'text-cyan' : 'text-t-primary')}>{t}</p>
              <p className="text-[11px] text-t-subtle">{d}</p>
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelCls}>Weekly salary ($)</label>
          <input className={inputCls} inputMode="decimal" value={salary} onChange={e => setSalary(e.target.value)} placeholder="e.g. 500" />
        </div>
        <div>
          <label className={labelCls}>Hourly rate ($/hr)</label>
          <input className={inputCls} inputMode="decimal" value={hourly} onChange={e => setHourly(e.target.value)} placeholder="e.g. 20" />
        </div>
      </div>
      <div>
        <label className={labelCls}>Commission (% of load revenue)</label>
        <input className={inputCls} inputMode="decimal" value={pct} onChange={e => setPct(e.target.value)} placeholder="e.g. 5" />
        {pct.trim() !== '' && (
          <div className="mt-2 space-y-1.5">
            {([
              ['dispatched_by', 'Loads they dispatch', 'Counts loads where they assigned the driver or created the load. Starts counting from today.'],
              ['all_loads', 'All company loads', 'Every load the company moves in the period. Use this if they are the only dispatcher.'],
            ] as const).map(([v, t, d]) => (
              <label key={v} className={cn('flex gap-2.5 rounded-md border px-3 py-2 cursor-pointer', scope === v ? 'border-cyan/40 bg-cyan/5' : 'border-border')}>
                <input type="radio" name="scope" checked={scope === v} onChange={() => setScope(v)} className="mt-0.5 accent-cyan" />
                <span>
                  <span className="block text-[12px] font-semibold text-t-primary">{t}</span>
                  <span className="block text-[11px] text-t-subtle">{d}</span>
                </span>
              </label>
            ))}
          </div>
        )}
      </div>
      <div>
        <label className={labelCls}>Tax ID on pay statements (optional)</label>
        <div className="grid grid-cols-[auto_1fr] gap-2">
          <select value={taxType} onChange={e => setTaxType(e.target.value as 'ssn' | 'ein')}
            className="rounded-md border border-border bg-surface px-3 py-2 text-[13px] text-t-primary focus:border-cyan focus:outline-none">
            <option value="ssn">SSN</option>
            <option value="ein">EIN</option>
          </select>
          <input className={cn(inputCls, 'font-mono tracking-widest')} inputMode="numeric" maxLength={4}
            value={last4} onChange={e => setLast4(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="Last 4 digits" />
        </div>
        <p className="text-[11px] text-t-subtle mt-1">
          Only the last 4 digits are stored. Statements print it masked, e.g. {taxType === 'ein' ? 'EIN xx-xxx' : 'SSN xxx-xx-'}{last4 || '1234'}.
        </p>
      </div>
      <div>
        <label className={labelCls}>Notes (optional)</label>
        <textarea className={cn(inputCls, 'min-h-[70px]')} value={notes} onChange={e => setNotes(e.target.value)} placeholder="e.g. Paid Fridays by Zelle" />
      </div>
    </Panel>
  )
}

// ── Pay stub builder ──────────────────────────────────────────────────────────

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

  const t = useMemo(() => stubTotals(lines), [lines])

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

  const numInput = (value: number | null, onChange: (n: number) => void, placeholder = '0') => (
    <input className={cn(inputCls, 'text-right font-mono')} inputMode="decimal" placeholder={placeholder}
      value={value ?? ''} onChange={e => onChange(e.target.value === '' ? 0 : Number(e.target.value))} />
  )

  return (
    <Panel open title={`${existing ? 'Edit' : 'New'} pay stub — ${member.full_name}`}
      subtitle={member.profile?.worker_type === 'w2' ? 'W-2 employee' : '1099 contractor · no taxes withheld'}
      onClose={onClose}
      footer={<>
        <button onClick={() => save('finalized')} disabled={!!busy || lines.length === 0 || t.net < 0}
          className="flex items-center gap-1.5 px-4 py-2 bg-cyan text-accent-ink text-[12px] font-bold rounded-md hover:opacity-90 disabled:opacity-40">
          {busy === 'finalized' ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Save &amp; finalize
        </button>
        <button onClick={() => save('draft')} disabled={!!busy || lines.length === 0 || t.net < 0}
          className="flex items-center gap-1.5 px-4 py-2 border border-border text-t-primary text-[12px] font-semibold rounded-md hover:bg-raised disabled:opacity-40">
          {busy === 'draft' && <Loader2 size={13} className="animate-spin" />} Save draft
        </button>
        <span className="flex-1" />
        <span className="text-[12px] text-t-subtle">Net</span>
        <span className={cn('text-[16px] font-bold font-mono', t.net < 0 ? 'text-critical' : 'text-available')}>{money(t.net)}</span>
      </>}>
      <ErrorBar error={error} onClose={() => setError(null)} />

      <div className="grid grid-cols-[1fr_1fr_auto] gap-3 items-end">
        <div><label className={labelCls}>Period start</label>
          <input type="date" className={inputCls} value={start} onChange={e => setStart(e.target.value)} /></div>
        <div><label className={labelCls}>Period end</label>
          <input type="date" className={inputCls} value={end} onChange={e => setEnd(e.target.value)} /></div>
        <button onClick={() => refresh(start, end)} disabled={loadingPreview}
          className="flex items-center gap-1.5 h-[38px] px-3 border border-cyan/30 text-cyan text-[12px] font-semibold rounded-md hover:bg-cyan/10 disabled:opacity-40"
          title="Rebuild salary, hours and commission from the pay setup">
          {loadingPreview ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Recalculate
        </button>
      </div>

      <div className="space-y-2">
        {lines.map((l, i) => (
          <div key={i} className="rounded-md border border-border bg-card px-3 py-2.5">
            <div className="flex items-center gap-2">
              <span className={cn('text-[10px] font-bold uppercase tracking-wide w-24 shrink-0',
                l.kind === 'deduction' ? 'text-critical' : 'text-t-subtle')}>{l.kind}</span>
              <input className={cn(inputCls, 'py-1.5')} value={l.label} onChange={e => update(i, { label: e.target.value })} />
              <span className={cn('w-28 text-right font-mono text-[13px] shrink-0', l.kind === 'deduction' ? 'text-critical' : 'text-t-primary')}>
                {l.kind === 'deduction' ? `(${money(lineAmount(l))})` : money(lineAmount(l))}
              </span>
              <button onClick={() => setLines(ls => ls.filter((_, j) => j !== i))} className="text-t-subtle hover:text-critical p-1" aria-label="Remove line"><X size={13} /></button>
            </div>
            {l.kind === 'hourly' && (
              <div className="grid grid-cols-2 gap-2 mt-2 pl-[104px] pr-9">
                <div><label className={labelCls}>Hours worked</label>{numInput(l.quantity, n => update(i, { quantity: n }))}</div>
                <div><label className={labelCls}>Rate ($/hr)</label>{numInput(l.rate, n => update(i, { rate: n }))}</div>
              </div>
            )}
            {l.kind === 'commission' && (
              <div className="mt-2 pl-[104px] pr-9 space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <div><label className={labelCls}>Load revenue ($)</label>{numInput(l.quantity, n => update(i, { quantity: n }))}</div>
                  <div><label className={labelCls}>Commission (%)</label>{numInput(l.rate, n => update(i, { rate: n }))}</div>
                </div>
                {loads.length > 0 && (
                  <button onClick={() => setShowLoads(v => !v)} className="flex items-center gap-1 text-[11px] text-cyan">
                    {showLoads ? <ChevronDown size={12} /> : <ChevronRight size={12} />} {loads.length} loads in this period
                  </button>
                )}
                {showLoads && (
                  <div className="rounded border border-border divide-y divide-border/50">
                    {loads.map(ld => (
                      <div key={ld.id} className="flex items-center gap-2 px-2.5 py-1.5 text-[11px]">
                        <span className="text-t-subtle w-14 shrink-0">{ld.date ? fmtDay(ld.date) : '—'}</span>
                        <span className="flex-1 truncate text-t-primary">{ld.load_number ? `#${ld.load_number} · ` : ''}{ld.route}</span>
                        <span className="font-mono text-t-muted">{money(ld.rate)}</span>
                      </div>
                    ))}
                  </div>
                )}
                {loads.length === 0 && !existing && (
                  <p className="text-[11px] text-t-subtle">
                    No loads credited to {member.full_name} in this period. Loads are credited when they assign a driver or create the load.
                  </p>
                )}
              </div>
            )}
            {['salary', 'bonus', 'reimbursement', 'deduction'].includes(l.kind) && (
              <div className="mt-2 pl-[104px] pr-9 w-[calc(104px+11rem)]">
                <label className={labelCls}>Amount ($)</label>{numInput(l.amount, n => update(i, { amount: n }))}
              </div>
            )}
          </div>
        ))}
        {lines.length === 0 && !loadingPreview && (
          <p className="text-[12px] text-t-subtle">No lines yet. Recalculate from the pay setup or add one below.</p>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {(['bonus', 'reimbursement', 'deduction'] as const).map(k => (
          <button key={k} onClick={() => add(k)}
            className="flex items-center gap-1 px-3 py-1.5 border border-border text-t-muted text-[12px] rounded-md hover:bg-raised capitalize">
            <Plus size={12} /> {k}
          </button>
        ))}
      </div>

      <div className="rounded-md border border-border bg-card px-4 py-3 space-y-1 text-[13px]">
        <div className="flex justify-between"><span className="text-t-subtle">Gross pay</span><span className="font-mono text-t-primary">{money(t.gross)}</span></div>
        <div className="flex justify-between"><span className="text-t-subtle">Deductions</span><span className="font-mono text-critical">({money(t.ded)})</span></div>
        <div className="flex justify-between pt-1 border-t border-border font-bold"><span className="text-t-primary">Net pay</span><span className="font-mono text-available">{money(t.net)}</span></div>
      </div>

      <div>
        <label className={labelCls}>Notes (optional, printed on the stub)</label>
        <textarea className={cn(inputCls, 'min-h-[60px]')} value={notes} onChange={e => setNotes(e.target.value)} />
      </div>
    </Panel>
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
    if (status === 'paid' && !window.confirm(`Mark ${money(s.net_pay)} to ${s.employee_name} as paid? A paid stub can't be edited.`)) return
    setBusy(s.id)
    try { await api.staffPay.updateStub(s.id, { status }); await load() }
    catch (e) { setError((e as Error).message) }
    finally { setBusy(null) }
  }

  async function del(s: StaffPayStub) {
    if (!window.confirm(`Delete this draft for ${s.employee_name}?`)) return
    setBusy(s.id)
    try { await api.staffPay.deleteStub(s.id); await load() }
    catch (e) { setError((e as Error).message) }
    finally { setBusy(null) }
  }

  if (loading) return <div className="flex justify-center py-16 text-t-subtle"><Loader2 size={18} className="animate-spin" /></div>

  const isSelf = (m: StaffPayMember) => m.user_id === me && myRole !== 'owner'

  return (
    <div className="space-y-6">
      <ErrorBar error={error} onClose={() => setError(null)} />

      <section>
        <h2 className="text-[13px] font-bold text-t-primary mb-3">Office team</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {members.map(m => (
            <div key={m.user_id} className="rounded-lg border border-border bg-card p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-t-primary truncate">{m.full_name}</p>
                  <p className="text-[11px] text-t-subtle">
                    {ROLE_LABEL[m.role]}{m.profile ? ` · ${m.profile.worker_type === '1099' ? '1099 contractor' : 'W-2 employee'}` : ''}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-t-subtle">Paid this year</p>
                  <p className="text-[14px] font-bold font-mono text-available">{money(m.ytd_paid)}</p>
                </div>
              </div>
              <p className={cn('text-[12px] mt-3', m.profile ? 'text-t-muted' : 'text-t-subtle italic')}>{paySummary(m)}</p>
              <div className="flex gap-2 mt-3">
                {isSelf(m) ? (
                  <p className="text-[11px] text-t-subtle">The owner handles your pay.</p>
                ) : (<>
                  <button onClick={() => setSetupFor(m)}
                    className="flex items-center gap-1.5 px-3 py-1.5 border border-border text-t-primary text-[12px] rounded-md hover:bg-raised">
                    <Settings2 size={12} /> {m.profile ? 'Edit pay setup' : 'Set up pay'}
                  </button>
                  <button onClick={() => setStubFor({ member: m, stub: null })} disabled={!m.profile}
                    title={m.profile ? '' : 'Set up pay first'}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-cyan text-accent-ink text-[12px] font-semibold rounded-md hover:opacity-90 disabled:opacity-30">
                    <Plus size={12} /> New pay stub
                  </button>
                  {m.ytd_paid > 0 && (
                    <button onClick={() => printPaymentSummary(stubs.filter(s => s.user_id === m.user_id), company, new Date().getFullYear())}
                      title="All payments this year with the total"
                      className="flex items-center gap-1.5 px-3 py-1.5 border border-border text-t-primary text-[12px] rounded-md hover:bg-raised">
                      <Printer size={12} /> Year summary
                    </button>
                  )}
                </>)}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2 className="text-[13px] font-bold text-t-primary mb-3">Pay stubs</h2>
        {stubs.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border py-10 text-center text-[12px] text-t-subtle">
            No pay stubs yet. Set up someone&apos;s pay, then create their first weekly stub.
          </div>
        ) : (
          <div className="rounded-lg border border-border bg-card divide-y divide-border/50">
            {stubs.map(s => {
              const member = members.find(m => m.user_id === s.user_id)
              const locked = member ? isSelf(member) : false
              return (
                <div key={s.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-medium text-t-primary truncate">{s.employee_name}</p>
                    <p className="text-[11px] text-t-subtle">{fmtDay(s.period_start)} – {fmtDay(s.period_end)} · gross {money(s.gross_pay)}</p>
                  </div>
                  <span className="text-[14px] font-bold font-mono text-t-primary">{money(s.net_pay)}</span>
                  <span className={cn('text-[10px] font-bold uppercase px-2 py-0.5 rounded border', STATUS_BADGE[s.status])}>{s.status}</span>
                  <div className="flex items-center gap-1">
                    <button onClick={() => printStaffStub(s, company)}
                      title="Print / PDF" className="p-1.5 text-t-subtle hover:text-t-primary"><Printer size={14} /></button>
                    {!locked && s.status === 'draft' && member && (
                      <button onClick={() => setStubFor({ member, stub: s })} title="Edit" className="p-1.5 text-t-subtle hover:text-t-primary"><Pencil size={14} /></button>
                    )}
                    {!locked && s.status === 'draft' && (
                      <button onClick={() => setStatus(s, 'finalized')} disabled={busy === s.id}
                        className="px-2.5 py-1 text-[11px] font-semibold text-cyan border border-cyan/30 rounded hover:bg-cyan/10">Finalize</button>
                    )}
                    {!locked && s.status === 'finalized' && (<>
                      <button onClick={() => setStatus(s, 'draft')} disabled={busy === s.id} title="Back to draft"
                        className="p-1.5 text-t-subtle hover:text-t-primary"><Undo2 size={14} /></button>
                      <button onClick={() => setStatus(s, 'paid')} disabled={busy === s.id}
                        className="px-2.5 py-1 text-[11px] font-semibold text-black bg-available rounded hover:opacity-90">Mark paid</button>
                    </>)}
                    {!locked && s.status === 'draft' && (
                      <button onClick={() => del(s)} disabled={busy === s.id} title="Delete draft"
                        className="p-1.5 text-t-subtle hover:text-critical"><Trash2 size={14} /></button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
        <p className="text-[11px] text-t-subtle mt-2">
          Olink records pay; it doesn&apos;t send money or withhold tax. Pay the employee the usual way, then mark the stub paid.
        </p>
      </section>

      {setupFor && (
        <ProfilePanel member={setupFor} onClose={() => setSetupFor(null)}
          onSaved={() => { setSetupFor(null); load() }} />
      )}
      {stubFor && (
        <StubPanel member={stubFor.member} existing={stubFor.stub} onClose={() => setStubFor(null)}
          onSaved={() => { setStubFor(null); load() }} />
      )}
    </div>
  )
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

  if (loading) return <div className="flex justify-center py-16 text-t-subtle"><Loader2 size={18} className="animate-spin" /></div>

  return (
    <div className="space-y-4">
      <ErrorBar error={error} onClose={() => setError(null)} />
      <div className="flex items-end gap-3">
        <div className="rounded-lg border border-border bg-card px-4 py-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-t-subtle">Paid to you this year</p>
          <p className="text-xl font-bold font-mono text-available">{money(ytd)}</p>
        </div>
        {ytd > 0 && (
          <button onClick={() => printPaymentSummary(stubs, company, new Date().getFullYear())}
            className="flex items-center gap-1.5 px-3 py-2 border border-border text-t-primary text-[12px] rounded-md hover:bg-raised">
            <Printer size={12} /> Year summary
          </button>
        )}
      </div>
      {stubs.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border py-10 text-center text-[12px] text-t-subtle">
          No pay stubs yet. They appear here once the owner finalizes them.
        </div>
      ) : (
        <div className="rounded-lg border border-border bg-card divide-y divide-border/50">
          {stubs.map(s => (
            <div key={s.id} className="flex items-center gap-3 px-4 py-3">
              <div className="flex-1">
                <p className="text-[13px] font-medium text-t-primary">{fmtDay(s.period_start)} – {fmtDay(s.period_end)}</p>
                <p className="text-[11px] text-t-subtle">gross {money(s.gross_pay)}</p>
              </div>
              <span className="text-[14px] font-bold font-mono text-t-primary">{money(s.net_pay)}</span>
              <span className={cn('text-[10px] font-bold uppercase px-2 py-0.5 rounded border', STATUS_BADGE[s.status])}>{s.status}</span>
              <button onClick={() => printStaffStub(s, company)} title="Print / PDF"
                className="p-1.5 text-t-subtle hover:text-t-primary"><Printer size={14} /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Entry ─────────────────────────────────────────────────────────────────────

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

  if (myRole === null) {
    return <div className="flex justify-center py-16 text-t-subtle"><Loader2 size={18} className="animate-spin" /></div>
  }
  const manages = myRole === 'owner' || myRole === 'accountant'
  return (
    <div>
      <div className="flex items-center gap-2 mb-5">
        {manages ? <Briefcase size={15} className="text-cyan" /> : <Wallet size={15} className="text-cyan" />}
        <p className="text-[12px] text-t-subtle">
          {manages
            ? 'Weekly pay for dispatchers and office staff: salary, hours, commission on loads, bonuses.'
            : 'Your pay stubs from the company.'}
        </p>
      </div>
      {manages ? <ManageStaffPay myRole={myRole} company={company} /> : <MyPayStubs company={company} />}
    </div>
  )
}
