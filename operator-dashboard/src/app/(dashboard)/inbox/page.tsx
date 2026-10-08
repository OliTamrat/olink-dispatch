'use client'

import { tone, alpha } from '@/lib/palette'
import { useEffect, useState } from 'react'
import { Bot, RefreshCw, CheckSquare, Archive, CornerUpRight, Inbox, ArrowLeft, Mail } from 'lucide-react'
import { api, type Thread, type ThreadDetail } from '@/lib/api'
import SlideOut from '@/components/SlideOut'
import { cn, fmtTime, brokerInitials, brokerName } from '@/lib/utils'

const INTENT_META: Record<string, { label: string; color: string }> = {
  load_offer:        { label: 'Load Offer',    color: tone.info },
  info_request:      { label: 'Info Request',  color: tone.accent },
  check_call:        { label: 'Check Call',    color: tone.accent },
  document_request:  { label: 'Doc Request',   color: tone.warning },
  rate_confirmation: { label: 'Rate Confirm',  color: tone.success },
  other:             { label: 'Other',         color: tone.muted },
}

const STATUS_META: Record<string, { label: string; color: string }> = {
  auto_replied:      { label: 'Auto-Replied',     color: tone.accent },
  awaiting_approval: { label: 'Needs Review',     color: tone.error },
  classifying:       { label: 'Classifying…',     color: tone.warning },
  escalated:         { label: 'Escalated',        color: tone.warning },
  rejected:          { label: 'Rejected',         color: tone.faint },
}

function StatusBadge({ status }: { status: string }) {
  const m = STATUS_META[status] ?? { label: status, color: tone.faint }
  const isAI = status === 'auto_replied'
  return (
    <span
      className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full border"
      style={{ color: m.color, borderColor: `${alpha(m.color, 0.25)}`, background: `${alpha(m.color, 0.06)}` }}
    >
      {isAI && <Bot size={9} />}
      {m.label}
    </span>
  )
}

function IntentChip({ intent }: { intent: string | null }) {
  const m = INTENT_META[intent ?? ''] ?? INTENT_META.other
  return (
    <span
      className="inline-flex text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded shrink-0"
      style={{ color: m.color, background: `${alpha(m.color, 0.09)}` }}
    >
      {m.label}
    </span>
  )
}

