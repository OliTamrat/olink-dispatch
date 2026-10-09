'use client'

import { tone } from '@/lib/palette'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { RefreshCw, CheckSquare, Archive, CornerUpRight } from 'lucide-react'
import { api, type Thread, type ThreadDetail } from '@/lib/api'
import SlideOut from '@/components/SlideOut'
import { PageHeader, SectionLabel, Panel, StatusDot, IntentTile, intentStyle, btn } from '@/components/ui'
import { cn, fmtTime, brokerName, takeParam } from '@/lib/utils'
import { t } from '@/lib/i18n'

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
}

function ThreadStatus({ status }: { status: string }) {
  const m = STATUS_META[status] ?? { label: status.replace(/_/g, ' '), color: tone.muted }
  return <StatusDot color={m.color} label={STATUS_META[status] ? t(m.label) /* i18n-ok: STATUS_META labels are in dispatch.json/common.json */ : m.label} />
}

function intentLabel(intent: string | null): string {
  return t(INTENT_LABEL[intent ?? ''] ?? INTENT_LABEL.other) // i18n-ok: intent labels are in common.json
}

function confidenceText(value: number | null): { text: string; color: string } | null {
  if (value === null) return null
  const pct = Math.round(value * 100)
  const color = pct >= 80 ? tone.muted : pct >= 60 ? tone.warning : tone.error
  return { text: t('{pct}% sure', { pct }), color }
}

type Filter = 'all' | 'awaiting_approval' | 'auto_replied' | 'load_offer'

