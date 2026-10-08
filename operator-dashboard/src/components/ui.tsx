/**
 * Blue Hour parts for the web dashboard (ADR-0017) — the same vocabulary as
 * the mobile kit: serif page headers, mono section labels, hairline panels of
 * rows, serif stat rows, a dot-and-word status, one filled accent button.
 */
import Link from 'next/link'
import { cn } from '@/lib/utils'
import { tone } from '@/lib/palette'

export function PageHeader({ eyebrow, title, subtitle, right }: {
  eyebrow?: string; title: React.ReactNode; subtitle?: React.ReactNode; right?: React.ReactNode
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
      <div className="min-w-0">
        {eyebrow && <p className="eyebrow mb-2">{eyebrow}</p>}
        <h1 className="font-display text-[34px] leading-[1.05] text-t-primary">{title}</h1>
        {subtitle && <p className="text-[14px] text-t-subtle mt-2">{subtitle}</p>}
      </div>
      {right && <div className="flex items-center gap-2">{right}</div>}
    </div>
  )
}

export function SectionLabel({ children, action, href, onAction, className }: {
  children: React.ReactNode; action?: string; href?: string; onAction?: () => void; className?: string
}) {
  return (
    <div className={cn('flex items-center justify-between px-1 mb-2 mt-7', className)}>
      <p className="eyebrow">{children}</p>
      {action && href && <Link href={href} className="text-[13px] text-accent hover:underline">{action} ›</Link>}
      {action && !href && onAction && <button onClick={onAction} className="text-[13px] text-accent hover:underline">{action} ›</button>}
    </div>
  )
}

/** One tinted panel; direct children are separated by hairlines. */
export function Panel({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('rounded-xl border border-border bg-card/70 overflow-hidden divide-y divide-border', className)}>
      {children}
    </div>
  )
}

export function Row({ leading, title, subtitle, trailing, trailingSub, onClick, href, className }: {
  leading?: React.ReactNode; title: React.ReactNode; subtitle?: React.ReactNode
  trailing?: React.ReactNode; trailingSub?: React.ReactNode
  onClick?: () => void; href?: string; className?: string
}) {
  const body = (
    <div className={cn('flex items-center gap-3 px-4 py-3', className)}>
      {leading}
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1 truncate text-[14px] font-medium text-t-primary">{title}</div>
          {trailing && <div className="shrink-0 text-[14px] font-medium text-t-primary tabular-nums">{trailing}</div>}
        </div>
        {(subtitle || trailingSub) && (
          <div className="flex items-center justify-between gap-3 mt-0.5">
            <div className="min-w-0 flex-1 truncate text-[12.5px] text-t-subtle">{subtitle}</div>
            {trailingSub && <div className="shrink-0">{trailingSub}</div>}
          </div>
        )}
      </div>
    </div>
  )
  if (href) return <Link href={href} className="block hover:bg-raised/70 transition-colors">{body}</Link>
  if (onClick) return <button type="button" onClick={onClick} className="block w-full text-left hover:bg-raised/70 transition-colors focus:outline-none focus-visible:bg-raised">{body}</button>
  return body
}

const STATUS_TONE: Record<string, string> = {
  available: tone.success, delivered: tone.success, auto_replied: tone.success, finalized: tone.success, paid: tone.success,
  on_load: tone.accent, in_transit: tone.accent, loaded: tone.accent, picked_up: tone.accent, dispatched: tone.info, booked: tone.info,
  at_pickup: tone.warning, at_delivery: tone.warning, awaiting_approval: tone.warning, draft: tone.muted,
  escalated: tone.error, failed: tone.error, cancelled: tone.muted, off_duty: tone.muted, offered: tone.muted,
}

/** Status as a coloured dot and a sentence-case word. */
export function StatusDot({ status, label, color }: { status?: string; label?: string; color?: string }) {
  const c = color ?? STATUS_TONE[status ?? ''] ?? tone.muted
  const words = label ?? (status ?? '').replace(/_/g, ' ')
  return (
    <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium whitespace-nowrap" style={{ color: c }}>
      <span className="w-[7px] h-[7px] rounded-full" style={{ background: c }} />
      {words.charAt(0).toUpperCase() + words.slice(1)}
    </span>
  )
}

/** Serif headline numbers in a hairline-divided row. */
export function StatRow({ items }: { items: { value: React.ReactNode; label: string; href?: string; color?: string }[] }) {
  return (
    <div className="grid grid-flow-col auto-cols-fr gap-px rounded-xl border border-border bg-border overflow-hidden">
      {items.map(it => {
        const inner = (
          <>
            <p className="font-display text-[34px] leading-none tabular-nums" style={it.color ? { color: it.color } : undefined}>{it.value}</p>
            <p className="text-[12.5px] text-t-subtle mt-2">{it.label}</p>
          </>
        )
        return it.href
          ? <Link key={it.label} href={it.href} className="bg-card/90 px-5 py-4 hover:bg-raised transition-colors">{inner}</Link>
          : <div key={it.label} className="bg-card/90 px-5 py-4">{inner}</div>
      })}
    </div>
  )
}

export function Avatar({ initials, ring, size = 32 }: { initials: string; ring?: string; size?: number }) {
  return (
    <span
      className="inline-flex items-center justify-center rounded-full bg-raised text-t-muted font-semibold shrink-0"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.36), boxShadow: `inset 0 0 0 1.5px ${ring ?? 'rgb(var(--border))'}` }}
    >
      {initials}
    </span>
  )
}

export const btn = {
  primary: 'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-accent text-accent-ink text-[14px] font-semibold hover:opacity-90 transition-opacity disabled:opacity-50',
  secondary: 'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg border border-border bg-card text-t-muted text-[14px] font-medium hover:bg-raised transition-colors disabled:opacity-50',
  ghost: 'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg border border-accent/40 bg-accent/10 text-accent text-[14px] font-medium hover:bg-accent/15 transition-colors disabled:opacity-50',
  danger: 'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg border border-danger/40 bg-danger/10 text-danger text-[14px] font-medium hover:bg-danger/15 transition-colors disabled:opacity-50',
}
