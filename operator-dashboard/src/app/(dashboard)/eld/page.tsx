'use client'

import { tone } from '@/lib/palette'
import { useEffect, useMemo, useState } from 'react'
import { RefreshCw, ChevronDown, Search, Clock } from 'lucide-react'
import { api, type EldStatus, type EldProvider, type HosClock, type FleetHos } from '@/lib/api'
import { cn } from '@/lib/utils'
import { PageHeader, StatRow, StatusDot, btn } from '@/components/ui'
import { ListCard, Toolbar, GroupHeader, EmptyState, ErrorBanner, SkeletonRows, optionsFrom, matches } from '@/components/ListKit'
import { t } from '@/lib/i18n'

// Labels are English; translated at render.
const DUTY_STATUS_CONFIG: Record<string, { label: string; color: string }> = {
  driving:    { label: 'Driving',    color: tone.success },
  on_duty:    { label: 'On duty',    color: tone.info },
  sleeper:    { label: 'Sleeper',    color: tone.muted },
  off_duty:   { label: 'Off duty',   color: tone.muted },
  yard_move:  { label: 'Yard move',  color: tone.warning },
  personal:   { label: 'Personal',   color: tone.muted },
}

const HEALTH_LABEL: Record<string, string> = {
  healthy: 'Healthy',
  degraded: 'Degraded',
  disconnected: 'Disconnected',
}

// Federal property-carrier limits, used only to draw the quiet meters.
const DRIVE_LIMIT_S = 11 * 3600
const SHIFT_LIMIT_S = 14 * 3600
const CYCLE_LIMIT_S = 70 * 3600

function fmtSeconds(s: number): string {
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return `${h}h ${m}m`
}

function relTime(iso: string | null): string {
  if (!iso) return t('Never')
  const diff = Date.now() - new Date(iso).getTime()
  if (Number.isNaN(diff)) return '—'
  const m = Math.floor(diff / 60000)
  if (m < 1) return t('Just now')
  if (m < 60) return t('{n}m ago', { n: m })
  const h = Math.floor(m / 60)
  if (h < 24) return t('{n}h ago', { n: h })
  return t('{n}d ago', { n: Math.floor(h / 24) })
}

function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 md:px-5 min-h-[52px] py-3">
      <span className="text-[15px] text-t-subtle shrink-0">{label}</span>
      <span className="text-[15.5px] text-t-primary text-right min-w-0">{children}</span>
    </div>
  )
}

/** Remaining time as a plain number over a hairline meter. A missing reading shows a dash, never 0h. */
function Remaining({ seconds, limit, warnColor }: { seconds: number | null; limit: number; warnColor?: string }) {
  if (seconds === null) return <span className="text-[15px] text-t-subtle">—</span>
  const pct = Math.max(0, Math.min(100, (seconds / limit) * 100))
  const c = warnColor ?? tone.info
  return (
    <div className="w-full max-w-[120px]">
      <span className="text-[15.5px] tabular-nums" style={warnColor ? { color: warnColor } : undefined}>
        <span className={cn(!warnColor && 'text-t-primary')}>{fmtSeconds(seconds)}</span>
      </span>
      <div className="mt-1.5 h-[3px] rounded-full bg-raised overflow-hidden">
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: c, opacity: warnColor ? 1 : 0.55 }} />
      </div>
    </div>
  )
}

const fieldCls = 'w-full h-10 bg-bg border border-border rounded-lg px-3 text-[15.5px] text-t-primary placeholder:text-subtle outline-none focus:border-accent/60 transition-colors'

/* ── the hours list: one row per driver, live ELD clocks first ── */

/**
 * One driver's hours. Live rows come from the ELD provider's clocks; the
 * fleet list (/operator/hos) adds every driver the ELD did not report, with the
 * server's reason, so a driver with no reading is listed instead of missing.
 */
type HosRow = {
  key: string
  name: string
  duty: string | null
  drive: number | null
  shift: number | null
  cycle: number | null
  updated: string | null
  connected: boolean
  provider: string | null
  reason: string | null
}

const mins = (m: number | null | undefined) => (m === null || m === undefined ? null : m * 60)
const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase()

/** The server's English reason, in the dispatcher's words. */
function reasonText(r: string | null): string {
  if (!r) return t('No hours reading yet')
  if (r === 'No ELD connected.') return t('No ELD connected')
  if (r === 'No HOS reading yet.') return t('No hours reading yet')
  const old = r.match(/^Last reading (\d+)h old\.?$/)
  if (old) return t('Last reading {n}h old', { n: Number(old[1]) })
  return t('No recent hours reading')
}

