'use client'

/** Detail panes for the Analytics slide-out — Blue Hour panels of label/value rows. */
import DataTable from '@/components/DataTable'
import { Panel, Row, SectionLabel, StatusDot } from '@/components/ui'
import { tone } from '@/lib/palette'
import { t } from '@/lib/i18n'
import { type Analytics, city, money } from './data'
import { InfoRow, Key, Meter, Ring, VOLUME_TONE, dayText } from './parts'

function Pane({ children }: { children: React.ReactNode }) {
  return <div className="px-6 pb-6 pt-1">{children}</div>
}

function Headline({ eyebrow, value, sub, color }: { eyebrow: string; value: React.ReactNode; sub?: string; color?: string }) {
  return (
    <div className="pt-5">
      <p className="eyebrow mb-2">{eyebrow}</p>
      <p className="font-display text-[48px] leading-none tabular-nums text-t-primary" style={color ? { color } : undefined}>{value}</p>
      {sub && <p className="text-[14.5px] text-t-subtle mt-2">{sub}</p>}
    </div>
  )
}

function Empty({ title, hint }: { title: string; hint: string }) {
  return (
    <Panel>
      <div className="px-5 py-7 text-center">
        <p className="font-display text-[22px] text-t-primary">{title}</p>
        <p className="text-[14.5px] text-t-subtle mt-1">{hint}</p>
      </div>
    </Panel>
  )
}

const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0)
const loadsN = (n: number) => (n === 1 ? t('1 load') : t('{n} loads', { n }))

export function DrillEmails({ a }: { a: Analytics }) {
  const maxVol = Math.max(...a.weeklyVolume.map(d => d.total), 1)
  return (
    <Pane>
      <div className="flex items-center gap-6 pt-5">
        <Ring pct={pct(a.autoReplied, a.totalEmails)} color={tone.success} size={104} label={`${a.totalEmails}`} caption={t('All time')} />
        <Panel className="flex-1">
          <InfoRow label={t('Total emails')} value={a.totalEmails} />
          <InfoRow label={t('Auto-replied')} value={a.autoReplied} color={tone.success} />
          <InfoRow label={t('Queued for review')} value={a.pending} color={tone.warning} />
        </Panel>
      </div>
      <SectionLabel>{t('Daily breakdown')}</SectionLabel>
      <Panel>
        {a.weeklyVolume.map(d => (
          <div key={d.dayFull} className="px-4 py-3">
            <div className="flex justify-between text-[14.5px] mb-2">
              <span className="text-t-muted">{dayText(d.dayFull)}</span>
              <span className="text-t-subtle tabular-nums">{t('{auto} by AI · {total} total', { auto: d.auto, total: d.total })}</span>
            </div>
            <div className="relative h-[3px] rounded-full overflow-hidden" style={{ background: tone.border }}>
              <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(d.total / maxVol) * 100}%`, background: VOLUME_TONE.queued }} />
              <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(d.auto / maxVol) * 100}%`, background: VOLUME_TONE.auto }} />
            </div>
          </div>
        ))}
      </Panel>
      <div className="mt-3 flex items-center gap-4 px-1">
        <Key color={VOLUME_TONE.auto}>{t('Handled by AI')}</Key>
        <Key color={VOLUME_TONE.queued}>{t('Queued')}</Key>
      </div>
    </Pane>
  )
}

