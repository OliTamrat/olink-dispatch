'use client'

import { tone, alpha } from '@/lib/palette'
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Search, Loader2, Mail, Phone, ArrowRight, Send, CheckCircle2, PackageSearch } from 'lucide-react'
import { cn } from '@/lib/utils'
import SlideOut from '@/components/SlideOut'
import { PageHeader, SectionLabel, Panel, StatusDot, btn } from '@/components/ui'
import { ListCard, Toolbar, EmptyState, ErrorBanner, SkeletonRows, matches } from '@/components/ListKit'
import { api, type LoadSearchResult, type LoadSearchResponse } from '@/lib/api'
import { t, dateLocale } from '@/lib/i18n'

/**
 * Find loads — natural-language search over the connected load boards.
 *
 * The search parses a two-letter pickup state (and optionally a destination)
 * out of the query. Today the only live source is Warp Freight quotes. The
 * search returns every board it knows with whether it is connected (DAT and
 * Truckstop wait on partner access), and the page names the ones that are not,
 * rather than implying a full load board is behind the search.
 *
 * An offer never goes straight to a broker: it lands in Approvals as a draft
 * and is sent from the carrier's mailbox only when someone approves it there.
 */

// Sent as the query and the search expects English, so these stay untranslated.
const QUICK_SEARCHES = [
  'Flatbeds from Dallas TX, any destination',
  'Reefer loads from Chicago IL, high RPM',
  'Dry van from GA to FL',
  'All loads from Rockville MD, $3+ per mile',
]

const VERDICT_META: Record<string, { label: string; color: string }> = {
  premium:      { label: 'Premium',      color: tone.success },
  recommended:  { label: 'Recommended',  color: tone.info },
  below_market: { label: 'Below market', color: tone.warning },
  skip:         { label: 'Skip',         color: tone.muted },
}

const SOURCE_LABEL: Record<string, string> = {
  '123loadboard': '123Loadboard',
  dat: 'DAT',
  truckstop: 'Truckstop',
  warp: 'Warp Freight',
}

function sourceName(s: string): string {
  return SOURCE_LABEL[s] ?? s
}

