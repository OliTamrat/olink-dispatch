'use client'

/** Detail panes for the Analytics slide-out — Blue Hour panels of label/value rows. */
import DataTable from '@/components/DataTable'
import { Panel, Row, SectionLabel, StatusDot } from '@/components/ui'
import { tone } from '@/lib/palette'
import { type Analytics, city, money, plural } from './data'
import { InfoRow, Key, Meter, Ring, VOLUME_TONE } from './parts'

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

export function DrillEmails({ a }: { a: Analytics }) {
  const maxVol = Math.max(...a.weeklyVolume.map(d => d.total), 1)
  return (
    <Pane>
      <div className="flex items-center gap-6 pt-5">
        <Ring pct={pct(a.autoReplied, a.totalEmails)} color={tone.success} size={104} label={`${a.totalEmails}`} caption="All time" />
        <Panel className="flex-1">
          <InfoRow label="Total emails" value={a.totalEmails} />
          <InfoRow label="Auto-replied" value={a.autoReplied} color={tone.success} />
          <InfoRow label="Queued for review" value={a.pending} color={tone.warning} />
        </Panel>
      </div>
      <SectionLabel>Daily breakdown</SectionLabel>
      <Panel>
        {a.weeklyVolume.map(d => (
          <div key={d.dayFull} className="px-4 py-3">
            <div className="flex justify-between text-[14.5px] mb-2">
              <span className="text-t-muted">{d.dayFull}</span>
              <span className="text-t-subtle tabular-nums">{d.auto} by AI · {d.total} total</span>
            </div>
            <div className="relative h-[3px] rounded-full overflow-hidden" style={{ background: tone.border }}>
              <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(d.total / maxVol) * 100}%`, background: VOLUME_TONE.queued }} />
              <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(d.auto / maxVol) * 100}%`, background: VOLUME_TONE.auto }} />
            </div>
          </div>
        ))}
      </Panel>
      <div className="mt-3 flex items-center gap-4 px-1">
        <Key color={VOLUME_TONE.auto}>Handled by AI</Key>
        <Key color={VOLUME_TONE.queued}>Queued</Key>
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
        <Ring pct={rate} color={tone.success} size={112} label={`${rate}%`} caption="Auto-reply rate" />
        <div className="flex-1 space-y-4">
          <div>
            <p className="text-[14px] text-t-subtle mb-1">Average classifier confidence</p>
            <p className="font-display text-[34px] leading-none tabular-nums" style={{ color: tone.success }}>{a.avgConfidence}%</p>
          </div>
          <div>
            <p className="text-[14px] text-t-subtle mb-1">Escalation rate</p>
            <p className="font-display text-[34px] leading-none tabular-nums" style={{ color: tone.warning }}>{escRate}%</p>
          </div>
        </div>
      </div>
      <SectionLabel>Pipeline breakdown</SectionLabel>
      <Panel>
        <InfoRow label="Classified" value={a.totalEmails} />
        <InfoRow label="Auto-replied" value={a.autoReplied} color={tone.success} />
        <InfoRow label="Sent to queue" value={a.pending} color={tone.warning} />
        <InfoRow label="Average confidence" value={`${a.avgConfidence}%`} color={tone.success} />
      </Panel>
      <SectionLabel>By intent</SectionLabel>
      {a.intents.length > 0 ? (
        <Panel>
          {a.intents.map(int => (
            <div key={int.label} className="px-4 py-3">
              <div className="flex justify-between text-[14.5px] mb-2">
                <span className="text-t-muted">{int.label}</span>
                <span className="text-t-subtle tabular-nums">{int.autoRate}% auto</span>
              </div>
              <Meter value={int.autoRate} max={100} color={int.color} />
            </div>
          ))}
        </Panel>
      ) : <Empty title="No email in this period" hint="Intent rates appear once mail is classified." />}
    </Pane>
  )
}

