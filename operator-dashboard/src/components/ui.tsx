/**
 * Blue Hour parts for the web dashboard (ADR-0017, redesign v5): the same
 * vocabulary as the mobile kit. Heavy Plus Jakarta headers, mono section
 * labels, top-lit hairline cards of rows, a dot-and-word status, one filled
 * accent button, and the lane gradient as the one signature.
 */
import { t } from '@/lib/i18n'
import Link from 'next/link'
import { cn } from '@/lib/utils'
import { tone, alpha } from '@/lib/palette'
import { Truck, PhoneCall, MessageSquare, FileText, BadgeDollarSign, AlertTriangle, Mail, type LucideIcon } from 'lucide-react'

export function PageHeader({ eyebrow, title, subtitle, right }: {
  eyebrow?: string; title: React.ReactNode; subtitle?: React.ReactNode; right?: React.ReactNode
}) {
  // Title and summary on the left, the page's buttons on the right, both resting on one baseline.
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 mb-6">
      <div className="min-w-0">
        {eyebrow && <p className="eyebrow text-accent mb-2">{eyebrow}</p>}
        <h1 className="font-display text-[32px] md:text-[42px] leading-[1.05] text-t-primary">{title}</h1>
        {subtitle && <p className="text-[15.5px] text-t-subtle mt-2 max-w-[64ch]">{subtitle}</p>}
      </div>
      {right && <div className="flex flex-wrap items-center gap-2.5">{right}</div>}
    </div>
  )
}

export function SectionLabel({ children, action, href, onAction, className }: {
  children: React.ReactNode; action?: string; href?: string; onAction?: () => void; className?: string
}) {
  return (
    <div className={cn('flex items-center justify-between px-1 mb-3 mt-10', className)}>
      <p className="eyebrow">{children}</p>
      {action && href && <Link href={href} className="text-[14.5px] text-accent hover:underline">{action} ›</Link>}
      {action && !href && onAction && <button onClick={onAction} className="text-[14.5px] text-accent hover:underline">{action} ›</button>}
    </div>
  )
}

