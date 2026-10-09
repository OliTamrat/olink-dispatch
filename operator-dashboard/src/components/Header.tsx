'use client'

import { Search, Sun, Moon, Monitor, Bell, LogOut, CheckSquare, Mail, Menu } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { tone, alpha } from '@/lib/palette'

type Theme = 'dark' | 'light' | 'system'

function applyTheme(t: Theme) {
  const dark = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
  localStorage.setItem('olink_theme', t)
}

interface HeaderProps {
  sidebarWidth: number
  pendingApprovals?: number
  pendingInbox?: number
  onMenuToggle?: () => void
  isMobile?: boolean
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
 * account menu in view; phones fold appearance and sign-out into the account
 * menu so the bar holds four controls, not seven.
 */
export default function Header({ sidebarWidth, pendingApprovals = 0, pendingInbox = 0, onMenuToggle, isMobile = false }: HeaderProps) {
  const [theme, setTheme] = useState<Theme>('dark')
  const [user,  setUser]  = useState<string>('')
  const [open,  setOpen]  = useState<null | 'notifs' | 'theme' | 'account'>(null)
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

  function selectTheme(t: Theme) {
    setTheme(t)
    applyTheme(t)
    setOpen(null)
  }

  function logout() {
    localStorage.removeItem('olink_token')
    window.location.href = '/login'
  }

  const toggle = (m: 'notifs' | 'theme' | 'account') => setOpen(o => (o === m ? null : m))
  const totalNotifs = pendingApprovals + pendingInbox
  const initials = user.split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase() || 'OP'
  const ThemeIcon = THEMES.find(t => t.key === theme)?.Icon ?? Moon

  const themeChoices = (
    <div className="p-1">
      <p className="eyebrow px-2.5 pt-2 pb-1.5">Appearance</p>
      {THEMES.map(({ key, label, Icon }) => (
        <button
          key={key}
          type="button"
          onClick={() => selectTheme(key)}
          className={cn(
            'w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[15px] transition-colors',
            theme === key ? 'bg-raised text-t-primary font-medium' : 'text-t-muted hover:bg-raised hover:text-t-primary',
          )}
        >
          <Icon size={15} className={theme === key ? 'text-accent' : 'text-t-subtle'} />
          {label}
          {theme === key && <span className="ml-auto w-1.5 h-1.5 rounded-full bg-accent" />}
        </button>
      ))}
    </div>
  )

  const menu = 'absolute right-0 top-full mt-2 bg-bg border border-border rounded-2xl shadow-2xl z-[9999] overflow-hidden'

  return (
    <header
      ref={barRef}
      className="fixed top-0 right-0 h-14 bg-bg/70 backdrop-blur-md border-b border-border/70 flex items-center justify-between gap-3 px-4 md:px-6 z-[9997] transition-all duration-250"
      style={{ left: sidebarWidth }}
    >
      {/* Left: menu + wordmark on phones, search on desktop */}
      <div className="flex items-center gap-3 min-w-0">
        {isMobile && (
          <>
            <button type="button" onClick={onMenuToggle} aria-label="Open navigation" className={roundBtn}>
              <Menu size={16} />
            </button>
            <Link href="/dashboard" className="font-display text-[24px] leading-none text-t-primary">Olink</Link>
          </>
        )}
        <div className="hidden md:flex items-center gap-2 h-9 w-72 rounded-full border border-border bg-card/40 px-4 cursor-pointer hover:border-subtle transition-colors">
          <Search size={14} className="text-t-subtle" />
          <span className="text-[14.5px] text-t-subtle">Search loads, drivers…</span>
          <kbd className="ml-auto text-[12px] text-t-subtle font-mono">⌘K</kbd>
        </div>
      </div>

      {/* Right */}
      <div className="flex items-center gap-2">
        {/* Alerts */}
        <div className="relative">
          <button type="button" onClick={() => toggle('notifs')} aria-label="Notifications" className={roundBtn}>
            <Bell size={15} />
            {totalNotifs > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] flex items-center justify-center bg-accent text-accent-ink text-[11.5px] font-semibold rounded-full px-1">
                {totalNotifs}
              </span>
            )}
          </button>
          {open === 'notifs' && (
            <div className={cn(menu, 'w-80')}>
              <p className="eyebrow px-4 pt-4 pb-2">Notifications</p>
              {totalNotifs === 0 ? (
                <p className="px-4 pb-5 text-[14.5px] text-t-muted">Nothing new. Approvals and broker emails that need you show up here.</p>
              ) : (
                <div className="divide-y divide-border">
                  {pendingApprovals > 0 && (
                    <Link href="/approvals" onClick={() => setOpen(null)} className="flex items-start gap-3 px-4 py-3 hover:bg-raised transition-colors">
                      <span className="w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0" style={{ color: tone.warning, background: alpha(tone.warning, 0.15) }}>
                        <CheckSquare size={15} />
                      </span>
                      <span>
                        <span className="block text-[15px] font-medium text-t-primary">{pendingApprovals} {pendingApprovals > 1 ? 'replies' : 'reply'} waiting for you</span>
                        <span className="block text-[13.5px] text-t-subtle mt-0.5">Drafted by the assistant, not sent yet</span>
                      </span>
                    </Link>
                  )}
                  {pendingInbox > 0 && (
                    <Link href="/inbox" onClick={() => setOpen(null)} className="flex items-start gap-3 px-4 py-3 hover:bg-raised transition-colors">
                      <span className="w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0" style={{ color: tone.info, background: alpha(tone.info, 0.15) }}>
                        <Mail size={15} />
                      </span>
                      <span>
                        <span className="block text-[15px] font-medium text-t-primary">{pendingInbox} new broker {pendingInbox > 1 ? 'emails' : 'email'}</span>
                        <span className="block text-[13.5px] text-t-subtle mt-0.5">In the inbox</span>
                      </span>
                    </Link>
                  )}
                </div>
              )}
              <Link href="/inbox" onClick={() => setOpen(null)} className="block px-4 py-3 border-t border-border text-[14px] text-accent hover:underline">
                Open the inbox ›
              </Link>
            </div>
          )}
        </div>

