'use client'

import { tone } from '@/lib/palette'
import { Fragment, useEffect, useState, useCallback } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { api, type AgentAction } from '@/lib/api'
import { cn } from '@/lib/utils'
import { PageHeader, SectionLabel, Panel, StatusDot, btn } from '@/components/ui'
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

const INTENT_OPTIONS = ['', 'load_offer', 'info_request', 'check_call', 'document_request', 'rate_confirm', 'other']
const ACTION_OPTIONS = ['', 'auto_reply', 'queue_approval', 'classify', 'draft_reply', 'counter_offer', 'reject']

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

function Chips({ label, value, options, allLabel, onChange }: {
  label: string; value: string; options: string[]; allLabel: string; onChange: (v: string) => void
}) {
  return (
    <div className="flex items-center gap-3 flex-wrap">
      <span className="eyebrow w-[64px] shrink-0">{label}</span>
      <div className="flex items-center gap-1.5 flex-wrap">
        {options.map(o => {
          const active = value === o
          return (
            <button
              key={o || 'all'}
              type="button"
              onClick={() => onChange(o)}
              aria-pressed={active}
              className={cn(
                'h-8 px-3 rounded-full border text-[14px] transition-colors',
                active
                  ? 'border-accent/40 bg-accent/10 text-accent'
                  : 'border-border text-t-subtle hover:text-t-primary hover:bg-raised/60',
              )}
            >
              {o ? optionLabel(o) : allLabel}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function InfoRow({ label, children, mono }: { label: string; children: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 px-4 py-2.5">
      <span className="text-[14px] text-t-subtle shrink-0">{label}</span>
      <span className={cn('text-[14.5px] text-t-primary text-right min-w-0 break-all', mono && 'font-mono text-[13.5px]')}>{children}</span>
    </div>
  )
}

export default function AuditPage() {
  const [items, setItems]       = useState<AgentAction[]>([])
  const [total, setTotal]       = useState(0)
  const [page, setPage]         = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [loading, setLoading]   = useState(true)
  const [expanded, setExpanded] = useState<number | null>(null)

  // Filters
  const [intent, setIntent]       = useState('')
  const [action, setAction]       = useState('')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate]     = useState('')

  const perPage = 20

  const fetchData = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.agentActions({
        intent: intent || undefined,
        action: action || undefined,
        start_date: startDate || undefined,
        end_date: endDate || undefined,
        page,
        per_page: perPage,
      })
      setItems(res.items ?? [])
      setTotal(res.pagination?.total ?? 0)
      setTotalPages(res.pagination?.total_pages ?? 1)
    } catch {
      setItems([])
      setTotal(0)
      setTotalPages(1)
    }
    setLoading(false)
  }, [intent, action, startDate, endDate, page])

  useEffect(() => { fetchData() }, [fetchData])

  function resetFilters() {
    setIntent('')
    setAction('')
    setStartDate('')
    setEndDate('')
    setPage(1)
  }

  const filtered = !!(intent || action || startDate || endDate)

  // Group the page's entries by calendar day, keeping the API's order.
  const groups: { key: string; label: string; rows: AgentAction[] }[] = []
  for (const it of items) {
    const k = dayKey(it.created_at)
    const last = groups[groups.length - 1]
    if (last && last.key === k) last.rows.push(it)
    else groups.push({ key: k, label: dayLabel(it.created_at), rows: [it] })
  }

  const dateCls = 'h-8 rounded-full border border-border bg-transparent px-3 text-[14px] text-t-muted focus:outline-none focus:border-accent/60 [color-scheme:light] dark:[color-scheme:dark]'

  return (
    <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1400px]">
      <PageHeader
        eyebrow={t('Activity')}
        title={t('Audit log')}
        subtitle={t('Every action the AI agents took, with the decision, the cost and the trace.')}
      />

      {/* Filters */}
      <div className="space-y-2.5">
        <Chips label={t('Intent')} value={intent} options={INTENT_OPTIONS} allLabel={t('All intents')}
          onChange={v => { setIntent(v); setPage(1) }} />
        <Chips label={t('Action')} value={action} options={ACTION_OPTIONS} allLabel={t('All actions')}
          onChange={v => { setAction(v); setPage(1) }} />
        <div className="flex items-center gap-3 flex-wrap">
          <span className="eyebrow w-[64px] shrink-0">{t('Dates')}</span>
          <label className="flex items-center gap-2 text-[14px] text-t-subtle">
            {t('From')}
            <input type="date" value={startDate} onChange={e => { setStartDate(e.target.value); setPage(1) }} className={dateCls} />
          </label>
          <label className="flex items-center gap-2 text-[14px] text-t-subtle">
            {t('To')}
            <input type="date" value={endDate} onChange={e => { setEndDate(e.target.value); setPage(1) }} className={dateCls} />
          </label>
          {filtered && (
            <button onClick={resetFilters} className="text-[14.5px] text-accent hover:underline ml-1">
              {t('Clear filters')}
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between px-1 mt-7 mb-2">
        <p className="text-[14.5px] text-t-subtle">
          {loading
            ? t('Loading…')
            : total === 1
              ? (filtered ? t('1 action matches') : t('1 action'))
              : (filtered
                ? t('{n} actions match', { n: total.toLocaleString('en-US') })
                : t('{n} actions', { n: total.toLocaleString('en-US') }))}
        </p>
        <p className="text-[14px] text-t-subtle tabular-nums">{t('Page {page} of {total}', { page, total: totalPages })}</p>
      </div>

      {loading ? (
        <Panel>
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="px-4 py-3.5 space-y-2">
              <div className="skeleton h-3.5 w-1/3" />
              <div className="skeleton h-3 w-1/2" />
            </div>
          ))}
        </Panel>
      ) : items.length === 0 ? (
        <Panel>
          <div className="px-5 py-10 text-center">
            <p className="font-display text-[27px] text-t-primary">{t('Nothing logged')}</p>
            <p className="text-[15px] text-t-subtle mt-1">
              {filtered ? t('No agent actions match these filters.') : t('Agent actions appear here as broker emails are processed.')}
            </p>
          </div>
        </Panel>
      ) : (
        groups.map((g, gi) => (
          <Fragment key={g.key + gi}>
            <SectionLabel className={gi === 0 ? 'mt-0' : undefined}>{g.label}</SectionLabel>
            <Panel>
              {g.rows.map(item => {
                const isExpanded = expanded === item.id
                const intentColor = INTENT_COLORS[item.intent ?? ''] ?? tone.muted
                const verb = item.action
                  ? (ACTION_SENTENCE[item.action] ? t(ACTION_SENTENCE[item.action]) /* i18n-ok: action sentences are in tools.json */ : words(item.action))
                  : t('took an action')
                const conf = item.confidence
                const confColor = conf == null ? undefined : conf >= 0.8 ? tone.success : conf >= 0.5 ? tone.warning : tone.error
                return (
                  <div key={item.id}>
                    <button
                      type="button"
                      onClick={() => setExpanded(isExpanded ? null : item.id)}
                      aria-expanded={isExpanded}
                      className={cn(
                        'w-full text-left flex items-center gap-3 px-4 py-3 min-h-[56px] transition-colors hover:bg-raised/70 focus:outline-none focus-visible:bg-raised',
                        isExpanded && 'bg-raised/50',
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-3">
                          <p className="min-w-0 flex-1 truncate text-[15.5px] text-t-primary">
                            <span className="font-medium">{t('Agent')}</span> {verb}
                          </p>
                          <span className="shrink-0 text-[14px] text-t-subtle tabular-nums">{fmtTime(item.created_at)}</span>
                        </div>
                        <div className="flex items-center justify-between gap-3 mt-0.5">
                          <p className="min-w-0 flex-1 truncate text-[14px] text-t-subtle">
                            {item.thread_id && <span className="font-mono text-[13px] text-t-muted">{t('thread {id}', { id: item.thread_id.slice(0, 12) })}</span>}
                            {item.thread_id && ' · '}
                            {conf != null
                              ? <span style={{ color: confColor }}>{t('{n}% confident', { n: Math.round(conf * 100) })}</span>
                              : t('No confidence score')}
                            {item.latency_ms != null && ` · ${item.latency_ms.toLocaleString('en-US')} ms`}
                            {item.cost_usd != null && ` · $${item.cost_usd.toFixed(4)}`}
                            {item.trace_id && <> · <span className="font-mono text-[13px]">{item.trace_id.slice(0, 12)}</span></>}
                          </p>
                          <span className="shrink-0 flex items-center gap-2">
                            {item.intent
                              ? <StatusDot color={intentColor} label={optionLabel(item.intent)} />
                              : <span className="text-[14px] text-t-subtle">{t('No intent')}</span>}
                            <ChevronDown size={13} className={cn('text-t-subtle transition-transform', isExpanded && 'rotate-180')} />
                          </span>
                        </div>
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="px-4 pb-4 pt-1 bg-raised/50 grid grid-cols-1 lg:grid-cols-2 gap-4">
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
                              {item.trace_id && <InfoRow label={t('Full trace ID')} mono>{item.trace_id}</InfoRow>}
                            </Panel>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </Panel>
          </Fragment>
        ))
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-1.5 mt-6">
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
                  'w-9 h-9 rounded-lg text-[14.5px] tabular-nums transition-colors',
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
