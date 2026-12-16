'use client'

import { tone } from '@/lib/palette'
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Phone, MessageSquare, MapPin, Search, Send, Truck, Users, RefreshCw, UserPlus, Pencil, UserMinus, RotateCcw, CheckCircle2, X } from 'lucide-react'
import { api, fuelFromPay, type ApiDriver, type ApiLoad, type FleetHos, type StaffRole } from '@/lib/api'
import { DriverFormModal, RemoveModal, FLEET_EDITORS, prettyPhone, payText } from '@/components/FleetForms'
import { cn, takeParam } from '@/lib/utils'
import SlideOut from '@/components/SlideOut'
import Modal from '@/components/Modal'
import { PageHeader, Panel, StatRow, StatusDot, Avatar, btn } from '@/components/ui'
import { ListCard, Toolbar, GroupHeader, EmptyState, ErrorBanner, SkeletonRows, matches } from '@/components/ListKit'
import { mkInitials } from '@/components/DriverDetailPanel'
import { driverState, driverStateLabel, driverStateColor, DRIVER_STATE_ORDER, type DriverState, type DriverStateKey } from '@/lib/driverState'
import { t, dateLocale } from '@/lib/i18n'

/**
 * Fleet roster.
 *
 * A driver's state comes from driverState(): a load on the road, then whether
 * we can see them at all, then the ELD duty status, then the stored status
 * word. The stored word alone said "Available" for drivers last seen months
 * ago, which is how a load gets sent to someone who is not there.
 *
 * Every row answers what a dispatcher asks: who is on a load and where, who is
 * free, who has gone quiet, whose CDL is about to lapse. Every value is a field
 * the API returned; nothing is padded with made-up miles or earnings.
 */

const DAY = 86_400_000

function relTime(mins: number | null): string {
  if (mins === null) return t('Never')
  if (mins < 1) return t('Just now')
  if (mins < 60) return t('{n}m ago', { n: mins })
  const h = Math.floor(mins / 60)
  if (h < 24) return t('{n}h ago', { n: h })
  return t('{n}d ago', { n: Math.floor(h / 24) })
}

/** Days until a CDL expires; negative once it has. */
function daysUntil(iso: string | null): number | null {
  if (!iso) return null
  const ms = Date.parse(iso)
  return Number.isNaN(ms) ? null : Math.ceil((ms - Date.now()) / DAY)
}

type CdlKey = 'expired' | 'soon' | 'ok' | 'none'
function cdlKey(d: ApiDriver): CdlKey {
  const days = daysUntil(d.cdl_expiry)
  if (days === null) return 'none'
  if (days < 0) return 'expired'
  if (days <= 30) return 'soon'
  return 'ok'
}

/** Old GPS only matters for someone who is meant to be working. */
function gpsWorry(st: DriverState): boolean {
  return st.oldGps && (st.key === 'on_load' || st.key === 'available')
}

function needsAttention(d: ApiDriver, st: DriverState): boolean {
  const c = cdlKey(d)
  return gpsWorry(st) || c === 'expired' || c === 'soon'
}

function gpsLabel(src: string | null): string | null {
  return src === 'pwa' ? t('Phone') : src === 'sms' ? 'SMS' : null
}

