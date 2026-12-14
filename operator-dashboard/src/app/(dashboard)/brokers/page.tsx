'use client'

/**
 * Brokers: everyone the carrier books loads with. Saved brokers carry the
 * office's own record (verified or blocked, terms, billing email), an FMCSA
 * check from FMCSA's registry and days to pay from real invoices. Brokers seen
 * on loads but not saved yet show beside them, ready to save. Nothing here is
 * estimated: with no FMCSA key on the server the check says so, and days to
 * pay stays empty until an invoice is paid.
 *
 * If the broker records can't be read (an older server), the page falls back
 * to grouping the loads by broker, as it did before.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Search, Handshake, ChevronRight, RefreshCw, Pencil, BadgeCheck, Ban, Undo2, Trash2, Plus, Bookmark } from 'lucide-react'
import { api, type ApiBroker, type ApiLoad, type BrokerList, type StaffRole } from '@/lib/api'
import { t, dateLocale } from '@/lib/i18n'
import { brokerInitials, brokerName, cn } from '@/lib/utils'
import { tone } from '@/lib/palette'
import SlideOut from '@/components/SlideOut'
import { PageHeader, Panel, SectionLabel, StatRow, btn } from '@/components/ui'
import { Fact, LoadRow, money, perMile, rpmOf } from '@/components/v5'
import { ListCard, Toolbar, Chips, GroupHeader, EmptyState, ErrorBanner, SkeletonRows, dateWindowOptions, inWindow, matches } from '@/components/ListKit'
import { RemoveModal } from '@/components/FleetForms'
import {
  BROKER_EDITORS, BlockBrokerModal, BrokerFormModal, FmcsaPanel, FmcsaPill, PreferredPill, VerificationPill, VerifyBrokerModal, fmcsaTone,
} from '@/components/Brokers'

type Broker = {
  key: string
  name: string
  email: string | null
  /** The saved record, or null for a broker only seen on loads. */
  saved: ApiBroker | null
  loads: ApiLoad[]
  revenue: number
  open: number
  /** Delivered loads with no rate on file: they can't be billed until someone adds it. */
  noRate: number
  rpm: number | null
  last: string | null
}

const DONE = new Set(['delivered', 'cancelled'])

function tally(key: string, name: string, email: string | null, saved: ApiBroker | null, loads: ApiLoad[]): Broker {
  const sorted = [...loads].sort((x, y) => y.created_at.localeCompare(x.created_at))
  return {
    key, name, email, saved,
    loads: sorted,
    revenue: loads.reduce((s, l) => s + (l.rate ?? 0), 0),
    open: loads.filter(l => !DONE.has(l.status)).length,
    noRate: loads.filter(l => l.status === 'delivered' && !l.rate).length,
    rpm: rpmOf(loads),
    last: sorted[0]?.created_at ?? saved?.stats.last_load_at ?? null,
  }
}

/** Saved brokers first-class, plus the names on loads nobody saved yet. */
function fromList(list: BrokerList, loads: ApiLoad[]): Broker[] {
  const byId = new Map(loads.map(l => [l.id, l]))
  const pick = (ids?: string[]) => (ids ?? []).map(id => byId.get(id)).filter((l): l is ApiLoad => !!l)
  return [
    ...list.brokers.map(b => tally('b:' + b.id, b.company_name, b.email, b, pick(b.load_ids))),
    ...list.unsaved.map(u => tally(
      'u:' + u.key,
      u.company_name || (u.email ? brokerName(u.email) : '') || t('Unnamed broker'),
      u.email, null, pick(u.load_ids),
    )),
  ]
}

/** Older servers: group the loads by broker email or name. */
function fromLoads(loads: ApiLoad[]): Broker[] {
  const by = new Map<string, { name: string; email: string | null; loads: ApiLoad[] }>()
  for (const l of loads) {
    const email = l.broker_email?.trim().toLowerCase() || null
    const name = l.broker_name?.trim() || (email ? brokerName(email) : '')
    const key = email ?? name.toLowerCase()
    if (!key) continue
    const g = by.get(key) ?? { name, email, loads: [] }
    if (!g.name && name) g.name = name
    g.loads.push(l)
    by.set(key, g)
  }
  return Array.from(by, ([key, g]) => tally('u:' + key, g.name || t('Unnamed broker'), g.email, null, g.loads))
}

