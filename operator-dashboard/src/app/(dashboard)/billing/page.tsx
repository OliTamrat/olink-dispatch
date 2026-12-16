'use client'

/**
 * Billing (redesign v5): invoices and the delivered loads still to bill.
 *
 * Every number comes from the server: invoice totals from /operator/invoices,
 * loads from /operator/loads. A delivered load with a live invoice moves out of
 * "Loads to bill" and into the invoice list. If the invoice routes don't answer,
 * the loads list still works and the invoice numbers show as a dash.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { Search, ChevronRight, RefreshCw, Receipt, Settings2, BookOpen } from 'lucide-react'
import { api, type ApiInvoice, type ApiLoad, type InvoiceList, type StaffRole } from '@/lib/api'
import { t, dateLocale } from '@/lib/i18n'
import { cn, takeParam } from '@/lib/utils'
import { tone } from '@/lib/palette'
import SlideOut from '@/components/SlideOut'
import { PageHeader, Panel, Row, StatusDot, btn } from '@/components/ui'
import { KpiStrip, LoadRow, money, type Kpi } from '@/components/v5'
import { BillingSettingsModal, InvoicePanel, InvoiceStatusDot, MONEY_ROLES, PaymentFollowups, SETTINGS_ROLES, fmtDay, fmtMoney } from '@/components/Invoices'
import { ListCard, Toolbar, GroupHeader, EmptyState, ErrorBanner, SkeletonRows, optionsFrom, dateWindowOptions, inWindow, matches } from '@/components/ListKit'

const DONE = new Set(['delivered', 'cancelled'])

/** Where a load stands for billing. Cancelled loads aren't billed and stay out of the list. */
type Bill = 'norate' | 'ready' | 'road'
function billOf(l: ApiLoad, billed?: Set<string>): Bill | null {
  if (billed?.has(l.id)) return null
  if (l.status === 'delivered') return l.rate ? 'ready' : 'norate'
  if (!DONE.has(l.status)) return 'road'
  return null
}
const GROUP_ORDER: Bill[] = ['norate', 'ready', 'road']
const GROUP_LABEL: Record<Bill, string> = { norate: 'Delivered with no rate', ready: 'Ready to bill', road: 'Still on the road' }
const GROUP_COLOR: Record<Bill, string> = { norate: tone.warning, ready: tone.success, road: tone.accent }

type ChipKey = 'all' | 'delivered' | 'road' | 'norate'
const CHIP_LABEL: Record<ChipKey, string> = { all: 'All', delivered: 'Delivered', road: 'Still on the road', norate: 'No rate' }
type SortKey = 'smart' | 'newest' | 'rate' | 'broker'

/** The date that matters for billing: delivery once delivered, otherwise pickup. */
const billDate = (l: ApiLoad) => (l.status === 'delivered'
  ? (l.delivery_time ?? l.updated_at ?? l.created_at)
  : (l.pickup_time ?? l.delivery_time ?? l.created_at))
const ts = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() || 0 : 0)

/** "Dallas, TX" from a full street address; falls back to the text as given. */
function cityOf(addr: string | null): string {
  if (!addr) return '—'
  const parts = addr.split(',').map(s => s.trim()).filter(Boolean)
  if (parts.length >= 3 && /^(USA|US|United States)$/i.test(parts[parts.length - 1])) parts.pop()
  if (parts.length >= 2) return `${parts[parts.length - 2]}, ${parts[parts.length - 1].replace(/\s*\d{5}(-\d{4})?$/, '')}`
  return addr
}
const laneOf = (l: ApiLoad) => (l.pickup_location || l.delivery_location
  ? `${cityOf(l.pickup_location)} → ${cityOf(l.delivery_location)}`
  : t('No lane on file'))