/** "GPS 5m ago · Phone", or the reason there is no fix. */
function pingLine(d: ApiDriver, st: DriverState): string {
  const src = gpsLabel(d.gps_source)
  if (st.gpsMin === null) return t('No position on file')
  const gps = st.gpsMin < 1 ? t('GPS just now') : t('GPS {ago}', { ago: relTime(st.gpsMin) })
  return `${gps}${src ? ` · ${src}` : ''}`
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

type Chip = 'all' | DriverStateKey | 'attention' | 'removed'
type SortKey = 'attention' | 'name' | 'status' | 'ping' | 'cdl' | 'fee'
type Item = { d: ApiDriver; st: DriverState; attention: boolean }

const stateRank = (k: DriverStateKey) => DRIVER_STATE_ORDER.indexOf(k)
const byName = (a: Item, b: Item) => a.d.full_name.localeCompare(b.d.full_name)
const nullsLast = (v: number | null) => (v === null ? Number.MAX_SAFE_INTEGER : v)

const SORTERS: Record<SortKey, (a: Item, b: Item) => number> = {
  attention: (a, b) => stateRank(a.st.key) - stateRank(b.st.key) || Number(b.attention) - Number(a.attention) || byName(a, b),
  name:      byName,
  status:    (a, b) => stateRank(a.st.key) - stateRank(b.st.key) || byName(a, b),
  // Never seen sorts as the worst, not as zero.
  ping:      (a, b) => nullsLast(a.st.gpsMin) - nullsLast(b.st.gpsMin) || byName(a, b),
  cdl:       (a, b) => nullsLast(daysUntil(a.d.cdl_expiry)) - nullsLast(daysUntil(b.d.cdl_expiry)) || byName(a, b),
  fee:       (a, b) => (b.d.commission_rate ?? -1) - (a.d.commission_rate ?? -1) || byName(a, b),
}
/** These two orders read best grouped by state. */
const GROUPED: SortKey[] = ['attention', 'status']

export default function DriversPage() {
  const [drivers, setDrivers] = useState<ApiDriver[]>([])
  const [loads, setLoads] = useState<ApiLoad[]>([])
  const [hos, setHos] = useState<Map<string, FleetHos>>(new Map())
  const [now, setNow] = useState(() => Date.now())
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [chip, setChip] = useState<Chip>('all')
  const [query, setQuery] = useState('')
  const [gpsSrc, setGpsSrc] = useState('')
  const [eld, setEld] = useState('')
  const [cdl, setCdl] = useState('')
  const [sortKey, setSortKey] = useState<SortKey>('attention')
  const [inviteOpen, setInviteOpen] = useState(false)
  const [removed, setRemoved] = useState<ApiDriver[]>([])
  const [role, setRole] = useState<StaffRole | null>(null)
  /** 'add' opens an empty form; a driver opens it filled in. */
  const [form, setForm] = useState<'add' | ApiDriver | null>(null)
  const [removing, setRemoving] = useState<ApiDriver | null>(null)
  const [flash, setFlash] = useState<string | null>(null)
  const canEdit = !!role && FLEET_EDITORS.includes(role)

  useEffect(() => { api.me().then(m => setRole(m.role)).catch(() => {}) }, [])

  const load = useCallback((silent = false) => {
    if (!silent) setLoading(true)
    api.drivers(true)
      .then(all => {
        const d = all.filter(x => !x.archived_at)
        setDrivers(d)
        setRemoved(all.filter(x => !!x.archived_at).sort((a, b) => (b.archived_at ?? '').localeCompare(a.archived_at ?? '')))
        setFailed(false)
        setNow(Date.now())
        // Search (⌘K) and other screens link here as /drivers?open=<id> to open that driver.
        const want = takeParam('open')
        if (want && d.some(x => x.id === want)) setSelectedId(want)
      })
      .catch(() => setFailed(true))
      .finally(() => setLoading(false))
    // Loads and hours sharpen the state; without them the page still works from the driver record.
    api.loads().then(setLoads).catch(() => {})
    api.fleetHos().then(hs => setHos(new Map(hs.map(h => [h.driver_id, h])))).catch(() => {})
  }, [])

  useEffect(() => {
    load()
    const id = setInterval(() => load(true), 60_000)
    return () => clearInterval(id)
  }, [load])

  const items: Item[] = useMemo(() => drivers.map(d => {
    const st = driverState(d, loads, hos.get(d.id) ?? null, now)
    return { d, st, attention: needsAttention(d, st) }
  }), [drivers, loads, hos, now])

  // Everything but the chip, so each chip answers "how many of these are…?".
  const narrowed = useMemo(() => items.filter(({ d, st }) =>
    (!gpsSrc || (gpsSrc === 'none' ? !d.gps_source : d.gps_source === gpsSrc)) &&
    (!eld || (eld === 'yes' ? !!d.eld_provider : !d.eld_provider)) &&
    (!cdl || cdlKey(d) === cdl) &&
    matches(query, d.full_name, d.phone, d.email, d.cdl_number, st.load?.load_number, st.load ? laneOf(st.load) : null),
  ), [items, gpsSrc, eld, cdl, query])

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: narrowed.length, attention: 0 }
    for (const k of DRIVER_STATE_ORDER) c[k] = 0
    for (const it of narrowed) { c[it.st.key]++; if (it.attention) c.attention++ }
    return c
  }, [narrowed])

  // Header totals count every driver, whatever is filtered.
  const totals = useMemo(() => {
    const c: Record<string, number> = { attention: 0 }
    for (const k of DRIVER_STATE_ORDER) c[k] = 0
    for (const it of items) { c[it.st.key]++; if (it.attention) c.attention++ }
    return c
  }, [items])

  const rows = useMemo(() => {
    const out = narrowed.filter(it => chip === 'all' || (chip === 'attention' ? it.attention : it.st.key === chip))
    return [...out].sort(SORTERS[sortKey])
  }, [narrowed, chip, sortKey])

  const grouped = GROUPED.includes(sortKey)
  const list: ({ kind: 'group'; key: DriverStateKey; n: number } | { kind: 'row'; it: Item })[] = []
  let last = ''
  for (const it of rows) {
    if (grouped && it.st.key !== last) {
      list.push({ kind: 'group', key: it.st.key, n: rows.filter(x => x.st.key === it.st.key).length })
      last = it.st.key
    }
    list.push({ kind: 'row', it })
  }

  const selected = items.find(x => x.d.id === selectedId) ?? null

  function clearAll() { setChip('all'); setQuery(''); setGpsSrc(''); setEld(''); setCdl('') }

  const chipItems = [
    { key: 'all', label: t('All'), count: counts.all },
    { key: 'on_load', label: t('On a load'), count: counts.on_load },
    { key: 'available', label: t('Available'), count: counts.available },
    { key: 'off_duty', label: t('Off duty'), count: counts.off_duty },
    { key: 'out_of_contact', label: t('Out of contact'), count: counts.out_of_contact },
    { key: 'no_position', label: t('No position'), count: counts.no_position },
    { key: 'attention', label: t('Needs attention'), count: counts.attention },
    ...(removed.length ? [{ key: 'removed', label: t('Removed'), count: removed.length }] : []),
  ]

  const removedRows = removed.filter(d => matches(query, d.full_name, d.phone, d.email, d.cdl_number))

  function saved(d: ApiDriver, note?: string) {
    setForm(null)
    setFlash(note ?? t('Saved.'))
    if (d.archived_at) return load(true)
    setDrivers(prev => prev.some(x => x.id === d.id) ? prev.map(x => (x.id === d.id ? { ...x, ...d } : x)) : [...prev, d])
    load(true)
  }

  async function confirmRemove() {
    if (!removing) return
    await api.removeDriver(removing.id)
    setFlash(t('{name} was removed. They can no longer sign in or be put on a load.', { name: removing.full_name }))
    setRemoving(null)
    setSelectedId(null)
    load(true)
  }

  async function restore(d: ApiDriver) {
    try {
      await api.restoreDriver(d.id)
      setFlash(t('{name} is back on the roster. Send the app invite again if they need to sign in.', { name: d.full_name }))
      load(true)
    } catch (e) { setFlash((e as Error).message) }
  }

  return (
    <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1400px]">
      <PageHeader
        eyebrow={t('Fleet')}
        title={t('Drivers')}
        subtitle={loading && drivers.length === 0
          ? t('Loading the roster.')
          : t('{n} in the fleet. Anyone out of contact or with a CDL about to lapse is flagged.', { n: drivers.length })}
        right={<>
          <button type="button" onClick={() => load(false)} disabled={loading} className={btn.secondary} aria-label={t('Refresh drivers')}>
            <RefreshCw size={14} className={cn(loading && 'animate-spin')} /> {t('Refresh')}
          </button>
          <button type="button" onClick={() => setInviteOpen(true)} className={canEdit ? btn.secondary : btn.primary}>
            <Send size={15} /> {t('Invite to driver app')}
          </button>
          {canEdit && (
            <button type="button" onClick={() => setForm('add')} className={btn.primary}>
              <UserPlus size={15} /> {t('Add driver')}
            </button>
          )}
        </>}
      />

      <StatRow items={[
        { value: totals.on_load, label: t('on a load') },
        { value: totals.available, label: t('available'), color: totals.available ? tone.success : undefined },
        { value: totals.off_duty, label: t('off duty') },
        { value: totals.out_of_contact, label: t('out of contact'), color: totals.out_of_contact ? tone.warning : undefined },
        { value: totals.no_position, label: t('no position') },
        { value: totals.attention, label: t('need attention'), color: totals.attention ? tone.warning : undefined },
      ]} />

      {flash && (
        <div role="status" className="mt-6 flex items-start gap-3 rounded-xl border border-accent/30 bg-accent/[0.08] px-4 py-3">
          <CheckCircle2 size={16} className="text-accent mt-0.5 shrink-0" />
          <p className="flex-1 text-[14.5px] text-t-primary">{flash}</p>
          <button type="button" onClick={() => setFlash(null)} aria-label={t('Dismiss')} className="text-t-subtle hover:text-t-primary"><X size={15} /></button>
        </div>
      )}

      {failed && (
        <div className="mt-6">
          <ErrorBanner title={t('Drivers didn’t load')} body={t('The server didn’t answer. What you see may be out of date.')} onRetry={() => load(false)} />
        </div>
      )}

      <Toolbar
        className="mt-7 mb-3"
        chips={{ items: chipItems, value: chip, onChange: k => setChip(k as Chip), label: t('Filter by status') }}
        search={{ value: query, onChange: setQuery, placeholder: t('Search name, phone, CDL, load') }}
        filters={[
          { key: 'gps', label: t('GPS source'), value: gpsSrc, onChange: setGpsSrc, options: [
            { value: '', label: t('Any GPS source') },
            { value: 'pwa', label: t('Phone GPS') },
            { value: 'sms', label: t('SMS') },
            { value: 'none', label: t('No GPS source') },
          ] },
          { key: 'eld', label: t('ELD'), value: eld, onChange: setEld, options: [
            { value: '', label: t('ELD or not') },
            { value: 'yes', label: t('ELD connected') },
            { value: 'no', label: t('No ELD connected') },
          ] },
          { key: 'cdl', label: t('CDL'), value: cdl, onChange: setCdl, options: [
            { value: '', label: t('Any CDL') },
            { value: 'expired', label: t('CDL expired') },
            { value: 'soon', label: t('CDL expires within 30 days') },
            { value: 'ok', label: t('CDL valid') },
            { value: 'none', label: t('No expiry on file') },
          ] },
        ]}
        sort={{ value: sortKey, onChange: v => setSortKey(v as SortKey), options: [
          { value: 'attention', label: t('Needs attention first') },
          { value: 'name', label: t('Name') },
          { value: 'status', label: t('Status') },
          { value: 'ping', label: t('Last seen') },
          { value: 'cdl', label: t('CDL expiry') },
          { value: 'fee', label: t('Dispatch fee') },
        ] }}
        onClear={clearAll}
        shown={chip === 'removed' ? removedRows.length : rows.length}
        total={chip === 'removed' ? removed.length : drivers.length}
      />

      <ListCard ariaLabel={t('Drivers')}>
        {chip === 'removed' ? (
          removedRows.length === 0
            ? <EmptyState icon={Search} title={t('No removed drivers match')} body={t('Clear the search to see everyone you removed.')} onClear={clearAll} />
            : <div>
                {removedRows.map(d => (
                  <RemovedRow key={d.id} d={d} canEdit={canEdit} onRestore={() => restore(d)} />
                ))}
              </div>
        ) : loading && drivers.length === 0 ? <SkeletonRows n={6} /> : rows.length === 0 ? (
          drivers.length === 0
            ? <EmptyState icon={Users} title={t('No drivers yet')} body={canEdit ? t('Add your first driver with their name and mobile number.') : t('Drivers added to your carrier show up here.')} />
            : <EmptyState icon={Search} title={t('No drivers match')} body={t('Clear the search or pick a different status.')} onClear={clearAll} />
        ) : (
          <>
            <div className={cn('hidden md:grid gap-4 px-5 py-3 border-b border-border', COLS)}>
              <p className="eyebrow">{t('Driver')}</p>
              <p className="eyebrow">{t('State')}</p>
              <p className="eyebrow">{t('Current load')}</p>
              <p className="eyebrow hidden lg:block">{t('CDL')}</p>
              <p className="eyebrow hidden lg:block text-right">{t('Pay')}</p>
              <p className="eyebrow" />
            </div>
            <div>
              {list.map(r => r.kind === 'group'
                ? <GroupHeader key={'g' + r.key} label={driverStateLabel(r.key)} count={r.n} color={driverStateColor(r.key)} />
                : <DriverRow key={r.it.d.id} it={r.it} active={selectedId === r.it.d.id} onOpen={() => setSelectedId(r.it.d.id)} />)}
            </div>
          </>
        )}

        {chip !== 'removed' && <div className="px-5 py-3 border-t border-border flex flex-wrap items-center justify-between gap-3 text-[14px] text-t-subtle">
          <p>
            {rows.length === drivers.length
              ? (drivers.length === 1 ? t('1 driver') : t('{n} drivers', { n: drivers.length }))
              : t('{shown} of {n} drivers', { shown: rows.length, n: drivers.length })}
          </p>
          {drivers.length > 0 && (
            <p>{t('Out of contact means not seen for 12 hours and not on a load.')}</p>
          )}
        </div>}
      </ListCard>

      <SlideOut
        open={!!selected}
        onClose={() => setSelectedId(null)}
        title={selected?.d.full_name ?? ''}
        subtitle={selected?.st.label}
      >
        {selected && (
          <DriverDetail
            key={selected.d.id}
            driver={selected.d}
            st={selected.st}
            canEdit={canEdit}
            onEdit={() => setForm(selected.d)}
            onRemove={() => setRemoving(selected.d)}
          />
        )}
      </SlideOut>

      <InviteModal open={inviteOpen} onClose={() => setInviteOpen(false)} drivers={drivers} />

      <DriverFormModal
        open={form !== null}
        onClose={() => setForm(null)}
        driver={form && form !== 'add' ? form : null}
        role={role}
        onSaved={saved}
      />

      <RemoveModal
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={t('Remove {name}?', { name: removing?.full_name ?? '' })}
        body={t('They’re signed out of the driver app, unhooked from their truck, and can’t be put on new loads. A driver on a load right now can’t be removed until it’s delivered or reassigned.')}
        confirmLabel={t('Remove driver')}
        onConfirm={confirmRemove}
      />
    </div>
  )
}

