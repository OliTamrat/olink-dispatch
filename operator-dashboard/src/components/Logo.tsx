/**
 * The approved Olink Dispatch logo (Design, Dec 2026). The files live in /public/brand and are used as is:
 * never retype the name or redraw the mark.
 *
 * - line: one line, for headers and anywhere height is tight (at least 20px tall).
 * - stacked: the main logo, for roomy spots (at least 120px wide).
 * - icon: the mark alone, only where the name is already nearby (at least 16px).
 *
 * tone "dark" sits on Ink or dark grounds, "light" on white or pale lilac,
 * and "auto" follows the dashboard theme (the `dark` class on <html>).
 */
import { cn } from '@/lib/utils'

type Variant = 'line' | 'stacked' | 'icon'
type Tone = 'dark' | 'light' | 'auto'

/* width / height of each file's viewBox */
const RATIO: Record<Variant, number> = {
  line: 1106.38 / 188.04,
  stacked: 785.61 / 306.45,
  icon: 95 / 88.39,
}

function src(variant: Variant, tone: 'dark' | 'light') {
  return `/brand/olink-dispatch-${variant}-on-${tone}.svg`
}

export default function Logo({
  variant = 'line',
  tone = 'auto',
  height,
  className,
  alt = 'Olink Dispatch',
}: {
  variant?: Variant
  tone?: Tone
  height: number
  className?: string
  /** Pass "" when a parent link already carries the name. */
  alt?: string
}) {
  const width = Math.round(height * RATIO[variant] * 100) / 100
  const img = (t: 'dark' | 'light', extra?: string) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src(variant, t)}
      alt={alt}
      width={width}
      height={height}
      draggable={false}
      className={cn('block shrink-0 select-none', extra, className)}
      style={{ width, height }}
    />
  )
  if (tone !== 'auto') return img(tone)
  return (
    <>
      {img('light', 'dark:hidden')}
      {img('dark', 'hidden dark:block')}
    </>
  )
}
