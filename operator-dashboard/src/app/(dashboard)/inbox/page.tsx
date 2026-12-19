'use client'

import { tone } from '@/lib/palette'
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { RefreshCw, CheckSquare, Archive, CornerUpRight, Search, Mail, ChevronDown } from 'lucide-react'
import { api, type Approval, type Thread, type ThreadDetail } from '@/lib/api'
import SlideOut from '@/components/SlideOut'
import { PageHeader, SectionLabel, Panel, StatRow, StatusDot, IntentTile, intentStyle, btn } from '@/components/ui'
import { ListCard, Toolbar, GroupHeader, EmptyState, ErrorBanner, SkeletonRows, dateWindowOptions, inWindow, matches } from '@/components/ListKit'
import { cn, fmtTime, brokerName, takeParam } from '@/lib/utils'
import { t, dateLocale } from '@/lib/i18n'

const INTENT_LABEL: Record<string, string> = {
  load_offer:        'Load offer',
  info_request:      'Info request',
  check_call:        'Check call',
  document_request:  'Document request',
  rate_confirmation: 'Rate confirmation',
  other:             'Other',
}

const STATUS_META: Record<string, { label: string; color: string }> = {
  auto_replied:      { label: 'Auto-replied',  color: tone.success },
  awaiting_approval: { label: 'Needs review',  color: tone.warning },
  classifying:       { label: 'Classifying',   color: tone.info },
  escalated:         { label: 'Escalated',     color: tone.error },
  rejected:          { label: 'Rejected',      color: tone.muted },
  ignored:           { label: 'Ignored',       color: tone.muted },
  approved:          { label: 'Approved',      color: tone.success },
  sent:              { label: 'Sent',          color: tone.success },
}

function ThreadStatus({ status }: { status: string }) {
  const m = STATUS_META[status] ?? { label: status.replace(/_/g, ' '), color: tone.muted }
  return <StatusDot color={m.color} label={STATUS_META[status] ? t(m.label) /* i18n-ok: STATUS_META labels are in dispatch.json/common.json */ : m.label} />
}

/** The database's check constraint spells rate confirmation as rate_con; read both the same. */
function normIntent(intent: string | null): string | null {
  return intent === 'rate_con' ? 'rate_confirmation' : intent
}

function intentLabel(intent: string | null): string {
  return t(INTENT_LABEL[normIntent(intent) ?? ''] ?? INTENT_LABEL.other) // i18n-ok: intent labels are in common.json
}

/** Only worth a word when the assistant wasn't sure; a sure read says nothing. */
function confidenceText(value: number | null): { text: string; color: string } | null {
  if (value === null) return null
  const pct = Math.round(value * 100)
  if (pct >= 80) return null
  return { text: t('Unsure · {pct}%', { pct }), color: pct >= 60 ? tone.warning : tone.error }
}

/** Lane and rate for a load offer, from the assistant's read of it (pending reviews carry it). */
function offerLine(a: Approval | undefined): string | null {
  const d = a?.context?.load_data
  if (!d) return null
  const lane = d.origin_city && d.destination_city ? `${d.origin_city} → ${d.destination_city}` : (d.origin_city || d.destination_city || '')
  const rate = typeof d.rate_usd === 'number' ? `$${Math.round(d.rate_usd).toLocaleString('en-US')}` : ''
  const parts = [lane, rate, d.miles ? t('{n} mi', { n: Math.round(d.miles).toLocaleString('en-US') }) : ''].filter(Boolean)
  return parts.length ? parts.join(' · ') : null
}