type InvChip = 'all' | 'draft' | 'submitted' | 'overdue' | 'factored' | 'disputed' | 'paid' | 'void'
const INV_CHIP_LABEL: Record<InvChip, string> = {
  all: 'All', draft: 'Drafts', submitted: 'Sent', overdue: 'Past due', factored: 'Factored', disputed: 'Disputed', paid: 'Paid', void: 'Void',
}
const invChipOf = (i: ApiInvoice, k: InvChip) => (k === 'all' ? i.status !== 'void'
  : k === 'overdue' ? i.overdue_days > 0 && (i.status === 'submitted' || i.status === 'disputed')
  : i.status === k)
type InvSort = 'smart' | 'newest' | 'amount' | 'due'
/** Past due first, then drafts, then waiting for payment, then the rest. */
function invRank(i: ApiInvoice): number {
  if (i.overdue_days > 0 && (i.status === 'submitted' || i.status === 'disputed')) return 0
  return { disputed: 1, draft: 2, submitted: 3, factored: 4, paid: 5, void: 6 }[i.status]
}
const laneOfRoute = (r: string | null) => (r ? r.split(' to ').map(x => cityOf(x === '?' ? null : x)).join(' → ') : '—')

export default function BillingPage() {
  const [loads, setLoads] = useState<ApiLoad[] | null>(null)
  const [inv, setInv] = useState<InvoiceList | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [invFailed, setInvFailed] = useState<string | null>(null)
  const [role, setRole] = useState<StaffRole | null>(null)
  const [drill, setDrill] = useState<string | null>(null)
  const [openInv, setOpenInv] = useState<string | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  // Bumped when billing settings are saved, so an open invoice picks up a new factoring company.
  const [settingsRev, setSettingsRev] = useState(0)
  // Loads list
  const [chip, setChip] = useState<ChipKey>('all')
  const [broker, setBroker] = useState('')
  const [when, setWhen] = useState('')
  const [sort, setSort] = useState<SortKey>('smart')
  const [search, setSearch] = useState('')
  // Invoice list
  const [ichip, setIchip] = useState<InvChip>('all')
  const [isort, setIsort] = useState<InvSort>('smart')
  const [isearch, setIsearch] = useState('')
  const [creating, setCreating] = useState<string | null>(null)
  const [createErr, setCreateErr] = useState<string | null>(null)
  const [reloads, setReloads] = useState(0)
  // QuickBooks: whether it's connected, and the last payment check.
  const [books, setBooks] = useState(false)
  const [checking, setChecking] = useState(false)
  const [checkNote, setCheckNote] = useState<{ ok: boolean; text: string } | null>(null)
  const invRef = useRef<HTMLDivElement>(null)

  const load = useCallback(() => {
    setLoading(true)
    setReloads(n => n + 1)
    Promise.allSettled([
      api.loads().then(d => { setLoads(d); setFailed(false) }).catch(() => setFailed(true)),
      api.invoices().then(d => { setInv(d); setInvFailed(null) })
        .catch(e => setInvFailed(e instanceof Error && e.message ? e.message : t('Invoices didn’t load.'))),
    ]).finally(() => setLoading(false))
  }, [])
  useEffect(() => { load() }, [load])
  useEffect(() => { api.me().then(m => setRole(m.role)).catch(() => {}) }, [])
  useEffect(() => { const want = takeParam('invoice'); if (want) setOpenInv(want) }, [])

  const canMoney = !!role && MONEY_ROLES.includes(role)
  const canSettings = !!role && SETTINGS_ROLES.includes(role)
  useEffect(() => {
    if (!canMoney) return
    api.accounting.get().then(a => setBooks(a.connected && a.available)).catch(() => setBooks(false))
  }, [canMoney])

  async function checkBooks() {
    setChecking(true); setCheckNote(null)
    try {
      const r = await api.accounting.checkPayments()
      const parts: string[] = []
      if (r.checked === 0) parts.push(t('No unpaid invoices have been sent to QuickBooks yet.'))
      else if (r.marked_paid.length === 0) parts.push(t('Checked {n} invoices in QuickBooks. None are paid there yet.', { n: r.checked }))
      else parts.push(t('Paid in QuickBooks, now marked paid here: {list}.', { list: r.marked_paid.join(', ') }))
      if (r.not_in_quickbooks.length) parts.push(t('Not in QuickBooks any more: {list}.', { list: r.not_in_quickbooks.join(', ') }))
      setCheckNote({ ok: true, text: parts.join(' ') })
      if (r.marked_paid.length) load()
    } catch (e) {
      setCheckNote({ ok: false, text: e instanceof Error && e.message ? e.message : t('QuickBooks didn’t answer. Nothing was changed.') })
    } finally { setChecking(false) }
  }

  const all = useMemo(() => loads ?? [], [loads])
  const invoices = useMemo(() => inv?.invoices ?? [], [inv])
  /** Loads that already have a live invoice. */
  const billed = useMemo(() => new Set(invoices.filter(i => i.status !== 'void').map(i => i.load_id)), [invoices])
  const ready = all.filter(l => billOf(l, billed) === 'ready' || billOf(l, billed) === 'norate')
  const noRate = ready.filter(l => !l.rate)
  const inFlight = all.filter(l => !DONE.has(l.status))
  const sum = (ls: ApiLoad[]) => ls.reduce((s, l) => s + (l.rate ?? 0), 0)
  const tot = inv?.totals
  const cnt = inv?.counts
  const invoicesText = (n: number) => (n === 1 ? t('1 invoice') : t('{n} invoices', { n }))

  const kpis: Kpi[] = [
    { key: 'ready', label: t('Delivered, ready to bill'), value: money(sum(ready)),
      note: noRate.length ? t('{n} need a rate', { n: noRate.length }) : t('{n} loads', { n: ready.length }), tone: noRate.length ? 'wt' : 'muted' },
    { key: 'draft', label: t('Invoices not sent'), value: tot ? money(tot.draft) : '—', note: cnt ? invoicesText(cnt.draft) : undefined, tone: cnt?.draft ? 'wt' : 'muted' },
    { key: 'submitted', label: t('Waiting for payment'), value: tot ? money(tot.open) : '—', note: cnt ? invoicesText(cnt.open) : undefined },
    { key: 'overdue', label: t('Past due'), value: tot ? money(tot.overdue) : '—',
      note: cnt ? (cnt.overdue ? invoicesText(cnt.overdue) : t('None')) : undefined, tone: cnt ? (cnt.overdue ? 'late' : 'ok') : 'muted' },
    { key: 'paid', label: t('Paid, last 30 days'), value: tot ? money(tot.paid_30d) : '—', note: cnt ? invoicesText(cnt.paid_30d) : undefined, tone: 'ok' },
  ]

  const drills: Record<string, { title: string; sub: string; list: ApiLoad[] }> = {
    ready: { title: t('Delivered, ready to bill'), sub: t('Delivered loads with no invoice yet, newest first'), list: ready },
    flight: { title: t('Still on the road'), sub: t('Bill these once they deliver'), list: inFlight },
  }
  function openKpi(key: string) {
    if (key === 'ready') { setDrill('ready'); return }
    setIchip(key as InvChip)
    invRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const d = drill ? drills[drill] : null
  const newest = (ls: ApiLoad[]) => [...ls].sort((x, y) => (y.delivery_time ?? y.created_at).localeCompare(x.delivery_time ?? x.created_at))

  // ---- Invoice list
  const invNarrowed = useMemo(() => invoices.filter(i =>
    matches(isearch, i.invoice_number, i.bill_to_name, i.bill_to_email, i.load_number, i.route, i.reference),
  ), [invoices, isearch])
  const invCounts = useMemo(() => {
    const c = {} as Record<InvChip, number>
    for (const k of Object.keys(INV_CHIP_LABEL) as InvChip[]) c[k] = invNarrowed.filter(i => invChipOf(i, k)).length
    return c
  }, [invNarrowed])
  const invShown = useMemo(() => {
    const out = invNarrowed.filter(i => invChipOf(i, ichip))
    const created = (a: ApiInvoice, b: ApiInvoice) => ts(b.created_at) - ts(a.created_at)
    const by: Record<InvSort, (a: ApiInvoice, b: ApiInvoice) => number> = {
      smart: (a, b) => invRank(a) - invRank(b) || created(a, b),
      newest: created,
      amount: (a, b) => b.total - a.total,
      due: (a, b) => (ts(a.due_at) || Infinity) - (ts(b.due_at) || Infinity),
    }
    return [...out].sort(by[isort])
  }, [invNarrowed, ichip, isort])
  const invChips = (Object.keys(INV_CHIP_LABEL) as InvChip[])
    .filter(k => k === 'all' || invCounts[k] > 0 || ichip === k)
    .map(k => ({ key: k, label: t(INV_CHIP_LABEL[k]) /* i18n-ok */, count: invCounts[k] }))

  function invoiceChanged(next: ApiInvoice) {
    setInv(p => (p ? { ...p, invoices: p.invoices.map(i => (i.id === next.id ? next : i)) } : p))
    api.invoices().then(setInv).catch(() => {})
    // Paid, factored or voided invoices drop their payment reminders.
    setReloads(n => n + 1)
  }

  async function createFor(l: ApiLoad) {
    setCreating(l.id); setCreateErr(null)
    try {
      const made = await api.createInvoice(l.id)
      setInv(p => (p ? { ...p, invoices: [made, ...p.invoices] } : p))
      setOpenInv(made.id)
      api.invoices().then(setInv).catch(() => {})
    } catch (e) {
      setCreateErr(e instanceof Error && e.message ? e.message : t('The invoice wasn’t made.'))
    } finally {
      setCreating(null)
    }
  }

  // ---- Loads to bill: every load that is or will be billed and has no live invoice.
  const billable = useMemo(() => all.filter(l => billOf(l, billed) !== null), [all, billed])
  const narrowed = useMemo(() => billable.filter(l =>
    (!broker || l.broker_name === broker) &&
    inWindow(billDate(l), when) &&
    matches(search, l.load_number, l.pickup_location, l.delivery_location, l.broker_name, l.broker_email, l.driver_name),
  ), [billable, broker, when, search])

  const counts = useMemo(() => {
    const c: Record<ChipKey, number> = { all: narrowed.length, delivered: 0, road: 0, norate: 0 }
    for (const l of narrowed) {
      const b = billOf(l, billed)
      if (b === 'road') c.road++
      else { c.delivered++; if (b === 'norate') c.norate++ }
    }
    return c
  }, [narrowed, billed])

  const filtered = useMemo(() => {
    const out = narrowed.filter(l => {
      const b = billOf(l, billed)
      return chip === 'all' || (chip === 'delivered' ? b !== 'road' : chip === 'road' ? b === 'road' : b === 'norate')
    })
    const latest = (a: ApiLoad, b: ApiLoad) => ts(billDate(b)) - ts(billDate(a))
    const by: Record<SortKey, (a: ApiLoad, b: ApiLoad) => number> = {
      smart:  (a, b) => GROUP_ORDER.indexOf(billOf(a, billed)!) - GROUP_ORDER.indexOf(billOf(b, billed)!) || latest(a, b),
      newest: latest,
      rate:   (a, b) => (b.rate ?? -1) - (a.rate ?? -1),
      broker: (a, b) => (a.broker_name ?? '~').localeCompare(b.broker_name ?? '~') || latest(a, b),
    }
    return [...out].sort(by[sort])
  }, [narrowed, chip, sort, billed])

  const brokerOpts = useMemo(() => optionsFrom(billable, l => l.broker_name, t('All brokers')), [billable])

  function clearAll() { setChip('all'); setBroker(''); setWhen(''); setSearch('') }

  const rows: ({ kind: 'group'; g: Bill; n: number } | { kind: 'load'; l: ApiLoad })[] = []
  let last = ''
  for (const l of filtered) {
    const g = billOf(l, billed)!
    if (sort === 'smart' && g !== last) { rows.push({ kind: 'group', g, n: filtered.filter(x => billOf(x, billed) === g).length }); last = g }
    rows.push({ kind: 'load', l })
  }

  const chips = (Object.keys(CHIP_LABEL) as ChipKey[])
    .filter(k => k !== 'norate' || counts.norate > 0 || chip === 'norate')
    .map(k => ({ key: k, label: t(CHIP_LABEL[k]) /* i18n-ok */, count: counts[k] }))
  const canBill = canMoney && !!inv

  return (
    <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1400px]">
      <PageHeader
        eyebrow={t('Fleet')}
        title={t('Billing')}
        subtitle={t('Invoice brokers from your delivered loads and track what has been paid.')}
        right={
          <div className="flex items-center gap-2">
            {canMoney && books && (
              <button type="button" onClick={checkBooks} disabled={checking} className={btn.secondary}>
                <BookOpen size={14} /> {checking ? t('Checking…') : t('Check QuickBooks payments')}
              </button>
            )}
            <button type="button" onClick={() => setSettingsOpen(true)} className={btn.secondary}>
              <Settings2 size={14} /> {t('Invoice settings')}
            </button>
            <button type="button" onClick={load} disabled={loading} className={btn.secondary} aria-label={t('Refresh billing')}>
              <RefreshCw size={14} className={cn(loading && 'animate-spin')} /> {t('Refresh')}
            </button>
          </div>
        }
      />

      {failed && (
        <ErrorBanner
          title={t('Billing didn’t load')}
          body={loads ? t('The server didn’t answer. What you see may be out of date.') : undefined}
          onRetry={load}
        />
      )}
      {invFailed && !failed && (
        <ErrorBanner title={t('Invoices didn’t load')} body={invFailed} onRetry={load} />
      )}

      {loads === null ? (
        !failed && (
          <section aria-hidden className="card-v5 rounded-[20px] overflow-hidden grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-px">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="px-4 py-3.5"><div className="h-3 w-2/3 skeleton rounded" /><div className="h-6 w-1/2 skeleton rounded mt-2" /></div>
            ))}
          </section>
        )
      ) : (
        <KpiStrip items={kpis} onOpen={openKpi} />
      )}

      {checkNote && (
        <p role={checkNote.ok ? 'status' : 'alert'}
           className={cn('mt-4 rounded-xl border px-3.5 py-2.5 text-[14px]',
             checkNote.ok ? 'border-success/30 bg-success/[0.08] text-t-primary' : 'border-danger/30 bg-danger/[0.08] text-danger')}>
          {checkNote.text}
        </p>
      )}

      <PaymentFollowups canMoney={canMoney} onOpenInvoice={setOpenInv} refreshKey={reloads} />

      {/* Invoices */}
      {inv && (
        <div ref={invRef} className="scroll-mt-6">
          <Toolbar
            className="mt-7 mb-3"
            chips={{ items: invChips, value: ichip, onChange: k => setIchip(k as InvChip), label: t('Filter invoices by status') }}
            search={{ value: isearch, onChange: setIsearch, placeholder: t('Search invoices, brokers, loads') }}
            sort={{ value: isort, onChange: v => setIsort(v as InvSort), options: [
              { value: 'smart', label: t('Past due first, then drafts') },
              { value: 'newest', label: t('Newest first') },
              { value: 'due', label: t('Due date, soonest first') },
              { value: 'amount', label: t('Amount, highest first') },
            ] }}
            onClear={() => { setIchip('all'); setIsearch('') }}
            shown={invShown.length}
            total={invoices.filter(i => i.status !== 'void').length}
          />
          <ListCard title={t('Invoices')} ariaLabel={t('Invoices')}>
            {invShown.length === 0 ? (
              invoices.length === 0
                ? <EmptyState icon={Receipt} title={t('No invoices yet')} body={t('Make one from a delivered load below, or from the load itself.')} />
                : <EmptyState icon={Search} title={t('Nothing matches')} body={t('Try another status or clear the search.')} onClear={() => { setIchip('all'); setIsearch('') }} />
            ) : (
              <>
                <div className={cn('hidden md:grid gap-4 px-5 py-3 border-b border-border', ICOLS)}>
                  {['Invoice', 'Lane', 'Due', 'Amount', 'Status', ''].map((h, i) => (
                    <p key={i} className={cn('eyebrow', h === 'Amount' && 'text-right')}>{h && t(h) /* i18n-ok */}</p>
                  ))}
                </div>
                {invShown.map(i => <InvoiceRow key={i.id} inv={i} onOpen={() => setOpenInv(i.id)} />)}
              </>
            )}
          </ListCard>
        </div>
      )}

      {!(failed && loads === null) && (<>
        <Toolbar
          className="mt-7 mb-3"
          chips={{ items: chips, value: chip, onChange: k => setChip(k as ChipKey), label: t('Filter by status') }}
          search={{ value: search, onChange: setSearch, placeholder: t('Search loads, brokers, drivers') }}
          filters={[
            { key: 'broker', label: t('Broker'), value: broker, onChange: setBroker, options: brokerOpts },
            { key: 'when', label: t('Dates'), value: when, onChange: setWhen, options: dateWindowOptions() },
          ]}
          sort={{ value: sort, onChange: v => setSort(v as SortKey), options: [
            { value: 'smart', label: t('By billing status, then date') },
            { value: 'newest', label: t('Newest first') },
            { value: 'rate', label: t('Rate, highest first') },
            { value: 'broker', label: t('Broker, A to Z') },
          ] }}
          onClear={clearAll}
          shown={filtered.length}
          total={billable.length}
        />

        {createErr && <ErrorBanner title={t('The invoice wasn’t made')} body={createErr} />}

        <ListCard title={t('Loads to bill')} ariaLabel={t('Loads to bill')}>
          {loads === null ? <SkeletonRows n={6} /> : filtered.length === 0 ? (
            billable.length === 0
              ? <EmptyState icon={Receipt} title={t('Nothing to bill yet')} body={t('Delivered loads show up here, ready to bill the broker.')} />
              : <EmptyState icon={Search} title={t('Nothing matches')} body={t('Try another status or clear the search.')} onClear={clearAll} />
          ) : (
            <>
              <div className={cn('hidden md:grid gap-4 px-5 py-3 border-b border-border', COLS)}>
                {['Lane', 'Dates', 'Broker', 'Rate', 'Status', ''].map((h, i) => (
                  <p key={i} className={cn('eyebrow', h === 'Rate' && 'text-right')}>{h && t(h) /* i18n-ok */}</p>
                ))}
              </div>
              <div>
                {rows.map(r => r.kind === 'group'
                  ? <GroupHeader key={'g' + r.g} label={t(GROUP_LABEL[r.g]) /* i18n-ok */} count={r.n} color={GROUP_COLOR[r.g]} />
                  : <BillRow key={r.l.id} l={r.l} bill={billOf(r.l, billed)!}
                      onBill={canBill && billOf(r.l, billed) === 'ready' ? () => createFor(r.l) : undefined}
                      busy={creating === r.l.id} />)}
              </div>
            </>
          )}

          {billable.length > 0 && (
            <div className="px-5 py-3 border-t border-border flex flex-wrap items-center justify-between gap-3 text-[14px] text-t-subtle">
              <p>
                {filtered.length === billable.length
                  ? (billable.length === 1 ? t('1 load') : t('{n} loads', { n: billable.length }))
                  : t('{shown} of {n} loads', { shown: filtered.length, n: billable.length })}
              </p>
              <p>
                {t('Revenue shown')} <span className="text-t-muted tabular-nums">{money(sum(filtered))}</span>
              </p>
            </div>
          )}
        </ListCard>
      </>)}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-6">
        <ListCard title={t('Related')} className="min-w-0">
          <div className="divide-y divide-border">
            <Row href="/payroll" title={t('Driver pay')} subtitle={t('Settlements and pay statements')} />
            <Row href="/settings?tab=billing" title={t('Your Olink plan')} subtitle={t('Plan, billing period and renewal')} />
          </div>
        </ListCard>
      </div>

      <SlideOut open={!!d} onClose={() => setDrill(null)} title={d?.title ?? ''} subtitle={d?.sub} width="w-full sm:w-[480px]">
        {d && (
          <div className="px-5 sm:px-6 pt-5 pb-8">
            <p className="text-[14px] text-t-subtle mb-3">{t('{n} loads · {total}', { n: d.list.length, total: money(sum(d.list)) })}</p>
            <Panel>
              {d.list.length === 0
                ? <p className="px-4 py-6 text-[14.5px] text-t-subtle">{t('Nothing here right now.')}</p>
                : newest(d.list).map(l => <LoadRow key={l.id} load={l} />)}
            </Panel>
            <Link href="/loads" className="inline-block mt-4 text-[14.5px] text-accent hover:underline">{t('Open all loads')} ›</Link>
          </div>
        )}
      </SlideOut>

      <SlideOut
        open={!!openInv} onClose={() => setOpenInv(null)}
        title={(() => { const x = invoices.find(i => i.id === openInv); return x ? t('Invoice {n}', { n: x.invoice_number }) : t('Invoice') })()}
        subtitle={invoices.find(i => i.id === openInv)?.bill_to_name ?? undefined}
        width="w-full sm:w-[560px]"
      >
        {openInv && <InvoicePanel key={`${openInv}-${settingsRev}`} invoiceId={openInv} role={role} onChanged={invoiceChanged} onOpenSettings={() => setSettingsOpen(true)} />}
      </SlideOut>

      <BillingSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} canEdit={canSettings} onSaved={() => setSettingsRev(n => n + 1)} />
    </div>
  )
}

