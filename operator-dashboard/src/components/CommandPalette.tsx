'use client'

/**
 * Search everything (⌘K / Ctrl+K / "/"): pages, loads, drivers and broker
 * email threads. Data is fetched once when the palette first opens and filtered
 * in the browser — a small fleet has hundreds of rows, not millions, and this
 * keeps every keystroke instant. Results link to the existing pages with
 * ?open=<id>, which opens that record's panel.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  Search, LayoutDashboard, CheckSquare, Inbox, Truck, Users, Map, Receipt, BarChart3,
  Wifi, Fuel, ClipboardList, AlertCircle, Settings, HelpCircle, Mail, User, Loader2, CornerDownLeft, Container } from 'lucide-react'
import { api, type ApiDriver, type ApiLoad, type Thread } from '@/lib/api'
import { t } from '@/lib/i18n'
import { cn, brokerName } from '@/lib/utils'

type Icon = typeof Search
interface Hit { id: string; group: string; title: string; sub?: string; href: string; icon: Icon }

const PAGES: { href: string; label: string; icon: Icon; also?: string }[] = [
  { href: '/dashboard',     label: 'Home',          icon: LayoutDashboard, also: 'dashboard inicio' },
  { href: '/approvals',     label: 'Approvals',     icon: CheckSquare,     also: 'drafts replies aprobaciones' },
  { href: '/inbox',         label: 'Inbox',         icon: Inbox,           also: 'email broker correo' },
  { href: '/loads',         label: 'Loads',         icon: Truck,           also: 'cargas' },
  { href: '/find-loads',    label: 'Find loads',    icon: Search,          also: 'load board buscar cargas' },
  { href: '/drivers',       label: 'Drivers',       icon: Users,           also: 'conductores choferes' },
  { href: '/equipment',     label: 'Trucks & trailers', icon: Container,   also: 'trucks trailers equipment units camiones remolques' },
  { href: '/fleet-map',     label: 'Fleet map',     icon: Map,             also: 'mapa flota gps' },
  { href: '/payroll',       label: 'Payroll',       icon: Receipt,         also: 'settlements pay stubs nómina' },
  { href: '/analytics',     label: 'Analytics',     icon: BarChart3,       also: 'reports análisis' },
  { href: '/eld',           label: 'ELD',           icon: Wifi,            also: 'logs hos' },
  { href: '/ifta',          label: 'IFTA',          icon: Fuel,            also: 'fuel tax combustible' },
  { href: '/audit',         label: 'Audit log',     icon: ClipboardList,   also: 'history registro' },
  { href: '/failed-emails', label: 'Failed emails', icon: AlertCircle,     also: 'errors fallidos' },
  { href: '/settings',      label: 'Settings',      icon: Settings,        also: 'billing team account ajustes' },
  { href: '/support',       label: 'Support',       icon: HelpCircle,      also: 'help ayuda soporte' },
]

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

function matches(q: string, ...fields: (string | null | undefined)[]) {
  const hay = norm(fields.filter(Boolean).join(' '))
  return norm(q).split(/\s+/).filter(Boolean).every(w => hay.includes(w))
}

export default function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter()
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const [data, setData] = useState<{ loads: ApiLoad[]; drivers: ApiDriver[]; threads: Thread[] } | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!open) return
    setQ(''); setActive(0)
    requestAnimationFrame(() => inputRef.current?.focus())
    if (data || loading) return
    setLoading(true)
    Promise.all([
      api.loads().catch(() => [] as ApiLoad[]),
      api.drivers().catch(() => [] as ApiDriver[]),
      api.inbox().catch(() => [] as Thread[]),
    ]).then(([loads, drivers, threads]) => setData({ loads, drivers, threads }))
      .finally(() => setLoading(false))
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const hits = useMemo<Hit[]>(() => {
    const query = q.trim()
    const pages: Hit[] = PAGES
      .filter(p => !query || matches(query, p.label, t(p.label), p.also)) // i18n-ok: labels are nav labels in common.json
      .map(p => ({ id: p.href, group: t('Pages'), title: t(p.label), href: p.href, icon: p.icon })) // i18n-ok
    if (!query) return pages.slice(0, 6)
    const out: Hit[] = [...pages.slice(0, 4)]
    if (data) {
      for (const l of data.loads) {
        if (!matches(query, l.load_number, l.broker_name, l.broker_email, l.pickup_location, l.delivery_location, l.driver_name, l.status)) continue
        out.push({
          id: `load-${l.id}`, group: t('Loads'), icon: Truck, href: `/loads?open=${l.id}`,
          title: [l.pickup_location, l.delivery_location].filter(Boolean).join(' → ') || l.load_number || t('Load'),
          sub: [l.load_number, l.broker_name, l.driver_name].filter(Boolean).join(' · '),
        })
        if (out.filter(h => h.group === t('Loads')).length >= 6) break
      }
      for (const d of data.drivers) {
        if (!matches(query, d.full_name, d.phone, d.email, d.cdl_number)) continue
        out.push({ id: `driver-${d.id}`, group: t('Drivers'), icon: User, href: `/drivers?open=${d.id}`, title: d.full_name, sub: d.phone })
        if (out.filter(h => h.group === t('Drivers')).length >= 5) break
      }
      for (const th of data.threads) {
        if (!matches(query, th.subject, th.broker_email, brokerName(th.broker_email ?? ''))) continue
        out.push({
          id: `thread-${th.id}`, group: t('Broker emails'), icon: Mail, href: `/inbox?open=${th.id}`,
          title: th.subject || t('(no subject)'), sub: th.broker_email ?? undefined,
        })
        if (out.filter(h => h.group === t('Broker emails')).length >= 5) break
      }
    }
    return out
  }, [q, data])

  useEffect(() => { setActive(0) }, [q])
  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const go = useCallback((h: Hit) => { onClose(); router.push(h.href) }, [onClose, router])

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(i => Math.min(i + 1, hits.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => Math.max(i - 1, 0)) }
    else if (e.key === 'Enter' && hits[active]) { e.preventDefault(); go(hits[active]) }
    else if (e.key === 'Escape') { e.preventDefault(); onClose() }
  }

  if (!open) return null

  let lastGroup = ''
  return (
    <div className="fixed inset-0 z-[10002] flex items-start justify-center px-3 pt-[10vh] md:pt-[14vh]" role="dialog" aria-modal="true" aria-label={t('Search')}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-xl rounded-2xl border border-border bg-bg shadow-2xl overflow-hidden" onKeyDown={onKeyDown}>
        <div className="flex items-center gap-3 px-4 h-14 border-b border-border">
          <Search size={17} className="text-t-subtle shrink-0" />
          <input
            ref={inputRef}
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder={t('Search loads, drivers, broker email…')}
            aria-label={t('Search')}
            className="flex-1 min-w-0 bg-transparent outline-none text-[16px] text-t-primary"
          />
          {loading && <Loader2 size={15} className="animate-spin text-t-subtle" />}
          <kbd className="hidden md:block text-[12px] text-t-subtle font-mono border border-border rounded px-1.5 py-0.5">Esc</kbd>
        </div>

        <div ref={listRef} className="max-h-[60vh] overflow-y-auto py-2">
          {hits.length === 0 ? (
            <p className="px-5 py-8 text-center text-[15px] text-t-muted">
              {loading ? t('Searching…') : t('Nothing matches “{q}”.', { q: q.trim() })}
            </p>
          ) : hits.map((h, i) => {
            const header = h.group !== lastGroup
            lastGroup = h.group
            const Icon = h.icon
            return (
              <div key={h.id}>
                {header && <p className="eyebrow px-5 pt-3 pb-1.5">{h.group}</p>}
                <button
                  type="button"
                  data-idx={i}
                  onMouseMove={() => setActive(i)}
                  onClick={() => go(h)}
                  className={cn('w-full flex items-center gap-3 px-5 py-2.5 text-left transition-colors', i === active ? 'bg-raised' : '')}
                >
                  <Icon size={16} className={i === active ? 'text-accent shrink-0' : 'text-t-subtle shrink-0'} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] text-t-primary truncate">{h.title}</span>
                    {h.sub && <span className="block text-[13.5px] text-t-subtle truncate">{h.sub}</span>}
                  </span>
                  {i === active && <CornerDownLeft size={14} className="text-t-subtle shrink-0" />}
                </button>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
