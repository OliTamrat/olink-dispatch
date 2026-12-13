'use client'

/**
 * Billing (redesign v5): what is ready to bill, from loads already on file.
 * Olink has no invoice records or factoring partner yet, so those say
 * "not connected" instead of showing sample numbers; the list below is the
 * loads themselves, grouped by where they stand for billing.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Search, ChevronRight, RefreshCw, Receipt } from 'lucide-react'
import { api, type ApiLoad } from '@/lib/api'
import { t, dateLocale } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { tone } from '@/lib/palette'
import SlideOut from '@/components/SlideOut'
import { PageHeader, Panel, Row, StatusDot, btn } from '@/components/ui'
import { KpiStrip, LoadRow, NotConnected, money, perMile, rpmOf, weekStart, type Kpi } from '@/components/v5'
import { ListCard, Toolbar, GroupHeader, EmptyState, ErrorBanner, SkeletonRows, optionsFrom, dateWindowOptions, inWindow, matches } from '@/components/ListKit'

const DONE = new Set(['delivered', 'cancelled'])

/** Where a load stands for billing. Cancelled loads aren't billed and stay out of the list. */
type Bill = 'norate' | 'ready' | 'road'
function billOf(l: ApiLoad): Bill | null {
  if (l.status === 'delivered') return l.rate ? 'ready' : 'norate'
  if (!DONE.has(l.status)) return 'road'
  return null
}
const GROUP_ORDER: Bill[] = ['norate', 'ready', 'road']
const GROUP_LABEL: Record<Bill, string> = { norate: 'Delivered with no rate', ready: 'Ready to bill', road: 'Still on the road' }
const GROUP_COLOR: Record<Bill, string> = { norate: tone.warning, ready: tone.success, road: tone.accent }

type ChipKey = 'all' | 'delivered' | 'road' | 'norate'
const CHIP_LABEL: Record<ChipKey, string> = { all: 'All', delivered: 'Delivered', road: 'Still on the road', norate: 'No rate' }
type SortKey = 'smart' | 'newest' | 'rate' | 'broker'

/** The date that matters for billing: delivery once delivered, otherwise pickup. */
const billDate = (l: ApiLoad) => (l.status === 'delivered'
  ? (l.delivery_time ?? l.updated_at ?? l.created_at)
  : (l.pickup_time ?? l.delivery_time ?? l.created_at))
const ts = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() || 0 : 0)

/** "Dallas, TX" from a full street address; falls back to the text as given. */
function cityOf(addr: string | null): string {
  if (!addr) return '—'
  const parts = addr.split(',').map(s => s.trim()).filter(Boolean)
  if (parts.length >= 3 && /^(USA|US|United States)$/i.test(parts[parts.length - 1])) parts.pop()
  if (parts.length >= 2) return `${parts[parts.length - 2]}, ${parts[parts.length - 1].replace(/\s*\d{5}(-\d{4})?$/, '')}`
  return addr
}
const laneOf = (l: ApiLoad) => (l.pickup_location || l.delivery_location
  ? `${cityOf(l.pickup_location)} → ${cityOf(l.delivery_location)}`
  : t('No lane on file'))