const ICOLS = 'grid-cols-[minmax(0,1.6fr)_minmax(0,1.8fr)_minmax(0,1fr)_120px_160px_20px]'

/** One invoice; it opens in the side panel. */
function InvoiceRow({ inv, onOpen }: { inv: ApiInvoice; onOpen: () => void }) {
  const due = inv.paid_at ? t('Paid {date}', { date: fmtDay(inv.paid_at) ?? '' })
    : inv.due_at ? t('Due {date}', { date: fmtDay(inv.due_at) ?? '' })
    : inv.status === 'draft' ? t('Not sent yet') : '—'
  return (
    <button
      type="button" onClick={onOpen}
      className={cn('block w-full text-left border-t border-border first:border-t-0 hover:bg-raised/70 transition-colors focus:outline-none focus-visible:bg-raised', inv.status === 'void' && 'opacity-60')}
    >
      <div className="md:hidden px-4 py-3">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-[15.5px] font-medium text-t-primary min-w-0 truncate">{inv.bill_to_name || t('No broker on file')}</span>
          <span className="text-[15.5px] tabular-nums font-semibold text-t-primary shrink-0">{fmtMoney(inv.total)}</span>
        </div>
        <p className="mt-1 truncate text-[13.5px] text-t-subtle">{[`#${inv.invoice_number}`, inv.load_number && t('Load #{n}', { n: inv.load_number }), due].filter(Boolean).join(' · ')}</p>
        <div className="mt-1.5"><InvoiceStatusDot inv={inv} /></div>
      </div>
      <div className={cn('hidden md:grid gap-4 px-5 min-h-[60px] py-2.5 items-center', ICOLS)}>
        <div className="min-w-0">
          <p className="text-[15.5px] text-t-primary truncate">{inv.bill_to_name || t('No broker on file')}</p>
          <p className="text-[13px] text-t-subtle mt-0.5 truncate font-mono">#{inv.invoice_number}</p>
        </div>
        <div className="min-w-0">
          <p className="text-[14.5px] text-t-muted truncate">{laneOfRoute(inv.route)}</p>
          {inv.load_number && <p className="text-[13px] text-t-subtle mt-0.5 truncate font-mono">{t('Load #{n}', { n: inv.load_number })}</p>}
        </div>
        <span className="text-[14px] text-t-muted truncate">{due}</span>
        <span className="text-right text-[15.5px] tabular-nums text-t-primary font-medium">{fmtMoney(inv.total)}</span>
        <InvoiceStatusDot inv={inv} />
        <ChevronRight size={15} className="text-t-subtle" />
      </div>
    </button>
  )
}

