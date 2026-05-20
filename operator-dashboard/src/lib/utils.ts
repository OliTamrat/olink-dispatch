import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function fmtTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  const diff = Math.floor((Date.now() - d.getTime()) / 86400000)
  if (diff === 0) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  if (diff === 1) return 'Yesterday'
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

export function brokerInitials(email: string | null | undefined): string {
  const domain = (email ?? '').split('@')[1] ?? ''
  return domain.split('.')[0].slice(0, 3).toUpperCase() || '??'
}

export function brokerName(email: string | null | undefined): string {
  return (email ?? 'Unknown').split('@')[0].replace(/[._]/g, ' ')
}