const COLS = 'grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_minmax(0,1.7fr)_72px] lg:grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_minmax(0,1.7fr)_minmax(0,1.3fr)_84px_72px]'

function CdlCell({ d }: { d: ApiDriver }) {
  const days = daysUntil(d.cdl_expiry)
  const k = cdlKey(d)
  if (!d.cdl_number && !d.cdl_expiry) return <p className="text-[14px] text-t-subtle">{t('No CDL on file')}</p>
  return (
    <div className="min-w-0">
      {d.cdl_number && (
        <p className="font-mono text-[13.5px] text-t-muted truncate">{d.cdl_number}{d.cdl_state ? ` · ${d.cdl_state}` : ''}</p>
      )}
      <div className="mt-0.5">
        {k === 'expired'
          ? <StatusDot color={tone.error} label={t('CDL expired')} />
          : k === 'soon'
            ? <StatusDot color={tone.warning} label={t('CDL expires in {n}d', { n: days ?? 0 })} />
            : <span className="text-[13.5px] text-t-subtle">{d.cdl_expiry ? t('Valid to {date}', { date: new Date(d.cdl_expiry).toLocaleDateString(dateLocale(), { month: 'short', year: 'numeric' }) }) : t('No expiry on file')}</span>}
      </div>
    </div>
  )
}

