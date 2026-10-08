'use client'

import { tone, alpha } from '@/lib/palette'
import { useEffect, useState, useCallback } from 'react'
import { ClipboardList, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Filter, Clock, DollarSign, Shield } from 'lucide-react'
import { api, type AgentAction } from '@/lib/api'
import { cn } from '@/lib/utils'

function fmtDate(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) +
    ' ' + d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

const INTENT_OPTIONS = ['', 'load_offer', 'info_request', 'check_call', 'document_request', 'rate_confirm', 'other']
const ACTION_OPTIONS = ['', 'auto_reply', 'queue_approval', 'classify', 'draft_reply', 'counter_offer', 'reject']

const INTENT_COLORS: Record<string, string> = {
  load_offer: tone.info,
  info_request: tone.accent,
  check_call: tone.accent,
  document_request: tone.warning,
  rate_confirm: tone.success,
  other: tone.muted,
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
      setItems(res.items)
      setTotal(res.total)
      setTotalPages(res.total_pages)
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

  return (
    <div className="h-[calc(100vh-48px)] overflow-y-auto">
      <div className="p-6 space-y-5 max-w-screen-xl">

        {/* Header */}
        <div>
          <h1 className="font-display text-[30px] leading-[1.1] text-t-primary">Agent Audit Log</h1>
          <p className="text-[13px] text-t-subtle mt-0.5">
            Complete history of AI agent actions, decisions, and costs
          </p>
        </div>

        {/* Filters */}
        <div className="bg-card border border-border rounded-lg px-5 py-4">
          <div className="flex items-center gap-2 mb-3">
            <Filter size={13} className="text-t-subtle" />
            <span className="text-[12px] font-semibold text-t-primary">Filters</span>
          </div>
          <div className="flex items-end gap-3 flex-wrap">
            {/* Intent */}
            <div>
              <label className="text-[10px] font-bold uppercase tracking-widest text-t-subtle block mb-1">Intent</label>
              <div className="relative">
                <select
                  value={intent}
                  onChange={e => { setIntent(e.target.value); setPage(1) }}
                  className="bg-raised border border-border rounded-lg px-3 py-2 text-[12px] text-t-primary appearance-none pr-7 focus:outline-none focus:border-cyan/50 min-w-[140px]"
                >
                  <option value="">All intents</option>
                  {INTENT_OPTIONS.filter(Boolean).map(i => (
                    <option key={i} value={i}>{i.replace('_', ' ')}</option>
                  ))}
                </select>
                <ChevronDown size={12} className="absolute right-2 top-1/2 -translate-y-1/2 text-t-subtle pointer-events-none" />
              </div>
            </div>

            {/* Action */}
            <div>
              <label className="text-[10px] font-bold uppercase tracking-widest text-t-subtle block mb-1">Action</label>
              <div className="relative">
                <select
                  value={action}
                  onChange={e => { setAction(e.target.value); setPage(1) }}
                  className="bg-raised border border-border rounded-lg px-3 py-2 text-[12px] text-t-primary appearance-none pr-7 focus:outline-none focus:border-cyan/50 min-w-[140px]"
                >
                  <option value="">All actions</option>
                  {ACTION_OPTIONS.filter(Boolean).map(a => (
                    <option key={a} value={a}>{a.replace('_', ' ')}</option>
                  ))}
                </select>
                <ChevronDown size={12} className="absolute right-2 top-1/2 -translate-y-1/2 text-t-subtle pointer-events-none" />
              </div>
            </div>

            {/* Date range */}
            <div>
              <label className="text-[10px] font-bold uppercase tracking-widest text-t-subtle block mb-1">From</label>
              <input
                type="date"
                value={startDate}
                onChange={e => { setStartDate(e.target.value); setPage(1) }}
                className="bg-raised border border-border rounded-lg px-3 py-2 text-[12px] text-t-primary focus:outline-none focus:border-cyan/50"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-widest text-t-subtle block mb-1">To</label>
              <input
                type="date"
                value={endDate}
                onChange={e => { setEndDate(e.target.value); setPage(1) }}
                className="bg-raised border border-border rounded-lg px-3 py-2 text-[12px] text-t-primary focus:outline-none focus:border-cyan/50"
              />
            </div>

            {(intent || action || startDate || endDate) && (
              <button
                onClick={resetFilters}
                className="text-[11px] text-cyan hover:text-cyan/80 transition-colors py-2"
              >
                Clear filters
              </button>
            )}
          </div>
        </div>

        {/* Results count */}
        <div className="flex items-center justify-between">
          <p className="text-[12px] text-t-subtle">
            {loading ? 'Loading...' : `${total} action${total !== 1 ? 's' : ''} found`}
          </p>
          <p className="text-[12px] text-t-subtle font-mono">
            Page {page} of {totalPages}
          </p>
        </div>

        {/* Table */}
        <div className="bg-card border border-border rounded-lg overflow-hidden">
          {loading ? (
            <div className="p-5 space-y-3">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="h-8 bg-raised rounded animate-pulse" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="p-8 text-center">
              <ClipboardList size={24} className="mx-auto text-t-subtle mb-2" />
              <p className="text-[13px] text-t-subtle">No audit entries found</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-border">
                    <th className="text-left text-[10px] font-bold uppercase tracking-widest text-t-subtle px-4 py-3 w-8" />
                    <th className="text-left text-[10px] font-bold uppercase tracking-widest text-t-subtle px-4 py-3">Timestamp</th>
                    <th className="text-left text-[10px] font-bold uppercase tracking-widest text-t-subtle px-4 py-3">Intent</th>
                    <th className="text-left text-[10px] font-bold uppercase tracking-widest text-t-subtle px-4 py-3">Action</th>
                    <th className="text-left text-[10px] font-bold uppercase tracking-widest text-t-subtle px-4 py-3">Confidence</th>
                    <th className="text-left text-[10px] font-bold uppercase tracking-widest text-t-subtle px-4 py-3">Latency</th>
                    <th className="text-left text-[10px] font-bold uppercase tracking-widest text-t-subtle px-4 py-3">Cost</th>
                    <th className="text-left text-[10px] font-bold uppercase tracking-widest text-t-subtle px-4 py-3">Trace ID</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map(item => {
                    const isExpanded = expanded === item.id
                    const intentColor = INTENT_COLORS[item.intent ?? ''] ?? tone.muted
                    return (
                      <>
                        <tr
                          key={item.id}
                          onClick={() => setExpanded(isExpanded ? null : item.id)}
                          className="border-b border-border/40 hover:bg-raised/50 cursor-pointer transition-colors"
                        >
                          <td className="px-4 py-3">
                            {isExpanded
                              ? <ChevronUp size={12} className="text-t-subtle" />
                              : <ChevronDown size={12} className="text-t-subtle" />
                            }
                          </td>
                          <td className="px-4 py-3">
                            <span className="text-[12px] font-mono text-t-muted">{fmtDate(item.created_at)}</span>
                          </td>
                          <td className="px-4 py-3">
                            {item.intent ? (
                              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full"
                                style={{ color: intentColor, background: `${alpha(intentColor, 0.09)}` }}>
                                {item.intent.replace('_', ' ')}
                              </span>
                            ) : (
                              <span className="text-[11px] text-t-subtle">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <span className="text-[12px] text-t-primary">{item.action?.replace('_', ' ') ?? '—'}</span>
                          </td>
                          <td className="px-4 py-3">
                            {item.confidence != null ? (
                              <span className={cn(
                                'text-[12px] font-mono font-bold',
                                item.confidence >= 0.8 ? 'text-available' : item.confidence >= 0.5 ? 'text-warning' : 'text-critical'
                              )}>
                                {Math.round(item.confidence * 100)}%
                              </span>
                            ) : (
                              <span className="text-[11px] text-t-subtle">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            {item.latency_ms != null ? (
                              <span className="text-[12px] font-mono text-t-muted flex items-center gap-1">
                                <Clock size={10} className="text-t-subtle" />
                                {item.latency_ms}ms
                              </span>
                            ) : (
                              <span className="text-[11px] text-t-subtle">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            {item.cost_usd != null ? (
                              <span className="text-[12px] font-mono text-t-muted flex items-center gap-1">
                                <DollarSign size={10} className="text-t-subtle" />
                                ${item.cost_usd.toFixed(4)}
                              </span>
                            ) : (
                              <span className="text-[11px] text-t-subtle">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <span className="text-[10px] font-mono text-t-subtle">{item.trace_id?.slice(0, 12) ?? '—'}</span>
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr key={`${item.id}-detail`} className="border-b border-border/40">
                            <td colSpan={8} className="px-8 py-4 bg-raised/30">
                              <div className="grid grid-cols-2 gap-6">
                                {/* Outbound Body */}
                                <div>
                                  <p className="text-[10px] font-bold uppercase tracking-widest text-t-subtle mb-2">Outbound Body</p>
                                  {item.outbound_body ? (
                                    <pre className="text-[11px] text-t-muted bg-raised border border-border rounded-lg p-3 whitespace-pre-wrap max-h-40 overflow-y-auto font-mono">
                                      {item.outbound_body}
                                    </pre>
                                  ) : (
                                    <p className="text-[11px] text-t-subtle italic">No outbound body</p>
                                  )}
                                </div>

                                {/* Fields Sent + Broker Status */}
                                <div className="space-y-4">
                                  <div>
                                    <p className="text-[10px] font-bold uppercase tracking-widest text-t-subtle mb-2">Fields Sent</p>
                                    {item.fields_sent && Object.keys(item.fields_sent).length > 0 ? (
                                      <div className="bg-raised border border-border rounded-lg p-3 space-y-1.5 max-h-28 overflow-y-auto">
                                        {Object.entries(item.fields_sent).map(([k, v]) => (
                                          <div key={k} className="flex items-center justify-between text-[11px]">
                                            <span className="text-t-subtle font-mono">{k}</span>
                                            <span className="text-t-muted font-mono truncate max-w-[180px]">{String(v)}</span>
                                          </div>
                                        ))}
                                      </div>
                                    ) : (
                                      <p className="text-[11px] text-t-subtle italic">No fields</p>
                                    )}
                                  </div>

                                  <div>
                                    <p className="text-[10px] font-bold uppercase tracking-widest text-t-subtle mb-2">Broker Verification</p>
                                    <span className="flex items-center gap-1.5">
                                      <Shield size={12} className={item.broker_verified ? 'text-available' : 'text-t-subtle'} />
                                      <span className={cn(
                                        'text-[12px] font-semibold',
                                        item.broker_verified ? 'text-available' : 'text-t-subtle'
                                      )}>
                                        {item.broker_verified == null ? 'Unknown' : item.broker_verified ? 'Verified' : 'Not Verified'}
                                      </span>
                                    </span>
                                  </div>

                                  {item.trace_id && (
                                    <div>
                                      <p className="text-[10px] font-bold uppercase tracking-widest text-t-subtle mb-1">Full Trace ID</p>
                                      <p className="text-[11px] font-mono text-t-muted break-all">{item.trace_id}</p>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-2">
            <button
              onClick={() => setPage(p => Math.max(1, p - 1))}
              disabled={page <= 1}
              className={cn(
                'flex items-center gap-1 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors',
                page > 1 ? 'bg-raised text-t-primary hover:bg-card' : 'text-t-subtle cursor-not-allowed'
              )}
            >
              <ChevronLeft size={12} /> Previous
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
                  className={cn(
                    'w-8 h-8 rounded-lg text-[12px] font-mono transition-colors',
                    p === page ? 'bg-cyan text-accent-ink font-bold' : 'text-t-muted hover:bg-raised'
                  )}
                >
                  {p}
                </button>
              )
            })}

            <button
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
              className={cn(
                'flex items-center gap-1 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors',
                page < totalPages ? 'bg-raised text-t-primary hover:bg-card' : 'text-t-subtle cursor-not-allowed'
              )}
            >
              Next <ChevronRight size={12} />
            </button>
          </div>
        )}

      </div>
    </div>
  )
}
