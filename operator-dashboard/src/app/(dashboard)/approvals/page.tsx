'use client'

import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react'
import { api, type Approval } from '@/lib/api'
import { cn, fmtTime } from '@/lib/utils'
import { tone } from '@/lib/palette'
import { PageHeader, SectionLabel, Panel, StatusDot, Avatar, IntentTile, intentStyle, btn } from '@/components/ui'
import { t } from '@/lib/i18n'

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

function Empty() {
  return (
    <div className="rounded-xl border border-border bg-card/70 px-6 py-16 text-center">
      <p className="font-display text-[29px] text-t-primary">{t('Nothing waiting on you')}</p>
      <p className="text-[15.5px] text-t-subtle mt-2">{t('Every draft has been reviewed. New ones will appear here as brokers write in.')}</p>
    </div>
  )
}

export default function ApprovalsPage() {
  const [queue,   setQueue]   = useState<Approval[]>([])
  const [idx,     setIdx]     = useState(0)
  const [draft,   setDraft]   = useState('')
  const [editing, setEditing] = useState(false)
  const [loading, setLoading] = useState(true)
  const [acting,  setActing]  = useState(false)
  const [toast,   setToast]   = useState<{ msg: string; ok: boolean } | null>(null)

  // Counter-offer state
  const [counterInput,   setCounterInput]   = useState('')
  const [counterLoading, setCounterLoading] = useState(false)
  const counterRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    api.approvals().then(q => { setQueue(q); setLoading(false) }).catch(() => setLoading(false))
  }, [])

  const item = queue[idx]

  useEffect(() => {
    if (item) {
      setDraft(item.draft_reply ?? '')
      setEditing(false)
      setCounterInput(item.context?.counter_rate ? String(item.context.counter_rate) : '')
    }
  }, [item])

  // Keyboard: ← / → (or k / j) move through the queue when not typing.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'ArrowLeft' || e.key === 'k') setIdx(i => Math.max(0, i - 1))
      if (e.key === 'ArrowRight' || e.key === 'j') setIdx(i => Math.min(Math.max(queue.length - 1, 0), i + 1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [queue.length])

  function showToast(msg: string, ok: boolean) {
    setToast({ msg, ok })
    setTimeout(() => setToast(null), 3000)
  }

  async function act(type: 'approve' | 'reject') {
    if (!item) return
    setActing(true)
    try {
      if (type === 'approve') {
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
      setIdx(i => i + 1)
    } catch (e) {
      showToast(String(e), false)
    } finally {
      setActing(false)
    }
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

  const ctx = item?.context ?? {}
  const loadData = ctx.load_data
  const laneHist = ctx.lane_history
  const availDrivers = ctx.available_drivers
  const isLoadOffer = ctx.intent === 'load_offer'
  const remaining = Math.max(queue.length - idx, 0)

  return (
    <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1400px]">
      <PageHeader
        eyebrow={loading ? t('Approvals') : remaining > 0 ? t('Approvals · {n} waiting', { n: remaining }) : t('Approvals · all clear')}
        title={t('Approvals')}
        subtitle={t('Replies the assistant drafted for you to check before they go to the broker.')}
        right={queue.length > 0 ? (
          <div className="flex items-center gap-1">
            <button
              onClick={() => setIdx(i => Math.max(0, i - 1))}
              disabled={idx === 0}
              aria-label={t('Previous approval')}
              className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-border text-t-muted hover:bg-raised disabled:opacity-30 transition-colors"
            >
              <ChevronLeft size={16} />
            </button>
            <span className="text-[14.5px] text-t-subtle px-2 tabular-nums">{t('{i} of {n}', { i: Math.min(idx + 1, queue.length), n: queue.length })}</span>
            <button
              onClick={() => setIdx(i => Math.min(queue.length - 1, i + 1))}
              disabled={idx >= queue.length - 1}
              aria-label={t('Next approval')}
              className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-border text-t-muted hover:bg-raised disabled:opacity-30 transition-colors"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        ) : undefined}
      />

      <div className="grid grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)] gap-6 items-start">
        {/* Queue */}
        <div className="min-w-0 lg:sticky lg:top-[76px]">
          <SectionLabel className="mt-0">{t('Queue')}</SectionLabel>
          {loading ? (
            <Panel>
              {[1, 2, 3, 4].map(i => (
                <div key={i} className="px-4 py-3.5 space-y-2">
                  <div className="h-3.5 w-3/4 skeleton rounded" />
                  <div className="h-3 w-1/2 skeleton rounded" />
                </div>
              ))}
            </Panel>
          ) : queue.length === 0 ? (
            <Panel>
              <p className="px-4 py-4 text-[14.5px] text-t-subtle">{t('No drafts in the queue.')}</p>
            </Panel>
          ) : (
            <Panel className="lg:max-h-[calc(100vh-200px)] lg:overflow-y-auto">
              {queue.map((q, i) => {
                const active = i === idx
                const done = i < idx
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setIdx(i)}
                    aria-current={active ? 'true' : undefined}
                    className={cn(
                      'block w-full text-left px-4 py-3 transition-colors focus:outline-none focus-visible:bg-raised',
                      active ? 'bg-raised' : 'hover:bg-raised/70',
                      done && 'opacity-50',
                    )}
                  >
                    <div className="flex items-center gap-3">
                    <IntentTile intent={q.context?.intent ?? q.intent} size={32} />
                    <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-3">
                      <span className={cn('min-w-0 flex-1 truncate text-[15.5px] font-medium', active ? 'text-accent' : 'text-t-primary')}>
                        {q.subject ?? t('(no subject)')}
                      </span>
                      <span className="shrink-0 text-[13.5px] text-t-subtle tabular-nums">{fmtTime(q.created_at)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-3 mt-1">
                      <span className="min-w-0 flex-1 truncate text-[14px] text-t-subtle">{q.broker_email ?? t('Unknown broker')}</span>
                      {done
                        ? <StatusDot color={tone.success} label={t('Done')} />
                        : <StatusDot status="awaiting_approval" label={t('Waiting')} />}
                    </div>
                    </div>
                    </div>
                  </button>
                )
              })}
            </Panel>
          )}
        </div>

        {/* Approval card */}
        <div className="min-w-0">
          {loading ? (
            <div className="rounded-xl border border-border bg-card/70 p-6 space-y-4">
              <div className="h-3 w-32 skeleton rounded" />
              <div className="h-7 w-2/3 skeleton rounded" />
              <div className="h-4 w-1/3 skeleton rounded" />
              <div className="h-24 skeleton rounded" />
            </div>
          ) : !item ? (
            <Empty />
          ) : (
            <div className="rounded-xl border border-accent/30 bg-card/70">
              {/* Head */}
              <div className="px-6 pt-6 pb-5 rounded-t-xl bg-accent/[0.05] border-b border-border">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <IntentTile intent={ctx.intent ?? item.intent} size={28} />
                    <p className="eyebrow" style={{ color: intentStyle(ctx.intent ?? item.intent).color }}>{t('{intent} · AI draft', { intent: intentLabel(ctx.intent ?? item.intent) })}</p>
                  </div>
                  <span className="text-[14px] text-t-subtle">{fmtTime(item.created_at)}</span>
                </div>
                <h2 className="font-display text-[31px] leading-[1.15] text-t-primary mt-2">{item.subject ?? t('(no subject)')}</h2>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2">
                  <p className="text-[15px] text-t-subtle">{item.broker_email ?? t('Unknown broker')}</p>
                  <StatusDot status="awaiting_approval" label={t('Waiting on you')} />
                  {ctx.counter_rate ? <StatusDot color={tone.warning} label={t('Counter at {rate}', { rate: money(ctx.counter_rate) })} /> : null}
                </div>
                {item.action_summary && (
                  <p className="text-[16px] text-t-muted leading-relaxed mt-4 max-w-[70ch]">{item.action_summary}</p>
                )}
              </div>

              {/* Body */}
              <div className="px-6 py-6">
                {isLoadOffer && (loadData || laneHist) && (
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-x-5 gap-y-6">
                    {loadData && <LoadDetails data={loadData} />}
                    <RateAnalysis offered={loadData?.rate_usd} lane={laneHist} counterRate={ctx.counter_rate} />
                  </div>
                )}

                {isLoadOffer && <DriverAvailability drivers={availDrivers ?? []} />}

                {/* Counter-offer — load offers only */}
                {isLoadOffer && (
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
                <SectionLabel className={isLoadOffer ? undefined : 'mt-0'}>{t("Broker's email")}</SectionLabel>
                <Panel>
                  <div className="px-5 py-4">
                    {ctx.body_preview ? (
                      <p className="text-[15.5px] text-t-muted leading-relaxed whitespace-pre-wrap">{ctx.body_preview}</p>
                    ) : (
                      <p className="text-[15.5px] text-t-subtle">{t('No preview available.')}</p>
                    )}
                  </div>
                </Panel>

                {/* Draft reply */}
                <SectionLabel action={editing ? t('Preview') : t('Edit')} onAction={() => setEditing(e => !e)}>{t('Draft reply')}</SectionLabel>
                <div className="border-l-2 border-accent pl-5 py-1">
                  {editing ? (
                    <textarea
                      value={draft}
                      onChange={e => setDraft(e.target.value)}
                      rows={10}
                      aria-label={t('Draft reply')}
                      className="w-full bg-card border border-border rounded-lg p-4 text-[16px] text-t-primary leading-relaxed resize-y outline-none focus:border-accent transition-colors"
                    />
                  ) : (
                    <p className="text-[16px] text-t-primary leading-relaxed whitespace-pre-wrap max-w-[72ch]">
                      {draft || <span className="text-t-subtle">{t('No draft.')}</span>}
                    </p>
                  )}
                </div>
                {editing && (
                  <p className="text-[14px] text-t-subtle mt-2 pl-5">{t('You are editing the draft. Your version is what will be sent.')}</p>
                )}
              </div>

              {/* Footer actions */}
              <div className="sticky bottom-0 z-10 px-6 py-4 rounded-b-xl border-t border-border bg-card flex flex-wrap items-center justify-between gap-3">
                <p className="text-[14.5px] text-t-subtle">
                  {Math.max(queue.length - idx - 1, 0) === 1 ? t('1 more after this one') : t('{n} more after this one', { n: Math.max(queue.length - idx - 1, 0) })}
                </p>
                <div className="flex items-center gap-2">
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
                  <button onClick={() => act('approve')} disabled={acting} className={btn.primary}>
                    {editing ? t('Send edited reply') : t('Approve and send')}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-6 right-6 z-[9999] flex items-center gap-3 px-4 py-3 rounded-xl border border-border bg-card shadow-xl animate-fade-in">
          <StatusDot color={toast.ok ? tone.success : tone.error} label={toast.ok ? t('Done') : t('Note')} />
          <span className="text-[15.5px] text-t-primary">{toast.msg}</span>
        </div>
      )}
    </div>
  )
}
