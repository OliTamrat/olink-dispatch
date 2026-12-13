'use client'

import { tone } from '@/lib/palette'
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { RefreshCw, Search, MailCheck, ArrowUpRight } from 'lucide-react'
import { api, type FailedEmail } from '@/lib/api'
import { cn } from '@/lib/utils'
import { PageHeader, StatRow, StatusDot, btn } from '@/components/ui'
import { ListCard, Toolbar, GroupHeader, EmptyState, ErrorBanner, SkeletonRows, dateWindowOptions, inWindow, matches } from '@/components/ListKit'
import { t, dateLocale } from '@/lib/i18n'

function fmtDate(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return d.toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric', year: 'numeric' }) +
    ' ' + d.toLocaleTimeString(dateLocale(), { hour: 'numeric', minute: '2-digit' })
}

function fmtClock(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleTimeString(dateLocale(), { hour: 'numeric', minute: '2-digit' })
}

function fmtDay(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' })
}

const ERROR_COLORS: Record<string, string> = {
  parse_error: tone.error,
  timeout: tone.warning,
  api_error: tone.warning,
  auth_error: tone.error,
  rate_limit: tone.warning,
  unknown: tone.muted,
}

/** Readable English names for the pipeline's error types; translated at render. */
const ERROR_LABEL: Record<string, string> = {
  parse_error: 'Parse error',
  timeout: 'Timeout',
  api_error: 'API error',
  auth_error: 'Auth error',
  rate_limit: 'Rate limit',
  unknown: 'Unknown',
}

const errorLabel = (e: string) => (ERROR_LABEL[e] ? t(ERROR_LABEL[e]) /* i18n-ok: error labels are in tools.json */ : e.replace(/_/g, ' '))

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

const STATE_KEYS = ['unresolved', 'resolved', 'all'] as const
type StateKey = typeof STATE_KEYS[number]
const STATE_LABEL: Record<StateKey, string> = { unresolved: 'Unresolved', resolved: 'Resolved', all: 'All' }

type SortKey = 'newest' | 'oldest' | 'attempts'