const isBlocked = (b: Broker) => !!b.saved && (b.saved.is_blocked || b.saved.verification_status === 'blocked')
/** Saved and not blocked, but FMCSA hasn't said it's fine (never checked, or a warning). */
const needsCheck = (b: Broker) => !!b.saved && !isBlocked(b) && b.saved.fmcsa?.status !== 'ok'

type ChipKey = 'all' | 'saved' | 'unsaved' | 'check' | 'blocked' | 'open'
const CHIP_LABEL: Record<ChipKey, string> = {
  all: 'All', saved: 'Saved', unsaved: 'Not saved', check: 'Needs a check', blocked: 'Blocked', open: 'With open loads',
}
const CHIP_TEST: Record<ChipKey, (b: Broker) => boolean> = {
  all: () => true,
  saved: b => !!b.saved,
  unsaved: b => !b.saved,
  check: needsCheck,
  blocked: isBlocked,
  open: b => b.open > 0,
}
type SortKey = 'smart' | 'revenue' | 'name' | 'loads' | 'last' | 'rpm' | 'owed'
type Group = 'open' | 'past'
const GROUP_LABEL: Record<Group, string> = { open: 'Working with now', past: 'No open loads' }
const GROUP_COLOR: Record<Group, string> = { open: tone.accent, past: tone.muted }
const groupOf = (b: Broker): Group => (b.open > 0 ? 'open' : 'past')
const initialsOf = (b: Broker) => (b.email ? brokerInitials(b.email) : b.name.slice(0, 2).toUpperCase())
const daysToPay = (b: Broker) => b.saved?.stats.avg_days_to_pay ?? null

