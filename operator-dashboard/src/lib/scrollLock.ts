'use client'

import { useEffect, useRef } from 'react'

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

// Escape closes only the panel on top. Each open panel joins the stack; one
// window listener hands the key to the newest, so a form opened over a driver
// panel closes on its own and leaves the driver panel open.
const layers: { current: () => void }[] = []
function onEscape(e: KeyboardEvent) {
  if (e.key !== 'Escape' || layers.length === 0) return
  layers[layers.length - 1].current()
}

/** Escape calls `onClose` while `active`, but only when this is the top panel. */
export function useEscapeLayer(active: boolean, onClose: () => void) {
  const ref = useRef(onClose)
  ref.current = onClose
  useEffect(() => {
    if (!active) return
    const layer = { current: () => ref.current() }
    if (layers.length === 0) window.addEventListener('keydown', onEscape)
    layers.push(layer)
    return () => {
      const i = layers.indexOf(layer)
      if (i >= 0) layers.splice(i, 1)
      if (layers.length === 0) window.removeEventListener('keydown', onEscape)
    }
  }, [active])
}
