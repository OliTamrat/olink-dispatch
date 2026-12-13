'use client'

/**
 * Billing (redesign v5): what is ready to bill, from loads already on file.
 * Olink has no invoice records or factoring partner yet, so those say
 * "not connected" instead of showing sample numbers.
 */
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { api, type ApiLoad } from '@/lib/api'
import { t } from '@/lib/i18n'
import SlideOut from '@/components/SlideOut'
import { PageHeader, Panel, Row, SectionLabel } from '@/components/ui'
import { KpiStrip, LoadRow, NotConnected, money, perMile, rpmOf, weekStart, type Kpi } from '@/components/v5'

const DONE = new Set(['delivered', 'cancelled'])

export default function BillingPage() {
  const [loads, setLoads] = useState<ApiLoad[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [drill, setDrill] = useState<string | null>(null)

  useEffect(() => {
    api.loads().then(setLoads).catch(() => setFailed(true))
  }, [])

  const all = useMemo(() => loads ?? [], [loads])
  const delivered = all.filter(l => l.status === 'delivered')
  const inFlight = all.filter(l => !DONE.has(l.status))
  const since = weekStart().getTime()
  const thisWeek = delivered.filter(l => Date.parse(l.delivery_time ?? l.updated_at ?? l.created_at) >= since)
  const noRate = delivered.filter(l => !l.rate)
  const sum = (ls: ApiLoad[]) => ls.reduce((s, l) => s + (l.rate ?? 0), 0)
  const rpm = rpmOf(delivered)

  const kpis: Kpi[] = [
    { key: 'delivered', label: t('Delivered, ready to bill'), value: money(sum(delivered)), note: t('{n} loads', { n: delivered.length }) },
    { key: 'week', label: t('Delivered this week'), value: money(sum(thisWeek)), note: t('{n} loads', { n: thisWeek.length }) },
    { key: 'flight', label: t('Still on the road'), value: money(sum(inFlight)), note: t('{n} loads', { n: inFlight.length }), tone: 'muted' },
    { key: 'rpm', label: t('Average rate per mile'), value: rpm ? perMile(rpm) : '—' },
    { key: 'norate', label: t('Delivered with no rate'), value: String(noRate.length), tone: noRate.length ? 'wt' : 'ok', note: noRate.length ? t('Add the rate') : t('All set') },
  ]

  const drills: Record<string, { title: string; sub: string; list: ApiLoad[] }> = {
    delivered: { title: t('Delivered, ready to bill'), sub: t('Every delivered load, newest first'), list: delivered },
    week: { title: t('Delivered this week'), sub: t('Since Monday'), list: thisWeek },
    flight: { title: t('Still on the road'), sub: t('Bill these once they deliver'), list: inFlight },
    rpm: { title: t('Average rate per mile'), sub: t('Delivered loads with both a rate and miles'), list: delivered.filter(l => l.rate && l.miles) },
    norate: { title: t('Delivered with no rate'), sub: t('Open a load to add its rate before you bill it'), list: noRate },
  }
  const d = drill ? drills[drill] : null
  const newest = (ls: ApiLoad[]) => [...ls].sort((x, y) => (y.delivery_time ?? y.created_at).localeCompare(x.delivery_time ?? x.created_at))

  return (
    <div className="px-5 md:px-8 py-7 md:py-9 max-w-[1200px]">
      <PageHeader
        eyebrow={t('Fleet')}
        title={t('Billing')}
        subtitle={t('What you can bill brokers for, built from your delivered loads.')}
      />

      {failed ? (
        <Panel><p className="px-4 py-6 text-[14.5px] text-t-subtle">{t('Billing could not load. Check your connection and refresh.')}</p></Panel>
      ) : loads === null ? (
        <Panel><p className="px-4 py-6 text-[14.5px] text-t-subtle">{t('Loading…')}</p></Panel>
      ) : (
        <KpiStrip items={kpis} onOpen={setDrill} />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-6">
        <div className="min-w-0">
          <SectionLabel>{t('Invoices')}</SectionLabel>
          <Panel>
            <div className="px-4 py-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[15.5px] font-medium text-t-primary">{t('Invoice tracking')}</p>
                <p className="text-[14px] text-t-subtle mt-1">{t('Olink does not send or track broker invoices yet. Until it does, bill the delivered loads above from your own system.')}</p>
              </div>
              <NotConnected>{t('Not connected yet')}</NotConnected>
            </div>
            <div className="px-4 py-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[15.5px] font-medium text-t-primary">{t('Factoring partner')}</p>
                <p className="text-[14px] text-t-subtle mt-1">{t('No factoring company is linked to Olink.')}</p>
              </div>
              <NotConnected>{t('Not connected yet')}</NotConnected>
            </div>
          </Panel>
        </div>
        <div className="min-w-0">
          <SectionLabel>{t('Related')}</SectionLabel>
          <Panel>
            <Row href="/payroll" title={t('Driver pay')} subtitle={t('Settlements and pay statements')} />
            <Row href="/settings?tab=billing" title={t('Your Olink plan')} subtitle={t('Plan, billing period and renewal')} />
          </Panel>
        </div>
      </div>

      <SlideOut open={!!d} onClose={() => setDrill(null)} title={d?.title ?? ''} subtitle={d?.sub} width="w-full sm:w-[480px]">
        {d && (
          <div className="px-5 sm:px-6 pt-5 pb-8">
            <p className="text-[14px] text-t-subtle mb-3">{t('{n} loads · {total}', { n: d.list.length, total: money(sum(d.list)) })}</p>
            <Panel>
              {d.list.length === 0
                ? <p className="px-4 py-6 text-[14.5px] text-t-subtle">{t('Nothing here right now.')}</p>
                : newest(d.list).map(l => <LoadRow key={l.id} load={l} />)}
            </Panel>
            <Link href="/loads" className="inline-block mt-4 text-[14.5px] text-accent hover:underline">{t('Open all loads')} ›</Link>
          </div>
        )}
      </SlideOut>
    </div>
  )
}