export default function BrokersPage() {
  const [loads, setLoads] = useState<ApiLoad[] | null>(null)
  const [list, setList] = useState<BrokerList | null>(null)
  /** True when the server has no broker records to give (older server): loads only. */
  const [loadsOnly, setLoadsOnly] = useState(false)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [role, setRole] = useState<StaffRole | null>(null)
  const [q, setQ] = useState('')
  const [chip, setChip] = useState<ChipKey>('all')
  const [when, setWhen] = useState('')
  const [sort, setSort] = useState<SortKey>('smart')
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [form, setForm] = useState<{ broker?: ApiBroker; seed?: { company_name: string; email: string | null } } | null>(null)
  const [blocking, setBlocking] = useState<ApiBroker | null>(null)
  const [verifying, setVerifying] = useState<ApiBroker | null>(null)
  const [removing, setRemoving] = useState<ApiBroker | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const load = useCallback(() => {
    setLoading(true)
    Promise.allSettled([api.loads(), api.brokers()])
      .then(([l, b]) => {
        if (l.status === 'fulfilled') setLoads(l.value)
        if (b.status === 'fulfilled' && Array.isArray(b.value?.brokers)) { setList(b.value); setLoadsOnly(false) }
        else setLoadsOnly(true)
        setFailed(l.status === 'rejected')
      })
      .finally(() => setLoading(false))
  }, [])
  useEffect(() => { load() }, [load])
  useEffect(() => { api.me().then(m => setRole(m.role)).catch(() => {}) }, [])
  // A link like /brokers?broker=<id> (from a load) opens that broker.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('broker')
    if (id) setOpenKey('b:' + id)
  }, [])

  const canEdit = !loadsOnly && !!role && BROKER_EDITORS.includes(role)
  const ready = list?.fmcsa_ready ?? false

  const brokers = useMemo(() => {
    if (!loads) return []
    return list && !loadsOnly ? fromList(list, loads) : fromLoads(loads)
  }, [list, loads, loadsOnly])
  const open = useMemo(() => brokers.find(b => b.key === openKey) ?? null, [brokers, openKey])

  // Everything but the chip, so the chip counts answer "how many of these are…?".
  const narrowed = useMemo(() => brokers.filter(b =>
    inWindow(b.last, when) &&
    matches(q, b.name, b.email, b.saved?.mc_number, b.saved?.contact_name),
  ), [brokers, q, when])

  const counts = useMemo(() => Object.fromEntries(
    (Object.keys(CHIP_LABEL) as ChipKey[]).map(k => [k, narrowed.filter(CHIP_TEST[k]).length]),
  ) as Record<ChipKey, number>, [narrowed])

  const shown = useMemo(() => {
    const out = narrowed.filter(CHIP_TEST[chip])
    const byRevenue = (a: Broker, b: Broker) => b.revenue - a.revenue
    const by: Record<SortKey, (a: Broker, b: Broker) => number> = {
      smart:   (a, b) => (groupOf(a) === groupOf(b) ? 0 : groupOf(a) === 'open' ? -1 : 1) || byRevenue(a, b),
      revenue: byRevenue,
      name:    (a, b) => a.name.localeCompare(b.name),
      loads:   (a, b) => b.loads.length - a.loads.length || byRevenue(a, b),
      last:    (a, b) => (b.last ?? '').localeCompare(a.last ?? ''),
      rpm:     (a, b) => (b.rpm ?? -1) - (a.rpm ?? -1),
      owed:    (a, b) => (b.saved?.stats.owed ?? 0) - (a.saved?.stats.owed ?? 0) || byRevenue(a, b),
    }
    return [...out].sort(by[sort])
  }, [narrowed, chip, sort])

  const date = (iso: string | null) => iso ? new Date(iso).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' }) : '—'
  const withOpen = brokers.filter(b => b.open > 0).length
  const owed = brokers.reduce((s, b) => s + (b.saved?.stats.owed ?? 0), 0)
  const overdue = brokers.reduce((s, b) => s + (b.saved?.stats.overdue ?? 0), 0)
  // Days to pay across every paid invoice, weighted by how many each broker paid.
  const paid = brokers.reduce((s, b) => s + (b.saved?.stats.avg_days_to_pay != null ? b.saved.stats.paid_invoices : 0), 0)
  const avgPay = paid
    ? brokers.reduce((s, b) => s + (b.saved?.stats.avg_days_to_pay != null ? b.saved.stats.avg_days_to_pay * b.saved.stats.paid_invoices : 0), 0) / paid
    : null
  const shownRevenue = shown.reduce((s, b) => s + b.revenue, 0)

  function clearAll() { setChip('all'); setWhen(''); setQ('') }

  /** Put a changed broker in the list without reloading everything. */
  function upsert(b: ApiBroker) {
    setList(prev => {
      if (!prev) return prev
      const had = prev.brokers.some(x => x.id === b.id)
      const old = prev.brokers.find(x => x.id === b.id)
      const merged = { ...b, load_ids: b.load_ids ?? old?.load_ids }
      return { ...prev, brokers: had ? prev.brokers.map(x => (x.id === b.id ? merged : x)) : [merged, ...prev.brokers] }
    })
  }

  async function act(key: string, run: () => Promise<ApiBroker>) {
    setBusy(key); setActionError(null)
    try { upsert(await run()) }
    catch (e) { setActionError((e as Error).message) }
    finally { setBusy(null) }
  }

  function closePanel() {
    setOpenKey(null); setActionError(null)
    if (window.location.search.includes('broker=')) window.history.replaceState(null, '', window.location.pathname)
  }

  // Group headers only when the order is the grouped one.
  const rows: ({ kind: 'group'; g: Group; n: number } | { kind: 'broker'; b: Broker })[] = []
  let last = ''
  for (const b of shown) {
    const g = groupOf(b)
    if (sort === 'smart' && g !== last) { rows.push({ kind: 'group', g, n: shown.filter(x => groupOf(x) === g).length }); last = g }
    rows.push({ kind: 'broker', b })
  }

  const chips = (Object.keys(CHIP_LABEL) as ChipKey[])
    .filter(k => k === 'all' || k === chip || (counts[k] > 0 && (!loadsOnly || k === 'open')))
    .map(k => ({ key: k, label: t(CHIP_LABEL[k]) /* i18n-ok */, count: counts[k] }))

  const subtitle = loads === null
    ? t('Everyone you book loads with: their FMCSA check, how fast they pay and their loads.')
    : brokers.length === 1
      ? t('1 broker you have booked loads with, {open} with loads open now.', { open: withOpen })
      : t('{n} brokers you have booked loads with, {open} with loads open now.', { n: brokers.length, open: withOpen })

  const s = open?.saved ?? null
  const openBlocked = open ? isBlocked(open) : false

  return (
    <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1400px]">
      <PageHeader
        eyebrow={t('Dispatch')}
        title={t('Brokers')}
        subtitle={subtitle}
        right={
          <div className="flex items-center gap-2">
            <button type="button" onClick={load} disabled={loading} className={btn.secondary} aria-label={t('Refresh brokers')}>
              <RefreshCw size={14} className={cn(loading && 'animate-spin')} /> <span className="hidden sm:inline">{t('Refresh')}</span>
            </button>
            {canEdit && (
              <button type="button" onClick={() => setForm({})} className={btn.primary}>
                <Plus size={15} /> {t('Add broker')}
              </button>
            )}
          </div>
        }
      />

      <StatRow items={[
        { value: brokers.length, label: brokers.length === 1 ? t('broker') : t('brokers') },
        { value: withOpen, label: t('with open loads') },
        { value: loadsOnly ? '—' : money(owed), label: overdue > 0 ? t('owed, {amount} overdue', { amount: money(overdue) }) : t('owed to you') },
        { value: avgPay != null ? t('{n} days', { n: Math.round(avgPay) }) : '—', label: t('average days to pay') },
      ]} />

      {failed && (
        <div className="mt-6">
          <ErrorBanner
            title={t('Brokers didn’t load')}
            body={loads ? t('The server didn’t answer. What you see may be out of date.') : undefined}
            onRetry={load}
          />
        </div>
      )}

      {!(failed && loads === null) && (<>
        <Toolbar
          className="mt-7 mb-3"
          search={{ value: q, onChange: setQ, placeholder: t('Search brokers, MC or contact') }}
          filters={[
            { key: 'when', label: t('Last load'), value: when, onChange: setWhen, options: dateWindowOptions().filter(o => o.value !== 'next7') },
          ]}
          sort={{ value: sort, onChange: v => setSort(v as SortKey), options: [
            { value: 'smart', label: t('Open loads first, then booked') },
            { value: 'revenue', label: t('Booked with them, highest first') },
            ...(loadsOnly ? [] : [{ value: 'owed', label: t('Owed to you, highest first') }]),
            { value: 'loads', label: t('Most loads first') },
            { value: 'last', label: t('Last load, newest first') },
            { value: 'rpm', label: t('Per mile, highest first') },
            { value: 'name', label: t('Name, A to Z') },
          ] }}
          onClear={clearAll}
          shown={shown.length}
          total={brokers.length}
        />

        <ListCard
          title={t('All brokers')}
          ariaLabel={t('All brokers')}
          right={brokers.length > 0 ? <Chips items={chips} value={chip} onChange={k => setChip(k as ChipKey)} label={t('Filter brokers')} /> : undefined}
        >
          {loads === null ? <SkeletonRows n={6} /> : shown.length === 0 ? (
            brokers.length === 0
              ? <EmptyState icon={Handshake} title={t('No brokers yet')} body={t('They appear here once a load is booked with them, or when you add one.')} />
              : <EmptyState icon={Search} title={t('Nothing matches')} body={t('No broker matches that search.')} onClear={clearAll} />
          ) : (
            <>
              <div className={cn('hidden md:grid gap-4 px-5 py-3 border-b border-border', COLS)}>
                {['Broker', 'Status', 'Loads', 'Days to pay', 'Booked with them', ''].map((h, i) => (
                  <p key={i} className={cn('eyebrow', i >= 2 && i <= 4 && 'text-right')}>{h && t(h) /* i18n-ok */}</p>
                ))}
              </div>
              <div>
                {rows.map(r => r.kind === 'group'
                  ? <GroupHeader key={'g' + r.g} label={t(GROUP_LABEL[r.g]) /* i18n-ok */} count={r.n} color={GROUP_COLOR[r.g]} />
                  : <BrokerRow key={r.b.key} b={r.b} date={date} loadsOnly={loadsOnly} active={openKey === r.b.key} onOpen={() => { setOpenKey(r.b.key); setActionError(null) }} />)}
              </div>
            </>
          )}

          {brokers.length > 0 && (
            <div className="px-5 py-3 border-t border-border flex flex-wrap items-center justify-between gap-3 text-[14px] text-t-subtle">
              <p>
                {shown.length === brokers.length
                  ? (brokers.length === 1 ? t('1 broker') : t('{n} brokers', { n: brokers.length }))
                  : t('{shown} of {n} brokers', { shown: shown.length, n: brokers.length })}
              </p>
              <p>
                {t('Booked with these')} <span className="text-t-muted tabular-nums">{money(shownRevenue)}</span>
              </p>
            </div>
          )}
        </ListCard>

        {loadsOnly && loads !== null && (
          <p className="mt-3 text-[13.5px] text-t-subtle">
            {t('Broker records didn’t load, so this list is built from your loads. Saving brokers and FMCSA checks come back when they load.')}
          </p>
        )}
        {!loadsOnly && list && !ready && (
          <p className="mt-3 text-[13.5px] text-t-subtle">
            {t('FMCSA checks need a free FMCSA web key on the server. Until it is added, checks can’t run.')}
          </p>
        )}
      </>)}

      <SlideOut open={!!open} onClose={closePanel} title={open?.name ?? ''} subtitle={(s?.mc_number ? `MC ${s.mc_number}` : null) ?? open?.email ?? undefined} width="w-full sm:w-[480px]">
        {open && (
          <div className="px-5 sm:px-6 pt-5 pb-8">
            {s ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <VerificationPill v={s.verification_status} blocked={openBlocked} />
                {s.is_preferred && <PreferredPill />}
              </div>
            ) : !loadsOnly && (
              <div className="rounded-[14px] border border-border px-4 py-3.5">
                <p className="text-[15px] text-t-primary font-medium">{t('Not saved yet')}</p>
                <p className="mt-1 text-[14px] text-t-muted">{t('Save this broker to check them with FMCSA, set their terms and billing email, and track how fast they pay.')}</p>
                {canEdit && (
                  <button type="button" onClick={() => setForm({ seed: { company_name: open.name, email: open.email } })} className={cn(btn.primary, 'mt-3 h-[38px] px-4 text-[14.5px]')}>
                    <Bookmark size={14} /> {t('Save this broker')}
                  </button>
                )}
              </div>
            )}
            {s && openBlocked && s.block_reason && (
              <p className="mt-2.5 text-[14px] text-danger">{t('Blocked: {reason}', { reason: s.block_reason })}</p>
            )}

            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <Fact label={t('Booked with them')} value={money(open.revenue)} />
              <Fact label={t('Average rate per mile')} value={open.rpm ? perMile(open.rpm) : '—'} />
              {s ? (<>
                <Fact label={t('Days to pay')} value={s.stats.avg_days_to_pay != null ? t('{n} days', { n: Math.round(s.stats.avg_days_to_pay) }) : '—'} />
                <Fact label={t('Owed to you')} value={s.stats.overdue > 0
                  ? <>{money(s.stats.owed)} <span className="text-[12.5px] font-medium text-danger">{t('{amount} overdue', { amount: money(s.stats.overdue) })}</span></>
                  : money(s.stats.owed)} />
              </>) : (<>
                <Fact label={t('Loads')} value={open.loads.length} />
                <Fact label={t('Last load')} value={date(open.last)} />
              </>)}
            </div>
            {s && s.stats.avg_days_to_pay == null && (
              <p className="mt-2 text-[13px] text-t-subtle">{t('Days to pay shows once one of their invoices is paid.')}</p>
            )}
            {open.noRate > 0 && (
              <p className="mt-3 text-[14px] text-warning">
                {open.noRate === 1 ? t('1 delivered load has no rate on file.') : t('{n} delivered loads have no rate on file.', { n: open.noRate })}
              </p>
            )}

            {s && (<>
              <SectionLabel className="mt-6">{t('FMCSA check')}</SectionLabel>
              <FmcsaPanel
                fmcsa={s.fmcsa}
                ready={ready}
                hasNumber={!!(s.mc_number || s.dot_number)}
                canCheck={canEdit}
                checking={busy === 'check'}
                onCheck={() => act('check', () => api.checkBroker(s.id))}
              />

              <SectionLabel className="mt-6">{t('Details')}</SectionLabel>
              <Panel>
                <dl className="divide-y divide-border">
                  <Detail label={t('Payment terms')} value={s.payment_terms != null ? t('{n} days', { n: s.payment_terms }) : null} />
                  <Detail label={t('Contact')} value={s.contact_name} />
                  <Detail label={t('Load email')} value={s.email} />
                  <Detail label={t('Phone')} value={s.phone} />
                  <Detail label={t('Billing email')} value={s.billing_email} />
                  <Detail label={t('Billing address')} value={s.billing_address} />
                  <Detail label={t('USDOT number')} value={s.dot_number} />
                  <Detail label={t('Email domains')} value={s.domains.length ? s.domains.join(', ') : null} />
                  {s.notes && <Detail label={t('Notes')} value={s.notes} />}
                </dl>
              </Panel>

              {canEdit && (
                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" onClick={() => setForm({ broker: s })} className={cn(btn.secondary, 'h-[38px] px-4 text-[14.5px]')}>
                    <Pencil size={14} /> {t('Edit')}
                  </button>
                  {openBlocked ? (
                    <button type="button" disabled={busy === 'unblock'} onClick={() => act('unblock', () => api.editBroker(s.id, { verification_status: 'pending' }))} className={cn(btn.secondary, 'h-[38px] px-4 text-[14.5px]')}>
                      <Undo2 size={14} /> {t('Unblock')}
                    </button>
                  ) : (<>
                    {s.verification_status !== 'verified' && (
                      <button type="button" onClick={() => setVerifying(s)} className={cn(btn.ghost, 'h-[38px] px-4 text-[14.5px]')}>
                        <BadgeCheck size={14} /> {t('Mark verified')}
                      </button>
                    )}
                    <button type="button" onClick={() => setBlocking(s)} className={cn(btn.danger, 'h-[38px] px-4 text-[14.5px]')}>
                      <Ban size={14} /> {t('Block')}
                    </button>
                  </>)}
                  <button type="button" onClick={() => setRemoving(s)} className={cn(btn.secondary, 'h-[38px] px-3 text-[14.5px]')} aria-label={t('Remove broker')}>
                    <Trash2 size={14} />
                  </button>
                </div>
              )}
              {s.verification_status === 'verified' && s.verified_at && !openBlocked && (
                <p className="mt-2 text-[13px] text-t-subtle">{t('Verified {date}', { date: date(s.verified_at) })}</p>
              )}
            </>)}
            {actionError && <p role="alert" className="mt-3 text-[14px] text-danger">{actionError}</p>}

            <SectionLabel className="mt-6">{t('Their loads')}</SectionLabel>
            {open.loads.length
              ? <Panel>{open.loads.map(l => <LoadRow key={l.id} load={l} />)}</Panel>
              : <p className="text-[14px] text-t-subtle">{t('No loads with this broker yet.')}</p>}
          </div>
        )}
      </SlideOut>

      <BrokerFormModal
        open={!!form}
        onClose={() => setForm(null)}
        broker={form?.broker ?? null}
        seed={form?.seed ?? null}
        ready={ready}
        onSaved={b => {
          const wasNew = !form?.broker
          setForm(null)
          if (wasNew) load()  // a new broker takes its loads off the not-saved list
          else upsert(b)
          setOpenKey('b:' + b.id)
        }}
      />
      <VerifyBrokerModal open={!!verifying} broker={verifying} onClose={() => setVerifying(null)} onSaved={b => { setVerifying(null); upsert(b) }} />
      <BlockBrokerModal open={!!blocking} broker={blocking} onClose={() => setBlocking(null)} onSaved={b => { setBlocking(null); upsert(b) }} />
      <RemoveModal
        note={null}
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={t('Remove {name}?', { name: removing?.company_name ?? '' })}
        body={t('Their saved record goes. Loads and invoices stay, and the broker shows as not saved again.')}
        confirmLabel={t('Remove broker')}
        onConfirm={async () => {
          if (!removing) return
          await api.deleteBroker(removing.id)
          setRemoving(null); closePanel(); load()
        }}
      />
    </div>
  )
}