export function DrillAutoReply({ a }: { a: Analytics }) {
  const rate = pct(a.autoReplied, a.totalEmails)
  const escRate = pct(a.pending, a.totalEmails)
  return (
    <Pane>
      <div className="flex items-center gap-8 pt-5">
        <Ring pct={rate} color={tone.success} size={112} label={`${rate}%`} caption={t('Auto-reply rate')} />
        <div className="flex-1 space-y-4">
          <div>
            <p className="text-[14px] text-t-subtle mb-1">{t('Average classifier confidence')}</p>
            <p className="font-display text-[34px] leading-none tabular-nums" style={{ color: tone.success }}>{a.avgConfidence}%</p>
          </div>
          <div>
            <p className="text-[14px] text-t-subtle mb-1">{t('Escalation rate')}</p>
            <p className="font-display text-[34px] leading-none tabular-nums" style={{ color: tone.warning }}>{escRate}%</p>
          </div>
        </div>
      </div>
      <SectionLabel>{t('Pipeline breakdown')}</SectionLabel>
      <Panel>
        <InfoRow label={t('Classified')} value={a.totalEmails} />
        <InfoRow label={t('Auto-replied')} value={a.autoReplied} color={tone.success} />
        <InfoRow label={t('Sent to queue')} value={a.pending} color={tone.warning} />
        <InfoRow label={t('Average confidence')} value={`${a.avgConfidence}%`} color={tone.success} />
      </Panel>
      <SectionLabel>{t('By intent')}</SectionLabel>
      {a.intents.length > 0 ? (
        <Panel>
          {a.intents.map(int => (
            <div key={int.label} className="px-4 py-3">
              <div className="flex justify-between text-[14.5px] mb-2">
                <span className="text-t-muted">{t(int.label) /* i18n-ok: INTENT_META labels are in tools.json */}</span>
                <span className="text-t-subtle tabular-nums">{t('{n}% auto', { n: int.autoRate })}</span>
              </div>
              <Meter value={int.autoRate} max={100} color={int.color} />
            </div>
          ))}
        </Panel>
      ) : <Empty title={t('No email in this period')} hint={t('Intent rates appear once mail is classified.')} />}
    </Pane>
  )
}

export function DrillRevenue({ a }: { a: Analytics }) {
  const rated = a.loads.filter(l => l.rate).sort((x, y) => (y.rate ?? 0) - (x.rate ?? 0))
  const maxRate = Math.max(...a.loads.map(l => l.rate ?? 0), 1)
  return (
    <Pane>
      <Headline
        eyebrow={t('Estimated revenue')}
        value={money(a.estRevenue)}
        sub={rated.length === 1 ? t('1 load with a confirmed rate') : t('{n} loads with confirmed rates', { n: rated.length })}
        color={tone.success}
      />
      <SectionLabel>{t('Per load')}</SectionLabel>
      {rated.length > 0 ? (
        <Panel>
          {rated.map(l => (
            <div key={l.id} className="px-4 py-3">
              <div className="flex justify-between gap-3 text-[14.5px] mb-2">
                <span className="text-t-muted truncate">{city(l.pickup_location)} → {city(l.delivery_location)}</span>
                <span className="text-t-primary font-medium tabular-nums shrink-0">{money(l.rate ?? 0)}</span>
              </div>
              <Meter value={l.rate ?? 0} max={maxRate} color={tone.success} />
            </div>
          ))}
        </Panel>
      ) : <Empty title={t('No confirmed rates')} hint={t('Revenue appears once loads carry a rate.')} />}
      <SectionLabel>{t('By lane')}</SectionLabel>
      {a.laneRevenue.length > 0 ? (
        <Panel>
          {a.laneRevenue.map(lane => (
            <Row key={lane.lane} title={lane.lane} subtitle={loadsN(lane.loads)} trailing={money(lane.revenue)} />
          ))}
        </Panel>
      ) : <Empty title={t('No lanes yet')} hint={t('Lanes need a pickup and delivery city.')} />}
    </Pane>
  )
}

const LOAD_STATUS: { key: string; label: string }[] = [
  { key: 'in_transit', label: 'In transit' },
  { key: 'at_pickup',  label: 'At pickup' },
  { key: 'dispatched', label: 'Dispatched' },
  { key: 'booked',     label: 'Booked' },
  { key: 'offered',    label: 'Offered' },
  { key: 'delivered',  label: 'Delivered' },
]