export default function BillingPage() {
  const [loads, setLoads] = useState<ApiLoad[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [drill, setDrill] = useState<string | null>(null)
  const [chip, setChip] = useState<ChipKey>('all')
  const [broker, setBroker] = useState('')
  const [when, setWhen] = useState('')
  const [sort, setSort] = useState<SortKey>('smart')
  const [search, setSearch] = useState('')

  const load = useCallback(() => {
    setLoading(true)
    api.loads()
      .then(d => { setLoads(d); setFailed(false) })
      .catch(() => setFailed(true))
      .finally(() => setLoading(false))
  }, [])
  useEffect(() => { load() }, [load])

  const all = useMemo(() => loads ?? [], [loads])
  const delivered = all.filter(l => l.status === 'delivered')
  const inFlight = all.filter(l => !DONE.has(l.status))
  const since = weekStart().getTime()
  const thisWeek = delivered.filter(l => Date.parse(l.delivery_time ?? l.updated_at ?? l.created_at) >= since)
  const noRate = delivered.filter(l => !l.rate)
  const sum = (ls: ApiLoad[]) => ls.reduce((s, l) => s + (l.rate ?? 0), 0)
  const rpm = rpmOf(delivered)

  const kpis: Kpi[] = [
    { key: 'delivered', label: t('Delivered, ready to bill'), value: money(sum(delivered)), note: t('{n} loads', { n: delivered.length }) },
    { key: 'week', label: t('Delivered this week'), value: money(sum(thisWeek)), note: t('{n} loads', { n: thisWeek.length }) },
    { key: 'flight', label: t('Still on the road'), value: money(sum(inFlight)), note: t('{n} loads', { n: inFlight.length }), tone: 'muted' },
    { key: 'rpm', label: t('Average rate per mile'), value: rpm ? perMile(rpm) : '—' },
    { key: 'norate', label: t('Delivered with no rate'), value: String(noRate.length), tone: noRate.length ? 'wt' : 'ok', note: noRate.length ? t('Add the rate') : t('All set') },
  ]

  const drills: Record<string, { title: string; sub: string; list: ApiLoad[] }> = {
    delivered: { title: t('Delivered, ready to bill'), sub: t('Every delivered load, newest first'), list: delivered },
    week: { title: t('Delivered this week'), sub: t('Since Monday'), list: thisWeek },
    flight: { title: t('Still on the road'), sub: t('Bill these once they deliver'), list: inFlight },
    rpm: { title: t('Average rate per mile'), sub: t('Delivered loads with both a rate and miles'), list: delivered.filter(l => l.rate && l.miles) },
    norate: { title: t('Delivered with no rate'), sub: t('Open a load to add its rate before you bill it'), list: noRate },
  }
  const d = drill ? drills[drill] : null
  const newest = (ls: ApiLoad[]) => [...ls].sort((x, y) => (y.delivery_time ?? y.created_at).localeCompare(x.delivery_time ?? x.created_at))

  // The list: every load that is or will be billed (cancelled ones are left out).
  const billable = useMemo(() => all.filter(l => billOf(l) !== null), [all])

  // Everything but the chip, so the chip counts answer "how many of these are delivered?".
  const narrowed = useMemo(() => billable.filter(l =>
    (!broker || l.broker_name === broker) &&
    inWindow(billDate(l), when) &&
    matches(search, l.load_number, l.pickup_location, l.delivery_location, l.broker_name, l.broker_email, l.driver_name),
  ), [billable, broker, when, search])

  const counts = useMemo(() => {
    const c: Record<ChipKey, number> = { all: narrowed.length, delivered: 0, road: 0, norate: 0 }
    for (const l of narrowed) {
      const b = billOf(l)
      if (b === 'road') c.road++
      else { c.delivered++; if (b === 'norate') c.norate++ }
    }
    return c
  }, [narrowed])

  const filtered = useMemo(() => {
    const out = narrowed.filter(l => {
      const b = billOf(l)
      return chip === 'all' || (chip === 'delivered' ? b !== 'road' : chip === 'road' ? b === 'road' : b === 'norate')
    })
    const latest = (a: ApiLoad, b: ApiLoad) => ts(billDate(b)) - ts(billDate(a))
    const by: Record<SortKey, (a: ApiLoad, b: ApiLoad) => number> = {
      smart:  (a, b) => GROUP_ORDER.indexOf(billOf(a)!) - GROUP_ORDER.indexOf(billOf(b)!) || latest(a, b),
      newest: latest,
      rate:   (a, b) => (b.rate ?? -1) - (a.rate ?? -1),
      broker: (a, b) => (a.broker_name ?? '~').localeCompare(b.broker_name ?? '~') || latest(a, b),
    }
    return [...out].sort(by[sort])
  }, [narrowed, chip, sort])

  const brokerOpts = useMemo(() => optionsFrom(billable, l => l.broker_name, t('All brokers')), [billable])

  function clearAll() { setChip('all'); setBroker(''); setWhen(''); setSearch('') }

  const rows: ({ kind: 'group'; g: Bill; n: number } | { kind: 'load'; l: ApiLoad })[] = []
  let last = ''
  for (const l of filtered) {
    const g = billOf(l)!
    if (sort === 'smart' && g !== last) { rows.push({ kind: 'group', g, n: filtered.filter(x => billOf(x) === g).length }); last = g }
    rows.push({ kind: 'load', l })
  }

  const chips = (Object.keys(CHIP_LABEL) as ChipKey[])
    .filter(k => k !== 'norate' || counts.norate > 0 || chip === 'norate')
    .map(k => ({ key: k, label: t(CHIP_LABEL[k]) /* i18n-ok */, count: counts[k] }))

  return (
    <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1400px]">
      <PageHeader
        eyebrow={t('Fleet')}
        title={t('Billing')}
        subtitle={t('What you can bill brokers for, built from your delivered loads.')}
        right={
          <button type="button" onClick={load} disabled={loading} className={btn.secondary} aria-label={t('Refresh billing')}>
            <RefreshCw size={14} className={cn(loading && 'animate-spin')} /> {t('Refresh')}
          </button>
        }
      />

      {failed && (
        <ErrorBanner
          title={t('Billing didn’t load')}
          body={loads ? t('The server didn’t answer. What you see may be out of date.') : undefined}
          onRetry={load}
        />
      )}

      {loads === null ? (
        !failed && (
          <section aria-hidden className="card-v5 rounded-[20px] overflow-hidden grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-px">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="px-4 py-3.5"><div className="h-3 w-2/3 skeleton rounded" /><div className="h-6 w-1/2 skeleton rounded mt-2" /></div>
            ))}
          </section>
        )
      ) : (
        <KpiStrip items={kpis} onOpen={setDrill} />
      )}

      {!(failed && loads === null) && (<>
        <Toolbar
          className="mt-7 mb-3"
          chips={{ items: chips, value: chip, onChange: k => setChip(k as ChipKey), label: t('Filter by status') }}
          search={{ value: search, onChange: setSearch, placeholder: t('Search loads, brokers, drivers') }}
          filters={[
            { key: 'broker', label: t('Broker'), value: broker, onChange: setBroker, options: brokerOpts },
            { key: 'when', label: t('Dates'), value: when, onChange: setWhen, options: dateWindowOptions() },
          ]}
          sort={{ value: sort, onChange: v => setSort(v as SortKey), options: [
            { value: 'smart', label: t('By billing status, then date') },
            { value: 'newest', label: t('Newest first') },
            { value: 'rate', label: t('Rate, highest first') },
            { value: 'broker', label: t('Broker, A to Z') },
          ] }}
          onClear={clearAll}
          shown={filtered.length}
          total={billable.length}
        />

        <ListCard title={t('Loads to bill')} ariaLabel={t('Loads to bill')}>
          {loads === null ? <SkeletonRows n={6} /> : filtered.length === 0 ? (
            billable.length === 0
              ? <EmptyState icon={Receipt} title={t('Nothing to bill yet')} body={t('Delivered loads show up here, ready to bill the broker.')} />
              : <EmptyState icon={Search} title={t('Nothing matches')} body={t('Try another status or clear the search.')} onClear={clearAll} />
          ) : (
            <>
              <div className={cn('hidden md:grid gap-4 px-5 py-3 border-b border-border', COLS)}>
                {['Lane', 'Dates', 'Broker', 'Rate', 'Status', ''].map((h, i) => (
                  <p key={i} className={cn('eyebrow', h === 'Rate' && 'text-right')}>{h && t(h) /* i18n-ok */}</p>
                ))}
              </div>
              <div>
                {rows.map(r => r.kind === 'group'
                  ? <GroupHeader key={'g' + r.g} label={t(GROUP_LABEL[r.g]) /* i18n-ok */} count={r.n} color={GROUP_COLOR[r.g]} />
                  : <BillRow key={r.l.id} l={r.l} />)}
              </div>
            </>
          )}

          {billable.length > 0 && (
            <div className="px-5 py-3 border-t border-border flex flex-wrap items-center justify-between gap-3 text-[14px] text-t-subtle">
              <p>
                {filtered.length === billable.length
                  ? (billable.length === 1 ? t('1 load') : t('{n} loads', { n: billable.length }))
                  : t('{shown} of {n} loads', { shown: filtered.length, n: billable.length })}
              </p>
              <p>
                {t('Revenue shown')} <span className="text-t-muted tabular-nums">{money(sum(filtered))}</span>
              </p>
            </div>
          )}
        </ListCard>
      </>)}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-6">
        <ListCard title={t('Invoices')} className="min-w-0">
          <div className="divide-y divide-border">
            <div className="px-4 md:px-5 py-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[15.5px] font-medium text-t-primary">{t('Invoice tracking')}</p>
                <p className="text-[14px] text-t-subtle mt-1">{t('Olink does not send or track broker invoices yet. Until it does, bill the delivered loads above from your own system.')}</p>
              </div>
              <NotConnected>{t('Not connected yet')}</NotConnected>
            </div>
            <div className="px-4 md:px-5 py-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[15.5px] font-medium text-t-primary">{t('Factoring partner')}</p>
                <p className="text-[14px] text-t-subtle mt-1">{t('No factoring company is linked to Olink.')}</p>
              </div>
              <NotConnected>{t('Not connected yet')}</NotConnected>
            </div>
          </div>
        </ListCard>
        <ListCard title={t('Related')} className="min-w-0">
          <div className="divide-y divide-border">
            <Row href="/payroll" title={t('Driver pay')} subtitle={t('Settlements and pay statements')} />
            <Row href="/settings?tab=billing" title={t('Your Olink plan')} subtitle={t('Plan, billing period and renewal')} />
          </div>
        </ListCard>
      </div>

      <SlideOut open={!!d} onClose={() => setDrill(null)} title={d?.title ?? ''} subtitle={d?.sub} width="w-full sm:w-[480px]">
        {d && (
          <div className="px-5 sm:px-6 pt-5 pb-8">
            <p className="text-[14px] text-t-subtle mb-3">{t('{n} loads · {total}', { n: d.list.length, total: money(sum(d.list)) })}</p>
            <Panel>
              {d.list.length === 0
                ? <p className="px-4 py-6 text-[14.5px] text-t-subtle">{t('Nothing here right now.')}</p>
                : newest(d.list).map(l => <LoadRow key={l.id} load={l} />)}
            </Panel>
            <Link href="/loads" className="inline-block mt-4 text-[14.5px] text-accent hover:underline">{t('Open all loads')} ›</Link>
          </div>
        )}
      </SlideOut>
    </div>
  )
}

