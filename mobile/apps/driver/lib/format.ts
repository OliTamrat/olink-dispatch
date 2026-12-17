import i18n from './i18n';

/** Locale for dates: US English or US Spanish, following the app language. */
export function dateLocale(): string {
  return i18n.language === 'es' ? 'es-US' : 'en-US';
}

/** Money: whole dollars by default ($3,000); `cents` for pay ($17,592.10). */
export function money(n: number | null | undefined, opts: { cents?: boolean } = {}): string {
  const v = n ?? 0;
  const d = opts.cents ? 2 : 0;
  return `${v < 0 ? '-' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}`;
}

/** Short money for headline numbers: $940, $9.8k, $1.2M. */
export function compactMoney(n: number | null | undefined): string {
  const v = n ?? 0;
  if (Math.abs(v) >= 1_000_000) return `$${(v / 1_000_000).toFixed(1)}M`;
  if (Math.abs(v) >= 10_000) return `$${Math.round(v / 1000)}k`;
  if (Math.abs(v) >= 1_000) return `$${(v / 1000).toFixed(1)}k`;
  return `$${Math.round(v)}`;
}

/** "5m", "3h", "2d" since an ISO time; empty for none. */
export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return '';
  const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  return hrs < 24 ? `${hrs}h` : `${Math.floor(hrs / 24)}d`;
}

/** "Sep 29 – Oct 5" for a date-only or ISO range. */
export function dateRange(start?: string | null, end?: string | null): string {
  const f = (iso?: string | null) => (iso
    ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' })
    : '');
  return [f(start), f(end)].filter(Boolean).join(' – ');
}

/**
 * A calendar date ("2027-03-15") as that day on the phone. `new Date` reads a
 * bare date as UTC midnight, which is the evening before anywhere in the US,
 * so a licence would show, and lapse, a day early. Full times pass through.
 */
export function calendarDate(value: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(value);
}

/** Whole days from today to a calendar date: 0 is today, negative is past. */
export function daysUntil(date: Date): number {
  const today = new Date();
  const a = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const b = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((b - a) / 86400000);
}

/** "Oct 8" for an ISO time. */
export function shortDate(iso?: string | null): string {
  return iso ? new Date(iso).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' }) : '';
}
