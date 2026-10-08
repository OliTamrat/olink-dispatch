'use client'

import { tone } from '@/lib/palette'
import { useEffect, useState } from 'react'
import { Wifi, Activity, Clock, Truck, RefreshCw, ChevronDown, Shield, AlertTriangle } from 'lucide-react'
import { api, type EldStatus, type EldProvider, type HosClock } from '@/lib/api'
import { cn } from '@/lib/utils'

const DUTY_STATUS_CONFIG: Record<string, { label: string; color: string }> = {
  driving:    { label: 'Driving',    color: tone.success },
  on_duty:    { label: 'On Duty',    color: tone.info },
  sleeper:    { label: 'Sleeper',    color: tone.accent },
  off_duty:   { label: 'Off Duty',   color: tone.muted },
  yard_move:  { label: 'Yard Move',  color: tone.warning },
  personal:   { label: 'Personal',   color: tone.accent },
}

function fmtSeconds(s: number): string {
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return `${h}h ${m}m`
}

function relTime(iso: string | null): string {
  if (!iso) return 'Never'
  const diff = Date.now() - new Date(iso).getTime()
  if (Number.isNaN(diff)) return '—'
  const m = Math.floor(diff / 60000)
  if (m < 1) return 'Just now'
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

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
      setConnectErr(e instanceof Error ? e.message : 'Connection failed')
    }
    setConnecting(false)
  }

  const healthColor = status?.health === 'healthy' ? tone.success
    : status?.health === 'degraded' ? tone.warning
    : status?.health === 'disconnected' ? tone.error
    : tone.muted

  return (
    <div className="h-[calc(100vh-48px)] overflow-y-auto">
      <div className="p-6 space-y-5 max-w-screen-xl">

        {/* Page header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-display text-[30px] leading-[1.1] text-t-primary">ELD Integration</h1>
            <p className="text-[13px] text-t-subtle mt-0.5">Electronic Logging Device connection and HOS monitoring</p>
          </div>
          <button
            onClick={handleSync}
            disabled={syncing || !status?.connected}
            className={cn(
              'flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors',
              status?.connected
                ? 'bg-cyan/10 text-cyan hover:bg-cyan/20'
                : 'bg-raised text-t-subtle cursor-not-allowed'
            )}
          >
            <RefreshCw size={14} className={cn(syncing && 'animate-spin')} />
            {syncing ? 'Syncing...' : 'Sync Now'}
          </button>
        </div>

        {/* Connection Status + Connect Form */}
        <div className="grid grid-cols-2 gap-4">

          {/* Connection Status Card */}
          <div className="bg-card border border-border rounded-lg p-5">
            <div className="flex items-center gap-2 mb-4">
              <Wifi size={15} className="text-t-subtle" />
              <h2 className="text-[13px] font-semibold text-t-primary">Connection Status</h2>
            </div>

            {loading ? (
              <div className="space-y-3">
                {[1,2,3].map(i => (
                  <div key={i} className="h-4 bg-raised rounded animate-pulse" />
                ))}
              </div>
            ) : status?.connected ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] text-t-subtle">Provider</span>
                  <span className="text-[13px] font-semibold text-t-primary">{status.provider ?? '—'}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[12px] text-t-subtle">Health</span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full" style={{ background: healthColor }} />
                    <span className="text-[13px] font-semibold capitalize" style={{ color: healthColor }}>
                      {status.health ?? 'Unknown'}
                    </span>
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[12px] text-t-subtle">Last Sync</span>
                  <span className="text-[13px] font-mono text-t-muted">{relTime(status.last_sync)}</span>
                </div>
                {status.features.length > 0 && (
                  <div>
                    <span className="text-[12px] text-t-subtle block mb-1.5">Features</span>
                    <div className="flex flex-wrap gap-1.5">
                      {status.features.map(f => (
                        <span key={f} className="text-[10px] font-medium bg-cyan/10 text-cyan px-2 py-0.5 rounded-full">
                          {f}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3 py-6">
                <div className="w-12 h-12 rounded-full bg-raised flex items-center justify-center">
                  <AlertTriangle size={20} className="text-t-subtle" />
                </div>
                <p className="text-[13px] text-t-subtle text-center">No ELD provider connected</p>
                <p className="text-[11px] text-t-muted text-center max-w-[240px]">
                  Connect your ELD to monitor HOS compliance and track driver hours in real time.
                </p>
              </div>
            )}
          </div>

          {/* Connect ELD Form */}
          <div className="bg-card border border-border rounded-lg p-5">
            <div className="flex items-center gap-2 mb-4">
              <Shield size={15} className="text-t-subtle" />
              <h2 className="text-[13px] font-semibold text-t-primary">Connect ELD</h2>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-[11px] font-bold uppercase tracking-widest text-t-subtle block mb-1.5">
                  Provider
                </label>
                <div className="relative">
                  <select
                    value={selProvider}
                    onChange={e => setSelProvider(e.target.value)}
                    className="w-full bg-raised border border-border rounded-lg px-3 py-2 text-[13px] text-t-primary appearance-none cursor-pointer focus:outline-none focus:border-cyan/50"
                  >
                    <option value="">Select provider...</option>
                    {providers.map(p => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                  <ChevronDown size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-t-subtle pointer-events-none" />
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold uppercase tracking-widest text-t-subtle block mb-1.5">
                  API Key
                </label>
                <input
                  type="password"
                  value={apiKey}
                  onChange={e => setApiKey(e.target.value)}
                  placeholder="Enter your ELD API key"
                  className="w-full bg-raised border border-border rounded-lg px-3 py-2 text-[13px] text-t-primary placeholder:text-t-subtle/50 focus:outline-none focus:border-cyan/50"
                />
              </div>

              {connectErr && (
                <p className="text-[11px] text-critical">{connectErr}</p>
              )}
              {connectOk && (
                <p className="text-[11px] text-available">Connected successfully</p>
              )}

              <button
                onClick={handleConnect}
                disabled={connecting || !selProvider || !apiKey}
                className={cn(
                  'w-full py-2 rounded-lg text-sm font-medium transition-colors',
                  selProvider && apiKey
                    ? 'bg-cyan text-accent-ink hover:bg-cyan/90'
                    : 'bg-raised text-t-subtle cursor-not-allowed'
                )}
              >
                {connecting ? 'Connecting...' : 'Connect'}
              </button>
            </div>
          </div>
        </div>

        {/* HOS Clocks Table */}
        <div className="bg-card border border-border rounded-lg">
          <div className="flex items-center gap-2 px-5 py-4 border-b border-border">
            <Clock size={15} className="text-t-subtle" />
            <h2 className="text-[13px] font-semibold text-t-primary">Hours of Service</h2>
            <span className="ml-auto text-[11px] text-t-subtle font-mono">{hos.length} driver{hos.length !== 1 ? 's' : ''}</span>
          </div>

          {loading ? (
            <div className="p-5 space-y-3">
              {[1,2,3].map(i => (
                <div key={i} className="h-10 bg-raised rounded animate-pulse" />
              ))}
            </div>
          ) : hos.length === 0 ? (
            <div className="p-8 text-center">
              <Truck size={24} className="mx-auto text-t-subtle mb-2" />
              <p className="text-[13px] text-t-subtle">No HOS data available</p>
              <p className="text-[11px] text-t-muted mt-1">Connect an ELD provider to see driver hours</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-border">
                    <th className="text-left text-[10px] font-bold uppercase tracking-widest text-t-subtle px-5 py-3">Driver</th>
                    <th className="text-left text-[10px] font-bold uppercase tracking-widest text-t-subtle px-5 py-3">Duty Status</th>
                    <th className="text-left text-[10px] font-bold uppercase tracking-widest text-t-subtle px-5 py-3">Drive Remaining</th>
                    <th className="text-left text-[10px] font-bold uppercase tracking-widest text-t-subtle px-5 py-3">Shift Remaining</th>
                    <th className="text-left text-[10px] font-bold uppercase tracking-widest text-t-subtle px-5 py-3">Cycle Remaining</th>
                    <th className="text-left text-[10px] font-bold uppercase tracking-widest text-t-subtle px-5 py-3">Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {hos.map(h => {
                    const cfg = DUTY_STATUS_CONFIG[h.duty_status] ?? { label: h.duty_status, color: tone.muted }
                    const driveWarning = h.drive_remaining_seconds < 3600
                    const shiftWarning = h.shift_remaining_seconds < 3600
                    return (
                      <tr key={h.driver_id} className="border-b border-border/40 hover:bg-raised/50 transition-colors">
                        <td className="px-5 py-3">
                          <span className="text-[13px] font-medium text-t-primary">{h.driver_name}</span>
                        </td>
                        <td className="px-5 py-3">
                          <span className="flex items-center gap-2">
                            <span className="w-2 h-2 rounded-full shrink-0" style={{ background: cfg.color }} />
                            <span className="text-[12px] font-semibold" style={{ color: cfg.color }}>{cfg.label}</span>
                          </span>
                        </td>
                        <td className="px-5 py-3">
                          <span className={cn(
                            'text-[13px] font-mono',
                            driveWarning ? 'text-critical font-bold' : 'text-t-muted'
                          )}>
                            {fmtSeconds(h.drive_remaining_seconds)}
                          </span>
                          {driveWarning && <Activity size={10} className="inline ml-1 text-critical" />}
                        </td>
                        <td className="px-5 py-3">
                          <span className={cn(
                            'text-[13px] font-mono',
                            shiftWarning ? 'text-warning font-bold' : 'text-t-muted'
                          )}>
                            {fmtSeconds(h.shift_remaining_seconds)}
                          </span>
                        </td>
                        <td className="px-5 py-3">
                          <span className="text-[13px] font-mono text-t-muted">
                            {fmtSeconds(h.cycle_remaining_seconds)}
                          </span>
                        </td>
                        <td className="px-5 py-3">
                          <span className="text-[12px] text-t-subtle">{relTime(h.last_updated)}</span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

      </div>
    </div>
  )
}
