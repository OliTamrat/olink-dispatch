'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, RefreshCw, Search, CheckCheck } from 'lucide-react'
import { api, type Approval } from '@/lib/api'
import { cn, fmtTime, takeParam } from '@/lib/utils'
import { tone } from '@/lib/palette'
import { PageHeader, SectionLabel, Panel, StatusDot, Avatar, IntentTile, intentStyle, INTENT_STYLE, StatRow, btn } from '@/components/ui'
import { ListCard, Toolbar, GroupHeader, EmptyState, ErrorBanner, SkeletonRows, optionsFrom, dateWindowOptions, inWindow, matches } from '@/components/ListKit'
import { shortAgo } from '@/lib/driverState'
import { t } from '@/lib/i18n'
import { RateConPanel } from './RateConPanel'
import { FraudPanel, needsFraudCheck } from './FraudPanel'

type LoadData = NonNullable<NonNullable<Approval['context']>['load_data']>
type LaneHistory = NonNullable<NonNullable<Approval['context']>['lane_history']>

const INTENT_LABEL: Record<string, string> = {
  load_offer: 'Load offer',
  info_request: 'Info request',
  check_call: 'Check call',
  document_request: 'Document request',
  rate_confirmation: 'Rate confirmation',
  other: 'Other',
}

function intentLabel(intent: string | null | undefined): string {
  if (!intent) return t('Review')
  return INTENT_LABEL[intent] ? t(INTENT_LABEL[intent]) /* i18n-ok: intent labels are in common.json */ : intent.replace(/_/g, ' ')
}

function money(n: number): string {
  return `$${n.toLocaleString('en-US')}`
}

