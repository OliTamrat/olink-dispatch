'use client'

import { tone } from '@/lib/palette'
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Search, ChevronRight, FileText, RefreshCw, Upload, X, Download, Trash2, Loader2, Plus, Send, Truck, Pencil, Ban, RotateCcw, ListChecks } from 'lucide-react'
import { ListCard, Toolbar, Chips, GroupHeader, EmptyState, ErrorBanner, SkeletonRows, optionsFrom, dateWindowOptions, inWindow, matches } from '@/components/ListKit'
import { cn, takeParam } from '@/lib/utils'
import { useEscapeLayer, useScrollLock } from '@/lib/scrollLock'
import SlideOut from '@/components/SlideOut'
import { PageHeader, SectionLabel, Panel, StatRow, StatusDot, Avatar, btn } from '@/components/ui'
import { mkInitials } from '@/components/DriverDetailPanel'
import {
  StopsPanel, ChargesPanel, EditLoadModal, StopsModal, StopTimesModal, ChargesModal, StepModal, CancelLoadModal,
  LOAD_EDITORS, DESK_ROLES, CHARGE_ROLES,
} from '@/components/LoadManage'
import { LoadInvoiceSection } from '@/components/Invoices'
import { LoadBrokerPanel } from '@/components/Brokers'
import { api, type ApiLoad, type ApiDriver, type ApiLoadDocument, type LoadCreate, type LoadStop, type StaffRole } from '@/lib/api'
import { t, dateLocale } from '@/lib/i18n'

// Sentence-case status words; the dot colour comes from StatusDot's shared map.
const STATUS_LABEL: Record<string, string> = {
  offered:     'Offered',
  booked:      'Booked',
  dispatched:  'Dispatched',
  at_pickup:   'At pickup',
  picked_up:   'Picked up',
  in_transit:  'In transit',
  at_delivery: 'At delivery',
  delivered:   'Delivered',
  cancelled:   'Cancelled',
}

const EQUIPMENT_TYPES = [
  { value: 'dry_van',    label: 'Dry van' },
  { value: 'reefer',     label: 'Reefer' },
  { value: 'flatbed',    label: 'Flatbed' },
  { value: 'step_deck',  label: 'Step deck' },
  { value: 'power_only', label: 'Power only' },
  { value: 'box_truck',  label: 'Box truck' },
  { value: 'hotshot',    label: 'Hotshot' },
  { value: 'other',      label: 'Other' },
] as const

const EQUIPMENT_LABELS: Record<string, string> = Object.fromEntries(
  EQUIPMENT_TYPES.map(e => [e.value, e.label])
)

function ratePerMile(rate: number | null | undefined, miles: number | null | undefined) {
  if (!rate || !miles || miles <= 0) return null
  return `$${(rate / miles).toFixed(2)}/mi`
}

