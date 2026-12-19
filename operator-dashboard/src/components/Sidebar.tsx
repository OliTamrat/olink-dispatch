'use client'

import { useEffect, useState } from 'react'
import { t } from '@/lib/i18n'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  LayoutDashboard, Inbox, CheckSquare, Truck, Users,
  Map, BarChart3, Settings, HelpCircle, ChevronLeft, Receipt, Search,
  Wifi, ClipboardList, AlertCircle, Fuel, Building2, FileText, Container,
  TrendingUp, Wrench, CalendarClock,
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
    ],
  },
]

const BOTTOM = [
  { href: '/settings', icon: Settings,   label: 'Settings' },
  { href: '/support',  icon: HelpCircle, label: 'Support' },
]

interface SidebarProps {
  collapsed: boolean
  onToggle: () => void
  counts?: { inbox?: number; approvals?: number }
  carrierName?: string
  isMobile?: boolean
  mobileOpen?: boolean
  onMobileClose?: () => void
  /** Hides pages the server won't show this role (profit). Unknown: shown, the page explains. */
  role?: StaffRole | null
}

export default function Sidebar({ collapsed, onToggle, counts = {}, carrierName = '', isMobile = false, mobileOpen = false, onMobileClose, role = null }: SidebarProps) {
  const path = usePathname()
  // The panel deepens its glow once the page under it is scrolled.
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])

  return (
    <aside
      data-scrolled={scrolled}
      className={cn(
        'fixed flex flex-col z-[9996] glass-rail',
        isMobile
          ? cn('left-0 top-0 h-[100dvh] w-[232px] rounded-r-[22px] transition-transform duration-250', mobileOpen ? 'translate-x-0' : '-translate-x-full')
          : cn('left-3 top-3 h-[calc(100dvh-24px)] rounded-[22px]', collapsed ? 'w-[68px]' : 'w-[232px]')
      )}
    >
      {/* Wordmark */}
      <div className={cn('flex items-center gap-3 h-16 shrink-0', collapsed ? 'justify-center px-0' : 'px-5')}>
        {collapsed ? (
          <Logo variant="icon" height={26} />
        ) : (
          <div className="min-w-0">
            <Logo variant="line" height={22} />
            <p className="eyebrow mt-1.5 truncate">{carrierName || t('Carrier ops')}</p>
          </div>
        )}
      </div>

      {/* Nav */}
      <nav className="flex-1 min-h-0 px-2.5 pb-6 overflow-y-auto overscroll-contain [mask-image:linear-gradient(to_bottom,black_calc(100%-28px),transparent)]">
        {SECTIONS.map((section) => (
          <div key={section.title} className="mt-2.5">
            {!collapsed && <p className="eyebrow px-3 pb-1.5">{t(section.title) /* i18n-ok */}</p>}
            <div className={cn('space-y-0.5', collapsed && 'flex flex-col items-center')}>
              {section.items.filter(it => !it.roles || !role || it.roles.includes(role)).map(({ href, icon: Icon, label, badge }, i) => {
                const active = path === href || path.startsWith(href + '/')
                const count  = badge ? (href === '/inbox' ? counts.inbox : counts.approvals) : undefined
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={isMobile ? onMobileClose : undefined}
                    aria-current={active ? 'page' : undefined}
                    aria-label={collapsed ? t(label) /* i18n-ok */ : undefined}
                    title={collapsed ? t(label) /* i18n-ok */ : undefined}
                    style={{ '--i': i } as React.CSSProperties}
                    className={cn(
                      'rail-item flex items-center gap-3 text-[15px] font-medium transition-colors duration-150 group relative',
                      collapsed ? 'justify-center w-10 h-10 rounded-full' : 'h-9 px-3 rounded-xl',
                      active
                        ? (collapsed ? 'bg-accent text-accent-ink' : 'bg-accent/[0.14] text-t-primary shadow-[inset_0_0_0_1px_rgb(var(--accent)/0.30)]')
                        : 'text-t-subtle hover:bg-raised/80 hover:text-t-primary'
                    )}
                  >
                    <Icon size={collapsed ? 18 : 16} strokeWidth={1.8} className={cn('shrink-0', active ? (collapsed ? 'text-accent-ink' : 'text-accent') : 'text-t-subtle group-hover:text-t-primary')} />
                    {!collapsed && (
                      <>
                        <span className="flex-1 truncate">{t(label) /* i18n-ok: nav labels are in common.json */}</span>
                        {count !== undefined && count > 0 && (
                          <span className="text-[12px] font-semibold bg-accent text-accent-ink min-w-[20px] h-[20px] px-1.5 rounded-full leading-[20px] text-center tabular-nums">
                            {count}
                          </span>
                        )}
                      </>
                    )}
                    {collapsed && count !== undefined && count > 0 && (
                      <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-warning rounded-full ring-2 ring-card" />
                    )}
                  </Link>
                )
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* AI status */}
      {!collapsed && (
        <div className="mx-3 mb-3 px-3 py-2 rounded-xl border border-border bg-raised/50 flex items-center gap-2" title={t('Reads broker email and drafts replies for approval.')}>
          <span className="w-1.5 h-1.5 rounded-full bg-success ai-dot" />
          <span className="text-[14px] text-t-muted">{t('AI replies running')}</span>
        </div>
      )}

      {/* Bottom nav */}
      <div className={cn('px-2.5 py-2 border-t border-border space-y-0.5', collapsed && 'flex flex-col items-center')}>
        {BOTTOM.map(({ href, icon: Icon, label }) => (
          <Link
            key={href}
            href={href}
            onClick={isMobile ? onMobileClose : undefined}
            aria-label={collapsed ? t(label) /* i18n-ok */ : undefined}
            title={collapsed ? t(label) /* i18n-ok */ : undefined}
            className={cn('flex items-center gap-3 text-[15px] text-t-subtle hover:bg-raised/80 hover:text-t-primary transition-colors',
              collapsed ? 'justify-center w-10 h-10 rounded-full' : 'h-9 px-3 rounded-xl')}
          >
            <Icon size={15} className="shrink-0" />
            {!collapsed && <span>{t(label) /* i18n-ok */}</span>}
          </Link>
        ))}

        {/* Collapse toggle */}
        <button
          onClick={onToggle}
          aria-label={collapsed ? t('Expand') : undefined}
          title={collapsed ? t('Expand') : undefined}
          className={cn('flex items-center gap-3 text-[15px] text-t-subtle hover:bg-raised/80 hover:text-t-primary transition-colors',
            collapsed ? 'justify-center w-10 h-10 rounded-full' : 'w-full h-9 px-3 rounded-xl')}
        >
          <ChevronLeft size={15} className={cn('shrink-0 transition-transform duration-250', collapsed && 'rotate-180')} />
          {!collapsed && <span>{t('Collapse')}</span>}
        </button>
      </div>
    </aside>
  )
}