function ThreadSlideOut({ thread, onClose }: { thread: Thread; onClose: () => void }) {
  const [detail, setDetail] = useState<ThreadDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    setLoading(true)
    setFailed(false)
    api.threadDetail(thread.id)
      .then(d => { setDetail(d); setLoading(false) })
      .catch(() => { setFailed(true); setLoading(false) })
  }, [thread.id, attempt])

  const count = detail?.messages.length ?? 0

  return (
    <SlideOut open onClose={onClose} title={thread.subject || t('(no subject)')} subtitle={thread.broker_email ?? ''} width="w-[560px]">
      <div className="px-6 pb-8">
        {/* Summary rows */}
        <SectionLabel className="mt-5">{t('Thread')}</SectionLabel>
        <Panel>
          <div className="flex items-baseline justify-between gap-4 px-4 py-2.5">
            <span className="text-[14.5px] text-t-subtle">{t('Type')}</span>
            <span className="inline-flex items-center gap-2 text-[15px] font-medium text-t-primary"><IntentTile intent={normIntent(thread.intent)} size={24} />{intentLabel(thread.intent)}</span>
          </div>
          <div className="flex items-baseline justify-between gap-4 px-4 py-2.5">
            <span className="text-[14.5px] text-t-subtle">{t('Status')}</span>
            <ThreadStatus status={thread.status} />
          </div>
          {thread.confidence !== null && (
            <div className="flex items-baseline justify-between gap-4 px-4 py-2.5">
              <span className="text-[14.5px] text-t-subtle">{t('Classifier confidence')}</span>
              <span className="text-[15px] font-medium text-t-primary tabular-nums">{Math.round(thread.confidence * 100)}%</span>
            </div>
          )}
          <div className="flex items-baseline justify-between gap-4 px-4 py-2.5">
            <span className="text-[14.5px] text-t-subtle">{t('Received')}</span>
            <span className="text-[15px] font-medium text-t-primary">{fmtTime(thread.created_at)}</span>
          </div>
        </Panel>

        {loading ? (
          <div className="space-y-3 mt-7">
            {Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-20 skeleton rounded-xl" />)}
          </div>
        ) : failed ? (
          <div className="mt-7">
            <ErrorBanner title={t('The conversation didn’t load')} body={t('The server didn’t answer. Try again in a moment.')} onRetry={() => setAttempt(a => a + 1)} />
          </div>
        ) : (
          <>
            {/* Pending draft first: it is the thing that needs a decision */}
            {detail?.draft_reply && (
              <>
                <SectionLabel action={t('Review in approvals')} href="/approvals">{t('Pending draft')}</SectionLabel>
                <div className="rounded-xl border border-accent/30 bg-accent/[0.06] p-4">
                  {detail.action_summary && <p className="text-[15.5px] text-t-muted leading-relaxed">{detail.action_summary}</p>}
                  <div className={cn('border-l-2 border-accent pl-4', detail.action_summary && 'mt-3')}>
                    <p className="text-[15.5px] text-t-primary leading-relaxed whitespace-pre-wrap">{detail.draft_reply}</p>
                  </div>
                  <div className="mt-4">
                    <Link href="/approvals" className={btn.primary}>{t('Review and send')}</Link>
                  </div>
                </div>
              </>
            )}

            <SectionLabel>{count === 1 ? t('Conversation · 1 message') : t('Conversation · {n} messages', { n: count })}</SectionLabel>
            {count === 0 ? (
              <Panel>
                <p className="px-4 py-4 text-[15px] text-t-subtle">{t('No messages stored yet.')}</p>
              </Panel>
            ) : (
              <Panel>
                {detail?.messages.map(msg => {
                  const inbound = msg.direction === 'inbound'
                  return (
                    <div key={msg.id} className="px-4 py-4">
                      <div className="flex items-center justify-between gap-3 mb-2">
                        <span className="text-[14.5px] font-medium text-t-primary truncate">
                          {inbound ? (msg.from_addr ?? t('Broker')) : t('Reply from Olink')}
                        </span>
                        <span className="text-[13.5px] text-t-subtle shrink-0">{fmtTime(msg.sent_at)}</span>
                      </div>
                      <p className={cn(
                        'text-[15.5px] leading-relaxed whitespace-pre-wrap',
                        inbound ? 'text-t-muted' : 'text-t-muted border-l-2 border-accent/50 pl-3',
                      )}>
                        {msg.body_text || <span className="text-t-subtle">{t('(empty)')}</span>}
                      </p>
                    </div>
                  )
                })}
              </Panel>
            )}
          </>
        )}
      </div>
    </SlideOut>
  )
}

/* ── the list: search, chips by email type, filters, sort, grouped by day ── */

