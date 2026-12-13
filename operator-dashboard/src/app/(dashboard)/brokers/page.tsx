'use client'

/**
 * Brokers (redesign v5): every broker Olink has booked loads with, built from
 * the loads already on file. Tap a broker for their loads; each load opens on
 * the Loads page. The FMCSA broker check and payment history have no data
 * source yet, so the check shows as "not connected" and days to pay is left
 * out rather than filled with a made-up number.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Search, Handshake, ChevronRight, RefreshCw } from 'lucide-react'
import { api, type ApiLoad } from '@/lib/api'
import { t, dateLocale } from '@/lib/i18n'
import { brokerInitials, brokerName, cn } from '@/lib/utils'
import { tone } from '@/lib/palette'
import SlideOut from '@/components/SlideOut'
import { PageHeader, Panel, SectionLabel, StatRow, btn } from '@/components/ui'
import { Fact, LoadRow, NotConnected, money, perMile, rpmOf } from '@/components/v5'
import { ListCard, Toolbar, Chips, GroupHeader, EmptyState, ErrorBanner, SkeletonRows, dateWindowOptions, inWindow, matches } from '@/components/ListKit'

type Broker = {
  key: string
  name: string
  email: string | null
  loads: ApiLoad[]
  revenue: number
  open: number
  /** Delivered loads with no rate on file: they can't be billed until someone adds it. */
  noRate: number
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
    const b = by.get(key) ?? { key, name: name || t('Unnamed broker'), email, loads: [], revenue: 0, open: 0, noRate: 0, rpm: null, last: null }
    b.loads.push(l)
    b.revenue += l.rate ?? 0
    if (!DONE.has(l.status)) b.open += 1
    if (l.status === 'delivered' && !l.rate) b.noRate += 1
    if (!b.last || l.created_at > b.last) b.last = l.created_at
    if (!b.name && name) b.name = name
    by.set(key, b)
  }
  return Array.from(by.values())
    .map(b => ({ ...b, rpm: rpmOf(b.loads), loads: b.loads.sort((x, y) => y.created_at.localeCompare(x.created_at)) }))
}

type ChipKey = 'all' | 'open' | 'norate'
const CHIP_LABEL: Record<ChipKey, string> = { all: 'All', open: 'With open loads', norate: 'Missing a rate' }
type SortKey = 'smart' | 'revenue' | 'name' | 'loads' | 'last' | 'rpm'
type Group = 'open' | 'past'
const GROUP_LABEL: Record<Group, string> = { open: 'Working with now', past: 'No open loads' }
const GROUP_COLOR: Record<Group, string> = { open: tone.accent, past: tone.muted }
const groupOf = (b: Broker): Group => (b.open > 0 ? 'open' : 'past')
const initialsOf = (b: Broker) => (b.email ? brokerInitials(b.email) : b.name.slice(0, 2).toUpperCase())

