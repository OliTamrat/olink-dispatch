'use client'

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
  /** The carrier's own logo (a signed link), shown small beside its name. Olink's mark stays. */
  carrierLogo?: string | null
  isMobile?: boolean
  mobileOpen?: boolean
  onMobileClose?: () => void
  /** Hides pages the server won't show this role (profit). Unknown: shown, the page explains. */
  role?: StaffRole | null
}

export default function Sidebar({ collapsed, onToggle, counts = {}, carrierName = '', carrierLogo = null, isMobile = false, mobileOpen = false, onMobileClose, role = null }: SidebarProps) {
  const path = usePathname()

  return (
    <aside
      className={cn(
        'fixed left-0 top-0 h-[100dvh] flex flex-col border-r border-border bg-bg/95 backdrop-blur z-[9996]',
        'transition-all duration-250 ease-in-out',
        isMobile
          ? cn('w-[220px]', mobileOpen ? 'translate-x-0' : '-translate-x-full')
          : (collapsed ? 'w-[60px]' : 'w-[220px]')
      )}
    >
      {/* Wordmark */}
      <div className="flex items-center gap-3 px-4 h-14 shrink-0">
        {collapsed ? (
          <Logo variant="icon" height={26} />
        ) : (
          <div className="min-w-0">
            <Logo variant="line" height={22} />
            <p className="eyebrow mt-1.5 flex items-center gap-1.5 min-w-0">
              {carrierLogo && (
                // On a white chip: a carrier's logo is usually drawn for paper, so it stays
                // readable in dark mode too.
                <span className="shrink-0 rounded-[4px] bg-white px-1 py-0.5 leading-none">
                  {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link, not a static asset */}
                  <img src={carrierLogo} alt="" className="block h-3.5 w-auto max-w-[52px] object-contain" />
                </span>
              )}
              <span className="truncate">{carrierName || t('Carrier ops')}</span>
            </p>
          </div>
        )}
      </div>

      {/* Nav */}
      <nav className="flex-1 min-h-0 px-2 pb-6 overflow-y-auto overscroll-contain [mask-image:linear-gradient(to_bottom,black_calc(100%-28px),transparent)]">
        {SECTIONS.map((section) => (
          <div key={section.title} className="mt-2.5">
            {!collapsed && <p className="eyebrow px-2.5 pb-1.5">{t(section.title) /* i18n-ok */}</p>}
            <div className="space-y-0.5">
              {section.items.filter(it => !it.roles || !role || it.roles.includes(role)).map(({ href, icon: Icon, label, badge }) => {
                const active = path === href || path.startsWith(href + '/')
                const count  = badge ? (href === '/inbox' ? counts.inbox : counts.approvals) : undefined
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={isMobile ? onMobileClose : undefined}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex items-center gap-3 px-2.5 py-[7px] rounded-md text-[15px] font-medium transition-colors duration-150 group relative',
                      active
                        ? 'bg-accent/[0.09] text-t-primary'
                        : 'text-t-subtle hover:bg-raised hover:text-t-primary'
                    )}
                  >
                    {/* v5: the active page carries the lane as a short bar on its left edge. */}
                    {active && <span aria-hidden className="lane-bar absolute left-0 top-2 bottom-2 w-[2px] rounded-full" />}
                    <Icon size={16} strokeWidth={1.8} className={cn('shrink-0', active ? 'text-accent' : 'text-t-subtle group-hover:text-t-primary')} />
                    {!collapsed && (
                      <>
                        <span className="flex-1 truncate">{t(label) /* i18n-ok: nav labels are in common.json */}</span>
                        {count !== undefined && count > 0 && (
                          <span className="text-[12px] font-semibold bg-accent text-accent-ink min-w-[18px] h-[18px] px-1.5 rounded-full leading-[18px] text-center tabular-nums">
                            {count}
                          </span>
                        )}
                      </>
                    )}
                    {collapsed && count !== undefined && count > 0 && (
                      <span className="absolute top-1 right-1 w-1.5 h-1.5 bg-accent rounded-full" />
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
        <div className="mx-3 mb-3 px-3 py-2 rounded-lg border border-border bg-raised/60 flex items-center gap-2" title={t('Reads broker email and drafts replies for approval.')}>
          <span className="w-1.5 h-1.5 rounded-full bg-success ai-dot" />
          <span className="text-[14px] text-t-muted">{t('AI replies running')}</span>
        </div>
      )}

      {/* Bottom nav */}
      <div className="px-2 py-2 border-t border-border space-y-0.5">
        {BOTTOM.map(({ href, icon: Icon, label }) => (
          <Link
            key={href}
            href={href}
            onClick={isMobile ? onMobileClose : undefined}
            className="flex items-center gap-3 px-2.5 py-2 rounded-md text-[15px] text-t-subtle hover:bg-raised hover:text-t-primary transition-colors"
          >
            <Icon size={15} className="shrink-0" />
            {!collapsed && <span>{t(label) /* i18n-ok */}</span>}
          </Link>
        ))}

        {/* Collapse toggle */}
        <button
          onClick={onToggle}
          className="w-full flex items-center gap-3 px-2.5 py-2 rounded-md text-[15px] text-t-subtle hover:bg-raised hover:text-t-primary transition-colors"
        >
          <ChevronLeft size={15} className={cn('shrink-0 transition-transform duration-250', collapsed && 'rotate-180')} />
          {!collapsed && <span>{t('Collapse')}</span>}
        </button>
      </div>
    </aside>
  )
}
