'use client'

import { tone } from '@/lib/palette'
import { useEffect, useState, useCallback, useMemo } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, Search, ScrollText } from 'lucide-react'
import { api, type AgentAction } from '@/lib/api'
import { cn } from '@/lib/utils'
import { PageHeader, Panel, StatusDot, btn } from '@/components/ui'
import { ListCard, Toolbar, GroupHeader, EmptyState, ErrorBanner, SkeletonRows, matches, type Option } from '@/components/ListKit'
import { t, dateLocale } from '@/lib/i18n'

function fmtDate(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return d.toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric', year: 'numeric' }) +
    ' ' + d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function fmtTime(iso: string | null): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleTimeString(dateLocale(), { hour: 'numeric', minute: '2-digit', second: '2-digit' })
}

function fmtShortTime(iso: string | null): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleTimeString(dateLocale(), { hour: 'numeric', minute: '2-digit' })
}

function dayKey(iso: string | null): string {
  if (!iso) return 'unknown'
  const d = new Date(iso)
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}

function dayLabel(iso: string | null): string {
  if (!iso) return t('No date')
  const d = new Date(iso)
  const today = new Date()
  const yest = new Date(); yest.setDate(today.getDate() - 1)
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString()
  if (same(d, today)) return t('Today')
  if (same(d, yest)) return t('Yesterday')
  return d.toLocaleDateString(dateLocale(), { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
}

const INTENT_KEYS = ['load_offer', 'info_request', 'check_call', 'document_request', 'rate_confirm', 'other']
const ACTION_KEYS = ['auto_reply', 'queue_approval', 'classify', 'draft_reply', 'counter_offer', 'reject']

const INTENT_COLORS: Record<string, string> = {
  load_offer: tone.info,
  info_request: tone.info,
  check_call: tone.info,
  document_request: tone.warning,
  rate_confirm: tone.success,
  other: tone.muted,
}

/** What the agent did, as the second half of a sentence that starts "Agent …". */
const ACTION_SENTENCE: Record<string, string> = { // English; translated at render
  auto_reply: 'sent an auto-reply',
  queue_approval: 'queued a draft for approval',
  classify: 'classified an email',
  draft_reply: 'drafted a reply',
  counter_offer: 'drafted a counter-offer',
  reject: 'rejected an email',
}

/** Readable English names for the intent and action keys; translated at render. */
const OPTION_LABEL: Record<string, string> = {
  load_offer: 'Load offer',
  info_request: 'Info request',
  check_call: 'Check call',
  document_request: 'Document request',
  rate_confirm: 'Rate confirm',
  other: 'Other',
  auto_reply: 'Auto reply',
  queue_approval: 'Queue approval',
  classify: 'Classify',
  draft_reply: 'Draft reply',
  counter_offer: 'Counter offer',
  reject: 'Reject',
}

const words = (s: string) => s.replace(/_/g, ' ')
const sentence = (s: string) => { const w = words(s); return w.charAt(0).toUpperCase() + w.slice(1) }
const optionLabel = (s: string) => (OPTION_LABEL[s] ? t(OPTION_LABEL[s]) /* i18n-ok: labels are in common.json / tools.json */ : sentence(s))
const verbOf = (a: string | null) => a
  ? (ACTION_SENTENCE[a] ? t(ACTION_SENTENCE[a]) /* i18n-ok: action sentences are in tools.json */ : words(a))
  : t('took an action')

/* ── date window → the API's start and end dates ── */

type Window = '' | 'today' | 'past7' | 'past30' | 'past90' | 'custom'
const pad = (n: number) => String(n).padStart(2, '0')
const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
function windowDates(w: Window, start: string, end: string): { start_date?: string; end_date?: string } {
  if (w === 'custom') return { start_date: start || undefined, end_date: end || undefined }
  if (!w) return {}
  const today = new Date()
  if (w === 'today') return { start_date: isoDay(today), end_date: isoDay(today) }
  const back = w === 'past7' ? 7 : w === 'past30' ? 30 : 90
  const s = new Date(); s.setDate(s.getDate() - back)
  return { start_date: isoDay(s) }
}

/* ── runs: identical consecutive entries fold into one row ── */

type Run = { key: string; items: AgentAction[] }
const sameRun = (a: AgentAction, b: AgentAction) =>
  a.action === b.action && a.intent === b.intent && a.thread_id === b.thread_id && dayKey(a.created_at) === dayKey(b.created_at)

type SortKey = 'newest' | 'confidence' | 'cost' | 'latency'

function InfoRow({ label, children, mono }: { label: string; children: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 px-4 py-2.5">
      <span className="text-[14px] text-t-subtle shrink-0">{label}</span>
      <span className={cn('text-[14.5px] text-t-primary text-right min-w-0 break-all', mono && 'font-mono text-[13.5px]')}>{children}</span>
    </div>
  )
}

const PER_PAGE = 50

export default function AuditPage() {
  const [items, setItems]       = useState<AgentAction[]>([])
  const [total, setTotal]       = useState(0)
  const [page, setPage]         = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [loading, setLoading]   = useState(true)
  const [failed, setFailed]     = useState(false)
  const [expanded, setExpanded] = useState<number | null>(null)
  const [openRuns, setOpenRuns] = useState<Set<string>>(new Set())
  const [counts, setCounts]     = useState<Record<string, number> | null>(null)

  // Filters (sent to the server)
  const [intent, setIntent]       = useState('')
  const [action, setAction]       = useState('')
  const [when, setWhen]           = useState<Window>('')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate]     = useState('')
  // Search and sort (on the page that is loaded)
  const [search, setSearch] = useState('')
  const [sort, setSort]     = useState<SortKey>('newest')

  const dates = useMemo(() => windowDates(when, startDate, endDate), [when, startDate, endDate])

  const fetchData = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.agentActions({
        intent: intent || undefined,
        action: action || undefined,
        ...dates,
        page,
        per_page: PER_PAGE,
      })
      setItems(res.items ?? [])
      setTotal(res.pagination?.total ?? 0)
      setTotalPages(res.pagination?.total_pages ?? 1)
      setFailed(false)
    } catch {
      setItems([])
      setTotal(0)
      setTotalPages(1)
      setFailed(true)
    }
    setLoading(false)
  }, [intent, action, dates, page])

  useEffect(() => { fetchData() }, [fetchData])

  // Chip counts: one count per action under the same type and dates, so the
  // chips agree with the total the server reports.
  useEffect(() => {
    let live = true
    const one = (a?: string) => api.agentActions({ intent: intent || undefined, action: a, ...dates, page: 1, per_page: 1 })
      .then(r => r.pagination?.total ?? 0)
    Promise.all([one(), ...ACTION_KEYS.map(a => one(a))])
      .then(([all, ...rest]) => {
        if (!live) return
        const c: Record<string, number> = { all }
        ACTION_KEYS.forEach((a, i) => { c[a] = rest[i] })
        setCounts(c)
      })
      .catch(() => { if (live) setCounts(null) })
    return () => { live = false }
  }, [intent, dates])

  function resetFilters() {
    setIntent('')
    setAction('')
    setWhen('')
    setStartDate('')
    setEndDate('')
    setSearch('')
    setPage(1)
  }

  const serverFiltered = !!(intent || action || when)

  const shown = useMemo(() => {
    const out = items.filter(it => matches(search,
      it.thread_id, it.trace_id, it.action && words(it.action), it.action && verbOf(it.action),
      it.intent && words(it.intent), it.intent && optionLabel(it.intent), it.outbound_body))
    if (sort === 'newest') return out // the server's order
    const by: Record<Exclude<SortKey, 'newest'>, (a: AgentAction, b: AgentAction) => number> = {
      confidence: (a, b) => (a.confidence ?? Infinity) - (b.confidence ?? Infinity),
      cost:       (a, b) => (b.cost_usd ?? -1) - (a.cost_usd ?? -1),
      latency:    (a, b) => (b.latency_ms ?? -1) - (a.latency_ms ?? -1),
    }
    return [...out].sort(by[sort])
  }, [items, search, sort])

  // Newest first: group by day, and fold identical consecutive entries into a run.
  type Line = { kind: 'day'; key: string; label: string; n: number } | { kind: 'run'; run: Run }
  const lines: Line[] = []
  if (sort === 'newest') {
    let lastDay = ''
    for (const it of shown) {
      const k = dayKey(it.created_at)
      if (k !== lastDay) {
        lines.push({ kind: 'day', key: k, label: dayLabel(it.created_at), n: shown.filter(x => dayKey(x.created_at) === k).length })
        lastDay = k
      }
      const prev = lines[lines.length - 1]
      if (prev.kind === 'run' && sameRun(prev.run.items[0], it)) prev.run.items.push(it)
      else lines.push({ kind: 'run', run: { key: `r${it.id}`, items: [it] } })
    }
  } else {
    for (const it of shown) lines.push({ kind: 'run', run: { key: `r${it.id}`, items: [it] } })
  }

  const actionChips = [
    { key: 'all', label: t('All actions'), count: counts?.all },
    ...ACTION_KEYS
      .filter(a => !counts || a === action || (counts[a] ?? 0) > 0)
      .map(a => ({ key: a, label: optionLabel(a), count: counts?.[a] })),
  ]

  const intentOpts: Option[] = [{ value: '', label: t('All intents') }, ...INTENT_KEYS.map(k => ({ value: k, label: optionLabel(k) }))]
  const windowOpts: Option[] = [
    { value: '', label: t('Any date') },
    { value: 'today', label: t('Today') },
    { value: 'past7', label: t('Last 7 days') },
    { value: 'past30', label: t('Last 30 days') },
    { value: 'past90', label: t('Last 90 days') },
    { value: 'custom', label: t('Choose dates…') },
  ]

  function toggleRun(key: string) {
    setOpenRuns(prev => { const n = new Set(prev); if (n.has(key)) n.delete(key); else n.add(key); return n })
  }

  const dateCls = 'h-9 rounded-lg border border-border bg-card/60 px-2.5 text-[14px] text-t-muted outline-none focus:border-accent [color-scheme:light] dark:[color-scheme:dark]'
  const totalText = total === 1
    ? (serverFiltered ? t('1 action matches') : t('1 action'))
    : (serverFiltered
      ? t('{n} actions match', { n: total.toLocaleString('en-US') })
      : t('{n} actions', { n: total.toLocaleString('en-US') }))

  return (
    <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1400px]">
      <PageHeader
        eyebrow={t('Activity')}
        title={t('Audit log')}
        subtitle={t('Every action the AI agents took, with the decision, the cost and the trace.')}
      />

      {failed && (
        <ErrorBanner
          title={t('The audit log didn’t load')}
          body={t('The server didn’t answer. What you see may be out of date.')}
          onRetry={fetchData}
        />
      )}

      <Toolbar
        className="mb-3"
        chips={{ items: actionChips, value: action || 'all', onChange: k => { setAction(k === 'all' ? '' : k); setPage(1) }, label: t('Filter by action') }}
        search={{ value: search, onChange: setSearch, placeholder: t('Search this page') }}
        filters={[
          { key: 'intent', label: t('Intent'), value: intent, onChange: v => { setIntent(v); setPage(1) }, options: intentOpts },
          { key: 'when', label: t('Dates'), value: when, onChange: v => { setWhen(v as Window); setPage(1) }, options: windowOpts },
        ]}
        sort={{ value: sort, onChange: v => setSort(v as SortKey), options: [
          { value: 'newest', label: t('Newest first, by day') },
          { value: 'confidence', label: t('Least confident first') },
          { value: 'cost', label: t('Cost, highest first') },
          { value: 'latency', label: t('Slowest first') },
        ] }}
        onClear={resetFilters}
        shown={shown.length}
        total={items.length}
      />
      {when === 'custom' && (
        <div className="flex flex-wrap items-center gap-3 mb-3">
          <label className="flex items-center gap-2 text-[14px] text-t-subtle">
            {t('From')}
            <input type="date" value={startDate} onChange={e => { setStartDate(e.target.value); setPage(1) }} className={dateCls} />
          </label>
          <label className="flex items-center gap-2 text-[14px] text-t-subtle">
            {t('To')}
            <input type="date" value={endDate} onChange={e => { setEndDate(e.target.value); setPage(1) }} className={dateCls} />
          </label>
        </div>
      )}

      <ListCard ariaLabel={t('Audit log')}>
        {loading ? <SkeletonRows n={8} /> : shown.length === 0 ? (
          !serverFiltered && !search
            ? <EmptyState icon={ScrollText} title={t('Nothing logged')} body={t('Agent actions appear here as broker emails are processed.')} />
            : <EmptyState icon={Search} title={t('Nothing matches')} body={search && items.length > 0 ? t('Search looks through the page that is loaded. Try another page or clear the search.') : t('No agent actions match these filters.')} onClear={resetFilters} />
        ) : (
          <>
            <div className={cn('hidden md:grid gap-4 px-5 py-3 border-b border-border', COLS)}>
              {['What happened', 'Intent', 'Confidence', 'Cost', 'Time', ''].map((h, i) => (
                <p key={i} className={cn('eyebrow', (h === 'Cost' || h === 'Time') && 'text-right')}>{h && t(h) /* i18n-ok: column headers are in the dictionary */}</p>
              ))}
            </div>
            <div>
              {lines.map(l => {
                if (l.kind === 'day') return <GroupHeader key={'d' + l.key} label={l.label} count={l.n} />
                const run = l.run
                if (run.items.length === 1) {
                  const it = run.items[0]
                  return (
                    <AuditEntry key={run.key} item={it} open={expanded === it.id}
                      onToggle={() => setExpanded(expanded === it.id ? null : it.id)} />
                  )
                }
                const isOpen = openRuns.has(run.key)
                return (
                  <div key={run.key}>
                    <RunRow run={run.items} open={isOpen} onToggle={() => toggleRun(run.key)} />
                    {isOpen && run.items.map(it => (
                      <AuditEntry key={it.id} item={it} nested open={expanded === it.id}
                        onToggle={() => setExpanded(expanded === it.id ? null : it.id)} />
                    ))}
                  </div>
                )
              })}
            </div>
          </>
        )}

        <div className="px-4 md:px-5 py-3 border-t border-border flex flex-wrap items-center justify-between gap-3 text-[14px] text-t-subtle">
          <p>{loading ? t('Loading…') : totalText}</p>
          <p className="tabular-nums">{t('Page {page} of {total}', { page, total: totalPages })}</p>
        </div>
      </ListCard>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-center gap-1.5 mt-6">
          <button
            onClick={() => setPage(p => Math.max(1, p - 1))}
            disabled={page <= 1}
            className={cn(btn.secondary, 'h-9 px-3 text-[14.5px] disabled:cursor-not-allowed')}
          >
            <ChevronLeft size={14} /> {t('Previous')}
          </button>

          {Array.from({ length: Math.min(totalPages, 7) }, (_, i) => {
            let p: number
            if (totalPages <= 7) {
              p = i + 1
            } else if (page <= 4) {
              p = i + 1
            } else if (page >= totalPages - 3) {
              p = totalPages - 6 + i
            } else {
              p = page - 3 + i
            }
            return (
              <button
                key={p}
                onClick={() => setPage(p)}
                aria-current={p === page ? 'page' : undefined}
                className={cn(
                  'hidden sm:block w-9 h-9 rounded-lg text-[14.5px] tabular-nums transition-colors',
                  p === page ? 'bg-raised text-accent font-medium' : 'text-t-subtle hover:bg-raised/60 hover:text-t-primary',
                )}
              >
                {p}
              </button>
            )
          })}

          <button
            onClick={() => setPage(p => Math.min(totalPages, p + 1))}
            disabled={page >= totalPages}
            className={cn(btn.secondary, 'h-9 px-3 text-[14.5px] disabled:cursor-not-allowed')}
          >
            {t('Next')} <ChevronRight size={14} />
          </button>
        </div>
      )}
    </div>
  )
}

