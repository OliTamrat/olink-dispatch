'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Plus, Pencil, Trash2, RotateCcw, Truck, Container, Search, RefreshCw, CheckCircle2, X } from 'lucide-react'
import { tone } from '@/lib/palette'
import { api, type ApiTruck, type ApiTrailer, type ApiDriver, type StaffRole } from '@/lib/api'
import { cn } from '@/lib/utils'
import { t, dateLocale } from '@/lib/i18n'
import SlideOut from '@/components/SlideOut'
import { PageHeader, Panel, StatRow, StatusDot, btn } from '@/components/ui'
import { ListCard, Toolbar, EmptyState, ErrorBanner, SkeletonRows, matches } from '@/components/ListKit'
import {
  TruckFormModal, TrailerFormModal, RemoveModal, FLEET_EDITORS, equipmentLabel, daysTo,
} from '@/components/FleetForms'

/**
 * Trucks and trailers: the carrier's equipment, who drives each truck, which
 * trailer is hooked to it, and when registration and the annual inspection
 * come due. Every value is what the carrier entered; nothing is filled in.
 */

type Tab = 'trucks' | 'trailers'
type Show = 'active' | 'removed'

type DueKey = 'past' | 'soon' | 'ok' | 'none'
function dueKey(iso: string | null | undefined): DueKey {
  const d = daysTo(iso)
  if (d === null) return 'none'
  if (d < 0) return 'past'
  if (d <= 30) return 'soon'
  return 'ok'
}
const fmtDay = (iso: string | null | undefined) =>
  iso ? new Date(iso.slice(0, 10) + 'T12:00:00').toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric', year: 'numeric' }) : '—'

function DueDot({ label, iso }: { label: string; iso: string | null | undefined }) {
  const k = dueKey(iso)
  const d = daysTo(iso)
  if (k === 'past') return <StatusDot color={tone.error} label={t('{what} overdue', { what: label })} />
  if (k === 'soon') return <StatusDot color={tone.warning} label={t('{what} in {n}d', { what: label, n: d ?? 0 })} />
  return null
}

const needsLook = (x: { registration_expiry?: string | null; inspection_due?: string | null }) =>
  ['past', 'soon'].includes(dueKey(x.registration_expiry)) || ['past', 'soon'].includes(dueKey(x.inspection_due))

const truckTitle = (x: ApiTruck) => [x.year, x.make, x.model].filter(Boolean).join(' ')
const trailerTitle = (x: ApiTrailer) => [x.length_ft ? `${x.length_ft}′` : null, x.trailer_type ? equipmentLabel(x.trailer_type) : null, x.make].filter(Boolean).join(' ')