function ConfidenceBar({ value }: { value: number | null }) {
  if (value === null) return null
  const pct = Math.round(value * 100)
  const color = pct >= 80 ? tone.success : pct >= 60 ? tone.warning : tone.error
  return (
    <div className="flex items-center gap-1.5 shrink-0">
      <div className="w-12 h-1 bg-raised rounded-full overflow-hidden">
        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: color }} />
      </div>
      <span className="text-[10px] font-mono" style={{ color }}>{pct}%</span>
    </div>
  )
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

  const inbound = detail?.messages.filter(m => m.direction === 'inbound') ?? []
  const outbound = detail?.messages.filter(m => m.direction === 'outbound') ?? []

  return (
    <SlideOut open onClose={onClose} title={thread.subject || '(no subject)'} subtitle={thread.broker_email ?? ''}>
      <div className="p-5 space-y-5">
        {loading ? (
          <div className="space-y-3">{Array.from({length:4}).map((_,i)=><div key={i} className="h-10 skeleton rounded"/>)}</div>
        ) : (
          <>
            {/* Messages */}
            <div className="space-y-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-t-subtle flex items-center gap-1.5">
                <Mail size={10}/> Conversation ({detail?.messages.length ?? 0} messages)
              </p>
              {detail?.messages.length === 0 && (
                <p className="text-[12px] text-t-subtle italic px-2">No messages stored yet</p>
              )}
              {detail?.messages.map(msg => (
                <div key={msg.id} className={cn(
                  'rounded-lg p-3.5 border text-[12px] leading-relaxed',
                  msg.direction === 'inbound'
                    ? 'bg-raised border-border text-t-primary'
                    : 'bg-ai/5 border-ai/20 text-t-muted'
                )}>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[10px] font-bold uppercase tracking-wide" style={{color: msg.direction==='inbound'?tone.accent:tone.accent}}>
                      {msg.direction === 'inbound' ? `From: ${msg.from_addr ?? 'Broker'}` : 'AI Reply'}
                    </span>
                    <span className="text-[10px] font-mono text-t-subtle">{fmtTime(msg.sent_at)}</span>
                  </div>
                  <p className="whitespace-pre-wrap">{msg.body_text || '(empty)'}</p>
                </div>
              ))}
            </div>

            {/* Draft reply if pending approval */}
            {detail?.draft_reply && (
              <div className="bg-idle/5 border border-idle/30 rounded-lg p-4 space-y-2">
                <p className="text-[10px] font-bold uppercase tracking-wider text-idle">Pending Draft Reply</p>
                {detail.action_summary && <p className="text-[11px] text-t-subtle">{detail.action_summary}</p>}
                <p className="text-[12px] text-t-muted whitespace-pre-wrap border-t border-idle/20 pt-2 mt-2">{detail.draft_reply}</p>
                <a href="/approvals" className="inline-flex items-center gap-1.5 mt-2 text-[11px] font-semibold text-idle hover:opacity-80">
                  Review in Approvals →
                </a>
              </div>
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
      .then(t => { setThreads(t); setLoading(false) })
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
    { key: 'all',               label: 'All' },
    { key: 'awaiting_approval', label: 'Needs Review' },
    { key: 'auto_replied',      label: 'AI Handled' },
    { key: 'load_offer',        label: 'Load Offers' },
  ]

  function toggleSelect(id: string) {
    setSelected(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  }

  return (
    <div className="flex flex-col h-[calc(100vh-48px)]">
      {/* Toolbar */}
      <div className="flex items-center justify-between px-6 py-3 border-b border-border bg-surface shrink-0">
        <div className="flex items-center gap-1">
          {FILTERS.map(f => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={cn(
                'px-3 py-1.5 rounded text-[12px] font-medium transition-all',
                filter === f.key
                  ? 'bg-raised text-t-primary'
                  : 'text-t-muted hover:text-t-primary hover:bg-raised'
              )}
            >
              {f.label}
              <span className={cn('ml-1.5 text-[10px] font-mono', filter === f.key ? 'text-cyan' : 'text-t-subtle')}>
                {counts[f.key]}
              </span>
            </button>
          ))}
        </div>
        <button
          onClick={load}
          disabled={loading}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded text-[12px] text-t-muted hover:text-t-primary hover:bg-raised transition-all"
        >
          <RefreshCw size={12} className={cn(loading && 'animate-spin')} />
          Refresh
        </button>
      </div>

      {/* Table header */}
      <div className="grid grid-cols-[40px_1fr_2fr_130px_100px_80px] gap-3 px-6 py-2 border-b border-border bg-surface shrink-0">
        {['', 'Sender', 'Subject / Intent', 'Status', 'AI Confidence', 'Time'].map(h => (
          <div key={h} className="text-[10px] font-bold uppercase tracking-wider text-t-subtle">{h}</div>
        ))}
      </div>

      {/* Rows */}
      <div className="flex-1 overflow-y-auto">
        {loading ? (
          <div className="p-6 space-y-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-10 skeleton rounded" />
            ))}
          </div>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-64 gap-3 text-t-subtle">
            <Inbox size={32} className="opacity-30" />
            <p className="text-sm">No threads in this view</p>
          </div>
        ) : visible.map(t => {
          const isSelected = selected.has(t.id)
          const needsReview = t.status === 'awaiting_approval'
          return (
            <div
              key={t.id}
              className={cn(
                'data-row grid grid-cols-[40px_1fr_2fr_130px_100px_80px] gap-3 px-6 h-11 items-center border-b border-border/50 cursor-pointer transition-colors relative',
                isSelected && 'bg-raised',
                needsReview && !isSelected && 'bg-critical/[0.03]'
              )}
              onClick={() => setOpenThread(t)}
            >
              {/* Checkbox */}
              <div className="flex items-center justify-center" onClick={e => e.stopPropagation()}>
                <input
                  type="checkbox"
                  checked={isSelected}
                  onChange={() => toggleSelect(t.id)}
                  className="rounded border-border bg-transparent accent-cyan w-3.5 h-3.5"
                />
              </div>

              {/* Sender */}
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-6 h-6 rounded bg-cyan/10 border border-cyan/20 flex items-center justify-center text-[9px] font-bold text-cyan shrink-0">
                  {brokerInitials(t.broker_email)}
                </div>
                <span className={cn('text-[13px] truncate', needsReview ? 'font-semibold text-t-primary' : 'text-t-muted')}>
                  {brokerName(t.broker_email)}
                </span>
              </div>

              {/* Subject + intent */}
              <div className="flex items-center gap-2 overflow-hidden">
                <IntentChip intent={t.intent} />
                <span className={cn('text-[13px] truncate', needsReview ? 'text-t-primary' : 'text-t-muted')}>
                  {t.subject || '(no subject)'}
                </span>
              </div>

              {/* Status */}
              <div><StatusBadge status={t.status} /></div>

              {/* Confidence */}
              <ConfidenceBar value={t.confidence} />

              {/* Time */}
              <div className="text-[11px] font-mono text-t-subtle text-right">{fmtTime(t.created_at)}</div>

              {/* Hover actions */}
              <div className="row-actions absolute right-4 top-1/2 -translate-y-1/2 flex items-center gap-0.5 bg-card border border-border rounded-md px-1 shadow-lg">
                {needsReview && (
                  <a href="/approvals" onClick={e => e.stopPropagation()}
                    className="p-1.5 rounded text-available hover:bg-raised transition-colors" title="Review">
                    <CheckSquare size={13} />
                  </a>
                )}
                <button className="p-1.5 rounded text-t-subtle hover:text-t-primary hover:bg-raised transition-colors" title="Reply">
                  <CornerUpRight size={13} />
                </button>
                <button className="p-1.5 rounded text-t-subtle hover:text-t-primary hover:bg-raised transition-colors" title="Archive">
                  <Archive size={13} />
                </button>
              </div>
            </div>
          )
        })}
      </div>

      {/* Footer */}
      <div className="px-6 py-2 border-t border-border bg-surface flex items-center justify-between shrink-0">
        <p className="text-[11px] text-t-subtle">
          {visible.length} threads
        </p>
        <div className="flex items-center gap-1.5 text-[11px] text-t-subtle">
          <Bot size={11} className="text-ai" />
          AI classified {threads.length} emails · {counts.auto_replied} auto-replied
        </div>
      </div>

      {/* Thread detail slide-out */}
      {openThread && (
        <ThreadSlideOut thread={openThread} onClose={() => setOpenThread(null)} />
      )}
    </div>
  )
}
