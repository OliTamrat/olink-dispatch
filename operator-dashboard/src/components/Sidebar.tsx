'use client'

import { useEffect, useState } from 'react'
import { t } from '@/lib/i18n'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  LayoutDashboard, Inbox, CheckSquare, Truck, Users,
  Map, BarChart3, Settings, HelpCircle, ChevronLeft, Receipt, Search,
  Wifi, ClipboardList, AlertCircle, Fuel, Building2, FileText, Container,
  TrendingUp, Wrench, CalendarClock, ChevronDown, Plus, Radar, 
} from 'lucide-react'
import type { StaffRole } from '@/lib/api'
import { cn } from '@/lib/utils'
import Logo from '@/components/Logo'

// Same order as the mobile apps (ADR-0017): the work first, the tools after.
type NavItem = { href: string; icon: typeof LayoutDashboard; label: string; badge?: boolean; roles?: StaffRole[] }
const SECTIONS: { title: string; items: NavItem[] }[] = [
  {
    title: 'Dispatch',
    items: [
      { href: '/dashboard',  icon: LayoutDashboard, label: 'Home' },
      { href: '/approvals',  icon: CheckSquare,     label: 'Approvals', badge: true },
      { href: '/inbox',      icon: Inbox,           label: 'Inbox',     badge: true },
      { href: '/loads',      icon: Truck,           label: 'Loads' },
      { href: '/find-loads', icon: Search,          label: 'Find loads' },
      { href: '/brokers',    icon: Building2,       label: 'Brokers' },
    ],
  },
  {
    title: 'Fleet',
    items: [
      { href: '/drivers',   icon: Users,   label: 'Drivers' },
      { href: '/equipment', icon: Container, label: 'Trucks & trailers' },
      { href: '/fleet-map', icon: Map,     label: 'Fleet map' },
      { href: '/payroll',   icon: Receipt, label: 'Payroll' },
      { href: '/billing',   icon: FileText, label: 'Billing' },
      { href: '/profit',    icon: TrendingUp, label: 'Profit', roles: ['owner', 'accountant'] },
      { href: '/maintenance', icon: Wrench, label: 'Service log' },
      { href: '/renewals',  icon: CalendarClock, label: 'Renewals' },
    ],
  },
  {
    title: 'Tools',
    items: [
      { href: '/analytics',     icon: BarChart3,     label: 'Analytics' },
      { href: '/eld',           icon: Wifi,          label: 'ELD' },
      { href: '/ifta',          icon: Fuel,          label: 'IFTA' },
      { href: '/audit',         icon: ClipboardList, label: 'Audit log' },
      { href: '/failed-emails', icon: AlertCircle,   label: 'Failed emails' },
      { href: '/support',       icon: HelpCircle,    label: 'Support' },
    ],
  },
]

const BOTTOM = [
  { href: '/settings', icon: Settings,   label: 'Settings' },
]

interface SidebarProps {
  collapsed: boolean
  onToggle: () => void
  counts?: { inbox?: number; approvals?: number }
  carrierName?: string
  userName?: string
  userEmail?: string
  isMobile?: boolean
  mobileOpen?: boolean
  onMobileClose?: () => void
  /** Hides pages the server won't show this role (profit). Unknown: shown, the page explains. */
  role?: StaffRole | null
}

/** Opens the same search as Ctrl K in the top bar. */
function openSearch() {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, metaKey: true, bubbles: true }))
}

/**
 * The sidebar (Breeze proposal): a frosted panel floating 16px in from the window.
 * Each page is a pill; the open page turns into a solid tab that runs into the
 * rail on the right, which holds the quick actions and the page's name. Fleet
 * and Tools fold away like the reference's groups. Collapsed, it becomes a column
 * of round icon buttons. The panel's glow deepens once the page is scrolled.
 */