const COLS = 'grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,1.2fr)_104px_150px_20px]'

/** One load to bill; it opens on the Loads page, where the rate and documents live. */
function BillRow({ l }: { l: ApiLoad }) {
  const day = (iso: string | null | undefined) => iso ? new Date(iso).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' }) : null
  const b = billOf(l)
  const when = l.status === 'delivered'
    ? (day(l.delivery_time) ? t('Delivered {date}', { date: day(l.delivery_time)! }) : null)
    : (day(l.pickup_time) ? t('Pickup {date}', { date: day(l.pickup_time)! }) : null)
  const status = b === 'norate'
    ? <StatusDot color={tone.warning} label={t('No rate yet')} />
    : <StatusDot status={l.status} />
  return (
    <Link
      href={`/loads?open=${encodeURIComponent(l.id)}`}
      className="block border-t border-border first:border-t-0 hover:bg-raised/70 transition-colors focus:outline-none focus-visible:bg-raised"
    >
      {/* Phone: lane and rate on top, load number, date and broker below */}
      <div className="md:hidden px-4 py-3">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-[15.5px] font-medium text-t-primary min-w-0 truncate">{laneOf(l)}</span>
          <span className={cn('text-[15.5px] tabular-nums shrink-0', l.rate ? 'text-t-primary font-semibold' : 'text-t-subtle')}>{l.rate ? money(l.rate) : '—'}</span>
        </div>
        <p className="mt-1 truncate text-[13.5px] text-t-subtle">
          {[l.load_number && `#${l.load_number}`, when, l.broker_name].filter(Boolean).join(' · ') || '—'}
        </p>
        <div className="mt-1.5">{status}</div>
      </div>

      {/* Desktop */}
      <div className={cn('hidden md:grid gap-4 px-5 min-h-[60px] py-2.5 items-center', COLS)}>
        <div className="min-w-0">
          <p className="text-[15.5px] text-t-primary truncate">{laneOf(l)}</p>
          <p className="text-[13px] text-t-subtle mt-0.5 truncate font-mono">
            {[l.load_number && `#${l.load_number}`, l.driver_name].filter(Boolean).join(' · ') || '—'}
          </p>
        </div>
        <span className="text-[14px] text-t-muted truncate">{when ?? '—'}</span>
        <span className="text-[14.5px] text-t-subtle truncate">{l.broker_name ?? '—'}</span>
        <span className={cn('text-right text-[15.5px] tabular-nums', l.rate ? 'text-t-primary font-medium' : 'text-t-subtle')}>{l.rate ? money(l.rate) : '—'}</span>
        {status}
        <ChevronRight size={15} className="text-t-subtle" />
      </div>
    </Link>
  )
}