export default function EquipmentPage() {
  const [trucks, setTrucks] = useState<ApiTruck[]>([])
  const [trailers, setTrailers] = useState<ApiTrailer[]>([])
  const [drivers, setDrivers] = useState<ApiDriver[]>([])
  const [role, setRole] = useState<StaffRole | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [tab, setTab] = useState<Tab>('trucks')
  const [show, setShow] = useState<Show>('active')
  const [query, setQuery] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [truckForm, setTruckForm] = useState<'add' | ApiTruck | null>(null)
  const [trailerForm, setTrailerForm] = useState<'add' | ApiTrailer | null>(null)
  const [removing, setRemoving] = useState<{ kind: Tab; id: string; unit: string } | null>(null)
  const [flash, setFlash] = useState<string | null>(null)
  const canEdit = !!role && FLEET_EDITORS.includes(role)

  const load = useCallback((silent = false) => {
    if (!silent) setLoading(true)
    // Trailers are newer than trucks; a server that can't list them yet still shows the trucks.
    Promise.allSettled([api.trucks(true), api.trailers(true)])
      .then(([tr, tl]) => {
        if (tr.status === 'fulfilled') setTrucks(tr.value)
        if (tl.status === 'fulfilled') setTrailers(tl.value)
        setFailed(tr.status === 'rejected' || tl.status === 'rejected')
      })
      .finally(() => setLoading(false))
    api.drivers().then(setDrivers).catch(() => {})
  }, [])

  useEffect(() => { load(); api.me().then(m => setRole(m.role)).catch(() => {}) }, [load])

  const activeTrucks = useMemo(() => trucks.filter(x => !x.archived_at), [trucks])
  const activeTrailers = useMemo(() => trailers.filter(x => !x.archived_at), [trailers])
  const removedCount = trucks.length - activeTrucks.length + trailers.length - activeTrailers.length
  const hookedTo = useMemo(() => {
    const m = new Map<string, ApiTrailer>()
    for (const tl of activeTrailers) if (tl.current_truck_id) m.set(tl.current_truck_id, tl)
    return m
  }, [activeTrailers])

  const truckRows = useMemo(() => trucks
    .filter(x => (show === 'removed') === !!x.archived_at)
    .filter(x => matches(query, x.unit_number, x.make, x.model, x.vin, x.plate, x.current_driver_name))
    .sort((a, b) => a.unit_number.localeCompare(b.unit_number, undefined, { numeric: true })), [trucks, show, query])

  const trailerRows = useMemo(() => trailers
    .filter(x => (show === 'removed') === !!x.archived_at)
    .filter(x => matches(query, x.unit_number, x.make, x.vin, x.plate, x.current_truck_unit, equipmentLabel(x.trailer_type)))
    .sort((a, b) => a.unit_number.localeCompare(b.unit_number, undefined, { numeric: true })), [trailers, show, query])

  const rows = tab === 'trucks' ? truckRows : trailerRows
  const total = tab === 'trucks' ? trucks.filter(x => (show === 'removed') === !!x.archived_at).length : trailers.filter(x => (show === 'removed') === !!x.archived_at).length

  const openTruck = tab === 'trucks' ? trucks.find(x => x.id === openId) ?? null : null
  const openTrailer = tab === 'trailers' ? trailers.find(x => x.id === openId) ?? null : null

  const dueSoon = [...activeTrucks, ...activeTrailers].filter(needsLook).length
  const noDriver = activeTrucks.filter(x => !x.current_driver_id).length

  function clearAll() { setQuery(''); setShow('active') }

  async function confirmRemove() {
    if (!removing) return
    if (removing.kind === 'trucks') await api.removeTruck(removing.id)
    else await api.removeTrailer(removing.id)
    setFlash(t('Unit {unit} was removed.', { unit: removing.unit }))
    setRemoving(null); setOpenId(null)
    load(true)
  }

  async function restore(kind: Tab, id: string, unit: string) {
    try {
      if (kind === 'trucks') await api.restoreTruck(id)
      else await api.restoreTrailer(id)
      setFlash(t('Unit {unit} is back.', { unit }))
      setOpenId(null)
      load(true)
    } catch (e) { setFlash((e as Error).message) }
  }

  return (
    <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1400px]">
      <PageHeader
        eyebrow={t('Fleet')}
        title={t('Trucks & trailers')}
        subtitle={loading && trucks.length === 0
          ? t('Loading your equipment.')
          : t('{a} trucks and {b} trailers. Registration and inspection dates coming up in 30 days are flagged.', { a: activeTrucks.length, b: activeTrailers.length })}
        right={<>
          <button type="button" onClick={() => load(false)} disabled={loading} className={btn.secondary} aria-label={t('Refresh')}>
            <RefreshCw size={14} className={cn(loading && 'animate-spin')} /> {t('Refresh')}
          </button>
          {canEdit && (
            <button type="button" onClick={() => (tab === 'trucks' ? setTruckForm('add') : setTrailerForm('add'))} className={btn.primary}>
              <Plus size={15} /> {tab === 'trucks' ? t('Add truck') : t('Add trailer')}
            </button>
          )}
        </>}
      />

      <StatRow items={[
        { value: activeTrucks.length, label: t('trucks') },
        { value: activeTrailers.length, label: t('trailers') },
        { value: noDriver, label: t('trucks with no driver'), color: noDriver ? tone.warning : undefined },
        { value: dueSoon, label: t('dates due within 30 days'), color: dueSoon ? tone.warning : undefined },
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
          <ErrorBanner title={t('Equipment didn’t load')} body={t('The server didn’t answer. What you see may be out of date.')} onRetry={() => load(false)} />
        </div>
      )}

      <Toolbar
        className="mt-7 mb-3"
        chips={{
          items: [
            { key: 'trucks', label: t('Trucks'), count: activeTrucks.length },
            { key: 'trailers', label: t('Trailers'), count: activeTrailers.length },
          ],
          value: tab,
          onChange: k => { setTab(k as Tab); setOpenId(null) },
          label: t('Trucks or trailers'),
        }}
        search={{ value: query, onChange: setQuery, placeholder: tab === 'trucks' ? t('Search unit, driver, VIN, plate') : t('Search unit, truck, VIN, plate') }}
        filters={removedCount ? [{
          key: 'show', label: t('Show'), value: show, onChange: v => setShow(v as Show), options: [
            { value: 'active', label: t('In service') },
            { value: 'removed', label: t('Removed') },
          ],
        }] : []}
        onClear={clearAll}
        shown={rows.length}
        total={total}
      />

      <ListCard ariaLabel={tab === 'trucks' ? t('Trucks') : t('Trailers')}>
        {loading && trucks.length === 0 && trailers.length === 0 ? <SkeletonRows n={5} /> : rows.length === 0 ? (
          total === 0 && show === 'active'
            ? <EmptyState
                icon={tab === 'trucks' ? Truck : Container}
                title={tab === 'trucks' ? t('No trucks yet') : t('No trailers yet')}
                body={canEdit ? t('Add one with just a unit number. VIN, plate and dates can come later.') : t('Equipment your office adds shows up here.')}
              />
            : <EmptyState icon={Search} title={t('Nothing matches')} body={t('Clear the search to see everything.')} onClear={clearAll} />
        ) : (
          <div>
            {tab === 'trucks'
              ? truckRows.map(x => (
                  <EquipRow
                    key={x.id}
                    active={openId === x.id}
                    onOpen={() => setOpenId(x.id)}
                    icon={Truck}
                    unit={x.unit_number}
                    title={truckTitle(x)}
                    line={[x.current_driver_name ?? t('No driver'), hookedTo.get(x.id) ? t('Trailer {unit}', { unit: hookedTo.get(x.id)!.unit_number }) : null].filter(Boolean).join(' · ')}
                    plate={x.plate ? `${x.plate}${x.plate_state ? ` · ${x.plate_state}` : ''}` : null}
                    reg={x.registration_expiry}
                    insp={x.inspection_due}
                    removed={!!x.archived_at}
                  />
                ))
              : trailerRows.map(x => (
                  <EquipRow
                    key={x.id}
                    active={openId === x.id}
                    onOpen={() => setOpenId(x.id)}
                    icon={Container}
                    unit={x.unit_number}
                    title={trailerTitle(x)}
                    line={x.current_truck_unit ? t('Hooked to unit {unit}', { unit: x.current_truck_unit }) : t('Not hooked')}
                    plate={x.plate ? `${x.plate}${x.plate_state ? ` · ${x.plate_state}` : ''}` : null}
                    reg={x.registration_expiry}
                    insp={x.inspection_due}
                    removed={!!x.archived_at}
                  />
                ))}
          </div>
        )}
      </ListCard>

      <SlideOut
        open={!!openTruck || !!openTrailer}
        onClose={() => setOpenId(null)}
        title={openTruck ? t('Unit {unit}', { unit: openTruck.unit_number }) : openTrailer ? t('Unit {unit}', { unit: openTrailer.unit_number }) : ''}
        subtitle={openTruck ? truckTitle(openTruck) || t('Truck') : openTrailer ? trailerTitle(openTrailer) || t('Trailer') : undefined}
      >
        {openTruck && (
          <Detail
            removed={!!openTruck.archived_at}
            canEdit={canEdit}
            onEdit={() => setTruckForm(openTruck)}
            onRemove={() => setRemoving({ kind: 'trucks', id: openTruck.id, unit: openTruck.unit_number })}
            onRestore={() => restore('trucks', openTruck.id, openTruck.unit_number)}
            sections={[
              { title: t('Assignment'), rows: [
                [t('Driver'), openTruck.current_driver_name ?? t('No driver')],
                [t('Trailer'), hookedTo.get(openTruck.id) ? t('Unit {unit}', { unit: hookedTo.get(openTruck.id)!.unit_number }) : '—'],
                [t('ELD'), openTruck.eld_provider ? openTruck.eld_provider.toUpperCase() : '—'],
              ] },
              { title: t('Truck'), rows: [
                [t('Year, make, model'), truckTitle(openTruck) || '—'],
                [t('VIN'), openTruck.vin ?? '—', true],
                [t('Plate'), openTruck.plate ? `${openTruck.plate}${openTruck.plate_state ? ` · ${openTruck.plate_state}` : ''}` : '—', true],
              ] },
              { title: t('Dates'), rows: [
                [t('Registration expires'), <DateCell key="r" iso={openTruck.registration_expiry} />],
                [t('Annual inspection due'), <DateCell key="i" iso={openTruck.inspection_due} />],
              ] },
            ]}
            notes={openTruck.notes ?? null}
          />
        )}
        {openTrailer && (
          <Detail
            removed={!!openTrailer.archived_at}
            canEdit={canEdit}
            onEdit={() => setTrailerForm(openTrailer)}
            onRemove={() => setRemoving({ kind: 'trailers', id: openTrailer.id, unit: openTrailer.unit_number })}
            onRestore={() => restore('trailers', openTrailer.id, openTrailer.unit_number)}
            sections={[
              { title: t('Assignment'), rows: [
                [t('Hooked to truck'), openTrailer.current_truck_unit ? t('Unit {unit}', { unit: openTrailer.current_truck_unit }) : t('Not hooked')],
              ] },
              { title: t('Trailer'), rows: [
                [t('Type'), equipmentLabel(openTrailer.trailer_type)],
                [t('Length'), openTrailer.length_ft ? `${openTrailer.length_ft} ft` : '—'],
                [t('Year and make'), [openTrailer.year, openTrailer.make].filter(Boolean).join(' ') || '—'],
                [t('VIN'), openTrailer.vin ?? '—', true],
                [t('Plate'), openTrailer.plate ? `${openTrailer.plate}${openTrailer.plate_state ? ` · ${openTrailer.plate_state}` : ''}` : '—', true],
              ] },
              { title: t('Dates'), rows: [
                [t('Registration expires'), <DateCell key="r" iso={openTrailer.registration_expiry} />],
                [t('Annual inspection due'), <DateCell key="i" iso={openTrailer.inspection_due} />],
              ] },
            ]}
            notes={openTrailer.notes}
          />
        )}
      </SlideOut>

      <TruckFormModal
        open={truckForm !== null}
        onClose={() => setTruckForm(null)}
        truck={truckForm && truckForm !== 'add' ? truckForm : null}
        drivers={drivers}
        onSaved={x => { setTruckForm(null); setFlash(t('Unit {unit} saved.', { unit: x.unit_number })); load(true) }}
      />
      <TrailerFormModal
        open={trailerForm !== null}
        onClose={() => setTrailerForm(null)}
        trailer={trailerForm && trailerForm !== 'add' ? trailerForm : null}
        trucks={trucks}
        onSaved={x => { setTrailerForm(null); setFlash(t('Unit {unit} saved.', { unit: x.unit_number })); load(true) }}
      />
      <RemoveModal
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={t('Remove unit {unit}?', { unit: removing?.unit ?? '' })}
        body={removing?.kind === 'trucks'
          ? t('The driver is unhooked from it and it stops showing in truck lists. Use this for a truck you sold or no longer run.')
          : t('It’s unhooked from its truck and stops showing in trailer lists. Use this for a trailer you sold or returned.')}
        confirmLabel={t('Remove')}
        onConfirm={confirmRemove}
      />
    </div>
  )
}

