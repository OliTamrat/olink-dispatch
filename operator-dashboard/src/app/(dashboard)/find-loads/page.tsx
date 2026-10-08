'use client'

import { tone, alpha } from '@/lib/palette'
import { useState } from 'react'
import {
  Search, Truck, MapPin, DollarSign, TrendingUp, TrendingDown, Minus,
  Send, Clock, Package, ArrowRight, Loader2, Zap, Filter, Star,
  Mail, Phone, AlertCircle, CheckCircle2, ChevronDown,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import SlideOut from '@/components/SlideOut'
import { api, type LoadSearchResult, type LoadSearchResponse } from '@/lib/api'

const QUICK_SEARCHES = [
  'Flatbeds from Dallas, any destination',
  'Reefer loads from Chicago, high RPM',
  'Dry van from Atlanta to Florida',
  'All loads from Rockville MD, $3+ per mile',
]

const VERDICT_META: Record<string, { label: string; color: string; icon: typeof TrendingUp }> = {
  premium:      { label: 'Premium',      color: tone.success, icon: TrendingUp },
  recommended:  { label: 'Recommended',  color: tone.info, icon: Star },
  below_market: { label: 'Below Market', color: tone.warning, icon: TrendingDown },
  skip:         { label: 'Skip',         color: tone.faint, icon: Minus },
}

function MarketBar({ rate, avg }: { rate: number; avg: number }) {
  const low = avg * 0.8
  const high = avg * 1.2
  const range = high - low
  const pct = Math.max(0, Math.min(100, ((rate - low) / range) * 100))
  const avgPct = ((avg - low) / range) * 100
  const isBelow = rate < avg

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[10px]">
        <span className="text-t-subtle">${low.toFixed(0)}</span>
        <span className={cn('font-bold', isBelow ? 'text-idle' : 'text-available')}>
          ${rate.toLocaleString()} {isBelow ? '(below)' : '(above)'}
        </span>
        <span className="text-t-subtle">${high.toFixed(0)}</span>
      </div>
      <div className="relative h-2 bg-raised rounded-full overflow-hidden">
        {/* Average marker */}
        <div className="absolute top-0 h-full w-0.5 bg-t-subtle/60" style={{ left: `${avgPct}%` }} />
        {/* Rate position */}
        <div className="absolute top-0 h-full rounded-full" style={{
          left: 0, width: `${pct}%`,
          background: isBelow ? tone.warning : tone.success,
        }} />
      </div>
      <p className="text-[9px] text-t-subtle text-center">Avg ${avg.toLocaleString()} based on lane history</p>
    </div>
  )
}

