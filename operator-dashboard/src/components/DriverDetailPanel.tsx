'use client'

import { tone } from '@/lib/palette'
import { useEffect, useState } from 'react'
import Modal from '@/components/Modal'
import { Phone, MessageSquare, Check, Copy, Package } from 'lucide-react'
import { cn } from '@/lib/utils'
import { api, type ApiDriver, type ApiTruck, type ApiLoad } from '@/lib/api'
import { Panel, StatusDot, Avatar, btn } from '@/components/ui'
import { t, dateLocale } from '@/lib/i18n'

// ── Types ────────────────────────────────────────────────────────────────────

export type LoadStatus = 'empty' | 'loaded' | 'at_pickup' | 'at_delivery' | 'idle'

export interface MapDriver {
  id: string; init: string; name: string
  loadStatus: LoadStatus; color: string
  phone: string; email: string; eta: string | null
  lat: number | null; lng: number | null
  rawLoadStatus: string | null; lastPing: string | null
  eldProvider: string | null
  preferredLanguage: string | null
  cdlNumber: string | null; cdlState: string | null; cdlExpiry: string | null
  truck: ApiTruck | null
}

export const STATUS_META: Record<LoadStatus, { label: string; color: string }> = {
  empty:       { label: 'Available',   color: tone.success },
  loaded:      { label: 'In transit',  color: tone.info },
  at_pickup:   { label: 'At pickup',   color: tone.warning },
  at_delivery: { label: 'At delivery', color: tone.warning },
  idle:        { label: 'Idle',        color: tone.muted },
}

/** Strip non-letters, take first letter of each word, max 2 */
export function mkInitials(name: string): string {
  return name
    .split(' ')
    .map(w => w.replace(/[^a-zA-Z]/g, ''))
    .filter(w => w.length > 0)
    .map(w => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
}

export function toLoadStatus(d: ApiDriver): LoadStatus {
  if (d.load_status === 'at_pickup')   return 'at_pickup'
  if (d.load_status === 'at_delivery') return 'at_delivery'
  if (d.load_status === 'loaded')      return 'loaded'
  if (d.load_status === 'empty')       return 'empty'
  if (d.status === 'on_load')          return 'loaded'
  if (d.status === 'available')        return 'empty'
  return 'idle'
}

export function apiToMapDriver(d: ApiDriver, truck: ApiTruck | null = null): MapDriver {
  const loadStatus = toLoadStatus(d)
  const color = STATUS_META[loadStatus].color
  return {
    id: d.id, init: mkInitials(d.full_name), name: d.full_name, loadStatus, color,
    phone: d.phone, email: d.email ?? '',
    lat: d.lat, lng: d.lng,
    rawLoadStatus: d.load_status, lastPing: d.last_ping,
    eta: null,
    eldProvider: d.eld_provider,
    preferredLanguage: d.preferred_language,
    cdlNumber: d.cdl_number, cdlState: d.cdl_state, cdlExpiry: d.cdl_expiry,
    truck,
  }
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function fmtPing(iso: string | null) {
  if (!iso) return t('No ping yet')
  const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (diff < 1)  return t('Just now')
  if (diff < 60) return t('{n}m ago', { n: diff })
  return t('{n}h ago', { n: Math.floor(diff / 60) })
}

function fmtPhone(raw: string): string {
  const d = raw.replace(/\D/g, '')
  if (d.length === 11 && d[0] === '1') return `+1 (${d.slice(1,4)}) ${d.slice(4,7)}-${d.slice(7)}`
  if (d.length === 10) return `(${d.slice(0,3)}) ${d.slice(3,6)}-${d.slice(6)}`
  return raw
}

function fmtLoadStatus(s: string | null) {
  const map: Record<string, string> = {
    empty: t('Empty, no freight'), loaded: t('Loaded, in transit'),
    at_pickup: t('At pickup'), at_delivery: t('At delivery'),
  }
  return s ? (map[s] ?? s) : '—'
}

function fmtTrailerType(kind: string | null) {
  const map: Record<string, string> = {
    dry_van: t('Dry van'), reefer: t('Reefer'), flatbed: t('Flatbed'),
    step_deck: t('Step deck'), other: t('Other'),
  }
  return kind ? (map[kind] ?? kind) : null
}

function fmtCdlExpiry(iso: string | null): { text: string; warn: boolean; daysLeft: number | null } {
  if (!iso) return { text: '—', warn: false, daysLeft: null }
  const exp = new Date(iso)
  const daysLeft = Math.floor((exp.getTime() - Date.now()) / 86400000)
  const text = exp.toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric', year: 'numeric' })
  return { text, warn: daysLeft < 90, daysLeft }
}

// ── Sub-components ────────────────────────────────────────────────────────────

function Eyebrow({ children }: { children: React.ReactNode }) {
  return <p className="eyebrow mb-2 px-1">{children}</p>
}

function InfoRow({ label, value, mono = false, children }: {
  label: string; value?: string | null; mono?: boolean; children?: React.ReactNode
}) {
  const content = children ?? value
  return (
    <div className="flex items-baseline justify-between gap-4 px-4 py-3">
      <span className="text-[14.5px] text-t-subtle shrink-0">{label}</span>
      <span className={cn(
        'text-[15px] text-right min-w-0 truncate',
        content ? 'text-t-primary' : 'text-t-subtle',
        mono && content ? 'font-mono text-[14px]' : '',
      )}>
        {content || '—'}
      </span>
    </div>
  )
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  function copy() {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    })
  }
  return (
    <button type="button" onClick={copy} aria-label={t('Copy phone number')}
      className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md text-[13.5px] font-medium border border-border text-t-muted hover:text-t-primary hover:bg-raised transition-colors">
      {copied ? <Check size={12} className="text-success" /> : <Copy size={12} />}
      {copied ? t('Copied') : t('Copy')}
    </button>
  )
}