export default function FailedEmailsPage() {
  const [items, setItems]           = useState<FailedEmail[]>([])
  const [totals, setTotals]         = useState({ all: 0, unresolved: 0 })
  const [loading, setLoading]       = useState(true)
  const [failed, setFailed]         = useState(false)
  const [resolving, setResolving]   = useState<number | null>(null)
  const [resolveFailed, setResolveFailed] = useState(false)
  const [state, setState]           = useState<StateKey>('unresolved')
  const [reason, setReason]         = useState('')
  const [when, setWhen]             = useState('')
  const [sort, setSort]             = useState<SortKey>('newest')
  const [search, setSearch]         = useState('')

  /**
   * The list endpoint returns one page, newest first. Asking for the unresolved
   * ones and for everything side by side means every recent unresolved failure
   * is here even when many resolved ones are newer, and the header totals come
   * straight from the server's counts.
   */
  async function fetchEmails() {
    setLoading(true)
    setResolveFailed(false)
    try {
      const [open, every] = await Promise.all([api.failedEmails.list(false), api.failedEmails.list(undefined)])
      const byId = new Map<number, FailedEmail>()
      for (const e of [...(open.items ?? []), ...(every.items ?? [])]) byId.set(e.id, e)
      setItems(Array.from(byId.values()))
      setTotals({ all: every.pagination?.total ?? 0, unresolved: open.pagination?.total ?? 0 })
      setFailed(false)
    } catch {
      setFailed(true)
    }
    setLoading(false)
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchEmails() }, [])

  async function handleResolve(id: number) {
    setResolving(id)
    setResolveFailed(false)
    try {
      await api.failedEmails.resolve(id)
    } catch {
      setResolving(null)
      setResolveFailed(true)
      return
    }
    await fetchEmails()
    setResolving(null)
  }

  // Everything but the state chip, so the chips answer "how many of these are still open?".
  const narrowed = useMemo(() => items.filter(e =>
    (!reason || (e.error_type ?? 'unknown') === reason) &&
    inWindow(e.created_at, when) &&
    matches(search, e.subject, e.from_email, e.error_message, e.error_type && errorLabel(e.error_type)),
  ), [items, reason, when, search])

  const counts = useMemo(() => ({
    all: narrowed.length,
    unresolved: narrowed.filter(e => !e.resolved).length,
    resolved: narrowed.filter(e => e.resolved).length,
  }), [narrowed])

  const visible = useMemo(() => {
    const out = narrowed.filter(e => state === 'all' || (state === 'resolved' ? e.resolved : !e.resolved))
    const by: Record<SortKey, (a: FailedEmail, b: FailedEmail) => number> = {
      newest:   (a, b) => ts(b.created_at) - ts(a.created_at),
      oldest:   (a, b) => (ts(a.created_at) || Infinity) - (ts(b.created_at) || Infinity),
      attempts: (a, b) => b.attempts - a.attempts || ts(b.created_at) - ts(a.created_at),
    }
    return [...out].sort(by[sort])
  }, [narrowed, state, sort])

  const reasonOpts = useMemo(() => {
    const seen = Array.from(new Set(items.map(e => e.error_type ?? 'unknown')))
    return [{ value: '', label: t('Any reason') }, ...seen.map(v => ({ value: v, label: errorLabel(v) })).sort((a, b) => a.label.localeCompare(b.label))]
  }, [items])
  // Failures are in the past, so the "next 7 days" window has no meaning here.
  const whenOpts = dateWindowOptions().filter(o => o.value !== 'next7')

  function clearAll() {
    setState('all'); setReason(''); setWhen(''); setSearch('')
  }

  const resolvedTotal = Math.max(0, totals.all - totals.unresolved)
  const notLoaded = Math.max(0, totals.all - items.length)

  const byDate = sort !== 'attempts'
  const rows: ({ kind: 'group'; key: string; label: string; n: number } | { kind: 'email'; e: FailedEmail })[] = []
  if (byDate) {
    const groups = visible.map(e => dayGroup(e.created_at))
    const n: Record<string, number> = {}
    for (const g of groups) n[g.key] = (n[g.key] ?? 0) + 1
    let last = ''
    visible.forEach((e, i) => {
      const g = groups[i]
      if (g.key !== last) { rows.push({ kind: 'group', key: g.key, label: g.label, n: n[g.key] }); last = g.key }
      rows.push({ kind: 'email', e })
    })
  } else {
    for (const e of visible) rows.push({ kind: 'email', e })
  }

  return (
    <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1400px]">
      <PageHeader
        eyebrow={t('Email pipeline')}
        title={t('Failed emails')}
        subtitle={t('Broker emails the AI pipeline could not process. Check each one, then mark it resolved.')}
        right={
          <button onClick={fetchEmails} disabled={loading} className={btn.secondary}>
            <RefreshCw size={14} className={cn(loading && 'animate-spin')} /> {t('Refresh')}
          </button>
        }
      />

      <StatRow items={[
        { value: totals.all, label: t('failures') },
        { value: totals.unresolved, label: t('unresolved'), color: totals.unresolved ? tone.error : undefined },
        { value: resolvedTotal, label: t('resolved'), color: resolvedTotal ? tone.success : undefined },
      ]} />

      {failed && <div className="mt-6"><ErrorBanner title={t('Failed emails didn’t load')} body={t('The server didn’t answer. What you see may be out of date.')} onRetry={fetchEmails} /></div>}
      {resolveFailed && <div className="mt-6"><ErrorBanner title={t('That email wasn’t marked resolved')} body={t('The server didn’t accept the change. Try again in a moment.')} /></div>}

      <Toolbar
        className="mt-7 mb-3"
        chips={{
          items: STATE_KEYS.map(k => ({ key: k, label: t(STATE_LABEL[k]) /* i18n-ok */, count: counts[k] })),
          value: state, onChange: k => setState(k as StateKey), label: t('Which emails to show'),
        }}
        search={{ value: search, onChange: setSearch, placeholder: t('Search errors, subject, sender') }}
        filters={[
          { key: 'reason', label: t('Reason'), value: reason, onChange: setReason, options: reasonOpts },
          { key: 'when', label: t('Dates'), value: when, onChange: setWhen, options: whenOpts },
        ]}
        sort={{ value: sort, onChange: v => setSort(v as SortKey), options: [
          { value: 'newest', label: t('Newest first') },
          { value: 'oldest', label: t('Oldest first') },
          { value: 'attempts', label: t('Most attempts first') },
        ] }}
        onClear={clearAll}
        shown={visible.length}
        total={items.length}
      />

      <ListCard ariaLabel={t('Failed emails')}>
        {loading && items.length === 0 ? <SkeletonRows n={5} /> : visible.length === 0 ? (
          items.length === 0
            ? <EmptyState icon={MailCheck} title={t('No failed emails')} body={failed ? undefined : t('No failures recorded.')} />
            : state === 'unresolved' && !reason && !when && !search
              ? <EmptyState icon={MailCheck} title={t('No failed emails')} body={t('All failures have been resolved.')} />
              : <EmptyState icon={Search} title={t('Nothing matches')} body={t('Try another reason or clear the search.')} onClear={clearAll} />
        ) : (
          <>
            <div className={cn('hidden md:grid gap-4 px-5 py-3 border-b border-border', COLS)}>
              {['Email', 'Reason', 'Attempts', 'Received', 'Status', ''].map((h, i) => (
                <p key={i} className="eyebrow">{h && t(h) /* i18n-ok */}</p>
              ))}
            </div>
            <div>
              {rows.map(r => r.kind === 'group'
                ? <GroupHeader key={'g' + r.key} label={r.label} count={r.n} />
                : <FailedRow key={r.e.id} email={r.e} byDate={byDate} resolving={resolving === r.e.id} onResolve={() => handleResolve(r.e.id)} />)}
            </div>
          </>
        )}

        <div className="px-5 py-3 border-t border-border flex flex-wrap items-center justify-between gap-3 text-[14px] text-t-subtle">
          <p>
            {visible.length === items.length
              ? (items.length === 1 ? t('1 item') : t('{n} items', { n: items.length }))
              : t('{shown} of {n} items', { shown: visible.length, n: items.length })}
          </p>
          {notLoaded > 0 && (
            <p>{t('{n} older failures are not loaded; the server sends the newest ones.', { n: notLoaded })}</p>
          )}
        </div>
      </ListCard>
    </div>
  )
}