export default function Sidebar({ collapsed, onToggle, counts = {}, carrierName = '', userName = '', userEmail = '', isMobile = false, mobileOpen = false, onMobileClose, role = null }: SidebarProps) {
  const path = usePathname()
  const narrow = collapsed && !isMobile
  const [scrolled, setScrolled] = useState(false)
  const [open, setOpen] = useState<Record<string, boolean>>({})

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])

  useEffect(() => {
    try { setOpen(JSON.parse(localStorage.getItem('olink_nav_groups') || '{}')) } catch { /* keep closed */ }
  }, [])
  function flip(title: string) {
    setOpen(o => {
      const n = { ...o, [title]: !o[title] }
      try { localStorage.setItem('olink_nav_groups', JSON.stringify(n)) } catch { /* fine */ }
      return n
    })
  }

  const isActive = (href: string) => path === href || path.startsWith(href + '/')
  const visible = (items: NavItem[]) => items.filter(it => !it.roles || !role || it.roles.includes(role))
  const current = [...SECTIONS.flatMap(s => s.items), ...BOTTOM.map(b => ({ ...b, icon: b.icon as NavItem['icon'] }))].find(i => isActive(i.href))
  const initials = (userName || 'Operator').split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase()
  const close = isMobile ? onMobileClose : undefined

  const item = ({ href, icon: Icon, label, badge }: NavItem, i: number, small = false) => {
    const active = isActive(href)
    const count = badge ? (href === '/inbox' ? counts.inbox : counts.approvals) : undefined
    const name = t(label) /* i18n-ok: nav labels are in common.json */
    if (narrow) {
      return (
        <Link key={href} href={href} aria-current={active ? 'page' : undefined} aria-label={name} title={name}
          style={{ '--i': i } as React.CSSProperties}
          className={cn('rail-item breeze-pill relative w-11 h-11 rounded-full flex items-center justify-center shrink-0', active && 'is-active')}>
          {active && <span aria-hidden className="absolute -left-2.5 w-1 h-1 rounded-full bg-t-primary" />}
          <Icon size={18} strokeWidth={1.8} />
          {count !== undefined && count > 0 && <span className="breeze-dot absolute top-1 right-1" />}
        </Link>
      )
    }
    return (
      <Link key={href} href={href} onClick={close} aria-current={active ? 'page' : undefined}
        style={{ '--i': i } as React.CSSProperties}
        className={cn('rail-item breeze-pill relative flex items-center gap-3 pl-4 pr-3 rounded-full text-[15px] font-medium',
          small ? 'h-10' : 'h-11', active ? 'is-active breeze-tab' : 'mr-3')}>
        <Icon size={17} strokeWidth={1.8} className="shrink-0" />
        <span className="flex-1 truncate">{name}</span>
        {count !== undefined && count > 0 && <span className="breeze-badge">{count}</span>}
      </Link>
    )
  }

  let n = 0
  return (
    <aside
      data-scrolled={scrolled}
      aria-label={t('Main navigation')}
      className={cn(
        'fixed z-[9996] breeze-panel flex',
        isMobile
          ? cn('left-3 top-3 bottom-3 w-[272px] max-w-[calc(100vw-24px)] transition-transform duration-300', mobileOpen ? 'translate-x-0' : '-translate-x-[110%]')
          : cn('left-4 top-4 bottom-4', narrow ? 'w-[76px]' : 'w-[272px]'),
      )}
    >
      {/* Main column */}
      <div className={cn('flex flex-col min-w-0 flex-1', narrow ? 'items-center px-0' : 'pl-3.5')}>
        {/* Brand and collapse */}
        <div className={cn('flex items-center gap-3 shrink-0', narrow ? 'flex-col pt-4 pb-2' : 'pt-5 pb-3 pr-3')}>
          <span className="breeze-orb w-11 h-11 rounded-full flex items-center justify-center shrink-0">
            <Logo variant="icon" height={20} alt="" />
          </span>
          {!narrow && (
            <div className="min-w-0 flex-1">
              <Logo variant="line" height={18} />
              <p className="text-[12.5px] text-t-subtle mt-1 truncate">{carrierName || t('Carrier ops')}</p>
            </div>
          )}
          {!isMobile && (
            <button type="button" onClick={onToggle} aria-label={narrow ? t('Expand') : t('Collapse')} title={narrow ? t('Expand') : t('Collapse')}
              className="breeze-pill w-8 h-8 rounded-full flex items-center justify-center shrink-0">
              <ChevronLeft size={15} className={cn('transition-transform duration-300', narrow && 'rotate-180')} />
            </button>
          )}
        </div>

        {/* Search */}
        {narrow ? (
          <button type="button" onClick={openSearch} aria-label={t('Search')} title={t('Search')} className="breeze-pill w-11 h-11 rounded-full flex items-center justify-center mt-1 mb-2 shrink-0">
            <Search size={17} />
          </button>
        ) : (
          <button type="button" onClick={() => { onMobileClose?.(); openSearch() }} className="breeze-pill mr-3 mt-1 mb-3 h-11 rounded-full flex items-center gap-2.5 px-4 text-left shrink-0">
            <Search size={15} className="text-t-subtle" />
            <span className="flex-1 text-[14.5px] text-t-subtle truncate">{t('Search')}</span>
            <kbd className="text-[11.5px] font-mono text-t-subtle rounded-md px-1.5 py-0.5 bg-raised/70">⌘K</kbd>
          </button>
        )}

        {/* Pages */}
        <nav className={cn('flex-1 min-h-0 overflow-y-auto overscroll-contain py-1 [scrollbar-width:none] [mask-image:linear-gradient(to_bottom,transparent,black_10px,black_calc(100%-24px),transparent)]',
          narrow ? 'flex flex-col items-center gap-2 w-full' : 'flex flex-col gap-2')}>
          {SECTIONS.map((section, si) => {
            const items = visible(section.items)
            const folds = si > 0
            const holdsActive = items.some(it => isActive(it.href))
            const shown = !folds || open[section.title] || holdsActive
            const title = t(section.title) /* i18n-ok */
            return (
              <div key={section.title} className={cn('flex flex-col gap-2', narrow && 'items-center')}>
                {folds && (narrow ? (
                  <button type="button" onClick={() => flip(section.title)} aria-expanded={shown} aria-label={title} title={title}
                    className="h-5 w-8 flex items-center justify-center text-t-subtle hover:text-t-primary">
                    <ChevronDown size={14} className={cn('transition-transform', !shown && '-rotate-90')} />
                  </button>
                ) : (
                  <button type="button" onClick={() => flip(section.title)} aria-expanded={shown}
                    className="breeze-pill mr-3 h-11 rounded-full flex items-center gap-3 pl-4 pr-3 text-[15px] font-medium text-left">
                    <span className="flex-1">{title}</span>
                    <span className="text-[12.5px] text-t-subtle tabular-nums">{items.length}</span>
                    <ChevronDown size={15} className={cn('transition-transform text-t-subtle', !shown && '-rotate-90')} />
                  </button>
                ))}
                {shown && items.map(it => item(it, n++, folds))}
              </div>
            )
          })}
        </nav>

        {/* Assistant status, like the reference's plan card */}
        {!narrow ? (
          <div className="breeze-card mr-3 mt-3 rounded-[20px] p-3 flex items-center gap-2.5 shrink-0" title={t('Reads broker email and drafts replies for approval.')}>
            <span className="breeze-ring w-9 h-9 rounded-full flex items-center justify-center shrink-0"><span className="w-2 h-2 rounded-full bg-success ai-dot" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-semibold text-t-primary truncate">{t('AI replies running')}</span>
              <span className="block text-[12.5px] text-t-subtle truncate">{t('Reads broker email and drafts replies for approval.')}</span>
            </span>
          </div>
        ) : (
          <span className="breeze-ring w-11 h-11 rounded-full flex items-center justify-center mt-2 shrink-0" title={t('AI replies running')}>
            <span className="w-2 h-2 rounded-full bg-success ai-dot" />
          </span>
        )}

        {/* You, settings and help */}
        <div className={cn('shrink-0 border-t border-border/70 mt-3', narrow ? 'w-full flex flex-col items-center gap-2 py-3' : 'mr-3 py-3 flex items-center gap-2.5')}>
          <Link href="/settings" onClick={close} aria-label={narrow ? t('Settings') : undefined} title={userEmail || undefined}
            className={cn('flex items-center gap-2.5 min-w-0', !narrow && 'flex-1')}>
            <span className="breeze-avatar w-10 h-10 rounded-full flex items-center justify-center text-[13.5px] font-bold shrink-0">{initials}</span>
            {!narrow && (
              <span className="min-w-0">
                <span className="block text-[14.5px] font-semibold text-t-primary truncate">{userName || t('Operator')}</span>
                <span className="block text-[12.5px] text-t-subtle truncate">{userEmail || carrierName}</span>
              </span>
            )}
          </Link>
          {BOTTOM.map(({ href, icon: Icon, label }) => (
            <Link key={href} href={href} onClick={close} aria-label={t(label) /* i18n-ok */} title={t(label) /* i18n-ok */}
              aria-current={isActive(href) ? 'page' : undefined}
              className={cn('breeze-pill w-9 h-9 rounded-full flex items-center justify-center shrink-0', isActive(href) && 'is-active')}>
              <Icon size={15} />
            </Link>
          ))}
        </div>
      </div>

      {/* Rail: quick actions and the open page's name */}
      {!narrow && (
        <div className="breeze-rail w-[58px] shrink-0 rounded-r-[30px] flex flex-col items-center gap-2.5 py-4">
          <Link href="/loads?new=1" onClick={close} aria-label={t('Create a load')} title={t('Create a load')}
            className="breeze-rail-primary w-10 h-10 rounded-[14px] flex items-center justify-center"><Plus size={18} /></Link>
          <Link href="/find-loads" onClick={close} aria-label={t('Find loads')} title={t('Find loads')}
            className="breeze-rail-btn w-10 h-10 rounded-full flex items-center justify-center"><Radar size={16} /></Link>
          <Link href="/approvals" onClick={close} aria-label={t('Approvals')} title={t('Approvals')}
            className="breeze-rail-btn w-10 h-10 rounded-full flex items-center justify-center relative">
            <CheckSquare size={16} />
            {(counts.approvals ?? 0) > 0 && <span className="breeze-dot absolute top-0.5 right-0.5" />}
          </Link>
          <span className="mt-auto pb-2 breeze-rail-label" aria-hidden>{current ? t(current.label) /* i18n-ok */ : ''}</span>
        </div>
      )}
      {narrow && <span className="sr-only">{current ? t(current.label) /* i18n-ok */ : ''}</span>}
    </aside>
  )
}