function DateCell({ iso }: { iso: string | null | undefined }) {
  const k = dueKey(iso)
  const d = daysTo(iso)
  return (
    <span className="inline-flex items-center gap-2">
      {fmtDay(iso)}
      {k === 'past' && <StatusDot color={tone.error} label={t('Overdue')} />}
      {k === 'soon' && <StatusDot color={tone.warning} label={t('{n} days', { n: d ?? 0 })} />}
    </span>
  )
}

function EquipRow({ active, onOpen, icon: Icon, unit, title, line, plate, reg, insp, removed }: {
  active: boolean; onOpen: () => void; icon: typeof Truck; unit: string; title: string; line: string
  plate: string | null; reg: string | null | undefined; insp: string | null | undefined; removed: boolean
}) {
  const flags = !removed && (dueKey(reg) === 'past' || dueKey(reg) === 'soon' || dueKey(insp) === 'past' || dueKey(insp) === 'soon')
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen() } }}
      className={cn(
        'border-t border-border first:border-t-0 cursor-pointer hover:bg-raised/70 transition-colors focus:outline-none focus-visible:bg-raised',
        active && 'bg-raised/70 shadow-[inset_2px_0_0_rgb(var(--accent))]',
      )}
    >
      <div className="grid grid-cols-[40px_minmax(0,1fr)_auto] md:grid-cols-[40px_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1.3fr)] gap-3 md:gap-4 px-4 md:px-5 py-3 items-center">
        <span className={cn('w-10 h-10 rounded-xl grid place-items-center border border-border', removed ? 'text-t-subtle' : 'text-accent bg-accent/[0.06]')}>
          <Icon size={17} />
        </span>
        <div className="min-w-0">
          <p className={cn('truncate text-[15.5px] font-medium', removed ? 'text-t-muted' : 'text-t-primary')}>
            <span className="font-mono">{unit}</span>{title && <span className="text-t-subtle font-normal"> · {title}</span>}
          </p>
          <p className="truncate text-[13.5px] text-t-subtle mt-0.5">{line}</p>
          {flags && (
            <div className="md:hidden flex flex-wrap gap-x-3 gap-y-1 mt-1.5">
              <DueDot label={t('Registration')} iso={reg} />
              <DueDot label={t('Inspection')} iso={insp} />
            </div>
          )}
        </div>
        <p className="hidden md:block font-mono text-[13.5px] text-t-muted truncate">{plate ?? <span className="font-sans text-t-subtle">{t('No plate on file')}</span>}</p>
        <div className="hidden md:flex flex-col items-start gap-0.5 min-w-0">
          {removed
            ? <span className="text-[13.5px] text-t-subtle">{t('Removed')}</span>
            : flags
              ? <><DueDot label={t('Registration')} iso={reg} /><DueDot label={t('Inspection')} iso={insp} /></>
              : <span className="text-[13.5px] text-t-subtle">{reg || insp ? t('Dates OK') : t('No dates on file')}</span>}
        </div>
        <span className="md:hidden text-[13px] text-t-subtle">{removed ? t('Removed') : ''}</span>
      </div>
    </div>
  )
}

