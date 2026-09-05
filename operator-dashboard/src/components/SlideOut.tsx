'use client'

import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'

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

  // Close on Escape
  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  // Prevent body scroll when open — defer to avoid layout thrash on click
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      document.body.style.overflow = open ? 'hidden' : ''
    })
    return () => {
      cancelAnimationFrame(raf)
      document.body.style.overflow = ''
    }
  }, [open])

  return (
    <>
      {/* Backdrop */}
      <div
        className={cn(
          'fixed inset-0 bg-black/60 z-[9998] transition-opacity duration-300',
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
        className={cn(
          'fixed top-0 right-0 h-full bg-surface border-l border-border z-[9999] flex flex-col shadow-2xl',
          'transition-transform duration-300 ease-[cubic-bezier(.32,.72,0,1)]',
          width,
          open ? 'translate-x-0' : 'translate-x-full'
        )}
      >
        {/* Header */}
        <div className="flex items-start justify-between px-6 py-5 border-b border-border shrink-0">
          <div>
            <h2 className="text-[15px] font-semibold text-t-primary">{title}</h2>
            {subtitle && <p className="text-[12px] text-t-subtle mt-0.5">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            aria-label="Close panel"
            className="p-1.5 rounded hover:bg-raised text-t-subtle hover:text-t-primary transition-colors -mt-0.5 -mr-0.5"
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