const COLS = 'grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,1.2fr)_104px_150px_72px]'

/** One load to bill; it opens on the Loads page, where the rate and documents live. "Bill" makes its invoice. */
function BillRow({ l, bill: b, onBill, busy }: { l: ApiLoad; bill: Bill; onBill?: () => void; busy?: boolean }) {
  const day = (iso: string | null | undefined) => iso ? new Date(iso).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' }) : null
  const when = l.status === 'delivered'
    ? (day(l.delivery_time) ? t('Delivered {date}', { date: day(l.delivery_time)! }) : null)
    : (day(l.pickup_time) ? t('Pickup {date}', { date: day(l.pickup_time)! }) : null)
  const status = b === 'norate'
    ? <StatusDot color={tone.warning} label={t('No rate yet')} />
    : <StatusDot status={l.status} />
  return (
    <div className="relative border-t border-border first:border-t-0">
    <Link
      href={`/loads?open=${encodeURIComponent(l.id)}`}
      className="block hover:bg-raised/70 transition-colors focus:outline-none focus-visible:bg-raised"
    >
      {/* Phone: lane and rate on top, load number, date and broker below */}
      <div className="md:hidden px-4 py-3">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-[15.5px] font-medium text-t-primary min-w-0 truncate">{laneOf(l)}</span>
          <span className={cn('text-[15.5px] tabular-nums shrink-0', l.rate ? 'text-t-primary font-semibold' : 'text-t-subtle')}>{l.rate ? money(l.rate) : '—'}</span>
        </div>
        <p className="mt-1 truncate text-[13.5px] text-t-subtle">
          {[l.load_number && `#${l.load_number}`, when, l.broker_name].filter(Boolean).join(' · ') || '—'}
        </p>
        <div className="mt-1.5">{status}</div>
      </div>

      {/* Desktop */}
      <div className={cn('hidden md:grid gap-4 px-5 min-h-[60px] py-2.5 items-center', COLS)}>
        <div className="min-w-0">
          <p className="text-[15.5px] text-t-primary truncate">{laneOf(l)}</p>
          <p className="text-[13px] text-t-subtle mt-0.5 truncate font-mono">
            {[l.load_number && `#${l.load_number}`, l.driver_name].filter(Boolean).join(' · ') || '—'}
          </p>
        </div>
        <span className="text-[14px] text-t-muted truncate">{when ?? '—'}</span>
        <span className="text-[14.5px] text-t-subtle truncate">{l.broker_name ?? '—'}</span>
        <span className={cn('text-right text-[15.5px] tabular-nums', l.rate ? 'text-t-primary font-medium' : 'text-t-subtle')}>{l.rate ? money(l.rate) : '—'}</span>
        {status}
        {onBill ? <span /> : <ChevronRight size={15} className="text-t-subtle justify-self-end" />}
      </div>
    </Link>
    {onBill && (
      <button
        type="button" onClick={onBill} disabled={busy}
        className="absolute right-4 bottom-3 md:bottom-auto md:right-5 md:top-1/2 md:-translate-y-1/2 inline-flex items-center gap-1.5 h-8 px-3 rounded-[9px] bg-accent text-accent-ink text-[14px] font-semibold hover:opacity-90 disabled:opacity-50"
        aria-label={t('Bill load {n}', { n: l.load_number ?? '' })}
      >
        <Receipt size={13} /> {busy ? t('Making…') : t('Bill')}
      </button>
    )}
    </div>
  )
}
