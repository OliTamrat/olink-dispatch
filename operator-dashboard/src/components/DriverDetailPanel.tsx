'use client'

import { Phone, Mail, MapPin, Signal, Clock, Truck, ShieldCheck, Radio, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { type ApiDriver, type ApiTruck } from '@/lib/api'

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
  empty:       { label: 'Available',   color: '#10B981' },
  loaded:      { label: 'In Transit',  color: '#3B82F6' },
  at_pickup:   { label: 'At Pickup',   color: '#F59E0B' },
  at_delivery: { label: 'At Delivery', color: '#06B6D4' },
  idle:        { label: 'Idle',        color: '#71717a' },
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
  const init = d.full_name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()
  return {
    id: d.id, init, name: d.full_name, loadStatus, color,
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
  if (!iso) return 'No ping yet'
  const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (diff < 1)  return 'Just now'
  if (diff < 60) return `${diff}m ago`
  return `${Math.floor(diff / 60)}h ago`
}

function fmtLoadStatus(s: string | null) {
  const map: Record<string, string> = {
    empty: 'Empty (no freight)', loaded: 'Loaded (in transit)',
    at_pickup: 'At Pickup', at_delivery: 'At Delivery',
  }
  return s ? (map[s] ?? s) : '—'
}

function fmtTrailerType(t: string | null) {
  const map: Record<string, string> = {
    dry_van: 'Dry Van', reefer: 'Reefer', flatbed: 'Flatbed',
    step_deck: 'Step Deck', other: 'Other',
  }
  return t ? (map[t] ?? t) : null
}

function fmtCdlExpiry(iso: string | null): { text: string; warn: boolean } {
  if (!iso) return { text: '—', warn: false }
  const exp = new Date(iso)
  const daysLeft = Math.floor((exp.getTime() - Date.now()) / 86400000)
  const text = exp.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  return { text: daysLeft < 90 ? `${text} (${daysLeft}d left)` : text, warn: daysLeft < 90 }
}

// ── Sub-components ────────────────────────────────────────────────────────────

function SectionLabel({ icon: Icon, label }: { icon: React.ElementType; label: string }) {
  return (
    <div className="flex items-center gap-2 mb-2">
      <Icon size={11} className="text-t-subtle" />
      <span className="text-[10px] font-bold uppercase tracking-widest text-t-subtle">{label}</span>
    </div>
  )
}

function InfoRow({ label, value, mono = false, warn = false }: {
  label: string; value: string | null | undefined; mono?: boolean; warn?: boolean
}) {
  return (
    <div className="flex items-center justify-between py-2 border-b border-border/40 last:border-0">
      <span className="text-[11px] text-t-subtle shrink-0 w-28">{label}</span>
      <span className={cn(
        'text-[12px] text-right truncate max-w-[180px]',
        mono ? 'font-mono' : '',
        warn ? 'text-amber-400' : 'text-t-primary',
        !value && 'text-t-subtle italic'
      )}>
        {value || '—'}
      </span>
    </div>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

export function DriverDetailPanel({ driver }: { driver: MapDriver }) {
  const m = STATUS_META[driver.loadStatus]
  const hasLocation = driver.lat != null && driver.lng != null
  const cdlExp = fmtCdlExpiry(driver.cdlExpiry)
  const t = driver.truck

  return (
    <div>
      {/* ── Hero header ── */}
      <div className="px-6 py-5 border-b border-border"
        style={{ background: `linear-gradient(135deg, ${driver.color}08 0%, transparent 60%)` }}>
        <div className="flex items-center gap-4">
          <div className="relative shrink-0">
            <div className="w-14 h-14 rounded-full flex items-center justify-center text-[17px] font-bold border-2"
              style={{ borderColor: driver.color, color: driver.color, background: '#09090b' }}>
              {driver.init}
            </div>
            <span className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-bg"
              style={{ background: driver.color }} />
          </div>
          <div className="min-w-0">
            <p className="text-[16px] font-bold text-t-primary leading-tight">{driver.name}</p>
            <span className="inline-flex items-center gap-1.5 mt-1 text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full border"
              style={{ color: m.color, borderColor: `${m.color}40`, background: `${m.color}12` }}>
              <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: m.color }} />
              {m.label}
            </span>
          </div>
        </div>

        {/* Quick actions */}
        <div className="flex gap-2 mt-4">
          <a href={`tel:${driver.phone}`}
            className="flex-1 flex items-center justify-center gap-1.5 py-2 bg-cyan text-black font-bold rounded text-[12px] hover:opacity-90 transition-opacity">
            <Phone size={12} /> Call
          </a>
          <a href={`sms:${driver.phone}`}
            className="flex-1 flex items-center justify-center gap-1.5 py-2 border border-border text-t-muted hover:text-t-primary hover:bg-raised rounded text-[12px] transition-colors">
            <Mail size={12} /> SMS
          </a>
          <button className="flex-1 flex items-center justify-center gap-1.5 py-2 border border-border text-t-muted hover:text-t-primary hover:bg-raised rounded text-[12px] transition-colors">
            <ChevronRight size={12} /> Assign Load
          </button>
        </div>
      </div>

      <div className="px-6 py-5 space-y-5">

        {/* ── Location & Status ── */}
        <div>
          <SectionLabel icon={MapPin} label="Location & Status" />
          <div className="bg-raised border border-border rounded-lg px-4">
            {hasLocation ? (
              <InfoRow label="Coordinates" value={`${driver.lat!.toFixed(5)}, ${driver.lng!.toFixed(5)}`} mono />
            ) : (
              <div className="py-3 text-[12px] text-t-subtle italic">No location yet — driver can SMS their position</div>
            )}
            <InfoRow label="Load Status" value={fmtLoadStatus(driver.rawLoadStatus)} />
            <InfoRow label="Last Ping"   value={fmtPing(driver.lastPing)} />
          </div>
          <div className="mt-2 flex items-start gap-2 bg-surface/60 border border-border/50 rounded px-3 py-2">
            <Signal size={11} className="text-t-subtle shrink-0 mt-0.5" />
            <p className="text-[10px] text-t-subtle leading-relaxed">
              Text location to <span className="font-mono text-t-muted">+1 (878) 867-8086</span> — updates map in real time.
            </p>
          </div>
        </div>

        {/* ── Truck & Trailer ── */}
        <div>
          <SectionLabel icon={Truck} label="Truck & Trailer" />
          {t ? (
            <div className="bg-raised border border-border rounded-lg px-4">
              <InfoRow label="Unit #"       value={t.unit_number} mono />
              <InfoRow label="Vehicle"      value={[t.year, t.make, t.model].filter(Boolean).join(' ') || null} />
              <InfoRow label="License Plate" value={t.plate ? `${t.plate}${t.plate_state ? ` · ${t.plate_state}` : ''}` : null} mono />
              <InfoRow label="VIN"          value={t.vin} mono />
              <InfoRow label="Trailer Type" value={fmtTrailerType(t.trailer_type)} />
              <InfoRow label="Trailer Tag"  value={t.trailer_tag} mono />
              <InfoRow label="GVWR"         value={t.gross_weight_lbs ? `${t.gross_weight_lbs.toLocaleString()} lbs` : null} />
              <InfoRow label="ELD"          value={t.eld_provider?.toUpperCase() ?? null} />
            </div>
          ) : (
            <div className="bg-raised border border-border rounded-lg px-4 py-3 text-[12px] text-t-subtle italic">
              No truck assigned
            </div>
          )}
        </div>

        {/* ── Credentials ── */}
        <div>
          <SectionLabel icon={ShieldCheck} label="Credentials" />
          <div className="bg-raised border border-border rounded-lg px-4">
            <InfoRow label="CDL #"
              value={driver.cdlNumber ? `${driver.cdlNumber}${driver.cdlState ? ` · ${driver.cdlState}` : ''}` : null}
              mono />
            <InfoRow label="CDL Expiry"   value={cdlExp.text} warn={cdlExp.warn} />
            <InfoRow label="ELD Provider" value={driver.eldProvider?.toUpperCase() ?? null} />
            <InfoRow label="Language"
              value={driver.preferredLanguage === 'es' ? 'Spanish' : driver.preferredLanguage === 'en' ? 'English' : null} />
          </div>
        </div>

        {/* ── Contact ── */}
        <div>
          <SectionLabel icon={Radio} label="Contact" />
          <div className="bg-raised border border-border rounded-lg px-4">
            <InfoRow label="Phone" value={driver.phone || null} mono />
            <InfoRow label="Email" value={driver.email || null} />
          </div>
        </div>

      </div>
    </div>
  )
}
