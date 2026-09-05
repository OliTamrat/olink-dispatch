'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  LayoutDashboard, Inbox, CheckSquare, Truck, Users,
  Map, BarChart3, Settings, HelpCircle, Zap, ChevronLeft, Receipt, Search,
  Wifi, ClipboardList, AlertCircle, Fuel,
} from 'lucide-react'
import { cn } from '@/lib/utils'

const NAV = [
  { href: '/dashboard',  icon: LayoutDashboard, label: 'Dashboard' },
  { href: '/find-loads', icon: Search,           label: 'Find Loads' },
  { href: '/inbox',      icon: Inbox,            label: 'Inbox',    badge: true },
  { href: '/approvals',  icon: CheckSquare,      label: 'Approvals', badge: true },
  { href: '/loads',      icon: Truck,            label: 'Loads' },
  { href: '/drivers',    icon: Users,            label: 'Drivers' },
  { href: '/fleet-map',  icon: Map,              label: 'Fleet Map' },
  { href: '/analytics',      icon: BarChart3,     label: 'Analytics' },
  { href: '/eld',            icon: Wifi,          label: 'ELD' },
  { href: '/audit',          icon: ClipboardList, label: 'Audit Log' },
  { href: '/failed-emails',  icon: AlertCircle,   label: 'Failed Emails' },
  { href: '/payroll',        icon: Receipt,       label: 'Payroll' },
  { href: '/ifta',           icon: Fuel,          label: 'IFTA' },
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
}

export default function Sidebar({ collapsed, onToggle, counts = {}, carrierName = '', isMobile = false, mobileOpen = false, onMobileClose }: SidebarProps) {
  const path = usePathname()

  return (
    <aside
      className={cn(
        'fixed left-0 top-0 h-[100dvh] flex flex-col border-r border-border bg-surface z-[9996]',
        'transition-all duration-250 ease-in-out',
        isMobile
          ? cn('w-[220px]', mobileOpen ? 'translate-x-0' : '-translate-x-full')
          : (collapsed ? 'w-[60px]' : 'w-[220px]')
      )}
    >
      {/* Logo */}
      <div className="flex items-center gap-3 px-4 h-12 border-b border-border shrink-0">
        <div className="w-7 h-7 rounded-md bg-cyan flex items-center justify-center shrink-0">
          <Zap size={14} className="text-black" fill="black" />
        </div>
        {!collapsed && (
          <div className="min-w-0">
            <p className="text-sm font-semibold text-t-primary leading-none">Olink Dispatch</p>
            <p className="text-[10px] text-t-subtle leading-none mt-0.5 truncate">
              {carrierName || 'Carrier Ops'}
            </p>
          </div>
        )}
      </div>

      {/* Nav */}
      <nav className="flex-1 px-2 py-3 space-y-0.5 overflow-y-auto">
        {NAV.map(({ href, icon: Icon, label, badge }) => {
          const active = path === href || path.startsWith(href + '/')
          const count  = badge ? (href === '/inbox' ? counts.inbox : counts.approvals) : undefined
          return (
            <Link
              key={href}
              href={href}
              onClick={isMobile ? onMobileClose : undefined}
              className={cn(
                'flex items-center gap-3 px-2.5 py-2 rounded text-sm transition-all duration-150 group relative',
                active
                  ? 'bg-raised text-t-primary font-medium'
                  : 'text-t-muted hover:bg-raised hover:text-t-primary'
              )}
            >
              {active && (
                <span className="absolute left-0 top-1/2 -translate-y-1/2 w-0.5 h-5 bg-cyan rounded-r" />
              )}
              <Icon size={15} className={cn('shrink-0', active ? 'text-cyan' : 'text-t-subtle group-hover:text-t-muted')} />
              {!collapsed && (
                <>
                  <span className="flex-1 truncate">{label}</span>
                  {count !== undefined && count > 0 && (
                    <span className="text-[10px] font-bold bg-cyan/15 text-cyan px-1.5 py-0.5 rounded-full leading-none">
                      {count}
                    </span>
                  )}
                </>
              )}
              {collapsed && count !== undefined && count > 0 && (
                <span className="absolute top-1 right-1 w-1.5 h-1.5 bg-cyan rounded-full" />
              )}
            </Link>
          )
        })}
      </nav>

      {/* AI Status */}
      {!collapsed && (
        <div className="mx-2 mb-3 px-3 py-2.5 rounded border border-ai/20 bg-ai/5">
          <div className="flex items-center gap-2 mb-1">
            <span className="w-1.5 h-1.5 rounded-full bg-ai ai-dot" />
            <span className="text-[11px] font-semibold text-ai">AI Pipeline Active</span>
          </div>
          <p className="text-[10px] text-t-subtle leading-relaxed">
            Classifier + ReplyAgent running
          </p>
        </div>
      )}

      {/* Bottom nav */}
      <div className="px-2 py-2 border-t border-border space-y-0.5">
        {BOTTOM.map(({ href, icon: Icon, label }) => (
          <Link
            key={href}
            href={href}
            onClick={isMobile ? onMobileClose : undefined}
            className="flex items-center gap-3 px-2.5 py-2 rounded text-sm text-t-subtle hover:bg-raised hover:text-t-primary transition-all"
          >
            <Icon size={15} className="shrink-0" />
            {!collapsed && <span>{label}</span>}
          </Link>
        ))}

        {/* Collapse toggle */}
        <button
          onClick={onToggle}
          className="w-full flex items-center gap-3 px-2.5 py-2 rounded text-sm text-t-subtle hover:bg-raised hover:text-t-primary transition-all"
        >
          <ChevronLeft size={15} className={cn('shrink-0 transition-transform duration-250', collapsed && 'rotate-180')} />
          {!collapsed && <span>Collapse</span>}
        </button>
      </div>
    </aside>
  )
}
