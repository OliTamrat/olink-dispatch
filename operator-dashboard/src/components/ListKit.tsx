'use client'

/**
 * One way to organise every list in the console (v5): a card with a header,
 * a toolbar with search, status chips that carry their counts, filters and a
 * sort, group headers inside the list, and the same empty, error and loading
 * states. Pages keep their own rows; this file only keeps them consistent.
 */
import { useState } from 'react'
import { Search, X, SlidersHorizontal, AlertTriangle, RefreshCw, Inbox, type LucideIcon } from 'lucide-react'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { btn } from '@/components/ui'

export type Option = { value: string; label: string }
export type Chip = { key: string; label: string; count?: number }
export type FilterSelect = { key: string; label: string; value: string; onChange: (v: string) => void; options: Option[] }

const ctl = 'h-9 rounded-lg border border-border bg-card/60 px-2.5 text-[14px] text-t-primary outline-none focus:border-accent transition-colors'

/** The v5 card: soft gradient, 20px corners, optional header with a title, count and right-side controls. */
export function ListCard({ title, count, right, children, className, ariaLabel }: {
  title?: React.ReactNode; count?: number; right?: React.ReactNode
  children: React.ReactNode; className?: string; ariaLabel?: string
}) {
  return (
    <section aria-label={ariaLabel} className={cn('card-v5 rounded-[20px] overflow-hidden', className)}>
      {(title || right) && (
        <div className="flex flex-wrap items-center justify-between gap-3 min-h-[56px] px-4 md:px-5 py-3 border-b border-border">
          {title && (
            <h2 className="text-[16px] font-semibold text-t-primary flex items-baseline gap-2">
              {title}
              {count !== undefined && <span className="font-mono text-[13px] font-normal text-t-subtle tabular-nums rounded-full bg-raised px-2 py-px">{count}</span>}
            </h2>
          )}
          {right && <div className="flex items-center gap-2 min-w-0">{right}</div>}
        </div>
      )}
      {children}
    </section>
  )
}

/** Segmented chips, each with its count, as in the v5 Brokers card. Scrolls sideways on a phone. */
export function Chips({ items, value, onChange, label }: {
  items: Chip[]; value: string; onChange: (key: string) => void; label: string
}) {
  return (
    <div className="flex items-center gap-1 max-w-full overflow-x-auto rounded-lg border border-border bg-card/60 p-1 [scrollbar-width:none]" role="tablist" aria-label={label}>
      {items.map(c => (
        <button
          key={c.key}
          type="button"
          role="tab"
          aria-selected={value === c.key}
          onClick={() => onChange(c.key)}
          className={cn(
            'h-8 px-3 shrink-0 whitespace-nowrap rounded-md text-[14px] transition-colors',
            value === c.key ? 'bg-raised text-accent font-medium' : 'text-t-muted hover:text-t-primary',
          )}
        >
          {c.label}
          {c.count !== undefined && (
            <span className={cn('ml-1.5 tabular-nums text-[13px]', value === c.key ? 'text-accent' : 'text-t-subtle')}>{c.count}</span>
          )}
        </button>
      ))}
    </div>
  )
}

/**
 * Search, chips, filters and sort, in as few rows as fit. With status chips:
 * chips and search on the first row, filters, the count and sort on the second.
 * Without chips: filters, search, count and sort share one row. On a phone the
 * filters and sort fold behind a Filters button that shows how many are set.
 */