function DriverRow({ it, active, onOpen }: { it: Item; active: boolean; onOpen: () => void }) {
  const { d, st } = it
  const worry = gpsWorry(st)
  const cdl = cdlKey(d)
  const ring = st.key === 'off_duty' || st.key === 'no_position' ? undefined : st.color
  const lane = st.load ? laneOf(st.load) : null
  const loadRef = st.load?.load_number ? `#${st.load.load_number}` : null
  const gpsTone = worry || st.key === 'out_of_contact' ? 'text-warning' : 'text-t-subtle'

  const actions = d.phone ? (
    <>
      <a href={`tel:${d.phone}`} onClick={e => e.stopPropagation()} aria-label={t('Call {name}', { name: d.full_name })}
        className="p-2 rounded-lg text-t-subtle hover:text-accent hover:bg-raised transition-colors">
        <Phone size={15} />
      </a>
      <a href={`sms:${d.phone}`} onClick={e => e.stopPropagation()} aria-label={t('Message {name}', { name: d.full_name })}
        className="p-2 rounded-lg text-t-subtle hover:text-accent hover:bg-raised transition-colors">
        <MessageSquare size={15} />
      </a>
    </>
  ) : null

  return (
    // The whole row opens on click; for the keyboard the name is the button, so call and message links aren't nested inside it.
    <div
      onClick={onOpen}
      className={cn(
        'border-t border-border first:border-t-0 cursor-pointer hover:bg-raised/70 transition-colors has-[:focus-visible]:bg-raised has-[:focus-visible]:shadow-[inset_2px_0_0_rgb(var(--accent))]',
        active && 'bg-raised/70 shadow-[inset_2px_0_0_rgb(var(--accent))]',
      )}
    >
      {/* Phone: name and state on top, then GPS age and the load or duty word */}
      <div className="md:hidden px-4 py-3 flex items-start gap-3">
        <Avatar initials={mkInitials(d.full_name)} ring={ring} size={32} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <button type="button" onClick={e => { e.stopPropagation(); onOpen() }} className="min-w-0 max-w-full truncate text-left focus:outline-none text-[15.5px] font-medium text-t-primary">{d.full_name}</button>
            <span className="shrink-0"><StatusDot color={st.color} label={st.label} /></span>
          </div>
          <p className="text-[13.5px] mt-0.5 truncate">
            <span className={gpsTone}>{pingLine(d, st)}</span>
            {st.duty && <span className="text-t-subtle"> · {t('ELD {duty}', { duty: st.duty })}</span>}
          </p>
          {lane && <p className="text-[13.5px] text-t-muted mt-0.5 truncate">{[loadRef, lane].filter(Boolean).join(' · ')}</p>}
          {(worry || cdl === 'expired' || cdl === 'soon') && (
            <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1.5">
              {worry && <StatusDot color={tone.warning} label={t('Old GPS')} />}
              {cdl === 'expired' && <StatusDot color={tone.error} label={t('CDL expired')} />}
              {cdl === 'soon' && <StatusDot color={tone.warning} label={t('CDL expires in {n}d', { n: daysUntil(d.cdl_expiry) ?? 0 })} />}
            </div>
          )}
        </div>
      </div>

      {/* Desktop */}
      <div className={cn('hidden md:grid gap-4 px-5 min-h-[60px] py-2.5 items-center', COLS)}>
        <div className="min-w-0 flex items-center gap-3">
          <Avatar initials={mkInitials(d.full_name)} ring={ring} size={34} />
          <div className="min-w-0">
            <button type="button" onClick={e => { e.stopPropagation(); onOpen() }} className="block min-w-0 max-w-full truncate text-left focus:outline-none text-[15.5px] font-medium text-t-primary">{d.full_name}</button>
            <p className={cn('truncate text-[13.5px] mt-0.5', gpsTone)}>{pingLine(d, st)}</p>
          </div>
        </div>
        <div className="min-w-0 flex flex-col items-start gap-0.5">
          <StatusDot color={st.color} label={st.label} />
          {worry && <StatusDot color={tone.warning} label={t('Old GPS')} />}
          {st.duty && <span className="text-[13px] text-t-subtle truncate">{t('ELD {duty}', { duty: st.duty })}</span>}
        </div>
        <div className="min-w-0">
          {lane ? (
            <>
              <p className="text-[14.5px] text-t-primary truncate">{lane}</p>
              {loadRef && <p className="text-[13px] text-t-subtle font-mono truncate mt-0.5">{loadRef}</p>}
            </>
          ) : <span className="text-[14px] text-t-subtle">{st.key === 'on_load' ? '—' : t('No load right now')}</span>}
        </div>
        <div className="hidden lg:block min-w-0"><CdlCell d={d} /></div>
        <div className="hidden lg:block text-right">
          {(d.pay_type ?? 'dispatch_fee') === 'dispatch_fee'
            ? d.commission_rate != null
              ? <p className="text-[14.5px] text-t-muted"><span className="tabular-nums text-t-primary">{d.commission_rate}%</span></p>
              : <p className="text-[13.5px] text-t-subtle">{t('No fee set')}</p>
            : <p className={d.pay_rate != null ? 'text-[14px] text-t-primary tabular-nums' : 'text-[13.5px] text-t-subtle'}>{payText(d)}</p>}
        </div>
        <div className="flex items-center justify-end gap-1">{actions}</div>
      </div>
    </div>
  )
}

