'use client'

/**
 * Redesign v5 parts: the KPI strip, load rows that open their load, and the
 * dashed "not connected yet" chip. Everything here shows real data or says
 * plainly that the data isn't there; nothing is filled in with samples.
 */
import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import type { ApiLoad } from '@/lib/api'
import { StatusDot } from '@/components/ui'

export const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`
export const perMile = (n: number) => `$${n.toFixed(2)}`

/** Rate per mile over loads that have both a rate and miles. Null when none do. */
export function rpmOf(loads: ApiLoad[]): number | null {
  let rate = 0, miles = 0
  for (const l of loads) if (l.rate && l.miles) { rate += l.rate; miles += l.miles }
  return miles > 0 ? rate / miles : null
}

/** Monday 00:00 of this week, local time. */
export function weekStart(now = new Date()): Date {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return d
}

export type Kpi = { key: string; label: string; value: string; note?: string; tone?: 'ok' | 'wt' | 'late' | 'muted' }

const NOTE_TONE = { ok: 'text-success', wt: 'text-warning', late: 'text-danger', muted: 'text-t-subtle' }

/** Five numbers in one card; each opens its own drill panel. */
export function KpiStrip({ items, onOpen }: { items: Kpi[]; onOpen: (key: string) => void }) {
  return (
    <section
      aria-label={t('This week')}
      className="card-v5 rounded-[20px] overflow-hidden grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 [&>*]:border-border"
    >
      {items.map((k, i) => (
        <button
          key={k.key}
          type="button"
          onClick={() => onOpen(k.key)}
          className={cn(
            'group text-left px-4 py-3.5 flex flex-col gap-1 hover:bg-raised/60 focus:outline-none focus-visible:bg-raised transition-colors',
            'border-b xl:border-b-0',
            i < items.length - 1 && 'xl:border-r',
            i % 2 === 0 && 'border-r sm:border-r-0',
            'sm:[&:not(:nth-child(3n))]:border-r xl:[&:nth-child(3n)]:border-r',
            // On a phone an odd last tile fills the row instead of leaving an empty half.
            'max-sm:[&:last-child:nth-child(odd)]:col-span-2 max-sm:[&:last-child:nth-child(odd)]:border-r-0',
          )}
        >
          <span className="text-[13.5px] text-t-subtle">{k.label}</span>
          <span className="flex items-baseline gap-2">
            <b className="font-display text-[24px] leading-none tabular-nums text-t-primary">{k.value}</b>
            {k.note && <span className={cn('text-[12.5px] font-semibold', NOTE_TONE[k.tone ?? 'muted'])}>{k.note}</span>}
          </span>
          <span aria-hidden className="lane-rule mt-2 w-8 opacity-60 group-hover:w-14 transition-all" />
        </button>
      ))}
    </section>
  )
}

/** A load as one row; tapping it opens the load on the Loads page. */
export function LoadRow({ load }: { load: ApiLoad }) {
  const lane = [load.pickup_location, load.delivery_location].filter(Boolean).join(' → ') || t('No lane on file')
  const rpm = load.rate && load.miles ? perMile(load.rate / load.miles) : null
  return (
    <Link href={`/loads?open=${encodeURIComponent(load.id)}`} className="flex items-center gap-3 px-4 py-3 hover:bg-raised/70 transition-colors">
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-medium text-t-primary">{lane}</p>
        <p className="truncate text-[13.5px] text-t-subtle mt-0.5">
          {[load.load_number ? t('Load {n}', { n: load.load_number }) : null, load.broker_name, load.driver_name].filter(Boolean).join(' · ')}
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p className="text-[15px] font-medium tabular-nums text-t-primary">{load.rate ? money(load.rate) : '—'}</p>
        <p className="text-[12.5px] tabular-nums text-t-subtle mt-0.5">{rpm ? t('{rpm} a mile', { rpm }) : <StatusDot status={load.status} />}</p>
      </div>
      <ChevronRight size={15} className="text-t-subtle shrink-0" />
    </Link>
  )
}

/** Dashed chip for something the product can't show yet (no data source connected). */
export function NotConnected({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 h-[24px] px-2.5 rounded-full border border-dashed border-warning/60 text-warning font-mono text-[11px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap">
      {children}
    </span>
  )
}

/** One fact inside a drill panel. */
export function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-[12px] border border-border bg-raised/40 px-3 py-2.5">
      <p className="text-[12px] text-t-subtle">{label}</p>
      <p className="text-[16px] font-semibold tabular-nums text-t-primary mt-0.5">{value}</p>
    </div>
  )
}