function initials(name: string): string {
  const words = name.replace(/[^A-Za-z\s]/g, ' ').trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return '?'
  return ((words[0][0] ?? '') + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase()
}

/** Label on the left, value on the right — the board's quiet detail row. */
function InfoRow({ label, value, valueColor, mono }: {
  label: string; value: React.ReactNode; valueColor?: string; mono?: boolean
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 px-4 py-2.5">
      <span className="text-[14.5px] text-t-subtle shrink-0">{label}</span>
      <span
        className={cn('text-[15px] text-t-primary text-right min-w-0 truncate', mono ? 'font-mono text-[14px]' : 'font-medium')}
        style={valueColor ? { color: valueColor } : undefined}
      >
        {value}
      </span>
    </div>
  )
}

function LoadDetails({ data }: { data: LoadData }) {
  const rows = [
    { label: t('Load number'), value: data.load_number, mono: true },
    { label: t('Route'), value: data.origin_city && data.destination_city ? `${data.origin_city} → ${data.destination_city}` : null },
    { label: t('Pickup'), value: data.pickup_date },
    { label: t('Delivery'), value: data.delivery_date },
    { label: t('Commodity'), value: data.commodity },
    { label: t('Trailer'), value: data.trailer_type ? data.trailer_type.replace(/_/g, ' ') : null },
    { label: t('Miles'), value: data.miles ? `${data.miles.toLocaleString('en-US')} mi` : null },
    { label: t('Rate per mile'), value: data.rate_per_mile ? `$${data.rate_per_mile.toFixed(2)}` : null },
  ].filter(r => r.value)

  if (rows.length === 0 && !data.special_instructions) return null

  return (
    <div className="min-w-0">
      <SectionLabel className="mt-0">{t('Load')}</SectionLabel>
      <Panel>
        {rows.map(r => <InfoRow key={r.label} label={r.label} value={r.value} mono={r.mono} />)}
        {data.special_instructions && (
          <div className="px-4 py-2.5">
            <p className="text-[14.5px] text-t-subtle">{t('Instructions')}</p>
            <p className="text-[15px] text-t-primary mt-1 leading-relaxed whitespace-pre-wrap">{data.special_instructions}</p>
          </div>
        )}
      </Panel>
    </div>
  )
}

function RateAnalysis({ offered, lane, counterRate }: {
  offered: number | undefined; lane: LaneHistory | undefined; counterRate: number | undefined
}) {
  if (!offered && !lane?.avg_rate) return null

  const avg = lane?.avg_rate
  const pct = offered && avg ? ((offered / avg) - 1) * 100 : null
  const below = pct !== null && pct < 0
  const verdictColor = pct === null ? undefined : below ? tone.error : tone.success

  return (
    <div className="min-w-0">
      <SectionLabel className="mt-0">{t('Rate analysis')}</SectionLabel>
      <Panel>
        {offered ? (
          <div className="px-4 py-3 flex items-baseline justify-between gap-4">
            <span className="text-[14.5px] text-t-subtle">{t('Offered')}</span>
            <span className="font-display text-[29px] leading-none text-t-primary tabular-nums">{money(offered)}</span>
          </div>
        ) : null}
        {avg ? <InfoRow label={t('Lane average')} value={money(avg)} /> : null}
        {pct !== null && (
          <InfoRow
            label={t('Against the lane')}
            value={below ? t('{pct}% below average', { pct: Math.abs(pct).toFixed(0) }) : t('{pct}% above average', { pct: Math.abs(pct).toFixed(0) })}
            valueColor={verdictColor}
          />
        )}
        {lane && lane.load_count > 0 && (
          <InfoRow label={t('Prior loads on this lane')} value={lane.load_count} />
        )}
        {lane && lane.load_count > 0 && lane.min_rate && lane.max_rate && (
          <InfoRow label={t('Range')} value={`${money(lane.min_rate)} – ${money(lane.max_rate)}`} />
        )}
        {counterRate ? <InfoRow label={t('Your counter')} value={money(counterRate)} valueColor={tone.warning} /> : null}
        {(!lane || lane.load_count === 0) && (
          <p className="px-4 py-2.5 text-[14.5px] text-t-subtle">{t('No prior loads on this lane, so there is no benchmark yet.')}</p>
        )}
        {pct !== null && below && pct < -10 && (
          <p className="px-4 py-2.5 text-[14.5px] text-t-muted">{t('This offer is well under the lane average. A counter is worth considering.')}</p>
        )}
      </Panel>
    </div>
  )
}

function DriverAvailability({ drivers }: { drivers: { id: string; name: string; phone: string }[] }) {
  return (
    <div>
      <SectionLabel>{drivers.length > 0 ? t('Available drivers · {n}', { n: drivers.length }) : t('Available drivers')}</SectionLabel>
      <Panel>
        {drivers.length === 0 ? (
          <div className="px-4 py-3">
            <StatusDot color={tone.error} label={t('No drivers available for this window')} />
          </div>
        ) : drivers.slice(0, 5).map(d => (
          <div key={d.id} className="flex items-center gap-3 px-4 py-3">
            <Avatar initials={initials(d.name)} size={30} />
            <div className="min-w-0 flex-1">
              <p className="text-[15.5px] font-medium text-t-primary truncate">{d.name}</p>
              <p className="text-[14px] text-t-subtle font-mono mt-0.5">{d.phone}</p>
            </div>
            <StatusDot status="available" />
          </div>
        ))}
      </Panel>
    </div>
  )
}

/* ── the queue: search, type chips, filters, sort and groups ── */

type Handled = 'sent' | 'rejected' | 'fraud' | 'cleared'
type SortKey = 'oldest' | 'newest' | 'type' | 'broker' | 'rate'
type StatusKey = '' | 'handled' | 'everything'

/** Types in the order a dispatcher reads them; anything unknown counts as Other. */
const TYPE_ORDER = ['load_offer', 'rate_confirmation', 'info_request', 'document_request', 'check_call', 'escalated', 'other']
const typeOf = (q: Approval) => {
  const k = q.context?.intent ?? q.intent ?? ''
  return k in INTENT_STYLE ? k : 'other'
}

const AGE_ORDER = ['today', 'yesterday', 'earlier', 'none'] as const
type AgeKey = typeof AGE_ORDER[number]
const AGE_LABEL: Record<AgeKey, string> = { today: 'Today', yesterday: 'Yesterday', earlier: 'Earlier', none: 'No date' }
const AGE_COLOR: Record<AgeKey, string> = { today: tone.accent, yesterday: tone.warning, earlier: tone.error, none: tone.muted }

function HandledDot({ handled, waitingLabel }: { handled?: Handled; waitingLabel: string }) {
  if (handled === 'sent') return <StatusDot color={tone.success} label={t('Sent')} />
  if (handled === 'rejected') return <StatusDot color={tone.muted} label={t('Rejected')} />
  if (handled === 'fraud') return <StatusDot color={tone.error} label={t('Marked fraud')} />
  if (handled === 'cleared') return <StatusDot color={tone.success} label={t('Checked, real')} />
  return <StatusDot status="awaiting_approval" label={waitingLabel} />
}

const msOf = (iso: string | null | undefined) => (iso ? Date.parse(iso) || 0 : 0)
function ageOf(iso: string | null | undefined): AgeKey {
  const ms = msOf(iso)
  if (!ms) return 'none'
  const start = new Date(); start.setHours(0, 0, 0, 0)
  if (ms >= start.getTime()) return 'today'
  if (ms >= start.getTime() - 86_400_000) return 'yesterday'
  return 'earlier'
}

const laneOf = (q: Approval) => {
  const d = q.context?.load_data
  return d?.origin_city && d?.destination_city ? `${d.origin_city} → ${d.destination_city}` : null
}

function QueueRow({ q, active, handled, onOpen }: { q: Approval; active: boolean; handled?: Handled; onOpen: () => void }) {
  const rate = q.context?.load_data?.rate_usd
  const meta = [q.broker_email ?? t('Unknown broker'), laneOf(q), rate ? money(rate) : null].filter(Boolean).join(' · ')
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={active ? 'true' : undefined}
      className={cn(
        'block w-full text-left px-4 md:px-5 py-3 border-t border-border first:border-t-0 transition-colors focus:outline-none focus-visible:bg-raised',
        active ? 'bg-raised/70 shadow-[inset_2px_0_0_rgb(var(--accent))]' : 'hover:bg-raised/70',
        handled && 'opacity-60',
      )}
    >
      <div className="flex items-center gap-3">
        <IntentTile intent={typeOf(q)} size={32} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-3">
            <span className={cn('min-w-0 flex-1 truncate text-[15.5px] font-medium', active ? 'text-accent' : 'text-t-primary')}>
              {q.subject ?? t('(no subject)')}
            </span>
            <span className="shrink-0 text-[13.5px] text-t-subtle tabular-nums">{fmtTime(q.created_at)}</span>
          </div>
          <div className="flex items-center justify-between gap-3 mt-1">
            <span className="min-w-0 flex-1 truncate text-[14px] text-t-subtle">{meta}</span>
            {!handled && needsFraudCheck(q.context)
              ? <StatusDot color={tone.error} label={t('Possible fraud')} />
              : <HandledDot handled={handled} waitingLabel={t('Waiting')} />}
          </div>
        </div>
      </div>
    </button>
  )
}

