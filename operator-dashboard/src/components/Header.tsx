'use client'

import { Search, Sun, Moon, Monitor, Bell, LogOut, CheckSquare, Mail, Menu, Languages } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { tone, alpha } from '@/lib/palette'
import { t, LANGS, useLang } from '@/lib/i18n'
import CommandPalette from '@/components/CommandPalette'
import Logo from '@/components/Logo'

type Theme = 'dark' | 'light' | 'system'

function applyTheme(th: Theme) {
  const dark = th === 'dark' || (th === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
  localStorage.setItem('olink_theme', th)
}

interface HeaderProps {
  sidebarWidth: number
  pendingApprovals?: number
  pendingInbox?: number
  onMenuToggle?: () => void
  isMobile?: boolean
  /** The carrier using Dispatch, and its own logo (a signed link) if it set one. */
  carrierName?: string
  carrierLogo?: string | null
}

/**
 * A carrier's logo on a white chip (ADR-0022): logos are usually drawn for paper,
 * so this keeps them readable in dark mode. Olink Dispatch's own mark stays alone
 * at the top of the sidebar; the carrier's sits here, on the account side.
 */
function CarrierLogo({ src, height }: { src: string; height: number }) {
  return (
    <span className="shrink-0 inline-flex items-center rounded-md bg-white px-1.5 py-1 ring-1 ring-black/5">
      {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link, not a static asset */}
      <img src={src} alt="" className="block w-auto object-contain" style={{ height, maxWidth: height * 4 }} />
    </span>
  )
}

const THEMES: { key: Theme; label: string; Icon: typeof Moon }[] = [
  { key: 'dark',   label: 'Dark',   Icon: Moon },
  { key: 'light',  label: 'Light',  Icon: Sun },
  { key: 'system', label: 'System', Icon: Monitor },
]

/** Round hairline icon button — the Kintale gear. */
const roundBtn =
  'relative w-9 h-9 rounded-full border border-border bg-card/40 flex items-center justify-center text-t-muted hover:text-t-primary hover:bg-raised transition-colors shrink-0'

/**
 * Top bar (ADR-0017): calm like Kintale's — wordmark on phones, round hairline
 * buttons, nothing shouting. Desktop keeps search, alerts, appearance and the
 * account menu in view; phones fold appearance, language and sign-out into the
 * account menu so the bar holds five controls, not eight.
 */
export default function Header({ sidebarWidth, pendingApprovals = 0, pendingInbox = 0, onMenuToggle, isMobile = false, carrierName = '', carrierLogo = null }: HeaderProps) {
  const [theme, setTheme] = useState<Theme>('dark')
  const [user,  setUser]  = useState<string>('')
  const [open,  setOpen]  = useState<null | 'notifs' | 'theme' | 'account'>(null)
  const [searching, setSearching] = useState(false)
  const { lang, setLang } = useLang()
  const barRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const saved = (localStorage.getItem('olink_theme') as Theme) || 'dark'
    setTheme(saved)
    applyTheme(saved)
    setUser(localStorage.getItem('olink_user') || 'Operator')
  }, [])

  // Close menus on outside click or Escape.
  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (barRef.current && !barRef.current.contains(e.target as Node)) setOpen(null) }
    const onKey  = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [])

  // ⌘K / Ctrl+K anywhere, or "/" when not typing in a field, opens search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) { e.preventDefault(); setSearching(s => !s) }
      else if (e.key === '/' && !typing) { e.preventDefault(); setSearching(true) }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  function selectTheme(th: Theme) {
    setTheme(th)
    applyTheme(th)
    setOpen(null)
  }

  function logout() {
    localStorage.removeItem('olink_token')
    window.location.href = '/login'
  }

  const toggle = (m: 'notifs' | 'theme' | 'account') => setOpen(o => (o === m ? null : m))
  const totalNotifs = pendingApprovals + pendingInbox
  const initials = user.split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase() || 'OP'
  const ThemeIcon = THEMES.find(x => x.key === theme)?.Icon ?? Moon
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

  const choice = (on: boolean) => cn(
    'w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[15px] transition-colors',
    on ? 'bg-raised text-t-primary font-medium' : 'text-t-muted hover:bg-raised hover:text-t-primary',
  )

  const themeChoices = (
    <div className="p-1">
      <p className="eyebrow px-2.5 pt-2 pb-1.5">{t('Appearance')}</p>
      {THEMES.map(({ key, label, Icon }) => (
        <button key={key} type="button" onClick={() => selectTheme(key)} className={choice(theme === key)}>
          <Icon size={15} className={theme === key ? 'text-accent' : 'text-t-subtle'} />
          {t(label) /* i18n-ok: Dark / Light / System are in common.json */}
          {theme === key && <span className="ml-auto w-1.5 h-1.5 rounded-full bg-accent" />}
        </button>
      ))}
    </div>
  )

  const langChoices = (
    <div className="p-1">
      <p className="eyebrow px-2.5 pt-2 pb-1.5">{t('Language')}</p>
      {LANGS.map(({ key, label }) => (
        <button key={key} type="button" lang={key} onClick={() => { setOpen(null); setLang(key) }} className={choice(lang === key)}>
          <Languages size={15} className={lang === key ? 'text-accent' : 'text-t-subtle'} />
          {label}
          {lang === key && <span className="ml-auto w-1.5 h-1.5 rounded-full bg-accent" />}
        </button>
      ))}
    </div>
  )

  const menu = 'absolute right-0 top-full mt-2 bg-bg border border-border rounded-2xl shadow-2xl z-[9999] overflow-hidden'

  return (
    <>
      <header
        ref={barRef}
        className="fixed top-0 right-0 h-14 bg-bg/70 backdrop-blur-md border-b border-border/70 flex items-center justify-between gap-3 px-4 md:px-6 z-[9997] transition-all duration-250"
        style={{ left: sidebarWidth }}
      >
        {/* Left: menu + wordmark on phones, search on desktop */}
        <div className="flex items-center gap-3 min-w-0">
          {isMobile && (
            <>
              <button type="button" onClick={onMenuToggle} aria-label={t('Open navigation')} className={roundBtn}>
                <Menu size={16} />
              </button>
              <Link href="/dashboard" aria-label="Olink Dispatch" className="flex items-center"><Logo variant="line" height={22} alt="" /></Link>
            </>
          )}
          <button
            type="button"
            onClick={() => setSearching(true)}
            className="hidden md:flex items-center gap-2 h-9 w-72 rounded-full border border-border bg-card/40 px-4 hover:border-subtle transition-colors text-left"
          >
            <Search size={14} className="text-t-subtle" />
            <span className="text-[14.5px] text-t-subtle">{t('Search loads, drivers…')}</span>
            <kbd className="ml-auto text-[12px] text-t-subtle font-mono">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
          </button>
        </div>

        {/* Right */}
        <div className="flex items-center gap-2">
          {isMobile && (
            <button type="button" onClick={() => setSearching(true)} aria-label={t('Search')} className={roundBtn}>
              <Search size={15} />
            </button>
          )}

          {/* The carrier's own logo and name, on wide screens. Phones show it in the account menu. */}
          {!isMobile && carrierLogo && (
            <div
              data-testid="carrier-badge"
              title={carrierName || undefined}
              className="hidden lg:flex items-center gap-2.5 h-9 pr-3 mr-1 border-r border-border/70"
            >
              <CarrierLogo src={carrierLogo} height={20} />
              {carrierName && <span className="text-[14px] font-medium text-t-muted max-w-[180px] truncate">{carrierName}</span>}
            </div>
          )}

          {/* Alerts */}
          <div className="relative">
            <button type="button" onClick={() => toggle('notifs')} aria-label={totalNotifs > 0 ? t('Notifications, {n} new', { n: totalNotifs }) : t('Notifications')} className={roundBtn}>
              <Bell size={15} />
              {totalNotifs > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] flex items-center justify-center bg-accent text-accent-ink text-[11.5px] font-semibold rounded-full px-1">
                  {totalNotifs}
                </span>
              )}
            </button>
            {open === 'notifs' && (
              <div className={cn(menu, 'w-80 max-w-[calc(100vw-2rem)]')}>
                <p className="eyebrow px-4 pt-4 pb-2">{t('Notifications')}</p>
                {totalNotifs === 0 ? (
                  <p className="px-4 pb-5 text-[14.5px] text-t-muted">{t('Nothing new. Approvals and broker emails that need you show up here.')}</p>
                ) : (
                  <div className="divide-y divide-border">
                    {pendingApprovals > 0 && (
                      <Link href="/approvals" onClick={() => setOpen(null)} className="flex items-start gap-3 px-4 py-3 hover:bg-raised transition-colors">
                        <span className="w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0" style={{ color: tone.warning, background: alpha(tone.warning, 0.15) }}>
                          <CheckSquare size={15} />
                        </span>
                        <span>
                          <span className="block text-[15px] font-medium text-t-primary">
                            {pendingApprovals > 1 ? t('{n} replies waiting for you', { n: pendingApprovals }) : t('1 reply waiting for you')}
                          </span>
                          <span className="block text-[13.5px] text-t-subtle mt-0.5">{t('Drafted by the assistant, not sent yet')}</span>
                        </span>
                      </Link>
                    )}
                    {pendingInbox > 0 && (
                      <Link href="/inbox" onClick={() => setOpen(null)} className="flex items-start gap-3 px-4 py-3 hover:bg-raised transition-colors">
                        <span className="w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0" style={{ color: tone.info, background: alpha(tone.info, 0.15) }}>
                          <Mail size={15} />
                        </span>
                        <span>
                          <span className="block text-[15px] font-medium text-t-primary">
                            {pendingInbox > 1 ? t('{n} new broker emails', { n: pendingInbox }) : t('1 new broker email')}
                          </span>
                          <span className="block text-[13.5px] text-t-subtle mt-0.5">{t('In the inbox')}</span>
                        </span>
                      </Link>
                    )}
                  </div>
                )}
                <Link href="/inbox" onClick={() => setOpen(null)} className="block px-4 py-3 border-t border-border text-[14px] text-accent hover:underline">
                  {t('Open the inbox ›')}
                </Link>
              </div>
            )}
          </div>

          {/* Appearance + language — their own button on desktop */}
          {!isMobile && (
            <div className="relative">
              <button type="button" onClick={() => toggle('theme')} aria-label={t('Appearance and language')} title={t('Appearance and language')} className={roundBtn}>
                <ThemeIcon size={15} />
              </button>
              {open === 'theme' && (
                <div className={cn(menu, 'w-52')}>
                  {themeChoices}
                  <div className="border-t border-border">{langChoices}</div>
                </div>
              )}
            </div>
          )}

          {/* Account */}
          <div className="relative">
            <button
              type="button"
              onClick={() => toggle('account')}
              className="flex items-center gap-2 h-9 rounded-full border border-border bg-card/40 pl-1 pr-1 md:pr-3.5 hover:bg-raised transition-colors"
            >
              <span aria-hidden className="w-7 h-7 rounded-full bg-raised flex items-center justify-center text-[12px] font-semibold text-t-muted" style={{ boxShadow: `inset 0 0 0 1.5px ${alpha(tone.accent, 0.5)}` }}>
                {initials}
              </span>
              {/* The name is the button's name everywhere; on phone it's read out but not shown. */}
              <span className="sr-only md:not-sr-only md:block text-[14.5px] font-medium text-t-primary max-w-[160px] truncate">{user}</span>
              <span className="sr-only">{user ? `, ${t('Account')}` : t('Account')}</span>
            </button>
            {open === 'account' && (
              <div className={cn(menu, 'w-60')}>
                {(carrierLogo || carrierName) && (
                  <div data-testid="carrier-account" className="flex flex-col items-start gap-2 px-4 pt-4 pb-3 border-b border-border">
                    {carrierLogo && <CarrierLogo src={carrierLogo} height={26} />}
                    {carrierName && <p className="text-[14px] text-t-muted leading-snug break-words">{carrierName}</p>}
                  </div>
                )}
                <div className="px-4 pt-4 pb-3 border-b border-border">
                  <p className="text-[15px] font-medium text-t-primary truncate">{user}</p>
                  <Link href="/settings" onClick={() => setOpen(null)} className="text-[13.5px] text-accent hover:underline">{t('Account settings ›')}</Link>
                </div>
                {isMobile && <div className="border-b border-border">{themeChoices}</div>}
                {isMobile && <div className="border-b border-border">{langChoices}</div>}
                <button type="button" onClick={logout} className="w-full flex items-center gap-2.5 px-4 py-3 text-[15px] text-t-muted hover:bg-raised hover:text-danger transition-colors">
                  <LogOut size={15} /> {t('Sign out')}
                </button>
              </div>
            )}
          </div>
        </div>
      </header>
      <CommandPalette open={searching} onClose={() => setSearching(false)} />
    </>
  )
}
