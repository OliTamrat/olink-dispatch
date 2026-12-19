'use client'

import { tone } from '@/lib/palette'
import { useEffect, useState } from 'react'
import { RefreshCw, BarChart3, Route, Building2, Users } from 'lucide-react'
import { cn } from '@/lib/utils'
import SlideOut from '@/components/SlideOut'
import { api, type ApiDriver, type ApiLoad, type Thread, type MetricsSummary } from '@/lib/api'
import { PageHeader, Row, StatusDot, Avatar } from '@/components/ui'
import { ListCard, Toolbar, EmptyState, ErrorBanner, SkeletonRows } from '@/components/ListKit'
import { type Analytics, type DrillKey, buildAnalytics, money } from '@/components/analytics/data'
import { ChartPanel, ClickStatRow, Key, Meter, Skel, VolumeChart, VOLUME_TONE } from '@/components/analytics/parts'
import {
  DrillAIPipeline, DrillAutoReply, DrillBrokers, DrillDrivers, DrillEmails,
  DrillIntent, DrillLanes, DrillLoads, DrillRevenue,
} from '@/components/analytics/drills'
import { mkInitials } from '@/components/DriverDetailPanel'
import { t } from '@/lib/i18n'

type DateRange = '7' | '30' | '90'

// ── Local layout pieces ──────────────────────────────────────────────────────