function fmtDate(iso: string | null) {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function fmtDay(iso: string | null) {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' })
}

function fmtRate(r: number | null) {
  if (!r) return null
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(r)
}

function fmtBytes(b: number | null) {
  if (!b) return ''
  if (b < 1024) return `${b} B`
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`
  return `${(b / 1024 / 1024).toFixed(1)} MB`
}

function LoadStatus({ status }: { status: string }) {
  const label = STATUS_LABEL[status]
  return <StatusDot status={status} label={label ? t(label) : status.replace(/_/g, ' ')} /> // i18n-ok
}

/** Label on the left, value on the right — the detail-pane row. */
function InfoRow({ label, children, mono, muted }: {
  label: string; children: React.ReactNode; mono?: boolean; muted?: boolean
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 px-4 py-3">
      <span className="text-[14.5px] text-t-subtle shrink-0">{label}</span>
      <span className={cn(
        'text-[15px] text-right min-w-0 break-words',
        mono && 'font-mono text-[14px]',
        muted ? 'text-t-subtle' : 'text-t-primary',
      )}>
        {children}
      </span>
    </div>
  )
}

/** Small inline notice inside a dialog or pane. */
function Notice({ kind, children }: { kind: 'ok' | 'error'; children: React.ReactNode }) {
  return (
    <p className={cn(
      'text-[14px] rounded-lg px-3 py-2 border',
      kind === 'ok' ? 'text-success bg-success/10 border-success/25' : 'text-danger bg-danger/10 border-danger/25',
    )}>
      {children}
    </p>
  )
}

/** Escape closes a dialog. Both dialogs below are centred overlays written
 *  before components/Modal existed; they get the same keyboard contract until
 *  they are folded into it. */
function useEscape(onClose: () => void) {
  // Escape closes this dialog only, not the load panel under it.
  useEscapeLayer(true, onClose)
}

/** The right-hand panel every dialog in the dashboard uses (see components/Modal). */
const PANEL = 'panel-edge absolute w-full bg-bg border-l border-border shadow-2xl flex flex-col animate-panel-in'

/** Dialog chrome shared by the documents and create-load overlays. */
function DialogHeader({ eyebrow, title, subtitle, onClose }: {
  eyebrow?: string; title: string; subtitle?: string; onClose: () => void
}) {
  return (
    <div className="flex items-start justify-between gap-4 px-6 pt-6 pb-4 border-b border-border shrink-0">
      <div className="min-w-0">
        {eyebrow && <p className="eyebrow mb-1.5">{eyebrow}</p>}
        <p className="font-display text-[27px] leading-tight text-t-primary">{title}</p>
        {subtitle && <p className="text-[14.5px] text-t-subtle mt-1">{subtitle}</p>}
      </div>
      <button type="button" onClick={onClose} aria-label={t('Close')}
        className="p-1.5 rounded-lg border border-border hover:bg-raised text-t-subtle hover:text-t-primary transition-colors">
        <X size={15} />
      </button>
    </div>
  )
}

const inputCls = 'w-full h-10 bg-card border border-border rounded-lg px-3 text-[15px] text-t-primary placeholder:text-subtle outline-none focus:border-accent transition-colors'
const labelCls = 'block text-[14px] text-t-subtle mb-1.5'

function DocumentsModal(
  { loadId, brokerEmail, loadRef, onClose }:
  { loadId: string; brokerEmail: string | null; loadRef: string; onClose: (count?: number) => void },
) {
  useEscape(() => onClose())
  useScrollLock(true)
  const [docs, setDocs] = useState<ApiLoadDocument[]>([])
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [savedName, setSavedName] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  // Selection + send. A dispatcher used to have to download each file and
  // attach it in their own mail client; the POD is what the invoice is
  // defended with, so that detour sat directly on getting paid.
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [showSend, setShowSend] = useState(false)
  const [sendTo, setSendTo] = useState(brokerEmail ?? '')
  const [sending, setSending] = useState(false)
  const [sentTo, setSentTo] = useState<string | null>(null)

  function toggle(id: string) {
    setSelected(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  async function handleSend() {
    setSending(true)
    setError(null)
    try {
      const res = await api.sendDocuments(loadId, {
        document_ids: Array.from(selected),
        to: sendTo.trim() || undefined,
      })
      setSentTo(res.to)
      setSelected(new Set())
      setShowSend(false)
      setTimeout(() => setSentTo(null), 6000)
    } catch (e) {
      setError(e instanceof Error ? e.message : t('Could not send the documents'))
    } finally {
      setSending(false)
    }
  }

  const fetchDocs = useCallback(() => {
    setLoading(true)
    api.loadDocuments(loadId)
      .then(d => { setDocs(d); setLoading(false) })
      .catch(() => setLoading(false))
  }, [loadId])

  useEffect(() => { fetchDocs() }, [fetchDocs])

  async function handleUpload(file: File) {
    setUploading(true)
    setError(null)
    setSavedName(null)
    try {
      const doc = await api.uploadDocument(loadId, file)
      setDocs(prev => [doc, ...prev])
      setSavedName(doc.file_name)
      setTimeout(() => setSavedName(null), 4000)
    } catch (e) {
      setError(e instanceof Error ? e.message : t('Upload failed'))
    } finally {
      setUploading(false)
    }
  }

  async function handleDelete(docId: string) {
    setDeleting(docId)
    try {
      await api.deleteDocument(loadId, docId)
      setDocs(prev => prev.filter(d => d.id !== docId))
    } catch {
      setError(t('Delete failed'))
    } finally {
      setDeleting(null)
    }
  }

  return (
    <div className="fixed inset-0 z-[10000]">
      <button type="button" aria-label={t('Close dialog')} tabIndex={-1}
        className="absolute inset-0 bg-black/50 backdrop-blur-[2px] cursor-default animate-backdrop-in" onClick={() => onClose(docs.length)} />
      <div role="dialog" aria-modal="true" aria-label={t('Documents')}
        className={PANEL + ' sm:w-[520px]'}>
        <DialogHeader
          eyebrow={t('Load {ref}', { ref: loadRef })}
          title={t('Documents')}
          subtitle={t('Files are saved as soon as they upload.')}
          onClose={() => onClose(docs.length)}
        />

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-3">
          {/* Upload zone */}
          <div
            role="button"
            tabIndex={0}
            className="rounded-xl border border-dashed border-border bg-card/50 px-4 py-5 text-center cursor-pointer hover:border-accent/50 hover:bg-accent/[0.04] transition-colors"
            onClick={() => inputRef.current?.click()}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputRef.current?.click() } }}
            onDragOver={e => e.preventDefault()}
            onDrop={e => {
              e.preventDefault()
              const file = e.dataTransfer.files[0]
              if (file) handleUpload(file)
            }}
          >
            <input
              ref={inputRef}
              type="file"
              className="hidden"
              accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx"
              onChange={e => { const f = e.target.files?.[0]; if (f) handleUpload(f) }}
            />
            {uploading
              ? <div className="flex items-center justify-center gap-2 text-[14.5px] text-t-muted"><Loader2 size={14} className="animate-spin" /> {t('Uploading…')}</div>
              : <div className="flex flex-col items-center gap-1.5">
                  <Upload size={16} className="text-t-subtle" />
                  <p className="text-[15px] text-t-muted">{t('Drop a file here or')} <span className="text-accent">{t('browse')}</span></p>
                  <p className="text-[13.5px] text-t-subtle">{t('PDF, JPG, PNG or DOCX, up to 20 MB')}</p>
                </div>
            }
          </div>

          {savedName && <Notice kind="ok">{t('Saved "{name}"', { name: savedName })}</Notice>}
          {error && <Notice kind="error">{error}</Notice>}
          {sentTo && <Notice kind="ok">{t('Sent to {email}', { email: sentTo })}</Notice>}

          <SectionLabel className="!mt-5">{t('Attached')}</SectionLabel>
          {loading ? (
            <Panel>
              {[1, 2].map(i => (
                <div key={i} className="px-4 py-3.5"><div className="h-4 w-2/3 skeleton rounded" /><div className="h-3 w-1/3 skeleton rounded mt-2" /></div>
              ))}
            </Panel>
          ) : docs.length === 0 ? (
            <Panel>
              <div className="px-5 py-7 text-center">
                <p className="font-display text-[22px] text-t-primary">{t('No documents yet')}</p>
                <p className="text-[14.5px] text-t-subtle mt-1">{t('Rate confirmations, BOLs and PODs for this load go here.')}</p>
              </div>
            </Panel>
          ) : (
            <Panel>
              {docs.map(doc => (
                <div key={doc.id} className="flex items-center gap-3 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={selected.has(doc.id)}
                    onChange={() => toggle(doc.id)}
                    aria-label={t('Select {name} to send', { name: doc.file_name })}
                    className="shrink-0 accent-accent w-4 h-4 cursor-pointer"
                  />
                  <FileText size={15} className="text-t-subtle shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-[15px] text-t-primary truncate">{doc.file_name}</p>
                    <p className="text-[13.5px] text-t-subtle">
                      {[fmtBytes(doc.file_size_bytes), new Date(doc.created_at).toLocaleDateString(dateLocale())].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <a href={doc.url} target="_blank" rel="noreferrer" title={t('Download')}
                    className="p-2 rounded-lg text-t-subtle hover:text-t-primary hover:bg-raised transition-colors">
                    <Download size={14} />
                  </a>
                  <button
                    onClick={() => handleDelete(doc.id)}
                    disabled={deleting === doc.id}
                    title={t('Delete')}
                    className="p-2 rounded-lg text-t-subtle hover:text-danger hover:bg-danger/10 transition-colors disabled:opacity-40"
                  >
                    {deleting === doc.id ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                  </button>
                </div>
              ))}
            </Panel>
          )}

          {showSend && (
            <div className="pt-2 space-y-2">
              <label htmlFor="send-to" className={labelCls}>{t('Send to')}</label>
              <input
                id="send-to"
                type="email"
                value={sendTo}
                onChange={e => setSendTo(e.target.value)}
                placeholder="broker@example.com"
                className={inputCls}
              />
              <p className="text-[14px] text-t-subtle">
                {selected.size === 1
                  ? t('1 file attached to an email about load {ref}.', { ref: loadRef })
                  : t('{n} files attached to an email about load {ref}.', { n: selected.size, ref: loadRef })}
              </p>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-border shrink-0 flex items-center justify-between gap-3">
          <p className="text-[14px] text-t-subtle">
            {selected.size > 0
              ? t('{n} selected', { n: selected.size })
              : docs.length === 1 ? t('1 document attached') : t('{n} documents attached', { n: docs.length })}
          </p>
          <div className="flex items-center gap-2">
            {showSend ? (
              <>
                <button onClick={() => setShowSend(false)} className={btn.secondary}>{t('Cancel')}</button>
                <button
                  onClick={handleSend}
                  disabled={sending || !sendTo.trim() || selected.size === 0}
                  className={btn.primary}
                >
                  {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                  {sending ? t('Sending…') : t('Send')}
                </button>
              </>
            ) : (
              <>
                {selected.size > 0 && (
                  <button onClick={() => setShowSend(true)} className={btn.ghost}>
                    <Send size={14} /> {t('Send to broker')}
                  </button>
                )}
                <button onClick={() => onClose(docs.length)} className={selected.size > 0 ? btn.secondary : btn.primary}>
                  {t('Done')}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

/** Inline driver picker for a load with nobody on it. */
function AssignDriver({ load, onCancel, onAssigned }: {
  load: ApiLoad; onCancel: () => void; onAssigned: (driverName: string | null, status: string) => void
}) {
  const [drivers, setDrivers] = useState<ApiDriver[] | null>(null)
  const [driverId, setDriverId] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const boxRef = useRef<HTMLDivElement>(null)

  useEffect(() => { api.drivers().then(setDrivers).catch(() => setDrivers([])) }, [])
  useEffect(() => { boxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [])

  async function submit() {
    if (!driverId) return
    setSaving(true)
    setError(null)
    try {
      const res = await api.assignLoad(load.id, driverId)
      onAssigned(res.driver_name, res.status)
    } catch (e) {
      setError(e instanceof Error ? e.message : t('Could not assign the driver'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div ref={boxRef}>
      <SectionLabel>{t('Assign a driver')}</SectionLabel>
      <Panel>
        <div className="px-4 py-4 space-y-3">
          <label htmlFor="assign-driver" className={labelCls}>{t('Driver')}</label>
          <select id="assign-driver" className={inputCls} value={driverId} onChange={e => setDriverId(e.target.value)} disabled={drivers === null}>
            <option value="">{drivers === null ? t('Loading drivers…') : t('Choose a driver')}</option>
            {(drivers ?? []).map(d => (
              <option key={d.id} value={d.id}>{d.full_name}{d.status ? ` · ${d.status.replace(/_/g, ' ')}` : ''}</option>
            ))}
          </select>
          {drivers !== null && drivers.length === 0 && (
            <p className="text-[14px] text-t-subtle">{t('No drivers yet. Invite them from Drivers.')}</p>
          )}
          {error && <Notice kind="error">{error}</Notice>}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onCancel} className={btn.secondary}>{t('Cancel')}</button>
            <button type="button" onClick={submit} disabled={!driverId || saving} className={btn.primary}>
              {saving && <Loader2 size={14} className="animate-spin" />}
              {saving ? t('Assigning…') : t('Assign')}
            </button>
          </div>
        </div>
      </Panel>
    </div>
  )
}

/** The list row's fields that a change can touch, passed back so the list stays true. */
function listFields(l: ApiLoad): Partial<ApiLoad> {
  return {
    status: l.status, load_number: l.load_number, broker_name: l.broker_name, broker_email: l.broker_email,
    pickup_location: l.pickup_location, pickup_time: l.pickup_time,
    delivery_location: l.delivery_location, delivery_time: l.delivery_time,
    rate: l.rate, miles: l.miles, weight_lbs: l.weight_lbs, commodity: l.commodity, equipment_type: l.equipment_type,
    temperature_f: l.temperature_f, pickup_number: l.pickup_number, delivery_number: l.delivery_number,
    driver_instructions: l.driver_instructions, special_requirements: l.special_requirements,
    driver_name: l.driver_name,
  }
}

type LoadDialog = 'edit' | 'stops' | 'times' | 'charges' | 'step' | 'cancel' | null

function LoadPanel({ load: listLoad, onChanged }: { load: ApiLoad; onChanged: (patch: Partial<ApiLoad>) => void }) {
  const [showDocs, setShowDocs] = useState(false)
  const [docCount, setDocCount] = useState<number | null>(null)
  const [assigning, setAssigning] = useState(false)
  // The single-load fetch adds stops and charges; the list row has neither.
  const [full, setFull] = useState<ApiLoad | null>(null)
  const [role, setRole] = useState<StaffRole | null>(null)
  const [dialog, setDialog] = useState<LoadDialog>(null)
  const [timesStop, setTimesStop] = useState<LoadStop | null>(null)
  const [reopening, setReopening] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const router = useRouter()

  useEffect(() => {
    setAssigning(false)
    setFull(null)
    setDialog(null)
    setActionError(null)
    api.loadDocuments(listLoad.id).then(d => setDocCount(d.length)).catch(() => {})
    api.load(listLoad.id).then(setFull).catch(() => {})
  }, [listLoad.id])
  useEffect(() => { api.me().then(m => setRole(m.role)).catch(() => {}) }, [])

  const load: ApiLoad = full ? { ...full, ...pickLive(listLoad, full) } : listLoad
  const canEdit = !!role && LOAD_EDITORS.includes(role)
  const canDesk = !!role && DESK_ROLES.includes(role)
  const canCharge = !!role && CHARGE_ROLES.includes(role)
  const cancelled = load.status === 'cancelled'
  const delivered = load.status === 'delivered'

  function saved(l: ApiLoad) {
    setFull(l)
    onChanged(listFields(l))
  }

  async function reopen() {
    setReopening(true); setActionError(null)
    try { saved(await api.reopenLoad(load.id)) } catch (e) {
      setActionError(e instanceof Error && e.message ? e.message : t('Could not reopen the load. Try again.'))
    } finally { setReopening(false) }
  }

  const rpm = ratePerMile(load.rate, load.miles)
  const equipment = load.equipment_type
    ? (EQUIPMENT_LABELS[load.equipment_type] ? t(EQUIPMENT_LABELS[load.equipment_type]) : load.equipment_type) + // i18n-ok
      (load.equipment_type === 'reefer' && load.temperature_f != null ? ` · ${load.temperature_f}°F` : '')
    : '—'

  return (
    <div className="min-h-full flex flex-col">
      <div className="flex-1 px-6 pb-6">
        {/* Status + load number */}
        <div className="flex items-center justify-between gap-3 pt-5">
          <LoadStatus status={load.status} />
          {load.load_number && <span className="text-[14px] font-mono text-t-subtle">#{load.load_number}</span>}
        </div>

        {(canEdit || canDesk) && (
          <div className="flex flex-wrap gap-2 mt-4">
            {canEdit && !cancelled && (
              <button onClick={() => setDialog('edit')} className={cn(btn.secondary, 'h-9 px-3.5 text-[14.5px]')}>
                <Pencil size={13} /> {t('Edit')}
              </button>
            )}
            {canDesk && !cancelled && (
              <button onClick={() => setDialog('step')} className={cn(btn.secondary, 'h-9 px-3.5 text-[14.5px]')}>
                <ListChecks size={13} /> {t('Change step')}
              </button>
            )}
            {canEdit && !cancelled && !delivered && (
              <button onClick={() => setDialog('cancel')} className={cn(btn.danger, 'h-9 px-3.5 text-[14.5px]')}>
                <Ban size={13} /> {t('Cancel load')}
              </button>
            )}
            {canEdit && cancelled && (
              <button onClick={reopen} disabled={reopening} className={cn(btn.ghost, 'h-9 px-3.5 text-[14.5px]')}>
                {reopening ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />} {t('Reopen load')}
              </button>
            )}
          </div>
        )}
        {actionError && <div className="mt-3"><Notice kind="error">{actionError}</Notice></div>}

        {cancelled && (
          <div className="mt-4 rounded-xl border border-border bg-raised px-4 py-3">
            <p className="text-[15px] font-medium text-t-primary">{t('Cancelled')}{load.cancelled_at ? ` · ${fmtDate(load.cancelled_at + 'Z')}` : ''}</p>
            {load.cancel_reason && <p className="text-[14.5px] text-t-muted mt-1">{load.cancel_reason}</p>}
          </div>
        )}

        {full?.stops && full.stops.length > 0 ? (
          <StopsPanel
            load={load}
            canDesk={canDesk}
            canEdit={canEdit}
            onEditStops={() => setDialog('stops')}
            onTimes={s => { setTimesStop(s); setDialog('times') }}
          />
        ) : (<>
        {/* Route */}
        <SectionLabel>{t('Route')}</SectionLabel>
        <Panel>
          {[
            { label: t('Pickup'),   place: load.pickup_location,   time: load.pickup_time,   ref: load.pickup_number,   color: tone.info },
            { label: t('Delivery'), place: load.delivery_location, time: load.delivery_time, ref: load.delivery_number, color: tone.success },
          ].map(stop => (
            <div key={stop.label} className="flex gap-3 px-4 py-3.5">
              <span className="mt-[7px] w-[7px] h-[7px] rounded-full shrink-0" style={{ background: stop.color }} />
              <div className="min-w-0 flex-1">
                <p className="text-[14px] text-t-subtle">{stop.label}</p>
                <p className="text-[16.5px] font-medium text-t-primary mt-0.5">{stop.place ?? '—'}</p>
                {stop.time && <p className="text-[14px] text-t-muted mt-1">{fmtDate(stop.time)}</p>}
              </div>
            </div>
          ))}
        </Panel>
        </>)}

        {/* Rate */}
        {load.rate ? (
          <>
            <SectionLabel>{t('Rate')}</SectionLabel>
            <Panel>
              <div className="px-4 py-4 flex items-baseline justify-between gap-3">
                <p className="font-display text-[34px] leading-none text-t-primary tabular-nums">{fmtRate(load.rate)}</p>
                {rpm && <span className="text-[14.5px] text-t-subtle tabular-nums">{rpm}</span>}
              </div>
            </Panel>
          </>
        ) : null}

        {full?.charges && <ChargesPanel load={load} canCharge={canCharge} onEdit={() => setDialog('charges')} />}

        {full && <LoadInvoiceSection load={load} role={role} onCreated={inv => router.push(`/billing?invoice=${encodeURIComponent(inv.id)}`)} />}

        {/* Details */}
        <SectionLabel>{t('Details')}</SectionLabel>
        <Panel>
          <InfoRow label={t('Driver')} muted={!load.driver_name}>
            {load.driver_name
              ? <span className="inline-flex items-center gap-2"><Avatar initials={mkInitials(load.driver_name)} size={22} />{load.driver_name}</span>
              : t('Unassigned')}
          </InfoRow>
          <InfoRow label={t('Equipment')} muted={!load.equipment_type}>{equipment}</InfoRow>
          <InfoRow label={t('Commodity')} muted={!load.commodity}>{load.commodity ?? '—'}</InfoRow>
          <InfoRow label={t('Weight')} muted={!load.weight_lbs}>{load.weight_lbs ? `${load.weight_lbs.toLocaleString()} lbs` : '—'}</InfoRow>
          <InfoRow label={t('Miles')} muted={!load.miles}>{load.miles ? `${load.miles.toLocaleString()} mi${rpm ? ` · ${rpm}` : ''}` : '—'}</InfoRow>
          <InfoRow label={t('Pickup number')} mono={!!load.pickup_number} muted={!load.pickup_number}>{load.pickup_number ?? '—'}</InfoRow>
          <InfoRow label={t('Delivery number')} mono={!!load.delivery_number} muted={!load.delivery_number}>{load.delivery_number ?? '—'}</InfoRow>
        </Panel>

        <SectionLabel>{t('Broker')}</SectionLabel>
        <Panel>
          <InfoRow label={t('Company')} muted={!load.broker_name}>{load.broker_name ?? '—'}</InfoRow>
          <InfoRow label={t('Contact')} muted={!load.broker_email}>{load.broker_email ?? '—'}</InfoRow>
          {/* The saved broker behind this load: verified or blocked, FMCSA, terms. */}
          {full?.broker
            ? <div className="border-t border-border"><LoadBrokerPanel broker={full.broker} /></div>
            : full && (load.broker_name || load.broker_email) && (
              <Link href="/brokers" className="block border-t border-border px-4 py-3 text-[14px] text-t-subtle hover:bg-raised/60">
                {t('This broker isn’t saved yet. Save them on Brokers to run the FMCSA check.')}
              </Link>
            )}
        </Panel>

        {/* Notes */}
        {load.driver_instructions && (
          <>
            <SectionLabel>{t('Driver instructions')}</SectionLabel>
            <Panel>
              <p className="px-4 py-3.5 text-[15px] text-t-muted leading-relaxed whitespace-pre-line">{load.driver_instructions}</p>
            </Panel>
          </>
        )}
        {load.special_requirements && (
          <>
            <SectionLabel>{t('Special requirements')}</SectionLabel>
            <Panel>
              <p className="px-4 py-3.5 text-[15px] text-t-muted leading-relaxed whitespace-pre-line">{load.special_requirements}</p>
            </Panel>
          </>
        )}

        {assigning && !load.driver_name && (
          <AssignDriver
            load={load}
            onCancel={() => setAssigning(false)}
            onAssigned={(driverName, status) => { setAssigning(false); onChanged({ driver_name: driverName, status }); api.load(load.id).then(setFull).catch(() => {}) }}
          />
        )}
      </div>

      {/* Actions */}
      <div className="sticky bottom-0 px-6 py-4 border-t border-border bg-bg flex gap-2">
        {!load.driver_name && !assigning && (
          <button onClick={() => setAssigning(true)} className={cn(btn.primary, 'flex-1')}>
            {t('Assign a driver')}
          </button>
        )}
        <button onClick={() => setShowDocs(true)} className={cn(btn.secondary, 'flex-1')}>
          <FileText size={14} /> {t('Documents')}
          {docCount !== null && docCount > 0 && (
            <span className="text-[13.5px] text-accent tabular-nums">{docCount}</span>
          )}
        </button>
      </div>

      {showDocs && (
        <DocumentsModal
          loadId={load.id}
          brokerEmail={load.broker_email}
          loadRef={load.load_number || load.id.slice(0, 8)}
          onClose={(count) => { setShowDocs(false); if (count !== undefined) setDocCount(count) }}
        />
      )}

      {full && (<>
        <EditLoadModal open={dialog === 'edit'} onClose={() => setDialog(null)} load={load} onSaved={saved} />
        <StopsModal open={dialog === 'stops'} onClose={() => setDialog(null)} load={load} onSaved={saved} />
        <StopTimesModal open={dialog === 'times'} onClose={() => setDialog(null)} load={load} stop={timesStop} onSaved={saved} />
        <ChargesModal open={dialog === 'charges'} onClose={() => setDialog(null)} load={load} onSaved={saved} />
        <StepModal open={dialog === 'step'} onClose={() => setDialog(null)} load={load} onSaved={saved} />
        <CancelLoadModal open={dialog === 'cancel'} onClose={() => setDialog(null)} load={load} onSaved={saved} />
      </>)}
    </div>
  )
}

/**
 * The list row can be newer than the single-load fetch (a driver assigned from
 * the panel, a live update from the stream), so its status and driver win.
 */
function pickLive(row: ApiLoad, full: ApiLoad): Partial<ApiLoad> {
  return row.status !== full.status || row.driver_name !== full.driver_name
    ? { status: row.status, driver_name: row.driver_name }
    : {}
}

function FormSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="eyebrow mb-3">{title}</p>
      {children}
    </div>
  )
}

function AddLoadModal({ onClose, onCreated }: { onClose: () => void; onCreated: (load: ApiLoad) => void }) {
  useScrollLock(true)
  useEscape(onClose)
  const [drivers, setDrivers] = useState<ApiDriver[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState<LoadCreate>({
    pickup_location: '',
    delivery_location: '',
  })

  useEffect(() => {
    api.drivers().then(setDrivers).catch(() => {})
  }, [])

  function set(field: keyof LoadCreate, value: string | number | undefined) {
    setForm(f => ({ ...f, [field]: value }))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.pickup_location.trim() || !form.delivery_location.trim()) {
      setError(t('Pickup and delivery locations are required.'))
      return
    }
    setSaving(true)
    setError(null)
    try {
      const load = await api.createLoad(form)
      onCreated(load)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to create load'))
    } finally {
      setSaving(false)
    }
  }

  const rpm = ratePerMile(form.rate, form.miles)

  return (
    <div className="fixed inset-0 z-[10000]">
      <button type="button" aria-label={t('Close dialog')} tabIndex={-1}
        className="absolute inset-0 bg-black/50 backdrop-blur-[2px] cursor-default animate-backdrop-in" onClick={onClose} />
      <form
        onSubmit={handleSubmit}
        role="dialog" aria-modal="true" aria-label={t('Load')}
        className={PANEL + ' sm:w-[660px]'}
      >
        <DialogHeader
          eyebrow={t('New load')}
          title={t('Create a load')}
          subtitle={t('For loads booked by phone or outside the inbox.')}
          onClose={onClose}
        />

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          <FormSection title={t('Route')}>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>{t('Pickup location *')}</label>
                <input className={inputCls} placeholder={t('City, ST')} value={form.pickup_location}
                  onChange={e => set('pickup_location', e.target.value)} required />
              </div>
              <div>
                <label className={labelCls}>{t('Pickup date and time')}</label>
                <input type="datetime-local" className={inputCls} value={form.pickup_time ?? ''}
                  onChange={e => set('pickup_time', e.target.value || undefined)} />
              </div>
              <div>
                <label className={labelCls}>{t('Delivery location *')}</label>
                <input className={inputCls} placeholder={t('City, ST')} value={form.delivery_location}
                  onChange={e => set('delivery_location', e.target.value)} required />
              </div>
              <div>
                <label className={labelCls}>{t('Delivery date and time')}</label>
                <input type="datetime-local" className={inputCls} value={form.delivery_time ?? ''}
                  onChange={e => set('delivery_time', e.target.value || undefined)} />
              </div>
            </div>
          </FormSection>

          <FormSection title={t('Freight and equipment')}>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className={labelCls}>{t('Equipment')}</label>
                <select className={inputCls} value={form.equipment_type ?? ''}
                  onChange={e => set('equipment_type', e.target.value || undefined)}>
                  <option value="">{t('Select')}</option>
                  {EQUIPMENT_TYPES.map(eq => (
                    <option key={eq.value} value={eq.value}>{t(eq.label) /* i18n-ok */}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>{t('Commodity')}</label>
                <input className={inputCls} placeholder={t('General freight')} value={form.commodity ?? ''}
                  onChange={e => set('commodity', e.target.value || undefined)} />
              </div>
              <div>
                <label className={labelCls}>{t('Weight (lbs)')}</label>
                <input type="number" min="0" className={inputCls} placeholder="42000"
                  value={form.weight_lbs ?? ''} onChange={e => set('weight_lbs', e.target.value ? parseInt(e.target.value) : undefined)} />
              </div>
              {form.equipment_type === 'reefer' && (
                <div>
                  <label className={labelCls}>{t('Temperature (°F)')}</label>
                  <input type="number" className={inputCls} placeholder="-10"
                    value={form.temperature_f ?? ''}
                    onChange={e => set('temperature_f', e.target.value ? parseInt(e.target.value) : undefined)} />
                </div>
              )}
            </div>
          </FormSection>

          <FormSection title={t('Rate')}>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className={labelCls}>{t('Rate ($)')}</label>
                <input type="number" min="0" step="0.01" className={inputCls} placeholder="2800"
                  value={form.rate ?? ''} onChange={e => set('rate', e.target.value ? parseFloat(e.target.value) : undefined)} />
              </div>
              <div>
                <label className={labelCls}>{t('Miles')}</label>
                <input type="number" min="0" className={inputCls} placeholder="850"
                  value={form.miles ?? ''} onChange={e => set('miles', e.target.value ? parseInt(e.target.value) : undefined)} />
              </div>
              <div className="flex flex-col justify-end">
                {rpm && (
                  <div className="h-10 flex items-baseline gap-2 pt-2">
                    <span className="font-display text-[24px] leading-none text-t-primary tabular-nums">{rpm.replace('/mi', '')}</span>
                    <span className="text-[14px] text-t-subtle">{t('per mile')}</span>
                  </div>
                )}
              </div>
            </div>
          </FormSection>

          <FormSection title={t('Broker and references')}>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>{t('Broker name')}</label>
                <input className={inputCls} placeholder="NFI Industries" value={form.broker_name ?? ''}
                  onChange={e => set('broker_name', e.target.value || undefined)} />
              </div>
              <div>
                <label className={labelCls}>{t('Broker email')}</label>
                <input type="email" className={inputCls} placeholder="broker@example.com" value={form.broker_email ?? ''}
                  onChange={e => set('broker_email', e.target.value || undefined)} />
              </div>
              <div>
                <label className={labelCls}>{t('Load number (broker reference)')}</label>
                <input className={cn(inputCls, 'font-mono text-[14.5px]')} placeholder="NFI-10042" value={form.load_number ?? ''}
                  onChange={e => set('load_number', e.target.value || undefined)} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>{t('Pickup number')}</label>
                  <input className={cn(inputCls, 'font-mono text-[14.5px]')} placeholder={t('Pickup ref')} value={form.pickup_number ?? ''}
                    onChange={e => set('pickup_number', e.target.value || undefined)} />
                </div>
                <div>
                  <label className={labelCls}>{t('Delivery number')}</label>
                  <input className={cn(inputCls, 'font-mono text-[14.5px]')} placeholder={t('Delivery ref')} value={form.delivery_number ?? ''}
                    onChange={e => set('delivery_number', e.target.value || undefined)} />
                </div>
              </div>
            </div>
          </FormSection>

          <FormSection title={t('Dispatch')}>
            <div className="space-y-3">
              <div>
                <label className={labelCls}>{t('Driver')}</label>
                <select className={inputCls} value={form.driver_id ?? ''}
                  onChange={e => set('driver_id', e.target.value || undefined)}>
                  <option value="">{t('Unassigned')}</option>
                  {drivers.map(d => (
                    <option key={d.id} value={d.id}>{d.full_name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>{t('Driver instructions')}</label>
                <textarea rows={2} className={cn(inputCls, 'h-auto py-2.5 resize-none')} placeholder={t('Gate codes, lumper info, delivery contact')}
                  value={form.driver_instructions ?? ''}
                  onChange={e => set('driver_instructions', e.target.value || undefined)} />
              </div>
              <div>
                <label className={labelCls}>{t('Special requirements')}</label>
                <textarea rows={2} className={cn(inputCls, 'h-auto py-2.5 resize-none')} placeholder={t('Tarps, straps, liftgate, TWIC, hazmat')}
                  value={form.special_requirements ?? ''}
                  onChange={e => set('special_requirements', e.target.value || undefined)} />
              </div>
            </div>
          </FormSection>

          {error && <Notice kind="error">{error}</Notice>}
        </div>

        <div className="px-6 py-4 border-t border-border shrink-0 flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className={btn.secondary}>{t('Cancel')}</button>
          <button type="submit" disabled={saving} className={btn.primary}>
            {saving ? <><Loader2 size={14} className="animate-spin" /> {t('Saving…')}</> : t('Create load')}
          </button>
        </div>
      </form>
    </div>
  )
}

/* ── the list: grouped by where each load is, with filters and sort ── */

const ON_ROAD = ['dispatched', 'at_pickup', 'picked_up', 'in_transit', 'at_delivery']
const STAGE_KEYS = ['all', 'road', 'booked', 'offered', 'delivered', 'cancelled'] as const
type StageKey = typeof STAGE_KEYS[number]
const STAGE_LABEL: Record<StageKey, string> = {
  all: 'All', road: 'On the road', booked: 'Booked', offered: 'Offered', delivered: 'Delivered', cancelled: 'Cancelled',
}
function stageOf(s: string): Exclude<StageKey, 'all'> {
  if (ON_ROAD.includes(s)) return 'road'
  if (s === 'booked' || s === 'offered' || s === 'delivered' || s === 'cancelled') return s
  return 'booked'
}
const GROUP_ORDER: Exclude<StageKey, 'all'>[] = ['road', 'booked', 'offered', 'delivered', 'cancelled']
const GROUP_COLOR: Record<string, string> = {
  road: tone.accent, booked: tone.info, offered: tone.warning, delivered: tone.success, cancelled: tone.muted,
}

/** "Dallas, TX" from a full street address; falls back to the text as given. */
function cityOf(addr: string | null): string {
  if (!addr) return '—'
  const parts = addr.split(',').map(s => s.trim()).filter(Boolean)
  if (parts.length >= 3 && /^(USA|US|United States)$/i.test(parts[parts.length - 1])) parts.pop()
  if (parts.length >= 2) return `${parts[parts.length - 2]}, ${parts[parts.length - 1].replace(/\s*\d{5}(-\d{4})?$/, '')}`
  return addr
}
const laneOf = (l: ApiLoad) => `${cityOf(l.pickup_location)} → ${cityOf(l.delivery_location)}`
const ts = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() || 0 : 0)
const rpmNum = (l: ApiLoad) => (l.rate && l.miles ? l.rate / l.miles : -1)

type SortKey = 'smart' | 'pickup_new' | 'pickup_old' | 'rate' | 'rpm' | 'number'

/** Within a group: on the road by delivery due soonest, booked/offered by pickup soonest, delivered newest first. */
function smartCompare(a: ApiLoad, b: ApiLoad): number {
  const g = stageOf(a.status)
  if (g === 'road') return (ts(a.delivery_time) || Infinity) - (ts(b.delivery_time) || Infinity)
  if (g === 'booked' || g === 'offered') return (ts(a.pickup_time) || Infinity) - (ts(b.pickup_time) || Infinity)
  return (ts(b.delivery_time) || ts(b.updated_at)) - (ts(a.delivery_time) || ts(a.updated_at))
}

export default function LoadsPage() {
  const [loads,       setLoads]       = useState<ApiLoad[]>([])
  const [loading,     setLoading]     = useState(true)
  const [failed,      setFailed]      = useState(false)
  const [stage,       setStage]       = useState<StageKey>('all')
  const [step,        setStep]        = useState('')
  const [driver,      setDriver]      = useState('')
  const [broker,      setBroker]      = useState('')
  const [lane,        setLane]        = useState('')
  const [when,        setWhen]        = useState('')
  const [sort,        setSort]        = useState<SortKey>('smart')
  const [search,      setSearch]      = useState('')
  const [selected,    setSelected]    = useState<ApiLoad | null>(null)
  const [showAddLoad, setShowAddLoad] = useState(false)
  // Home's + button links here as /loads?create=1 to open the form straight away.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('create') === '1') setShowAddLoad(true)
  }, [])
  const [, startTransition]           = useTransition()

  function load(silent = false) {
    if (!silent) setLoading(true)
    api.loads().then(d => {
      setLoads(d)
      setFailed(false)
      // Search (⌘K) links here as /loads?open=<id> to open that load.
      const want = takeParam('open')
      setSelected(prev => (prev ? (d.find(x => x.id === prev.id) ?? prev) : (want ? d.find(x => x.id === want) ?? null : null)))
      setLoading(false)
    }).catch(() => { setFailed(true); setLoading(false) })
  }
  useEffect(() => {
    load()
    const interval = setInterval(() => load(true), 30_000)
    return () => clearInterval(interval)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Everything but the stage chip, so the chip counts answer "how many of these are on the road?".
  const narrowed = useMemo(() => loads.filter(l =>
    (!driver || (driver === '__none' ? !l.driver_name : l.driver_name === driver)) &&
    (!broker || l.broker_name === broker) &&
    (!lane || laneOf(l) === lane) &&
    (inWindow(l.pickup_time, when) || inWindow(l.delivery_time, when)) &&
    matches(search, l.load_number, l.pickup_location, l.delivery_location, l.driver_name, l.broker_name, l.commodity),
  ), [loads, driver, broker, lane, when, search])

  // Stage counts and step counts are kept apart: 'delivered' and 'cancelled' are
  // both a stage and a status, so one shared map counted those loads twice.
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: narrowed.length, road: 0, booked: 0, offered: 0, delivered: 0, cancelled: 0 }
    for (const l of narrowed) c[stageOf(l.status)]++
    return c
  }, [narrowed])
  const stepCounts = useMemo(() => {
    const c: Record<string, number> = {}
    for (const l of narrowed) c[l.status] = (c[l.status] ?? 0) + 1
    return c
  }, [narrowed])

  const filtered = useMemo(() => {
    let out = narrowed.filter(l => (stage === 'all' || stageOf(l.status) === stage) && (!step || l.status === step))
    const by: Record<Exclude<SortKey, 'smart'>, (a: ApiLoad, b: ApiLoad) => number> = {
      pickup_new: (a, b) => ts(b.pickup_time) - ts(a.pickup_time),
      pickup_old: (a, b) => (ts(a.pickup_time) || Infinity) - (ts(b.pickup_time) || Infinity),
      rate:       (a, b) => (b.rate ?? -1) - (a.rate ?? -1),
      rpm:        (a, b) => rpmNum(b) - rpmNum(a),
      number:     (a, b) => (a.load_number ?? '~').localeCompare(b.load_number ?? '~', undefined, { numeric: true }),
    }
    out = [...out].sort(sort === 'smart'
      ? (a, b) => GROUP_ORDER.indexOf(stageOf(a.status)) - GROUP_ORDER.indexOf(stageOf(b.status)) || smartCompare(a, b)
      : by[sort])
    return out
  }, [narrowed, stage, step, sort])

  // Totals for the header come from every load, whatever is filtered.
  const all = useMemo(() => {
    const c: Record<string, number> = { road: 0, offered: 0, delivered: 0, booked: 0 }
    for (const l of loads) c[stageOf(l.status)] = (c[stageOf(l.status)] ?? 0) + 1
    return c
  }, [loads])
  const totalRevenue = loads.reduce((s, l) => s + (l.rate ?? 0), 0)
  const filteredRevenue = filtered.reduce((s, l) => s + (l.rate ?? 0), 0)

  const driverOpts = useMemo(() => {
    const o = optionsFrom(loads, l => l.driver_name, t('All drivers'))
    if (loads.some(l => !l.driver_name)) o.splice(1, 0, { value: '__none', label: t('No driver yet') })
    return o
  }, [loads])
  const brokerOpts = useMemo(() => optionsFrom(loads, l => l.broker_name, t('All brokers')), [loads])
  const laneOpts = useMemo(() => optionsFrom(loads, laneOf, t('All lanes')), [loads])

  function clearAll() {
    setStage('all'); setStep(''); setDriver(''); setBroker(''); setLane(''); setWhen(''); setSearch('')
  }

  function patchLoad(id: string, patch: Partial<ApiLoad>) {
    setLoads(prev => prev.map(l => (l.id === id ? { ...l, ...patch } : l)))
    setSelected(prev => (prev && prev.id === id ? { ...prev, ...patch } : prev))
    load(true)
  }

  const subtitle = loading && loads.length === 0
    ? t('Every load on the board, from offer to delivery.')
    : loads.length === 1
      ? t('1 load on the board, {active} on the road and {delivered} delivered.', { active: all.road, delivered: all.delivered })
      : t('{n} loads on the board, {active} on the road and {delivered} delivered.', { n: loads.length, active: all.road, delivered: all.delivered })

  const stageChips = STAGE_KEYS
    .filter(k => k === 'all' || k !== 'cancelled' || counts.cancelled > 0)
    .map(k => ({ key: k, label: t(STAGE_LABEL[k]) /* i18n-ok */, count: counts[k] ?? 0 }))

  // Steps inside "On the road", so "At delivery" has its own count instead of vanishing.
  const stepChips = stage === 'road'
    ? [{ key: '', label: t('Every step'), count: counts.road }, ...ON_ROAD.filter(s => stepCounts[s]).map(s => ({ key: s, label: t(STATUS_LABEL[s]) /* i18n-ok */, count: stepCounts[s] }))]
    : []

  // Group headers only when the order is the grouped one.
  const rows: ({ kind: 'group'; key: string; n: number } | { kind: 'load'; l: ApiLoad })[] = []
  let last = ''
  for (const l of filtered) {
    const g = stageOf(l.status)
    if (sort === 'smart' && g !== last) {
      rows.push({ kind: 'group', key: g, n: filtered.filter(x => stageOf(x.status) === g).length })
      last = g
    }
    rows.push({ kind: 'load', l })
  }

  return (
    <>
      <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1400px]">
        <PageHeader
          eyebrow={t('Dispatch')}
          title={t('Loads')}
          subtitle={subtitle}
          right={<>
            <button onClick={() => load(false)} disabled={loading} className={btn.secondary} aria-label={t('Refresh loads')}>
              <RefreshCw size={14} className={cn(loading && 'animate-spin')} /> {t('Refresh')}
            </button>
            <button onClick={() => setShowAddLoad(true)} className={btn.primary}>
              <Plus size={15} /> {t('Create a load')}
            </button>
          </>}
        />

        <StatRow items={[
          { value: loads.length, label: t('loads in total') },
          { value: all.road, label: t('on the road') },
          { value: all.booked, label: t('booked') },
          { value: all.delivered, label: t('delivered') },
          { value: fmtRate(totalRevenue) ?? '$0', label: t('total revenue') },
        ]} />

        {failed && <div className="mt-6"><ErrorBanner title={t('Loads didn’t load')} body={t('The server didn’t answer. What you see may be out of date.')} onRetry={() => load(false)} /></div>}

        <Toolbar
          className="mt-7 mb-3"
          chips={{ items: stageChips, value: stage, onChange: k => { setStage(k as StageKey); setStep('') }, label: t('Filter by status') }}
          search={{ value: search, onChange: setSearch, placeholder: t('Search loads, brokers, drivers') }}
          filters={[
            { key: 'driver', label: t('Driver'), value: driver, onChange: setDriver, options: driverOpts },
            { key: 'broker', label: t('Broker'), value: broker, onChange: setBroker, options: brokerOpts },
            { key: 'lane', label: t('Lane'), value: lane, onChange: setLane, options: laneOpts },
            { key: 'when', label: t('Dates'), value: when, onChange: setWhen, options: dateWindowOptions() },
          ]}
          sort={{ value: sort, onChange: v => setSort(v as SortKey), options: [
            { value: 'smart', label: t('By status, then date') },
            { value: 'pickup_new', label: t('Pickup, newest first') },
            { value: 'pickup_old', label: t('Pickup, soonest first') },
            { value: 'rate', label: t('Rate, highest first') },
            { value: 'rpm', label: t('Per mile, highest first') },
            { value: 'number', label: t('Load number') },
          ] }}
          onClear={clearAll}
          shown={filtered.length}
          total={loads.length}
        />
        {stepChips.length > 2 && (
          <div className="mb-3"><Chips items={stepChips} value={step} onChange={setStep} label={t('Step on the road')} /></div>
        )}

        <ListCard ariaLabel={t('Loads')}>
          {loading && loads.length === 0 ? <SkeletonRows n={6} /> : filtered.length === 0 ? (
            loads.length === 0
              ? <EmptyState icon={Truck} title={t('No loads yet')} body={t('Loads appear here once they are booked from the inbox or created by hand.')} />
              : <EmptyState icon={Search} title={t('Nothing matches')} body={t('Try another status or clear the search.')} onClear={clearAll} />
          ) : (
            <>
              <div className={cn('hidden md:grid gap-4 px-5 py-3 border-b border-border', COLS)}>
                {['Lane', 'Dates', 'Driver', 'Broker', 'Rate', 'Status', ''].map((h, i) => (
                  <p key={i} className={cn('eyebrow', h === 'Rate' && 'text-right')}>{h && t(h) /* i18n-ok */}</p>
                ))}
              </div>
              <div>
                {rows.map(r => r.kind === 'group'
                  ? <GroupHeader key={'g' + r.key} label={t(STAGE_LABEL[r.key as StageKey]) /* i18n-ok */} count={r.n} color={GROUP_COLOR[r.key]} />
                  : <LoadListRow key={r.l.id} l={r.l} active={selected?.id === r.l.id} onOpen={() => startTransition(() => setSelected(r.l))} />)}
              </div>
            </>
          )}

          <div className="px-5 py-3 border-t border-border flex flex-wrap items-center justify-between gap-3 text-[14px] text-t-subtle">
            <p>
              {filtered.length === loads.length
                ? (loads.length === 1 ? t('1 load') : t('{n} loads', { n: loads.length }))
                : t('{shown} of {n} loads', { shown: filtered.length, n: loads.length })}
            </p>
            {loads.length > 0 && (
              <p>
                {t('Revenue shown')} <span className="text-t-muted tabular-nums">{fmtRate(filteredRevenue) ?? '$0'}</span>
                <span className="mx-2">·</span>
                {t('Total revenue')} <span className="text-t-muted tabular-nums">{fmtRate(totalRevenue) ?? '$0'}</span>
              </p>
            )}
          </div>
        </ListCard>
      </div>

      <SlideOut
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected?.load_number ? t('Load {ref}', { ref: selected.load_number }) : selected ? laneOf(selected) : t('Load detail')}
        subtitle={selected ? (selected.load_number ? laneOf(selected) : (selected.broker_name ?? '')) : ''}
        width="w-[520px]"
      >
        {selected && <LoadPanel load={selected} onChanged={patch => patchLoad(selected.id, patch)} />}
      </SlideOut>

      {showAddLoad && (
        <AddLoadModal
          onClose={() => setShowAddLoad(false)}
          onCreated={(newLoad) => {
            setLoads(prev => [newLoad, ...prev])
            setShowAddLoad(false)
            setSelected(newLoad)
          }}
        />
      )}
    </>
  )
}

const COLS = 'grid-cols-[minmax(0,2.2fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_minmax(0,1fr)_104px_124px_20px]'

/** One load: the lane is the title (city, state to city, state); the load number sits beside it when there is one. */
function LoadListRow({ l, active, onOpen }: { l: ApiLoad; active: boolean; onOpen: () => void }) {
  const pu = fmtDay(l.pickup_time)
  const del = fmtDay(l.delivery_time)
  const dates = pu && del ? `${pu} → ${del}` : pu ? t('Pickup {date}', { date: pu }) : del ? t('Delivery {date}', { date: del }) : null
  const rpm = ratePerMile(l.rate, l.miles)
  const status = l.driver_name || !ON_ROAD.concat('booked').includes(l.status)
    ? <LoadStatus status={l.status} />
    : <StatusDot color={tone.warning} label={t('Needs driver')} />
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'w-full text-left border-t border-border first:border-t-0 hover:bg-raised/70 transition-colors focus:outline-none focus-visible:bg-raised',
        active && 'bg-raised/70 shadow-[inset_2px_0_0_rgb(var(--accent))]',
      )}
    >
      {/* Phone: lane on top, then dates, driver and broker; rate and status on the right */}
      <div className="md:hidden px-4 py-3">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-[15.5px] font-medium text-t-primary min-w-0 truncate">{laneOf(l)}</span>
          <span className={cn('text-[15.5px] tabular-nums shrink-0', l.rate ? 'text-t-primary font-semibold' : 'text-t-subtle')}>{fmtRate(l.rate) ?? '—'}</span>
        </div>
        <div className="flex items-center justify-between gap-3 mt-1">
          <span className="min-w-0 flex-1 truncate text-[13.5px] text-t-subtle">
            {[l.load_number && `#${l.load_number}`, dates, l.driver_name ?? t('No driver yet'), l.broker_name].filter(Boolean).join(' · ')}
          </span>
          <span className="shrink-0 text-[13px] text-t-subtle tabular-nums">{rpm}</span>
        </div>
        <div className="mt-1.5">{status}</div>
      </div>

      {/* Desktop */}
      <div className={cn('hidden md:grid gap-4 px-5 min-h-[60px] py-2.5 items-center', COLS)}>
        <div className="min-w-0">
          <p className="text-[15.5px] text-t-primary truncate">{laneOf(l)}</p>
          <p className="text-[13px] text-t-subtle mt-0.5 truncate font-mono">
            {[l.load_number && `#${l.load_number}`, l.miles && `${Math.round(l.miles).toLocaleString('en-US')} mi`, l.commodity].filter(Boolean).join(' · ') || '—'}
          </p>
        </div>
        <span className="text-[14px] text-t-muted truncate">{dates ?? '—'}</span>
        <div className="min-w-0 flex items-center gap-2.5">
          {l.driver_name ? (
            <>
              <Avatar initials={mkInitials(l.driver_name)} size={26} />
              <span className="text-[15px] text-t-muted truncate">{l.driver_name}</span>
            </>
          ) : <span className="text-[14.5px] text-t-subtle">{t('No driver yet')}</span>}
        </div>
        <span className="text-[14.5px] text-t-subtle truncate">{l.broker_name ?? '—'}</span>
        <span className="text-right">
          <span className={cn('block text-[15.5px] tabular-nums', l.rate ? 'text-t-primary font-medium' : 'text-t-subtle')}>{fmtRate(l.rate) ?? '—'}</span>
          {rpm && <span className="block text-[12.5px] text-t-subtle tabular-nums">{rpm}</span>}
        </span>
        {status}
        <ChevronRight size={15} className="text-t-subtle" />
      </div>
    </button>
  )
}