function RemovedRow({ d, canEdit, onRestore }: { d: ApiDriver; canEdit: boolean; onRestore: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const when = d.archived_at ? new Date(d.archived_at).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric', year: 'numeric' }) : null
  return (
    <div className="border-t border-border first:border-t-0 flex items-center gap-3 px-4 md:px-5 py-3">
      <Avatar initials={mkInitials(d.full_name)} size={32} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15.5px] font-medium text-t-muted">{d.full_name}</p>
        <p className="truncate text-[13.5px] text-t-subtle mt-0.5">
          {[prettyPhone(d.phone), when && t('Removed {date}', { date: when })].filter(Boolean).join(' · ')}
        </p>
      </div>
      {canEdit && (
        <button type="button" disabled={busy} onClick={async () => { setBusy(true); try { await onRestore() } finally { setBusy(false) } }}
          className={cn(btn.secondary, 'h-9 px-3 text-[14.5px]')}>
          <RotateCcw size={14} /> {busy ? t('Restoring…') : t('Restore')}
        </button>
      )}
    </div>
  )
}

/** Sends a driver the SMS with the driver-app link (POST /operator/drivers/{id}/invite). */
function useInvite(driverId: string) {
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [error, setError] = useState<string | null>(null)
  async function send() {
    setState('sending'); setError(null)
    try { await api.inviteDriver(driverId); setState('sent') }
    catch (e) { setState('idle'); setError((e as Error).message || t('Could not send the invite. Check the Twilio setup.')) }
  }
  return { state, error, send }
}

