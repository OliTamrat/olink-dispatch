'use client'

import { tone, alpha } from '@/lib/palette'
import { useEffect, useState } from 'react'
import { Search, Loader2, Mail, Phone, ArrowRight, Send, CheckCircle2, AlertCircle } from 'lucide-react'
import { cn } from '@/lib/utils'
import SlideOut from '@/components/SlideOut'
import { PageHeader, SectionLabel, Panel, Row, StatusDot, btn } from '@/components/ui'
import { api, type LoadSearchResult, type LoadSearchResponse } from '@/lib/api'
import { t } from '@/lib/i18n'

/**
 * Find loads — natural-language search over the connected load boards.
 *
 * The search parses a two-letter pickup state (and optionally a destination)
 * out of the query. Today the only live source is Warp Freight quotes; the
 * 123Loadboard client is built but waits on its API key, and the page says so
 * rather than implying a full load board is behind the search.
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

function LoadDetailPanel({ load, onBid, bidding }: { load: LoadSearchResult; onBid: (rate?: number) => void; bidding: boolean }) {
  const [bidRate, setBidRate] = useState('')
  const vm = VERDICT_META[load.ai_verdict] || VERDICT_META.recommended

  const details = [
    { label: t('Equipment'), value: equipment(load.equipment_type) },
    { label: t('Commodity'), value: load.commodity },
    { label: t('Weight'), value: load.weight_lbs ? `${load.weight_lbs.toLocaleString()} lbs` : null },
    { label: t('Pickup'), value: load.pickup_date },
    { label: t('Delivery'), value: load.delivery_date },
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
              <p className="text-[16.5px] font-medium text-t-primary truncate">{load.origin}</p>
              <p className="text-[13.5px] text-t-subtle">{t('Origin')}</p>
            </div>
            <ArrowRight size={14} className="text-t-subtle shrink-0" />
            <div className="min-w-0 flex-1 text-right">
              <p className="text-[16.5px] font-medium text-t-primary truncate">{load.destination}</p>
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

        {/* Bid */}
        <SectionLabel>{t('Email the broker')}</SectionLabel>
        <Panel>
          <div className="px-4 py-4 space-y-3">
            <label className="block">
              <span className="text-[14.5px] text-t-subtle">{t('Your rate (optional)')}</span>
              <div className="relative mt-1.5">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-t-subtle text-[15.5px]">$</span>
                <input
                  type="number"
                  value={bidRate}
                  onChange={e => setBidRate(e.target.value)}
                  placeholder={load.rate ? String(load.rate) : t('Rate')}
                  className="w-full h-10 bg-bg border border-border rounded-lg pl-7 pr-3 text-[15.5px] text-t-primary tabular-nums outline-none focus:border-accent/60 transition-colors"
                />
              </div>
            </label>
            <p className="text-[14px] text-t-subtle leading-relaxed">
              {t('We draft a short outreach email for you to read first. Nothing is sent until you press send.')}
            </p>
          </div>
        </Panel>
      </div>

      <div className="sticky bottom-0 border-t border-border bg-bg px-6 py-4 flex justify-end">
        <button
          onClick={() => onBid(bidRate ? parseFloat(bidRate) : undefined)}
          disabled={bidding}
          className={btn.primary}
        >
          {bidding ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
          {bidding ? t('Drafting…') : t('Draft email')}
        </button>
      </div>
    </div>
  )
}

function SkeletonRows() {
  return (
    <Panel>
      {[0, 1, 2, 3, 4].map(i => (
        <div key={i} className="flex items-center gap-4 px-4 py-4">
          <div className="w-8 h-8 rounded-full bg-raised animate-pulse" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-1/3 rounded bg-raised animate-pulse" />
            <div className="h-3 w-1/2 rounded bg-raised/70 animate-pulse" />
          </div>
          <div className="w-16 h-5 rounded bg-raised animate-pulse" />
        </div>
      ))}
    </Panel>
  )
}

function EmptyState({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Panel>
      <div className="px-6 py-12 text-center">
        <p className="font-display text-[29px] text-t-primary">{title}</p>
        <div className="text-[15px] text-t-subtle mt-2 max-w-md mx-auto leading-relaxed">{children}</div>
      </div>
    </Panel>
  )
}

