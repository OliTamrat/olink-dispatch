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
      className="fixed bottom-0 left-0 right-0 z-50 flex items-stretch"
      style={{
        background: 'rgba(0,0,0,0.92)',
        backdropFilter: 'blur(24px)',
        WebkitBackdropFilter: 'blur(24px)',
        borderTop: '1px solid rgba(255,255,255,0.08)',
        paddingBottom: 'max(env(safe-area-inset-bottom), 6px)',
      }}
    >
      {TABS.map(({ href, icon: Icon, labelKey }) => {
        const active = pathname.startsWith(href)
        return (
          <Link
            key={href}
            href={href}
            className="flex-1 flex flex-col items-center justify-center gap-1 pt-2.5 pb-1.5 select-none transition-opacity active:opacity-50"
          >
            <Icon
              size={22}
              strokeWidth={active ? 2.2 : 1.6}
              style={{ color: active ? '#ffffff' : 'rgba(255,255,255,0.28)' }}
            />
            <span
              className="text-[10px] font-semibold tracking-wide"
              style={{ color: active ? '#ffffff' : 'rgba(255,255,255,0.28)' }}
            >
              {t(lang, labelKey)}
            </span>
            {active && (
              <span
                className="absolute top-0 rounded-full"
                style={{
                  width: 20,
                  height: 2,
                  background: '#ffffff',
                  marginTop: -1,
                }}
              />
            )}
          </Link>
        )
      })}
    </nav>
  )
}
