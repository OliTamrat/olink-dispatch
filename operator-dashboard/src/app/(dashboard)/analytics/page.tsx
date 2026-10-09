'use client'

import { tone } from '@/lib/palette'
import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import SlideOut from '@/components/SlideOut'
import { api, type ApiDriver, type ApiLoad, type Thread, type MetricsSummary } from '@/lib/api'
import { PageHeader, SectionLabel, Panel, Row, StatusDot, Avatar } from '@/components/ui'
import { type Analytics, type DrillKey, buildAnalytics, money } from '@/components/analytics/data'
import { ChartPanel, ClickStatRow, Key, Meter, Segmented, Skel, VolumeChart, VOLUME_TONE } from '@/components/analytics/parts'
import {
  DrillAIPipeline, DrillAutoReply, DrillBrokers, DrillDrivers, DrillEmails,
  DrillIntent, DrillLanes, DrillLoads, DrillRevenue,
} from '@/components/analytics/drills'
import { mkInitials } from '@/components/DriverDetailPanel'
import { t } from '@/lib/i18n'

type DateRange = '7' | '30' | '90'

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

const driverStatusLabel = (s: string) => (s === 'on_load' ? t('On load') : s === 'available' ? t('Available') : t('Off duty'))
const loadsN = (n: number) => (n === 1 ? t('1 load') : t('{n} loads', { n }))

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
  const rangeLabel = t('Last {d} days', { d: windowDays })

  const DRILL_PANELS: Record<DrillKey, { title: string; subtitle: string; content: React.ReactNode }> = a ? {
    emails:      { title: t('Email volume'),       subtitle: t('Last {d} days · all intents', { d: windowDays }), content: <DrillEmails a={a} /> },
    auto_reply:  { title: t('AI auto-reply'),      subtitle: t('Pipeline performance breakdown'),          content: <DrillAutoReply a={a} /> },
    revenue:     { title: t('Revenue, estimated'), subtitle: t('Confirmed rates on your loads'),           content: <DrillRevenue a={a} /> },
    loads:       { title: t('Loads'),              subtitle: t('All loads by status'),                     content: <DrillLoads a={a} /> },
    intent:      { title: t('Intent breakdown'),   subtitle: t('How incoming email was classified'),       content: <DrillIntent a={a} /> },
    ai_pipeline: { title: t('AI pipeline'),        subtitle: t('Classifier and agent performance'),        content: <DrillAIPipeline a={a} /> },
    drivers:     { title: t('Driver utilization'), subtitle: t('Fleet status overview'),                   content: <DrillDrivers a={a} /> },
    lanes:       { title: t('Revenue by lane'),    subtitle: t('Estimated from confirmed rates'),          content: <DrillLanes a={a} /> },
    brokers:     { title: t('Brokers'),            subtitle: t('Ranked by confirmed rates'),               content: <DrillBrokers a={a} /> },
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
    { key: 'total',     label: t('Total loads'),           value: a.loads.length,                                                             color: tone.text },
    { key: 'transit',   label: t('In transit'),            value: a.loads.filter(l => l.status === 'in_transit').length,                      color: tone.info },
    { key: 'stop',      label: t('At pickup or delivery'), value: a.loads.filter(l => ['at_pickup', 'at_delivery'].includes(l.status)).length, color: tone.warning },
    { key: 'dispatched', label: t('Dispatched'),           value: a.loads.filter(l => l.status === 'dispatched').length,                      color: tone.info },
    { key: 'offered',   label: t('Offered or booked'),     value: a.loads.filter(l => ['offered', 'booked'].includes(l.status)).length,       color: tone.info },
    { key: 'delivered', label: t('Delivered'),             value: a.loads.filter(l => l.status === 'delivered').length,                       color: tone.success },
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
          eyebrow={rangeLabel}
          title={t('Analytics')}
          subtitle={t('Every figure is scoped to this period unless it says otherwise.')}
          right={
            <Segmented<DateRange>
              label={t('Period')}
              value={dateRange}
              onChange={setDateRange}
              options={[
                { value: '7', label: t('{d} days', { d: 7 }) },
                { value: '30', label: t('{d} days', { d: 30 }) },
                { value: '90', label: t('{d} days', { d: 90 }) },
              ]}
            />
          }
        />

        {/* ── Headline numbers ── */}
        <ClickStatRow items={[
          {
            key: 'emails',
            value: a ? a.windowEmails : null,
            label: t('emails received'),
            sub: a ? (a.totalEmails > a.windowEmails ? t('{n} in the inbox all time', { n: a.totalEmails }) : t('Across all intents')) : undefined,
            onClick: () => setDrill('emails'),
          },
          {
            key: 'auto_reply',
            value: a ? `${autoRate}%` : null,
            label: t('answered by AI'),
            sub: a ? t('{n} of {total} handled', { n: a.windowAutoReplied, total: a.windowEmails }) : undefined,
            color: tone.success,
            onClick: () => setDrill('auto_reply'),
          },
          {
            key: 'loads',
            value: a ? a.activeLoads.length : null,
            label: t('loads in flight'),
            sub: a ? t('Right now · {n} of {total} delivered', { n: a.deliveredCount, total: a.loads.length }) : undefined,
            onClick: () => setDrill('loads'),
          },
          {
            key: 'revenue',
            value: a ? money(a.windowRevenue) : null,
            label: t('revenue, estimated'),
            sub: a
              ? (a.windowLoadCount === 1
                ? t('1 load booked · {total} all time', { total: money(a.estRevenue) })
                : t('{n} loads booked · {total} all time', { n: a.windowLoadCount, total: money(a.estRevenue) }))
              : undefined,
            onClick: () => setDrill('revenue'),
          },
        ]} />

        {/* ── Charts ── */}
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] gap-4">
          <div className="min-w-0">
            <SectionLabel action={t('Details')} onAction={() => setDrill('emails')}>{t('Email volume')}</SectionLabel>
            <ChartPanel onClick={() => setDrill('emails')} label={t('Open email volume details')}>
              <PanelTitle title={t('Incoming broker email')} hint={a ? t('{n} in the last {d} days', { n: a.windowEmails, d: windowDays }) : undefined} />
              {a ? (
                <>
                  <VolumeChart data={a.weeklyVolume} />
                  <div className="flex items-center gap-5 pt-4 mt-4 border-t border-border">
                    <Key color={VOLUME_TONE.auto}>{t('Handled by AI')}</Key>
                    <Key color={VOLUME_TONE.queued}>{t('Queued or escalated')}</Key>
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
            <SectionLabel action={t('Details')} onAction={() => setDrill('intent')}>{t('Intent breakdown')}</SectionLabel>
            <ChartPanel onClick={() => setDrill('intent')} label={t('Open intent breakdown')} className="flex-1">
              <PanelTitle title={t('What brokers asked for')} hint={a ? (a.intents.length === 1 ? t('1 type') : t('{n} types', { n: a.intents.length })) : undefined} />
              <div className="space-y-4">
                {a ? (
                  a.intents.length > 0 ? a.intents.map(int => (
                    <div key={int.label}>
                      <div className="flex justify-between text-[14.5px] mb-2">
                        <span className="inline-flex items-center gap-2 text-t-muted">
                          <span className="w-[7px] h-[7px] rounded-full" style={{ background: int.color }} />
                          {t(int.label) /* i18n-ok: INTENT_META labels are in tools.json */}
                        </span>
                        <span className="text-t-primary tabular-nums">{int.count}</span>
                      </div>
                      <Meter value={int.count} max={maxIntent} color={int.color} />
                    </div>
                  )) : (
                    <div className="py-6 text-center">
                      <p className="font-display text-[22px] text-t-primary">{t('Nothing classified yet')}</p>
                      <p className="text-[14.5px] text-t-subtle mt-1">{t('No email arrived in this period.')}</p>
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
          <p className="eyebrow">{t('AI performance and cost · from daily rollups')}</p>
          <div className="flex items-center gap-4">
            <button onClick={() => setDrill('ai_pipeline')} className="text-[14.5px] text-accent hover:underline">{t('Pipeline ›')}</button>
            <button
              onClick={refreshRollups}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 text-[14.5px] text-t-subtle hover:text-t-primary transition-colors disabled:opacity-50"
            >
              <RefreshCw size={12} className={refreshing ? 'animate-spin' : ''} />
              {refreshing ? t('Recomputing…') : t('Recompute')}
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
          <EmptyPanel title={t('Metrics unavailable')} hint={t('Could not load metrics for this period.')} />
        ) : !hasRollup ? (
          /* Honest empty state. The old panel rendered this exact case as
             0 emails / 0% / 0.0s / $0.000, which reads as measured fact. */
          <Panel>
            <div className="px-5 py-7 text-center">
              <p className="font-display text-[24px] text-t-primary">{t('No daily rollups for the last {d} days', { d: windowDays })}</p>
              <p className="text-[14.5px] text-t-subtle mt-1 max-w-[560px] mx-auto">
                {(() => {
                  const [pre, post] = t('These figures come from {table}, written by the nightly rollup job. Recompute to build them for this period.').split('{table}')
                  return <>{pre}<span className="font-mono">tenant_metrics_daily</span>{post}</>
                })()}
              </p>
            </div>
          </Panel>
        ) : (
          <div className="space-y-4">
            <ClickStatRow
              cols="grid-cols-3 lg:grid-cols-6"
              items={[
                { key: 'processed', label: t('emails processed'), value: metrics.emails.total_processed.toLocaleString() },
                { key: 'rate', label: t('auto-reply rate'), value: `${Math.round(metrics.emails.auto_reply_rate * 100)}%`, color: tone.success },
                {
                  // 0 ms is not a latency anyone measured — show a dash.
                  key: 'latency', label: t('median latency'),
                  value: metrics.performance.median_reply_latency_ms > 0
                    ? `${(metrics.performance.median_reply_latency_ms / 1000).toFixed(1)}s`
                    : '—',
                },
                { key: 'hours', label: t('hours saved'), value: `${metrics.roi.hours_saved.toFixed(1)}h`, color: tone.success },
                { key: 'ai_loads', label: t('loads from AI'), value: metrics.loads.booked_from_ai.toLocaleString() },
                {
                  // Untracked spend must not render as a measured $0.000.
                  key: 'cost', label: t('cost per email'),
                  value: metrics.cost.total_cogs_usd > 0 ? `$${metrics.cost.cost_per_email_usd.toFixed(3)}` : '—',
                },
              ]}
            />

            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-4">
              {/* Approval outcomes */}
              <ChartPanel>
                <PanelTitle title={t('Approval outcomes')} hint={metrics.approvals.total_drafts === 1 ? t('1 draft') : t('{n} drafts', { n: metrics.approvals.total_drafts })} />
                {(() => {
                  const { approved, edited, rejected } = metrics.approvals
                  const total = approved + edited + rejected
                  if (total === 0) {
                    return <p className="text-[14.5px] text-t-subtle">{t('No drafts reviewed in this period.')}</p>
                  }
                  const rows = [
                    { label: t('Approved'), value: approved, color: tone.success },
                    { label: t('Edited'),   value: edited,   color: tone.warning },
                    { label: t('Rejected'), value: rejected, color: tone.error },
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
                <div className="px-5 pt-5 pb-1"><PanelTitle title={t('Cost breakdown')} /></div>
                {metrics.cost.total_cogs_usd > 0 ? (
                  <div className="divide-y divide-border border-t border-border">
                    {[
                      { label: t('Language model'), value: metrics.cost.total_llm_cost_usd, color: tone.info },
                      { label: t('SMS'),            value: metrics.cost.total_sms_cost_usd, color: tone.info },
                      { label: t('Total'),          value: metrics.cost.total_cogs_usd,     color: tone.warning },
                    ].map(c => (
                      <div key={c.label} className="flex items-center justify-between px-5 py-3">
                        <StatusDot color={c.color} label={c.label} />
                        <span className="text-[15.5px] font-medium text-t-primary tabular-nums">${c.value.toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="px-5 pb-5 text-[14.5px] text-t-subtle">{t('No per-call spend recorded in this period.')}</p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ── Ranked lists ── */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-4">
          <div className="min-w-0">
            <SectionLabel action={t('All lanes')} onAction={() => setDrill('lanes')}>{t('Top lanes')}</SectionLabel>
            {!a ? <SkelRows n={4} /> : a.laneRevenue.length > 0 ? (
              <Panel>
                {a.laneRevenue.map((lane, i) => (
                  <Row
                    key={lane.lane}
                    onClick={() => setDrill('lanes')}
                    leading={<span className="w-5 text-[14.5px] text-t-subtle tabular-nums">{i + 1}</span>}
                    title={lane.lane}
                    subtitle={lane.loads === 1
                      ? t('1 load · average {avg}', { avg: money(lane.revenue) })
                      : t('{n} loads · average {avg}', { n: lane.loads, avg: money(lane.loads > 0 ? Math.round(lane.revenue / lane.loads) : 0) })}
                    trailing={money(lane.revenue)}
                    trailingSub={<Meter value={lane.revenue} max={a.laneRevenue[0]?.revenue ?? 1} color={tone.success} className="w-20" />}
                  />
                ))}
                <p className="px-4 py-2.5 text-[13.5px] text-t-subtle">
                  {(() => { const n = a.loads.filter(l => l.rate).length; return n === 1 ? t('Estimated from 1 confirmed rate') : t('Estimated from {n} confirmed rates', { n }) })()}
                </p>
              </Panel>
            ) : <EmptyPanel title={t('No lanes yet')} hint={t('Lanes appear once loads have a pickup and delivery city.')} />}
          </div>

          <div className="min-w-0">
            <SectionLabel action={t('All brokers')} onAction={() => setDrill('brokers')}>{t('Top brokers')}</SectionLabel>
            {!a ? <SkelRows n={4} /> : a.brokerRevenue.length > 0 ? (
              <Panel>
                {a.brokerRevenue.slice(0, 6).map((b, i) => (
                  <Row
                    key={b.broker}
                    onClick={() => setDrill('brokers')}
                    leading={<span className="w-5 text-[14.5px] text-t-subtle tabular-nums">{i + 1}</span>}
                    title={b.broker}
                    subtitle={loadsN(b.loads)}
                    trailing={money(b.revenue)}
                    trailingSub={<Meter value={b.revenue} max={a.brokerRevenue[0]?.revenue || 1} color={tone.info} className="w-20" />}
                  />
                ))}
                <p className="px-4 py-2.5 text-[13.5px] text-t-subtle">
                  {a.brokerRevenue.length === 1
                    ? t('1 broker across your loads, all time')
                    : t('{n} brokers across your loads, all time', { n: a.brokerRevenue.length })}
                </p>
              </Panel>
            ) : <EmptyPanel title={t('No brokers yet')} hint={t('Brokers appear once a load names one.')} />}
          </div>

          <div className="min-w-0">
            <SectionLabel action={t('All drivers')} onAction={() => setDrill('drivers')}>{t('Driver utilization')}</SectionLabel>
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
                      subtitle={hauled ? `${loadsN(hauled.loads)} · ${money(hauled.revenue)}` : t('No loads yet')}
                      trailing={<StatusDot status={d.status === 'on_load' || d.status === 'available' ? d.status : 'off_duty'} label={driverStatusLabel(d.status)} />}
                    />
                  )
                })}
                <p className="px-4 py-2.5 text-[13.5px] text-t-subtle">
                  {a.drivers.length > 8
                    ? t('{n} of {total} on a load · open for the full list', { n: onLoad, total: a.drivers.length })
                    : t('{n} of {total} on a load', { n: onLoad, total: a.drivers.length })}
                </p>
              </Panel>
            ) : <EmptyPanel title={t('No drivers yet')} hint={t('Invite drivers from the Drivers page.')} />}
          </div>

          <div className="min-w-0">
            <SectionLabel action={t('All loads')} onAction={() => setDrill('loads')}>{t('Load summary')}</SectionLabel>
            {!a ? <SkelRows n={6} /> : (
              <Panel>
                {loadSummary.map(r => (
                  <Row
                    key={r.key}
                    onClick={() => setDrill('loads')}
                    leading={<span className="w-[7px] h-[7px] rounded-full shrink-0" style={{ background: r.color }} />}
                    title={<span className={cn(r.key === 'total' ? 'text-t-primary' : 'text-t-muted font-normal')}>{r.label}</span>}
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