function InviteModal({ open, onClose, drivers }: { open: boolean; onClose: () => void; drivers: ApiDriver[] }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('Invite to driver app')}
      subtitle={t('Each driver gets a text with the app link and how to sign in.')}
      width="max-w-lg"
      footer={<button type="button" onClick={onClose} className={btn.secondary}>{t('Done')}</button>}
    >
      <div className="max-h-[60vh] overflow-y-auto">
        {drivers.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <p className="font-display text-[24px] text-t-primary">{t('No drivers yet')}</p>
            <p className="text-[15px] text-t-subtle mt-1">{t('Drivers added to your carrier can be invited from here.')}</p>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {drivers.map(d => <InviteRow key={d.id} d={d} />)}
          </div>
        )}
      </div>
    </Modal>
  )
}

function InviteRow({ d }: { d: ApiDriver }) {
  const { state, error, send } = useInvite(d.id)
  return (
    <div className="flex items-center gap-3 px-5 py-3">
      <Avatar initials={mkInitials(d.full_name)} size={32} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15.5px] font-medium text-t-primary">{d.full_name}</p>
        <p className={cn('truncate text-[14px] mt-0.5', error ? 'text-danger' : 'text-t-subtle')}>
          {error ?? (d.phone || t('No phone number on file'))}
        </p>
      </div>
      {state === 'sent' ? (
        <StatusDot color={tone.success} label={t('Invite sent')} />
      ) : (
        <button type="button" onClick={send} disabled={!d.phone || state === 'sending'}
          className={cn(btn.secondary, 'h-8 px-3 text-[14.5px]')}>
          {state === 'sending' ? t('Sending…') : t('Send invite')}
        </button>
      )}
    </div>
  )
}

/** Load status the driver app reports, in words. */
function loadStatusLabel(s: string | null): string {
  if (!s) return '—'
  if (s === 'empty') return t('Empty')
  if (s === 'loaded') return t('Loaded')
  if (s === 'at_pickup') return t('At pickup')
  if (s === 'at_delivery') return t('At delivery')
  return s.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase())
}

function DetailRow({ label, children, mono }: { label: string; children: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 px-4 py-3">
      <dt className="text-[14.5px] text-t-subtle shrink-0">{label}</dt>
      <dd className={cn('text-[15px] text-t-primary text-right min-w-0 break-words', mono && 'font-mono text-[14px]')}>{children}</dd>
    </div>
  )
}

