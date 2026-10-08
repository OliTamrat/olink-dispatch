'use client'

import { Search, Sun, Moon, Monitor, Bell, LogOut, CheckSquare, Mail, X, Menu } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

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

export default function Header({ sidebarWidth, pendingApprovals = 0, pendingInbox = 0, onMenuToggle, isMobile = false }: HeaderProps) {
  const [theme,        setTheme]        = useState<Theme>('dark')
  const [user,         setUser]         = useState<string>('')
  const [showTheme,    setShowTheme]    = useState(false)
  const [showNotifs,   setShowNotifs]   = useState(false)
  const themeRef  = useRef<HTMLDivElement>(null)
  const notifRef  = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const saved = (localStorage.getItem('olink_theme') as Theme) || 'dark'
    setTheme(saved)
    applyTheme(saved)
    setUser(localStorage.getItem('olink_user') || 'Operator')
  }, [])

  // Close dropdowns on outside click
  useEffect(() => {
    function handler(e: MouseEvent) {
      if (themeRef.current && !themeRef.current.contains(e.target as Node)) setShowTheme(false)
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) setShowNotifs(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  function selectTheme(t: Theme) {
    setTheme(t)
    applyTheme(t)
    setShowTheme(false)
  }

  function logout() {
    localStorage.removeItem('olink_token')
    window.location.href = '/login'
  }

  const totalNotifs = pendingApprovals + pendingInbox

  const THEMES: { key: Theme; label: string; icon: React.ReactNode }[] = [
    { key: 'dark',   label: 'Dark',   icon: <Moon size={13} /> },
    { key: 'light',  label: 'Light',  icon: <Sun size={13} /> },
    { key: 'system', label: 'System', icon: <Monitor size={13} /> },
  ]

  return (
    <header
      className="fixed top-0 right-0 h-12 bg-bg/80 backdrop-blur border-b border-border flex items-center justify-between px-4 z-[9997] transition-all duration-250"
      style={{ left: sidebarWidth }}
    >
      {/* Left: hamburger (mobile) + search */}
      <div className="flex items-center gap-2 min-w-0">
        {isMobile && (
          <button
            onClick={onMenuToggle}
            className="p-2 rounded hover:bg-raised transition-colors text-t-muted hover:text-t-primary shrink-0"
          >
            <Menu size={16} />
          </button>
        )}
        <div className="hidden md:flex items-center gap-2 bg-raised border border-border rounded px-3 py-1.5 w-64 cursor-pointer hover:border-subtle transition-colors shrink-0">
          <Search size={13} className="text-t-subtle" />
          <span className="text-[14.5px] text-t-subtle">Search loads, drivers…</span>
          <kbd className="ml-auto text-[11.5px] text-t-subtle border border-border rounded px-1 py-0.5 font-mono">⌘K</kbd>
        </div>
        {isMobile && (
          <button className="p-2 rounded hover:bg-raised transition-colors text-t-muted hover:text-t-primary shrink-0">
            <Search size={15} />
          </button>
        )}
      </div>

      {/* Right */}
      <div className="flex items-center gap-1">

        {/* ── Notifications ── */}
        <div ref={notifRef} className="relative">
          <button
            onClick={() => { setShowNotifs(v => !v); setShowTheme(false) }}
            className="relative p-2 rounded hover:bg-raised transition-colors text-t-muted hover:text-t-primary"
          >
            <Bell size={15} />
            {totalNotifs > 0 && (
              <span className="absolute top-1 right-1 min-w-[14px] h-[14px] flex items-center justify-center bg-accent text-accent-ink text-[11px] font-bold rounded-full px-0.5">
                {totalNotifs}
              </span>
            )}
          </button>

          {showNotifs && (
            <div className="absolute right-0 top-full mt-1.5 w-80 bg-card border border-border rounded-lg shadow-2xl z-[9999] animate-fade-in overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3 border-b border-border">
                <p className="text-[14.5px] font-semibold text-t-primary">Notifications</p>
                <button onClick={() => setShowNotifs(false)} className="text-t-subtle hover:text-t-primary transition-colors">
                  <X size={13} />
                </button>
              </div>

              <div className="max-h-72 overflow-y-auto">
                {totalNotifs === 0 ? (
                  <div className="px-4 py-8 text-center">
                    <Bell size={20} className="text-t-subtle opacity-30 mx-auto mb-2" />
                    <p className="text-[13.5px] text-t-subtle">No new notifications</p>
                  </div>
                ) : (
                  <div className="divide-y divide-border/50">
                    {pendingApprovals > 0 && (
                      <a href="/approvals" onClick={() => setShowNotifs(false)}
                        className="flex items-start gap-3 px-4 py-3 hover:bg-raised transition-colors">
                        <div className="w-7 h-7 rounded bg-idle/10 border border-idle/20 flex items-center justify-center shrink-0 mt-0.5">
                          <CheckSquare size={13} className="text-idle" />
                        </div>
                        <div>
                          <p className="text-[13.5px] font-semibold text-t-primary">
                            {pendingApprovals} approval{pendingApprovals > 1 ? 's' : ''} waiting
                          </p>
                          <p className="text-[12.5px] text-t-subtle mt-0.5">AI-drafted replies need your review</p>
                        </div>
                      </a>
                    )}
                    {pendingInbox > 0 && (
                      <a href="/inbox" onClick={() => setShowNotifs(false)}
                        className="flex items-start gap-3 px-4 py-3 hover:bg-raised transition-colors">
                        <div className="w-7 h-7 rounded bg-critical/10 border border-critical/20 flex items-center justify-center shrink-0 mt-0.5">
                          <Mail size={13} className="text-critical" />
                        </div>
                        <div>
                          <p className="text-[13.5px] font-semibold text-t-primary">
                            {pendingInbox} unread email{pendingInbox > 1 ? 's' : ''}
                          </p>
                          <p className="text-[12.5px] text-t-subtle mt-0.5">New broker threads need attention</p>
                        </div>
                      </a>
                    )}
                  </div>
                )}
              </div>

              <div className="px-4 py-2.5 border-t border-border">
                <a href="/inbox" onClick={() => setShowNotifs(false)}
                  className="text-[12.5px] text-cyan hover:text-cyan-dim transition-colors">
                  View all activity →
                </a>
              </div>
            </div>
          )}
        </div>

        {/* ── Theme picker ── */}
        <div ref={themeRef} className="relative">
          <button
            onClick={() => { setShowTheme(v => !v); setShowNotifs(false) }}
            className={cn(
              'p-2 rounded hover:bg-raised transition-colors text-t-muted hover:text-t-primary',
              showTheme && 'bg-raised text-t-primary'
            )}
            title="Appearance"
          >
            {theme === 'dark' ? <Moon size={14} /> : theme === 'light' ? <Sun size={14} /> : <Monitor size={14} />}
          </button>

          {showTheme && (
            <div className="absolute right-0 top-full mt-1.5 w-44 bg-card border border-border rounded-lg shadow-2xl z-[9999] animate-fade-in p-1">
              <p className="text-[11.5px] font-bold uppercase tracking-wider text-t-subtle px-2.5 py-1.5">Appearance</p>
              {THEMES.map(t => (
                <button
                  key={t.key}
                  onClick={() => selectTheme(t.key)}
                  className={cn(
                    'w-full flex items-center gap-2.5 px-2.5 py-2 rounded text-[14.5px] transition-colors',
                    theme === t.key
                      ? 'bg-raised text-t-primary font-medium'
                      : 'text-t-muted hover:bg-raised hover:text-t-primary'
                  )}
                >
                  <span className={theme === t.key ? 'text-cyan' : 'text-t-subtle'}>{t.icon}</span>
                  {t.label}
                  {theme === t.key && (
                    <span className="ml-auto w-1.5 h-1.5 rounded-full bg-cyan" />
                  )}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Divider */}
        <div className="w-px h-5 bg-border mx-1" />

        {/* Avatar + logout */}
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-full bg-cyan/20 border border-cyan/30 flex items-center justify-center text-[11.5px] font-bold text-cyan">
            {user.slice(0, 2).toUpperCase() || 'OP'}
          </div>
          <span className="text-[13.5px] text-t-muted hidden md:block">{user}</span>
          <button
            onClick={logout}
            className="p-1.5 rounded hover:bg-raised transition-colors text-t-subtle hover:text-critical"
            title="Sign out"
          >
            <LogOut size={13} />
          </button>
        </div>
      </div>
    </header>
  )
}