/** Chip buckets: an escalated thread sits under Escalated whatever its type, since it needs a person. */
const KIND_KEYS = ['all', 'load_offer', 'check_call', 'info_request', 'document_request', 'rate_confirmation', 'escalated', 'other'] as const
type KindKey = typeof KIND_KEYS[number]
const KIND_LABEL: Record<KindKey, string> = {
  all: 'All', load_offer: 'Load offer', check_call: 'Check call', info_request: 'Info request',
  document_request: 'Document request', rate_confirmation: 'Rate confirmation', escalated: 'Escalated', other: 'Other',
}
function kindOf(th: Thread): Exclude<KindKey, 'all'> {
  if (th.status === 'escalated') return 'escalated'
  const i = normIntent(th.intent)
  return i && i in KIND_LABEL && i !== 'all' && i !== 'escalated' ? (i as Exclude<KindKey, 'all'>) : 'other'
}

type SortKey = 'priority' | 'newest' | 'oldest' | 'review' | 'broker' | 'confidence'

/** Needs a person first, then load offers, then what the assistant handled. */
function rankOf(th: Thread): 0 | 1 | 2 {
  if (th.status === 'awaiting_approval' || th.status === 'escalated') return 0
  if (normIntent(th.intent) === 'load_offer') return 1
  return 2
}
const RANK_LABEL = ['Needs your review', 'Load offers', 'Handled by the assistant'] as const
const RANK_COLOR = [tone.warning, tone.info, tone.muted] as const

const ts = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() || 0 : 0)
const startOfDay = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x }

/** Today, Yesterday, Earlier this week (weeks start Monday), then one group per older date. */
function dayGroup(iso: string | null, now = new Date()): { key: string; label: string } {
  const d = iso ? new Date(iso) : null
  if (!d || Number.isNaN(d.getTime())) return { key: 'none', label: t('No date') }
  const diff = Math.round((startOfDay(now).getTime() - startOfDay(d).getTime()) / 86_400_000)
  if (diff <= 0) return { key: 'today', label: t('Today') }
  if (diff === 1) return { key: 'yesterday', label: t('Yesterday') }
  if (diff <= (now.getDay() + 6) % 7) return { key: 'week', label: t('Earlier this week') }
  const sameYear = d.getFullYear() === now.getFullYear()
  return {
    key: startOfDay(d).toISOString(),
    label: d.toLocaleDateString(dateLocale(), { weekday: 'short', month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) }),
  }
}

function fmtClock(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleTimeString(dateLocale(), { hour: 'numeric', minute: '2-digit' })
}

function statusLabel(s: string): string {
  return STATUS_META[s] ? t(STATUS_META[s].label) /* i18n-ok: STATUS_META labels are in dispatch.json/common.json */ : s.replace(/_/g, ' ')
}