/** The right side of a card header: a quiet hint, then the link that opens the drill-down. */
function HeaderAction({ hint, action, onAction }: { hint?: string; action: string; onAction: () => void }) {
  return (
    <>
      {hint && <span className="hidden sm:inline text-[13.5px] text-t-subtle truncate">{hint}</span>}
      <button type="button" onClick={onAction} className="shrink-0 text-[14.5px] text-accent hover:underline">{action} ›</button>
    </>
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
  const [failed, setFailed]       = useState(false)
  const [metricsFailed, setMetricsFailed] = useState(false)

  function loadAll() {
    setFailed(false)
    Promise.all([api.inbox(), api.loads(), api.drivers()])
      .then(([t, l, d]) => { setThreads(t); setLoadsData(l); setDriversData(d) })
      .catch(() => { setFailed(true); setThreads([]); setLoadsData([]); setDriversData([]) })
  }
  useEffect(loadAll, [])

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
      .then(m => { setMetrics(m); setMetricsFailed(false); setMetricsLoading(false) })
      .catch(() => { setMetrics(null); setMetricsFailed(true); setMetricsLoading(false) })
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

  const periods: DateRange[] = ['7', '30', '90']
  const confirmedRates = a ? a.loads.filter(l => l.rate).length : 0

  return (
    <div className="h-[calc(100vh-56px)] overflow-y-auto">
      <div className="px-5 md:px-8 py-5 md:py-6 max-w-[1400px]">

        <PageHeader
          eyebrow={rangeLabel}
          title={t('Analytics')}
          subtitle={t('Every figure is scoped to this period unless it says otherwise.')}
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

        {failed && (
          <div className="mt-6">
            <ErrorBanner
              title={t('Analytics didn’t load')}
              body={t('The server didn’t answer, so the figures below may be empty or out of date.')}
              onRetry={loadAll}
            />
          </div>
        )}

        {/* ── One period control, governing the whole page ── */}
        <Toolbar
          className="mt-4 mb-4"
          chips={{
            items: periods.map(p => ({ key: p, label: t('{d} days', { d: Number(p) }) })),
            value: dateRange,
            onChange: k => setDateRange(k as DateRange),
            label: t('Period'),
          }}
        />

        {/* ── Charts ── */}
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] gap-4">
          <ListCard
            className="min-w-0"
            title={t('Incoming broker email')}
            right={<HeaderAction hint={a ? t('{n} in the last {d} days', { n: a.windowEmails, d: windowDays }) : undefined} action={t('Details')} onAction={() => setDrill('emails')} />}
          >
            <ChartPanel onClick={() => setDrill('emails')} label={t('Open email volume details')}>
              {a ? (
                <>
                  <VolumeChart data={a.weeklyVolume} />
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-4 mt-4 border-t border-border">
                    <Key color={VOLUME_TONE.auto}>{t('Handled by AI')}</Key>
                    <Key color={VOLUME_TONE.queued}>{t('Queued or escalated')}</Key>
                  </div>
                </>
              ) : (
                <div className="flex items-end gap-2 h-[168px]" aria-hidden>
                  {Array.from({ length: 14 }).map((_, i) => (
                    <div key={i} className="flex-1 skeleton rounded" style={{ height: `${25 + ((i * 37) % 90)}px` }} />
                  ))}
                </div>
              )}
            </ChartPanel>
          </ListCard>

          <ListCard
            className="min-w-0 flex flex-col"
            title={t('What brokers asked for')}
            count={a ? a.intents.length : undefined}
            right={<HeaderAction action={t('Details')} onAction={() => setDrill('intent')} />}
          >
            {a && a.intents.length === 0 ? (
              <EmptyState icon={BarChart3} title={t('Nothing classified yet')} body={t('No email arrived in this period.')} />
            ) : (
              <ChartPanel onClick={() => setDrill('intent')} label={t('Open intent breakdown')} className="flex-1">
                <div className="space-y-4">
                  {a ? a.intents.map(int => (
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
                  )) : Array.from({ length: 5 }).map((_, i) => (
                    <div key={i} className="space-y-2"><Skel h="h-3" /><Skel h="h-[3px]" /></div>
                  ))}
                </div>
              </ChartPanel>
            )}
          </ListCard>
        </div>

        {/* ── AI performance, from the daily rollups ── */}
        <ListCard
          className="mt-4"
          title={t('AI performance and cost')}
          right={<>
            <span className="hidden sm:inline text-[13.5px] text-t-subtle">{t('From daily rollups')}</span>
            <button type="button" onClick={() => setDrill('ai_pipeline')} className="shrink-0 text-[14.5px] text-accent hover:underline">{t('Pipeline ›')}</button>
            <button
              type="button"
              onClick={refreshRollups}
              disabled={refreshing}
              className="shrink-0 inline-flex items-center gap-1.5 text-[14.5px] text-t-subtle hover:text-t-primary transition-colors disabled:opacity-50"
            >
              <RefreshCw size={12} className={refreshing ? 'animate-spin' : ''} />
              {refreshing ? t('Recomputing…') : t('Recompute')}
            </button>
          </>}
        >
          {metricsLoading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-px bg-border" aria-hidden>
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="bg-card/90 px-5 py-4 space-y-2"><Skel h="h-[28px]" w="w-16" /><Skel h="h-3" w="w-20" /></div>
              ))}
            </div>
          ) : metricsFailed || !metrics ? (
            <div className="px-4 md:px-5 pt-4 md:pt-5">
              <ErrorBanner title={t('Metrics unavailable')} body={t('Could not load metrics for this period.')} onRetry={loadMetrics} />
            </div>
          ) : !hasRollup ? (
            /* Honest empty state. The old panel rendered this exact case as
               0 emails / 0% / 0.0s / $0.000, which reads as measured fact. */
            <div className="px-6 py-10 flex flex-col items-center text-center gap-2">
              <span className="w-12 h-12 rounded-2xl grid place-items-center bg-accent/10 text-accent mb-1"><BarChart3 size={22} /></span>
              <p className="font-display text-[22px] text-t-primary">{t('No daily rollups for the last {d} days', { d: windowDays })}</p>
              <p className="text-[14.5px] text-t-subtle max-w-[560px]">
                {(() => {
                  const [pre, post] = t('These figures come from {table}, written by the nightly rollup job. Recompute to build them for this period.').split('{table}')
                  return <>{pre}<span className="font-mono">tenant_metrics_daily</span>{post}</>
                })()}
              </p>
            </div>
          ) : (
            <ClickStatRow
              bare
              cols="grid-cols-2 sm:grid-cols-3 lg:grid-cols-6"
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
          )}
        </ListCard>

        {!metricsLoading && metrics && hasRollup && (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-4 mt-4">
            {/* Approval outcomes */}
            <ListCard
              className="min-w-0"
              title={t('Approval outcomes')}
              right={<span className="text-[13.5px] text-t-subtle">{metrics.approvals.total_drafts === 1 ? t('1 draft') : t('{n} drafts', { n: metrics.approvals.total_drafts })}</span>}
            >
              <ChartPanel>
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
                          <div key={r.label} className="min-w-0">
                            <p className="font-display text-[26px] md:text-[31px] leading-none tabular-nums text-t-primary">{r.value}</p>
                            <p className="mt-2"><StatusDot color={r.color} label={`${r.label} · ${Math.round((r.value / total) * 100)}%`} /></p>
                          </div>
                        ))}
                      </div>
                    </>
                  )
                })()}
              </ChartPanel>
            </ListCard>

            {/* Cost breakdown */}
            <ListCard className="min-w-0" title={t('Cost breakdown')}>
              {metrics.cost.total_cogs_usd > 0 ? (
                <div className="divide-y divide-border">
                  {[
                    { label: t('Language model'), value: metrics.cost.total_llm_cost_usd, color: tone.info },
                    { label: t('SMS'),            value: metrics.cost.total_sms_cost_usd, color: tone.info },
                    { label: t('Total'),          value: metrics.cost.total_cogs_usd,     color: tone.warning },
                  ].map(c => (
                    <div key={c.label} className="flex items-center justify-between px-4 md:px-5 py-3">
                      <StatusDot color={c.color} label={c.label} />
                      <span className="text-[15.5px] font-medium text-t-primary tabular-nums">${c.value.toFixed(2)}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="px-4 md:px-5 py-4 text-[14.5px] text-t-subtle">{t('No per-call spend recorded in this period.')}</p>
              )}
            </ListCard>
          </div>
        )}

        {/* ── Ranked lists ── */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-4">
          <ListCard
            className="min-w-0"
            title={t('Top lanes')}
            count={a ? a.laneRevenue.length : undefined}
            right={<HeaderAction action={t('All lanes')} onAction={() => setDrill('lanes')} />}
          >
            {!a ? <SkeletonRows n={4} /> : a.laneRevenue.length > 0 ? (
              <>
                <div className="divide-y divide-border">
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
                </div>
                <p className="px-4 md:px-5 py-3 border-t border-border text-[13.5px] text-t-subtle">
                  {confirmedRates === 1 ? t('Estimated from 1 confirmed rate') : t('Estimated from {n} confirmed rates', { n: confirmedRates })}
                </p>
              </>
            ) : <EmptyState icon={Route} title={t('No lanes yet')} body={t('Lanes appear once loads have a pickup and delivery city.')} />}
          </ListCard>

          <ListCard
            className="min-w-0"
            title={t('Top brokers')}
            count={a ? a.brokerRevenue.length : undefined}
            right={<HeaderAction action={t('All brokers')} onAction={() => setDrill('brokers')} />}
          >
            {!a ? <SkeletonRows n={4} /> : a.brokerRevenue.length > 0 ? (
              <>
                <div className="divide-y divide-border">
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
                </div>
                <p className="px-4 md:px-5 py-3 border-t border-border text-[13.5px] text-t-subtle">
                  {a.brokerRevenue.length === 1
                    ? t('1 broker across your loads, all time')
                    : t('{n} brokers across your loads, all time', { n: a.brokerRevenue.length })}
                </p>
              </>
            ) : <EmptyState icon={Building2} title={t('No brokers yet')} body={t('Brokers appear once a load names one.')} />}
          </ListCard>

          <ListCard
            className="min-w-0"
            title={t('Driver utilization')}
            count={a ? a.drivers.length : undefined}
            right={<HeaderAction action={t('All drivers')} onAction={() => setDrill('drivers')} />}
          >
            {!a ? <SkeletonRows n={4} /> : a.drivers.length > 0 ? (
              <>
                <div className="divide-y divide-border">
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
                </div>
                <p className="px-4 md:px-5 py-3 border-t border-border text-[13.5px] text-t-subtle">
                  {a.drivers.length > 8
                    ? t('{n} of {total} on a load · open for the full list', { n: onLoad, total: a.drivers.length })
                    : t('{n} of {total} on a load', { n: onLoad, total: a.drivers.length })}
                </p>
              </>
            ) : <EmptyState icon={Users} title={t('No drivers yet')} body={t('Invite drivers from the Drivers page.')} />}
          </ListCard>

          <ListCard
            className="min-w-0"
            title={t('Load summary')}
            right={<HeaderAction action={t('All loads')} onAction={() => setDrill('loads')} />}
          >
            {!a ? <SkeletonRows n={6} /> : (
              <div className="divide-y divide-border">
                {loadSummary.map(r => (
                  <Row
                    key={r.key}
                    onClick={() => setDrill('loads')}
                    leading={<span className="w-[7px] h-[7px] rounded-full shrink-0" style={{ background: r.color }} />}
                    title={<span className={cn(r.key === 'total' ? 'text-t-primary' : 'text-t-muted font-normal')}>{r.label}</span>}
                    trailing={<span className="font-display text-[22px] leading-none">{r.value}</span>}
                  />
                ))}
              </div>
            )}
          </ListCard>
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
