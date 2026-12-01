'use client'

/**
 * English + Spanish for the operator dashboard (AGENTS.md: dispatchers are
 * often Spanish-speaking).
 *
 * The English text IS the key: `t('Good evening')`. Spanish lives in
 * `src/i18n/es/*.json`, one file per area, and anything missing falls back to
 * English, so a screen never shows a raw key. `{name}` placeholders are filled
 * from the second argument: `t('{n} days left', { n: 3 })`.
 *
 * `t()` is a plain function (usable in helpers outside components). Switching
 * language remounts the tree under <I18nProvider>, so every screen re-renders
 * in the new language. `scripts/check-i18n.mjs` (run in CI) fails when a
 * `t('…')` string has no Spanish entry.
 *
 * Outbound broker email stays English only; this is for the operator's screens.
 */

import { createContext, Fragment, useContext, useEffect, useState } from 'react'
import es from '@/i18n/es'

export type Lang = 'en' | 'es'
export const LANGS: { key: Lang; label: string }[] = [
  { key: 'en', label: 'English' },
  { key: 'es', label: 'Español' },
]

const STORAGE_KEY = 'olink_lang'
let current: Lang = 'en'

export function t(text: string, vars?: Record<string, string | number>): string {
  let out = current === 'es' ? (es[text] ?? text) : text
  if (vars) {
    for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(String(v))
  }
  return out
}

/** The language picked on this device, for code outside React. */
export function lang(): Lang {
  return current
}

/** Locale for dates and numbers that follow the chosen language. */
export function dateLocale(): string {
  return current === 'es' ? 'es-US' : 'en-US'
}

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === 'en' || saved === 'es') return saved
  } catch { /* private mode */ }
  return typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('es') ? 'es' : 'en'
}

const Ctx = createContext<{ lang: Lang; setLang: (l: Lang) => void }>({ lang: 'en', setLang: () => {} })

export function I18nProvider({ children }: { children: React.ReactNode }) {
  // Server render and first client render are English (no localStorage on the
  // server), then the saved language applies after mount: no hydration mismatch.
  const [value, setValue] = useState<Lang>('en')

  useEffect(() => { apply(initialLang()) }, [])

  function apply(l: Lang) {
    current = l
    try { localStorage.setItem(STORAGE_KEY, l) } catch { /* private mode */ }
    document.documentElement.lang = l
    setValue(l)
  }

  return (
    <Ctx.Provider value={{ lang: value, setLang: apply }}>
      {/* Keyed by language: switching remounts the screens so plain t() calls re-run. */}
      <Fragment key={value}>{children}</Fragment>
    </Ctx.Provider>
  )
}

export function useLang() {
  return useContext(Ctx)
}
