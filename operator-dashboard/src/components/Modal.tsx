'use client'

import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Centered modal.
 *
 * The dashboard had three of these written separately — documents, load form,
 * driver detail — and each had drifted: none closed on Escape, none announced
 * itself as a dialog, and each backdrop was a plain div carrying a click
 * handler, so a keyboard user could open one and not get out. SlideOut already
 * solved this for side panels; this is the same contract for centered ones.
 *
 * Not for anything deliberately blocking. RenewalWall must not be dismissible,
 * so it stays as it is.
 */

interface ModalProps {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  /** Tailwind max-width, e.g. 'max-w-xl'. Defaults to a comfortable form width. */
  width?: string
  children: React.ReactNode
  /** Rendered in the footer, right-aligned. */
  footer?: React.ReactNode
}

export default function Modal({
  open, onClose, title, subtitle, width = 'max-w-md', children, footer,
}: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    // Move focus into the dialog so the next Tab lands inside it, not behind it.
    panelRef.current?.focus()
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Close dialog"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 bg-black/60 backdrop-blur-sm cursor-default"
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          'relative bg-surface border border-border rounded-xl shadow-2xl w-full flex flex-col max-h-[85vh] outline-none',
          width,
        )}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
          <div>
            <p className="text-[13px] font-bold text-t-primary">{title}</p>
            {subtitle && <p className="text-[10px] text-t-subtle mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1 rounded text-t-subtle hover:text-t-primary hover:bg-raised transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">{children}</div>

        {footer && (
          <div className="px-5 py-3.5 border-t border-border shrink-0 flex items-center justify-end gap-2">
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}