export function DrillLoads({ a }: { a: Analytics }) {
  const counts = LOAD_STATUS.map(s => ({ ...s, n: a.loads.filter(l => l.status === s.key).length })).filter(s => s.n > 0)
  const delivered = a.loads.filter(l => l.status === 'delivered').length
  return (
    <Pane>
      <div className="flex items-center gap-6 pt-5">
        <Ring pct={pct(delivered, a.loads.length)} color={tone.success} size={104} label={`${a.loads.length}`} caption={t('Delivered share')} />
        <Panel className="flex-1">
          {counts.length > 0 ? counts.map(s => (
            <div key={s.key} className="flex items-center justify-between px-4 py-2.5">
              <StatusDot status={s.key} label={t(s.label) /* i18n-ok: LOAD_STATUS labels are in common.json */} />
              <span className="text-[15.5px] font-medium text-t-primary tabular-nums">{s.n}</span>
            </div>
          )) : <InfoRow label={t('No loads')} value="0" />}
        </Panel>
      </div>
      <SectionLabel>{t('Load list')}</SectionLabel>
      {a.loads.length > 0 ? (
        <Panel>
          {a.loads.map(l => (
            <Row
              key={l.id}
              title={`${city(l.pickup_location)} → ${city(l.delivery_location)}`}
              subtitle={
                <span>
                  <span className="font-mono text-[13.5px]">#{l.load_number ?? '—'}</span>
                  {l.driver_name ? ` · ${l.driver_name}` : ''}
                </span>
              }
              trailing={l.rate ? money(l.rate) : undefined}
              trailingSub={<StatusDot status={l.status} label={(() => { const lbl = LOAD_STATUS.find(s => s.key === l.status)?.label; return lbl ? t(lbl) /* i18n-ok: LOAD_STATUS labels are in common.json */ : undefined })()} />}
            />
          ))}
        </Panel>
      ) : <Empty title={t('No loads yet')} hint={t('Loads you create or book appear here.')} />}
    </Pane>
  )
}