export function DrillRevenue({ a }: { a: Analytics }) {
  const rated = a.loads.filter(l => l.rate).sort((x, y) => (y.rate ?? 0) - (x.rate ?? 0))
  const maxRate = Math.max(...a.loads.map(l => l.rate ?? 0), 1)
  return (
    <Pane>
      <Headline eyebrow="Estimated revenue" value={money(a.estRevenue)} sub={`${plural(rated.length, 'load')} with confirmed rates`} color={tone.success} />
      <SectionLabel>Per load</SectionLabel>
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
      ) : <Empty title="No confirmed rates" hint="Revenue appears once loads carry a rate." />}
      <SectionLabel>By lane</SectionLabel>
      {a.laneRevenue.length > 0 ? (
        <Panel>
          {a.laneRevenue.map(lane => (
            <Row key={lane.lane} title={lane.lane} subtitle={plural(lane.loads, 'load')} trailing={money(lane.revenue)} />
          ))}
        </Panel>
      ) : <Empty title="No lanes yet" hint="Lanes need a pickup and delivery city." />}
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
        <Ring pct={pct(delivered, a.loads.length)} color={tone.success} size={104} label={`${a.loads.length}`} caption="Delivered share" />
        <Panel className="flex-1">
          {counts.length > 0 ? counts.map(s => (
            <div key={s.key} className="flex items-center justify-between px-4 py-2.5">
              <StatusDot status={s.key} label={s.label} />
              <span className="text-[15.5px] font-medium text-t-primary tabular-nums">{s.n}</span>
            </div>
          )) : <InfoRow label="No loads" value="0" />}
        </Panel>
      </div>
      <SectionLabel>Load list</SectionLabel>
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
              trailingSub={<StatusDot status={l.status} label={LOAD_STATUS.find(s => s.key === l.status)?.label} />}
            />
          ))}
        </Panel>
      ) : <Empty title="No loads yet" hint="Loads you create or book appear here." />}
    </Pane>
  )
}

