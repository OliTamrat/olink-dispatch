'use client'

/**
 * Local Blue Hour primitives for the Analytics page. The shared kit in
 * components/ui.tsx covers headers, panels and rows; these add the pieces only
 * a chart-heavy page needs — a clickable serif stat row, a quiet segmented
 * control, thin meters and a volume chart drawn with hairline gridlines.
 */
import { cn } from '@/lib/utils'
import { tone, alpha } from '@/lib/palette'
import { t } from '@/lib/i18n'

/**
 * The day labels come from data.ts in English ("Mon", "Monday 08/15",
 * "Week ending 08/15", or a bare "08/15"); translate them at render time.
 */
export function dayText(s: string): string {
  const week = s.match(/^Week ending (.+)$/)
  if (week) return t('Week ending {date}', { date: week[1] })
  const full = s.match(/^([A-Za-z]+) (\d\d\/\d\d)$/)
  if (full) return `${t(full[1]) /* i18n-ok: weekday names are in tools.json */} ${full[2]}`
  return /^[A-Za-z]+$/.test(s) ? t(s) /* i18n-ok: short weekday names are in tools.json */ : s
}

// ── Range control ────────────────────────────────────────────────────────────

export function Segmented<T extends string>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label?: string
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex items-center p-[3px] rounded-xl border border-border bg-card/70">
      {options.map(o => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          className={cn(
            'px-3.5 h-8 rounded-[9px] text-[14.5px] transition-colors',
            value === o.value ? 'bg-raised text-t-primary' : 'text-t-subtle hover:text-t-primary',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

// ── Headline numbers that open a drill-down ──────────────────────────────────

export interface ClickStat {
  key: string
  value: React.ReactNode | null
  label: string
  sub?: string
  color?: string
  onClick?: () => void
}

/**
 * Serif numerals, hairline-divided, in the v5 card. Like ui.StatRow, but each
 * cell opens a detail pane. `bare` drops the card so the row can sit inside a
 * ListCard.
 */
export function ClickStatRow({ items, cols, bare }: { items: ClickStat[]; cols?: string; bare?: boolean }) {
  const grid = (
    <div className={cn('grid gap-px bg-border', cols ?? 'grid-cols-2 lg:grid-cols-4')}>
      {items.map(it => {
        const inner = (
          <>
            {it.value !== null
              ? <p className="font-display text-[28px] md:text-[40px] leading-none tabular-nums text-t-primary truncate" style={it.color ? { color: it.color } : undefined}>{it.value}</p>
              : <Skel h="h-[28px] md:h-[34px]" w="w-20 md:w-24" />}
            <p className="text-[13.5px] md:text-[14px] text-t-muted mt-2">{it.label}</p>
            {it.sub && <p className="text-[13px] md:text-[13.5px] text-t-subtle mt-0.5 truncate">{it.sub}</p>}
          </>
        )
        return it.onClick
          ? (
            <button
              key={it.key}
              type="button"
              onClick={it.onClick}
              className="min-w-0 text-left bg-card/90 px-4 md:px-5 py-4 hover:bg-raised transition-colors focus:outline-none focus-visible:bg-raised"
            >
              {inner}
            </button>
          )
          : <div key={it.key} className="min-w-0 bg-card/90 px-4 md:px-5 py-4">{inner}</div>
      })}
    </div>
  )
  return bare ? grid : <div className="card-v5 rounded-[20px] overflow-hidden">{grid}</div>
}

// ── Panels ───────────────────────────────────────────────────────────────────

/** The padded body of a chart card (inside a ListCard). Optionally clickable. */
export function ChartPanel({ children, onClick, className, label }: {
  children: React.ReactNode; onClick?: () => void; className?: string; label?: string
}) {
  return (
    // Click anywhere on the chart. For the keyboard, a button named for what it opens
    // appears when it gets focus, so the chart's own text keeps its name.
    <div
      onClick={onClick}
      className={cn(
        'relative p-4 md:p-5',
        onClick && 'cursor-pointer hover:bg-raised/40 transition-colors has-[:focus-visible]:bg-raised/40',
        className,
      )}
    >
      {onClick && label && (
        <button
          type="button"
          onClick={e => { e.stopPropagation(); onClick() }}
          className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:right-3 focus:z-10 focus:px-3 focus:py-1.5 focus:rounded-lg focus:bg-accent focus:text-accent-ink focus:text-[14px] focus:font-semibold focus:outline-none"
        >
          {label}
        </button>
      )}
      {children}
    </div>
  )
}

/** Label / value line used inside detail panes. */
export function InfoRow({ label, value, color }: { label: string; value: React.ReactNode; color?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3">
      <span className="text-[14.5px] text-t-subtle">{label}</span>
      <span className="text-[15.5px] font-medium text-t-primary tabular-nums" style={color ? { color } : undefined}>{value}</span>
    </div>
  )
}

/** A small legend key: dot + sentence-case word. */
export function Key({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[13.5px] text-t-subtle">
      <span className="w-2 h-2 rounded-full" style={{ background: color }} />
      {children}
    </span>
  )
}

export function Skel({ w = 'w-full', h = 'h-4' }: { w?: string; h?: string }) {
  return <div className={cn('skeleton rounded', w, h)} />
}

// ── Marks ────────────────────────────────────────────────────────────────────

/** A thin track with a filled run — no heavy blocks. */
export function Meter({ value, max, color, className }: { value: number; max: number; color: string; className?: string }) {
  return (
    <div className={cn('h-[3px] rounded-full overflow-hidden w-full', className)} style={{ background: alpha(tone.border, 0.9) }}>
      <div
        className="h-full rounded-full transition-all duration-700"
        style={{ width: `${max > 0 ? Math.min(value / max, 1) * 100 : 0}%`, background: color }}
      />
    </div>
  )
}

/** Thin ring with the value set in serif in the middle. */
export function Ring({ pct, color, size = 96, label, caption }: {
  pct: number; color: string; size?: number; label?: string; caption?: string
}) {
  const stroke = 4
  const r = (size - stroke * 2) / 2
  const circ = 2 * Math.PI * r
  const dash = Math.min(Math.max(pct, 0) / 100, 1) * circ
  return (
    <div className="flex flex-col items-center gap-2 shrink-0">
      <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
        <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }} aria-hidden>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={tone.border} strokeWidth={stroke} />
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke}
            strokeDasharray={`${dash} ${circ - dash}`} strokeLinecap="round" />
        </svg>
        {label && (
          <span className="absolute font-display text-t-primary tabular-nums leading-none" style={{ fontSize: Math.round(size * 0.24) }}>
            {label}
          </span>
        )}
      </div>
      {caption && <p className="text-[13.5px] text-t-subtle text-center leading-tight">{caption}</p>}
    </div>
  )
}

// ── Email volume chart ───────────────────────────────────────────────────────

export interface DayVolume { day: string; dayFull: string; total: number; auto: number }

export const VOLUME_TONE = {
  auto: tone.success,
  queued: alpha(tone.info, 0.38),
}

/**
 * Email volume over the selected window. Gridlines and a labelled axis keep a
 * lumpy series legible; bars are thin, the AI-handled share sits at the base
 * in the accent, queued mail above it in a quiet info tint.
 */
export function VolumeChart({ data }: { data: DayVolume[] }) {
  const peak = Math.max(...data.map(d => d.total), 1)
  const step = peak <= 4 ? 1 : peak <= 10 ? 2 : peak <= 25 ? 5 : peak <= 50 ? 10 : 20
  const top = Math.ceil(peak / step) * step
  const ticks = Array.from({ length: top / step + 1 }, (_, i) => top - i * step)
  const H = 168
  const every = data.length > 14 ? Math.ceil(data.length / 8) : 1

  return (
    <div className="flex gap-3">
      <div className="flex flex-col justify-between shrink-0 -mt-[5px]" style={{ height: H + 10 }}>
        {ticks.map(t => (
          <span key={t} className="text-[12.5px] text-t-subtle leading-none tabular-nums text-right w-5">{t}</span>
        ))}
      </div>

      <div className="flex-1 min-w-0">
        <div className="relative" style={{ height: H }}>
          {ticks.map((t, i) => (
            <div
              key={t}
              className="absolute left-0 right-0 border-t"
              style={{ top: (i / (ticks.length - 1)) * H, borderColor: i === ticks.length - 1 ? tone.border : alpha(tone.border, 0.45) }}
            />
          ))}

          <div className="absolute inset-0 flex items-end gap-[6px] px-1">
            {data.map((d, i) => {
              const totalH = (d.total / top) * H
              const autoH = (d.auto / top) * H
              return (
                <div key={i} className="flex-1 min-w-0 h-full flex flex-col justify-end items-center group/bar relative" title={t('{day}: {n} emails, {auto} handled by AI', { day: dayText(d.dayFull), n: d.total, auto: d.auto })}>
                  {d.total > 0 && (
                    <span
                      className="absolute left-1/2 -translate-x-1/2 text-[12.5px] text-t-muted tabular-nums opacity-0 group-hover/bar:opacity-100 transition-opacity"
                      style={{ bottom: totalH + 4 }}
                    >
                      {d.total}
                    </span>
                  )}
                  <div className="w-full max-w-[18px] flex flex-col justify-end">
                    <div className="w-full rounded-t-[3px]" style={{ height: Math.max(totalH - autoH, 0), background: VOLUME_TONE.queued }} />
                    <div className={cn('w-full', totalH - autoH <= 0 && 'rounded-t-[3px]')} style={{ height: autoH, background: VOLUME_TONE.auto }} />
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <div className="flex gap-[6px] px-1 mt-2">
          {data.map((d, i) => (
            // Only every Nth cell carries a label, so letting it overflow its
            // empty neighbours is safe and avoids clipping "08/15" to "08…".
            <span key={i} className="flex-1 min-w-0 text-center text-[12.5px] text-t-subtle whitespace-nowrap">
              {i % every === 0 ? dayText(d.day) : ''}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}
