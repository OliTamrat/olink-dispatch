'use client'

/**
 * Brokers (redesign v5): every broker Olink has booked loads with, built from
 * the loads already on file. Tap a broker for their loads; each load opens on
 * the Loads page. The FMCSA broker check has no data source yet, so it shows
 * as "not connected" rather than a made-up result.
 */
import { useEffect, useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { api, type ApiLoad } from '@/lib/api'
import { t, dateLocale } from '@/lib/i18n'
import { brokerInitials, brokerName } from '@/lib/utils'
import SlideOut from '@/components/SlideOut'
import { PageHeader, Panel, Row, SectionLabel } from '@/components/ui'
import { Fact, LoadRow, NotConnected, money, perMile, rpmOf } from '@/components/v5'

type Broker = {
  key: string
  name: string
  email: string | null
  loads: ApiLoad[]
  revenue: number
  open: number
  rpm: number | null
  last: string | null
}

const DONE = new Set(['delivered', 'cancelled'])

function group(loads: ApiLoad[]): Broker[] {
  const by = new Map<string, Broker>()
  for (const l of loads) {
    const email = l.broker_email?.trim().toLowerCase() || null
    const name = l.broker_name?.trim() || (email ? brokerName(email) : '')
    const key = email ?? name.toLowerCase()
    if (!key) continue
    const b = by.get(key) ?? { key, name: name || t('Unnamed broker'), email, loads: [], revenue: 0, open: 0, rpm: null, last: null }
    b.loads.push(l)
    b.revenue += l.rate ?? 0
    if (!DONE.has(l.status)) b.open += 1
    if (!b.last || l.created_at > b.last) b.last = l.created_at
    if (!b.name && name) b.name = name
    by.set(key, b)
  }
  return Array.from(by.values())
    .map(b => ({ ...b, rpm: rpmOf(b.loads), loads: b.loads.sort((x, y) => y.created_at.localeCompare(x.created_at)) }))
    .sort((x, y) => y.revenue - x.revenue)
}

export default function BrokersPage() {
  const [loads, setLoads] = useState<ApiLoad[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<Broker | null>(null)

  useEffect(() => {
    api.loads().then(setLoads).catch(() => setFailed(true))
  }, [])

  const brokers = useMemo(() => group(loads ?? []), [loads])
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    return s ? brokers.filter(b => b.name.toLowerCase().includes(s) || (b.email ?? '').includes(s)) : brokers
  }, [brokers, q])

  const date = (iso: string | null) => iso ? new Date(iso).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' }) : '—'
  const total = brokers.reduce((s, b) => s + b.revenue, 0)

  return (
    <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1100px]">
      <PageHeader
        eyebrow={t('Dispatch')}
        title={t('Brokers')}
        subtitle={t('Everyone you have booked loads with, ranked by what they paid. Tap a broker to see their loads.')}
      />

      {brokers.length > 0 && (
        <section className="card-v5 rounded-[20px] grid grid-cols-3 divide-x divide-border mb-6">
          <div className="px-4 py-3.5"><p className="text-[12.5px] text-t-subtle">{t('Brokers')}</p><b className="font-display text-[24px] tabular-nums">{brokers.length}</b></div>
          <div className="px-4 py-3.5"><p className="text-[12.5px] text-t-subtle">{t('Booked with them')}</p><b className="font-display text-[24px] tabular-nums">{money(total)}</b></div>
          <div className="px-4 py-3.5"><p className="text-[12.5px] text-t-subtle">{t('Average rate per mile')}</p><b className="font-display text-[24px] tabular-nums">{(() => { const r = rpmOf(loads ?? []); return r ? perMile(r) : '—' })()}</b></div>
        </section>
      )}

      <label className="flex items-center gap-2 h-11 px-3.5 rounded-[14px] border border-border bg-surface mb-4 focus-within:border-accent/60">
        <Search size={16} className="text-t-subtle" />
        <input
          value={q}
          onChange={e => setQ(e.target.value)}
          placeholder={t('Search brokers')}
          aria-label={t('Search brokers')}
          className="flex-1 bg-transparent outline-none text-[15px] text-t-primary placeholder:text-t-subtle"
        />
      </label>

      <Panel>
        {failed ? (
          <p className="px-4 py-6 text-[14.5px] text-t-subtle">{t('Brokers could not load. Check your connection and refresh.')}</p>
        ) : loads === null ? (
          <p className="px-4 py-6 text-[14.5px] text-t-subtle">{t('Loading…')}</p>
        ) : shown.length === 0 ? (
          <p className="px-4 py-6 text-[14.5px] text-t-subtle">
            {brokers.length === 0 ? t('No brokers yet. They appear here once a load is booked with them.') : t('No broker matches that search.')}
          </p>
        ) : shown.map(b => (
          <Row
            key={b.key}
            onClick={() => setOpen(b)}
            leading={<span className="w-9 h-9 rounded-full bg-accent/10 text-accent text-[13px] font-semibold flex items-center justify-center shrink-0">{b.email ? brokerInitials(b.email) : b.name.slice(0, 2).toUpperCase()}</span>}
            title={b.name}
            subtitle={[b.email, t('{n} loads', { n: b.loads.length }), b.open ? t('{n} open', { n: b.open }) : null].filter(Boolean).join(' · ')}
            trailing={money(b.revenue)}
            trailingSub={<span className="text-[13px] text-t-subtle tabular-nums">{b.rpm ? t('{rpm} a mile', { rpm: perMile(b.rpm) }) : t('Last {date}', { date: date(b.last) })}</span>}
          />
        ))}
      </Panel>

      <SlideOut open={!!open} onClose={() => setOpen(null)} title={open?.name ?? ''} subtitle={open?.email ?? undefined} width="w-full sm:w-[480px]">
        {open && (
          <div className="px-5 sm:px-6 pt-5 pb-8">
            <div className="grid grid-cols-2 gap-2.5">
              <Fact label={t('Booked with them')} value={money(open.revenue)} />
              <Fact label={t('Average rate per mile')} value={open.rpm ? perMile(open.rpm) : '—'} />
              <Fact label={t('Loads')} value={open.loads.length} />
              <Fact label={t('Last load')} value={date(open.last)} />
            </div>
            <div className="mt-4 flex items-center justify-between gap-3 rounded-[12px] border border-border px-3 py-2.5">
              <span className="text-[14px] text-t-muted">{t('FMCSA broker check')}</span>
              <NotConnected>{t('Not connected yet')}</NotConnected>
            </div>
            <SectionLabel className="mt-6">{t('Their loads')}</SectionLabel>
            <Panel>{open.loads.map(l => <LoadRow key={l.id} load={l} />)}</Panel>
          </div>
        )}
      </SlideOut>
    </div>
  )
}