const COLS = 'grid-cols-[minmax(0,2.6fr)_minmax(0,1fr)_84px_104px_120px_150px]'

/** One failure. The list endpoint sends no subject or sender today, so the reason is the title when they're missing. */
function FailedRow({ email, byDate, resolving, onResolve }: { email: FailedEmail; byDate: boolean; resolving: boolean; onResolve: () => void }) {
  const errColor = ERROR_COLORS[email.error_type ?? ''] ?? tone.muted
  const reason = email.error_type ? errorLabel(email.error_type) : t('Failed')
  const title = email.subject || (email.from_email ? t('Email from {sender}', { sender: email.from_email }) : t('{reason} on {date}', { reason, date: fmtDay(email.created_at) }))
  const when = byDate ? fmtClock(email.created_at) : fmtDay(email.created_at)
  const attempts = email.attempts === 1 ? t('1 attempt') : t('{n} attempts', { n: email.attempts })
  const status = email.resolved
    ? <StatusDot color={tone.success} label={t('Resolved')} />
    : <StatusDot color={errColor} label={t('Unresolved')} />
  const actions = (
    <div className="flex items-center gap-2 justify-end">
      {email.thread_id && (
        <Link href={`/inbox?open=${email.thread_id}`} className="inline-flex items-center gap-1 text-[14px] text-accent hover:underline whitespace-nowrap">
          {t('Open thread')} <ArrowUpRight size={13} />
        </Link>
      )}
      {!email.resolved && (
        <button onClick={onResolve} disabled={resolving} className={cn(btn.secondary, 'h-9 px-3.5 text-[14.5px] shrink-0')}>
          {resolving ? t('Resolving…') : t('Mark resolved')}
        </button>
      )}
    </div>
  )
  const message = email.error_message && (
    <p className="mt-2 text-[13.5px] font-mono leading-relaxed text-t-muted bg-raised/60 border border-border rounded-lg px-3 py-2 break-all">
      {email.error_message}
    </p>
  )
  const detailLine = [
    email.subject && email.from_email ? t('From {sender}', { sender: email.from_email }) : null,
    email.resolved_at ? t('resolved {date}', { date: fmtDate(email.resolved_at) }) : null,
  ].filter(Boolean).join(' · ')

  return (
    <div className="border-t border-border first:border-t-0">
      {/* Phone: title and time, then reason and attempts, the error, and the actions */}
      <div className="md:hidden px-4 py-3">
        <div className="flex items-baseline justify-between gap-3">
          <p className={cn('min-w-0 flex-1 truncate text-[15.5px] font-medium', email.resolved ? 'text-t-subtle' : 'text-t-primary')}>{title}</p>
          <span className="shrink-0 text-[13px] text-t-subtle tabular-nums">{when}</span>
        </div>
        <p className="mt-0.5 truncate text-[13.5px] text-t-subtle">
          <span style={{ color: errColor }}>{reason}</span> · {attempts}{detailLine && <> · {detailLine}</>}
        </p>
        <div className="mt-1.5">{status}</div>
        {message}
        <div className="mt-2.5">{actions}</div>
      </div>

      {/* Desktop */}
      <div className={cn('hidden md:grid gap-4 px-5 py-3 items-start', COLS)}>
        <div className="min-w-0">
          <p className={cn('truncate text-[15.5px] font-medium', email.resolved ? 'text-t-subtle' : 'text-t-primary')}>{title}</p>
          {detailLine && <p className="truncate text-[13px] text-t-subtle mt-0.5">{detailLine}</p>}
          {message}
        </div>
        <span className="text-[14.5px] pt-0.5 truncate" style={{ color: errColor }}>{reason}</span>
        <span className="text-[14.5px] pt-0.5 text-t-muted tabular-nums">{email.attempts}</span>
        <span className="text-[14px] pt-0.5 text-t-muted tabular-nums">{when}</span>
        <span className="pt-0.5">{status}</span>
        {actions}
      </div>
    </div>
  )
}
