'use client'

import { tone } from '@/lib/palette'
import { useEffect, useState } from 'react'
import { RefreshCw, ChevronDown } from 'lucide-react'
import { api, type EldStatus, type EldProvider, type HosClock } from '@/lib/api'
import { cn } from '@/lib/utils'
import { PageHeader, SectionLabel, Panel, StatusDot, btn } from '@/components/ui'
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
    <div className="flex items-center justify-between gap-4 px-4 min-h-[52px] py-3">
      <span className="text-[15px] text-t-subtle">{label}</span>
      <span className="text-[15.5px] text-t-primary text-right min-w-0">{children}</span>
    </div>
  )
}

/** Remaining time as a plain number over a hairline meter. */
function Remaining({ seconds, limit, warnColor }: { seconds: number; limit: number; warnColor?: string }) {
  const pct = Math.max(0, Math.min(100, (seconds / limit) * 100))
  const c = warnColor ?? tone.info
  return (
    <div className="w-[120px]">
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

export default function EldPage() {
  const [status, setStatus]       = useState<EldStatus | null>(null)
  const [providers, setProviders] = useState<EldProvider[]>([])
  const [hos, setHos]             = useState<HosClock[]>([])
  const [loading, setLoading]     = useState(true)
  const [syncing, setSyncing]     = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [connectErr, setConnectErr] = useState('')
  const [connectOk, setConnectOk]   = useState(false)

  // Connect form state
  const [selProvider, setSelProvider] = useState('')
  const [apiKey, setApiKey]           = useState('')

  useEffect(() => {
    Promise.all([
      api.eld.status().catch(() => null),
      api.eld.providers().catch(() => []),
      api.eld.hos().catch(() => []),
    ]).then(([s, p, h]) => {
      setStatus(s)
      setProviders(p)
      setHos(h)
      setLoading(false)
    })
  }, [])

  async function handleSync() {
    setSyncing(true)
    try {
      await api.eld.sync()
      const [s, h] = await Promise.all([
        api.eld.status().catch(() => null),
        api.eld.hos().catch(() => []),
      ])
      setStatus(s)
      setHos(h)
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
  const lowDrive = hos.filter(h => h.drive_remaining_seconds < 3600).length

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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-6">
        {/* Connection */}
        <div className="min-w-0">
          <SectionLabel className="mt-0">{t('Connection')}</SectionLabel>
          {loading ? (
            <Panel>
              {[0, 1, 2].map(i => (
                <div key={i} className="flex items-center justify-between px-4 min-h-[52px]">
                  <div className="h-3 w-20 rounded bg-raised animate-pulse" />
                  <div className="h-3 w-28 rounded bg-raised animate-pulse" />
                </div>
              ))}
            </Panel>
          ) : status?.connected ? (
            <Panel>
              <InfoRow label={t('Provider')}>
                <span className="inline-flex items-center gap-3">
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
            </Panel>
          ) : (
            <Panel>
              <InfoRow label={t('Provider')}><StatusDot color={tone.muted} label={t('Not connected')} /></InfoRow>
              <div className="px-5 py-7">
                <p className="font-display text-[24px] text-t-primary">{t('No ELD connected')}</p>
                <p className="text-[15px] text-t-subtle mt-1 leading-relaxed max-w-sm">
                  {t("Connect your ELD to see each driver's remaining hours here. Until then, driver locations come from the driver app.")}
                </p>
              </div>
            </Panel>
          )}
        </div>

        {/* Connect form */}
        <div className="min-w-0">
          <SectionLabel className="mt-7 lg:mt-0">{status?.connected ? t('Change provider') : t('Connect a provider')}</SectionLabel>
          <Panel>
            <div className="px-4 py-4 space-y-4">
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
          </Panel>
        </div>
      </div>

      {/* Hours of service */}
      <SectionLabel>
        {t('Hours of service')} · {hos.length === 1 ? t('1 driver') : t('{n} drivers', { n: hos.length })}
        {lowDrive > 0 && ` · ${t('{n} under an hour of driving', { n: lowDrive })}`}
      </SectionLabel>
      {loading ? (
        <Panel>
          {[0, 1, 2].map(i => (
            <div key={i} className="flex items-center gap-6 px-5 min-h-[52px]">
              <div className="h-3.5 w-32 rounded bg-raised animate-pulse" />
              <div className="h-3 w-20 rounded bg-raised/70 animate-pulse" />
              <div className="h-3 w-24 rounded bg-raised/70 animate-pulse" />
            </div>
          ))}
        </Panel>
      ) : hos.length === 0 ? (
        <Panel>
          <div className="px-6 py-10 text-center">
            <p className="font-display text-[27px] text-t-primary">{t('No hours to show')}</p>
            <p className="text-[15px] text-t-subtle mt-1">{t('Driver hours appear here once an ELD provider is connected and synced.')}</p>
          </div>
        </Panel>
      ) : (
        <div className="rounded-xl border border-border bg-card/70 overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-border">
                {[t('Driver'), t('Duty status'), t('Drive left'), t('Shift left'), t('Cycle left'), t('Updated')].map(h => (
                  <th key={h} className="text-left eyebrow font-normal px-5 py-3">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {hos.map(h => {
                const cfg = DUTY_STATUS_CONFIG[h.duty_status] ?? { label: h.duty_status.replace(/_/g, ' '), color: tone.muted }
                const driveWarning = h.drive_remaining_seconds < 3600
                const shiftWarning = h.shift_remaining_seconds < 3600
                return (
                  <tr key={h.driver_id} className="hover:bg-raised/50 transition-colors">
                    <td className="px-5 h-[60px]">
                      <span className="text-[15.5px] font-medium text-t-primary">{h.driver_name}</span>
                    </td>
                    <td className="px-5"><StatusDot color={cfg.color} label={t(cfg.label) /* i18n-ok: duty labels are in common.json / tools.json */} /></td>
                    <td className="px-5">
                      <Remaining seconds={h.drive_remaining_seconds} limit={DRIVE_LIMIT_S} warnColor={driveWarning ? tone.error : undefined} />
                    </td>
                    <td className="px-5">
                      <Remaining seconds={h.shift_remaining_seconds} limit={SHIFT_LIMIT_S} warnColor={shiftWarning ? tone.warning : undefined} />
                    </td>
                    <td className="px-5">
                      <Remaining seconds={h.cycle_remaining_seconds} limit={CYCLE_LIMIT_S} />
                    </td>
                    <td className="px-5">
                      <span className="text-[14.5px] text-t-subtle">{relTime(h.last_updated)}</span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
