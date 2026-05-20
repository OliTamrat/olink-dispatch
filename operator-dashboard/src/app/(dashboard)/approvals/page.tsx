'use client'

import { useEffect, useState } from 'react'
import { Bot, Check, X, Edit3, ChevronRight, ChevronLeft, Inbox } from 'lucide-react'
import { api, type Approval } from '@/lib/api'
import { fmtTime } from '@/lib/utils'

function Empty() {
  return (
    <div className="flex flex-col items-center justify-center h-full gap-4 text-t-subtle">
      <div className="w-16 h-16 rounded-full bg-raised border border-border flex items-center justify-center">
        <Inbox size={28} className="opacity-30" />
      </div>
      <div className="text-center">
        <p className="text-sm font-medium text-t-muted">Queue cleared</p>
        <p className="text-[12px] mt-1">All approvals have been processed</p>
      </div>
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

  useEffect(() => {
    api.approvals().then(q => { setQueue(q); setLoading(false) }).catch(() => setLoading(false))
  }, [])

  const item = queue[idx]

  useEffect(() => {
    if (item) { setDraft(item.draft_reply ?? ''); setEditing(false) }
  }, [item])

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
        showToast('Reply sent successfully', true)
      } else {
        await api.reject(item.id)
        showToast('Thread rejected', false)
      }
      setIdx(i => i + 1)
    } catch (e) {
      showToast(String(e), false)
    } finally {
      setActing(false)
    }
  }

  const ctx = item?.context ?? {}

  return (
    <div className="flex h-[calc(100vh-48px)]">
      {/* Left — queue list */}
      <div className="w-72 border-r border-border bg-surface flex flex-col shrink-0">
        <div className="px-4 py-3 border-b border-border">
          <h2 className="text-[13px] font-semibold text-t-primary flex items-center gap-2">
            <Bot size={13} className="text-ai" />
            Approval Queue
          </h2>
          <p className="text-[11px] text-t-subtle mt-0.5">
            {queue.length - idx > 0 ? `${queue.length - idx} pending` : 'All clear'}
          </p>
        </div>
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="p-4 space-y-2">
              {[1,2,3].map(i => <div key={i} className="h-14 skeleton rounded" />)}
            </div>
          ) : queue.map((q, i) => (
            <button
              key={q.id}
              onClick={() => setIdx(i)}
              className={`w-full text-left px-4 py-3 border-b border-border/50 transition-colors hover:bg-raised ${i === idx ? 'bg-raised border-l-2 border-l-cyan' : ''} ${i < idx ? 'opacity-40' : ''}`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-mono text-cyan">{q.id.slice(0,8).toUpperCase()}</span>
                <span className="text-[10px] text-t-subtle">{fmtTime(q.created_at)}</span>
              </div>
              <p className="text-[12px] font-medium text-t-primary truncate">{q.subject ?? '(no subject)'}</p>
              <p className="text-[11px] text-t-subtle truncate">{q.broker_email ?? 'Unknown'}</p>
              {i < idx && (
                <span className="text-[9px] font-bold text-available uppercase mt-1 block">Done</span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Right — active card */}
      <div className="flex-1 flex flex-col min-w-0">
        {loading ? (
          <div className="flex-1 p-8 space-y-4">
            {[1,2,3].map(i => <div key={i} className="h-20 skeleton rounded" />)}
          </div>
        ) : !item ? (
          <Empty />
        ) : (
          <>
            {/* Card header */}
            <div className="px-8 py-5 border-b border-border">
              <div className="flex items-start justify-between">
                <div>
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-[11px] font-mono text-cyan bg-cyan/10 px-2 py-0.5 rounded">
                      {item.id.slice(0,8).toUpperCase()}
                    </span>
                    <span className="text-[10px] font-bold uppercase text-idle border border-idle/30 bg-idle/10 px-2 py-0.5 rounded-full">
                      Awaiting Review
                    </span>
                    <span className="text-[10px] font-bold uppercase text-ai border border-ai/30 bg-ai/10 px-2 py-0.5 rounded-full flex items-center gap-1">
                      <Bot size={9} /> AI Draft
                    </span>
                  </div>
                  <h2 className="text-xl font-semibold text-t-primary">{item.subject ?? '(no subject)'}</h2>
                  <p className="text-[13px] text-t-subtle mt-1">From: {item.broker_email ?? 'Unknown broker'}</p>
                </div>
                {/* Navigation */}
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setIdx(i => Math.max(0, i - 1))}
                    disabled={idx === 0}
                    className="p-1.5 rounded border border-border text-t-muted hover:text-t-primary hover:bg-raised disabled:opacity-30 transition-all"
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <span className="text-[11px] text-t-subtle px-2">{idx + 1} / {queue.length}</span>
                  <button
                    onClick={() => setIdx(i => Math.min(queue.length - 1, i + 1))}
                    disabled={idx >= queue.length - 1}
                    className="p-1.5 rounded border border-border text-t-muted hover:text-t-primary hover:bg-raised disabled:opacity-30 transition-all"
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-8 space-y-6">
              {/* Intent + context */}
              <div className="grid grid-cols-3 gap-3">
                {[
                  { label: 'Intent',     value: (ctx.intent ?? item.intent ?? 'load offer').replace(/_/g,' ') },
                  { label: 'Action',     value: item.action_summary?.split('—')[0] ?? 'Review required' },
                  { label: 'Received',   value: fmtTime(item.created_at) },
                ].map(c => (
                  <div key={c.label} className="bg-card border border-border rounded-md px-4 py-3">
                    <p className="text-[10px] font-bold uppercase text-t-subtle tracking-wider mb-1">{c.label}</p>
                    <p className="text-[13px] font-medium text-t-primary capitalize">{c.value}</p>
                  </div>
                ))}
              </div>

              {/* Email preview */}
              <div>
                <p className="text-[11px] font-bold uppercase text-t-subtle tracking-wider mb-2">Email Preview</p>
                <div className="bg-card border border-border rounded-md p-4 text-[13px] text-t-muted leading-relaxed whitespace-pre-wrap font-mono">
                  {ctx.body_preview ?? '(no preview available)'}
                </div>
              </div>

              {/* Draft reply */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <p className="text-[11px] font-bold uppercase text-t-subtle tracking-wider flex items-center gap-1.5">
                    <Bot size={11} className="text-ai" /> AI Draft Reply
                  </p>
                  <button
                    onClick={() => setEditing(e => !e)}
                    className="flex items-center gap-1 text-[11px] text-t-subtle hover:text-t-primary transition-colors"
                  >
                    <Edit3 size={11} />
                    {editing ? 'Preview' : 'Edit'}
                  </button>
                </div>
                {editing ? (
                  <textarea
                    value={draft}
                    onChange={e => setDraft(e.target.value)}
                    rows={8}
                    className="w-full bg-card border border-cyan/40 rounded-md p-4 text-[13px] text-t-primary leading-relaxed resize-none outline-none font-mono focus:border-cyan transition-colors"
                  />
                ) : (
                  <div className="bg-card border border-border rounded-md p-4 text-[13px] text-t-muted leading-relaxed whitespace-pre-wrap font-mono">
                    {draft || '(no draft)'}
                  </div>
                )}
                {editing && (
                  <p className="text-[11px] text-ai mt-1.5 flex items-center gap-1">
                    <Bot size={10} /> Editing AI draft — your changes will be sent
                  </p>
                )}
              </div>
            </div>

            {/* Actions */}
            <div className="px-8 py-4 border-t border-border bg-surface flex items-center justify-between shrink-0">
              <p className="text-[11px] text-t-subtle">
                {queue.length - idx - 1} remaining in queue
              </p>
              <div className="flex items-center gap-3">
                <button
                  onClick={() => act('reject')}
                  disabled={acting}
                  className="flex items-center gap-2 px-4 py-2 rounded border border-border text-t-muted hover:border-critical hover:text-critical transition-all text-[13px] font-medium disabled:opacity-50"
                >
                  <X size={14} /> Reject
                </button>
                <button
                  onClick={() => act('approve')}
                  disabled={acting}
                  className="flex items-center gap-2 px-5 py-2 rounded bg-cyan text-black font-semibold hover:bg-cyan-dim transition-all text-[13px] disabled:opacity-50"
                >
                  <Check size={14} />
                  {editing ? 'Send Edited Reply' : 'Approve & Send'}
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Toast */}
      {toast && (
        <div className={`fixed bottom-6 right-6 flex items-center gap-2 px-4 py-3 rounded-md border text-[13px] font-medium shadow-xl animate-fade-in
          ${toast.ok ? 'bg-available/10 border-available/30 text-available' : 'bg-critical/10 border-critical/30 text-critical'}`}>
          {toast.ok ? <Check size={14} /> : <X size={14} />}
          {toast.msg}
        </div>
      )}
    </div>
  )
}