/** One tinted panel; direct children are separated by hairlines. */
export function Panel({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('card-v5 rounded-[20px] overflow-hidden divide-y divide-border', className)}>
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
          <div className="min-w-0 flex-1 truncate text-[15.5px] font-medium text-t-primary">{title}</div>
          {trailing && <div className="shrink-0 text-[15.5px] font-medium text-t-primary tabular-nums">{trailing}</div>}
        </div>
        {(subtitle || trailingSub) && (
          <div className="flex items-center justify-between gap-3 mt-0.5">
            <div className="min-w-0 flex-1 truncate text-[14px] text-t-subtle">{subtitle}</div>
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

/*
 * Colour carries meaning, never decoration (ADR-0017 addendum):
 *   green  = done / paid        amber = waiting on you / needs eyes
 *   coral  = late / failed      blue  = moving / informational
 *   grey   = planned, idle, off  — and lilac is reserved for "do this next".
 */
const STATUS_TONE: Record<string, string> = {
  available: tone.success, delivered: tone.success, auto_replied: tone.success, finalized: tone.success, paid: tone.success, active: tone.success, sent: tone.success,
  on_load: tone.info, in_transit: tone.info, loaded: tone.info, picked_up: tone.info,
  at_pickup: tone.warning, at_delivery: tone.warning, awaiting_approval: tone.warning, waiting: tone.warning, needs_driver: tone.warning, draft: tone.warning, pending: tone.warning,
  escalated: tone.error, failed: tone.error, late: tone.error, past_due: tone.error, rejected: tone.error,
  dispatched: tone.muted, booked: tone.muted, offered: tone.muted, cancelled: tone.muted, off_duty: tone.muted, idle: tone.muted,
}

/** Status as a soft tinted chip: coloured dot + sentence-case word on a tint of the same colour. */
export function StatusDot({ status, label, color }: { status?: string; label?: string; color?: string }) {
  const c = color ?? STATUS_TONE[status ?? ''] ?? tone.muted
  // Status words come from a fixed set (STATUS_TONE keys etc.), all in common.json.
  const raw = label ?? (status ?? '').replace(/_/g, ' ')
  const words = label ? label : t(raw.charAt(0).toUpperCase() + raw.slice(1)) // i18n-ok
  return (
    <span
      className="chip-text inline-flex w-fit max-w-full items-center gap-1.5 h-[22px] px-2 rounded-full text-[14px] font-medium whitespace-nowrap"
      style={{ '--chip': c, background: alpha(c, 0.14), boxShadow: `inset 0 0 0 1px ${alpha(c, 0.22)}` } as React.CSSProperties}
    >
      <span className="w-[6px] h-[6px] rounded-full shrink-0" style={{ background: c }} />
      {words.charAt(0).toUpperCase() + words.slice(1)}
    </span>
  )
}

/** One colour and icon per kind of broker email, so a row's type reads before its words. */
export const INTENT_STYLE: Record<string, { label: string; color: string; Icon: LucideIcon }> = {
  load_offer:        { label: 'Load offer',        color: tone.accent,  Icon: Truck },
  check_call:        { label: 'Check call',        color: tone.info,    Icon: PhoneCall },
  info_request:      { label: 'Info request',      color: tone.info,    Icon: MessageSquare },
  document_request:  { label: 'Document request',  color: tone.warning, Icon: FileText },
  rate_confirmation: { label: 'Rate confirmation', color: tone.success, Icon: BadgeDollarSign },
  escalated:         { label: 'Escalated',         color: tone.error,   Icon: AlertTriangle },
}
const INTENT_FALLBACK = { label: 'Other', color: tone.muted, Icon: Mail }

export function intentStyle(intent?: string | null) {
  const s = INTENT_STYLE[intent ?? ''] ?? INTENT_FALLBACK
  return { ...s, label: t(s.label) } // i18n-ok: intent labels are in common.json
}

/** Rounded tile with the email type's icon on a tint of its colour. */
export function IntentTile({ intent, size = 34 }: { intent?: string | null; size?: number }) {
  const { color, Icon, label } = intentStyle(intent)
  return (
    <span
      title={label}
      className="inline-flex items-center justify-center rounded-[10px] shrink-0"
      style={{ width: size, height: size, color, background: alpha(color, 0.15), boxShadow: `inset 0 0 0 1px ${alpha(color, 0.25)}` }}
    >
      <Icon size={Math.round(size * 0.47)} strokeWidth={2} />
    </span>
  )
}

/** Headline numbers as a row of small cards with even gaps. Scrolls sideways on a phone. */
export function StatRow({ items }: { items: { value: React.ReactNode; label: string; href?: string; color?: string }[] }) {
  return (
    // On a phone the cards scroll sideways, so the row takes keyboard focus and has a name.
    <div tabIndex={0} role="region" aria-label={t('Key figures')} className="flex md:grid gap-3 md:gap-4 overflow-x-auto md:overflow-visible snap-x snap-mandatory scroll-px-5 md:scroll-px-0 -mx-5 px-5 md:mx-0 md:px-0 pb-1 md:pb-0 [scrollbar-width:none] md:[grid-template-columns:repeat(auto-fit,minmax(118px,1fr))] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent rounded-[20px]">
      {items.map(it => {
        const inner = (
          <>
            <p className="text-[13.5px] text-t-subtle leading-snug">{it.label}</p>
            <p className="font-display text-[26px] md:text-[28px] leading-none tabular-nums text-t-primary mt-2" style={it.color ? { color: it.color } : undefined}>{it.value}</p>
          </>
        )
        const cls = 'card-v5 rounded-[20px] px-4 py-3 md:px-5 md:py-3.5 min-w-[140px] md:min-w-0 snap-start shrink-0'
        return it.href
          ? <Link key={it.label} href={it.href} className={cls + ' hover:border-accent/40 transition-colors'}>{inner}</Link>
          : <div key={it.label} className={cls}>{inner}</div>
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
  primary: 'inline-flex items-center justify-center gap-2 whitespace-nowrap h-[42px] px-5 rounded-full bg-accent text-accent-ink text-[15.5px] font-semibold hover:opacity-90 transition-opacity disabled:opacity-50',
  secondary: 'inline-flex items-center justify-center gap-2 whitespace-nowrap h-[42px] px-5 rounded-full border border-border bg-card text-t-muted text-[15.5px] font-medium hover:bg-raised transition-colors disabled:bg-raised disabled:text-t-subtle disabled:cursor-not-allowed',
  /** A square secondary button for an icon alone, such as Refresh; give it an aria-label and a title. */
  iconSecondary: 'inline-flex items-center justify-center shrink-0 h-[42px] w-[42px] rounded-full border border-border bg-card text-t-muted hover:bg-raised hover:text-t-primary transition-colors disabled:bg-raised disabled:text-t-subtle disabled:cursor-not-allowed',
  ghost: 'inline-flex items-center justify-center gap-2 whitespace-nowrap h-[42px] px-5 rounded-full border border-accent/40 bg-accent/10 text-accent text-[15.5px] font-medium hover:bg-accent/15 transition-colors disabled:opacity-50',
  danger: 'inline-flex items-center justify-center gap-2 whitespace-nowrap h-[42px] px-5 rounded-full border border-danger/40 bg-danger/10 danger-ink text-[15.5px] font-medium hover:bg-danger/15 transition-colors disabled:opacity-50',
}