export function Toolbar({ search, chips, filters = [], sort, onClear, shown, total, className }: {
  search?: { value: string; onChange: (v: string) => void; placeholder: string }
  chips?: { items: Chip[]; value: string; onChange: (k: string) => void; label: string }
  filters?: FilterSelect[]
  sort?: { value: string; onChange: (v: string) => void; options: Option[] }
  /** Shown when anything is narrowed; resets search, chips and filters. */
  onClear?: () => void
  shown?: number
  total?: number
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const active = filters.filter(f => f.value !== '' && f.value !== 'all').length
  const narrowed = active > 0 || !!search?.value || (chips && chips.value !== 'all')
  const hasMore = filters.length > 0 || !!sort
  const hasMeta = (narrowed && !!onClear) || (shown !== undefined && total !== undefined)

  const meta = hasMeta && (
    <span className="flex items-center gap-3 text-[13.5px] text-t-subtle whitespace-nowrap">
      {shown !== undefined && total !== undefined && (
        <span className="tabular-nums">{shown === total ? t('{n} shown', { n: total }) : t('{shown} of {n} shown', { shown, n: total })}</span>
      )}
      {narrowed && onClear && (
        <button type="button" onClick={onClear} className="text-accent hover:underline">{t('Clear filters')}</button>
      )}
    </span>
  )

  const searchBox = search && (
    <label className="flex items-center gap-2 h-9 flex-1 sm:w-64 sm:flex-none rounded-lg border border-border bg-card/60 px-3 focus-within:border-accent transition-colors">
      <Search size={14} className="text-t-subtle shrink-0" />
      <input
        value={search.value}
        onChange={e => search.onChange(e.target.value)}
        placeholder={search.placeholder}
        aria-label={search.placeholder}
        className="bg-transparent text-[15px] text-t-primary placeholder:text-subtle outline-none w-full min-w-0"
      />
      {search.value && (
        <button type="button" onClick={() => search.onChange('')} aria-label={t('Clear search')} className="text-t-subtle hover:text-t-primary">
          <X size={13} />
        </button>
      )}
    </label>
  )

  const filtersButton = hasMore && (
    <button
      type="button"
      onClick={() => setOpen(o => !o)}
      aria-expanded={open}
      className={cn('md:hidden h-9 px-3 inline-flex items-center gap-1.5 rounded-lg border text-[14px] transition-colors shrink-0',
        open || active ? 'border-accent text-accent bg-accent/10' : 'border-border text-t-muted bg-card/60')}
    >
      <SlidersHorizontal size={14} /> {t('Filters')}
      {active > 0 && <span className="tabular-nums">{active}</span>}
    </button>
  )

  const filterSelects = filters.map(f => (
    <label key={f.key} className="flex items-center gap-1.5 w-[calc(50%-4px)] md:w-auto">
      <span className="sr-only">{f.label}</span>
      <select
        value={f.value}
        onChange={e => f.onChange(e.target.value)}
        aria-label={f.label}
        className={cn(ctl, 'w-full md:w-auto md:max-w-[180px]', f.value && f.value !== 'all' && 'border-accent text-accent')}
      >
        {f.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  ))

  const sortSelect = sort && (
    <label className="flex items-center gap-1.5 w-full md:w-auto">
      <span className="text-[13.5px] text-t-subtle shrink-0">{t('Sort')}</span>
      <select value={sort.value} onChange={e => sort.onChange(e.target.value)} aria-label={t('Sort')} className={cn(ctl, 'flex-1 md:flex-none')}>
        {sort.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  )

  // Count and sort sit together at the right end of the last row on a laptop.
  const tail = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 w-full md:w-auto md:ml-auto">
      {meta && <span className="hidden md:flex">{meta}</span>}
      {sortSelect}
    </div>
  )

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {chips ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Chips {...chips} />
            {(searchBox || filtersButton) && (
              <div className="flex items-center gap-2 w-full sm:w-auto sm:ml-auto">{searchBox}{filtersButton}</div>
            )}
          </div>
          {hasMore && (
            <div className={cn('flex-wrap items-center gap-2', open ? 'flex' : 'hidden md:flex')}>
              {filterSelects}
              {tail}
            </div>
          )}
        </>
      ) : (
        // One row on a laptop: filters, then search, count and sort at the right.
        // On a phone: search and the Filters button first, the rest when opened.
        <div className="flex flex-wrap items-center gap-2">
          {(searchBox || filtersButton) && (
            <div className="flex items-center gap-2 w-full md:w-auto md:order-2 md:ml-auto">{searchBox}{filtersButton}</div>
          )}
          {filters.length > 0 && (
            <div className={cn('flex-wrap items-center gap-2 w-full md:w-auto md:order-1', open ? 'flex' : 'hidden md:flex')}>{filterSelects}</div>
          )}
          {hasMore && (
            <div className={cn('flex-wrap items-center gap-x-4 gap-y-2 w-full md:w-auto md:order-3', !searchBox && 'md:ml-auto', open ? 'flex' : 'hidden md:flex')}>
              {meta && <span className="hidden md:flex">{meta}</span>}
              {sortSelect}
            </div>
          )}
        </div>
      )}
      {meta && <div className={cn('min-h-[20px] flex', hasMore ? 'md:hidden' : '')}>{meta}</div>}
    </div>
  )
}

/** A divider inside a list that names the group below it and how many it holds. */
export function GroupHeader({ label, count, color }: { label: string; count?: number; color?: string }) {
  return (
    <div className="flex items-center gap-2 px-4 md:px-5 pt-4 pb-2 bg-card/40">
      {color && <span className="w-[7px] h-[7px] rounded-full shrink-0" style={{ background: color }} />}
      <span className="eyebrow">{label}</span>
      {count !== undefined && <span className="font-mono text-[12px] text-t-subtle tabular-nums">{count}</span>}
    </div>
  )
}

