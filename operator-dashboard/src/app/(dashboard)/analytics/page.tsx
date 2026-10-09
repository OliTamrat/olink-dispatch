'use client'

import { tone } from '@/lib/palette'
import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import SlideOut from '@/components/SlideOut'
import { api, type ApiDriver, type ApiLoad, type Thread, type MetricsSummary } from '@/lib/api'
import { PageHeader, SectionLabel, Panel, Row, StatusDot, Avatar } from '@/components/ui'
import { type Analytics, type DrillKey, buildAnalytics, money, plural } from '@/components/analytics/data'
import { ChartPanel, ClickStatRow, Key, Meter, Segmented, Skel, VolumeChart, VOLUME_TONE } from '@/components/analytics/parts'
import {
  DrillAIPipeline, DrillAutoReply, DrillBrokers, DrillDrivers, DrillEmails,
  DrillIntent, DrillLanes, DrillLoads, DrillRevenue,
} from '@/components/analytics/drills'
import { mkInitials } from '@/components/DriverDetailPanel'

type DateRange = '7' | '30' | '90'

const RANGE_LABEL: Record<DateRange, string> = {
  '7':  'Last 7 days',
  '30': 'Last 30 days',
  '90': 'Last 90 days',
}

// ── Local layout pieces ──────────────────────────────────────────────────────

function PanelTitle({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 mb-5">
      <h2 className="text-[16.5px] font-medium text-t-primary">{title}</h2>
      {hint && <span className="text-[14px] text-t-subtle">{hint}</span>}
    </div>
  )
}

function SkelRows({ n }: { n: number }) {
  return (
    <Panel>
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className="flex items-center justify-between gap-3 px-4 py-4">
          <div className="space-y-2 flex-1"><Skel h="h-3" w="w-40" /><Skel h="h-2.5" w="w-24" /></div>
          <Skel h="h-4" w="w-14" />
        </div>
      ))}
    </Panel>
  )
}

function EmptyPanel({ title, hint }: { title: string; hint: string }) {
  return (
    <Panel>
      <div className="px-5 py-8 text-center">
        <p className="font-display text-[24px] text-t-primary">{title}</p>
        <p className="text-[14.5px] text-t-subtle mt-1">{hint}</p>
      </div>
    </Panel>
  )
}

const driverStatusLabel = (s: string) => (s === 'on_load' ? 'On load' : s === 'available' ? 'Available' : 'Off duty')

// ── Page ──────────────────────────────────────────────────────────────────────