export default function ApprovalsPage() {
  const [queue,    setQueue]    = useState<Approval[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [handled,  setHandled]  = useState<Record<string, Handled>>({})
  const [draft,    setDraft]    = useState('')
  const [editing,  setEditing]  = useState(false)
  const [loading,  setLoading]  = useState(true)
  const [failed,   setFailed]   = useState(false)
  const [acting,   setActing]   = useState(false)
  const [toast,    setToast]    = useState<{ msg: string; ok: boolean } | null>(null)

  // Toolbar
  const [search, setSearch] = useState('')
  const [type,   setType]   = useState('all')
  const [broker, setBroker] = useState('')
  const [when,   setWhen]   = useState('')
  const [status, setStatus] = useState<StatusKey>('')
  const [sort,   setSort]   = useState<SortKey>('oldest')

  // Counter-offer state
  const [counterInput,   setCounterInput]   = useState('')
  const [counterLoading, setCounterLoading] = useState(false)
  const counterRef = useRef<HTMLInputElement>(null)
  const detailRef = useRef<HTMLDivElement>(null)

  function load(silent = false) {
    if (!silent) setLoading(true)
    api.approvals()
      .then(q => {
        setQueue(q); setFailed(false)
        // Home links here as /approvals?open=<id> to open that email.
        const want = takeParam('open')
        if (want && q.some(x => x.id === want)) setSelectedId(want)
      })
      .catch(() => setFailed(true))
      .finally(() => setLoading(false))
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [])

  const waitingAll = useMemo(() => queue.filter(q => !handled[q.id]), [queue, handled])

  // Everything but the type chip, so each chip answers "how many of this type?".
  const narrowed = useMemo(() => queue.filter(q =>
    (status === 'everything' || (status === 'handled' ? !!handled[q.id] : !handled[q.id])) &&
    (!broker || q.broker_email === broker) &&
    inWindow(q.created_at, when) &&
    matches(search, q.subject, q.broker_email, q.action_summary, laneOf(q), q.context?.load_data?.load_number,
      q.context?.load_data?.commodity, q.context?.body_preview, intentStyle(typeOf(q)).label),
  ), [queue, handled, status, broker, when, search])

  const typeCounts = useMemo(() => {
    const c: Record<string, number> = {}
    for (const q of narrowed) c[typeOf(q)] = (c[typeOf(q)] ?? 0) + 1
    return c
  }, [narrowed])

  const visible = useMemo(() => {
    const out = narrowed.filter(q => type === 'all' || typeOf(q) === type)
    const oldest = (a: Approval, b: Approval) => (msOf(a.created_at) || Infinity) - (msOf(b.created_at) || Infinity)
    const by: Record<SortKey, (a: Approval, b: Approval) => number> = {
      oldest,
      newest: (a, b) => msOf(b.created_at) - msOf(a.created_at),
      type: (a, b) => TYPE_ORDER.indexOf(typeOf(a)) - TYPE_ORDER.indexOf(typeOf(b)) || oldest(a, b),
      broker: (a, b) => (a.broker_email ?? '~').localeCompare(b.broker_email ?? '~') || oldest(a, b),
      rate: (a, b) => (b.context?.load_data?.rate_usd ?? -1) - (a.context?.load_data?.rate_usd ?? -1) || oldest(a, b),
    }
    return [...out].sort(by[sort])
  }, [narrowed, type, sort])

  // Keep a selection inside what is shown: the one picked, else the first still waiting.
  useEffect(() => {
    if (selectedId && visible.some(q => q.id === selectedId)) return
    const next = visible.find(q => !handled[q.id]) ?? visible[0]
    setSelectedId(next?.id ?? null)
  }, [visible, selectedId, handled])

  const item = queue.find(q => q.id === selectedId) ?? null
  const pos = item ? visible.findIndex(q => q.id === item.id) : -1
  const itemHandled = item ? handled[item.id] : undefined

  useEffect(() => {
    if (item) {
      setDraft(item.draft_reply ?? '')
      setEditing(false)
      setCounterInput(item.context?.counter_rate ? String(item.context.counter_rate) : '')
    }
  // A refresh that returns the same draft must not wipe an edit in progress.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id])

  function open(id: string, scroll = false) {
    setSelectedId(id)
    // On a phone the detail sits under the list; bring it into view.
    if (scroll && typeof window !== 'undefined' && window.matchMedia('(max-width: 1023px)').matches) {
      setTimeout(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0)
    }
  }
  function step(delta: number) {
    if (visible.length === 0) return
    const i = pos < 0 ? 0 : Math.min(Math.max(pos + delta, 0), visible.length - 1)
    setSelectedId(visible[i].id)
  }

  // Keyboard: ← / → (or k / j) move through the shown queue when not typing.
  const stepRef = useRef(step)
  stepRef.current = step
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'ArrowLeft' || e.key === 'k') stepRef.current(-1)
      if (e.key === 'ArrowRight' || e.key === 'j') stepRef.current(1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  function showToast(msg: string, ok: boolean) {
    setToast({ msg, ok })
    setTimeout(() => setToast(null), 3000)
  }

  async function act(kind: 'approve' | 'reject') {
    if (!item || itemHandled) return
    if (kind === 'approve' && needsFraudCheck(item.context)) {
      showToast(t('Check this email by phone first, then send.'), false)
      return
    }
    setActing(true)
    try {
      if (kind === 'approve') {
        if (editing && draft !== item.draft_reply) {
          await api.edit(item.id, draft)
        } else {
          await api.approve(item.id)
        }
        showToast(t('Reply sent'), true)
      } else {
        await api.reject(item.id)
        showToast(t('Draft rejected'), false)
      }
      markHandled(item.id, kind === 'approve' ? 'sent' : 'rejected')
    } catch (e) {
      showToast(String(e), false)
    } finally {
      setActing(false)
    }
  }

  /** Move on to the next one still waiting, in the order shown. */
  function markHandled(id: string, how: Handled) {
    const after = visible.slice(pos + 1).find(q => !handled[q.id] && q.id !== id)
      ?? visible.slice(0, Math.max(pos, 0)).find(q => !handled[q.id] && q.id !== id)
    setHandled(h => ({ ...h, [id]: how }))
    if (after) setSelectedId(after.id)
  }

  function fraudChecked(id: string, checkedAt: string) {
    setQueue(q => q.map(a => a.id === id ? { ...a, context: { ...(a.context ?? {}), fraud_checked_at: checkedAt, fraud_checked_by: t('You'), fraud_verdict: 'safe' } } : a))
  }

  function fraudClosed(id: string, verdict: 'safe' | 'fraud', blocked: string | null) {
    if (verdict === 'fraud') {
      showToast(blocked ? t('Marked as fraud. New mail from {domain} will be flagged.', { domain: blocked }) : t('Marked as fraud. Nothing was sent.'), true)
    } else {
      showToast(t('Marked as real. Nothing was sent.'), true)
    }
    markHandled(id, verdict === 'fraud' ? 'fraud' : 'cleared')
  }

  async function handleCounter() {
    if (!item) return
    const rate = parseInt(counterInput, 10)
    if (!rate || rate <= 0) { showToast(t('Enter a valid rate'), false); counterRef.current?.focus(); return }
    setCounterLoading(true)
    try {
      const { draft_reply } = await api.counterOffer(item.id, rate)
      setDraft(draft_reply)
      setEditing(true)
      showToast(t('Counter draft at ${rate} ready to review', { rate: rate.toLocaleString('en-US') }), true)
    } catch (e) {
      showToast(String(e), false)
    } finally {
      setCounterLoading(false)
    }
  }

  function clearAll() {
    setSearch(''); setType('all'); setBroker(''); setWhen(''); setStatus('')
  }

  const ctx = item?.context ?? {}
  const loadData = ctx.load_data
  const laneHist = ctx.lane_history
  const availDrivers = ctx.available_drivers
  const isLoadOffer = ctx.intent === 'load_offer'
  const isRateConPdf = ctx.source === 'pdf'
  const isFraudWarning = ctx.source === 'fraud_shield'
  const mustCheck = needsFraudCheck(ctx)
  const remaining = waitingAll.length
  const moreAfter = pos < 0 ? 0 : visible.slice(pos + 1).filter(q => !handled[q.id]).length
  const oldestWait = waitingAll.reduce((m, q) => (msOf(q.created_at) && (!m || msOf(q.created_at) < m) ? msOf(q.created_at) : m), 0)
  const handledCount = Object.keys(handled).length

  const typeChips = [
    { key: 'all', label: t('All'), count: narrowed.length },
    ...TYPE_ORDER.filter(k => typeCounts[k]).map(k => ({ key: k, label: intentStyle(k).label, count: typeCounts[k] })),
  ]
  const brokerOpts = useMemo(() => optionsFrom(queue, q => q.broker_email, t('All brokers')), [queue])
  const whenOpts = dateWindowOptions().filter(o => ['', 'today', 'past7', 'past30'].includes(o.value))
  const statusOpts = [
    { value: '', label: t('Waiting on you') },
    { value: 'handled', label: t('Handled this visit') },
    { value: 'everything', label: t('Waiting and handled') },
  ]

  // Group headers follow the order: by age for the date sorts, by type for the type sort.
  const groupOf = (q: Approval): { key: string; label: string; color: string } | null => {
    if (sort === 'oldest' || sort === 'newest') {
      const a = ageOf(q.created_at)
      return { key: a, label: t(AGE_LABEL[a]) /* i18n-ok: age labels are in the dictionary */, color: AGE_COLOR[a] }
    }
    if (sort === 'type') {
      const s = intentStyle(typeOf(q))
      return { key: typeOf(q), label: s.label, color: s.color }
    }
    return null
  }
  const rows: ({ kind: 'group'; key: string; label: string; color: string; n: number } | { kind: 'item'; q: Approval })[] = []
  let last = ''
  for (const q of visible) {
    const g = groupOf(q)
    if (g && g.key !== last) {
      rows.push({ kind: 'group', ...g, n: visible.filter(x => groupOf(x)?.key === g.key).length })
      last = g.key
    }
    rows.push({ kind: 'item', q })
  }

  return (
    <div className="px-5 md:px-8 py-7 md:py-8 max-w-[1400px]">
      <PageHeader
        eyebrow={loading && queue.length === 0 ? t('Approvals') : remaining > 0 ? t('Approvals · {n} waiting', { n: remaining }) : t('Approvals · all clear')}
        title={t('Approvals')}
        subtitle={t('Replies the assistant drafted for you to check before they go to the broker.')}
        right={<>
          {visible.length > 0 && (
            <div className="flex items-center gap-1">
              <button
                onClick={() => step(-1)}
                disabled={pos <= 0}
                aria-label={t('Previous approval')}
                className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-border text-t-muted hover:bg-raised disabled:opacity-30 transition-colors"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="text-[14.5px] text-t-subtle px-2 tabular-nums">{t('{i} of {n}', { i: Math.max(pos + 1, 1), n: visible.length })}</span>
              <button
                onClick={() => step(1)}
                disabled={pos >= visible.length - 1}
                aria-label={t('Next approval')}
                className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-border text-t-muted hover:bg-raised disabled:opacity-30 transition-colors"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}
          <button onClick={() => load(false)} disabled={loading} className={btn.iconSecondary} aria-label={t('Refresh approvals')} title={t('Refresh')}>
            <RefreshCw size={14} className={cn(loading && 'animate-spin')} />
          </button>
        </>}
      />

      <StatRow items={[
        { value: remaining, label: t('waiting on you'), color: remaining ? tone.warning : undefined },
        { value: waitingAll.filter(q => typeOf(q) === 'load_offer').length, label: t('load offers waiting') },
        { value: oldestWait ? shortAgo(Math.max(0, Math.floor((Date.now() - oldestWait) / 60_000))) : '—', label: t('longest wait') },
        { value: handledCount, label: t('handled this visit') },
      ]} />

      {failed && <div className="mt-6"><ErrorBanner title={t('Approvals didn’t load')} body={t('The server didn’t answer. What you see may be out of date.')} onRetry={() => load(false)} /></div>}

      <Toolbar
        className="mt-5 mb-4"
        chips={{ items: typeChips, value: type, onChange: setType, label: t('Filter by type') }}
        search={{ value: search, onChange: setSearch, placeholder: t('Search subject, broker, lane') }}
        filters={[
          { key: 'status', label: t('Status'), value: status, onChange: v => setStatus(v as StatusKey), options: statusOpts },
          { key: 'broker', label: t('Broker'), value: broker, onChange: setBroker, options: brokerOpts },
          { key: 'when', label: t('Dates'), value: when, onChange: setWhen, options: whenOpts },
        ]}
        sort={{ value: sort, onChange: v => setSort(v as SortKey), options: [
          { value: 'oldest', label: t('Oldest waiting first') },
          { value: 'newest', label: t('Newest first') },
          { value: 'type', label: t('By type') },
          { value: 'broker', label: t('Broker, A to Z') },
          { value: 'rate', label: t('Offered rate, highest first') },
        ] }}
        onClear={clearAll}
        shown={visible.length}
        total={status === '' ? remaining : status === 'handled' ? queue.filter(q => handled[q.id]).length : queue.length}
      />

      <div className="grid grid-cols-1 lg:grid-cols-[360px_minmax(0,1fr)] gap-6 items-start">
        {/* Queue */}
        <div className="min-w-0 lg:sticky lg:top-[76px]">
          <ListCard ariaLabel={t('Queue')} title={t('Queue')} count={loading && queue.length === 0 ? undefined : visible.length}>
            {loading && queue.length === 0 ? <SkeletonRows n={4} /> : visible.length === 0 ? (
              queue.length === 0 || (waitingAll.length === 0 && status === '' && !search && type === 'all' && !broker && !when)
                ? <EmptyState icon={CheckCheck} title={t('Nothing waiting on you')} body={t('Every draft has been reviewed. New ones will appear here as brokers write in.')} />
                : <EmptyState icon={Search} title={t('Nothing matches')} body={t('Try another type or clear the search.')} onClear={clearAll} />
            ) : (
              <div className="lg:max-h-[calc(100vh-330px)] lg:overflow-y-auto">
                {rows.map(r => r.kind === 'group'
                  ? <GroupHeader key={'g' + r.key} label={r.label} count={r.n} color={r.color} />
                  : <QueueRow key={r.q.id} q={r.q} active={r.q.id === selectedId} handled={handled[r.q.id]} onOpen={() => open(r.q.id, true)} />)}
              </div>
            )}
            {queue.length > 0 && (
              <div className="px-4 md:px-5 py-3 border-t border-border text-[14px] text-t-subtle">
                {remaining === 1 ? t('1 waiting') : t('{n} waiting', { n: remaining })}
                {handledCount > 0 && <><span className="mx-2">·</span>{t('{n} handled this visit', { n: handledCount })}</>}
              </div>
            )}
          </ListCard>
        </div>

        {/* Approval card */}
        <div ref={detailRef} className="min-w-0 scroll-mt-20">
          {loading && queue.length === 0 ? (
            <div className="card-v5 rounded-[20px] p-6 space-y-4" aria-hidden>
              <div className="h-3 w-32 skeleton rounded" />
              <div className="h-7 w-2/3 skeleton rounded" />
              <div className="h-4 w-1/3 skeleton rounded" />
              <div className="h-24 skeleton rounded" />
            </div>
          ) : !item ? (
            <ListCard ariaLabel={t('Approval')}>
              {queue.length > 0 && waitingAll.length > 0
                ? <EmptyState icon={Search} title={t('Nothing matches')} body={t('Try another type or clear the search.')} onClear={clearAll} />
                : <EmptyState icon={CheckCheck} title={t('Nothing waiting on you')} body={t('Every draft has been reviewed. New ones will appear here as brokers write in.')} />}
            </ListCard>
          ) : (
            <div className="card-v5 rounded-[20px] border border-accent/30">
              {/* Head */}
              <div className="px-5 md:px-6 pt-6 pb-5 rounded-t-[20px] bg-accent/[0.05] border-b border-border">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <IntentTile intent={ctx.intent ?? item.intent} size={28} />
                    <p className="eyebrow truncate" style={{ color: intentStyle(ctx.intent ?? item.intent).color }}>{isFraudWarning ? t('Fraud warning') : t('{intent} · AI draft', { intent: intentLabel(ctx.intent ?? item.intent) })}</p>
                  </div>
                  <span className="text-[14px] text-t-subtle shrink-0">{fmtTime(item.created_at)}</span>
                </div>
                <h2 className="font-display text-[26px] md:text-[31px] leading-[1.15] text-t-primary mt-2 break-words">{item.subject ?? t('(no subject)')}</h2>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2">
                  <p className="text-[15px] text-t-subtle break-all">{item.broker_email ?? t('Unknown broker')}</p>
                  <HandledDot handled={itemHandled} waitingLabel={t('Waiting on you')} />
                  {ctx.counter_rate ? <StatusDot color={tone.warning} label={t('Counter at {rate}', { rate: money(ctx.counter_rate) })} /> : null}
                </div>
                {item.action_summary && (
                  <p className="text-[16px] text-t-muted leading-relaxed mt-4 max-w-[70ch]">{item.action_summary}</p>
                )}
              </div>

              {/* Body */}
              <div className="px-5 md:px-6 py-6">
                {(ctx.fraud_flags?.length ?? 0) > 0 && !itemHandled && (
                  <FraudPanel
                    key={`fraud-${item.id}`}
                    approvalId={item.id}
                    ctx={ctx}
                    warningOnly={isFraudWarning}
                    onChecked={at => fraudChecked(item.id, at)}
                    onClosed={(v, blocked) => fraudClosed(item.id, v, blocked)}
                    onToast={showToast}
                  />
                )}
                {isRateConPdf && item && (
                  <RateConPanel key={item.id} ctx={ctx} locked={mustCheck} onDone={m => showToast(m, true)} onToast={showToast} />
                )}

                {isLoadOffer && (loadData || laneHist) && (
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-x-5 gap-y-6">
                    {loadData && <LoadDetails data={loadData} />}
                    <RateAnalysis offered={loadData?.rate_usd} lane={laneHist} counterRate={ctx.counter_rate} />
                  </div>
                )}

                {isLoadOffer && <DriverAvailability drivers={availDrivers ?? []} />}

                {/* Counter-offer — load offers only */}
                {isLoadOffer && !itemHandled && (
                  <div>
                    <SectionLabel>{t('Counter offer')}</SectionLabel>
                    <Panel>
                      <div className="px-4 py-3.5">
                        <div className="flex items-center gap-3">
                          <label htmlFor="counter-rate" className="text-[14.5px] text-t-subtle shrink-0">{t('Your rate')}</label>
                          <div className="relative w-44">
                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-t-subtle text-[15.5px]">$</span>
                            <input
                              id="counter-rate"
                              ref={counterRef}
                              type="number"
                              value={counterInput}
                              onChange={e => setCounterInput(e.target.value)}
                              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleCounter() } }}
                              placeholder={laneHist?.avg_rate ? String(laneHist.avg_rate) : '0'}
                              className="w-full h-10 bg-bg border border-border rounded-lg pl-7 pr-3 text-[15.5px] text-t-primary tabular-nums placeholder:text-subtle outline-none focus:border-accent transition-colors"
                            />
                          </div>
                        </div>
                        <p className="text-[14px] text-t-subtle mt-2.5">
                          {t('Counter drafts a polite reply at your rate. You can still edit it before sending.')}
                        </p>
                      </div>
                    </Panel>
                  </div>
                )}

                {/* Broker email */}
                <SectionLabel className={isLoadOffer || isRateConPdf || (ctx.fraud_flags?.length && !itemHandled) ? undefined : 'mt-0'}>{isFraudWarning ? t('The email') : t("Broker's email")}</SectionLabel>
                <Panel>
                  <div className="px-5 py-4">
                    {ctx.body_preview ? (
                      <p className="text-[15.5px] text-t-muted leading-relaxed whitespace-pre-wrap break-words">{ctx.body_preview}</p>
                    ) : (
                      <p className="text-[15.5px] text-t-subtle">{t('No preview available.')}</p>
                    )}
                  </div>
                </Panel>

                {/* Draft reply */}
                {!isFraudWarning && <>
                <SectionLabel action={itemHandled ? undefined : editing ? t('Preview') : t('Edit')} onAction={() => setEditing(e => !e)}>{t('Draft reply')}</SectionLabel>
                <div className="border-l-2 border-accent pl-5 py-1">
                  {editing && !itemHandled ? (
                    <textarea
                      value={draft}
                      onChange={e => setDraft(e.target.value)}
                      rows={10}
                      aria-label={t('Draft reply')}
                      className="w-full bg-card border border-border rounded-lg p-4 text-[16px] text-t-primary leading-relaxed resize-y outline-none focus:border-accent transition-colors"
                    />
                  ) : (
                    <p className="text-[16px] text-t-primary leading-relaxed whitespace-pre-wrap break-words max-w-[72ch]">
                      {draft || <span className="text-t-subtle">{t('No draft.')}</span>}
                    </p>
                  )}
                </div>
                {editing && !itemHandled && (
                  <p className="text-[14px] text-t-subtle mt-2 pl-5">{t('You are editing the draft. Your version is what will be sent.')}</p>
                )}
                </>}
              </div>

              {/* Footer actions */}
              <div className="sticky bottom-0 z-10 px-5 md:px-6 py-4 rounded-b-[20px] border-t border-border bg-card flex flex-wrap items-center justify-between gap-3">
                {itemHandled ? (
                  <p className="text-[14.5px] text-t-subtle">
                    {itemHandled === 'sent' ? t('You sent this reply.')
                      : itemHandled === 'fraud' ? t('You marked this email as fraud. Nothing was sent.')
                      : itemHandled === 'cleared' ? t('You marked this email as real. Nothing was sent.')
                      : t('You rejected this draft.')}
                  </p>
                ) : isFraudWarning ? (
                  <p className="text-[14.5px] text-t-subtle">{t('Nothing to send. Answer the fraud check above.')}</p>
                ) : (
                  <>
                    <p className="text-[14.5px] text-t-subtle">
                      {mustCheck ? t('Check by phone before sending.') : moreAfter === 1 ? t('1 more after this one') : t('{n} more after this one', { n: moreAfter })}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button onClick={() => act('reject')} disabled={acting} className={btn.secondary}>
                        {t('Reject')}
                      </button>
                      {isLoadOffer && (
                        <button
                          onClick={() => counterInput ? handleCounter() : counterRef.current?.focus()}
                          disabled={counterLoading || acting}
                          className={btn.secondary}
                        >
                          {counterLoading && <RefreshCw size={14} className="animate-spin" />}
                          {counterLoading ? t('Drafting') : t('Counter')}
                        </button>
                      )}
                      <button onClick={() => act('approve')} disabled={acting || mustCheck} className={btn.primary} title={mustCheck ? t('Check this email by phone first, then send.') : undefined}>
                        {editing ? t('Send edited reply') : t('Approve and send')}
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-6 right-6 left-6 sm:left-auto z-[9999] flex items-center gap-3 px-4 py-3 rounded-xl border border-border bg-card shadow-xl animate-fade-in">
          <StatusDot color={toast.ok ? tone.success : tone.error} label={toast.ok ? t('Done') : t('Note')} />
          <span className="text-[15.5px] text-t-primary min-w-0 break-words">{toast.msg}</span>
        </div>
      )}
    </div>
  )
}