export default function BrokersPage() {
  const [loads, setLoads] = useState<ApiLoad[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [q, setQ] = useState('')
  const [chip, setChip] = useState<ChipKey>('all')
  const [when, setWhen] = useState('')
  const [sort, setSort] = useState<SortKey>('smart')
  const [openKey, setOpenKey] = useState<string | null>(null)

  const load = useCallback(() => {
    setLoading(true)
    api.loads()
      .then(d => { setLoads(d); setFailed(false) })
      .catch(() => setFailed(true))
      .finally(() => setLoading(false))
  }, [])
  useEffect(() => { load() }, [load])

  const brokers = useMemo(() => group(loads ?? []), [loads])
  const open = useMemo(() => brokers.find(b => b.key === openKey) ?? null, [brokers, openKey])

  // Everything but the chip, so the chip counts answer "how many of these have open loads?".
  const narrowed = useMemo(() => brokers.filter(b =>
    inWindow(b.last, when) &&
    matches(q, b.name, b.email),
  ), [brokers, q, when])

  const counts = useMemo(() => ({
    all: narrowed.length,
    open: narrowed.filter(b => b.open > 0).length,
    norate: narrowed.filter(b => b.noRate > 0).length,
  }), [narrowed])

  const shown = useMemo(() => {
    const out = narrowed.filter(b => chip === 'all' || (chip === 'open' ? b.open > 0 : b.noRate > 0))
    const byRevenue = (a: Broker, b: Broker) => b.revenue - a.revenue
    const by: Record<SortKey, (a: Broker, b: Broker) => number> = {
      smart:   (a, b) => (groupOf(a) === groupOf(b) ? 0 : groupOf(a) === 'open' ? -1 : 1) || byRevenue(a, b),
      revenue: byRevenue,
      name:    (a, b) => a.name.localeCompare(b.name),
      loads:   (a, b) => b.loads.length - a.loads.length || byRevenue(a, b),
      last:    (a, b) => (b.last ?? '').localeCompare(a.last ?? ''),
      rpm:     (a, b) => (b.rpm ?? -1) - (a.rpm ?? -1),
    }
    return [...out].sort(by[sort])
  }, [narrowed, chip, sort])

  const date = (iso: string | null) => iso ? new Date(iso).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' }) : '—'
  const total = brokers.reduce((s, b) => s + b.revenue, 0)
  const allRpm = rpmOf(loads ?? [])
  const withOpen = brokers.filter(b => b.open > 0).length
  const shownRevenue = shown.reduce((s, b) => s + b.revenue, 0)

  function clearAll() { setChip('all'); setWhen(''); setQ('') }

  // Group headers only when the order is the grouped one.
  const rows: ({ kind: 'group'; g: Group; n: number } | { kind: 'broker'; b: Broker })[] = []
  let last = ''
  for (const b of shown) {
    const g = groupOf(b)
    if (sort === 'smart' && g !== last) { rows.push({ kind: 'group', g, n: shown.filter(x => groupOf(x) === g).length }); last = g }
    rows.push({ kind: 'broker', b })
  }

  const chips = (Object.keys(CHIP_LABEL) as ChipKey[])
    .filter(k => k !== 'norate' || counts.norate > 0 || chip === 'norate')
    .map(k => ({ key: k, label: t(CHIP_LABEL[k]) /* i18n-ok */, count: counts[k] }))

  const subtitle = loads === null
    ? t('Everyone you have booked loads with. Tap a broker to see their loads.')
    : brokers.length === 1
      ? t('1 broker you have booked loads with, {open} with loads open now.', { open: withOpen })
      : t('{n} brokers you have booked loads with, {open} with loads open now.', { n: brokers.length, open: withOpen })

  return (
    <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1400px]">
      <PageHeader
        eyebrow={t('Dispatch')}
        title={t('Brokers')}
        subtitle={subtitle}
        right={
          <button type="button" onClick={load} disabled={loading} className={btn.secondary} aria-label={t('Refresh brokers')}>
            <RefreshCw size={14} className={cn(loading && 'animate-spin')} /> {t('Refresh')}
          </button>
        }
      />

      <StatRow items={[
        { value: brokers.length, label: brokers.length === 1 ? t('broker') : t('brokers') },
        { value: withOpen, label: t('with open loads') },
        { value: money(total), label: t('booked with them') },
        { value: allRpm ? perMile(allRpm) : '—', label: t('average per mile') },
      ]} />

      {failed && (
        <div className="mt-6">
          <ErrorBanner
            title={t('Brokers didn’t load')}
            body={loads ? t('The server didn’t answer. What you see may be out of date.') : undefined}
            onRetry={load}
          />
        </div>
      )}

      {!(failed && loads === null) && (<>
        <Toolbar
          className="mt-7 mb-3"
          search={{ value: q, onChange: setQ, placeholder: t('Search brokers') }}
          filters={[
            { key: 'when', label: t('Last load'), value: when, onChange: setWhen, options: dateWindowOptions().filter(o => o.value !== 'next7') },
          ]}
          sort={{ value: sort, onChange: v => setSort(v as SortKey), options: [
            { value: 'smart', label: t('Open loads first, then booked') },
            { value: 'revenue', label: t('Booked with them, highest first') },
            { value: 'loads', label: t('Most loads first') },
            { value: 'last', label: t('Last load, newest first') },
            { value: 'rpm', label: t('Per mile, highest first') },
            { value: 'name', label: t('Name, A to Z') },
          ] }}
          onClear={clearAll}
          shown={shown.length}
          total={brokers.length}
        />

        {/* As in the v5 design: the segmented chips sit in the card's own header. */}
        <ListCard
          title={t('All brokers')}
          ariaLabel={t('All brokers')}
          right={brokers.length > 0 ? <Chips items={chips} value={chip} onChange={k => setChip(k as ChipKey)} label={t('Filter brokers')} /> : undefined}
        >
          {loads === null ? <SkeletonRows n={6} /> : shown.length === 0 ? (
            brokers.length === 0
              ? <EmptyState icon={Handshake} title={t('No brokers yet')} body={t('They appear here once a load is booked with them.')} />
              : <EmptyState icon={Search} title={t('Nothing matches')} body={t('No broker matches that search.')} onClear={clearAll} />
          ) : (
            <>
              <div className={cn('hidden md:grid gap-4 px-5 py-3 border-b border-border', COLS)}>
                {['Broker', 'Loads', 'Last load', 'Per mile', 'Booked with them', ''].map((h, i) => (
                  <p key={i} className={cn('eyebrow', i >= 1 && i <= 4 && 'text-right')}>{h && t(h) /* i18n-ok */}</p>
                ))}
              </div>
              <div>
                {rows.map(r => r.kind === 'group'
                  ? <GroupHeader key={'g' + r.g} label={t(GROUP_LABEL[r.g]) /* i18n-ok */} count={r.n} color={GROUP_COLOR[r.g]} />
                  : <BrokerRow key={r.b.key} b={r.b} date={date} active={openKey === r.b.key} onOpen={() => setOpenKey(r.b.key)} />)}
              </div>
            </>
          )}

          {brokers.length > 0 && (
            <div className="px-5 py-3 border-t border-border flex flex-wrap items-center justify-between gap-3 text-[14px] text-t-subtle">
              <p>
                {shown.length === brokers.length
                  ? (brokers.length === 1 ? t('1 broker') : t('{n} brokers', { n: brokers.length }))
                  : t('{shown} of {n} brokers', { shown: shown.length, n: brokers.length })}
              </p>
              <p>
                {t('Booked with these')} <span className="text-t-muted tabular-nums">{money(shownRevenue)}</span>
              </p>
            </div>
          )}
        </ListCard>

        <p className="mt-3 text-[13.5px] text-t-subtle">
          {t('Broker checks and days to pay need the FMCSA registry and invoice records, which aren’t connected yet.')}
        </p>
      </>)}

      <SlideOut open={!!open} onClose={() => setOpenKey(null)} title={open?.name ?? ''} subtitle={open?.email ?? undefined} width="w-full sm:w-[480px]">
        {open && (
          <div className="px-5 sm:px-6 pt-5 pb-8">
            <div className="grid grid-cols-2 gap-2.5">
              <Fact label={t('Booked with them')} value={money(open.revenue)} />
              <Fact label={t('Average rate per mile')} value={open.rpm ? perMile(open.rpm) : '—'} />
              <Fact label={t('Loads')} value={open.loads.length} />
              <Fact label={t('Last load')} value={date(open.last)} />
            </div>
            {open.noRate > 0 && (
              <p className="mt-3 text-[14px] text-warning">
                {open.noRate === 1 ? t('1 delivered load has no rate on file.') : t('{n} delivered loads have no rate on file.', { n: open.noRate })}
              </p>
            )}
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

const COLS = 'grid-cols-[minmax(0,2.4fr)_72px_96px_96px_140px_20px]'

/** One broker: name and email on the left; loads, last load, per mile and what they booked on the right. */
function BrokerRow({ b, date, active, onOpen }: { b: Broker; date: (iso: string | null) => string; active: boolean; onOpen: () => void }) {
  const facts = [
    b.loads.length === 1 ? t('1 load') : t('{n} loads', { n: b.loads.length }),
    b.open ? t('{n} open', { n: b.open }) : null,
    b.noRate ? t('{n} missing a rate', { n: b.noRate }) : null,
  ].filter(Boolean).join(' · ')
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'w-full text-left border-t border-border first:border-t-0 hover:bg-raised/70 transition-colors focus:outline-none focus-visible:bg-raised',
        active && 'bg-raised/70 shadow-[inset_2px_0_0_rgb(var(--accent))]',
      )}
    >
      {/* Phone: name and what they booked on top, loads and per mile below */}
      <div className="md:hidden px-4 py-3 flex items-center gap-3">
        <span className="w-9 h-9 rounded-full bg-accent/10 text-accent text-[13px] font-semibold flex items-center justify-center shrink-0">{initialsOf(b)}</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[15.5px] font-medium text-t-primary min-w-0 truncate">{b.name}</span>
            <span className="text-[15.5px] font-semibold text-t-primary tabular-nums shrink-0">{money(b.revenue)}</span>
          </div>
          <div className="flex items-center justify-between gap-3 mt-1">
            <span className={cn('min-w-0 flex-1 truncate text-[13.5px]', b.noRate ? 'text-warning' : 'text-t-subtle')}>{facts}</span>
            <span className="shrink-0 text-[13px] text-t-subtle tabular-nums">{b.rpm ? t('{rpm} a mile', { rpm: perMile(b.rpm) }) : t('Last {date}', { date: date(b.last) })}</span>
          </div>
        </div>
      </div>

      {/* Desktop */}
      <div className={cn('hidden md:grid gap-4 px-5 min-h-[60px] py-2.5 items-center', COLS)}>
        <div className="min-w-0 flex items-center gap-3">
          <span className="w-8 h-8 rounded-full bg-accent/10 text-accent text-[12.5px] font-semibold flex items-center justify-center shrink-0">{initialsOf(b)}</span>
          <div className="min-w-0">
            <p className="text-[15.5px] font-medium text-t-primary truncate">{b.name}</p>
            <p className="text-[13px] text-t-subtle truncate">
              {[b.email, b.open ? t('{n} open', { n: b.open }) : null].filter(Boolean).join(' · ') || '—'}
              {b.noRate > 0 && <span className="text-warning">{' · '}{t('{n} missing a rate', { n: b.noRate })}</span>}
            </p>
          </div>
        </div>
        <span className="text-right text-[14.5px] text-t-muted tabular-nums">{b.loads.length}</span>
        <span className="text-right text-[14.5px] text-t-muted tabular-nums">{date(b.last)}</span>
        <span className="text-right text-[14.5px] text-t-muted tabular-nums">{b.rpm ? perMile(b.rpm) : '—'}</span>
        <span className="text-right text-[15.5px] font-medium text-t-primary tabular-nums">{money(b.revenue)}</span>
        <ChevronRight size={15} className="text-t-subtle" />
      </div>
    </button>
  )
}
