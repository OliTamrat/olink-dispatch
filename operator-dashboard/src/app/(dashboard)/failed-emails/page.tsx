'use client'

import { tone } from '@/lib/palette'
import { useEffect, useState } from 'react'
import { api, type FailedEmail } from '@/lib/api'
import { cn } from '@/lib/utils'
import { PageHeader, SectionLabel, Panel, StatRow, StatusDot, btn } from '@/components/ui'

function fmtDate(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) +
    ' ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
}

const ERROR_COLORS: Record<string, string> = {
  parse_error: tone.error,
  timeout: tone.warning,
  api_error: tone.warning,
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
      setEmails(res.items ?? [])
      setTotal(res.pagination?.total ?? 0)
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
    <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1400px]">
      <PageHeader
        eyebrow="Email pipeline"
        title="Failed emails"
        subtitle="Broker emails the AI pipeline could not process. Check each one, then mark it resolved."
        right={
          <div className="inline-flex p-[3px] rounded-[10px] border border-border bg-surface" role="group" aria-label="Which emails to show">
            {[{ v: false, l: 'Unresolved' }, { v: true, l: 'All' }].map(o => (
              <button key={o.l} type="button" onClick={() => setShowResolved(o.v)} aria-pressed={showResolved === o.v}
                className={cn(
                  'px-3.5 py-1.5 rounded-[7px] text-[14.5px] transition-colors',
                  showResolved === o.v ? 'bg-raised text-t-primary' : 'text-t-subtle hover:text-t-primary',
                )}>
                {o.l}
              </button>
            ))}
          </div>
        }
      />

      <StatRow items={[
        { value: total, label: 'failures' },
        { value: unresolved, label: 'unresolved', color: unresolved ? tone.error : undefined },
        { value: resolved, label: 'resolved', color: resolved ? tone.success : undefined },
      ]} />

      <SectionLabel>
        {showResolved ? 'All failed emails' : 'Unresolved'} · {emails.length} item{emails.length !== 1 ? 's' : ''}
      </SectionLabel>

      {loading ? (
        <Panel>
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="px-4 py-4 space-y-2">
              <div className="skeleton h-3.5 w-2/5" />
              <div className="skeleton h-3 w-3/5" />
            </div>
          ))}
        </Panel>
      ) : emails.length === 0 ? (
        <Panel>
          <div className="px-5 py-10 text-center">
            <p className="font-display text-[27px] text-t-primary">No failed emails</p>
            <p className="text-[15px] text-t-subtle mt-1">
              {showResolved ? 'No failures recorded.' : 'All failures have been resolved.'}
            </p>
          </div>
        </Panel>
      ) : (
        <Panel>
          {emails.map(email => {
            const errColor = ERROR_COLORS[email.error_type ?? ''] ?? tone.muted
            const isResolving = resolving === email.id
            return (
              <div key={email.id} className="px-4 py-3.5 flex items-start gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-3">
                    <p className={cn('min-w-0 flex-1 truncate text-[15.5px] font-medium', email.resolved ? 'text-t-subtle' : 'text-t-primary')}>
                      {email.subject ?? 'No subject'}
                    </p>
                    <span className="shrink-0">
                      {email.resolved
                        ? <StatusDot color={tone.success} label="Resolved" />
                        : <StatusDot color={errColor} label={email.error_type ? email.error_type.replace(/_/g, ' ') : 'Failed'} />}
                    </span>
                  </div>
                  <p className="text-[14px] text-t-subtle mt-0.5 truncate">
                    From <span className="text-t-muted">{email.from_email ?? 'unknown sender'}</span>
                    {' · '}{email.attempts} attempt{email.attempts !== 1 ? 's' : ''}
                    {' · '}{fmtDate(email.created_at)}
                    {email.resolved && email.error_type && <> · {email.error_type.replace(/_/g, ' ')}</>}
                    {email.resolved_at && <> · resolved {fmtDate(email.resolved_at)}</>}
                  </p>
                  {email.error_message && (
                    <p className="mt-2 text-[13.5px] font-mono leading-relaxed text-t-muted bg-raised/60 border border-border rounded-lg px-3 py-2 break-all">
                      {email.error_message}
                    </p>
                  )}
                </div>

                {!email.resolved && (
                  <button
                    onClick={() => handleResolve(email.id)}
                    disabled={isResolving}
                    className={cn(btn.secondary, 'h-9 px-3.5 text-[14.5px] shrink-0')}
                  >
                    {isResolving ? 'Resolving…' : 'Mark resolved'}
                  </button>
                )}
              </div>
            )
          })}
        </Panel>
      )}
    </div>
  )
}
