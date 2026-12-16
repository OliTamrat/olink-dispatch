'use client'

import { t } from '@/lib/i18n'
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useEscapeLayer, useScrollLock } from '@/lib/scrollLock'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Dialog panel. Every form and detail view in the dashboard opens the same way:
 * a panel that slides in from the right, full width on a phone. It closes on
 * Escape, on the backdrop and on its close button, and announces itself as a
 * dialog. SlideOut is the same look for panels that stay mounted.
 *
 * Not for anything deliberately blocking. RenewalWall must not be dismissible,
 * so it stays as it is.
 */

interface ModalProps {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  /** Panel width on tablet and up. The old max-w-* sizes still work. */
  width?: string
  children: React.ReactNode
  /** Rendered in the footer, right-aligned. */
  footer?: React.ReactNode
}

// The centered sizes these dialogs were written for, as panel widths.
const WIDTHS: Record<string, string> = {
  'max-w-sm': 'sm:w-[420px]',
  'max-w-md': 'sm:w-[460px]',
  'max-w-lg': 'sm:w-[520px]',
  'max-w-xl': 'sm:w-[580px]',
  'max-w-2xl': 'sm:w-[660px]',
  'max-w-3xl': 'sm:w-[760px]',
}

export default function Modal({
  open, onClose, title, subtitle, width = 'max-w-md', children, footer,
}: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null)

  useScrollLock(open)
  useEscapeLayer(open, onClose)

  // Move focus into the panel once, when it opens, so the next Tab lands inside it.
  useEffect(() => {
    if (open) panelRef.current?.focus()
  }, [open])

  if (!open || typeof document === 'undefined') return null

  // Rendered at the page's top level, so a panel opened from inside another
  // panel (Send invoice from an invoice, Edit from a driver) still covers the
  // whole window instead of being boxed into the panel behind it.
  return createPortal(
    <div className="fixed inset-0 z-[10000]">
      <button
        type="button"
        aria-label={t('Close dialog')}
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 bg-black/50 backdrop-blur-[2px] cursor-default animate-backdrop-in"
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          'panel-edge absolute w-full bg-bg border-l border-border shadow-2xl flex flex-col outline-none animate-panel-in',
          WIDTHS[width] ?? width,
        )}
      >
        <div className="flex items-start justify-between gap-4 px-6 pt-6 pb-4 border-b border-border shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-[27px] leading-tight text-t-primary">{title}</h2>
            {subtitle && <p className="text-[14.5px] text-t-subtle mt-1">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('Close dialog')}
            className="p-1.5 rounded-lg border border-border hover:bg-raised text-t-subtle hover:text-t-primary transition-colors -mt-0.5 -mr-0.5 shrink-0"
          >
            <X size={15} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">{children}</div>

        {footer && (
          <div className="px-6 py-4 border-t border-border shrink-0 flex items-center justify-end gap-2 bg-bg">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
