import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { t, dateLocale } from '@/lib/i18n'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function fmtTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  const diff = Math.floor((Date.now() - d.getTime()) / 86400000)
  if (diff === 0) return d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })
  if (diff === 1) return t('Yesterday')
  return d.toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' })
}

export function brokerInitials(email: string | null | undefined): string {
  const domain = (email ?? '').split('@')[1] ?? ''
  return domain.split('.')[0].slice(0, 3).toUpperCase() || '??'
}

export function brokerName(email: string | null | undefined): string {
  return (email ?? t('Unknown')).split('@')[0].replace(/[._]/g, ' ')
}

/**
 * Read and remove a one-shot query parameter (e.g. ?open=<id> from search), so
 * a later refresh or poll doesn't act on it again.
 */
export function takeParam(name: string): string | null {
  if (typeof window === 'undefined') return null
  const params = new URLSearchParams(window.location.search)
  const value = params.get(name)
  if (value !== null) {
    params.delete(name)
    const qs = params.toString()
    window.history.replaceState({}, '', window.location.pathname + (qs ? `?${qs}` : ''))
  }
  return value
}