function Detail({ sections, notes, removed, canEdit, onEdit, onRemove, onRestore }: {
  sections: { title: string; rows: [string, React.ReactNode, boolean?][] }[]
  notes: string | null
  removed: boolean
  canEdit: boolean
  onEdit: () => void
  onRemove: () => void
  onRestore: () => void
}) {
  return (
    <div className="flex flex-col min-h-full">
      <div className="px-6 pt-6 pb-2 space-y-5 flex-1">
        {removed && (
          <div className="rounded-xl border border-border bg-raised/50 px-4 py-3">
            <p className="text-[14.5px] text-t-muted">{t('This unit was removed. Restore it to put it back in service.')}</p>
          </div>
        )}
        {sections.map(sec => (
          <div key={sec.title}>
            <p className="eyebrow mb-2 px-1">{sec.title}</p>
            <Panel>
              {sec.rows.map(([label, value, mono]) => (
                <div key={label} className="flex items-baseline justify-between gap-4 px-4 py-3">
                  <dt className="text-[14.5px] text-t-subtle shrink-0">{label}</dt>
                  <dd className={cn('text-[15px] text-t-primary text-right min-w-0 break-words', mono && 'font-mono text-[14px]')}>{value}</dd>
                </div>
              ))}
            </Panel>
          </div>
        ))}
        {notes && (
          <div>
            <p className="eyebrow mb-2 px-1">{t('Notes')}</p>
            <Panel><p className="px-4 py-3 text-[14.5px] text-t-muted whitespace-pre-wrap">{notes}</p></Panel>
          </div>
        )}
      </div>
      {canEdit && (
        <div className="sticky bottom-0 border-t border-border bg-bg/95 backdrop-blur px-6 py-4 flex gap-2">
          {removed ? (
            <button type="button" onClick={onRestore} className={cn(btn.primary, 'flex-1')}><RotateCcw size={14} /> {t('Restore')}</button>
          ) : (
            <>
              <button type="button" onClick={onEdit} className={cn(btn.secondary, 'flex-1')}><Pencil size={14} /> {t('Edit')}</button>
              <button type="button" onClick={onRemove} className={cn(btn.danger, 'flex-1')}><Trash2 size={14} /> {t('Remove')}</button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