function usd(n: number): string {
  return `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
}

function rpmColor(rpm: number): string {
  return rpm >= 3 ? tone.success : rpm >= 2 ? tone.warning : tone.error
}

function words(s: string | null | undefined): string {
  if (!s) return ''
  const w = s.replace(/_/g, ' ')
  return w.charAt(0).toUpperCase() + w.slice(1)
}

/** Equipment enum as words, in the operator's language (labels live in loads.json). */
function equipment(s: string | null | undefined): string {
  const w = words(s)
  return w ? t(w) : '' // i18n-ok
}

/** Verdict label in the operator's language. */
function verdictLabel(v: { label: string }): string {
  return t(v.label) // i18n-ok
}

/**
 * A place as a dispatcher reads it. Warp quotes come back as "TX (75201)" (state
 * and ZIP, no city); 123Loadboard as "TX (Dallas)". The first reads "TX 75201",
 * the second "Dallas, TX"; anything else is shortened to its city and state.
 */
function placeOf(s: string | null | undefined): string {
  if (!s) return '—'
  const m = s.trim().match(/^([A-Za-z]{2})\s*\((.*)\)$/)
  if (m) {
    const st = m[1].toUpperCase()
    const inner = m[2].trim()
    if (!inner) return st
    return /^\d{5}(-\d{4})?$/.test(inner) ? `${st} ${inner}` : `${inner}, ${st}`
  }
  const parts = s.split(',').map(x => x.trim()).filter(Boolean)
  if (parts.length >= 3 && /^(USA|US|United States)$/i.test(parts[parts.length - 1])) parts.pop()
  if (parts.length >= 2) return `${parts[parts.length - 2]}, ${parts[parts.length - 1].replace(/\s*\d{5}(-\d{4})?$/, '')}`
  return s
}
const laneOf = (l: LoadSearchResult) => `${placeOf(l.origin)} → ${placeOf(l.destination)}`

/** "Dec 14" from a date or date-time. A bare YYYY-MM-DD is read as a local date so it doesn't slip a day. */
function fmtDay(s: string | null | undefined): string | null {
  if (!s) return null
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(s)
  if (Number.isNaN(d.getTime())) return s
  return d.toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' })
}
const dayNum = (s: string | null | undefined) => {
  if (!s) return Infinity
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  const v = (m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(s)).getTime()
  return Number.isNaN(v) ? Infinity : v
}

/** Warp quotes carry no mileage: the server estimates miles from transit days, so miles and $/mi are estimates. */
const milesEstimated = (l: LoadSearchResult) => l.source === 'warp'

/** Label/value line used inside detail panels. */
function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3">
      <span className="text-[14.5px] text-t-subtle">{label}</span>
      <span className="text-[15px] text-t-primary text-right min-w-0 truncate">{children}</span>
    </div>
  )
}

function MarketBar({ rate, avg }: { rate: number; avg: number }) {
  const low = avg * 0.8
  const high = avg * 1.2
  const range = high - low
  const pct = Math.max(0, Math.min(100, ((rate - low) / range) * 100))
  const avgPct = ((avg - low) / range) * 100
  const isBelow = rate < avg
  const c = isBelow ? tone.warning : tone.success

  return (
    <div className="px-4 py-4 space-y-2">
      <div className="flex items-baseline justify-between">
        <span className="text-[13.5px] text-t-subtle tabular-nums">{usd(low)}</span>
        <span className="text-[14.5px] font-medium tabular-nums" style={{ color: c }}>
          {usd(rate)} · {isBelow ? t('below average') : t('above average')}
        </span>
        <span className="text-[13.5px] text-t-subtle tabular-nums">{usd(high)}</span>
      </div>
      <div className="relative h-1.5 bg-raised rounded-full overflow-hidden">
        <div className="absolute top-0 h-full rounded-full" style={{ left: 0, width: `${pct}%`, background: c }} />
        <div className="absolute top-0 h-full w-0.5 bg-t-subtle/70" style={{ left: `${avgPct}%` }} />
      </div>
      <p className="text-[13.5px] text-t-subtle">{t('Lane average {avg}, from your lane history.', { avg: usd(avg) })}</p>
    </div>
  )
}

function LoadDetailPanel({ load, onOffer, offering }: { load: LoadSearchResult; onOffer: (rate?: number) => void; offering: boolean }) {
  const [bidRate, setBidRate] = useState('')
  const vm = VERDICT_META[load.ai_verdict] || VERDICT_META.recommended

  const details = [
    { label: t('Equipment'), value: equipment(load.equipment_type) },
    { label: t('Commodity'), value: load.commodity },
    { label: t('Weight'), value: load.weight_lbs ? `${load.weight_lbs.toLocaleString()} lbs` : null },
    { label: t('Pickup'), value: fmtDay(load.pickup_date) },
    { label: t('Delivery'), value: fmtDay(load.delivery_date) },
    { label: t('Deadhead'), value: load.deadhead_miles ? `${load.deadhead_miles} mi` : null },
  ].filter(r => r.value)

  return (
    <div className="flex flex-col min-h-full">
      <div className="p-6 flex-1">
        {/* Score + verdict */}
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="eyebrow mb-1.5">{t('Fit score')}</p>
            <div className="flex items-baseline gap-3">
              <span className="font-display text-[50px] leading-none tabular-nums" style={{ color: vm.color }}>{Math.round(load.ai_score)}</span>
              <StatusDot color={vm.color} label={verdictLabel(vm)} />
            </div>
          </div>
          <div className="text-right">
            <p className="text-[14.5px] text-t-muted">
              {load.driver_count === 1 ? t('1 driver available') : t('{n} drivers available', { n: load.driver_count })}
            </p>
            <p className="text-[13.5px] text-t-subtle mt-0.5">{t('via {source}', { source: sourceName(load.source) })}</p>
          </div>
        </div>

        {/* Route + money */}
        <SectionLabel>{t('Route')}</SectionLabel>
        <Panel>
          <div className="px-4 py-4 flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[16.5px] font-medium text-t-primary truncate">{placeOf(load.origin)}</p>
              <p className="text-[13.5px] text-t-subtle">{t('Origin')}</p>
            </div>
            <ArrowRight size={14} className="text-t-subtle shrink-0" />
            <div className="min-w-0 flex-1 text-right">
              <p className="text-[16.5px] font-medium text-t-primary truncate">{placeOf(load.destination)}</p>
              <p className="text-[13.5px] text-t-subtle">{t('Destination')}</p>
            </div>
          </div>
          <div className="grid grid-cols-3 divide-x divide-border">
            <div className="px-4 py-3">
              <p className="font-display text-[29px] leading-none text-t-primary tabular-nums">{load.rate ? usd(load.rate) : '—'}</p>
              <p className="text-[13.5px] text-t-subtle mt-1.5">{t('Rate')}</p>
            </div>
            <div className="px-4 py-3">
              <p className="font-display text-[29px] leading-none tabular-nums" style={load.rate_per_mile ? { color: rpmColor(load.rate_per_mile) } : undefined}>
                {load.rate_per_mile ? `$${load.rate_per_mile.toFixed(2)}` : '—'}
              </p>
              <p className="text-[13.5px] text-t-subtle mt-1.5">{t('Per mile')}</p>
            </div>
            <div className="px-4 py-3">
              <p className="font-display text-[29px] leading-none text-t-primary tabular-nums">{load.miles?.toLocaleString() ?? '—'}</p>
              <p className="text-[13.5px] text-t-subtle mt-1.5">{t('Miles')}</p>
            </div>
          </div>
          {milesEstimated(load) && (
            <p className="px-4 py-2.5 border-t border-border text-[13.5px] text-t-subtle">
              {t('Warp Freight quotes carry no mileage, so miles and the per-mile rate are estimated from transit days.')}
            </p>
          )}
        </Panel>

        {load.rate && load.market_rate_avg && (
          <>
            <SectionLabel>{t('Market rate')}</SectionLabel>
            <Panel><MarketBar rate={load.rate} avg={load.market_rate_avg} /></Panel>
          </>
        )}

        {details.length > 0 && (
          <>
            <SectionLabel>{t('Details')}</SectionLabel>
            <Panel>
              {details.map(r => <InfoRow key={r.label} label={r.label}>{r.value}</InfoRow>)}
            </Panel>
          </>
        )}

        {(load.broker_name || load.broker_email || load.broker_phone) && (
          <>
            <SectionLabel>{t('Broker')}</SectionLabel>
            <Panel>
              {load.broker_name && <InfoRow label={t('Name')}>{load.broker_name}</InfoRow>}
              {load.broker_mc && <InfoRow label={t('MC number')}><span className="font-mono text-[14px]">{load.broker_mc}</span></InfoRow>}
              {load.broker_email && (
                <InfoRow label={t('Email')}>
                  <span className="inline-flex items-center gap-1.5 text-accent"><Mail size={12} /> {load.broker_email}</span>
                </InfoRow>
              )}
              {load.broker_phone && (
                <InfoRow label={t('Phone')}>
                  <span className="inline-flex items-center gap-1.5 text-t-muted"><Phone size={12} /> {load.broker_phone}</span>
                </InfoRow>
              )}
            </Panel>
          </>
        )}

        {/* Offer */}
        <SectionLabel>{t('Offer on this load')}</SectionLabel>
        <Panel>
          {load.broker_email ? (
            <div className="px-4 py-4 space-y-3">
              <label className="block">
                <span className="text-[14.5px] text-t-subtle">{t('Your rate (optional)')}</span>
                <div className="relative mt-1.5">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-t-subtle text-[15.5px]">$</span>
                  <input
                    type="number"
                    min={1}
                    value={bidRate}
                    onChange={e => setBidRate(e.target.value)}
                    placeholder={load.rate ? String(load.rate) : t('Rate')}
                    className="w-full h-10 bg-bg border border-border rounded-lg pl-7 pr-3 text-[15.5px] text-t-primary tabular-nums outline-none focus:border-accent/60 transition-colors"
                  />
                </div>
              </label>
              <p className="text-[14px] text-t-subtle leading-relaxed">
                {t('Your offer goes to Approvals as a draft email. It goes to the broker from your mailbox only after you approve it there.')}
              </p>
            </div>
          ) : (
            <p className="px-4 py-4 text-[14px] text-t-subtle leading-relaxed">
              {load.broker_phone
                ? t('This load has no broker email, so there is nothing to send. Call {phone} to offer on it.', { phone: load.broker_phone })
                : t('This load has no broker email or phone, so there is no way to offer on it from here.')}
            </p>
          )}
        </Panel>
      </div>

      {load.broker_email && (
        <div className="sticky bottom-0 border-t border-border bg-bg px-6 py-4 flex justify-end">
          <button
            onClick={() => onOffer(bidRate ? parseFloat(bidRate) : undefined)}
            disabled={offering}
            className={btn.primary}
          >
            {offering ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
            {offering ? t('Adding…') : t('Send to approvals')}
          </button>
        </div>
      )}
    </div>
  )
}

const VERDICT_KEYS = ['all', 'premium', 'recommended', 'below_market', 'skip'] as const
type VerdictKey = typeof VERDICT_KEYS[number]

type SortKey = 'fit' | 'rate' | 'rpm' | 'pickup' | 'miles'

export default function FindLoadsPage() {
  const [query, setQuery]       = useState('')
  const [lastQuery, setLastQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [response, setResponse] = useState<LoadSearchResponse | null>(null)
  const [selected, setSelected] = useState<LoadSearchResult | null>(null)
  const [offering, setOffering] = useState(false)
  const [offer, setOffer]       = useState<{ draft: string; broker: string } | null>(null)
  const [filter, setFilter]     = useState<VerdictKey>('all')
  const [refine, setRefine]     = useState('')
  const [dest, setDest]         = useState('')
  const [equip, setEquip]       = useState('')
  const [broker, setBroker]     = useState('')
  const [sort, setSort]         = useState<SortKey>('fit')
  const [error, setError]       = useState<string | null>(null)

  async function handleSearch(q?: string) {
    const searchQuery = q || query
    if (!searchQuery.trim()) return
    setSearching(true)
    setError(null)
    setLastQuery(searchQuery)
    try {
      const res = await api.searchLoads({ query: searchQuery })
      setResponse(res)
      setFilter('all'); setRefine(''); setDest(''); setEquip(''); setBroker(''); setSort('fit')
    } catch (e) {
      setError(e instanceof Error ? e.message : t('Search failed'))
    } finally {
      setSearching(false)
    }
  }

  // Home's "Find loads" box hands the question over as ?q=…; run it straight away.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('q')
    if (q) { setQuery(q); handleSearch(q) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function handleOffer(rate?: number) {
    if (!selected) return
    setOffering(true)
    try {
      const res = await api.offerLoad(selected.cache_id, rate)
      setOffer({ draft: res.draft, broker: selected.broker_email ?? '' })
    } catch (e) {
      alert(e instanceof Error ? e.message : t('Bid failed'))
    } finally {
      setOffering(false)
    }
  }

  // Boards the search knows of but could not use, named on the page so a
  // short result list is never mistaken for the whole market.
  const offBoards = (response?.boards ?? []).filter(b => !b.connected).map(b => sourceName(b.source))
  // Boards this search actually asked. Older API replies have no `searched`
  // flag; they only ever searched Warp Freight.
  const boards = response?.boards ?? []
  const searchedBoards = boards.some(b => b.searched !== undefined)
    ? boards.filter(b => b.searched).map(b => sourceName(b.source))
    : ['Warp Freight']
  const onlyWarp = searchedBoards.length === 1 && searchedBoards[0] === 'Warp Freight'
  // Connected boards that failed this time, with what the board said.
  const failedBoards = boards.filter(b => b.connected && b.problem)

  const results = useMemo(() => response?.results ?? [], [response])

  // Everything but the verdict chip, so each chip answers "how many of these are premium?".
  const narrowed = useMemo(() => results.filter(r =>
    (!dest || placeOf(r.destination) === dest) &&
    (!equip || equipment(r.equipment_type) === equip) &&
    (!broker || r.broker_name === broker) &&
    matches(refine, placeOf(r.origin), placeOf(r.destination), r.origin, r.destination, r.broker_name, r.commodity, equipment(r.equipment_type)),
  ), [results, dest, equip, broker, refine])

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: narrowed.length, premium: 0, recommended: 0, below_market: 0, skip: 0 }
    for (const r of narrowed) c[r.ai_verdict] = (c[r.ai_verdict] ?? 0) + 1
    return c
  }, [narrowed])

  const filtered = useMemo(() => {
    const out = narrowed.filter(r => filter === 'all' || r.ai_verdict === filter)
    const by: Record<SortKey, (a: LoadSearchResult, b: LoadSearchResult) => number> = {
      fit:    (a, b) => b.ai_score - a.ai_score,
      rate:   (a, b) => (b.rate ?? -1) - (a.rate ?? -1),
      rpm:    (a, b) => (b.rate_per_mile ?? -1) - (a.rate_per_mile ?? -1),
      pickup: (a, b) => dayNum(a.pickup_date) - dayNum(b.pickup_date) || b.ai_score - a.ai_score,
      miles:  (a, b) => (a.miles ?? Infinity) - (b.miles ?? Infinity),
    }
    return [...out].sort(by[sort])
  }, [narrowed, filter, sort])

  const destOpts = useMemo(() => {
    const set = Array.from(new Set(results.map(r => placeOf(r.destination)))).sort((a, b) => a.localeCompare(b))
    return [{ value: '', label: t('All destinations') }, ...set.map(v => ({ value: v, label: v }))]
  }, [results])
  const equipOpts = useMemo(() => {
    const set = Array.from(new Set(results.map(r => equipment(r.equipment_type)).filter(Boolean))).sort((a, b) => a.localeCompare(b))
    return [{ value: '', label: t('All equipment') }, ...set.map(v => ({ value: v, label: v }))]
  }, [results])
  const brokerOpts = useMemo(() => {
    const set = Array.from(new Set(results.map(r => r.broker_name).filter((x): x is string => !!x))).sort((a, b) => a.localeCompare(b))
    return [{ value: '', label: t('All brokers') }, ...set.map(v => ({ value: v, label: v }))]
  }, [results])

  function clearAll() {
    setFilter('all'); setRefine(''); setDest(''); setEquip(''); setBroker('')
  }

  const parsed = response?.parsed_params
  const parsedBits = parsed ? [
    parsed.origin ? t('from {place}', { place: parsed.origin }) : null,
    parsed.destination ? t('to {place}', { place: parsed.destination }) : null,
    parsed.equipment ? equipment(parsed.equipment) : null,
    parsed.min_rpm ? t('${n}+ per mile', { n: parsed.min_rpm }) : null,
  ].filter(Boolean) : []

  const verdictChips = VERDICT_KEYS
    .filter(k => k === 'all' || k !== 'skip' || counts.skip > 0 || filter === 'skip')
    .map(k => ({ key: k, label: k === 'all' ? t('All') : verdictLabel(VERDICT_META[k]), count: counts[k] ?? 0 }))

  const hasResults = !!response && !searching && results.length > 0
  const anyEstimated = filtered.some(milesEstimated)

  return (
    <>
      <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1400px]">
        <PageHeader
          eyebrow={t('Load board')}
          title={t('Find loads')}
          subtitle={t('Describe the freight you want in plain words. Results are ranked by how well they pay for your fleet.')}
        />

        {/* Search: the question that fetches results */}
        <ListCard title={t('Search the load boards')}>
          <div className="p-4 md:p-5">
            <form
              className="flex flex-wrap items-center gap-3"
              onSubmit={e => { e.preventDefault(); handleSearch() }}
            >
              <div className="flex-1 min-w-[min(100%,260px)] flex items-center gap-3 h-12 rounded-xl border border-border bg-bg px-4 focus-within:border-accent/60 transition-colors">
                <Search size={17} className="text-t-subtle shrink-0" />
                <input
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder="Reefer loads from Chicago IL, $3+ per mile"
                  aria-label={t('Describe the loads you want')}
                  className="bg-transparent text-[17px] text-t-primary placeholder:text-subtle outline-none w-full min-w-0"
                />
              </div>
              <button type="submit" disabled={searching || !query.trim()} className={cn(btn.primary, 'h-12 px-6 w-full sm:w-auto')}>
                {searching ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />}
                {t('Search')}
              </button>
            </form>
            <div className="flex items-center gap-2 flex-wrap mt-4">
              <span className="text-[14px] text-t-subtle mr-1">{t('Try')}</span>
              {QUICK_SEARCHES.map(q => (
                <button
                  key={q}
                  onClick={() => { setQuery(q); handleSearch(q) }}
                  className="text-[14px] px-3 py-1.5 rounded-full border border-border text-t-muted hover:text-t-primary hover:bg-raised transition-colors text-left"
                >
                  {q}
                </button>
              ))}
            </div>
            <p className="text-[14px] text-t-subtle mt-4 leading-relaxed">
              {t('Write the pickup state as two letters (TX, IL, GA). Quotes come from Warp Freight today. DAT, Truckstop and 123Loadboard are not connected yet.')}
            </p>
          </div>
        </ListCard>

        {error && (
          <div className="mt-6">
            <ErrorBanner title={t('The search didn’t finish')} body={error} onRetry={lastQuery ? () => handleSearch(lastQuery) : undefined} />
          </div>
        )}

        {hasResults && (
          <Toolbar
            className="mt-7 mb-3"
            chips={{ items: verdictChips, value: filter, onChange: k => setFilter(k as VerdictKey), label: t('Filter by fit') }}
            search={{ value: refine, onChange: setRefine, placeholder: t('Narrow by place or broker') }}
            filters={[
              { key: 'dest', label: t('Destination'), value: dest, onChange: setDest, options: destOpts },
              { key: 'equip', label: t('Equipment'), value: equip, onChange: setEquip, options: equipOpts },
              { key: 'broker', label: t('Broker'), value: broker, onChange: setBroker, options: brokerOpts },
            ]}
            sort={{ value: sort, onChange: v => setSort(v as SortKey), options: [
              { value: 'fit', label: t('Best fit first') },
              { value: 'rate', label: t('Rate, highest first') },
              { value: 'rpm', label: t('Per mile, highest first') },
              { value: 'pickup', label: t('Pickup, soonest first') },
              { value: 'miles', label: t('Miles, shortest first') },
            ] }}
            onClear={clearAll}
            shown={filtered.length}
            total={results.length}
          />
        )}

        <ListCard
          className={cn(!hasResults && 'mt-7')}
          title={t('Results')}
          count={response && !searching ? results.length : undefined}
          right={hasResults ? (
            <p className="text-[13.5px] text-t-subtle truncate">
              {response!.total === 1
                ? t('1 load from {sources}', { sources: response!.sources.map(sourceName).join(', ') })
                : t('{n} loads from {sources}', { n: response!.total, sources: response!.sources.map(sourceName).join(', ') })}
              {parsedBits.length > 0 && <> · {t('read as {terms}', { terms: parsedBits.join(', ') })}</>}
            </p>
          ) : undefined}
        >
          {searching ? (
            <>
              <p className="eyebrow px-4 md:px-5 pt-4">{t('Searching and ranking')}</p>
              <SkeletonRows n={5} />
            </>
          ) : !response ? (
            <EmptyState
              icon={PackageSearch}
              title={t('Ask for the freight you want')}
              body={error ? undefined : t('Name a pickup state, and a destination or equipment if you have one in mind. Each result gets a fit score, and you can draft a broker email from any of them.')}
            />
          ) : results.length === 0 ? (
            !parsed?.origin ? (
              <EmptyState
                icon={PackageSearch}
                title={t('We need a pickup state')}
                body={t('The search could not find a two-letter state in “{q}”. Try something like “dry van from GA to FL”.', { q: response.query ?? '' })}
              />
            ) : (
              <EmptyState
                icon={PackageSearch}
                title={t('No loads came back')}
                body={(parsed.destination
                  ? t('Nothing was quoted from {origin} to {destination} right now.', { origin: parsed.origin, destination: parsed.destination })
                  : t('Nothing was quoted from {origin} right now.', { origin: parsed.origin }))
                  + (offBoards.length > 0
                    ? ' ' + (onlyWarp
                      ? t('Only Warp Freight was searched. Not connected yet: {boards}.', { boards: offBoards.join(', ') })
                      : t('Searched {searched}. Not connected yet: {boards}.', { searched: searchedBoards.join(', '), boards: offBoards.join(', ') }))
                    : '')
                  + failedBoards.map(b => ' ' + t('Couldn’t search {board} this time. {problem}', { board: sourceName(b.source), problem: b.problem ?? '' })).join('')}
              />
            )
          ) : filtered.length === 0 ? (
            <EmptyState icon={Search} title={t('Nothing matches')} body={t('None of the {n} results fit these filters.', { n: results.length })} onClear={clearAll} />
          ) : (
            <>
              <div className={cn('hidden md:grid gap-4 px-5 py-3 border-b border-border', COLS)}>
                {['Fit', 'Lane', 'Pickup', 'Equipment', 'Broker', 'Rate', 'Per mile'].map(h => (
                  <p key={h} className={cn('eyebrow', (h === 'Rate' || h === 'Per mile') && 'text-right')}>{t(h) /* i18n-ok */}</p>
                ))}
              </div>
              <div>
                {filtered.map((ld, i) => (
                  <ResultRow
                    key={ld.cache_id}
                    ld={ld}
                    rank={sort === 'fit' ? i + 1 : null}
                    active={selected?.cache_id === ld.cache_id}
                    onOpen={() => { setSelected(ld); setOffer(null) }}
                  />
                ))}
              </div>
            </>
          )}

          {hasResults && (
            <div className="px-5 py-3 border-t border-border flex flex-wrap items-center justify-between gap-3 text-[14px] text-t-subtle">
              <p>
                {filtered.length === results.length
                  ? (results.length === 1 ? t('1 load') : t('{n} loads', { n: results.length }))
                  : t('{shown} of {n} loads', { shown: filtered.length, n: results.length })}
              </p>
              {anyEstimated && <p>{t('Miles and per-mile rates from Warp Freight are estimates.')}</p>}
              {offBoards.length > 0 && <p>{t('Not connected yet: {boards}.', { boards: offBoards.join(', ') })}</p>}
              {failedBoards.map(b => (
                <p key={b.source} role="status">{t('Couldn’t search {board} this time. {problem}', { board: sourceName(b.source), problem: b.problem ?? '' })}</p>
              ))}
            </div>
          )}
        </ListCard>
      </div>

      {/* Detail slide-out */}
      <SlideOut
        open={selected !== null}
        onClose={() => { setSelected(null); setOffer(null) }}
        title={selected ? laneOf(selected) : ''}
        subtitle={selected ? `${sourceName(selected.source)} · ${equipment(selected.equipment_type) || t('Any equipment')}` : ''}
        width="w-[460px]"
      >
        {selected && !offer && <LoadDetailPanel load={selected} onOffer={handleOffer} offering={offering} />}

        {/* Offer queued */}
        {selected && offer && (
          <div className="flex flex-col min-h-full">
            <div className="p-6 flex-1">
              <p className="eyebrow mb-1.5">{t('Offer')}</p>
              <p className="font-display text-[27px] text-t-primary leading-tight">{t('Waiting in Approvals')}</p>
              <div className="mt-3 flex items-center gap-2">
                <StatusDot color={tone.info} label={t('Not sent yet')} />
              </div>
              <SectionLabel>{t('Draft email')}</SectionLabel>
              <Panel>
                <InfoRow label={t('Send to')}>{offer.broker || '—'}</InfoRow>
                <div className="px-4 py-4 text-[15.5px] text-t-muted leading-relaxed whitespace-pre-wrap">
                  {offer.draft}
                </div>
              </Panel>
              <p className="text-[14px] text-t-subtle leading-relaxed mt-4">
                {t('Approve it, change it or reject it in Approvals. Nothing reaches the broker until you do.')}
              </p>
            </div>
            <div className="sticky bottom-0 border-t border-border bg-bg px-6 py-4 flex justify-end gap-2">
              <button onClick={() => setOffer(null)} className={btn.secondary}>
                {t('Back to the load')}
              </button>
              <Link href="/approvals" className={btn.primary}>
                <CheckCircle2 size={14} /> {t('Open Approvals')}
              </Link>
            </div>
          </div>
        )}
      </SlideOut>
    </>
  )
}

const COLS = 'grid-cols-[72px_minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_96px_88px]'

/** One result: fit score, lane (city/state or state and ZIP), pickup day, equipment, broker, rate and $/mi. */
function ResultRow({ ld, rank, active, onOpen }: { ld: LoadSearchResult; rank: number | null; active: boolean; onOpen: () => void }) {
  const vm = VERDICT_META[ld.ai_verdict] || VERDICT_META.recommended
  const est = milesEstimated(ld)
  const pu = fmtDay(ld.pickup_date)
  const del = fmtDay(ld.delivery_date)
  const dates = pu && del ? `${pu} → ${del}` : pu ? t('Pickup {date}', { date: pu }) : del ? t('Delivery {date}', { date: del }) : null
  const miles = ld.miles ? `${est ? '~' : ''}${ld.miles.toLocaleString('en-US')} mi` : null
  const rpm = ld.rate_per_mile ? `${est ? '~' : ''}$${ld.rate_per_mile.toFixed(2)}/mi` : null
  const brokerLine = [ld.broker_name, ld.broker_name === sourceName(ld.source) ? null : sourceName(ld.source)].filter(Boolean).join(' · ')
  const score = (
    <span
      className="w-10 h-10 rounded-full flex items-center justify-center font-display text-[18px] tabular-nums shrink-0"
      style={{ color: vm.color, background: alpha(vm.color, 0.1), boxShadow: `inset 0 0 0 1px ${alpha(vm.color, 0.35)}` }}
      title={t('Fit score')}
    >
      {Math.round(ld.ai_score)}
    </span>
  )
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'w-full text-left border-t border-border first:border-t-0 hover:bg-raised/70 transition-colors focus:outline-none focus-visible:bg-raised',
        active && 'bg-raised/70 shadow-[inset_2px_0_0_rgb(var(--accent))]',
      )}
    >
      {/* Phone: score, lane and rate on top; dates, equipment, broker and $/mi below */}
      <div className="md:hidden flex items-start gap-3 px-4 py-3">
        {score}
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[15.5px] font-medium text-t-primary min-w-0 truncate">{laneOf(ld)}</span>
            <span className={cn('text-[15.5px] tabular-nums shrink-0', ld.rate ? 'text-t-primary font-semibold' : 'text-t-subtle')}>{ld.rate ? usd(ld.rate) : '—'}</span>
          </div>
          <div className="flex items-center justify-between gap-3 mt-1">
            <span className="min-w-0 flex-1 truncate text-[13.5px] text-t-subtle">
              {[dates, equipment(ld.equipment_type) || t('Any equipment'), miles, brokerLine].filter(Boolean).join(' · ')}
            </span>
            {rpm && <span className="shrink-0 text-[13px] tabular-nums" style={{ color: rpmColor(ld.rate_per_mile!) }}>{rpm}</span>}
          </div>
          <div className="mt-1.5 flex items-center gap-2">
            <StatusDot color={vm.color} label={verdictLabel(vm)} />
            {ld.broker_email && <Mail size={12} className="text-t-subtle" aria-label={t('Broker email on file')} />}
          </div>
        </div>
      </div>

      {/* Desktop */}
      <div className={cn('hidden md:grid gap-4 px-5 min-h-[64px] py-2.5 items-center', COLS)}>
        <div className="flex items-center gap-2">
          {rank !== null && <span className="w-5 text-right text-[13px] text-t-subtle tabular-nums">{rank}</span>}
          {score}
        </div>
        <div className="min-w-0">
          <p className="text-[15.5px] text-t-primary truncate inline-flex items-center gap-2 max-w-full">
            <span className="truncate">{laneOf(ld)}</span>
            {ld.broker_email && <Mail size={12} className="text-t-subtle shrink-0" aria-label={t('Broker email on file')} />}
          </p>
          <p className="text-[13px] mt-0.5 truncate flex items-center gap-2">
            <StatusDot color={vm.color} label={verdictLabel(vm)} />
            {miles && <span className="text-t-subtle font-mono">{miles}</span>}
          </p>
        </div>
        <span className="text-[14px] text-t-muted truncate">{dates ?? '—'}</span>
        <span className="text-[14.5px] text-t-muted truncate">{equipment(ld.equipment_type) || t('Any equipment')}</span>
        <span className="text-[14.5px] text-t-subtle truncate">{brokerLine || '—'}</span>
        <span className={cn('text-right text-[15.5px] tabular-nums', ld.rate ? 'text-t-primary font-medium' : 'text-t-subtle')}>{ld.rate ? usd(ld.rate) : '—'}</span>
        <span className="text-right text-[14px] tabular-nums" style={ld.rate_per_mile ? { color: rpmColor(ld.rate_per_mile) } : undefined}>{rpm ?? '—'}</span>
      </div>
    </button>
  )
}