const COLS = 'grid-cols-[minmax(0,2.4fr)_minmax(0,1.1fr)_minmax(0,0.9fr)_88px_96px_16px]'

function confColor(conf: number | null) {
  return conf == null ? undefined : conf >= 0.8 ? tone.success : conf >= 0.5 ? tone.warning : tone.error
}

function IntentDot({ intent }: { intent: string | null }) {
  return intent
    ? <StatusDot color={INTENT_COLORS[intent] ?? tone.muted} label={optionLabel(intent)} />
    : <span className="text-[14px] text-t-subtle">{t('No intent')}</span>
}

/** One entry, a button that opens its details below it. */
function AuditEntry({ item, open, onToggle, nested }: { item: AgentAction; open: boolean; onToggle: () => void; nested?: boolean }) {
  const conf = item.confidence
  const confText = conf != null
    ? <span style={{ color: confColor(conf) }}>{t('{n}% confident', { n: Math.round(conf * 100) })}</span>
    : <span className="text-t-subtle">{t('No confidence score')}</span>
  const meta = [
    item.thread_id && t('thread {id}', { id: item.thread_id.slice(0, 12) }),
    item.latency_ms != null && `${item.latency_ms.toLocaleString('en-US')} ms`,
  ].filter(Boolean).join(' · ')

  return (
    <div className="border-t border-border first:border-t-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className={cn(
          'w-full text-left hover:bg-raised/70 transition-colors focus:outline-none focus-visible:bg-raised',
          open && 'bg-raised/70 shadow-[inset_2px_0_0_rgb(var(--accent))]',
          nested && 'bg-card/40',
        )}
      >
        {/* Phone */}
        <div className={cn('md:hidden px-4 py-3', nested && 'pl-8')}>
          <div className="flex items-baseline justify-between gap-3">
            <p className="min-w-0 flex-1 truncate text-[15.5px] text-t-primary">
              <span className="font-medium">{t('Agent')}</span> {verbOf(item.action)}
            </p>
            <span className="shrink-0 text-[13px] text-t-subtle tabular-nums">{fmtShortTime(item.created_at)}</span>
          </div>
          <p className="text-[13.5px] mt-0.5 truncate">
            {confText}
            {item.cost_usd != null && <span className="text-t-subtle"> · ${item.cost_usd.toFixed(4)}</span>}
            {meta && <span className="text-t-subtle"> · {meta}</span>}
          </p>
          <div className="mt-1.5 flex items-center justify-between gap-3">
            <IntentDot intent={item.intent} />
            <ChevronDown size={13} className={cn('text-t-subtle transition-transform', open && 'rotate-180')} />
          </div>
        </div>

        {/* Desktop */}
        <div className={cn('hidden md:grid gap-4 px-5 min-h-[56px] py-2.5 items-center', COLS, nested && 'pl-10')}>
          <div className="min-w-0">
            <p className="truncate text-[15.5px] text-t-primary">
              <span className="font-medium">{t('Agent')}</span> {verbOf(item.action)}
            </p>
            <p className="truncate text-[13px] text-t-subtle mt-0.5 font-mono">{meta || '—'}</p>
          </div>
          <div className="min-w-0"><IntentDot intent={item.intent} /></div>
          <span className="text-[14px] truncate">
            {conf != null ? <span style={{ color: confColor(conf) }}>{Math.round(conf * 100)}%</span> : <span className="text-t-subtle">—</span>}
          </span>
          <span className="text-right text-[14px] text-t-muted tabular-nums">{item.cost_usd != null ? `$${item.cost_usd.toFixed(4)}` : '—'}</span>
          <span className="text-right text-[14px] text-t-subtle tabular-nums">{fmtTime(item.created_at)}</span>
          <ChevronDown size={13} className={cn('text-t-subtle transition-transform', open && 'rotate-180')} />
        </div>
      </button>

      {open && <AuditDetail item={item} />}
    </div>
  )
}