function LoadDetailPanel({ load, onBid }: { load: LoadSearchResult; onBid: (rate?: number) => void }) {
  const [bidRate, setBidRate] = useState('')
  const vm = VERDICT_META[load.ai_verdict] || VERDICT_META.recommended

  return (
    <div className="p-6 space-y-5">
      {/* Score + Verdict */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-14 h-14 rounded-xl border-2 flex flex-col items-center justify-center"
            style={{ borderColor: vm.color, background: `${alpha(vm.color, 0.06)}` }}>
            <span className="font-display text-[28px]" style={{ color: vm.color }}>{load.ai_score}</span>
            <span className="text-[8px] font-bold uppercase" style={{ color: vm.color }}>Score</span>
          </div>
          <div>
            <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase px-2 py-0.5 rounded-full border"
              style={{ color: vm.color, borderColor: `${alpha(vm.color, 0.25)}`, background: `${alpha(vm.color, 0.06)}` }}>
              <vm.icon size={10} /> {vm.label}
            </span>
            <p className="text-[11px] text-t-subtle mt-1">{load.driver_count} driver{load.driver_count !== 1 ? 's' : ''} available</p>
          </div>
        </div>
        <span className="text-[10px] text-t-subtle font-mono">{load.source}</span>
      </div>

      {/* Route */}
      <div className="bg-raised rounded-lg p-4 space-y-3">
        <div className="flex items-center gap-3">
          <MapPin size={14} className="text-cyan shrink-0" />
          <div>
            <p className="text-[14px] font-semibold text-t-primary">{load.origin}</p>
            <p className="text-[10px] text-t-subtle">Origin</p>
          </div>
          <ArrowRight size={14} className="text-t-subtle mx-2" />
          <div>
            <p className="text-[14px] font-semibold text-t-primary">{load.destination}</p>
            <p className="text-[10px] text-t-subtle">Destination</p>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-3 pt-2 border-t border-border/50">
          <div><p className="font-display text-[26px] text-t-primary">{load.miles?.toLocaleString() ?? '—'}</p><p className="text-[10px] text-t-subtle">Miles</p></div>
          <div><p className="font-display text-[26px] text-t-primary">{load.rate ? `$${load.rate.toLocaleString()}` : '—'}</p><p className="text-[10px] text-t-subtle">Rate</p></div>
          <div><p className="font-display text-[26px] text-t-primary">{load.rate_per_mile ? `$${load.rate_per_mile.toFixed(2)}` : '—'}</p><p className="text-[10px] text-t-subtle">RPM</p></div>
        </div>
      </div>

      {/* Market Rate Context */}
      {load.rate && load.market_rate_avg && (
        <div className="bg-card border border-border rounded-lg p-4">
          <p className="text-[11px] font-bold uppercase text-t-subtle mb-3 flex items-center gap-1.5">
            <DollarSign size={11} className="text-cyan" /> Market Rate Context
          </p>
          <MarketBar rate={load.rate} avg={load.market_rate_avg} />
        </div>
      )}

      {/* Details */}
      <div className="bg-raised rounded-lg divide-y divide-border/50">
        {[
          { icon: Package, label: 'Equipment', value: load.equipment_type?.replace(/_/g, ' ') },
          { icon: Package, label: 'Commodity', value: load.commodity },
          { icon: Truck, label: 'Weight', value: load.weight_lbs ? `${load.weight_lbs.toLocaleString()} lbs` : null },
          { icon: Clock, label: 'Pickup', value: load.pickup_date },
          { icon: Clock, label: 'Delivery', value: load.delivery_date },
          { icon: MapPin, label: 'Deadhead', value: load.deadhead_miles ? `${load.deadhead_miles} mi` : null },
        ].filter(r => r.value).map(r => (
          <div key={r.label} className="flex items-center gap-3 px-4 py-2.5">
            <r.icon size={12} className="text-t-subtle shrink-0" />
            <span className="text-[11px] text-t-subtle w-16 shrink-0">{r.label}</span>
            <span className="text-[12px] text-t-primary capitalize">{r.value}</span>
          </div>
        ))}
      </div>

      {/* Broker Info */}
      {(load.broker_name || load.broker_email || load.broker_phone) && (
        <div className="bg-card border border-border rounded-lg p-4">
          <p className="text-[11px] font-bold uppercase text-t-subtle mb-2">Broker</p>
          {load.broker_name && <p className="text-[13px] font-semibold text-t-primary">{load.broker_name}</p>}
          {load.broker_mc && <p className="text-[11px] text-t-subtle font-mono">MC# {load.broker_mc}</p>}
          <div className="flex gap-3 mt-2">
            {load.broker_email && (
              <span className="flex items-center gap-1 text-[11px] text-cyan">
                <Mail size={10} /> {load.broker_email}
              </span>
            )}
            {load.broker_phone && (
              <span className="flex items-center gap-1 text-[11px] text-t-subtle">
                <Phone size={10} /> {load.broker_phone}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Bid Section */}
      <div className="bg-card border border-border rounded-lg p-4 space-y-3">
        <p className="text-[11px] font-bold uppercase text-t-subtle flex items-center gap-1.5">
          <Send size={11} className="text-ai" /> Email Broker
        </p>
        <div className="flex items-center gap-3">
          <div className="relative flex-1">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-t-subtle text-[13px]">$</span>
            <input
              type="number"
              value={bidRate}
              onChange={e => setBidRate(e.target.value)}
              placeholder={load.rate ? String(load.rate) : 'Rate'}
              className="w-full bg-raised border border-border rounded-md pl-7 pr-3 py-2 text-[13px] text-t-primary font-mono outline-none focus:border-cyan transition-colors"
            />
          </div>
          <button
            onClick={() => onBid(bidRate ? parseFloat(bidRate) : undefined)}
            className="flex items-center gap-1.5 px-4 py-2 rounded-md bg-cyan text-accent-ink text-[12px] font-semibold hover:bg-cyan-dim transition-colors"
          >
            <Send size={12} /> Draft Email
          </button>
        </div>
        <p className="text-[10px] text-t-subtle">AI drafts a professional outreach email. Review before sending.</p>
      </div>
    </div>
  )
}

export default function FindLoadsPage() {
  const [query, setQuery]       = useState('')
  const [searching, setSearching] = useState(false)
  const [response, setResponse] = useState<LoadSearchResponse | null>(null)
  const [selected, setSelected] = useState<LoadSearchResult | null>(null)
  const [bidding, setBidding]   = useState(false)
  const [bidDraft, setBidDraft] = useState<{ draft: string; broker: string; sent: boolean } | null>(null)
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
      setError(e instanceof Error ? e.message : 'Search failed')
    } finally {
      setSearching(false)
    }
  }

  async function handleBid(rate?: number) {
    if (!selected) return
    setBidding(true)
    try {
      const res = await api.searchBid(selected.cache_id, rate, false)
      setBidDraft({ draft: res.draft, broker: res.broker_email, sent: res.sent })
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Bid failed')
    } finally {
      setBidding(false)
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

  return (
    <>
      <div className="flex flex-col h-[calc(100vh-48px)]">
        {/* Search Header */}
        <div className="px-6 py-5 border-b border-border bg-surface space-y-4">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <Zap size={16} className="text-cyan" />
              <h1 className="font-display text-[30px] leading-[1.1] text-t-primary">Find Loads</h1>
            </div>
            {response && (
              <span className="text-[11px] text-t-subtle">
                {response.total} loads from {response.sources.join(', ')}
              </span>
            )}
          </div>

          {/* Search Bar */}
          <div className="flex gap-3">
            <div className="flex-1 flex items-center gap-2 bg-raised border border-border rounded-lg px-4 py-2.5">
              <Search size={14} className="text-t-subtle shrink-0" />
              <input
                value={query}
                onChange={e => setQuery(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleSearch()}
                placeholder="Find reefer loads from Chicago, $3+ per mile..."
                className="bg-transparent text-[14px] text-t-primary placeholder:text-t-subtle outline-none w-full"
              />
            </div>
            <button
              onClick={() => handleSearch()}
              disabled={searching || !query.trim()}
              className="flex items-center gap-2 px-6 py-2.5 rounded-lg bg-cyan text-accent-ink font-semibold text-[13px] hover:bg-cyan-dim transition-colors disabled:opacity-40"
            >
              {searching ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
              Search
            </button>
          </div>

          {/* Quick Searches */}
          <div className="flex gap-2 flex-wrap">
            {QUICK_SEARCHES.map(q => (
              <button
                key={q}
                onClick={() => { setQuery(q); handleSearch(q) }}
                className="text-[11px] px-3 py-1.5 bg-raised border border-border rounded-full text-t-muted hover:text-t-primary hover:border-cyan/30 transition-colors"
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        {/* Filter Bar */}
        {response && (
          <div className="flex items-center gap-1 px-6 py-2 border-b border-border bg-surface shrink-0">
            {(['all', 'premium', 'recommended', 'below_market'] as const).map(f => {
              const meta = f === 'all' ? { label: 'All', color: tone.accent } : VERDICT_META[f]
              return (
                <button key={f} onClick={() => setFilter(f)}
                  className={cn('px-3 py-1.5 rounded text-[12px] font-medium transition-all',
                    filter === f ? 'bg-raised text-t-primary' : 'text-t-muted hover:text-t-primary hover:bg-raised')}>
                  {meta.label}
                  <span className={cn('ml-1.5 text-[10px] font-mono', filter === f ? 'text-cyan' : 'text-t-subtle')}>
                    {counts[f as keyof typeof counts] ?? 0}
                  </span>
                </button>
              )
            })}

            {response.parsed_params?.origin && (
              <div className="ml-auto flex items-center gap-2 text-[11px] text-t-subtle">
                <Filter size={10} />
                Parsed: {response.parsed_params.origin}
                {response.parsed_params.destination && ` → ${response.parsed_params.destination}`}
                {response.parsed_params.equipment && ` · ${response.parsed_params.equipment}`}
                {response.parsed_params.min_rpm && ` · $${response.parsed_params.min_rpm}+ RPM`}
              </div>
            )}
          </div>
        )}

        {/* Results */}
        <div className="flex-1 overflow-y-auto">
          {error && (
            <div className="m-6 flex items-center gap-2 px-4 py-3 rounded-lg bg-critical/10 border border-critical/20 text-critical text-[13px]">
              <AlertCircle size={14} /> {error}
            </div>
          )}

          {!response && !searching && (
            <div className="flex flex-col items-center justify-center h-full gap-4 text-t-subtle">
              <Zap size={36} className="opacity-20" />
              <div className="text-center">
                <p className="text-[14px] font-medium text-t-muted">AI Load Finder</p>
                <p className="text-[12px] mt-1 max-w-sm">Search load boards using natural language. AI ranks results by profitability and drafts broker outreach emails.</p>
              </div>
            </div>
          )}

          {searching && (
            <div className="flex flex-col items-center justify-center h-48 gap-3">
              <Loader2 size={24} className="text-cyan animate-spin" />
              <p className="text-[13px] text-t-subtle">Searching load boards and ranking results...</p>
            </div>
          )}

          {response && !searching && filtered.length === 0 && (
            <div className="flex flex-col items-center justify-center h-48 gap-3 text-t-subtle">
              <Truck size={28} className="opacity-30" />
              <p className="text-sm">No loads match this filter</p>
            </div>
          )}

          {response && !searching && filtered.length > 0 && (
            <div className="divide-y divide-border">
              {filtered.map((ld, i) => {
                const vm = VERDICT_META[ld.ai_verdict] || VERDICT_META.recommended
                return (
                  <button
                    key={ld.cache_id}
                    onClick={() => { setSelected(ld); setBidDraft(null) }}
                    className={cn(
                      'w-full text-left px-6 py-3 hover:bg-raised transition-colors flex items-center gap-4',
                      selected?.cache_id === ld.cache_id && 'bg-raised'
                    )}
                  >
                    {/* Rank */}
                    <span className="text-[11px] font-mono text-t-subtle w-6 shrink-0 text-center">{i + 1}</span>

                    {/* Score circle */}
                    <div className="w-9 h-9 rounded-lg flex items-center justify-center text-[13px] font-bold shrink-0"
                      style={{ background: `${alpha(vm.color, 0.08)}`, color: vm.color }}>
                      {ld.ai_score}
                    </div>

                    {/* Verdict */}
                    <span className="text-[9px] font-bold uppercase w-16 shrink-0" style={{ color: vm.color }}>
                      {vm.label}
                    </span>

                    {/* Source */}
                    <span className="text-[10px] font-bold text-cyan bg-cyan/10 px-1.5 py-0.5 rounded shrink-0">
                      {ld.source === '123loadboard' ? '123' : ld.source.slice(0, 3).toUpperCase()}
                    </span>

                    {/* Rate */}
                    <div className="w-20 shrink-0">
                      <p className="text-[14px] font-bold font-mono text-t-primary">{ld.rate ? `$${ld.rate.toLocaleString()}` : '—'}</p>
                      {ld.rate_per_mile && (
                        <p className="text-[10px] font-mono" style={{ color: ld.rate_per_mile >= 3 ? tone.success : ld.rate_per_mile >= 2 ? tone.warning : tone.error }}>
                          ${ld.rate_per_mile.toFixed(2)}/mi
                        </p>
                      )}
                    </div>

                    {/* Miles */}
                    <span className="text-[12px] font-mono text-t-muted w-14 shrink-0">{ld.miles ? `${ld.miles} mi` : '—'}</span>

                    {/* Route */}
                    <div className="flex-1 min-w-0 flex items-center gap-2">
                      <MapPin size={10} className="text-t-subtle shrink-0" />
                      <span className="text-[12px] text-t-primary truncate">{ld.origin}</span>
                      <ArrowRight size={10} className="text-t-subtle shrink-0" />
                      <span className="text-[12px] text-t-primary truncate">{ld.destination}</span>
                    </div>

                    {/* Equipment */}
                    <span className="text-[10px] px-2 py-0.5 bg-raised border border-border/70 rounded text-t-subtle shrink-0">
                      {ld.equipment_type?.replace(/_/g, ' ') || '—'}
                    </span>

                    {/* Broker */}
                    <span className="text-[11px] text-t-muted truncate w-32 shrink-0">{ld.broker_name || '—'}</span>

                    {/* Actions */}
                    {ld.broker_email && (
                      <Mail size={12} className="text-t-subtle shrink-0" />
                    )}
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {/* Detail Slide-out */}
      <SlideOut
        open={selected !== null}
        onClose={() => { setSelected(null); setBidDraft(null) }}
        title={selected ? `${selected.origin} → ${selected.destination}` : ''}
        subtitle={selected ? `${selected.source} · ${selected.equipment_type || 'Any'}` : ''}
        width="w-[460px]"
      >
        {selected && !bidDraft && <LoadDetailPanel load={selected} onBid={handleBid} />}

        {/* Bid Draft View */}
        {selected && bidDraft && (
          <div className="p-6 space-y-4">
            <div className="flex items-center gap-2 text-available">
              <CheckCircle2 size={16} />
              <span className="text-[13px] font-semibold">Email Draft Ready</span>
            </div>
            <p className="text-[11px] text-t-subtle">To: {bidDraft.broker}</p>
            <div className="bg-card border border-border rounded-lg p-4 text-[13px] text-t-muted leading-relaxed whitespace-pre-wrap font-mono">
              {bidDraft.draft}
            </div>
            <div className="flex gap-3">
              <button
                onClick={() => setBidDraft(null)}
                className="flex-1 px-4 py-2.5 rounded-lg border border-border text-t-muted hover:text-t-primary text-[13px] font-medium transition-colors"
              >
                Edit Rate
              </button>
              <button
                onClick={async () => {
                  try {
                    await api.searchBid(selected.cache_id, undefined, true)
                    setBidDraft({ ...bidDraft, sent: true })
                  } catch (e) {
                    alert(e instanceof Error ? e.message : 'Send failed')
                  }
                }}
                disabled={bidDraft.sent}
                className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-cyan text-accent-ink font-semibold text-[13px] hover:bg-cyan-dim transition-colors disabled:opacity-50"
              >
                {bidDraft.sent ? <><CheckCircle2 size={14} /> Sent</> : <><Send size={14} /> Send Email</>}
              </button>
            </div>
          </div>
        )}
      </SlideOut>
    </>
  )
}
