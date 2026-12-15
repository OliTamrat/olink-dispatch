'use client'

import { useState } from 'react'
import { RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react'
import { api, type Approval, type FraudFlag } from '@/lib/api'
import { tone } from '@/lib/palette'
import { SectionLabel, Panel, StatusDot, btn } from '@/components/ui'
import { fmtTime } from '@/lib/utils'
import { t } from '@/lib/i18n'

type Ctx = NonNullable<Approval['context']>

const FIELD_LABEL: Record<string, () => string> = {
  verdict: () => t('our check'),
  legal_name: () => t('legal name'),
  dba_name: () => t('trade name'),
  phone: () => t('phone'),
  city: () => t('city'),
  state: () => t('state'),
  broker_authority: () => t('broker authority'),
  allowed_to_operate: () => t('allowed to operate'),
  out_of_service: () => t('out of service'),
  status_code: () => t('USDOT status'),
  dot_number: () => t('USDOT number'),
  bond_on_file: () => t('bond on file'),
}

/** One warning, in the reader's language. Unknown codes fall back to the server's sentence. */
export function fraudText(f: FraudFlag): string {
  const d = f.detail ?? {}
  const who = d.source === 'own' ? t('your company') : (d.owner ?? d.looks_like ?? '')
  switch (f.code) {
    case 'lookalike_domain':
      switch (d.how) {
        case 'hidden_domain': return t('The sender’s address starts like {known} but really belongs to {real}. It is not {who}.', { known: d.looks_like ?? '', real: d.real ?? d.sender ?? '', who })
        case 'other_ending': return t('{real} is not {known}: same name, different ending. It may be pretending to be {who}.', { real: d.real ?? '', known: d.looks_like ?? '', who })
        case 'look_alike_letters': return t('{real} is made to look like {known} ({who}).', { real: d.real ?? '', known: d.looks_like ?? '', who })
        case 'added_word': return t('{real} adds a word to {known} ({who}). Real companies rarely email from a second domain like that.', { real: d.real ?? '', known: d.looks_like ?? '', who })
        case 'typo': return t('{real} is one or two letters off {known} ({who}).', { real: d.real ?? '', known: d.looks_like ?? '', who })
      }
      return f.text
    case 'known_fraud': return t('Your office marked {domain} as fraud before.', { domain: d.domain ?? d.sender ?? '' })
    case 'reply_to_elsewhere': return t('Replies to this email would go to {domain}, not to the sender. Ours always go to the sender, but treat it as a warning sign.', { domain: d.reply_to ?? '' })
    case 'payment_change': return t('This email talks about new or changed payment, bank or remit-to details.')
    case 'new_billing_address': return t('It asks for invoices or paperwork to go to {address}, which isn’t the billing address you have for this broker.', { address: d.address ?? '' })
    case 'payment_papers': return t('It has a file named like banking or payment papers ({file}).', { file: d.files?.[0] ?? '' })
    case 'fmcsa_bad': return d.reasons?.length
      ? t('FMCSA’s record for {broker} has a problem: {reason}', { broker: d.broker ?? '', reason: d.reasons[0] })
      : t('FMCSA’s record for {broker} has a problem.', { broker: d.broker ?? '' })
    case 'fmcsa_changed': {
      const what = (d.changes ?? []).slice(0, 3).map(c => (FIELD_LABEL[c.field]?.() ?? c.label ?? c.field)).join(', ')
      return t('{broker}’s FMCSA record changed on {date} ({what}).', { broker: d.broker ?? '', date: d.on ?? '', what })
    }
  }
  return f.text
}

/** Whether a draft may be sent: a serious warning needs a phone check first. */
export function needsFraudCheck(ctx: Ctx | null | undefined): boolean {
  const flags = ctx?.fraud_flags ?? []
  return flags.some(f => f.severity === 'high') && !ctx?.fraud_checked_at
}

export function FraudPanel({ approvalId, ctx, warningOnly, onChecked, onClosed, onToast }: {
  approvalId: string
  ctx: Ctx
  /** A warning with no draft: the only answers are real or fraud. */
  warningOnly: boolean
  onChecked: (checkedAt: string) => void
  onClosed: (verdict: 'safe' | 'fraud', blockedDomain: string | null) => void
  onToast: (msg: string, ok: boolean) => void
}) {
  const [busy, setBusy] = useState<'' | 'safe' | 'fraud'>('')
  const flags = ctx.fraud_flags ?? []
  if (!flags.length) return null
  const high = flags.some(f => f.severity === 'high')
  const checked = !!ctx.fraud_checked_at

  async function answer(verdict: 'safe' | 'fraud') {
    setBusy(verdict)
    try {
      const r = await api.fraudVerdict(approvalId, verdict)
      if (r.closed) {
        onClosed(verdict, r.blocked_domain)
      } else {
        onChecked(new Date().toISOString())
        onToast(t('Marked as checked. You can send the reply now.'), true)
      }
    } catch (e) {
      onToast(String(e), false)
    } finally {
      setBusy('')
    }
  }

  return (
    <div data-testid="fraud-panel">
      <SectionLabel className="mt-0">{t('Fraud check')}</SectionLabel>
      <Panel>
        <div className="px-5 py-4" style={{ boxShadow: `inset 3px 0 0 ${checked ? tone.success : high ? tone.error : tone.warning}` }}>
          <div className="flex items-start gap-3">
            {checked
              ? <ShieldCheck size={20} className="shrink-0 mt-0.5" style={{ color: tone.success }} aria-hidden />
              : <ShieldAlert size={20} className="shrink-0 mt-0.5" style={{ color: high ? tone.error : tone.warning }} aria-hidden />}
            <div className="min-w-0 flex-1">
              <p className="text-[16px] font-medium text-t-primary">
                {checked
                  ? t('Checked by phone')
                  : high ? t('This could be a scam. Call before you reply or change anything.') : t('Check this sender before you reply.')}
              </p>
              <ul className="mt-3 space-y-2">
                {flags.map((f, i) => (
                  <li key={`${f.code}-${i}`} className="flex items-start gap-2.5 text-[15px] text-t-muted leading-relaxed">
                    <span className="mt-[9px] h-1.5 w-1.5 rounded-full shrink-0" style={{ background: f.severity === 'high' ? tone.error : tone.warning }} aria-hidden />
                    <span className="min-w-0 break-words">{fraudText(f)}</span>
                  </li>
                ))}
              </ul>
              {checked ? (
                <p className="text-[14px] text-t-subtle mt-3">
                  {t('{who} marked it real at {time}.', { who: ctx.fraud_checked_by ?? t('Someone'), time: fmtTime(ctx.fraud_checked_at ?? null) })}
                </p>
              ) : (
                <>
                  <p className="text-[14.5px] text-t-subtle mt-3 max-w-[68ch]">
                    {t('Call them on a number you already had, not one from this email. Nothing is sent, and no bank or billing detail should change, until you do.')}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 mt-4">
                    <button onClick={() => answer('safe')} disabled={!!busy} className={btn.secondary}>
                      {busy === 'safe' && <RefreshCw size={14} className="animate-spin" />}
                      {t('I called them, it’s real')}
                    </button>
                    <button onClick={() => answer('fraud')} disabled={!!busy} className={btn.secondary} style={{ color: tone.error }}>
                      {busy === 'fraud' && <RefreshCw size={14} className="animate-spin" />}
                      {t('It’s fraud')}
                    </button>
                  </div>
                  {warningOnly && (
                    <p className="text-[14px] text-t-subtle mt-3">
                      {t('“It’s fraud” files this email away and flags any new mail from the same domain.')}
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </Panel>
      <div className="mt-2 flex flex-wrap gap-x-4">
        {flags.some(f => f.code.startsWith('fmcsa')) && <StatusDot color={tone.muted} label={t('From FMCSA’s public record')} />}
      </div>
    </div>
  )
}
