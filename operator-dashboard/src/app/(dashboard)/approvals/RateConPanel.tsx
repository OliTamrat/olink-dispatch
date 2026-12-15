'use client'

import { useState } from 'react'
import { FileText, RefreshCw } from 'lucide-react'
import Link from 'next/link'
import { api, type Approval, type RateConDifference } from '@/lib/api'
import { tone } from '@/lib/palette'
import { SectionLabel, Panel, StatusDot, btn } from '@/components/ui'
import { t } from '@/lib/i18n'

type Ctx = NonNullable<Approval['context']>

const usd = (v: unknown) =>
  typeof v === 'number' ? `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'
const equip = (v: unknown) => (typeof v === 'string' ? v.replace(/_/g, ' ') : '—')
const plain = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : String(v))

/** What one difference means, in the reader's language. */
export function differenceText(d: RateConDifference): string {
  switch (d.code) {
    case 'rate_lower': return t('The rate is {con}, lower than the {agreed} you agreed.', { con: usd(d.on_con), agreed: usd(d.agreed) })
    case 'rate_higher': return t('The rate is {con}, higher than the {agreed} you agreed.', { con: usd(d.on_con), agreed: usd(d.agreed) })
    case 'rate_unread': return t('The total pay couldn’t be read from the file. Check it in the PDF.')
    case 'no_offer': return t('There’s no saved load or offer in this email to compare it with. Check it by hand.')
    case 'pickup_date': return t('Pickup is {con}, not {agreed} as agreed.', { con: plain(d.on_con), agreed: plain(d.agreed) })
    case 'delivery_date': return t('Delivery is {con}, not {agreed} as agreed.', { con: plain(d.on_con), agreed: plain(d.agreed) })
    case 'origin': return t('Pickup city is {con}, not {agreed} as agreed.', { con: plain(d.on_con), agreed: plain(d.agreed) })
    case 'destination': return t('Delivery city is {con}, not {agreed} as agreed.', { con: plain(d.on_con), agreed: plain(d.agreed) })
    case 'equipment': return t('Equipment is {con}, not {agreed} as agreed.', { con: equip(d.on_con), agreed: equip(d.agreed) })
    case 'weight': return t('Weight is {con} lbs, more than the {agreed} lbs agreed.', { con: plain(d.on_con), agreed: plain(d.agreed) })
    case 'carrier_mc': return t('It’s made out to MC {con}. Your MC is {agreed}.', { con: plain(d.on_con), agreed: plain(d.agreed) })
    case 'broker_mc': return t('The broker’s MC is {con}, but you have {agreed} saved for this broker.', { con: plain(d.on_con), agreed: plain(d.agreed) })
    case 'fine': return t('Fine: {text}', { text: plain(d.on_con) })
    case 'payment_terms': return t('Pays in {con} days, longer than {agreed}.', { con: plain(d.on_con), agreed: plain(d.agreed) })
    case 'quick_pay_fee': return t('Quick pay costs {con}%.', { con: plain(d.on_con) })
    case 'no_detention': return t('No detention pay is written on it.')
  }
}

const SEVERITY = {
  high: { color: tone.error },
  warn: { color: tone.warning },
  info: { color: tone.muted },
} as const

function severityLabel(s: keyof typeof SEVERITY): string {
  if (s === 'high') return t('Doesn’t match')
  if (s === 'warn') return t('Read this')
  return t('Note')
}

function agreedLabel(ctx: Ctx): string {
  const a = ctx.agreed
  if (!a) return t('Nothing to compare with')
  if (a.source === 'load') return t('Compared with your saved load')
  if (a.source === 'counter') return t('Compared with your counter offer in this email')
  return a.answered ? t('Compared with the offer you answered in this email') : t('Compared with the offer in this email')
}

export function RateConPanel({ ctx, onDone, onToast, locked = false }: {
  ctx: Ctx
  /** A fraud warning nobody has checked yet: accepting would book the load. */
  locked?: boolean
  onDone: (msg: string) => void
  onToast: (msg: string, ok: boolean) => void
}) {
  const [busy, setBusy] = useState<'' | 'file' | 'accept' | 'void'>('')
  const [seen, setSeen] = useState(false)
  const [result, setResult] = useState<{ loadId: string; created: boolean } | null>(null)
  const ex = ctx.extracted ?? {}
  const diffs = ctx.differences ?? []
  const high = diffs.filter(d => d.severity === 'high')
  const stops = (ex.stops ?? []).filter(s => s.city_state)
  const id = ctx.rate_con_id

  async function openFile() {
    if (!id) return
    // Open the tab now, while the click still counts, then point it at the file.
    const win = window.open('', '_blank')
    setBusy('file')
    try {
      const rc = await api.rateCon(id)
      if (rc.file_url && win) win.location.href = rc.file_url
      else { win?.close(); onToast(t('The file isn’t available. Open it from the email.'), false) }
    } catch (e) {
      win?.close()
      onToast(String(e), false)
    } finally {
      setBusy('')
    }
  }

  async function accept() {
    if (!id) return
    setBusy('accept')
    try {
      const r = await api.acceptRateCon(id, { differences_seen: high.length > 0 ? seen : false })
      setResult({ loadId: r.load_id, created: r.load_created })
      onDone(r.load_created ? t('Rate con accepted. A new booked load was made from it.') : t('Rate con accepted. The load is booked at its rate.'))
    } catch (e) {
      onToast(String(e), false)
    } finally {
      setBusy('')
    }
  }

  async function voidIt() {
    if (!id) return
    setBusy('void')
    try {
      await api.voidRateCon(id)
      onDone(t('Marked as not ours. Reject the draft too if no reply is needed.'))
    } catch (e) {
      onToast(String(e), false)
    } finally {
      setBusy('')
    }
  }

  const rows = [
    { label: t('Load number'), value: ex.load_number },
    { label: t('Total pay'), value: ex.total_rate_usd != null ? usd(ex.total_rate_usd) : null },
    { label: t('Equipment'), value: ex.equipment ? equip(ex.equipment) : null },
    { label: t('Pays in'), value: ex.payment_terms_days != null ? t('{n} days', { n: ex.payment_terms_days }) : null },
    { label: t('Detention'), value: ex.detention_per_hr != null ? t('{rate} an hour', { rate: usd(ex.detention_per_hr) }) : null },
    { label: t('Broker'), value: ex.broker_name ? `${ex.broker_name}${ex.broker_mc ? ` · MC ${ex.broker_mc}` : ''}` : null },
  ].filter(r => r.value)

  return (
    <div data-testid="rate-con-panel">
      <SectionLabel className="mt-0">{t('Rate confirmation')}</SectionLabel>
      <Panel>
        <div className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText size={16} className="text-t-subtle shrink-0" />
            <span className="text-[15px] text-t-primary truncate">{ctx.file_name ?? t('Attached PDF')}</span>
          </div>
          <button onClick={openFile} disabled={!id || busy !== ''} className={btn.secondary}>
            {busy === 'file' && <RefreshCw size={14} className="animate-spin" />}
            {t('Open the PDF')}
          </button>
        </div>
        {rows.map(r => (
          <div key={r.label} className="flex items-baseline justify-between gap-4 px-4 py-2.5">
            <span className="text-[14.5px] text-t-subtle shrink-0">{r.label}</span>
            <span className="text-[15px] text-t-primary font-medium text-right min-w-0 truncate">{r.value}</span>
          </div>
        ))}
        {stops.map((s, i) => (
          <div key={i} className="flex items-baseline justify-between gap-4 px-4 py-2.5">
            <span className="text-[14.5px] text-t-subtle shrink-0">{s.kind === 'delivery' ? t('Delivery') : t('Pickup')}</span>
            <span className="text-[15px] text-t-primary font-medium text-right min-w-0 truncate">
              {s.city_state}{s.date ? ` · ${s.date}` : ''}{s.time_window ? ` · ${s.time_window}` : ''}
            </span>
          </div>
        ))}
      </Panel>

      <SectionLabel>{agreedLabel(ctx)}</SectionLabel>
      <Panel>
        {diffs.length === 0 ? (
          <div className="px-4 py-3.5">
            <StatusDot color={tone.success} label={t('Matches what you agreed on rate, dates, cities and equipment.')} />
          </div>
        ) : (
          <ul aria-label={t('Differences')}>
            {diffs.map((d, i) => (
              <li key={i} className="px-4 py-2.5 flex items-start gap-3">
                <span className="shrink-0 mt-0.5 text-[12.5px] font-semibold uppercase tracking-wide" style={{ color: SEVERITY[d.severity].color }}>
                  {severityLabel(d.severity)}
                </span>
                <span className="text-[15px] text-t-primary leading-relaxed min-w-0 break-words">{differenceText(d)}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {result ? (
        <p className="text-[14.5px] text-t-muted mt-3">
          {result.created ? t('A booked load was made from this rate con.') : t('The load now has this rate con’s rate and file.')}{' '}
          <Link href={`/loads?open=${encodeURIComponent(result.loadId)}`} className="text-accent underline underline-offset-2">{t('Open the load')}</Link>
        </p>
      ) : id ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          {high.length > 0 && (
            <label className="flex items-center gap-2 text-[14.5px] text-t-muted">
              <input type="checkbox" checked={seen} onChange={e => setSeen(e.target.checked)} />
              {t('I’ve read the differences and want to accept it anyway')}
            </label>
          )}
          <button onClick={accept} disabled={locked || busy !== '' || (high.length > 0 && !seen)} title={locked ? t('Check this email by phone first, then accept.') : undefined} className={btn.secondary}>
            {busy === 'accept' && <RefreshCw size={14} className="animate-spin" />}
            {t('Accept rate con')}
          </button>
          <button onClick={voidIt} disabled={busy !== ''} className={btn.secondary}>
            {t('Not ours')}
          </button>
        </div>
      ) : null}
      <p className="text-[14px] text-t-subtle mt-2">
        {t('Accepting books the load at this rate in Olink. Signing and sending the rate con back to the broker is still yours to do.')}
      </p>
    </div>
  )
}