// ── Assign Load Modal ─────────────────────────────────────────────────────────

function AssignLoadModal({ driverId, driverName, onClose, onAssigned }: {
  driverId: string; driverName: string; onClose: () => void; onAssigned: () => void
}) {
  const [loads, setLoads] = useState<ApiLoad[] | null>(null)
  const [assigning, setAssigning] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api.loads().then(all => {
      setLoads(all.filter(l =>
        ['offered', 'booked', 'dispatched'].includes(l.status) && !l.driver_id
      ))
    }).catch(() => setLoads([]))
  }, [])

  async function assign(loadId: string) {
    setAssigning(loadId)
    setError(null)
    try {
      await api.assignLoad(loadId, driverId)
      setDone(loadId)
      setTimeout(() => { onAssigned(); onClose() }, 1200)
    } catch (e) {
      setError(e instanceof Error ? e.message : t('Failed to assign load'))
    } finally {
      setAssigning(null)
    }
  }

  return (
    <Modal open onClose={onClose} title={t('Assign a load')} subtitle={t('to {name}', { name: driverName })} width="w-[440px] max-w-[440px]">
      <>
        {error && (
          <div className="mx-5 mt-4 px-3 py-2 bg-danger/10 border border-danger/30 rounded-lg text-[14.5px] text-danger">
            {error}
          </div>
        )}
        <div className="p-4">
          {loads === null && (
            <div className="rounded-xl border border-border overflow-hidden divide-y divide-border">
              {[1, 2, 3].map(i => (
                <div key={i} className="px-4 py-3.5 space-y-2">
                  <div className="h-3 w-24 rounded skeleton" />
                  <div className="h-2.5 w-48 rounded skeleton" />
                </div>
              ))}
            </div>
          )}
          {loads?.length === 0 && (
            <div className="text-center py-8">
              <Package size={22} className="mx-auto mb-3 text-t-subtle opacity-50" />
              <p className="font-display text-[22px] text-t-primary">{t('No loads to assign')}</p>
              <p className="text-[14.5px] text-t-subtle mt-1">{t('Offered, booked and dispatched loads without a driver show up here.')}</p>
            </div>
          )}
          {loads && loads.length > 0 && (
            <Panel>
              {loads.map(l => (
                <button key={l.id} type="button" onClick={() => assign(l.id)} disabled={!!assigning || !!done}
                  className={cn(
                    'w-full text-left px-4 py-3 transition-colors disabled:cursor-default',
                    done === l.id ? 'bg-success/[0.07]' : 'hover:bg-raised/70',
                  )}>
                  <div className="flex items-center justify-between gap-3">
                    <p className="font-mono text-[14.5px] font-medium text-t-primary">{l.load_number ?? l.id.slice(0, 8)}</p>
                    {l.rate ? <p className="text-[15.5px] font-medium tabular-nums text-t-primary">${l.rate.toLocaleString()}</p> : null}
                  </div>
                  <div className="flex items-center justify-between gap-3 mt-0.5">
                    <p className="text-[14px] text-t-subtle truncate">
                      {l.pickup_location ?? '?'} → {l.delivery_location ?? '?'}
                    </p>
                    <span className="shrink-0">
                      {done === l.id
                        ? <StatusDot color={tone.success} label={t('Assigned')} />
                        : assigning === l.id
                          ? <span className="text-[14px] text-t-subtle">{t('Saving…')}</span>
                          : <StatusDot status={l.status} />}
                    </span>
                  </div>
                </button>
              ))}
            </Panel>
          )}
        </div>
      </>
    </Modal>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

export function DriverDetailPanel({ driver, onRefresh }: { driver: MapDriver; onRefresh?: () => void }) {
  const m = STATUS_META[driver.loadStatus]
  const hasLocation = driver.lat != null && driver.lng != null
  const cdlExp = fmtCdlExpiry(driver.cdlExpiry)
  const truck = driver.truck
  const [textBefore, textAfter] = t('Drivers can text their location to {phone} and the map updates.').split('{phone}')
  const [showAssign, setShowAssign] = useState(false)

  const gpsActive = driver.lastPing
    ? (Date.now() - new Date(driver.lastPing).getTime()) < 15 * 60 * 1000
    : false

  return (
    <div className="flex flex-col min-h-full">
      <div className="px-6 pt-6 pb-4 space-y-6 flex-1">
        {/* ── Avatar header ── */}
        <div className="flex items-center gap-4">
          <div className="relative shrink-0">
            {gpsActive && (
              <span className="absolute inset-0 rounded-full animate-ping opacity-20" style={{ background: m.color }} />
            )}
            <span className="relative block">
              <Avatar initials={driver.init} ring={driver.loadStatus === 'idle' ? undefined : m.color} size={52} />
            </span>
            <span
              className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-bg"
              style={{ background: gpsActive ? tone.success : tone.faint }}
              title={gpsActive ? t('GPS active') : t('No recent GPS')}
            />
          </div>
          <div className="min-w-0">
            <StatusDot color={m.color} label={t(m.label) /* i18n-ok: STATUS_META labels are in common.json */} />
            <p className={cn('text-[14.5px] mt-1', gpsActive ? 'text-t-muted' : 'text-t-subtle')}>
              {driver.lastPing ? t('GPS {ago}', { ago: fmtPing(driver.lastPing).toLowerCase() }) : t('No position on file')}
            </p>
          </div>
        </div>

        {/* ── Phone, copyable ── */}
        <Panel>
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className="text-[13.5px] text-t-subtle">{t('Phone')}</p>
              <p className="text-[16.5px] font-mono text-t-primary mt-0.5 truncate">{fmtPhone(driver.phone)}</p>
            </div>
            <CopyButton text={driver.phone} />
          </div>
        </Panel>

        {/* ── Location & status ── */}
        <div>
          <Eyebrow>{t('Location and status')}</Eyebrow>
          <Panel>
            {hasLocation
              ? <InfoRow label={t('Coordinates')} value={`${driver.lat!.toFixed(5)}, ${driver.lng!.toFixed(5)}`} mono />
              : <InfoRow label={t('Coordinates')}><span className="text-t-subtle">{t('No location yet')}</span></InfoRow>}
            <InfoRow label={t('Load status')} value={fmtLoadStatus(driver.rawLoadStatus)} />
            <InfoRow label={t('Last ping')}>
              <span className={gpsActive ? 'text-success' : 'text-t-primary'}>{fmtPing(driver.lastPing)}</span>
            </InfoRow>
          </Panel>
          <p className="text-[13.5px] text-t-subtle leading-relaxed mt-2 px-1">
            {textBefore}<span className="font-mono text-t-muted">+1 (878) 867-8086</span>{textAfter}
          </p>
        </div>

        {/* ── Truck & trailer ── */}
        <div>
          <Eyebrow>{t('Truck and trailer')}</Eyebrow>
          {truck ? (
            <Panel>
              <InfoRow label={t('Unit')}          value={truck.unit_number} mono />
              <InfoRow label={t('Vehicle')}       value={[truck.year, truck.make, truck.model].filter(Boolean).join(' ') || null} />
              <InfoRow label={t('License plate')} value={truck.plate ? `${truck.plate}${truck.plate_state ? ` · ${truck.plate_state}` : ''}` : null} mono />
              <InfoRow label="VIN"           value={truck.vin} mono />
              <InfoRow label={t('Trailer type')}  value={fmtTrailerType(truck.trailer_type)} />
              <InfoRow label={t('Trailer tag')}   value={truck.trailer_tag} mono />
              <InfoRow label="GVWR"          value={truck.gross_weight_lbs ? `${truck.gross_weight_lbs.toLocaleString()} lbs` : null} />
              <InfoRow label={t('ELD')}           value={truck.eld_provider?.toUpperCase() ?? null} />
            </Panel>
          ) : (
            <Panel>
              <p className="px-4 py-3 text-[14.5px] text-t-subtle">{t('No truck assigned')}</p>
            </Panel>
          )}
        </div>

        {/* ── Credentials ── */}
        <div>
          <Eyebrow>{t('Credentials')}</Eyebrow>
          <Panel>
            <InfoRow label={t('CDL')}
              value={driver.cdlNumber ? `${driver.cdlNumber}${driver.cdlState ? ` · ${driver.cdlState}` : ''}` : null}
              mono />
            <InfoRow label={t('CDL expiry')}>
              {driver.cdlExpiry ? (
                <span className="inline-flex items-center gap-2">
                  {cdlExp.text}
                  {cdlExp.warn && cdlExp.daysLeft !== null && (
                    <StatusDot
                      color={cdlExp.daysLeft < 0 ? tone.error : tone.warning}
                      label={cdlExp.daysLeft < 0 ? t('Expired') : t('{n}d left', { n: cdlExp.daysLeft })}
                    />
                  )}
                </span>
              ) : null}
            </InfoRow>
            <InfoRow label={t('ELD provider')} value={driver.eldProvider?.toUpperCase() ?? null} />
            <InfoRow label={t('Language')}
              value={driver.preferredLanguage === 'es' ? t('Spanish') : driver.preferredLanguage === 'en' ? t('English') : null} />
          </Panel>
        </div>

        {/* ── Contact ── */}
        <div>
          <Eyebrow>{t('Contact')}</Eyebrow>
          <Panel>
            <InfoRow label={t('Phone')} value={fmtPhone(driver.phone)} mono />
            <InfoRow label={t('Email')} value={driver.email || null} />
          </Panel>
        </div>
      </div>

      {/* ── Footer actions ── */}
      <div className="sticky bottom-0 border-t border-border bg-bg/95 backdrop-blur px-6 py-4 flex gap-2">
        <a href={`sms:${driver.phone}`} className={cn(btn.primary, 'flex-1')}>
          <MessageSquare size={15} /> {t('Text driver')}
        </a>
        <a href={`tel:${driver.phone}`} className={btn.secondary} aria-label={t('Call {name}', { name: driver.name })}>
          <Phone size={15} /> {t('Call')}
        </a>
        <button type="button" onClick={() => setShowAssign(true)} className={cn(btn.secondary, 'flex-1')}>
          <Package size={15} /> {t('Assign load')}
        </button>
      </div>

      {showAssign && (
        <AssignLoadModal
          driverId={driver.id}
          driverName={driver.name}
          onClose={() => setShowAssign(false)}
          onAssigned={() => { onRefresh?.(); setShowAssign(false) }}
        />
      )}
    </div>
  )
}