function DriverDetail({ driver, st, canEdit, onEdit, onRemove }: {
  driver: ApiDriver; st: DriverState; canEdit: boolean; onEdit: () => void; onRemove: () => void
}) {
  const mins = st.gpsMin
  const cdlDays = daysUntil(driver.cdl_expiry)
  const cdl = cdlKey(driver)
  const worry = gpsWorry(st)
  const invite = useInvite(driver.id)
  const src = gpsLabel(driver.gps_source)
  const ring = st.key === 'off_duty' || st.key === 'no_position' ? undefined : st.color

  return (
    <div className="flex flex-col min-h-full">
      <div className="px-6 pt-6 pb-2 space-y-5 flex-1">
        <div className="flex items-center gap-4">
          <Avatar initials={mkInitials(driver.full_name)} ring={ring} size={52} />
          <div className="min-w-0">
            <StatusDot color={st.color} label={st.label} />
            <p className={cn('text-[14.5px] mt-1 truncate', worry || st.key === 'out_of_contact' ? 'text-warning' : 'text-t-subtle')}>{pingLine(driver, st)}</p>
          </div>
        </div>

        {(worry || cdl === 'expired' || cdl === 'soon') && (
          <div className="rounded-xl border border-warning/30 bg-warning/[0.08] px-4 py-3 space-y-1">
            <p className="eyebrow !text-warning">{t('Needs attention')}</p>
            {worry && mins !== null && (
              <p className="text-[14.5px] text-t-muted">
                {t('No position for {time} while on duty.', { time: relTime(mins).toLowerCase() })}
              </p>
            )}
            {(cdl === 'expired' || cdl === 'soon') && (
              <p className="text-[14.5px] text-t-muted">
                {cdl === 'expired' ? t('CDL has expired.') : t('CDL expires in {n} days.', { n: cdlDays ?? 0 })}
              </p>
            )}
          </div>
        )}

        {(st.key === 'out_of_contact' || st.key === 'no_position') && (
          <div className="rounded-xl border border-border bg-raised/50 px-4 py-3">
            <p className="text-[14.5px] text-t-muted">
              {st.key === 'no_position'
                ? t('This driver has never shared a position, so they are not counted as available.')
                : t('Last seen {time}. Not counted as available until they report a position.', { time: relTime(mins).toLowerCase() })}
            </p>
          </div>
        )}

        <div>
          <p className="eyebrow mb-2 px-1">{t('Status')}</p>
          <Panel>
            <DetailRow label={t('State')}>{st.label}</DetailRow>
            {st.duty && <DetailRow label={t('ELD duty')}>{st.duty}</DetailRow>}
            <DetailRow label={t('Current load')}>
              {st.load ? (
                <Link href={`/loads?open=${st.load.id}`} className="text-accent hover:underline">
                  {[st.load.load_number && `#${st.load.load_number}`, laneOf(st.load)].filter(Boolean).join(' · ')}
                </Link>
              ) : <span className="text-t-subtle">{st.key === 'on_load' ? '—' : t('No load right now')}</span>}
            </DetailRow>
            <DetailRow label={t('Load status')}>{loadStatusLabel(driver.load_status)}</DetailRow>
            <DetailRow label={t('Last position')}>{`${relTime(mins)}${src ? ` · ${driver.gps_source === 'pwa' ? t('phone GPS') : 'SMS'}` : ''}`}</DetailRow>
            <DetailRow label={t('Coordinates')} mono={driver.lat != null && driver.lng != null}>
              {driver.lat != null && driver.lng != null
                ? `${driver.lat.toFixed(4)}, ${driver.lng.toFixed(4)}`
                : <span className="text-t-subtle font-sans">{t('No position reported')}</span>}
            </DetailRow>
          </Panel>
        </div>

        <div>
          <p className="eyebrow mb-2 px-1">{t('Contact')}</p>
          <Panel>
            <DetailRow label={t('Phone')} mono={!!driver.phone}>{driver.phone || '—'}</DetailRow>
            <DetailRow label={t('Email')}>{driver.email || '—'}</DetailRow>
            <DetailRow label={t('Language')}>{driver.preferred_language === 'es' ? t('Spanish') : t('English')}</DetailRow>
            <DetailRow label={t('Driver app')}>
              {driver.has_app_account ? t('Invited or signed in') : <span className="text-t-subtle">{t('Not invited yet')}</span>}
            </DetailRow>
          </Panel>
        </div>

        <div>
          <p className="eyebrow mb-2 px-1">{t('Credentials and pay')}</p>
          <Panel>
            <DetailRow label={t('CDL')} mono={!!driver.cdl_number}>
              {driver.cdl_number ? `${driver.cdl_number}${driver.cdl_state ? ` · ${driver.cdl_state}` : ''}` : '—'}
            </DetailRow>
            <DetailRow label={t('CDL expires')}>
              {driver.cdl_expiry ? (
                <span className="inline-flex items-center gap-2">
                  {new Date(driver.cdl_expiry).toLocaleDateString(dateLocale())}
                  {cdlDays !== null && (cdlDays < 0
                    ? <StatusDot color={tone.error} label={t('Expired')} />
                    : cdlDays <= 30
                      ? <StatusDot color={tone.warning} label={t('{n} days', { n: cdlDays })} />
                      : <span className="text-t-subtle">· {t('{n} days', { n: cdlDays })}</span>)}
                </span>
              ) : '—'}
            </DetailRow>
            <DetailRow label={t('Medical card expires')}>
              {driver.medical_card_expiry ? new Date(driver.medical_card_expiry + 'T12:00:00').toLocaleDateString(dateLocale()) : '—'}
            </DetailRow>
            {(driver.pay_type ?? 'dispatch_fee') === 'dispatch_fee'
              ? <DetailRow label={t('Dispatch fee')}>{driver.commission_rate != null ? `${driver.commission_rate}%` : t('Not set')}</DetailRow>
              : <DetailRow label={t('Pay')}>{payText(driver)}</DetailRow>}
            <DetailRow label={t('Fleet-card fuel')}>
              {fuelFromPay(driver.pay_type, driver.fuel_from_pay) ? t('Comes out of their pay') : t('The company pays it')}
            </DetailRow>
            <DetailRow label={t('ELD')}>{driver.eld_provider ? driver.eld_provider.toUpperCase() : '—'}</DetailRow>
          </Panel>
        </div>

        {driver.notes && (
          <div>
            <p className="eyebrow mb-2 px-1">{t('Notes')}</p>
            <Panel><p className="px-4 py-3 text-[14.5px] text-t-muted whitespace-pre-wrap">{driver.notes}</p></Panel>
          </div>
        )}

        <TaxIdEditor key={driver.id} driver={driver} />

        <p className="text-[13.5px] text-t-subtle flex items-center gap-1.5 px-1">
          <Truck size={12} />
          {t('Assigned loads and settlement history live on the Loads and Payroll pages.')}
        </p>
      </div>

      {/* Footer actions */}
      <div className="sticky bottom-0 border-t border-border bg-bg/95 backdrop-blur px-6 py-4 space-y-2">
        {invite.error && <p className="text-[14px] text-danger">{invite.error}</p>}
        <div className="flex flex-wrap gap-2">
          {driver.phone && (
            <>
              <a href={`tel:${driver.phone}`} className={cn(btn.primary, 'flex-1')}>
                <Phone size={15} /> {t('Call')}
              </a>
              <a href={`sms:${driver.phone}`} className={cn(btn.secondary, 'flex-1')}>
                <MessageSquare size={15} /> {t('Message')}
              </a>
            </>
          )}
          {driver.lat != null && driver.lng != null && (
            <a href={`https://www.google.com/maps?q=${driver.lat},${driver.lng}`} target="_blank" rel="noreferrer" className={btn.secondary}>
              <MapPin size={15} /> {t('Map')}
            </a>
          )}
        </div>
        {canEdit && (
          <div className="flex gap-2">
            <button type="button" onClick={onEdit} className={cn(btn.secondary, 'flex-1')}>
              <Pencil size={14} /> {t('Edit')}
            </button>
            <button type="button" onClick={onRemove} className={cn(btn.danger, 'flex-1')}>
              <UserMinus size={14} /> {t('Remove')}
            </button>
          </div>
        )}
        {driver.phone && (
          <button type="button" onClick={invite.send} disabled={invite.state !== 'idle'} className={cn(btn.ghost, 'w-full')}>
            <Send size={14} />
            {invite.state === 'sent' ? t('Invite sent') : invite.state === 'sending' ? t('Sending…') : t('Invite to driver app')}
          </button>
        )}
      </div>
    </div>
  )
}

