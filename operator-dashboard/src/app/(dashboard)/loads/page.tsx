'use client'

import { tone } from '@/lib/palette'
import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import { Search, ChevronRight, FileText, RefreshCw, Upload, X, Download, Trash2, Loader2, Plus, Send } from 'lucide-react'
import { cn } from '@/lib/utils'
import SlideOut from '@/components/SlideOut'
import { PageHeader, SectionLabel, Panel, StatRow, StatusDot, Avatar, btn } from '@/components/ui'
import { mkInitials } from '@/components/DriverDetailPanel'
import { api, type ApiLoad, type ApiDriver, type ApiLoadDocument, type LoadCreate } from '@/lib/api'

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
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function fmtDay(iso: string | null) {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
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
  return <StatusDot status={status} label={STATUS_LABEL[status] ?? status.replace(/_/g, ' ')} />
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
  // Held in a ref so an inline callback does not re-bind the listener each render.
  const cb = useRef(onClose)
  cb.current = onClose
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') cb.current() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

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
      <button type="button" onClick={onClose} aria-label="Close"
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
      setError(e instanceof Error ? e.message : 'Could not send the documents')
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
      setError(e instanceof Error ? e.message : 'Upload failed')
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
      setError('Delete failed')
    } finally {
      setDeleting(null)
    }
  }

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
      <button type="button" aria-label="Close dialog" tabIndex={-1}
        className="absolute inset-0 bg-black/60 cursor-default" onClick={() => onClose(docs.length)} />
      <div role="dialog" aria-modal="true" aria-label="Documents"
        className="relative bg-bg border border-border rounded-xl shadow-2xl w-full max-w-lg flex flex-col max-h-[82vh]">
        <DialogHeader
          eyebrow={`Load ${loadRef}`}
          title="Documents"
          subtitle="Files are saved as soon as they upload."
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
              ? <div className="flex items-center justify-center gap-2 text-[14.5px] text-t-muted"><Loader2 size={14} className="animate-spin" /> Uploading…</div>
              : <div className="flex flex-col items-center gap-1.5">
                  <Upload size={16} className="text-t-subtle" />
                  <p className="text-[15px] text-t-muted">Drop a file here or <span className="text-accent">browse</span></p>
                  <p className="text-[13.5px] text-t-subtle">PDF, JPG, PNG or DOCX, up to 20 MB</p>
                </div>
            }
          </div>

          {savedName && <Notice kind="ok">Saved &quot;{savedName}&quot;</Notice>}
          {error && <Notice kind="error">{error}</Notice>}
          {sentTo && <Notice kind="ok">Sent to {sentTo}</Notice>}

          <SectionLabel className="!mt-5">Attached</SectionLabel>
          {loading ? (
            <Panel>
              {[1, 2].map(i => (
                <div key={i} className="px-4 py-3.5"><div className="h-4 w-2/3 skeleton rounded" /><div className="h-3 w-1/3 skeleton rounded mt-2" /></div>
              ))}
            </Panel>
          ) : docs.length === 0 ? (
            <Panel>
              <div className="px-5 py-7 text-center">
                <p className="font-display text-[22px] text-t-primary">No documents yet</p>
                <p className="text-[14.5px] text-t-subtle mt-1">Rate confirmations, BOLs and PODs for this load go here.</p>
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
                    aria-label={`Select ${doc.file_name} to send`}
                    className="shrink-0 accent-accent w-4 h-4 cursor-pointer"
                  />
                  <FileText size={15} className="text-t-subtle shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-[15px] text-t-primary truncate">{doc.file_name}</p>
                    <p className="text-[13.5px] text-t-subtle">
                      {[fmtBytes(doc.file_size_bytes), new Date(doc.created_at).toLocaleDateString()].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <a href={doc.url} target="_blank" rel="noreferrer" title="Download"
                    className="p-2 rounded-lg text-t-subtle hover:text-t-primary hover:bg-raised transition-colors">
                    <Download size={14} />
                  </a>
                  <button
                    onClick={() => handleDelete(doc.id)}
                    disabled={deleting === doc.id}
                    title="Delete"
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
              <label htmlFor="send-to" className={labelCls}>Send to</label>
              <input
                id="send-to"
                type="email"
                value={sendTo}
                onChange={e => setSendTo(e.target.value)}
                placeholder="broker@example.com"
                className={inputCls}
              />
              <p className="text-[14px] text-t-subtle">
                {selected.size} file{selected.size !== 1 ? 's' : ''} attached to an email about load {loadRef}.
              </p>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-border shrink-0 flex items-center justify-between gap-3">
          <p className="text-[14px] text-t-subtle">
            {selected.size > 0
              ? `${selected.size} selected`
              : `${docs.length} document${docs.length !== 1 ? 's' : ''} attached`}
          </p>
          <div className="flex items-center gap-2">
            {showSend ? (
              <>
                <button onClick={() => setShowSend(false)} className={btn.secondary}>Cancel</button>
                <button
                  onClick={handleSend}
                  disabled={sending || !sendTo.trim() || selected.size === 0}
                  className={btn.primary}
                >
                  {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                  {sending ? 'Sending…' : 'Send'}
                </button>
              </>
            ) : (
              <>
                {selected.size > 0 && (
                  <button onClick={() => setShowSend(true)} className={btn.ghost}>
                    <Send size={14} /> Send to broker
                  </button>
                )}
                <button onClick={() => onClose(docs.length)} className={selected.size > 0 ? btn.secondary : btn.primary}>
                  Done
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
      setError(e instanceof Error ? e.message : 'Could not assign the driver')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div ref={boxRef}>
      <SectionLabel>Assign a driver</SectionLabel>
      <Panel>
        <div className="px-4 py-4 space-y-3">
          <label htmlFor="assign-driver" className={labelCls}>Driver</label>
          <select id="assign-driver" className={inputCls} value={driverId} onChange={e => setDriverId(e.target.value)} disabled={drivers === null}>
            <option value="">{drivers === null ? 'Loading drivers…' : 'Choose a driver'}</option>
            {(drivers ?? []).map(d => (
              <option key={d.id} value={d.id}>{d.full_name}{d.status ? ` · ${d.status.replace(/_/g, ' ')}` : ''}</option>
            ))}
          </select>
          {drivers !== null && drivers.length === 0 && (
            <p className="text-[14px] text-t-subtle">No drivers yet. Invite them from Drivers.</p>
          )}
          {error && <Notice kind="error">{error}</Notice>}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onCancel} className={btn.secondary}>Cancel</button>
            <button type="button" onClick={submit} disabled={!driverId || saving} className={btn.primary}>
              {saving && <Loader2 size={14} className="animate-spin" />}
              {saving ? 'Assigning…' : 'Assign'}
            </button>
          </div>
        </div>
      </Panel>
    </div>
  )
}

function LoadPanel({ load, onChanged }: { load: ApiLoad; onChanged: (patch: Partial<ApiLoad>) => void }) {
  const [showDocs, setShowDocs] = useState(false)
  const [docCount, setDocCount] = useState<number | null>(null)
  const [assigning, setAssigning] = useState(false)

  useEffect(() => {
    setAssigning(false)
    api.loadDocuments(load.id).then(d => setDocCount(d.length)).catch(() => {})
  }, [load.id])

  const rpm = ratePerMile(load.rate, load.miles)
  const equipment = load.equipment_type
    ? (EQUIPMENT_LABELS[load.equipment_type] ?? load.equipment_type) +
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

        {/* Route */}
        <SectionLabel>Route</SectionLabel>
        <Panel>
          {[
            { label: 'Pickup',   place: load.pickup_location,   time: load.pickup_time,   ref: load.pickup_number,   color: tone.info },
            { label: 'Delivery', place: load.delivery_location, time: load.delivery_time, ref: load.delivery_number, color: tone.success },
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

        {/* Rate */}
        {load.rate ? (
          <>
            <SectionLabel>Rate</SectionLabel>
            <Panel>
              <div className="px-4 py-4 flex items-baseline justify-between gap-3">
                <p className="font-display text-[34px] leading-none text-t-primary tabular-nums">{fmtRate(load.rate)}</p>
                {rpm && <span className="text-[14.5px] text-t-subtle tabular-nums">{rpm}</span>}
              </div>
            </Panel>
          </>
        ) : null}

        {/* Details */}
        <SectionLabel>Details</SectionLabel>
        <Panel>
          <InfoRow label="Driver" muted={!load.driver_name}>
            {load.driver_name
              ? <span className="inline-flex items-center gap-2"><Avatar initials={mkInitials(load.driver_name)} size={22} />{load.driver_name}</span>
              : 'Unassigned'}
          </InfoRow>
          <InfoRow label="Equipment" muted={!load.equipment_type}>{equipment}</InfoRow>
          <InfoRow label="Commodity" muted={!load.commodity}>{load.commodity ?? '—'}</InfoRow>
          <InfoRow label="Weight" muted={!load.weight_lbs}>{load.weight_lbs ? `${load.weight_lbs.toLocaleString()} lbs` : '—'}</InfoRow>
          <InfoRow label="Miles" muted={!load.miles}>{load.miles ? `${load.miles.toLocaleString()} mi${rpm ? ` · ${rpm}` : ''}` : '—'}</InfoRow>
          <InfoRow label="Pickup number" mono={!!load.pickup_number} muted={!load.pickup_number}>{load.pickup_number ?? '—'}</InfoRow>
          <InfoRow label="Delivery number" mono={!!load.delivery_number} muted={!load.delivery_number}>{load.delivery_number ?? '—'}</InfoRow>
        </Panel>

        <SectionLabel>Broker</SectionLabel>
        <Panel>
          <InfoRow label="Company" muted={!load.broker_name}>{load.broker_name ?? '—'}</InfoRow>
          <InfoRow label="Contact" muted={!load.broker_email}>{load.broker_email ?? '—'}</InfoRow>
        </Panel>

        {/* Notes */}
        {load.driver_instructions && (
          <>
            <SectionLabel>Driver instructions</SectionLabel>
            <Panel>
              <p className="px-4 py-3.5 text-[15px] text-t-muted leading-relaxed whitespace-pre-line">{load.driver_instructions}</p>
            </Panel>
          </>
        )}
        {load.special_requirements && (
          <>
            <SectionLabel>Special requirements</SectionLabel>
            <Panel>
              <p className="px-4 py-3.5 text-[15px] text-t-muted leading-relaxed whitespace-pre-line">{load.special_requirements}</p>
            </Panel>
          </>
        )}

        {assigning && !load.driver_name && (
          <AssignDriver
            load={load}
            onCancel={() => setAssigning(false)}
            onAssigned={(driverName, status) => { setAssigning(false); onChanged({ driver_name: driverName, status }) }}
          />
        )}
      </div>

      {/* Actions */}
      <div className="sticky bottom-0 px-6 py-4 border-t border-border bg-bg flex gap-2">
        {!load.driver_name && !assigning && (
          <button onClick={() => setAssigning(true)} className={cn(btn.primary, 'flex-1')}>
            Assign a driver
          </button>
        )}
        <button onClick={() => setShowDocs(true)} className={cn(btn.secondary, 'flex-1')}>
          <FileText size={14} /> Documents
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
    </div>
  )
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
      setError('Pickup and delivery locations are required.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const load = await api.createLoad(form)
      onCreated(load)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create load')
    } finally {
      setSaving(false)
    }
  }

  const rpm = ratePerMile(form.rate, form.miles)

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
      <button type="button" aria-label="Close dialog" tabIndex={-1}
        className="absolute inset-0 bg-black/60 cursor-default" onClick={onClose} />
      <form
        onSubmit={handleSubmit}
        role="dialog" aria-modal="true" aria-label="Load"
        className="relative bg-bg border border-border rounded-xl shadow-2xl w-full max-w-2xl flex flex-col max-h-[90vh]"
      >
        <DialogHeader
          eyebrow="New load"
          title="Create a load"
          subtitle="For loads booked by phone or outside the inbox."
          onClose={onClose}
        />

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          <FormSection title="Route">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Pickup location *</label>
                <input className={inputCls} placeholder="City, ST" value={form.pickup_location}
                  onChange={e => set('pickup_location', e.target.value)} required />
              </div>
              <div>
                <label className={labelCls}>Pickup date and time</label>
                <input type="datetime-local" className={inputCls} value={form.pickup_time ?? ''}
                  onChange={e => set('pickup_time', e.target.value || undefined)} />
              </div>
              <div>
                <label className={labelCls}>Delivery location *</label>
                <input className={inputCls} placeholder="City, ST" value={form.delivery_location}
                  onChange={e => set('delivery_location', e.target.value)} required />
              </div>
              <div>
                <label className={labelCls}>Delivery date and time</label>
                <input type="datetime-local" className={inputCls} value={form.delivery_time ?? ''}
                  onChange={e => set('delivery_time', e.target.value || undefined)} />
              </div>
            </div>
          </FormSection>

          <FormSection title="Freight and equipment">
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className={labelCls}>Equipment</label>
                <select className={inputCls} value={form.equipment_type ?? ''}
                  onChange={e => set('equipment_type', e.target.value || undefined)}>
                  <option value="">Select</option>
                  {EQUIPMENT_TYPES.map(t => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>Commodity</label>
                <input className={inputCls} placeholder="General freight" value={form.commodity ?? ''}
                  onChange={e => set('commodity', e.target.value || undefined)} />
              </div>
              <div>
                <label className={labelCls}>Weight (lbs)</label>
                <input type="number" min="0" className={inputCls} placeholder="42000"
                  value={form.weight_lbs ?? ''} onChange={e => set('weight_lbs', e.target.value ? parseInt(e.target.value) : undefined)} />
              </div>
              {form.equipment_type === 'reefer' && (
                <div>
                  <label className={labelCls}>Temperature (°F)</label>
                  <input type="number" className={inputCls} placeholder="-10"
                    value={form.temperature_f ?? ''}
                    onChange={e => set('temperature_f', e.target.value ? parseInt(e.target.value) : undefined)} />
                </div>
              )}
            </div>
          </FormSection>

          <FormSection title="Rate">
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className={labelCls}>Rate ($)</label>
                <input type="number" min="0" step="0.01" className={inputCls} placeholder="2800"
                  value={form.rate ?? ''} onChange={e => set('rate', e.target.value ? parseFloat(e.target.value) : undefined)} />
              </div>
              <div>
                <label className={labelCls}>Miles</label>
                <input type="number" min="0" className={inputCls} placeholder="850"
                  value={form.miles ?? ''} onChange={e => set('miles', e.target.value ? parseInt(e.target.value) : undefined)} />
              </div>
              <div className="flex flex-col justify-end">
                {rpm && (
                  <div className="h-10 flex items-baseline gap-2 pt-2">
                    <span className="font-display text-[24px] leading-none text-t-primary tabular-nums">{rpm.replace('/mi', '')}</span>
                    <span className="text-[14px] text-t-subtle">per mile</span>
                  </div>
                )}
              </div>
            </div>
          </FormSection>

          <FormSection title="Broker and references">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Broker name</label>
                <input className={inputCls} placeholder="NFI Industries" value={form.broker_name ?? ''}
                  onChange={e => set('broker_name', e.target.value || undefined)} />
              </div>
              <div>
                <label className={labelCls}>Broker email</label>
                <input type="email" className={inputCls} placeholder="broker@example.com" value={form.broker_email ?? ''}
                  onChange={e => set('broker_email', e.target.value || undefined)} />
              </div>
              <div>
                <label className={labelCls}>Load number (broker reference)</label>
                <input className={cn(inputCls, 'font-mono text-[14.5px]')} placeholder="NFI-10042" value={form.load_number ?? ''}
                  onChange={e => set('load_number', e.target.value || undefined)} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Pickup number</label>
                  <input className={cn(inputCls, 'font-mono text-[14.5px]')} placeholder="Pickup ref" value={form.pickup_number ?? ''}
                    onChange={e => set('pickup_number', e.target.value || undefined)} />
                </div>
                <div>
                  <label className={labelCls}>Delivery number</label>
                  <input className={cn(inputCls, 'font-mono text-[14.5px]')} placeholder="Delivery ref" value={form.delivery_number ?? ''}
                    onChange={e => set('delivery_number', e.target.value || undefined)} />
                </div>
              </div>
            </div>
          </FormSection>

          <FormSection title="Dispatch">
            <div className="space-y-3">
              <div>
                <label className={labelCls}>Driver</label>
                <select className={inputCls} value={form.driver_id ?? ''}
                  onChange={e => set('driver_id', e.target.value || undefined)}>
                  <option value="">Unassigned</option>
                  {drivers.map(d => (
                    <option key={d.id} value={d.id}>{d.full_name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>Driver instructions</label>
                <textarea rows={2} className={cn(inputCls, 'h-auto py-2.5 resize-none')} placeholder="Gate codes, lumper info, delivery contact"
                  value={form.driver_instructions ?? ''}
                  onChange={e => set('driver_instructions', e.target.value || undefined)} />
              </div>
              <div>
                <label className={labelCls}>Special requirements</label>
                <textarea rows={2} className={cn(inputCls, 'h-auto py-2.5 resize-none')} placeholder="Tarps, straps, liftgate, TWIC, hazmat"
                  value={form.special_requirements ?? ''}
                  onChange={e => set('special_requirements', e.target.value || undefined)} />
              </div>
            </div>
          </FormSection>

          {error && <Notice kind="error">{error}</Notice>}
        </div>

        <div className="px-6 py-4 border-t border-border shrink-0 flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className={btn.secondary}>Cancel</button>
          <button type="submit" disabled={saving} className={btn.primary}>
            {saving ? <><Loader2 size={14} className="animate-spin" /> Saving…</> : 'Create load'}
          </button>
        </div>
      </form>
    </div>
  )
}

const FILTER_KEYS = ['all', 'offered', 'booked', 'in_transit', 'delivered'] as const
type FilterKey = typeof FILTER_KEYS[number]

const FILTER_LABELS: Record<FilterKey, string> = {
  all:        'All',
  offered:    'Offered',
  booked:     'Booked',
  in_transit: 'In transit',
  delivered:  'Delivered',
}

const COLS = 'grid-cols-[minmax(110px,140px)_minmax(0,2.2fr)_minmax(0,1.3fr)_minmax(0,1.1fr)_96px_124px_20px]'

export default function LoadsPage() {
  const [loads,       setLoads]       = useState<ApiLoad[]>([])
  const [loading,     setLoading]     = useState(true)
  const [filter,      setFilter]      = useState<FilterKey>('all')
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
      setSelected(prev => (prev ? (d.find(x => x.id === prev.id) ?? prev) : null))
      setLoading(false)
    }).catch(() => setLoading(false))
  }
  useEffect(() => {
    load()
    const interval = setInterval(() => load(true), 30_000)
    return () => clearInterval(interval)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const filtered = loads.filter(l => {
    const matchFilter = filter === 'all' || l.status === filter
    const q = search.toLowerCase()
    const matchSearch = !q ||
      (l.load_number ?? '').toLowerCase().includes(q) ||
      (l.pickup_location ?? '').toLowerCase().includes(q) ||
      (l.delivery_location ?? '').toLowerCase().includes(q) ||
      (l.driver_name ?? '').toLowerCase().includes(q) ||
      (l.broker_name ?? '').toLowerCase().includes(q)
    return matchFilter && matchSearch
  })

  const counts: Record<string, number> = { all: loads.length }
  FILTER_KEYS.forEach(k => { if (k !== 'all') counts[k] = loads.filter(l => l.status === k).length })

  const totalRevenue = loads.reduce((s, l) => s + (l.rate ?? 0), 0)
  const activeLoads  = loads.filter(l => ['in_transit', 'dispatched', 'at_pickup', 'picked_up', 'at_delivery'].includes(l.status)).length
  const filteredRevenue = filtered.reduce((s, l) => s + (l.rate ?? 0), 0)

  function patchLoad(id: string, patch: Partial<ApiLoad>) {
    setLoads(prev => prev.map(l => (l.id === id ? { ...l, ...patch } : l)))
    setSelected(prev => (prev && prev.id === id ? { ...prev, ...patch } : prev))
    load(true)
  }

  const subtitle = loading && loads.length === 0
    ? 'Every load on the board, from offer to delivery.'
    : `${loads.length} ${loads.length === 1 ? 'load' : 'loads'} on the board, ${activeLoads} on the road and ${counts['delivered'] ?? 0} delivered.`

  return (
    <>
      <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1400px]">
        <PageHeader
          eyebrow="Dispatch"
          title="Loads"
          subtitle={subtitle}
          right={<>
            <button onClick={() => load(false)} disabled={loading} className={btn.secondary} aria-label="Refresh loads">
              <RefreshCw size={14} className={cn(loading && 'animate-spin')} /> Refresh
            </button>
            <button onClick={() => setShowAddLoad(true)} className={btn.primary}>
              <Plus size={15} /> Create a load
            </button>
          </>}
        />

        <StatRow items={[
          { value: loads.length, label: 'loads in total' },
          { value: activeLoads, label: 'on the road' },
          { value: counts['offered'] ?? 0, label: 'offered' },
          { value: counts['delivered'] ?? 0, label: 'delivered' },
          { value: fmtRate(totalRevenue) ?? '$0', label: 'total revenue' },
        ]} />

        {/* Filters + search */}
        <div className="flex flex-wrap items-center justify-between gap-3 mt-7 mb-3">
          <div className="flex items-center gap-1 max-w-full overflow-x-auto rounded-lg border border-border bg-card/60 p-1" role="tablist" aria-label="Filter by status">
            {FILTER_KEYS.map(f => (
              <button
                key={f}
                role="tab"
                aria-selected={filter === f}
                onClick={() => setFilter(f)}
                className={cn(
                  'h-8 px-3 shrink-0 whitespace-nowrap rounded-md text-[14.5px] transition-colors',
                  filter === f ? 'bg-raised text-accent font-medium' : 'text-t-muted hover:text-t-primary',
                )}
              >
                {FILTER_LABELS[f]}
                <span className={cn('ml-1.5 tabular-nums text-[13.5px]', filter === f ? 'text-accent/80' : 'text-t-subtle')}>
                  {counts[f] ?? 0}
                </span>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 h-10 w-full sm:w-72 rounded-lg border border-border bg-card/60 px-3 focus-within:border-accent transition-colors">
            <Search size={14} className="text-t-subtle shrink-0" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search loads, brokers, drivers"
              aria-label="Search loads"
              className="bg-transparent text-[15px] text-t-primary placeholder:text-subtle outline-none w-full"
            />
            {search && (
              <button onClick={() => setSearch('')} aria-label="Clear search" className="text-t-subtle hover:text-t-primary">
                <X size={13} />
              </button>
            )}
          </div>
        </div>

        {/* Table */}
        <div className="rounded-2xl border border-border bg-card/50 overflow-hidden">
          {/* Phones: two-line rows, as in the brand board's Loads screen */}
          {!loading && filtered.length > 0 && (
            <div className="md:hidden divide-y divide-border">
              {filtered.map(l => {
                const pu = fmtDay(l.pickup_time)
                return (
                  <button
                    key={l.id}
                    onClick={() => startTransition(() => setSelected(l))}
                    className="w-full text-left px-4 py-3 hover:bg-raised/70 transition-colors focus:outline-none focus-visible:bg-raised"
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="font-mono text-[14.5px] font-medium text-t-primary truncate">{l.load_number ?? l.id.slice(0, 8)}</span>
                      <span className={cn('text-[15.5px] tabular-nums shrink-0', l.rate ? 'text-t-primary font-semibold' : 'text-t-subtle')}>{fmtRate(l.rate) ?? '—'}</span>
                    </div>
                    <div className="flex items-center justify-between gap-3 mt-1">
                      <span className="min-w-0 flex-1 truncate text-[14px] text-t-subtle">
                        {l.pickup_location ?? '—'} → {l.delivery_location ?? '—'}
                        {' · '}{l.driver_name ?? 'unassigned'}{pu ? ` · ${pu}` : ''}
                      </span>
                      <span className="shrink-0">{l.driver_name ? <LoadStatus status={l.status} /> : <StatusDot color={tone.warning} label="Needs driver" />}</span>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
          <div className={cn('overflow-x-auto', !loading && filtered.length > 0 && 'hidden md:block')}>
            <div className="min-w-[860px]">
              <div className={cn('grid gap-4 px-5 py-3 border-b border-border', COLS)}>
                {['Load', 'Route', 'Driver', 'Broker', 'Rate', 'Status', ''].map((h, i) => (
                  <p key={i} className={cn('eyebrow', h === 'Rate' && 'text-right')}>{h}</p>
                ))}
              </div>

              {loading ? (
                <div className="divide-y divide-border">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className={cn('grid gap-4 px-5 h-[60px] items-center', COLS)}>
                      <div className="h-3.5 w-20 skeleton rounded" />
                      <div><div className="h-3.5 w-3/4 skeleton rounded" /><div className="h-3 w-1/3 skeleton rounded mt-2" /></div>
                      <div className="h-3.5 w-2/3 skeleton rounded" />
                      <div className="h-3.5 w-1/2 skeleton rounded" />
                      <div className="h-3.5 w-12 skeleton rounded ml-auto" />
                      <div className="h-3.5 w-16 skeleton rounded" />
                      <div />
                    </div>
                  ))}
                </div>
              ) : filtered.length === 0 ? (
                <div className="px-6 py-14 text-center">
                  <p className="font-display text-[27px] text-t-primary">
                    {loads.length === 0 ? 'No loads yet' : 'Nothing matches'}
                  </p>
                  <p className="text-[15px] text-t-subtle mt-1">
                    {loads.length === 0
                      ? 'Loads appear here once they are booked from the inbox or created by hand.'
                      : 'Try another status or clear the search.'}
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-border">
                  {filtered.map(l => {
                    const pu = fmtDay(l.pickup_time)
                    const del = fmtDay(l.delivery_time)
                    const dates = pu && del ? `${pu} → ${del}` : pu ? `Pickup ${pu}` : del ? `Delivery ${del}` : null
                    return (
                      <button
                        key={l.id}
                        onClick={() => startTransition(() => setSelected(l))}
                        className={cn(
                          'w-full text-left grid gap-4 px-5 min-h-[60px] py-2.5 items-center hover:bg-raised/70 transition-colors focus:outline-none focus-visible:bg-raised',
                          COLS,
                          selected?.id === l.id && 'bg-raised/70',
                        )}
                      >
                        <span className="font-mono text-[14.5px] font-medium text-t-primary truncate">
                          {l.load_number ?? l.id.slice(0, 8)}
                        </span>
                        <div className="min-w-0">
                          <p className="text-[15.5px] text-t-primary truncate">
                            {l.pickup_location ?? '—'}
                            <span className="text-t-subtle mx-1.5">→</span>
                            {l.delivery_location ?? '—'}
                          </p>
                          {dates && <p className="text-[14px] text-t-subtle mt-0.5 truncate">{dates}</p>}
                        </div>
                        <div className="min-w-0 flex items-center gap-2.5">
                          {l.driver_name ? (
                            <>
                              <Avatar initials={mkInitials(l.driver_name)} size={26} />
                              <span className="text-[15px] text-t-muted truncate">{l.driver_name}</span>
                            </>
                          ) : (
                            <StatusDot color={tone.warning} label="Needs driver" />
                          )}
                        </div>
                        <span className="text-[15px] text-t-subtle truncate">{l.broker_name ?? '—'}</span>
                        <span className={cn('text-[15.5px] text-right tabular-nums', l.rate ? 'text-t-primary font-medium' : 'text-t-subtle')}>
                          {fmtRate(l.rate) ?? '—'}
                        </span>
                        <LoadStatus status={l.status} />
                        <ChevronRight size={15} className="text-t-subtle" />
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Footer */}
          <div className="px-5 py-3 border-t border-border flex flex-wrap items-center justify-between gap-3 text-[14px] text-t-subtle">
            <p>
              {filtered.length === loads.length
                ? `${loads.length} ${loads.length === 1 ? 'load' : 'loads'}`
                : `${filtered.length} of ${loads.length} loads`}
            </p>
            {loads.length > 0 && (
              <p>
                Revenue shown <span className="text-t-muted tabular-nums">{fmtRate(filteredRevenue) ?? '$0'}</span>
                <span className="mx-2">·</span>
                Total revenue <span className="text-t-muted tabular-nums">{fmtRate(totalRevenue) ?? '$0'}</span>
                <span className="mx-2">·</span>
                Active loads <span className="text-t-muted tabular-nums">{activeLoads}</span>
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Slide-out */}
      <SlideOut
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected?.load_number ? `Load ${selected.load_number}` : 'Load detail'}
        subtitle={selected ? `${selected.pickup_location ?? '—'} → ${selected.delivery_location ?? '—'}` : ''}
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