/** Nothing to show: either nothing exists yet, or the filters hide it all. */
export function EmptyState({ icon: Icon = Inbox, title, body, onClear, action }: {
  icon?: LucideIcon; title: string; body?: string; onClear?: () => void; action?: React.ReactNode
}) {
  return (
    <div className="px-6 py-12 flex flex-col items-center text-center gap-2">
      <span className="w-12 h-12 rounded-2xl grid place-items-center bg-accent/10 text-accent mb-1"><Icon size={22} /></span>
      <p className="font-display text-[22px] text-t-primary">{title}</p>
      {body && <p className="text-[14.5px] text-t-subtle max-w-[420px]">{body}</p>}
      {onClear && <button type="button" onClick={onClear} className={cn(btn.secondary, 'mt-2')}>{t('Clear filters')}</button>}
      {action}
    </div>
  )
}

/** The v5 error banner: what failed, in plain words, and a way to try again. */
export function ErrorBanner({ title, body, onRetry }: { title: string; body?: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-2xl border border-danger/30 bg-danger/[0.07] px-4 py-3 mb-4">
      <AlertTriangle size={17} className="text-danger shrink-0 mt-0.5" />
      <div className="flex-1 min-w-0">
        <p className="text-[15px] font-medium text-t-primary">{title}</p>
        {body && <p className="text-[14px] text-t-subtle mt-0.5">{body}</p>}
      </div>
      {onRetry && (
        <button type="button" onClick={onRetry} className={cn(btn.secondary, 'shrink-0')}>
          <RefreshCw size={13} /> {t('Try again')}
        </button>
      )}
    </div>
  )
}

/** Grey placeholder rows while a list loads. */
export function SkeletonRows({ n = 5 }: { n?: number }) {
  return (
    <div className="divide-y divide-border" aria-hidden>
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className="px-4 md:px-5 py-3.5 flex items-center gap-4">
          <div className="flex-1"><div className="h-3.5 w-1/2 skeleton rounded" /><div className="h-3 w-1/3 skeleton rounded mt-2" /></div>
          <div className="h-3.5 w-16 skeleton rounded" />
        </div>
      ))}
    </div>
  )
}

/* ── helpers for building filter options and date windows ── */

/** Distinct, sorted options from a list, with an "All …" first. */
export function optionsFrom<T>(items: T[], pick: (x: T) => string | null | undefined, allLabel: string): Option[] {
  const set = new Set<string>()
  for (const x of items) { const v = pick(x); if (v) set.add(v) }
  return [{ value: '', label: allLabel }, ...Array.from(set).sort((a, b) => a.localeCompare(b)).map(v => ({ value: v, label: v }))]
}

export type DateWindow = '' | 'today' | 'next7' | 'past7' | 'past30' | 'past90'

export function dateWindowOptions(): Option[] {
  return [
    { value: '', label: t('Any date') },
    { value: 'today', label: t('Today') },
    { value: 'next7', label: t('Next 7 days') },
    { value: 'past7', label: t('Last 7 days') },
    { value: 'past30', label: t('Last 30 days') },
    { value: 'past90', label: t('Last 90 days') },
  ]
}

/** True when the date falls in the window. An empty window lets everything through; a missing date only passes an empty window. */
export function inWindow(iso: string | null | undefined, w: DateWindow | string, now = new Date()): boolean {
  if (!w) return true
  if (!iso) return false
  const d = new Date(iso).getTime()
  if (Number.isNaN(d)) return false
  const day = 86_400_000
  const start = new Date(now); start.setHours(0, 0, 0, 0)
  const s = start.getTime()
  switch (w) {
    case 'today':  return d >= s && d < s + day
    case 'next7':  return d >= s && d < s + 8 * day
    case 'past7':  return d >= s - 7 * day && d < s + day
    case 'past30': return d >= s - 30 * day && d < s + day
    case 'past90': return d >= s - 90 * day && d < s + day
    default:       return true
  }
}

/** Case-insensitive match of a query against any of the given fields. */
export function matches(q: string, ...fields: (string | number | null | undefined)[]): boolean {
  const s = q.trim().toLowerCase()
  if (!s) return true
  return fields.some(f => f !== null && f !== undefined && String(f).toLowerCase().includes(s))
}