/** Masked SSN/EIN printed on this driver's settlements. Only the last four digits are ever sent or stored. */
function TaxIdEditor({ driver }: { driver: ApiDriver }) {
  const [kind, setKind] = useState<'ssn' | 'ein'>(driver.tax_id_type ?? 'ssn')
  const [last4, setLast4] = useState(driver.tax_id_last4 ?? '')
  const [saved, setSaved] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    if (last4 && !/^\d{4}$/.test(last4)) { setError(t('Enter exactly 4 digits.')); return }
    setBusy(true); setError(null)
    try {
      const r = await api.setDriverTaxId(driver.id, last4 ? kind : null, last4 || null)
      driver.tax_id_type = last4 ? kind : null
      driver.tax_id_last4 = last4 || null
      setSaved(r.tax_id_masked ?? t('Cleared'))
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }

  return (
    <div>
      <p className="eyebrow mb-2 px-1">{t('Tax ID on settlements')}</p>
      <Panel>
        <div className="p-4 space-y-2.5">
          <div className="flex gap-2">
            <select value={kind} onChange={e => setKind(e.target.value as 'ssn' | 'ein')}
              aria-label={t('Tax ID type')}
              className="h-9 rounded-lg border border-border bg-bg px-2 text-[14.5px] text-t-primary focus:border-accent/60 focus:outline-none">
              <option value="ssn">SSN</option>
              <option value="ein">EIN</option>
            </select>
            <input value={last4} onChange={e => { setLast4(e.target.value.replace(/\D/g, '').slice(0, 4)); setSaved(null) }}
              inputMode="numeric" maxLength={4} placeholder={t('Last 4 digits')} aria-label={t('Last 4 digits')}
              className="h-9 flex-1 min-w-0 rounded-lg border border-border bg-bg px-3 text-[14.5px] font-mono tracking-widest text-t-primary placeholder:text-subtle placeholder:font-sans placeholder:tracking-normal focus:border-accent/60 focus:outline-none" />
            <button onClick={save} disabled={busy} className={cn(btn.secondary, 'h-9 px-3 text-[14.5px]')}>
              {busy ? t('Saving…') : t('Save')}
            </button>
          </div>
          <p className="text-[13.5px] text-t-subtle">
            {error ? <span className="text-danger">{error}</span>
              : saved ? t('Saved. Settlements will show {id}.', { id: saved })
              : t('Only the last 4 digits are stored, and statements print them masked.')}
          </p>
        </div>
      </Panel>
    </div>
  )
}