export function DrillIntent({ a }: { a: Analytics }) {
  const maxCount = Math.max(...a.intents.map(i => i.count), 1)
  const classified = a.intents.reduce((s, i) => s + i.count, 0)
  return (
    <Pane>
      <Headline eyebrow="Total classified" value={a.totalEmails} sub={`${plural(a.intents.length, 'intent type')} detected in this period`} />
      <SectionLabel>Intent distribution</SectionLabel>
      {a.intents.length > 0 ? (
        <Panel>
          {a.intents.map(int => (
            <div key={int.label} className="px-4 py-3.5">
              <div className="flex justify-between text-[15px] mb-2">
                <span className="inline-flex items-center gap-2 text-t-primary font-medium">
                  <span className="w-[7px] h-[7px] rounded-full" style={{ background: int.color }} />
                  {int.label}
                </span>
                <span className="text-t-primary tabular-nums">{int.count}</span>
              </div>
              <div className="relative h-[3px] rounded-full overflow-hidden" style={{ background: tone.border }}>
                <div className="absolute inset-y-0 left-0 rounded-full opacity-35" style={{ width: `${(int.count / maxCount) * 100}%`, background: int.color }} />
                <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(int.count / maxCount) * int.autoRate}%`, background: int.color }} />
              </div>
              <p className="text-[13.5px] text-t-subtle mt-1.5">
                {plural(int.count, 'email')} · {pct(int.count, classified)}% of the period · {int.autoRate}% auto-replied
              </p>
            </div>
          ))}
        </Panel>
      ) : <Empty title="No email in this period" hint="Try a longer range." />}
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
          { label: 'Average confidence', value: `${a.avgConfidence}%`, color: tone.success, pct: a.avgConfidence },
          { label: 'Auto-reply rate',    value: `${autoRate}%`,        color: tone.success,  pct: autoRate },
          { label: 'Escalation rate',    value: `${escRate}%`,         color: tone.warning, pct: escRate },
          { label: 'Queue pending',      value: `${a.pending}`,        color: tone.info,    pct: a.pending > 0 ? 100 : 0 },
        ].map(s => (
          <div key={s.label} className="bg-card/90 p-4 flex justify-center">
            <Ring pct={s.pct} color={s.color} size={76} label={s.value} caption={s.label} />
          </div>
        ))}
      </div>
      <SectionLabel>Pipeline funnel</SectionLabel>
      <Panel>
        {[
          { label: 'Emails received',         value: a.totalEmails, color: tone.info,    pct: 100 },
          { label: 'Successfully classified', value: a.totalEmails, color: tone.info,    pct: 100 },
          { label: 'Auto-replied',            value: a.autoReplied, color: tone.success,  pct: autoRate },
          { label: 'Sent to queue',           value: a.pending,     color: tone.warning, pct: escRate },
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
  s === 'on_load' ? 'On load' : s === 'available' ? 'Available' : 'Off duty'

export function DrillDrivers({ a }: { a: Analytics }) {
  const onLoad = a.drivers.filter(d => d.status === 'on_load').length
  const avail = a.drivers.filter(d => d.status === 'available').length
  const util = pct(onLoad, a.drivers.length)
  return (
    <Pane>
      <div className="flex items-center gap-6 pt-5">
        <Ring pct={util} color={tone.info} size={104} label={`${util}%`} caption="On a load" />
        <Panel className="flex-1">
          <InfoRow label="Total drivers" value={a.drivers.length} />
          <InfoRow label="On load" value={onLoad} color={tone.info} />
          <InfoRow label="Available" value={avail} color={tone.success} />
          <InfoRow label="Off duty" value={a.drivers.filter(d => d.status === 'off_duty').length} color={tone.muted} />
        </Panel>
      </div>
      <SectionLabel>Driver status</SectionLabel>
      {/* An avatar row per driver is a 5,000px scroll at a hundred drivers,
          inside a slide-out, with nothing to sort or search by. */}
      <div className="rounded-xl border border-border overflow-hidden" style={{ height: 420 }}>
        <DataTable
          rows={a.drivers}
          rowKey={d => d.id}
          searchText={d => `${d.full_name} ${d.phone ?? ''}`}
          searchPlaceholder="Search drivers…"
          emptyTitle="No drivers match"
          columns={[
            {
              key: 'name',
              header: 'Driver',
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
              header: 'Status',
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
      <Headline eyebrow="Total estimated revenue" value={money(a.estRevenue)} sub={`${plural(a.laneRevenue.length, 'top lane')} shown`} color={tone.success} />
      <SectionLabel>Revenue by lane</SectionLabel>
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
                {plural(lane.loads, 'load')} · average {money(lane.loads > 0 ? Math.round(lane.revenue / lane.loads) : 0)} a load
              </p>
            </div>
          ))}
        </Panel>
      ) : <Empty title="No lanes yet" hint="Lanes need a pickup and delivery city." />}
      <SectionLabel>Load detail</SectionLabel>
      {rated.length > 0 ? (
        <Panel>
          {rated.map(l => (
            <Row
              key={l.id}
              title={`${city(l.pickup_location, '')} → ${city(l.delivery_location, '')}`}
              subtitle={`${l.driver_name ?? 'Unassigned'} · ${l.commodity ?? '—'}`}
              trailing={money(l.rate ?? 0)}
            />
          ))}
        </Panel>
      ) : <Empty title="No confirmed rates" hint="Revenue appears once loads carry a rate." />}
    </Pane>
  )
}

export function DrillBrokers({ a }: { a: Analytics }) {
  const maxRev = Math.max(...a.brokerRevenue.map(b => b.revenue), 1)
  return (
    <Pane>
      <Headline eyebrow="Brokers on your loads" value={a.brokerRevenue.length} sub="Across every load, all time" />
      <SectionLabel>All brokers</SectionLabel>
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
                {plural(b.loads, 'load')}{b.email && b.email !== b.broker ? ` · ${b.email}` : ''}
              </p>
              <Meter value={b.revenue} max={maxRev} color={tone.info} />
            </div>
          ))}
        </Panel>
      ) : <Empty title="No brokers yet" hint="Brokers appear once a load names one." />}
    </Pane>
  )
}