const DUTY_KEYS = ['all', 'driving', 'on_duty', 'sleeper', 'off_duty', 'other', 'none'] as const
type DutyKey = typeof DUTY_KEYS[number]
const DUTY_CHIP_LABEL: Record<DutyKey, string> = {
  all: 'All', driving: 'Driving', on_duty: 'On duty', sleeper: 'Sleeper', off_duty: 'Off duty', other: 'Other', none: 'No reading',
}
function dutyKey(r: HosRow): Exclude<DutyKey, 'all'> {
  if (!r.duty) return 'none'
  if (r.duty === 'driving' || r.duty === 'on_duty' || r.duty === 'sleeper' || r.duty === 'off_duty') return r.duty
  return 'other'
}

type SortKey = 'smart' | 'drive' | 'name' | 'updated'
const ts = (iso: string | null) => (iso ? new Date(iso).getTime() || 0 : 0)
const driveOrInf = (r: HosRow) => (r.drive === null ? Infinity : r.drive)

export default function EldPage() {
  const [status, setStatus]       = useState<EldStatus | null>(null)
  const [providers, setProviders] = useState<EldProvider[]>([])
  const [hos, setHos]             = useState<HosClock[]>([])
  const [fleet, setFleet]         = useState<FleetHos[]>([])
  const [loading, setLoading]     = useState(true)
  const [failed, setFailed]       = useState(false)
  const [syncing, setSyncing]     = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [connectErr, setConnectErr] = useState('')
  const [connectOk, setConnectOk]   = useState(false)

  // Connect form state
  const [selProvider, setSelProvider] = useState('')
  const [apiKey, setApiKey]           = useState('')

  // List controls
  const [search, setSearch]       = useState('')
  const [duty, setDuty]           = useState<DutyKey>('all')
  const [providerF, setProviderF] = useState('')
  const [hoursF, setHoursF]       = useState('')
  const [sort, setSort]           = useState<SortKey>('smart')

  function loadAll() {
    setLoading(true)
    let statusFailed = false
    let fleetFailed = false
    Promise.all([
      api.eld.status().catch(() => { statusFailed = true; return null }),
      api.eld.providers().catch(() => []),
      api.eld.hos().catch(() => []),
      api.fleetHos().catch(() => { fleetFailed = true; return [] as FleetHos[] }),
    ]).then(([s, p, h, f]) => {
      setStatus(s)
      setProviders(p)
      setHos(h)
      setFleet(f)
      // The live clocks fail on their own when no ELD is connected, which is
      // not an error. The status and the fleet list should always answer.
      setFailed(statusFailed || fleetFailed)
      setLoading(false)
    })
  }
  useEffect(loadAll, [])

  async function handleSync() {
    setSyncing(true)
    try {
      await api.eld.sync()
      const [s, h, f] = await Promise.all([
        api.eld.status().catch(() => null),
        api.eld.hos().catch(() => []),
        api.fleetHos().catch(() => null),
      ])
      setStatus(s)
      setHos(h)
      if (f) setFleet(f)
    } catch { /* ignore */ }
    setSyncing(false)
  }

  async function handleConnect() {
    if (!selProvider || !apiKey) return
    setConnecting(true)
    setConnectErr('')
    setConnectOk(false)
    try {
      await api.eld.connect(selProvider, apiKey)
      setConnectOk(true)
      setApiKey('')
      const s = await api.eld.status().catch(() => null)
      setStatus(s)
    } catch (e: unknown) {
      setConnectErr(e instanceof Error ? e.message : t('Connection failed'))
    }
    setConnecting(false)
  }

  const healthColor = status?.health === 'healthy' ? tone.success
    : status?.health === 'degraded' ? tone.warning
    : status?.health === 'disconnected' ? tone.error
    : tone.muted

  const providerName = (id: string | null) => providers.find(p => p.id === id)?.name ?? id ?? '—'

  const rows: HosRow[] = useMemo(() => {
    const out: HosRow[] = hos.map((h, i) => ({
      key: `eld-${h.driver_id || i}`,
      name: h.driver_name || t('Unnamed driver'),
      duty: h.duty_status || null,
      drive: h.drive_remaining_seconds ?? null,
      shift: h.shift_remaining_seconds ?? null,
      cycle: h.cycle_remaining_seconds ?? null,
      updated: h.last_updated,
      connected: true,
      provider: status?.provider ? providerName(status.provider) : null,
      reason: null,
    }))
    const seen = new Set(hos.map(h => norm(h.driver_name)).filter(Boolean))
    for (const f of fleet) {
      if (seen.has(norm(f.driver_name))) continue
      const has = f.source === 'eld'
      out.push({
        key: `fleet-${f.driver_id}`,
        name: f.driver_name || t('Unnamed driver'),
        duty: has ? f.duty_status : null,
        drive: has ? mins(f.drive_remaining_min) : null,
        shift: has ? mins(f.shift_remaining_min) : null,
        cycle: has ? mins(f.cycle_remaining_min) : null,
        updated: f.updated_at,
        connected: has,
        provider: f.provider ? providerName(f.provider) : null,
        reason: has ? null : f.reason,
      })
    }
    return out
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hos, fleet, status, providers])

  const lowDriveAll = rows.filter(r => r.drive !== null && r.drive < 3600).length

  // Everything but the duty chip, so each chip's count answers "how many of these are driving?".
  const narrowed = useMemo(() => rows.filter(r =>
    (!providerF || r.provider === providerF) &&
    (!hoursF || (hoursF === 'low' ? r.drive !== null && r.drive < 3600 : r.drive === null)) &&
    matches(search, r.name, r.provider, r.duty?.replace(/_/g, ' ')),
  ), [rows, providerF, hoursF, search])

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: narrowed.length }
    for (const r of narrowed) c[dutyKey(r)] = (c[dutyKey(r)] ?? 0) + 1
    return c
  }, [narrowed])

  const filtered = useMemo(() => {
    const out = narrowed.filter(r => duty === 'all' || dutyKey(r) === duty)
    const by: Record<SortKey, (a: HosRow, b: HosRow) => number> = {
      smart:   (a, b) => Number(b.connected) - Number(a.connected) || driveOrInf(a) - driveOrInf(b) || a.name.localeCompare(b.name),
      drive:   (a, b) => driveOrInf(a) - driveOrInf(b) || a.name.localeCompare(b.name),
      name:    (a, b) => a.name.localeCompare(b.name),
      updated: (a, b) => ts(b.updated) - ts(a.updated),
    }
    return [...out].sort(by[sort])
  }, [narrowed, duty, sort])

  const providerOpts = useMemo(() => optionsFrom(rows, r => r.provider, t('All providers')), [rows])

  function clearAll() { setSearch(''); setDuty('all'); setProviderF(''); setHoursF('') }

  const dutyChips = DUTY_KEYS
    .filter(k => k === 'all' || k === duty || (counts[k] ?? 0) > 0)
    .map(k => ({ key: k, label: t(DUTY_CHIP_LABEL[k]) /* i18n-ok: chip labels are in the dictionary */, count: counts[k] ?? 0 }))

  // Group headers only in the grouped order.
  const listRows: ({ kind: 'group'; connected: boolean; n: number } | { kind: 'row'; r: HosRow })[] = []
  let last: boolean | null = null
  for (const r of filtered) {
    if (sort === 'smart' && r.connected !== last) {
      listRows.push({ kind: 'group', connected: r.connected, n: filtered.filter(x => x.connected === r.connected).length })
      last = r.connected
    }
    listRows.push({ kind: 'row', r })
  }

  const withHours = rows.filter(r => r.connected).length
  const drivingNow = rows.filter(r => r.duty === 'driving').length

  return (
    <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1400px]">
      <PageHeader
        eyebrow={t('Integrations')}
        title={t('ELD')}
        subtitle={t("Your electronic logging device connection and each driver's hours of service.")}
        right={
          <button onClick={handleSync} disabled={syncing || !status?.connected} className={btn.secondary}>
            <RefreshCw size={14} className={cn(syncing && 'animate-spin')} />
            {syncing ? t('Syncing…') : t('Sync now')}
          </button>
        }
      />

      <StatRow items={[
        { value: loading ? '—' : rows.length, label: t('drivers') },
        { value: loading ? '—' : withHours, label: t('with ELD hours') },
        { value: loading ? '—' : drivingNow, label: t('driving now'), color: drivingNow ? tone.success : undefined },
        { value: loading ? '—' : lowDriveAll, label: t('under an hour of driving'), color: lowDriveAll ? tone.error : undefined },
      ]} />

      {failed && (
        <div className="mt-6">
          <ErrorBanner
            title={t('ELD details didn’t load')}
            body={t('The server didn’t answer. What you see may be out of date.')}
            onRetry={loadAll}
          />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-7">
        {/* Connection */}
        <ListCard className="min-w-0" title={t('Connection')}>
          {loading ? (
            <SkeletonRows n={3} />
          ) : status?.connected ? (
            <div className="divide-y divide-border">
              <InfoRow label={t('Provider')}>
                <span className="inline-flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                  <span className="font-medium">{providerName(status.provider)}</span>
                  <StatusDot color={tone.success} label={t('Connected')} />
                </span>
              </InfoRow>
              <InfoRow label={t('Health')}><StatusDot color={healthColor} label={status.health ? (HEALTH_LABEL[status.health] ? t(HEALTH_LABEL[status.health]) /* i18n-ok: health labels are in common.json / tools.json */ : status.health) : t('Unknown')} /></InfoRow>
              <InfoRow label={t('Last sync')}><span className="text-t-muted">{relTime(status.last_sync)}</span></InfoRow>
              {status.features.length > 0 && (
                <InfoRow label={t('Provides')}>
                  <span className="text-t-muted">
                    {status.features.map(f => f.replace(/_/g, ' ')).join(', ')}
                  </span>
                </InfoRow>
              )}
            </div>
          ) : (
            <div className="divide-y divide-border">
              <InfoRow label={t('Provider')}><StatusDot color={tone.muted} label={t('Not connected')} /></InfoRow>
              <div className="px-4 md:px-5 py-7">
                <p className="font-display text-[22px] text-t-primary">{t('No ELD connected')}</p>
                <p className="text-[14.5px] text-t-subtle mt-1 leading-relaxed max-w-sm">
                  {t("Connect your ELD to see each driver's remaining hours here. Until then, driver locations come from the driver app.")}
                </p>
              </div>
            </div>
          )}
        </ListCard>

        {/* Connect form */}
        <ListCard className="min-w-0" title={status?.connected ? t('Change provider') : t('Connect a provider')}>
          <div className="px-4 md:px-5 py-4 space-y-4">
            <label className="block">
              <span className="text-[14.5px] text-t-subtle">{t('Provider')}</span>
              <div className="relative mt-1.5">
                <select
                  value={selProvider}
                  onChange={e => setSelProvider(e.target.value)}
                  className={cn(fieldCls, 'appearance-none cursor-pointer pr-9')}
                >
                  <option value="">{t('Select a provider')}</option>
                  {providers.map(p => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
                <ChevronDown size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-t-subtle pointer-events-none" />
              </div>
              {selProvider && providers.find(p => p.id === selProvider)?.description && (
                <span className="block text-[14px] text-t-subtle mt-1.5">
                  {providers.find(p => p.id === selProvider)?.description}
                </span>
              )}
            </label>

            <label className="block">
              <span className="text-[14.5px] text-t-subtle">{t('API key')}</span>
              <input
                type="password"
                value={apiKey}
                onChange={e => setApiKey(e.target.value)}
                placeholder={t('Paste the key from your ELD account')}
                className={cn(fieldCls, 'mt-1.5')}
              />
            </label>

            <div className="flex items-center justify-between gap-3 pt-1">
              <div className="min-w-0 text-[14.5px]">
                {connectErr && <StatusDot color={tone.error} label={connectErr} />}
                {connectOk && <StatusDot color={tone.success} label={t('Connected')} />}
              </div>
              <button
                onClick={handleConnect}
                disabled={connecting || !selProvider || !apiKey}
                className={btn.primary}
              >
                {connecting ? t('Connecting…') : t('Connect')}
              </button>
            </div>
          </div>
        </ListCard>
      </div>

      {/* Hours of service */}
      <Toolbar
        className="mt-8 mb-3"
        chips={{ items: dutyChips, value: duty, onChange: k => setDuty(k as DutyKey), label: t('Filter by duty status') }}
        search={{ value: search, onChange: setSearch, placeholder: t('Search drivers') }}
        filters={[
          { key: 'provider', label: t('Provider'), value: providerF, onChange: setProviderF, options: providerOpts },
          { key: 'hours', label: t('Hours left'), value: hoursF, onChange: setHoursF, options: [
            { value: '', label: t('Any hours left') },
            { value: 'low', label: t('Under an hour of driving') },
            { value: 'none', label: t('No hours reading') },
          ] },
        ]}
        sort={{ value: sort, onChange: v => setSort(v as SortKey), options: [
          { value: 'smart', label: t('Reporting first, least driving left') },
          { value: 'drive', label: t('Least driving left') },
          { value: 'name', label: t('Name, A to Z') },
          { value: 'updated', label: t('Recently updated') },
        ] }}
        onClear={clearAll}
        shown={filtered.length}
        total={rows.length}
      />

      <ListCard ariaLabel={t('Hours of service')}>
        {loading ? <SkeletonRows n={4} /> : filtered.length === 0 ? (
          rows.length === 0
            ? <EmptyState icon={Clock} title={t('No hours to show')} body={t('Driver hours appear here once an ELD provider is connected and synced.')} />
            : <EmptyState icon={Search} title={t('Nothing matches')} body={t('Try another status or clear the search.')} onClear={clearAll} />
        ) : (
          <>
            <div className={cn('hidden md:grid gap-4 px-5 py-3 border-b border-border', COLS)}>
              {['Driver', 'Duty status', 'Drive left', 'Shift left', 'Cycle left', 'Updated'].map(h => (
                <p key={h} className="eyebrow">{t(h) /* i18n-ok: column headers are in the dictionary */}</p>
              ))}
            </div>
            <div>
              {listRows.map(x => x.kind === 'group'
                ? <GroupHeader
                    key={x.connected ? 'g-on' : 'g-off'}
                    label={x.connected ? t('Reporting from the ELD') : t('No ELD hours')}
                    count={x.n}
                    color={x.connected ? tone.success : tone.muted}
                  />
                : <HosListRow key={x.r.key} r={x.r} />)}
            </div>
          </>
        )}

        <div className="px-4 md:px-5 py-3 border-t border-border flex flex-wrap items-center justify-between gap-3 text-[14px] text-t-subtle">
          <p>
            {filtered.length === rows.length
              ? (rows.length === 1 ? t('1 driver') : t('{n} drivers', { n: rows.length }))
              : t('{shown} of {n} drivers', { shown: filtered.length, n: rows.length })}
          </p>
          {lowDriveAll > 0 && <p>{t('{n} under an hour of driving', { n: lowDriveAll })}</p>}
        </div>
      </ListCard>
    </div>
  )
}

const COLS = 'grid-cols-[minmax(0,1.6fr)_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.8fr)]'

function HosListRow({ r }: { r: HosRow }) {
  const cfg = r.duty ? (DUTY_STATUS_CONFIG[r.duty] ?? { label: r.duty.replace(/_/g, ' '), color: tone.muted }) : null
  const dutyDot = cfg
    ? <StatusDot color={cfg.color} label={t(cfg.label) /* i18n-ok: duty labels are in common.json / tools.json */} />
    : <StatusDot color={tone.muted} label={reasonText(r.reason)} />
  const driveWarn = r.drive !== null && r.drive < 3600 ? tone.error : undefined
  const shiftWarn = r.shift !== null && r.shift < 3600 ? tone.warning : undefined
  const hasClocks = r.drive !== null || r.shift !== null || r.cycle !== null

  return (
    <div className="border-t border-border first:border-t-0">
      {/* Phone: name and last update on top, duty and the clocks under it */}
      <div className="md:hidden px-4 py-3">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-[15.5px] font-medium text-t-primary min-w-0 truncate">{r.name}</span>
          <span className="text-[13px] text-t-subtle shrink-0">{relTime(r.updated)}</span>
        </div>
        <div className="mt-1">{dutyDot}</div>
        {hasClocks && (
          <div className="grid grid-cols-3 gap-3 mt-2.5">
            {[
              { label: t('Drive left'), s: r.drive, limit: DRIVE_LIMIT_S, warn: driveWarn },
              { label: t('Shift left'), s: r.shift, limit: SHIFT_LIMIT_S, warn: shiftWarn },
              { label: t('Cycle left'), s: r.cycle, limit: CYCLE_LIMIT_S, warn: undefined },
            ].map(c => (
              <div key={c.label} className="min-w-0">
                <p className="eyebrow mb-1 truncate">{c.label}</p>
                <Remaining seconds={c.s} limit={c.limit} warnColor={c.warn} />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Desktop */}
      <div className={cn('hidden md:grid gap-4 px-5 min-h-[60px] py-2.5 items-center hover:bg-raised/50 transition-colors', COLS)}>
        <div className="min-w-0">
          <p className="text-[15.5px] font-medium text-t-primary truncate">{r.name}</p>
          {r.provider && <p className="text-[13px] text-t-subtle truncate mt-0.5">{r.provider}</p>}
        </div>
        <div className="min-w-0">{dutyDot}</div>
        <Remaining seconds={r.drive} limit={DRIVE_LIMIT_S} warnColor={driveWarn} />
        <Remaining seconds={r.shift} limit={SHIFT_LIMIT_S} warnColor={shiftWarn} />
        <Remaining seconds={r.cycle} limit={CYCLE_LIMIT_S} />
        <span className="text-[14.5px] text-t-subtle truncate">{relTime(r.updated)}</span>
      </div>
    </div>
  )
}