/** Several identical entries in a row, shown once with ×N; opening it lists each one. */
function RunRow({ run, open, onToggle }: { run: AgentAction[]; open: boolean; onToggle: () => void }) {
  const first = run[0]
  const newest = run[0].created_at
  const oldest = run[run.length - 1].created_at
  const confs = run.map(r => r.confidence).filter((c): c is number => c != null)
  const lo = confs.length ? Math.round(Math.min(...confs) * 100) : null
  const hi = confs.length ? Math.round(Math.max(...confs) * 100) : null
  const confLabel = lo === null ? '—' : lo === hi ? `${lo}%` : `${lo}–${hi}%`
  const costs = run.map(r => r.cost_usd).filter((c): c is number => c != null)
  const cost = costs.length ? `$${costs.reduce((s, c) => s + c, 0).toFixed(4)}` : '—'
  const span = fmtShortTime(oldest) === fmtShortTime(newest) ? fmtShortTime(newest) : `${fmtShortTime(oldest)} – ${fmtShortTime(newest)}`
  const badge = <span className="ml-2 inline-flex items-center h-5 px-1.5 rounded-md bg-accent/10 text-accent text-[12.5px] font-medium tabular-nums align-middle">×{run.length}</span>
  const meta = first.thread_id ? t('thread {id}', { id: first.thread_id.slice(0, 12) }) : ''

  return (
    <div className="border-t border-border first:border-t-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-label={t('{n} identical entries, show each', { n: run.length })}
        className={cn(
          'w-full text-left hover:bg-raised/70 transition-colors focus:outline-none focus-visible:bg-raised',
          open && 'bg-raised/70 shadow-[inset_2px_0_0_rgb(var(--accent))]',
        )}
      >
        {/* Phone */}
        <div className="md:hidden px-4 py-3">
          <div className="flex items-baseline justify-between gap-3">
            <p className="min-w-0 flex-1 truncate text-[15.5px] text-t-primary">
              <span className="font-medium">{t('Agent')}</span> {verbOf(first.action)}{badge}
            </p>
            <span className="shrink-0 text-[13px] text-t-subtle tabular-nums">{span}</span>
          </div>
          <p className="text-[13.5px] text-t-subtle mt-0.5 truncate">
            {[confLabel !== '—' && t('{range} confident', { range: confLabel }), cost !== '—' && t('{cost} in total', { cost }), meta].filter(Boolean).join(' · ') || '—'}
          </p>
          <div className="mt-1.5 flex items-center justify-between gap-3">
            <IntentDot intent={first.intent} />
            <ChevronDown size={13} className={cn('text-t-subtle transition-transform', open && 'rotate-180')} />
          </div>
        </div>

        {/* Desktop */}
        <div className={cn('hidden md:grid gap-4 px-5 min-h-[56px] py-2.5 items-center', COLS)}>
          <div className="min-w-0">
            <p className="truncate text-[15.5px] text-t-primary">
              <span className="font-medium">{t('Agent')}</span> {verbOf(first.action)}{badge}
            </p>
            <p className="truncate text-[13px] text-t-subtle mt-0.5 font-mono">{meta || '—'}</p>
          </div>
          <div className="min-w-0"><IntentDot intent={first.intent} /></div>
          <span className="text-[14px] text-t-muted truncate tabular-nums">{confLabel}</span>
          <span className="text-right text-[14px] text-t-muted tabular-nums">{cost}</span>
          <span className="text-right text-[14px] text-t-subtle tabular-nums truncate">{span}</span>
          <ChevronDown size={13} className={cn('text-t-subtle transition-transform', open && 'rotate-180')} />
        </div>
      </button>
    </div>
  )
}

