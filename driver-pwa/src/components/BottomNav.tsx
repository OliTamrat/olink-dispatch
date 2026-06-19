'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Home, Truck, Fuel, Banknote, UserCircle2 } from 'lucide-react'
import { type Lang, t } from '@/lib/i18n'

const TABS = [
  { href: '/home',    icon: Home,         labelKey: 'navHome'    },
  { href: '/load',    icon: Truck,        labelKey: 'navLoad'    },
  { href: '/logs',    icon: Fuel,         labelKey: 'navLogs'    },
  { href: '/pay',     icon: Banknote,     labelKey: 'navPay'     },
  { href: '/profile', icon: UserCircle2,  labelKey: 'navProfile' },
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
        className="flex items-center gap-0.5 px-2.5 py-2 rounded-full"
        style={{
          background: '#18181B',
          boxShadow: '0 12px 40px rgba(0,0,0,0.35), 0 2px 8px rgba(0,0,0,0.2), inset 0 1px 0 rgba(255,255,255,0.06)',
          border: '1px solid rgba(255,255,255,0.07)',
        }}
      >
        {TABS.map(({ href, icon: Icon, labelKey }) => {
          const active = pathname.startsWith(href)
          return (
            <Link
              key={href}
              href={href}
              className="relative flex flex-col items-center justify-center select-none transition-all active:scale-90"
              style={{ minWidth: 58, padding: '4px 4px' }}
            >
              {active ? (
                <div
                  className="flex flex-col items-center gap-1.5 px-4 py-2.5 rounded-full"
                  style={{
                    background: '#F97316',
                    minWidth: 54,
                    boxShadow: '0 0 20px rgba(249,115,22,0.55), 0 4px 8px rgba(249,115,22,0.3)',
                  }}
                >
                  <Icon size={22} strokeWidth={2.5} color="#fff" />
                  <span className="text-[10px] font-extrabold tracking-wide text-white leading-none">
                    {t(lang, labelKey)}
                  </span>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-1.5 px-4 py-2.5 rounded-full transition-colors hover:bg-white/5">
                  <Icon size={22} strokeWidth={1.8} color="rgba(255,255,255,0.55)" />
                  <span className="text-[10px] font-semibold tracking-wide leading-none" style={{ color: 'rgba(255,255,255,0.4)' }}>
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