function ThreadSlideOut({ thread, onClose }: { thread: Thread; onClose: () => void }) {
  const [detail, setDetail] = useState<ThreadDetail | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    setLoading(true)
    api.threadDetail(thread.id)
      .then(d => { setDetail(d); setLoading(false) })
      .catch(() => setLoading(false))
  }, [thread.id])

  const count = detail?.messages.length ?? 0

  return (
    <SlideOut open onClose={onClose} title={thread.subject || t('(no subject)')} subtitle={thread.broker_email ?? ''} width="w-[560px]">
      <div className="px-6 pb-8">
        {/* Summary rows */}
        <SectionLabel className="mt-5">{t('Thread')}</SectionLabel>
        <Panel>
          <div className="flex items-baseline justify-between gap-4 px-4 py-2.5">
            <span className="text-[14.5px] text-t-subtle">{t('Type')}</span>
            <span className="inline-flex items-center gap-2 text-[15px] font-medium text-t-primary"><IntentTile intent={thread.intent} size={24} />{intentLabel(thread.intent)}</span>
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

export default function InboxPage() {
  const [threads,     setThreads]     = useState<Thread[]>([])
  const [loading,     setLoading]     = useState(true)
  const [filter,      setFilter]      = useState<Filter>('all')
  const [selected,    setSelected]    = useState<Set<string>>(new Set())
  const [openThread,  setOpenThread]  = useState<Thread | null>(null)

  function load() {
    setLoading(true)
    api.inbox()
      .then(t => {
        setThreads(t); setLoading(false)
        // Search (⌘K) links here as /inbox?open=<id> to open that thread.
        const want = takeParam('open')
        if (want) setOpenThread(prev => prev ?? t.find(x => x.id === want) ?? null)
      })
      .catch(() => setLoading(false))
  }
  useEffect(load, [])

  const visible = threads.filter(t => {
    if (filter === 'all') return true
    if (filter === 'load_offer') return t.intent === 'load_offer'
    return t.status === filter
  })

  const counts = {
    all:               threads.length,
    awaiting_approval: threads.filter(t => t.status === 'awaiting_approval').length,
    auto_replied:      threads.filter(t => t.status === 'auto_replied').length,
    load_offer:        threads.filter(t => t.intent === 'load_offer').length,
  }

  const FILTERS: { key: Filter; label: string }[] = [
    { key: 'all',               label: t('All') },
    { key: 'awaiting_approval', label: t('Needs review') },
    { key: 'auto_replied',      label: t('Handled by AI') },
    { key: 'load_offer',        label: t('Load offers') },
  ]

  function toggleSelect(id: string) {
    setSelected(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  }

  return (
    <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1400px]">
      <PageHeader
        eyebrow={loading ? t('Inbox') : t('Inbox · {n} need review', { n: counts.awaiting_approval })}
        title={t('Inbox')}
        subtitle={t('Every broker email the assistant has read, and what it did with each one.')}
        right={
          <button onClick={load} disabled={loading} className={btn.secondary}>
            <RefreshCw size={14} className={cn(loading && 'animate-spin')} />
            {t('Refresh')}
          </button>
        }
      />

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-card/70 p-1" role="tablist" aria-label={t('Filter threads')}>
          {FILTERS.map(f => {
            const active = filter === f.key
            return (
              <button
                key={f.key}
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(f.key)}
                className={cn(
                  'h-8 px-3 rounded-md text-[14.5px] font-medium transition-colors',
                  active ? 'bg-raised text-accent' : 'text-t-subtle hover:text-t-primary',
                )}
              >
                {f.label}
                <span className={cn('ml-1.5 tabular-nums', active ? 'text-accent/80' : 'text-t-subtle')}>{counts[f.key]}</span>
              </button>
            )
          })}
        </div>
        {selected.size > 0 && (
          <div className="flex items-center gap-3 text-[14.5px] text-t-subtle">
            <span>{t('{n} selected', { n: selected.size })}</span>
            <button onClick={() => setSelected(new Set())} className="text-accent hover:underline">{t('Clear')}</button>
          </div>
        )}
      </div>

      {/* List */}
      {loading ? (
        <Panel>
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 px-4 py-3.5">
              <div className="w-8 h-8 rounded-full skeleton" />
              <div className="flex-1 space-y-2">
                <div className="h-3.5 w-1/2 skeleton rounded" />
                <div className="h-3 w-1/3 skeleton rounded" />
              </div>
            </div>
          ))}
        </Panel>
      ) : visible.length === 0 ? (
        <div className="rounded-xl border border-border bg-card/70 px-6 py-14 text-center">
          <p className="font-display text-[27px] text-t-primary">{t('Nothing here')}</p>
          <p className="text-[15.5px] text-t-subtle mt-2">{t('No threads match this view. Try another filter or refresh.')}</p>
        </div>
      ) : (
        <Panel>
          {visible.map(th => {
            const isSelected = selected.has(th.id)
            const needsReview = th.status === 'awaiting_approval'
            const conf = confidenceText(th.confidence)
            return (
              <div
                key={th.id}
                role="button"
                tabIndex={0}
                onClick={() => setOpenThread(th)}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpenThread(th) } }}
                className={cn(
                  'group relative flex items-center gap-3 px-4 py-3 cursor-pointer transition-colors hover:bg-raised/70 focus:outline-none focus-visible:bg-raised',
                  isSelected && 'bg-raised',
                )}
              >
                {/* Checkbox */}
                <div className="flex items-center" onClick={e => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleSelect(th.id)}
                    aria-label={th.subject ? t('Select {subject}', { subject: th.subject }) : t('Select thread')}
                    className="appearance-none w-4 h-4 rounded-[4px] border border-border bg-transparent cursor-pointer transition-colors checked:bg-accent checked:border-accent hover:border-t-subtle focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                  />
                </div>

                <IntentTile intent={th.intent} />

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-3">
                    <span className={cn('min-w-0 flex-1 truncate text-[15.5px]', needsReview ? 'font-semibold text-t-primary' : 'font-medium text-t-primary')}>
                      {th.subject || t('(no subject)')}
                    </span>
                    <span className="shrink-0 text-[13.5px] text-t-subtle tabular-nums">{fmtTime(th.created_at)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-3 mt-0.5">
                    <span className="min-w-0 flex-1 truncate text-[14px] text-t-subtle">
                      <span className="capitalize">{brokerName(th.broker_email)}</span>
                      <span className="mx-1.5 opacity-60">·</span>
                      <span className="font-medium" style={{ color: intentStyle(th.intent).color }}>{intentLabel(th.intent)}</span>
                      {conf && (
                        <>
                          <span className="mx-1.5 opacity-60">·</span>
                          <span style={{ color: conf.color }}>{conf.text}</span>
                        </>
                      )}
                    </span>
                    <span className="shrink-0"><ThreadStatus status={th.status} /></span>
                  </div>
                </div>

                {/* Hover actions */}
                <div className="absolute right-3 top-1/2 -translate-y-1/2 hidden group-hover:flex group-focus-within:flex items-center gap-0.5 bg-card border border-border rounded-lg px-1 py-0.5 shadow-lg">
                  {needsReview && (
                    <Link href="/approvals" onClick={e => e.stopPropagation()}
                      className="p-1.5 rounded-md text-accent hover:bg-raised transition-colors" title={t('Review')}>
                      <CheckSquare size={14} />
                    </Link>
                  )}
                  <button className="p-1.5 rounded-md text-t-subtle hover:text-t-primary hover:bg-raised transition-colors" title={t('Reply')}>
                    <CornerUpRight size={14} />
                  </button>
                  <button className="p-1.5 rounded-md text-t-subtle hover:text-t-primary hover:bg-raised transition-colors" title={t('Archive')}>
                    <Archive size={14} />
                  </button>
                </div>
              </div>
            )
          })}
        </Panel>
      )}

      {/* Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 mt-3 text-[14px] text-t-subtle">
        <span>{visible.length === 1 ? t('1 thread') : t('{n} threads', { n: visible.length })}</span>
        <span>{t('The assistant classified {n} emails and auto-replied to {m}.', { n: threads.length, m: counts.auto_replied })}</span>
      </div>

      {/* Thread detail slide-out */}
      {openThread && (
        <ThreadSlideOut thread={openThread} onClose={() => setOpenThread(null)} />
      )}
    </div>
  )
}