function AuditDetail({ item }: { item: AgentAction }) {
  return (
    <div className="px-4 md:px-5 pb-4 pt-2 bg-raised/50 grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div className="min-w-0">
        <p className="eyebrow mb-2 px-1">{t('Outbound body')}</p>
        {item.outbound_body ? (
          <pre className="text-[14px] leading-relaxed text-t-muted bg-card/70 border border-border rounded-xl p-4 whitespace-pre-wrap max-h-56 overflow-y-auto font-sans">
            {item.outbound_body}
          </pre>
        ) : (
          <p className="text-[14.5px] text-t-subtle px-1">{t('No outbound body')}</p>
        )}
      </div>

      <div className="min-w-0 space-y-4">
        <div>
          <p className="eyebrow mb-2 px-1">{t('Fields sent')}</p>
          {item.fields_sent && Object.keys(item.fields_sent).length > 0 ? (
            <Panel className="max-h-48 overflow-y-auto">
              {Object.entries(item.fields_sent).map(([k, v]) => (
                <InfoRow key={k} label={sentence(k)}>{String(v)}</InfoRow>
              ))}
            </Panel>
          ) : (
            <p className="text-[14.5px] text-t-subtle px-1">{t('No fields')}</p>
          )}
        </div>

        <div>
          <p className="eyebrow mb-2 px-1">{t('Details')}</p>
          <Panel>
            <InfoRow label={t('Broker verification')}>
              <StatusDot
                color={item.broker_verified ? tone.success : tone.muted}
                label={item.broker_verified == null ? t('Unknown') : item.broker_verified ? t('Verified') : t('Not verified')}
              />
            </InfoRow>
            <InfoRow label={t('Logged')}>{fmtDate(item.created_at)}</InfoRow>
            {item.latency_ms != null && <InfoRow label={t('Latency')}>{`${item.latency_ms.toLocaleString('en-US')} ms`}</InfoRow>}
            {item.cost_usd != null && <InfoRow label={t('Cost')}>{`$${item.cost_usd.toFixed(4)}`}</InfoRow>}
            {item.thread_id && <InfoRow label={t('Thread ID')} mono>{item.thread_id}</InfoRow>}
            {item.trace_id && <InfoRow label={t('Full trace ID')} mono>{item.trace_id}</InfoRow>}
          </Panel>
        </div>
      </div>
    </div>
  )
}
