'use client'

import { tone, alpha } from '@/lib/palette'
import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import { Package, MapPin, Truck, Search, ChevronRight, DollarSign, Clock, Calendar, User, Building2, Weight, FileText, RefreshCw, Upload, X, Download, Trash2, Loader2, Plus, Route, Hash, Send } from 'lucide-react'
import { cn } from '@/lib/utils'
import SlideOut from '@/components/SlideOut'
import { api, type ApiLoad, type ApiDriver, type ApiLoadDocument, type LoadCreate } from '@/lib/api'

const STATUS_META: Record<string, { label: string; color: string }> = {
  offered:     { label: 'Offered',     color: tone.accent },
  booked:      { label: 'Booked',      color: tone.info },
  dispatched:  { label: 'Dispatched',  color: tone.accent },
  at_pickup:   { label: 'At Pickup',   color: tone.warning },
  picked_up:   { label: 'Picked Up',   color: tone.warning },
  in_transit:  { label: 'In Transit',  color: tone.info },
  at_delivery: { label: 'At Delivery', color: tone.success },
  delivered:   { label: 'Delivered',   color: tone.faint },
  cancelled:   { label: 'Cancelled',   color: tone.error },
}

const EQUIPMENT_TYPES = [
  { value: 'dry_van',    label: 'Dry Van' },
  { value: 'reefer',     label: 'Reefer' },
  { value: 'flatbed',    label: 'Flatbed' },
  { value: 'step_deck',  label: 'Step Deck' },
  { value: 'power_only', label: 'Power Only' },
  { value: 'box_truck',  label: 'Box Truck' },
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

function fmtRate(r: number | null) {
  if (!r) return null
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(r)
}

function StatusBadge({ status }: { status: string }) {
  const m = STATUS_META[status] ?? { label: status, color: tone.muted }
  return (
    <span
      className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full border"
      style={{ color: m.color, borderColor: `${alpha(m.color, 0.25)}`, background: `${alpha(m.color, 0.06)}` }}
    >
      {m.label}
    </span>
  )
}

function fmtBytes(b: number | null) {
  if (!b) return ''
  if (b < 1024) return `${b} B`
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`
  return `${(b / 1024 / 1024).toFixed(1)} MB`
}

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
        className="relative bg-surface border border-border rounded-xl shadow-2xl w-full max-w-md flex flex-col max-h-[80vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
          <div>
            <p className="text-[13px] font-bold text-t-primary">Documents</p>
            <p className="text-[10px] text-t-subtle">Files are saved automatically on upload</p>
          </div>
          <button onClick={() => onClose(docs.length)} className="text-t-subtle hover:text-t-primary"><X size={16} /></button>
        </div>

        {/* Upload zone */}
        <div
          className="mx-5 mt-4 border-2 border-dashed border-border rounded-lg p-4 text-center cursor-pointer hover:border-cyan/50 hover:bg-cyan/5 transition-colors shrink-0"
          onClick={() => inputRef.current?.click()}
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
            ? <div className="flex items-center justify-center gap-2 text-[12px] text-t-muted"><Loader2 size={14} className="animate-spin" /> Uploading…</div>
            : <div className="flex flex-col items-center gap-1">
                <Upload size={16} className="text-t-subtle" />
                <p className="text-[12px] text-t-muted">Drop a file or <span className="text-cyan">click to browse</span></p>
                <p className="text-[10px] text-t-subtle">PDF, JPG, PNG, DOCX — max 20 MB</p>
              </div>
          }
        </div>

        {savedName && (
          <p className="mx-5 mt-2 text-[11px] text-available bg-available/10 border border-available/20 rounded px-3 py-1.5 shrink-0">
            ✓ &quot;{savedName}&quot; saved
          </p>
        )}
        {error && (
          <p className="mx-5 mt-2 text-[11px] text-danger bg-danger/10 border border-danger/20 rounded px-3 py-1.5 shrink-0">{error}</p>
        )}
        {sentTo && (
          <p className="mx-5 mt-2 text-[11px] text-available bg-available/10 border border-available/20 rounded px-3 py-1.5 shrink-0">
            ✓ Sent to {sentTo}
          </p>
        )}

        {/* Doc list */}
        <div className="flex-1 overflow-y-auto px-5 py-3 space-y-2">
          {loading ? (
            <div className="space-y-2">
              {[1,2].map(i => <div key={i} className="h-12 skeleton rounded" />)}
            </div>
          ) : docs.length === 0 ? (
            <p className="text-center text-[12px] text-t-subtle py-8">No documents attached yet</p>
          ) : docs.map(doc => (
            <div key={doc.id} className="flex items-center gap-3 px-3 py-2.5 bg-raised rounded-lg">
              <input
                type="checkbox"
                checked={selected.has(doc.id)}
                onChange={() => toggle(doc.id)}
                aria-label={`Select ${doc.file_name} to send`}
                className="shrink-0 accent-cyan w-3.5 h-3.5 cursor-pointer"
              />
              <FileText size={14} className="text-t-subtle shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-[12px] text-t-primary truncate">{doc.file_name}</p>
                <p className="text-[10px] text-t-subtle">{fmtBytes(doc.file_size_bytes)} · {new Date(doc.created_at).toLocaleDateString()}</p>
              </div>
              <a href={doc.url} target="_blank" rel="noreferrer" className="p-1.5 hover:bg-border rounded text-t-subtle hover:text-t-primary" title="Download">
                <Download size={13} />
              </a>
              <button
                onClick={() => handleDelete(doc.id)}
                disabled={deleting === doc.id}
                className="p-1.5 hover:bg-danger/10 rounded text-t-subtle hover:text-danger disabled:opacity-40"
                title="Delete"
              >
                {deleting === doc.id ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
              </button>
            </div>
          ))}
        </div>

        {showSend && (
          <div className="px-5 py-3 border-t border-border shrink-0 space-y-2">
            <label htmlFor="send-to" className="text-[10px] font-bold uppercase tracking-widest text-t-subtle">
              Send to
            </label>
            <input
              id="send-to"
              type="email"
              value={sendTo}
              onChange={e => setSendTo(e.target.value)}
              placeholder="broker@example.com"
              className="w-full bg-raised border border-border rounded px-3 py-2 text-[12px] text-t-primary focus:outline-none focus:border-cyan"
            />
            <p className="text-[10px] text-t-subtle">
              {selected.size} file{selected.size !== 1 ? 's' : ''} attached to an email about load {loadRef}.
            </p>
            <div className="flex gap-2">
              <button
                onClick={handleSend}
                disabled={sending || !sendTo.trim() || selected.size === 0}
                className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2 bg-cyan text-accent-ink rounded text-[12px] font-medium disabled:opacity-40"
              >
                {sending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                {sending ? 'Sending…' : 'Send'}
              </button>
              <button
                onClick={() => setShowSend(false)}
                className="px-4 py-2 bg-raised border border-border rounded text-[12px] text-t-muted hover:text-t-primary"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        <div className="px-5 py-3 border-t border-border shrink-0 flex items-center justify-between gap-3">
          <p className="text-[10px] text-t-subtle">
            {selected.size > 0
              ? `${selected.size} selected`
              : `${docs.length} document${docs.length !== 1 ? 's' : ''} attached`}
          </p>
          <div className="flex items-center gap-2">
            {selected.size > 0 && !showSend && (
              <button
                onClick={() => setShowSend(true)}
                className="flex items-center gap-1.5 px-4 py-1.5 bg-cyan text-accent-ink rounded text-[12px] font-medium"
              >
                <Send size={12} /> Send to broker
              </button>
            )}
            <button
              onClick={() => onClose(docs.length)}
              className="px-4 py-1.5 bg-raised border border-border rounded text-[12px] text-t-muted hover:text-t-primary transition-colors"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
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

function LoadPanel({ load }: { load: ApiLoad }) {
  const [showDocs, setShowDocs] = useState(false)
  const [docCount, setDocCount] = useState<number | null>(null)

  useEffect(() => {
    api.loadDocuments(load.id).then(d => setDocCount(d.length)).catch(() => {})
  }, [load.id])

  return (
    <div className="p-6 space-y-6">
      {/* Status + load number */}
      <div className="flex items-center gap-2">
        <StatusBadge status={load.status} />
        {load.load_number && (
          <span className="text-[12px] font-mono text-t-subtle">#{load.load_number}</span>
        )}
      </div>

      {/* Route */}
      <div className="bg-raised rounded-lg p-4">
        <div className="flex items-stretch gap-3">
          <div className="flex flex-col items-center gap-1 pt-1">
            <div className="w-2.5 h-2.5 rounded-full bg-cyan border-2 border-bg" />
            <div className="w-px flex-1 border-l border-dashed border-border" />
            <div className="w-2.5 h-2.5 rounded-full bg-available border-2 border-bg" />
          </div>
          <div className="flex-1 space-y-4">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-t-subtle mb-0.5">Pickup</p>
              <p className="text-[13px] font-semibold text-t-primary">{load.pickup_location ?? '—'}</p>
              {load.pickup_time && (
                <p className="text-[11px] text-cyan mt-1 flex items-center gap-1"><Calendar size={10} />{fmtDate(load.pickup_time)}</p>
              )}
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-t-subtle mb-0.5">Delivery</p>
              <p className="text-[13px] font-semibold text-t-primary">{load.delivery_location ?? '—'}</p>
              {load.delivery_time && (
                <p className="text-[11px] text-available mt-1 flex items-center gap-1"><Calendar size={10} />{fmtDate(load.delivery_time)}</p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Details */}
      <div className="bg-raised rounded-lg divide-y divide-border/50">
        {[
          { icon: Truck,     label: 'Equipment', value: load.equipment_type ? (EQUIPMENT_LABELS[load.equipment_type] ?? load.equipment_type) + (load.equipment_type === 'reefer' && load.temperature_f != null ? ` · ${load.temperature_f}°F` : '') : '—' },
          { icon: Package,   label: 'Commodity', value: load.commodity ?? '—' },
          { icon: Weight,    label: 'Weight',    value: load.weight_lbs ? `${load.weight_lbs.toLocaleString()} lbs` : '—' },
          { icon: Route,     label: 'Miles',     value: load.miles ? `${load.miles.toLocaleString()} mi${ratePerMile(load.rate, load.miles) ? ` · ${ratePerMile(load.rate, load.miles)}` : ''}` : '—' },
          { icon: Hash,      label: 'PU #',      value: load.pickup_number ?? '—' },
          { icon: Hash,      label: 'DEL #',     value: load.delivery_number ?? '—' },
          { icon: User,      label: 'Driver',    value: load.driver_name ?? 'Unassigned', unassigned: !load.driver_name },
          { icon: Building2, label: 'Broker',    value: load.broker_name ?? '—' },
          { icon: FileText,  label: 'Contact',   value: load.broker_email ?? '—' },
        ].map(row => (
          <div key={row.label} className="flex items-center gap-3 px-4 py-2.5">
            <row.icon size={12} className="text-t-subtle shrink-0" />
            <span className="text-[11px] text-t-subtle w-20 shrink-0">{row.label}</span>
            <span className={cn('text-[12px]', row.unassigned ? 'text-idle italic' : 'text-t-muted')}>
              {row.value}
            </span>
          </div>
        ))}
      </div>

      {/* Rate */}
      {load.rate && (
        <div className="bg-available/5 border border-available/20 rounded-lg p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-t-subtle mb-1">Rate Confirmed</p>
          <div className="flex items-baseline gap-2">
            <p className="font-display text-[26px] text-available">{fmtRate(load.rate)}</p>
            {ratePerMile(load.rate, load.miles) && (
              <span className="text-[12px] font-mono text-available/70">{ratePerMile(load.rate, load.miles)}</span>
            )}
          </div>
        </div>
      )}

      {/* Notes */}
      {load.driver_instructions && (
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-t-subtle mb-2">Driver Instructions</p>
          <p className="text-[12px] text-t-muted leading-relaxed bg-raised border border-border rounded-md px-4 py-3">
            {load.driver_instructions}
          </p>
        </div>
      )}
      {load.special_requirements && (
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-t-subtle mb-2">Special Requirements</p>
          <p className="text-[12px] text-t-muted leading-relaxed bg-raised border border-border rounded-md px-4 py-3">
            {load.special_requirements}
          </p>
        </div>
      )}

      {/* Actions */}
      <div className="flex gap-2 pt-2">
        {!load.driver_name && (
          <button className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2 bg-cyan text-accent-ink font-semibold rounded text-[12px] hover:opacity-90 transition-opacity">
            <Truck size={12} /> Assign Driver
          </button>
        )}
        <button
          onClick={() => setShowDocs(true)}
          className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2 border border-border text-t-muted hover:text-t-primary hover:bg-raised rounded text-[12px] transition-colors"
        >
          <FileText size={12} /> Documents
          {docCount !== null && docCount > 0 && (
            <span className="ml-1 bg-cyan text-accent-ink text-[10px] font-bold rounded-full px-1.5 py-0.5 leading-none">
              {docCount}
            </span>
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

  const inputCls = 'w-full bg-card border border-border rounded px-3 py-2 text-[13px] text-t-primary placeholder:text-t-subtle outline-none focus:border-cyan transition-colors'
  const labelCls = 'block text-[10px] font-bold uppercase tracking-wider text-t-subtle mb-1'
  const sectionCls = 'text-[10px] font-bold uppercase tracking-widest text-cyan/80 border-b border-border pb-1.5'
  const rpm = ratePerMile(form.rate, form.miles)

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
      <button type="button" aria-label="Close dialog" tabIndex={-1}
        className="absolute inset-0 bg-black/60 cursor-default" onClick={onClose} />
      <form
        onSubmit={handleSubmit}
        role="dialog" aria-modal="true" aria-label="Load"
        className="relative bg-surface border border-border rounded-xl shadow-2xl w-full max-w-xl flex flex-col max-h-[90vh]"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
          <div>
            <p className="text-[14px] font-bold text-t-primary">Add Load Manually</p>
            <p className="text-[11px] text-t-subtle">For loads booked via phone call</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="text-t-subtle hover:text-t-primary"><X size={16} /></button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {/* Route */}
          <div className="space-y-3">
            <p className={sectionCls}>Route</p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Pickup Location *</label>
                <input className={inputCls} placeholder="City, ST" value={form.pickup_location}
                  onChange={e => set('pickup_location', e.target.value)} required />
              </div>
              <div>
                <label className={labelCls}>Pickup Date &amp; Time</label>
                <input type="datetime-local" className={inputCls} value={form.pickup_time ?? ''}
                  onChange={e => set('pickup_time', e.target.value || undefined)} />
              </div>
              <div>
                <label className={labelCls}>Delivery Location *</label>
                <input className={inputCls} placeholder="City, ST" value={form.delivery_location}
                  onChange={e => set('delivery_location', e.target.value)} required />
              </div>
              <div>
                <label className={labelCls}>Delivery Date &amp; Time</label>
                <input type="datetime-local" className={inputCls} value={form.delivery_time ?? ''}
                  onChange={e => set('delivery_time', e.target.value || undefined)} />
              </div>
            </div>
          </div>

          {/* Freight */}
          <div className="space-y-3">
            <p className={sectionCls}>Freight &amp; Equipment</p>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className={labelCls}>Equipment</label>
                <select className={inputCls} value={form.equipment_type ?? ''}
                  onChange={e => set('equipment_type', e.target.value || undefined)}>
                  <option value="">— Select —</option>
                  {EQUIPMENT_TYPES.map(t => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>Commodity</label>
                <input className={inputCls} placeholder="e.g. General freight" value={form.commodity ?? ''}
                  onChange={e => set('commodity', e.target.value || undefined)} />
              </div>
              <div>
                <label className={labelCls}>Weight (lbs)</label>
                <input type="number" min="0" className={inputCls} placeholder="e.g. 42000"
                  value={form.weight_lbs ?? ''} onChange={e => set('weight_lbs', e.target.value ? parseInt(e.target.value) : undefined)} />
              </div>
            </div>
            {form.equipment_type === 'reefer' && (
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className={labelCls}>Temp (°F)</label>
                  <input type="number" className={inputCls} placeholder="e.g. -10"
                    value={form.temperature_f ?? ''}
                    onChange={e => set('temperature_f', e.target.value ? parseInt(e.target.value) : undefined)} />
                </div>
              </div>
            )}
          </div>

          {/* Rate */}
          <div className="space-y-3">
            <p className={sectionCls}>Rate</p>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className={labelCls}>Rate ($)</label>
                <input type="number" min="0" step="0.01" className={inputCls} placeholder="e.g. 2800"
                  value={form.rate ?? ''} onChange={e => set('rate', e.target.value ? parseFloat(e.target.value) : undefined)} />
              </div>
              <div>
                <label className={labelCls}>Miles</label>
                <input type="number" min="0" className={inputCls} placeholder="e.g. 850"
                  value={form.miles ?? ''} onChange={e => set('miles', e.target.value ? parseInt(e.target.value) : undefined)} />
              </div>
              <div className="flex items-end pb-0.5">
                {rpm && (
                  <span className="inline-flex items-center gap-1 text-[12px] font-mono font-semibold text-available bg-available/10 border border-available/20 rounded px-2.5 py-1.5">
                    <DollarSign size={11} />{rpm.slice(1)}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* References */}
          <div className="space-y-3">
            <p className={sectionCls}>Broker &amp; References</p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Broker Name</label>
                <input className={inputCls} placeholder="e.g. NFI Industries" value={form.broker_name ?? ''}
                  onChange={e => set('broker_name', e.target.value || undefined)} />
              </div>
              <div>
                <label className={labelCls}>Broker Email</label>
                <input type="email" className={inputCls} placeholder="broker@example.com" value={form.broker_email ?? ''}
                  onChange={e => set('broker_email', e.target.value || undefined)} />
              </div>
              <div>
                <label className={labelCls}>Load # (Broker Ref)</label>
                <input className={inputCls} placeholder="e.g. NFI-10042" value={form.load_number ?? ''}
                  onChange={e => set('load_number', e.target.value || undefined)} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>PU #</label>
                  <input className={inputCls} placeholder="Pickup ref" value={form.pickup_number ?? ''}
                    onChange={e => set('pickup_number', e.target.value || undefined)} />
                </div>
                <div>
                  <label className={labelCls}>DEL #</label>
                  <input className={inputCls} placeholder="Delivery ref" value={form.delivery_number ?? ''}
                    onChange={e => set('delivery_number', e.target.value || undefined)} />
                </div>
              </div>
            </div>
          </div>

          {/* Dispatch */}
          <div className="space-y-3">
            <p className={sectionCls}>Dispatch</p>
            <div>
              <label className={labelCls}>Assign Driver</label>
              <select className={inputCls} value={form.driver_id ?? ''}
                onChange={e => set('driver_id', e.target.value || undefined)}>
                <option value="">— Unassigned —</option>
                {drivers.map(d => (
                  <option key={d.id} value={d.id}>{d.full_name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Driver Instructions</label>
              <textarea rows={2} className={cn(inputCls, 'resize-none')} placeholder="Gate codes, lumper info, delivery contact…"
                value={form.driver_instructions ?? ''}
                onChange={e => set('driver_instructions', e.target.value || undefined)} />
            </div>
            <div>
              <label className={labelCls}>Special Requirements</label>
              <textarea rows={2} className={cn(inputCls, 'resize-none')} placeholder="Tarps, straps, liftgate, TWIC, hazmat…"
                value={form.special_requirements ?? ''}
                onChange={e => set('special_requirements', e.target.value || undefined)} />
            </div>
          </div>

          {error && (
            <p className="text-[12px] text-danger bg-danger/10 border border-danger/20 rounded px-3 py-2">{error}</p>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-border shrink-0 flex items-center justify-end gap-3">
          <button type="button" onClick={onClose}
            className="px-4 py-2 rounded border border-border text-[12px] text-t-muted hover:text-t-primary transition-colors">
            Cancel
          </button>
          <button type="submit" disabled={saving}
            className="flex items-center gap-2 px-5 py-2 rounded bg-cyan text-accent-ink font-semibold text-[13px] hover:opacity-90 transition-opacity disabled:opacity-50">
            {saving ? <><Loader2 size={13} className="animate-spin" /> Saving…</> : <><Plus size={13} /> Add Load</>}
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
  in_transit: 'In Transit',
  delivered:  'Delivered',
}

export default function LoadsPage() {
  const [loads,       setLoads]       = useState<ApiLoad[]>([])
  const [loading,     setLoading]     = useState(true)
  const [filter,      setFilter]      = useState<FilterKey>('all')
  const [search,      setSearch]      = useState('')
  const [selected,    setSelected]    = useState<ApiLoad | null>(null)
  const [showAddLoad, setShowAddLoad] = useState(false)
  const [, startTransition]           = useTransition()

  function load(silent = false) {
    if (!silent) setLoading(true)
    api.loads().then(d => { setLoads(d); setLoading(false) }).catch(() => setLoading(false))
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

  return (
    <>
      <div className="flex flex-col h-[calc(100vh-48px)]">
        {/* Toolbar */}
        <div className="flex items-center justify-between px-6 py-3 border-b border-border bg-surface shrink-0 gap-3">
          <div className="flex items-center gap-1">
            {FILTER_KEYS.map(f => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={cn(
                  'px-3 py-1.5 rounded text-[12px] font-medium transition-all',
                  filter === f ? 'bg-raised text-t-primary' : 'text-t-muted hover:text-t-primary hover:bg-raised'
                )}
              >
                {FILTER_LABELS[f]}
                <span className={cn('ml-1.5 text-[10px] font-mono', filter === f ? 'text-cyan' : 'text-t-subtle')}>
                  {counts[f] ?? 0}
                </span>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2 bg-raised border border-border rounded px-3 py-1.5 w-52">
              <Search size={12} className="text-t-subtle shrink-0" />
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search loads…"
                className="bg-transparent text-[12px] text-t-primary placeholder:text-t-subtle outline-none w-full"
              />
            </div>
            <button onClick={() => load(false)} disabled={loading}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded text-[12px] text-t-muted hover:text-t-primary hover:bg-raised transition-all">
              <RefreshCw size={12} className={cn(loading && 'animate-spin')} /> Refresh
            </button>
            <button
              onClick={() => setShowAddLoad(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-cyan text-accent-ink text-[12px] font-semibold hover:opacity-90 transition-opacity"
            >
              <Plus size={12} /> Add Load
            </button>
          </div>
        </div>

        {/* Stats strip with mini proportion rings */}
        <div className="grid grid-cols-5 divide-x divide-border border-b border-border bg-surface shrink-0">
          {(() => {
            const strip = [
              { label: 'Total Loads',   value: loads.length,              hexColor: tone.accent,
                pct: 100 },
              { label: 'Active',        value: activeLoads,                hexColor: tone.info,
                pct: loads.length > 0 ? (activeLoads / loads.length) * 100 : 0 },
              { label: 'Offered',       value: counts['offered'] ?? 0,    hexColor: tone.accent,
                pct: loads.length > 0 ? ((counts['offered'] ?? 0) / loads.length) * 100 : 0 },
              { label: 'Delivered',     value: counts['delivered'] ?? 0,  hexColor: tone.faint,
                pct: loads.length > 0 ? ((counts['delivered'] ?? 0) / loads.length) * 100 : 0 },
              { label: 'Total Revenue', value: fmtRate(totalRevenue) ?? '$0', hexColor: tone.success,
                pct: Math.min(100, (totalRevenue / 50000) * 100) },
            ]
            const r = 11, size = 28, circ = 2 * Math.PI * r
            return strip.map(s => (
              <div key={s.label} className="px-4 py-3 flex items-center gap-2.5">
                <svg width={size} height={size} className="shrink-0" aria-hidden>
                  <circle cx={size/2} cy={size/2} r={r} fill="none" stroke={tone.border} strokeWidth={2.5} />
                  <circle cx={size/2} cy={size/2} r={r} fill="none" stroke={s.hexColor} strokeWidth={2.5}
                    strokeDasharray={`${Math.min(Math.max(s.pct,0),100)/100*circ} ${circ}`} strokeLinecap="round"
                    transform={`rotate(-90 ${size/2} ${size/2})`}
                    style={{ transition: 'stroke-dasharray 0.8s ease' }} />
                </svg>
                <div>
                  <p className="font-display text-[26px] leading-none" style={{ color: s.hexColor }}>{s.value}</p>
                  <p className="text-[9px] text-t-subtle uppercase tracking-wider mt-1">{s.label}</p>
                </div>
              </div>
            ))
          })()}
        </div>

        {/* Table header */}
        <div className="grid grid-cols-[130px_1fr_1fr_150px_130px_100px_32px] gap-3 px-6 py-2 border-b border-border bg-surface shrink-0">
          {['Load #', 'Pickup', 'Delivery', 'Driver', 'Broker', 'Status', ''].map(h => (
            <div key={h} className="text-[10px] font-bold uppercase tracking-wider text-t-subtle">{h}</div>
          ))}
        </div>

        {/* Rows */}
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="p-6 space-y-2">
              {Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-11 skeleton rounded" />)}
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 gap-3 text-t-subtle">
              <Package size={32} className="opacity-30" />
              <p className="text-sm">{loads.length === 0 ? 'No loads yet — they will appear here once booked' : 'No loads match this filter'}</p>
            </div>
          ) : filtered.map(l => {
            const statusColor = (STATUS_META[l.status] ?? { color: tone.muted }).color
            return (
            <button
              key={l.id}
              onClick={() => startTransition(() => setSelected(l))}
              className={cn(
                'w-full text-left grid grid-cols-[130px_1fr_1fr_150px_130px_100px_32px] gap-3 px-6 h-12 items-center border-b border-border/50 hover:bg-raised transition-colors',
                selected?.id === l.id && 'bg-raised'
              )}
            >
              {/* Load # with colored left accent */}
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-1.5 h-5 rounded-full shrink-0" style={{ background: statusColor }} />
                <span className="text-[12px] font-mono font-semibold text-cyan truncate">{l.load_number ?? l.id.slice(0, 8)}</span>
              </div>
              {/* Pickup with orange origin dot */}
              <div className="flex items-center gap-1.5 min-w-0">
                <div className="w-2 h-2 rounded-full shrink-0" style={{ background: tone.warning }} />
                <span className="text-[12px] text-t-muted truncate">{l.pickup_location ?? '—'}</span>
              </div>
              {/* Delivery with green dest dot */}
              <div className="flex items-center gap-1.5 min-w-0">
                <div className="w-2 h-2 rounded-full shrink-0" style={{ background: tone.success }} />
                <span className="text-[12px] text-t-muted truncate">{l.delivery_location ?? '—'}</span>
              </div>
              <div className="flex items-center gap-1.5 min-w-0">
                {l.driver_name
                  ? <><Truck size={10} className="text-t-subtle shrink-0" /><span className="text-[12px] text-t-muted truncate">{l.driver_name}</span></>
                  : <span className="text-[11px] text-idle italic">Unassigned</span>
                }
              </div>
              <span className="text-[11px] text-t-subtle truncate">{l.broker_name ?? '—'}</span>
              <StatusBadge status={l.status} />
              <ChevronRight size={14} className="text-t-subtle" />
            </button>
          )})}
        </div>

        {/* Footer */}
        <div className="px-6 py-2 border-t border-border bg-surface flex items-center justify-between shrink-0">
          <p className="text-[11px] text-t-subtle">{filtered.length} loads</p>
          {loads.length > 0 && (
            <div className="flex items-center gap-3 text-[11px] text-t-subtle">
              <span className="flex items-center gap-1"><DollarSign size={10} />Total revenue: <span className="font-mono text-t-muted ml-1">{fmtRate(totalRevenue)}</span></span>
              <span className="flex items-center gap-1"><Clock size={10} />Active loads: <span className="font-mono text-t-muted ml-1">{activeLoads}</span></span>
            </div>
          )}
        </div>
      </div>

      {/* Slide-out */}
      <SlideOut
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected?.load_number ? `Load #${selected.load_number}` : 'Load Detail'}
        subtitle={selected ? `${selected.pickup_location ?? ''} → ${selected.delivery_location ?? ''}` : ''}
        width="w-[520px]"
      >
        {selected && <LoadPanel load={selected} />}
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