export default function InboxPage() {
  const [threads,     setThreads]     = useState<Thread[]>([])
  const [loading,     setLoading]     = useState(true)
  const [failed,      setFailed]      = useState(false)
  const [kind,        setKind]        = useState<KindKey>('all')
  const [status,      setStatus]      = useState('')
  const [broker,      setBroker]      = useState('')
  const [when,        setWhen]        = useState('')
  const [sort,        setSort]        = useState<SortKey>('priority')
  const [showIgnored, setShowIgnored] = useState(false)
  const [offers,      setOffers]      = useState<Record<string, Approval>>({})
  const [search,      setSearch]      = useState('')
  const [selected,    setSelected]    = useState<Set<string>>(new Set())
  const [openThread,  setOpenThread]  = useState<Thread | null>(null)

  function load() {
    setLoading(true)
    // Pending reviews carry the assistant's read of the offer (lane, rate), keyed by thread.
    api.approvals()
      .then(list => setOffers(Object.fromEntries(list.filter(a => a.thread_id).map(a => [a.thread_id, a]))))
      .catch(() => setOffers({}))
    api.inbox()
      .then(list => {
        setThreads(list); setFailed(false); setLoading(false)
        // Search (⌘K) links here as /inbox?open=<id> to open that thread.
        const want = takeParam('open')
        if (want) setOpenThread(prev => prev ?? list.find(x => x.id === want) ?? null)
      })
      .catch(() => { setFailed(true); setLoading(false) })
  }
  useEffect(load, [])

  // Ignored mail (newsletters, anything that isn't freight) folds away unless asked for.
  const wantIgnored = status === 'ignored'
  const baseMatch = (th: Thread) =>
    (!broker || th.broker_email === broker) &&
    inWindow(th.created_at, when) &&
    matches(search, th.subject, th.broker_email, brokerName(th.broker_email))
  const ignored = useMemo(
    () => wantIgnored ? [] : threads.filter(th => th.status === 'ignored' && baseMatch(th)).sort((a, b) => ts(b.created_at) - ts(a.created_at)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [threads, wantIgnored, broker, when, search])

  // Everything but the type chip, so each chip answers "how many of these are load offers?".
  const narrowed = useMemo(() => threads.filter(th =>
    (wantIgnored || th.status !== 'ignored') &&
    (!status || th.status === status) &&
    (!broker || th.broker_email === broker) &&
    inWindow(th.created_at, when) &&
    matches(search, th.subject, th.broker_email, brokerName(th.broker_email)),
  ), [threads, status, broker, when, search])

  const kindCounts = useMemo(() => {
    const c: Record<string, number> = { all: narrowed.length }
    for (const th of narrowed) { const k = kindOf(th); c[k] = (c[k] ?? 0) + 1 }
    return c
  }, [narrowed])

  const visible = useMemo(() => {
    const out = narrowed.filter(th => kind === 'all' || kindOf(th) === kind)
    const by: Record<SortKey, (a: Thread, b: Thread) => number> = {
      priority:   (a, b) => rankOf(a) - rankOf(b) || ts(b.created_at) - ts(a.created_at),
      newest:     (a, b) => ts(b.created_at) - ts(a.created_at),
      oldest:     (a, b) => (ts(a.created_at) || Infinity) - (ts(b.created_at) || Infinity),
      review:     (a, b) => Number(b.status === 'awaiting_approval') - Number(a.status === 'awaiting_approval') || ts(b.created_at) - ts(a.created_at),
      broker:     (a, b) => (a.broker_email ?? '~').localeCompare(b.broker_email ?? '~') || ts(b.created_at) - ts(a.created_at),
      confidence: (a, b) => (a.confidence ?? 2) - (b.confidence ?? 2),
    }
    return [...out].sort(by[sort])
  }, [narrowed, kind, sort])

  // Header numbers count every thread, whatever is filtered.
  const totals = useMemo(() => ({
    review:     threads.filter(th => th.status === 'awaiting_approval').length,
    auto:       threads.filter(th => th.status === 'auto_replied').length,
    escalated:  threads.filter(th => th.status === 'escalated').length,
    loadOffers: threads.filter(th => normIntent(th.intent) === 'load_offer').length,
  }), [threads])

  const statusOpts = useMemo(() => {
    const seen = Array.from(new Set(threads.map(th => th.status)))
    return [{ value: '', label: t('Any status') }, ...seen.map(s => ({ value: s, label: statusLabel(s) })).sort((a, b) => a.label.localeCompare(b.label))]
  }, [threads])
  const brokerOpts = useMemo(() => {
    const seen = Array.from(new Set(threads.map(th => th.broker_email).filter((x): x is string => !!x))).sort((a, b) => a.localeCompare(b))
    return [{ value: '', label: t('All brokers') }, ...seen.map(b => ({ value: b, label: b }))]
  }, [threads])
  // Emails only arrive from the past, so the "next 7 days" window has no meaning here.
  const whenOpts = dateWindowOptions().filter(o => o.value !== 'next7')

  const kindChips = KIND_KEYS
    .filter(k => k !== 'other' || (kindCounts.other ?? 0) > 0 || kind === 'other')
    .map(k => ({ key: k, label: t(KIND_LABEL[k]) /* i18n-ok: intent labels are in common.json */, count: kindCounts[k] ?? 0 }))

  function clearAll() {
    setKind('all'); setStatus(''); setBroker(''); setWhen(''); setSearch(''); setSort('priority')
  }

  function toggleSelect(id: string) {
    setSelected(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  }

  // Day headers only when the order is by date.
  const byDate = sort === 'newest' || sort === 'oldest'
  const rows: ({ kind: 'group'; key: string; label: string; n: number; color?: string } | { kind: 'thread'; th: Thread })[] = []
  if (sort === 'priority') {
    const n = [0, 0, 0]
    for (const th of visible) n[rankOf(th)]++
    let last = -1
    for (const th of visible) {
      const r = rankOf(th)
      if (r !== last) { rows.push({ kind: 'group', key: 'r' + r, label: t(RANK_LABEL[r]) /* i18n-ok: RANK_LABEL strings are in inbox.json */, n: n[r], color: RANK_COLOR[r] }); last = r }
      rows.push({ kind: 'thread', th })
    }
  } else if (byDate) {
    const groups = visible.map(th => dayGroup(th.created_at))
    const n: Record<string, number> = {}
    for (const g of groups) n[g.key] = (n[g.key] ?? 0) + 1
    let last = ''
    visible.forEach((th, i) => {
      const g = groups[i]
      if (g.key !== last) { rows.push({ kind: 'group', key: g.key, label: g.label, n: n[g.key] }); last = g.key }
      rows.push({ kind: 'thread', th })
    })
  } else {
    for (const th of visible) rows.push({ kind: 'thread', th })
  }

  return (
    <div className="px-5 md:px-8 py-7 md:py-8 max-w-[1400px]">
      <PageHeader
        eyebrow={loading && threads.length === 0 ? t('Inbox') : t('Inbox · {n} need review', { n: totals.review })}
        title={t('Inbox')}
        subtitle={t('Every broker email the assistant has read, and what it did with each one.')}
        right={
          <button onClick={load} disabled={loading} className={btn.iconSecondary} aria-label={t('Refresh')} title={t('Refresh')}>
            <RefreshCw size={14} className={cn(loading && 'animate-spin')} />
          </button>
        }
      />

      <StatRow items={[
        { value: threads.length, label: t('emails read') },
        { value: totals.review, label: t('need review'), color: totals.review ? tone.warning : undefined },
        { value: totals.auto, label: t('auto-replied') },
        { value: totals.escalated, label: t('escalated'), color: totals.escalated ? tone.error : undefined },
        { value: totals.loadOffers, label: t('load offers') },
      ]} />

      {failed && <div className="mt-6"><ErrorBanner title={t('The inbox didn’t load')} body={t('The server didn’t answer. What you see may be out of date.')} onRetry={load} /></div>}

      <Toolbar
        className="mt-5 mb-4"
        chips={{ items: kindChips, value: kind, onChange: k => setKind(k as KindKey), label: t('Filter threads') }}
        search={{ value: search, onChange: setSearch, placeholder: t('Search subject, broker, sender') }}
        filters={[
          { key: 'status', label: t('Status'), value: status, onChange: setStatus, options: statusOpts },
          { key: 'broker', label: t('Broker'), value: broker, onChange: setBroker, options: brokerOpts },
          { key: 'when', label: t('Received'), value: when, onChange: setWhen, options: whenOpts },
        ]}
        sort={{ value: sort, onChange: v => setSort(v as SortKey), options: [
          { value: 'priority', label: t('Needs you first') },
          { value: 'newest', label: t('Newest first') },
          { value: 'oldest', label: t('Oldest first') },
          { value: 'review', label: t('Needs review first') },
          { value: 'broker', label: t('Broker, A to Z') },
          { value: 'confidence', label: t('Least sure first') },
        ] }}
        onClear={clearAll}
        shown={visible.length}
        total={threads.length}
      />

      {selected.size > 0 && (
        <div className="flex items-center gap-3 mb-3 px-1 text-[14px] text-t-subtle">
          <span>{t('{n} selected', { n: selected.size })}</span>
          <button onClick={() => setSelected(new Set())} className="text-accent hover:underline">{t('Clear')}</button>
        </div>
      )}

      <ListCard ariaLabel={t('Inbox')}>
        {loading && threads.length === 0 ? <SkeletonRows n={7} /> : visible.length === 0 && ignored.length === 0 ? (
          threads.length === 0
            ? <EmptyState icon={Mail} title={t('No emails yet')} body={t('Broker emails appear here once the assistant reads them.')} />
            : <EmptyState icon={Search} title={t('Nothing matches')} body={t('Try another type or clear the search.')} onClear={clearAll} />
        ) : (
          <>
            <div className={cn('hidden md:grid gap-4 px-5 py-3 border-b border-border', COLS)}>
              {['', 'Email', 'Broker', 'Type', 'Received', 'Status'].map((h, i) => (
                <p key={i} className="eyebrow">{h && t(h) /* i18n-ok */}</p>
              ))}
            </div>
            <div>
              {visible.length === 0 && (
                <p className="px-5 py-6 text-[14.5px] text-t-subtle">{t('Nothing needs you here. Only ignored mail matches.')}</p>
              )}
              {rows.map(r => r.kind === 'group'
                ? <GroupHeader key={'g' + r.key} label={r.label} count={r.n} color={r.color} />
                : (
                  <ThreadRow
                    key={r.th.id}
                    th={r.th}
                    offer={offers[r.th.id]}
                    byDate={byDate}
                    active={openThread?.id === r.th.id}
                    checked={selected.has(r.th.id)}
                    onToggle={() => toggleSelect(r.th.id)}
                    onOpen={() => setOpenThread(r.th)}
                  />
                ))}
              {ignored.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowIgnored(v => !v)}
                    aria-expanded={showIgnored}
                    className="w-full flex items-center gap-2 px-4 md:px-5 py-3 border-t border-border bg-card/40 text-left hover:bg-raised/60 transition-colors"
                  >
                    <ChevronDown size={15} className={cn('text-t-subtle transition-transform', !showIgnored && '-rotate-90')} />
                    <span className="eyebrow">{t('Ignored')}</span>
                    <span className="font-mono text-[12px] text-t-subtle tabular-nums">{ignored.length}</span>
                    <span className="ml-1 truncate text-[13.5px] text-t-subtle">{t('Newsletters and mail that isn’t freight')}</span>
                  </button>
                  {showIgnored && ignored.map(th => (
                    <ThreadRow
                      key={th.id}
                      th={th}
                      byDate={false}
                      muted
                      active={openThread?.id === th.id}
                      checked={selected.has(th.id)}
                      onToggle={() => toggleSelect(th.id)}
                      onOpen={() => setOpenThread(th)}
                    />
                  ))}
                </>
              )}
            </div>
          </>
        )}

        <div className="px-5 py-3 border-t border-border flex flex-wrap items-center justify-between gap-3 text-[14px] text-t-subtle">
          <p>
            {visible.length === threads.length
              ? (threads.length === 1 ? t('1 thread') : t('{n} threads', { n: threads.length }))
              : t('{shown} of {n} threads', { shown: visible.length, n: threads.length })}
          </p>
          <p>{t('The assistant classified {n} emails and auto-replied to {m}.', { n: threads.length, m: totals.auto })}</p>
        </div>
      </ListCard>

      {/* Thread detail slide-out */}
      {openThread && (
        <ThreadSlideOut thread={openThread} onClose={() => setOpenThread(null)} />
      )}
    </div>
  )
}

