'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Home, Package, Fuel, DollarSign, User } from 'lucide-react'
import { type Lang, t } from '@/lib/i18n'

const TABS = [
  { href: '/home',    icon: Home,       labelKey: 'navHome'    },
  { href: '/load',    icon: Package,    labelKey: 'navLoad'    },
  { href: '/logs',    icon: Fuel,       labelKey: 'navLogs'    },
  { href: '/pay',     icon: DollarSign, labelKey: 'navPay'     },
  { href: '/profile', icon: User,       labelKey: 'navProfile' },
] as const

export default function BottomNav({ lang }: { lang: Lang }) {
  const pathname = usePathname()

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-50 flex justify-center"
      style={{ paddingBottom: 'max(env(safe-area-inset-bottom), 12px)', paddingTop: 8 }}
    >
      {/* Dark floating pill */}
      <div
        className="flex items-center gap-1 px-3 py-2 rounded-full"
        style={{
          background: '#18181B',
          boxShadow: '0 8px 32px rgba(0,0,0,0.25), 0 2px 8px rgba(0,0,0,0.15)',
        }}
      >
        {TABS.map(({ href, icon: Icon, labelKey }) => {
          const active = pathname.startsWith(href)
          return (
            <Link
              key={href}
              href={href}
              className="relative flex flex-col items-center justify-center select-none transition-all active:scale-95"
              style={{ minWidth: 52, padding: '4px 6px' }}
            >
              {active ? (
                <div
                  className="flex flex-col items-center gap-1 px-3 py-2 rounded-full"
                  style={{ background: '#F97316', minWidth: 48 }}
                >
                  <Icon size={20} strokeWidth={2.2} color="#fff" />
                  <span className="text-[9px] font-bold tracking-wide text-white leading-none">
                    {t(lang, labelKey)}
                  </span>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-1 px-3 py-2">
                  <Icon size={20} strokeWidth={1.8} color="rgba(255,255,255,0.45)" />
                  <span className="text-[9px] font-semibold tracking-wide leading-none" style={{ color: 'rgba(255,255,255,0.35)' }}>
                    {t(lang, labelKey)}
                  </span>
                </div>
              )}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