export default function FindLoadsPage() {
  const [query, setQuery]       = useState('')
  const [searching, setSearching] = useState(false)
  const [response, setResponse] = useState<LoadSearchResponse | null>(null)
  const [selected, setSelected] = useState<LoadSearchResult | null>(null)
  const [bidding, setBidding]   = useState(false)
  const [bidDraft, setBidDraft] = useState<{ draft: string; broker: string; sent: boolean } | null>(null)
  const [sending, setSending]   = useState(false)
  const [filter, setFilter]     = useState<string>('all')
  const [error, setError]       = useState<string | null>(null)

  async function handleSearch(q?: string) {
    const searchQuery = q || query
    if (!searchQuery.trim()) return
    setSearching(true)
    setError(null)
    try {
      const res = await api.searchLoads({ query: searchQuery })
      setResponse(res)
      setFilter('all')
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

  async function handleBid(rate?: number) {
    if (!selected) return
    setBidding(true)
    try {
      const res = await api.searchBid(selected.cache_id, rate, false)
      setBidDraft({
        draft: res.email_draft,
        broker: res.broker_email ?? selected.broker_email ?? '',
        sent: res.email_sent,
      })
    } catch (e) {
      alert(e instanceof Error ? e.message : t('Bid failed'))
    } finally {
      setBidding(false)
    }
  }

  async function handleSend() {
    if (!selected || !bidDraft) return
    setSending(true)
    try {
      await api.searchBid(selected.cache_id, undefined, true)
      setBidDraft({ ...bidDraft, sent: true })
    } catch (e) {
      alert(e instanceof Error ? e.message : t('Send failed'))
    } finally {
      setSending(false)
    }
  }

  const results = response?.results ?? []
  const filtered = filter === 'all' ? results : results.filter(r => r.ai_verdict === filter)
  const counts = {
    all: results.length,
    premium: results.filter(r => r.ai_verdict === 'premium').length,
    recommended: results.filter(r => r.ai_verdict === 'recommended').length,
    below_market: results.filter(r => r.ai_verdict === 'below_market').length,
  }
  const parsed = response?.parsed_params
  const parsedBits = parsed ? [
    parsed.origin ? t('from {place}', { place: parsed.origin }) : null,
    parsed.destination ? t('to {place}', { place: parsed.destination }) : null,
    parsed.equipment ? equipment(parsed.equipment) : null,
    parsed.min_rpm ? t('${n}+ per mile', { n: parsed.min_rpm }) : null,
  ].filter(Boolean) : []

  return (
    <>
      <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1400px]">
        <PageHeader
          eyebrow={t('Load board')}
          title={t('Find loads')}
          subtitle={t('Describe the freight you want in plain words. Results are ranked by how well they pay for your fleet.')}
        />

        {/* Search hero */}
        <div className="rounded-xl border border-border bg-card/70 p-5">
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
                className="bg-transparent text-[17px] text-t-primary placeholder:text-subtle outline-none w-full"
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
                className="text-[14px] px-3 py-1.5 rounded-full border border-border text-t-muted hover:text-t-primary hover:bg-raised transition-colors"
              >
                {q}
              </button>
            ))}
          </div>
          <p className="text-[14px] text-t-subtle mt-4 leading-relaxed">
            {t('Write the pickup state as two letters (TX, IL, GA). Quotes come from Warp Freight today. 123Loadboard is not connected yet; its results appear here once the API key is set up.')}
          </p>
        </div>

        {error && (
          <div className="mt-5 flex items-center gap-2 px-4 py-3 rounded-xl border border-danger/30 bg-danger/10 text-danger text-[15px]">
            <AlertCircle size={14} className="shrink-0" /> {error}
          </div>
        )}

        {/* Results header: filter chips + how the query was read */}
        {response && !searching && results.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 mt-7 mb-3 px-1">
            <div className="flex items-center gap-1 rounded-xl border border-border bg-card/70 p-1">
              {(['all', 'premium', 'recommended', 'below_market'] as const).map(f => {
                const label = f === 'all' ? t('All') : verdictLabel(VERDICT_META[f])
                return (
                  <button
                    key={f}
                    onClick={() => setFilter(f)}
                    className={cn(
                      'px-3 py-1.5 rounded-lg text-[14.5px] transition-colors',
                      filter === f ? 'bg-raised text-accent' : 'text-t-muted hover:text-t-primary',
                    )}
                  >
                    {label}
                    <span className={cn('ml-1.5 tabular-nums', filter === f ? 'text-accent/80' : 'text-t-subtle')}>{counts[f]}</span>
                  </button>
                )
              })}
            </div>
            <p className="text-[14px] text-t-subtle">
              {response.total === 1
                ? t('1 load from {sources}', { sources: response.sources.map(sourceName).join(', ') })
                : t('{n} loads from {sources}', { n: response.total, sources: response.sources.map(sourceName).join(', ') })}
              {parsedBits.length > 0 && <> · {t('read as {terms}', { terms: parsedBits.join(', ') })}</>}
            </p>
          </div>
        )}

        {/* Body */}
        <div className={cn(!(response && !searching && results.length > 0) && 'mt-7')}>
          {searching ? (
            <>
              <p className="eyebrow px-1 mb-2">{t('Searching and ranking')}</p>
              <SkeletonRows />
            </>
          ) : !response ? (
            !error && (
              <EmptyState title={t('Ask for the freight you want')}>
                {t('Name a pickup state, and a destination or equipment if you have one in mind. Each result gets a fit score, and you can draft a broker email from any of them.')}
              </EmptyState>
            )
          ) : results.length === 0 ? (
            !parsed?.origin ? (
              <EmptyState title={t('We need a pickup state')}>
                {t('The search could not find a two-letter state in “{q}”. Try something like “dry van from GA to FL”.', { q: response.query ?? '' })}
              </EmptyState>
            ) : (
              <EmptyState title={t('No loads came back')}>
                {parsed.destination
                  ? t('Nothing was quoted from {origin} to {destination} right now.', { origin: parsed.origin, destination: parsed.destination })
                  : t('Nothing was quoted from {origin} right now.', { origin: parsed.origin })}
                {' '}{t('123Loadboard is not connected yet, so only Warp Freight was searched.')}
              </EmptyState>
            )
          ) : filtered.length === 0 ? (
            <EmptyState title={t('Nothing in this group')}>
              {t('None of the {n} results were rated {verdict}. Pick another filter.', {
                n: results.length,
                verdict: VERDICT_META[filter] ? verdictLabel(VERDICT_META[filter]).toLowerCase() : filter,
              })}
            </EmptyState>
          ) : (
            <Panel>
              {filtered.map((ld, i) => {
                const vm = VERDICT_META[ld.ai_verdict] || VERDICT_META.recommended
                const sub = [
                  equipment(ld.equipment_type) || t('Any equipment'),
                  ld.miles ? `${ld.miles.toLocaleString()} mi` : null,
                  ld.pickup_date ? t('pickup {date}', { date: ld.pickup_date }) : null,
                  ld.broker_name,
                  ld.broker_name === sourceName(ld.source) ? null : sourceName(ld.source),
                ].filter(Boolean).join(' · ')
                return (
                  <Row
                    key={ld.cache_id}
                    onClick={() => { setSelected(ld); setBidDraft(null) }}
                    className={cn('py-3.5', selected?.cache_id === ld.cache_id && 'bg-raised/70')}
                    leading={
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="w-5 text-right text-[13.5px] text-t-subtle tabular-nums">{i + 1}</span>
                        <span
                          className="w-10 h-10 rounded-full flex items-center justify-center font-display text-[18px] tabular-nums"
                          style={{ color: vm.color, background: alpha(vm.color, 0.1), boxShadow: `inset 0 0 0 1px ${alpha(vm.color, 0.35)}` }}
                          title={t('Fit score')}
                        >
                          {Math.round(ld.ai_score)}
                        </span>
                      </div>
                    }
                    title={
                      <span className="inline-flex items-center gap-2 max-w-full">
                        <span className="truncate">{ld.origin}</span>
                        <ArrowRight size={12} className="text-t-subtle shrink-0" />
                        <span className="truncate">{ld.destination}</span>
                        {ld.broker_email && <Mail size={12} className="text-t-subtle shrink-0" aria-label={t('Broker email on file')} />}
                      </span>
                    }
                    subtitle={sub}
                    trailing={<span className="font-display text-[22px] font-normal leading-none">{ld.rate ? usd(ld.rate) : '—'}</span>}
                    trailingSub={
                      <span className="flex items-center gap-3">
                        {ld.rate_per_mile && (
                          <span className="text-[14px] tabular-nums" style={{ color: rpmColor(ld.rate_per_mile) }}>
                            ${ld.rate_per_mile.toFixed(2)}/mi
                          </span>
                        )}
                        <StatusDot color={vm.color} label={verdictLabel(vm)} />
                      </span>
                    }
                  />
                )
              })}
            </Panel>
          )}
        </div>
      </div>

      {/* Detail slide-out */}
      <SlideOut
        open={selected !== null}
        onClose={() => { setSelected(null); setBidDraft(null) }}
        title={selected ? `${selected.origin} → ${selected.destination}` : ''}
        subtitle={selected ? `${sourceName(selected.source)} · ${equipment(selected.equipment_type) || t('Any equipment')}` : ''}
        width="w-[460px]"
      >
        {selected && !bidDraft && <LoadDetailPanel load={selected} onBid={handleBid} bidding={bidding} />}

        {/* Draft review */}
        {selected && bidDraft && (
          <div className="flex flex-col min-h-full">
            <div className="p-6 flex-1">
              <p className="eyebrow mb-1.5">{t('Draft email')}</p>
              <p className="font-display text-[27px] text-t-primary leading-tight">
                {bidDraft.sent ? t('Sent to the broker') : t('Read it before it goes')}
              </p>
              <SectionLabel>{t('Message')}</SectionLabel>
              <Panel>
                <InfoRow label={t('Send to')}>{bidDraft.broker || '—'}</InfoRow>
                <div className="px-4 py-4 text-[15.5px] text-t-muted leading-relaxed whitespace-pre-wrap">
                  {bidDraft.draft}
                </div>
              </Panel>
              {bidDraft.sent && (
                <div className="mt-4 flex items-center gap-2">
                  <StatusDot color={tone.success} label={t('Sent')} />
                </div>
              )}
            </div>
            <div className="sticky bottom-0 border-t border-border bg-bg px-6 py-4 flex justify-end gap-2">
              <button onClick={() => setBidDraft(null)} className={btn.secondary}>
                {t('Change rate')}
              </button>
              <button onClick={handleSend} disabled={bidDraft.sent || sending} className={btn.primary}>
                {bidDraft.sent
                  ? <><CheckCircle2 size={14} /> {t('Sent')}</>
                  : sending
                    ? <><Loader2 size={14} className="animate-spin" /> {t('Sending…')}</>
                    : <><Send size={14} /> {t('Send email')}</>}
              </button>
            </div>
          </div>
        )}
      </SlideOut>
    </>
  )
}