        {/* Appearance — its own button on desktop */}
        {!isMobile && (
          <div className="relative">
            <button type="button" onClick={() => toggle('theme')} aria-label="Appearance" title="Appearance" className={roundBtn}>
              <ThemeIcon size={15} />
            </button>
            {open === 'theme' && <div className={cn(menu, 'w-48')}>{themeChoices}</div>}
          </div>
        )}

        {/* Account */}
        <div className="relative">
          <button
            type="button"
            onClick={() => toggle('account')}
            aria-label="Account"
            className="flex items-center gap-2 h-9 rounded-full border border-border bg-card/40 pl-1 pr-1 md:pr-3.5 hover:bg-raised transition-colors"
          >
            <span className="w-7 h-7 rounded-full bg-raised flex items-center justify-center text-[12px] font-semibold text-t-muted" style={{ boxShadow: `inset 0 0 0 1.5px ${alpha(tone.accent, 0.5)}` }}>
              {initials}
            </span>
            <span className="hidden md:block text-[14.5px] font-medium text-t-primary max-w-[160px] truncate">{user}</span>
          </button>
          {open === 'account' && (
            <div className={cn(menu, 'w-60')}>
              <div className="px-4 pt-4 pb-3 border-b border-border">
                <p className="text-[15px] font-medium text-t-primary truncate">{user}</p>
                <Link href="/settings" onClick={() => setOpen(null)} className="text-[13.5px] text-accent hover:underline">Account settings ›</Link>
              </div>
              {isMobile && <div className="border-b border-border">{themeChoices}</div>}
              <button type="button" onClick={logout} className="w-full flex items-center gap-2.5 px-4 py-3 text-[15px] text-t-muted hover:bg-raised hover:text-danger transition-colors">
                <LogOut size={15} /> Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