const COLS = 'grid-cols-[34px_minmax(0,2.4fr)_minmax(0,1.3fr)_minmax(0,1.1fr)_96px_136px]'

function ThreadRow({ th, byDate, offer, muted, active, checked, onToggle, onOpen }: {
  th: Thread; byDate: boolean; offer?: Approval; muted?: boolean; active: boolean; checked: boolean; onToggle: () => void; onOpen: () => void
}) {
  const lane = offerLine(offer)
  const needsReview = th.status === 'awaiting_approval'
  const conf = confidenceText(th.confidence)
  const intent = normIntent(th.intent)
  // Inside a day group the day is in the header, so the row shows the time; otherwise the date.
  const when = byDate ? fmtClock(th.created_at) : fmtTime(th.created_at)
  const checkbox = (
    <span className="flex items-center" onClick={e => e.stopPropagation()}>
      <input
        type="checkbox"
        checked={checked}
        onChange={onToggle}
        aria-label={th.subject ? t('Select {subject}', { subject: th.subject }) : t('Select thread')}
        className="appearance-none w-4 h-4 rounded-[4px] border border-border bg-transparent cursor-pointer transition-colors checked:bg-accent checked:border-accent hover:border-t-subtle focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      />
    </span>
  )
  return (
    // The whole row opens on click; for the keyboard the subject is the button, so the checkbox isn't nested inside it.
    <div
      onClick={onOpen}
      className={cn(
        'group relative border-t border-border first:border-t-0 cursor-pointer transition-colors hover:bg-raised/70 has-[:focus-visible]:bg-raised has-[:focus-visible]:shadow-[inset_2px_0_0_rgb(var(--accent))]',
        muted && 'opacity-70',
        (active || checked) && 'bg-raised/70',
        active && 'shadow-[inset_2px_0_0_rgb(var(--accent))]',
      )}
    >
      {/* Phone: subject on top, broker and type below, status under that */}
      <div className="md:hidden flex items-start gap-3 px-4 py-3">
        <div className="pt-2.5">{checkbox}</div>
        <IntentTile intent={intent} size={30} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <button type="button" onClick={e => { e.stopPropagation(); onOpen() }} className={cn('flex-1 min-w-0 max-w-full truncate text-left focus:outline-none text-[15.5px] text-t-primary', needsReview ? 'font-semibold' : 'font-medium')}>
              {th.subject || t('(no subject)')}
            </button>
            <span className="shrink-0 text-[13px] text-t-subtle tabular-nums">{when}</span>
          </div>
          {lane && <p className="mt-0.5 truncate text-[14px] font-medium text-t-primary tabular-nums">{lane}</p>}
          <p className="mt-0.5 truncate text-[13.5px] text-t-subtle">
            <span className="capitalize">{brokerName(th.broker_email)}</span>
            <span className="mx-1.5 opacity-60">·</span>
            <span className="font-medium" style={{ color: intentStyle(intent).color }}>{intentLabel(th.intent)}</span>
            {conf && <><span className="mx-1.5 opacity-60">·</span><span style={{ color: conf.color }}>{conf.text}</span></>}
          </p>
          <div className="mt-1.5"><ThreadStatus status={th.status} /></div>
        </div>
      </div>

      {/* Desktop */}
      <div className={cn('hidden md:grid gap-4 px-5 min-h-[60px] py-2.5 items-center', COLS)}>
        <div className="flex items-center gap-2.5">{checkbox}</div>
        <div className="min-w-0 flex items-center gap-3">
          <IntentTile intent={intent} size={30} />
          <div className="min-w-0">
            <button type="button" onClick={e => { e.stopPropagation(); onOpen() }} className={cn('block min-w-0 max-w-full truncate text-left focus:outline-none text-[15.5px] text-t-primary', needsReview ? 'font-semibold' : 'font-medium')}>{th.subject || t('(no subject)')}</button>
            {(lane || conf) && (
              <p className="truncate text-[13.5px] mt-0.5">
                {lane && <span className="font-medium text-t-muted tabular-nums">{lane}</span>}
                {lane && conf && <span className="mx-1.5 text-t-subtle opacity-60">·</span>}
                {conf && <span style={{ color: conf.color }}>{conf.text}</span>}
              </p>
            )}
          </div>
        </div>
        <div className="min-w-0">
          <p className="truncate text-[14.5px] text-t-muted capitalize">{brokerName(th.broker_email)}</p>
          {th.broker_email && <p className="truncate text-[13px] text-t-subtle font-mono">{th.broker_email}</p>}
        </div>
        <span className="truncate text-[14.5px] font-medium" style={{ color: intentStyle(intent).color }}>{intentLabel(th.intent)}</span>
        <span className="text-[14px] text-t-muted tabular-nums">{when}</span>
        <span><ThreadStatus status={th.status} /></span>

        {/* Hover actions */}
        <div className="absolute right-3 top-1/2 -translate-y-1/2 hidden group-hover:flex group-focus-within:flex items-center gap-0.5 bg-card border border-border rounded-lg px-1 py-0.5 shadow-lg">
          {needsReview && (
            <Link href="/approvals" onClick={e => e.stopPropagation()}
              className="p-1.5 rounded-md text-accent hover:bg-raised transition-colors" title={t('Review')} aria-label={t('Review')}>
              <CheckSquare size={14} />
            </Link>
          )}
          <button type="button" onClick={e => { e.stopPropagation(); onOpen() }}
            className="p-1.5 rounded-md text-t-subtle hover:text-t-primary hover:bg-raised transition-colors" title={t('Reply')} aria-label={t('Reply')}>
            <CornerUpRight size={14} />
          </button>
          <button type="button" disabled onClick={e => e.stopPropagation()}
            className="p-1.5 rounded-md text-t-subtle opacity-50 cursor-not-allowed" title={t('Archiving is not available yet')} aria-label={t('Archiving is not available yet')}>
            <Archive size={14} />
          </button>
        </div>
      </div>
    </div>
  )
}
