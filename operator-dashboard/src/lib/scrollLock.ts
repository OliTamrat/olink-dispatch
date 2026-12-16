'use client'

import { useEffect } from 'react'

// One page-scroll lock shared by every panel, dialog and the phone menu.
// Each open overlay adds to the count; the page scrolls again only when the
// last one closes, so two overlays can't undo each other's lock.
let count = 0
let saved: { html: string; body: string; pad: string } | null = null

function lock() {
  if (count++ > 0) return
  const html = document.documentElement
  const body = document.body
  // Keep the layout still when the scrollbar disappears.
  const gap = window.innerWidth - html.clientWidth
  saved = { html: html.style.overflow, body: body.style.overflow, pad: body.style.paddingRight }
  html.style.overflow = 'hidden'
  body.style.overflow = 'hidden'
  if (gap > 0) body.style.paddingRight = `${gap}px`
}

function unlock() {
  if (count === 0 || --count > 0) return
  const html = document.documentElement
  const body = document.body
  html.style.overflow = saved?.html ?? ''
  body.style.overflow = saved?.body ?? ''
  body.style.paddingRight = saved?.pad ?? ''
  saved = null
}

/** Stops the page behind from scrolling while `active` is true. */
export function useScrollLock(active: boolean) {
  useEffect(() => {
    if (!active) return
    lock()
    return unlock
  }, [active])
}