function Detail({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex items-start justify-between gap-4 px-4 py-2.5">
      <dt className="text-[14px] text-t-subtle shrink-0">{label}</dt>
      <dd className={cn('text-[14.5px] text-right min-w-0 break-words', value ? 'text-t-primary' : 'text-t-subtle')}>{value || '—'}</dd>
    </div>
  )
}

const COLS = 'grid-cols-[minmax(0,2.4fr)_minmax(0,1.3fr)_72px_100px_140px_20px]'

function StatusCell({ b, loadsOnly }: { b: Broker; loadsOnly: boolean }) {
  if (loadsOnly) return <span className="text-[13.5px] text-t-subtle">—</span>
  if (!b.saved) return <span className="text-[13.5px] text-t-subtle">{t('Not saved')}</span>
  const blocked = isBlocked(b)
  const fm = b.saved.fmcsa?.status
  return (
    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
      {blocked || b.saved.verification_status === 'verified'
        ? <VerificationPill v={b.saved.verification_status} blocked={blocked} />
        : <FmcsaPill status={fm} />}
      {!blocked && b.saved.verification_status === 'verified' && fm && fmcsaTone(fm) !== 'ok' && <FmcsaPill status={fm} />}
    </div>
  )
}

/** One broker: name and status on the left; loads, days to pay and what they booked on the right. */
function BrokerRow({ b, date, loadsOnly, active, onOpen }: { b: Broker; date: (iso: string | null) => string; loadsOnly: boolean; active: boolean; onOpen: () => void }) {
  const dtp = daysToPay(b)
  const facts = [
    b.loads.length === 1 ? t('1 load') : t('{n} loads', { n: b.loads.length }),
    b.open ? t('{n} open', { n: b.open }) : null,
    dtp != null ? t('pays in {n} days', { n: Math.round(dtp) }) : null,
    b.noRate ? t('{n} missing a rate', { n: b.noRate }) : null,
  ].filter(Boolean).join(' · ')
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'w-full text-left border-t border-border first:border-t-0 hover:bg-raised/70 transition-colors focus:outline-none focus-visible:bg-raised',
        active && 'bg-raised/70 shadow-[inset_2px_0_0_rgb(var(--accent))]',
        isBlocked(b) && 'opacity-80',
      )}
    >
      {/* Phone: name and what they booked on top, status and loads below */}
      <div className="md:hidden px-4 py-3 flex items-center gap-3">
        <span className="w-9 h-9 rounded-full bg-accent/10 text-accent text-[13px] font-semibold flex items-center justify-center shrink-0">{initialsOf(b)}</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[15.5px] font-medium text-t-primary min-w-0 truncate">{b.name}</span>
            <span className="text-[15.5px] font-semibold text-t-primary tabular-nums shrink-0">{money(b.revenue)}</span>
          </div>
          <p className={cn('mt-1 truncate text-[13.5px]', b.noRate ? 'text-warning' : 'text-t-subtle')}>{facts || t('Last {date}', { date: date(b.last) })}</p>
          {!loadsOnly && <div className="mt-1.5"><StatusCell b={b} loadsOnly={loadsOnly} /></div>}
        </div>
      </div>

      {/* Desktop */}
      <div className={cn('hidden md:grid gap-4 px-5 min-h-[60px] py-2.5 items-center', COLS)}>
        <div className="min-w-0 flex items-center gap-3">
          <span className="w-8 h-8 rounded-full bg-accent/10 text-accent text-[12.5px] font-semibold flex items-center justify-center shrink-0">{initialsOf(b)}</span>
          <div className="min-w-0">
            <p className="text-[15.5px] font-medium text-t-primary truncate">{b.name}</p>
            <p className="text-[13px] text-t-subtle truncate">
              {[b.saved?.mc_number ? `MC ${b.saved.mc_number}` : b.email, b.open ? t('{n} open', { n: b.open }) : null].filter(Boolean).join(' · ') || '—'}
              {b.noRate > 0 && <span className="text-warning">{' · '}{t('{n} missing a rate', { n: b.noRate })}</span>}
            </p>
          </div>
        </div>
        <StatusCell b={b} loadsOnly={loadsOnly} />
        <span className="text-right text-[14.5px] text-t-muted tabular-nums">{b.loads.length}</span>
        <span className="text-right text-[14.5px] text-t-muted tabular-nums">{dtp != null ? t('{n} days', { n: Math.round(dtp) }) : '—'}</span>
        <span className="text-right text-[15.5px] font-medium text-t-primary tabular-nums">{money(b.revenue)}</span>
        <ChevronRight size={15} className="text-t-subtle" />
      </div>
    </button>
  )
}