export function DrillIntent({ a }: { a: Analytics }) {
  const maxCount = Math.max(...a.intents.map(i => i.count), 1)
  const classified = a.intents.reduce((s, i) => s + i.count, 0)
  return (
    <Pane>
      <Headline
        eyebrow={t('Total classified')}
        value={a.totalEmails}
        sub={a.intents.length === 1 ? t('1 intent type detected in this period') : t('{n} intent types detected in this period', { n: a.intents.length })}
      />
      <SectionLabel>{t('Intent distribution')}</SectionLabel>
      {a.intents.length > 0 ? (
        <Panel>
          {a.intents.map(int => (
            <div key={int.label} className="px-4 py-3.5">
              <div className="flex justify-between text-[15px] mb-2">
                <span className="inline-flex items-center gap-2 text-t-primary font-medium">
                  <span className="w-[7px] h-[7px] rounded-full" style={{ background: int.color }} />
                  {t(int.label) /* i18n-ok: INTENT_META labels are in tools.json */}
                </span>
                <span className="text-t-primary tabular-nums">{int.count}</span>
              </div>
              <div className="relative h-[3px] rounded-full overflow-hidden" style={{ background: tone.border }}>
                <div className="absolute inset-y-0 left-0 rounded-full opacity-35" style={{ width: `${(int.count / maxCount) * 100}%`, background: int.color }} />
                <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(int.count / maxCount) * int.autoRate}%`, background: int.color }} />
              </div>
              <p className="text-[13.5px] text-t-subtle mt-1.5">
                {int.count === 1
                  ? t('1 email · {p}% of the period · {r}% auto-replied', { p: pct(int.count, classified), r: int.autoRate })
                  : t('{n} emails · {p}% of the period · {r}% auto-replied', { n: int.count, p: pct(int.count, classified), r: int.autoRate })}
              </p>
            </div>
          ))}
        </Panel>
      ) : <Empty title={t('No email in this period')} hint={t('Try a longer range.')} />}
    </Pane>
  )
}

export function DrillAIPipeline({ a }: { a: Analytics }) {
  const autoRate = pct(a.autoReplied, a.totalEmails)
  const escRate = pct(a.pending, a.totalEmails)
  return (
    <Pane>
      <div className="grid grid-cols-2 gap-px rounded-xl border border-border bg-border overflow-hidden mt-5">
        {[
          { label: t('Average confidence'), value: `${a.avgConfidence}%`, color: tone.success, pct: a.avgConfidence },
          { label: t('Auto-reply rate'),    value: `${autoRate}%`,        color: tone.success,  pct: autoRate },
          { label: t('Escalation rate'),    value: `${escRate}%`,         color: tone.warning, pct: escRate },
          { label: t('Queue pending'),      value: `${a.pending}`,        color: tone.info,    pct: a.pending > 0 ? 100 : 0 },
        ].map(s => (
          <div key={s.label} className="bg-card/90 p-4 flex justify-center">
            <Ring pct={s.pct} color={s.color} size={76} label={s.value} caption={s.label} />
          </div>
        ))}
      </div>
      <SectionLabel>{t('Pipeline funnel')}</SectionLabel>
      <Panel>
        {[
          { label: t('Emails received'),         value: a.totalEmails, color: tone.info,    pct: 100 },
          { label: t('Successfully classified'), value: a.totalEmails, color: tone.info,    pct: 100 },
          { label: t('Auto-replied'),            value: a.autoReplied, color: tone.success,  pct: autoRate },
          { label: t('Sent to queue'),           value: a.pending,     color: tone.warning, pct: escRate },
        ].map(s => (
          <div key={s.label} className="px-4 py-3">
            <div className="flex justify-between text-[14.5px] mb-2">
              <span className="text-t-muted">{s.label}</span>
              <span className="text-t-primary font-medium tabular-nums">{s.value}</span>
            </div>
            <Meter value={s.pct} max={100} color={s.color} />
          </div>
        ))}
      </Panel>
    </Pane>
  )
}

const driverStatus = (s: string) =>
  s === 'on_load' ? t('On load') : s === 'available' ? t('Available') : t('Off duty')

export function DrillDrivers({ a }: { a: Analytics }) {
  const onLoad = a.drivers.filter(d => d.status === 'on_load').length
  const avail = a.drivers.filter(d => d.status === 'available').length
  const util = pct(onLoad, a.drivers.length)
  return (
    <Pane>
      <div className="flex items-center gap-6 pt-5">
        <Ring pct={util} color={tone.info} size={104} label={`${util}%`} caption={t('On a load')} />
        <Panel className="flex-1">
          <InfoRow label={t('Total drivers')} value={a.drivers.length} />
          <InfoRow label={t('On load')} value={onLoad} color={tone.info} />
          <InfoRow label={t('Available')} value={avail} color={tone.success} />
          <InfoRow label={t('Off duty')} value={a.drivers.filter(d => d.status === 'off_duty').length} color={tone.muted} />
        </Panel>
      </div>
      <SectionLabel>{t('Driver status')}</SectionLabel>
      {/* An avatar row per driver is a 5,000px scroll at a hundred drivers,
          inside a slide-out, with nothing to sort or search by. */}
      <div className="rounded-xl border border-border overflow-hidden" style={{ height: 420 }}>
        <DataTable
          rows={a.drivers}
          rowKey={d => d.id}
          searchText={d => `${d.full_name} ${d.phone ?? ''}`}
          searchPlaceholder={t('Search drivers…')}
          emptyTitle={t('No drivers match')}
          columns={[
            {
              key: 'name',
              header: t('Driver'),
              sortValue: d => d.full_name,
              render: d => (
                <div className="min-w-0">
                  <p className="font-medium text-t-primary truncate">{d.full_name}</p>
                  <p className="text-[13.5px] text-t-subtle">{d.phone}</p>
                </div>
              ),
            },
            {
              key: 'status',
              header: t('Status'),
              width: 'w-28',
              sortValue: d => d.status,
              render: d => <StatusDot status={d.status === 'on_load' || d.status === 'available' ? d.status : 'off_duty'} label={driverStatus(d.status)} />,
            },
          ]}
        />
      </div>
    </Pane>
  )
}

export function DrillLanes({ a }: { a: Analytics }) {
  const maxRev = Math.max(...a.laneRevenue.map(l => l.revenue), 1)
  const rated = a.loads.filter(l => l.rate)
  return (
    <Pane>
      <Headline
        eyebrow={t('Total estimated revenue')}
        value={money(a.estRevenue)}
        sub={a.laneRevenue.length === 1 ? t('1 top lane shown') : t('{n} top lanes shown', { n: a.laneRevenue.length })}
        color={tone.success}
      />
      <SectionLabel>{t('Revenue by lane')}</SectionLabel>
      {a.laneRevenue.length > 0 ? (
        <Panel>
          {a.laneRevenue.map((lane, i) => (
            <div key={lane.lane} className="px-4 py-3.5">
              <div className="flex justify-between gap-3 text-[15px] mb-2">
                <span className="text-t-primary font-medium truncate">
                  <span className="text-t-subtle tabular-nums mr-2">{i + 1}</span>{lane.lane}
                </span>
                <span className="text-t-primary font-medium tabular-nums shrink-0">{money(lane.revenue)}</span>
              </div>
              <Meter value={lane.revenue} max={maxRev} color={tone.success} />
              <p className="text-[13.5px] text-t-subtle mt-1.5">
                {lane.loads === 1
                  ? t('1 load · average {avg} a load', { avg: money(lane.revenue) })
                  : t('{n} loads · average {avg} a load', { n: lane.loads, avg: money(lane.loads > 0 ? Math.round(lane.revenue / lane.loads) : 0) })}
              </p>
            </div>
          ))}
        </Panel>
      ) : <Empty title={t('No lanes yet')} hint={t('Lanes need a pickup and delivery city.')} />}
      <SectionLabel>{t('Load detail')}</SectionLabel>
      {rated.length > 0 ? (
        <Panel>
          {rated.map(l => (
            <Row
              key={l.id}
              title={`${city(l.pickup_location, '')} → ${city(l.delivery_location, '')}`}
              subtitle={`${l.driver_name ?? t('Unassigned')} · ${l.commodity ?? '—'}`}
              trailing={money(l.rate ?? 0)}
            />
          ))}
        </Panel>
      ) : <Empty title={t('No confirmed rates')} hint={t('Revenue appears once loads carry a rate.')} />}
    </Pane>
  )
}

export function DrillBrokers({ a }: { a: Analytics }) {
  const maxRev = Math.max(...a.brokerRevenue.map(b => b.revenue), 1)
  return (
    <Pane>
      <Headline eyebrow={t('Brokers on your loads')} value={a.brokerRevenue.length} sub={t('Across every load, all time')} />
      <SectionLabel>{t('All brokers')}</SectionLabel>
      {a.brokerRevenue.length > 0 ? (
        <Panel>
          {a.brokerRevenue.map((b, i) => (
            <div key={b.broker} className="px-4 py-3.5">
              <div className="flex justify-between gap-3 text-[15px]">
                <span className="text-t-primary font-medium truncate">
                  <span className="text-t-subtle tabular-nums mr-2">{i + 1}</span>{b.broker}
                </span>
                <span className="text-t-primary font-medium tabular-nums shrink-0">{money(b.revenue)}</span>
              </div>
              <p className="text-[13.5px] text-t-subtle mt-0.5 mb-2 truncate">
                {loadsN(b.loads)}{b.email && b.email !== b.broker ? ` · ${b.email}` : ''}
              </p>
              <Meter value={b.revenue} max={maxRev} color={tone.info} />
            </div>
          ))}
        </Panel>
      ) : <Empty title={t('No brokers yet')} hint={t('Brokers appear once a load names one.')} />}
    </Pane>
  )
}