export default function AnalyticsPage() {
  const [threads, setThreads] = useState<Thread[] | null>(null)
  const [loadsData, setLoadsData] = useState<ApiLoad[]>([])
  const [driversData, setDriversData] = useState<ApiDriver[]>([])
  const [drill, setDrill]         = useState<DrillKey | null>(null)
  const [metrics, setMetrics]     = useState<MetricsSummary | null>(null)
  const [dateRange, setDateRange] = useState<DateRange>('30')
  const [metricsLoading, setMetricsLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)

  useEffect(() => {
    Promise.all([api.inbox(), api.loads(), api.drivers()])
      .then(([t, l, d]) => { setThreads(t); setLoadsData(l); setDriversData(d) })
      .catch(() => { setThreads([]); setLoadsData([]); setDriversData([]) })
  }, [])

  const windowDays = parseInt(dateRange)

  // Recomputed when the period changes, so the selector governs the whole page.
  const a: Analytics | null = threads
    ? buildAnalytics(threads, loadsData, driversData, windowDays)
    : null

  const rangeDates = () => {
    const end = new Date().toISOString().slice(0, 10)
    const start = new Date(Date.now() - windowDays * 86400000).toISOString().slice(0, 10)
    return { start, end }
  }

  const loadMetrics = () => {
    setMetricsLoading(true)
    const { start, end } = rangeDates()
    api.metrics.summary(start, end)
      .then(m => { setMetrics(m); setMetricsLoading(false) })
      .catch(() => { setMetrics(null); setMetricsLoading(false) })
  }

  useEffect(loadMetrics, [dateRange])

  async function refreshRollups() {
    setRefreshing(true)
    const { start, end } = rangeDates()
    try {
      await api.metrics.refresh(start, end)
      loadMetrics()
    } finally {
      setRefreshing(false)
    }
  }

  // Derived display values
  const autoRate  = a && a.windowEmails > 0 ? Math.round((a.windowAutoReplied / a.windowEmails) * 100) : 0
  const onLoad    = a ? a.drivers.filter(d => d.status === 'on_load').length : 0
  const maxIntent = a ? Math.max(...a.intents.map(i => i.count), 1) : 1
  const range     = RANGE_LABEL[dateRange].toLowerCase()

  const DRILL_PANELS: Record<DrillKey, { title: string; subtitle: string; content: React.ReactNode }> = a ? {
    emails:      { title: 'Email volume',       subtitle: `${RANGE_LABEL[dateRange]} · all intents`, content: <DrillEmails a={a} /> },
    auto_reply:  { title: 'AI auto-reply',      subtitle: 'Pipeline performance breakdown',          content: <DrillAutoReply a={a} /> },
    revenue:     { title: 'Revenue, estimated', subtitle: 'Confirmed rates on your loads',           content: <DrillRevenue a={a} /> },
    loads:       { title: 'Loads',              subtitle: 'All loads by status',                     content: <DrillLoads a={a} /> },
    intent:      { title: 'Intent breakdown',   subtitle: 'How incoming email was classified',       content: <DrillIntent a={a} /> },
    ai_pipeline: { title: 'AI pipeline',        subtitle: 'Classifier and agent performance',        content: <DrillAIPipeline a={a} /> },
    drivers:     { title: 'Driver utilization', subtitle: 'Fleet status overview',                   content: <DrillDrivers a={a} /> },
    lanes:       { title: 'Revenue by lane',    subtitle: 'Estimated from confirmed rates',          content: <DrillLanes a={a} /> },
    brokers:     { title: 'Brokers',            subtitle: 'Ranked by confirmed rates',               content: <DrillBrokers a={a} /> },
  } : {} as never

  // The rollup table is only ever written by the metrics cron. When it holds
  // nothing for this period that is "not measured", not "measured zero" — so
  // the panel says so rather than rendering a wall of 0 / 0% / 0.0s / $0.000.
  const hasRollup = !!metrics && (
    metrics.emails.total_processed > 0 ||
    metrics.approvals.total_drafts > 0 ||
    metrics.loads.booked_from_ai > 0
  )

  const loadSummary = a ? [
    { label: 'Total loads',        value: a.loads.length,                                                             color: tone.text },
    { label: 'In transit',         value: a.loads.filter(l => l.status === 'in_transit').length,                      color: tone.info },
    { label: 'At pickup or delivery', value: a.loads.filter(l => ['at_pickup', 'at_delivery'].includes(l.status)).length, color: tone.warning },
    { label: 'Dispatched',         value: a.loads.filter(l => l.status === 'dispatched').length,                      color: tone.info },
    { label: 'Offered or booked',  value: a.loads.filter(l => ['offered', 'booked'].includes(l.status)).length,       color: tone.info },
    { label: 'Delivered',          value: a.loads.filter(l => l.status === 'delivered').length,                       color: tone.success },
  ] : []

  // Drivers ranked by what they have hauled, then by who is working now.
  const statusRank = (s: string) => (s === 'on_load' ? 0 : s === 'available' ? 1 : 2)
  const rankedDrivers = a
    ? [...a.drivers].sort((x, y) =>
        (a.driverLoads[y.id]?.revenue ?? 0) - (a.driverLoads[x.id]?.revenue ?? 0) ||
        statusRank(x.status) - statusRank(y.status))
    : []

  return (
    <div className="h-[calc(100vh-56px)] overflow-y-auto">
      <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1400px]">

        {/* ── Header: one period control, governing the whole page ── */}
        <PageHeader
          eyebrow={RANGE_LABEL[dateRange]}
          title="Analytics"
          subtitle="Every figure is scoped to this period unless it says otherwise."
          right={
            <Segmented<DateRange>
              label="Period"
              value={dateRange}
              onChange={setDateRange}
              options={[
                { value: '7', label: '7 days' },
                { value: '30', label: '30 days' },
                { value: '90', label: '90 days' },
              ]}
            />
          }
        />

        {/* ── Headline numbers ── */}
        <ClickStatRow items={[
          {
            key: 'emails',
            value: a ? a.windowEmails : null,
            label: 'emails received',
            sub: a ? (a.totalEmails > a.windowEmails ? `${a.totalEmails} in the inbox all time` : 'Across all intents') : undefined,
            onClick: () => setDrill('emails'),
          },
          {
            key: 'auto_reply',
            value: a ? `${autoRate}%` : null,
            label: 'answered by AI',
            sub: a ? `${a.windowAutoReplied} of ${a.windowEmails} handled` : undefined,
            color: tone.success,
            onClick: () => setDrill('auto_reply'),
          },
          {
            key: 'loads',
            value: a ? a.activeLoads.length : null,
            label: 'loads in flight',
            sub: a ? `Right now · ${a.deliveredCount} of ${a.loads.length} delivered` : undefined,
            onClick: () => setDrill('loads'),
          },
          {
            key: 'revenue',
            value: a ? money(a.windowRevenue) : null,
            label: 'revenue, estimated',
            sub: a ? `${plural(a.windowLoadCount, 'load')} booked · ${money(a.estRevenue)} all time` : undefined,
            onClick: () => setDrill('revenue'),
          },
        ]} />

        {/* ── Charts ── */}
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] gap-4">
          <div className="min-w-0">
            <SectionLabel action="Details" onAction={() => setDrill('emails')}>Email volume</SectionLabel>
            <ChartPanel onClick={() => setDrill('emails')} label="Open email volume details">
              <PanelTitle title="Incoming broker email" hint={a ? `${a.windowEmails} in the ${range}` : undefined} />
              {a ? (
                <>
                  <VolumeChart data={a.weeklyVolume} />
                  <div className="flex items-center gap-5 pt-4 mt-4 border-t border-border">
                    <Key color={VOLUME_TONE.auto}>Handled by AI</Key>
                    <Key color={VOLUME_TONE.queued}>Queued or escalated</Key>
                  </div>
                </>
              ) : (
                <div className="flex items-end gap-2 h-[168px]">
                  {Array.from({ length: 14 }).map((_, i) => (
                    <div key={i} className="flex-1 bg-raised rounded animate-pulse" style={{ height: `${25 + ((i * 37) % 90)}px` }} />
                  ))}
                </div>
              )}
            </ChartPanel>
          </div>

          <div className="min-w-0 flex flex-col">
            <SectionLabel action="Details" onAction={() => setDrill('intent')}>Intent breakdown</SectionLabel>
            <ChartPanel onClick={() => setDrill('intent')} label="Open intent breakdown" className="flex-1">
              <PanelTitle title="What brokers asked for" hint={a ? plural(a.intents.length, 'type') : undefined} />
              <div className="space-y-4">
                {a ? (
                  a.intents.length > 0 ? a.intents.map(int => (
                    <div key={int.label}>
                      <div className="flex justify-between text-[14.5px] mb-2">
                        <span className="inline-flex items-center gap-2 text-t-muted">
                          <span className="w-[7px] h-[7px] rounded-full" style={{ background: int.color }} />
                          {int.label}
                        </span>
                        <span className="text-t-primary tabular-nums">{int.count}</span>
                      </div>
                      <Meter value={int.count} max={maxIntent} color={int.color} />
                    </div>
                  )) : (
                    <div className="py-6 text-center">
                      <p className="font-display text-[22px] text-t-primary">Nothing classified yet</p>
                      <p className="text-[14.5px] text-t-subtle mt-1">No email arrived in this period.</p>
                    </div>
                  )
                ) : Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="space-y-2"><Skel h="h-3" /><Skel h="h-[3px]" /></div>
                ))}
              </div>
            </ChartPanel>
          </div>
        </div>

        {/* ── AI performance, from the daily rollups ── */}
        <div className="flex items-center justify-between px-1 mb-2 mt-7">
          <p className="eyebrow">AI performance and cost · from daily rollups</p>
          <div className="flex items-center gap-4">
            <button onClick={() => setDrill('ai_pipeline')} className="text-[14.5px] text-accent hover:underline">Pipeline ›</button>
            <button
              onClick={refreshRollups}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 text-[14.5px] text-t-subtle hover:text-t-primary transition-colors disabled:opacity-50"
            >
              <RefreshCw size={12} className={refreshing ? 'animate-spin' : ''} />
              {refreshing ? 'Recomputing…' : 'Recompute'}
            </button>
          </div>
        </div>

        {metricsLoading ? (
          <div className="grid grid-cols-3 lg:grid-cols-6 gap-px rounded-xl border border-border bg-border overflow-hidden">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="bg-card/90 px-5 py-4 space-y-2"><Skel h="h-[30px]" w="w-16" /><Skel h="h-3" w="w-20" /></div>
            ))}
          </div>
        ) : !metrics ? (
          <EmptyPanel title="Metrics unavailable" hint="Could not load metrics for this period." />
        ) : !hasRollup ? (
          /* Honest empty state. The old panel rendered this exact case as
             0 emails / 0% / 0.0s / $0.000, which reads as measured fact. */
          <Panel>
            <div className="px-5 py-7 text-center">
              <p className="font-display text-[24px] text-t-primary">No daily rollups for the {range}</p>
              <p className="text-[14.5px] text-t-subtle mt-1 max-w-[560px] mx-auto">
                These figures come from <span className="font-mono">tenant_metrics_daily</span>, written by the nightly
                rollup job. Recompute to build them for this period.
              </p>
            </div>
          </Panel>
        ) : (
          <div className="space-y-4">
            <ClickStatRow
              cols="grid-cols-3 lg:grid-cols-6"
              items={[
                { key: 'processed', label: 'emails processed', value: metrics.emails.total_processed.toLocaleString() },
                { key: 'rate', label: 'auto-reply rate', value: `${Math.round(metrics.emails.auto_reply_rate * 100)}%`, color: tone.success },
                {
                  // 0 ms is not a latency anyone measured — show a dash.
                  key: 'latency', label: 'median latency',
                  value: metrics.performance.median_reply_latency_ms > 0
                    ? `${(metrics.performance.median_reply_latency_ms / 1000).toFixed(1)}s`
                    : '—',
                },
                { key: 'hours', label: 'hours saved', value: `${metrics.roi.hours_saved.toFixed(1)}h`, color: tone.success },
                { key: 'ai_loads', label: 'loads from AI', value: metrics.loads.booked_from_ai.toLocaleString() },
                {
                  // Untracked spend must not render as a measured $0.000.
                  key: 'cost', label: 'cost per email',
                  value: metrics.cost.total_cogs_usd > 0 ? `$${metrics.cost.cost_per_email_usd.toFixed(3)}` : '—',
                },
              ]}
            />

            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-4">
              {/* Approval outcomes */}
              <ChartPanel>
                <PanelTitle title="Approval outcomes" hint={plural(metrics.approvals.total_drafts, 'draft')} />
                {(() => {
                  const { approved, edited, rejected } = metrics.approvals
                  const total = approved + edited + rejected
                  if (total === 0) {
                    return <p className="text-[14.5px] text-t-subtle">No drafts reviewed in this period.</p>
                  }
                  const rows = [
                    { label: 'Approved', value: approved, color: tone.success },
                    { label: 'Edited',   value: edited,   color: tone.warning },
                    { label: 'Rejected', value: rejected, color: tone.error },
                  ]
                  return (
                    <>
                      {/* One stacked bar reads faster than three separate meters */}
                      <div className="flex h-[6px] rounded-full overflow-hidden gap-[2px] mb-5">
                        {rows.filter(r => r.value > 0).map(r => (
                          <div key={r.label} className="rounded-full" style={{ width: `${(r.value / total) * 100}%`, background: r.color }} />
                        ))}
                      </div>
                      <div className="grid grid-cols-3 gap-4">
                        {rows.map(r => (
                          <div key={r.label}>
                            <p className="font-display text-[31px] leading-none tabular-nums text-t-primary">{r.value}</p>
                            <p className="mt-2"><StatusDot color={r.color} label={`${r.label} · ${Math.round((r.value / total) * 100)}%`} /></p>
                          </div>
                        ))}
                      </div>
                    </>
                  )
                })()}
              </ChartPanel>

              {/* Cost breakdown */}
              <div className="rounded-xl border border-border bg-card/70 overflow-hidden">
                <div className="px-5 pt-5 pb-1"><PanelTitle title="Cost breakdown" /></div>
                {metrics.cost.total_cogs_usd > 0 ? (
                  <div className="divide-y divide-border border-t border-border">
                    {[
                      { label: 'Language model', value: metrics.cost.total_llm_cost_usd, color: tone.info },
                      { label: 'SMS',            value: metrics.cost.total_sms_cost_usd, color: tone.info },
                      { label: 'Total',          value: metrics.cost.total_cogs_usd,     color: tone.warning },
                    ].map(c => (
                      <div key={c.label} className="flex items-center justify-between px-5 py-3">
                        <StatusDot color={c.color} label={c.label} />
                        <span className="text-[15.5px] font-medium text-t-primary tabular-nums">${c.value.toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="px-5 pb-5 text-[14.5px] text-t-subtle">No per-call spend recorded in this period.</p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ── Ranked lists ── */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-4">
          <div className="min-w-0">
            <SectionLabel action="All lanes" onAction={() => setDrill('lanes')}>Top lanes</SectionLabel>
            {!a ? <SkelRows n={4} /> : a.laneRevenue.length > 0 ? (
              <Panel>
                {a.laneRevenue.map((lane, i) => (
                  <Row
                    key={lane.lane}
                    onClick={() => setDrill('lanes')}
                    leading={<span className="w-5 text-[14.5px] text-t-subtle tabular-nums">{i + 1}</span>}
                    title={lane.lane}
                    subtitle={`${plural(lane.loads, 'load')} · average ${money(lane.loads > 0 ? Math.round(lane.revenue / lane.loads) : 0)}`}
                    trailing={money(lane.revenue)}
                    trailingSub={<Meter value={lane.revenue} max={a.laneRevenue[0]?.revenue ?? 1} color={tone.success} className="w-20" />}
                  />
                ))}
                <p className="px-4 py-2.5 text-[13.5px] text-t-subtle">Estimated from {plural(a.loads.filter(l => l.rate).length, 'confirmed rate')}</p>
              </Panel>
            ) : <EmptyPanel title="No lanes yet" hint="Lanes appear once loads have a pickup and delivery city." />}
          </div>

          <div className="min-w-0">
            <SectionLabel action="All brokers" onAction={() => setDrill('brokers')}>Top brokers</SectionLabel>
            {!a ? <SkelRows n={4} /> : a.brokerRevenue.length > 0 ? (
              <Panel>
                {a.brokerRevenue.slice(0, 6).map((b, i) => (
                  <Row
                    key={b.broker}
                    onClick={() => setDrill('brokers')}
                    leading={<span className="w-5 text-[14.5px] text-t-subtle tabular-nums">{i + 1}</span>}
                    title={b.broker}
                    subtitle={plural(b.loads, 'load')}
                    trailing={money(b.revenue)}
                    trailingSub={<Meter value={b.revenue} max={a.brokerRevenue[0]?.revenue || 1} color={tone.info} className="w-20" />}
                  />
                ))}
                <p className="px-4 py-2.5 text-[13.5px] text-t-subtle">
                  {plural(a.brokerRevenue.length, 'broker')} across your loads, all time
                </p>
              </Panel>
            ) : <EmptyPanel title="No brokers yet" hint="Brokers appear once a load names one." />}
          </div>

          <div className="min-w-0">
            <SectionLabel action="All drivers" onAction={() => setDrill('drivers')}>Driver utilization</SectionLabel>
            {!a ? <SkelRows n={4} /> : a.drivers.length > 0 ? (
              <Panel>
                {rankedDrivers.slice(0, 8).map(d => {
                  const hauled = a.driverLoads[d.id]
                  return (
                    <Row
                      key={d.id}
                      onClick={() => setDrill('drivers')}
                      leading={<Avatar initials={mkInitials(d.full_name)} size={30} />}
                      title={d.full_name}
                      subtitle={hauled ? `${plural(hauled.loads, 'load')} · ${money(hauled.revenue)}` : 'No loads yet'}
                      trailing={<StatusDot status={d.status === 'on_load' || d.status === 'available' ? d.status : 'off_duty'} label={driverStatusLabel(d.status)} />}
                    />
                  )
                })}
                <p className="px-4 py-2.5 text-[13.5px] text-t-subtle">
                  {onLoad} of {a.drivers.length} on a load{a.drivers.length > 8 ? ' · open for the full list' : ''}
                </p>
              </Panel>
            ) : <EmptyPanel title="No drivers yet" hint="Invite drivers from the Drivers page." />}
          </div>

          <div className="min-w-0">
            <SectionLabel action="All loads" onAction={() => setDrill('loads')}>Load summary</SectionLabel>
            {!a ? <SkelRows n={6} /> : (
              <Panel>
                {loadSummary.map(r => (
                  <Row
                    key={r.label}
                    onClick={() => setDrill('loads')}
                    leading={<span className="w-[7px] h-[7px] rounded-full shrink-0" style={{ background: r.color }} />}
                    title={<span className={cn(r.label === 'Total loads' ? 'text-t-primary' : 'text-t-muted font-normal')}>{r.label}</span>}
                    trailing={<span className="font-display text-[22px] leading-none">{r.value}</span>}
                  />
                ))}
              </Panel>
            )}
          </div>
        </div>
      </div>

      {/* ── Drill-down slide-out ── */}
      {a && drill && DRILL_PANELS[drill] && (
        <SlideOut
          open={drill !== null}
          onClose={() => setDrill(null)}
          title={DRILL_PANELS[drill].title}
          subtitle={DRILL_PANELS[drill].subtitle}
          width="w-[480px]"
        >
          {DRILL_PANELS[drill].content}
        </SlideOut>
      )}
    </div>
  )
}
