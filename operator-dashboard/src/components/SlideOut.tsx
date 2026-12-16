'use client'

import { t } from '@/lib/i18n'
import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useScrollLock } from '@/lib/scrollLock'

interface SlideOutProps {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  width?: string
  children: React.ReactNode
}

export default function SlideOut({
  open,
  onClose,
  title,
  subtitle,
  width = 'w-[480px]',
  children,
}: SlideOutProps) {
  const panelRef = useRef<HTMLDivElement>(null)

  const closeRef = useRef(onClose)
  closeRef.current = onClose
  // The page behind stays still while the panel is open.
  useScrollLock(open)

  // Close on Escape, and move focus into the panel once, when it opens.
  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') closeRef.current()
    }
    window.addEventListener('keydown', onKey)
    panelRef.current?.focus()
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <>
      {/* Backdrop */}
      <div
        className={cn(
          'fixed inset-0 bg-black/50 backdrop-blur-[2px] z-[9998] transition-opacity duration-300',
          open ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        )}
        onClick={onClose}
      />

      {/* Panel */}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={cn(
          'fixed top-0 right-0 h-full max-w-full bg-bg border-l border-border z-[9999] flex flex-col shadow-2xl outline-none',
          'transition-[transform,visibility] duration-300 ease-[cubic-bezier(.32,.72,0,1)]',
          width,
          // invisible once closed, so its buttons drop out of the Tab order
          open ? 'translate-x-0 visible' : 'translate-x-full invisible'
        )}
      >
        {/* Header */}
        <div className="flex items-start justify-between px-6 pt-6 pb-4 border-b border-border shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-[27px] leading-tight text-t-primary truncate">{title}</h2>
            {subtitle && <p className="text-[14.5px] text-t-subtle mt-1 first-letter:uppercase">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            aria-label={t('Close panel')}
            className="p-1.5 rounded-lg border border-border hover:bg-raised text-t-subtle hover:text-t-primary transition-colors -mt-0.5 -mr-0.5"
          >
            <X size={15} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto">
          {children}
        </div>
      </div>
    </>
  )
}
