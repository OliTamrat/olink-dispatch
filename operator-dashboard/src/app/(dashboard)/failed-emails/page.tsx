'use client'

import { tone, alpha } from '@/lib/palette'
import { useEffect, useState } from 'react'
import { AlertCircle, CheckCircle, Mail, RotateCcw, Eye, EyeOff } from 'lucide-react'
import { api, type FailedEmail } from '@/lib/api'
import { cn } from '@/lib/utils'

function fmtDate(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) +
    ' ' + d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
}

const ERROR_COLORS: Record<string, string> = {
  parse_error: tone.error,
  timeout: tone.warning,
  api_error: tone.accent,
  auth_error: tone.error,
  rate_limit: tone.warning,
  unknown: tone.muted,
}

export default function FailedEmailsPage() {
  const [emails, setEmails]         = useState<FailedEmail[]>([])
  const [total, setTotal]           = useState(0)
  const [loading, setLoading]       = useState(true)
  const [showResolved, setShowResolved] = useState(false)
  const [resolving, setResolving]   = useState<number | null>(null)

  async function fetchEmails() {
    setLoading(true)
    try {
      const res = await api.failedEmails.list(showResolved ? undefined : false)
      setEmails(res.items)
      setTotal(res.total)
    } catch {
      setEmails([])
      setTotal(0)
    }
    setLoading(false)
  }

  useEffect(() => { fetchEmails() }, [showResolved])

  async function handleResolve(id: number) {
    setResolving(id)
    try {
      await api.failedEmails.resolve(id)
      await fetchEmails()
    } catch { /* ignore */ }
    setResolving(null)
  }

  const unresolved = emails.filter(e => !e.resolved).length
  const resolved   = emails.filter(e => e.resolved).length

  return (
    <div className="h-[calc(100vh-48px)] overflow-y-auto">
      <div className="p-6 space-y-5 max-w-screen-xl">

        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-display text-[30px] leading-[1.1] text-t-primary">Failed Emails</h1>
            <p className="text-[13px] text-t-subtle mt-0.5">
              Emails that failed to process through the AI pipeline
            </p>
          </div>

          <button
            onClick={() => setShowResolved(!showResolved)}
            className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-raised text-t-primary hover:bg-card transition-colors"
          >
            {showResolved ? <EyeOff size={14} /> : <Eye size={14} />}
            {showResolved ? 'Hide Resolved' : 'Show Resolved'}
          </button>
        </div>

        {/* Summary cards */}
        <div className="grid grid-cols-3 gap-4">
          <div className="bg-card border border-border rounded-lg px-5 py-4">
            <p className="text-[10px] font-bold uppercase tracking-widest text-t-subtle mb-1">Total Failures</p>
            <p className="text-2xl font-bold font-mono text-t-primary">{total}</p>
          </div>
          <div className="bg-card border border-border rounded-lg px-5 py-4">
            <p className="text-[10px] font-bold uppercase tracking-widest text-t-subtle mb-1">Unresolved</p>
            <p className="text-2xl font-bold font-mono text-critical">{unresolved}</p>
          </div>
          <div className="bg-card border border-border rounded-lg px-5 py-4">
            <p className="text-[10px] font-bold uppercase tracking-widest text-t-subtle mb-1">Resolved</p>
            <p className="text-2xl font-bold font-mono text-available">{resolved}</p>
          </div>
        </div>

        {/* Emails list */}
        <div className="bg-card border border-border rounded-lg overflow-hidden">
          <div className="flex items-center gap-2 px-5 py-4 border-b border-border">
            <AlertCircle size={15} className="text-critical" />
            <h2 className="text-[13px] font-semibold text-t-primary">
              {showResolved ? 'All Failed Emails' : 'Unresolved Failures'}
            </h2>
            <span className="ml-auto text-[11px] text-t-subtle font-mono">
              {emails.length} item{emails.length !== 1 ? 's' : ''}
            </span>
          </div>

          {loading ? (
            <div className="p-5 space-y-3">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-16 bg-raised rounded animate-pulse" />
              ))}
            </div>
          ) : emails.length === 0 ? (
            <div className="p-8 text-center">
              <CheckCircle size={28} className="mx-auto text-available mb-3" />
              <p className="text-[14px] font-semibold text-t-primary">No failed emails</p>
              <p className="text-[12px] text-t-subtle mt-1">
                {showResolved ? 'No failures recorded.' : 'All failures have been resolved.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-border/40">
              {emails.map(email => {
                const errColor = ERROR_COLORS[email.error_type ?? ''] ?? tone.muted
                const isResolving = resolving === email.id
                return (
                  <div
                    key={email.id}
                    className={cn(
                      'px-5 py-4 hover:bg-raised/30 transition-colors',
                      email.resolved && 'opacity-60'
                    )}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex-1 min-w-0">
                        {/* Subject + From */}
                        <div className="flex items-center gap-2 mb-1.5">
                          <Mail size={13} className="text-t-subtle shrink-0" />
                          <p className="text-[13px] font-medium text-t-primary truncate">
                            {email.subject ?? 'No subject'}
                          </p>
                          {email.resolved && (
                            <span className="text-[9px] font-bold bg-available/10 text-available px-1.5 py-0.5 rounded-full shrink-0">
                              RESOLVED
                            </span>
                          )}
                        </div>

                        <p className="text-[11px] text-t-subtle mb-2">
                          From: <span className="font-mono text-t-muted">{email.from_email ?? 'Unknown'}</span>
                        </p>

                        {/* Error info */}
                        <div className="flex items-center gap-3 mb-2">
                          {email.error_type && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                              style={{ color: errColor, background: `${alpha(errColor, 0.09)}` }}>
                              {email.error_type.replace('_', ' ')}
                            </span>
                          )}
                          <span className="text-[11px] text-t-subtle flex items-center gap-1">
                            <RotateCcw size={10} />
                            {email.attempts} attempt{email.attempts !== 1 ? 's' : ''}
                          </span>
                          <span className="text-[11px] font-mono text-t-subtle">
                            {fmtDate(email.created_at)}
                          </span>
                        </div>

                        {/* Error message */}
                        {email.error_message && (
                          <div className="bg-raised border border-border/60 rounded-lg px-3 py-2">
                            <p className="text-[11px] font-mono text-critical/80 break-all">
                              {email.error_message}
                            </p>
                          </div>
                        )}

                        {email.resolved_at && (
                          <p className="text-[10px] text-t-subtle mt-2">
                            Resolved: {fmtDate(email.resolved_at)}
                          </p>
                        )}
                      </div>

                      {/* Resolve button */}
                      {!email.resolved && (
                        <button
                          onClick={() => handleResolve(email.id)}
                          disabled={isResolving}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium bg-available/10 text-available hover:bg-available/20 transition-colors shrink-0"
                        >
                          <CheckCircle size={12} />
                          {isResolving ? 'Resolving...' : 'Resolve'}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

      </div>
    </div>
  )
}
