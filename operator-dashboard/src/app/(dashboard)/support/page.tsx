'use client'

import { useCallback, useEffect, useState } from 'react'
import { Book, FileText, Mail, Shield, ChevronRight } from 'lucide-react'
import Link from 'next/link'
import { PageHeader, Row, StatusDot } from '@/components/ui'
import { ListCard, ErrorBanner } from '@/components/ListKit'
import { tone } from '@/lib/palette'
import { api, type EldStatus } from '@/lib/api'
import { t } from '@/lib/i18n'

// FAQS and CONTACTS stay English here and are translated at render time
// (every q, a, label, sub and action is in src/i18n/es/settings.json).

const FAQS = [
  {
    q: 'How does the AI auto-reply decide what to send?',
    a: 'The classifier analyzes the broker email intent. For info requests, check calls, and document requests, the ReplyAgent drafts and sends a reply automatically. Load offers always go to the approval queue for your review.',
  },
  {
    q: 'What happens if I reject an approval?',
    a: 'The thread is marked as rejected and archived. No reply is sent to the broker. You can still manually reply from your email client.',
  },
  {
    q: 'Can I edit an AI draft before approving?',
    a: 'Yes — on the Approvals page, click "Edit" next to the draft reply. Your edited version is sent instead of the original AI draft.',
  },
  {
    q: 'Why is a driver showing as Idle?',
    a: 'Idle means the driver is not marked available, on a load or off duty, usually because they have not set a status in the driver app. Ask them to open the app and update it. A driver whose phone has stopped sending a position is flagged separately on the Drivers page.',
  },
  {
    q: 'How do I add a new driver?',
    a: 'Open Drivers and choose "Invite to driver app". The driver gets a text message with a link to the app. Office staff are invited from Settings → Team instead.',
  },
]

const CONTACTS = [
  { icon: Mail,   label: 'Email support', sub: 'support@olinkgo.us',             action: 'Send email', href: 'mailto:support@olinkgo.us' },
  { icon: Book,   label: 'Help center',   sub: 'Guides for dispatchers and drivers', action: 'Open',     href: '/help' },
  { icon: Shield, label: 'Privacy',       sub: 'How we handle your data',         action: 'Read',       href: '/privacy' },
  { icon: FileText, label: 'Terms of Service', sub: 'The rules for using Olink Dispatch', action: 'Read', href: '/terms' },
]

type Check = 'loading' | 'ok' | 'error'

export default function SupportPage() {
  // Real connection state for this carrier, not a hard-coded "Operational" list.
  const [gmail, setGmail] = useState<boolean>(false)
  const [gmailState, setGmailState] = useState<Check>('loading')
  const [eld, setEld] = useState<EldStatus | null>(null)
  const [eldState, setEldState] = useState<Check>('loading')

  const check = useCallback(() => {
    setGmailState('loading'); setEldState('loading')
    api.carrier.get().then(c => { setGmail(c.gmail_connected); setGmailState('ok') }).catch(() => setGmailState('error'))
    api.eld.status().then(s => { setEld(s); setEldState('ok') }).catch(() => { setEld(null); setEldState('error') })
  }, [])
  useEffect(() => { check() }, [check])

  const failed = gmailState === 'error' || eldState === 'error'
  const status = (state: Check, on: boolean, offColor: string) => state === 'loading'
    ? <span className="text-[14.5px] font-normal text-t-muted">{t('Checking…')}</span>
    : state === 'error'
      ? <span className="text-[14.5px] font-normal text-t-muted">{t('Couldn’t check')}</span>
      : <StatusDot color={on ? tone.success : offColor} label={on ? t('Connected') : t('Not connected')} />

  return (
    <div className="px-4 sm:px-5 md:px-8 py-7 md:py-9 max-w-[1400px]">
      <PageHeader
        eyebrow={t('Help')}
        title={t('Support')}
        subtitle={t('Answers to common questions, and how to reach us.')}
      />

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-4 xl:gap-6 items-start">
        <ListCard title={t('Common questions')} count={FAQS.length} className="min-w-0">
          <div className="divide-y divide-border">
            {FAQS.map((faq, i) => (
              <details key={i} className="group">
                <summary className="flex items-center justify-between gap-3 list-none cursor-pointer px-4 md:px-5 py-3.5 min-h-[52px] text-[15.5px] font-medium text-t-primary hover:bg-raised/70 transition-colors [&::-webkit-details-marker]:hidden">
                  {t(faq.q) /* i18n-ok */}
                  <ChevronRight size={15} className="text-t-subtle shrink-0 group-open:rotate-90 transition-transform" />
                </summary>
                <p className="px-4 md:px-5 pb-4 -mt-0.5 text-[15px] text-t-muted leading-relaxed max-w-[72ch]">{t(faq.a) /* i18n-ok */}</p>
              </details>
            ))}
          </div>
        </ListCard>

        <div className="min-w-0 flex flex-col gap-4">
          <ListCard title={t('Contact')}>
            <div className="divide-y divide-border">
              {CONTACTS.map(c => (
                <Row
                  key={c.label}
                  href={c.href}
                  className="md:px-5"
                  leading={
                    <span className="w-9 h-9 rounded-full border border-border bg-raised/60 flex items-center justify-center shrink-0">
                      <c.icon size={15} className="text-t-muted" />
                    </span>
                  }
                  title={t(c.label) /* i18n-ok */}
                  subtitle={c.href.startsWith('mailto:') ? c.sub : t(c.sub) /* i18n-ok: the email address stays as is */}
                  trailing={<span className="text-[14.5px] font-normal text-accent">{t(c.action) /* i18n-ok */} ›</span>}
                />
              ))}
            </div>
          </ListCard>

          {failed && (
            <ErrorBanner
              title={t('We couldn’t check your connections')}
              body={t('The server didn’t answer. Your connections may still be working.')}
              onRetry={check}
            />
          )}
          <ListCard
            title={t('Your connections')}
            right={<Link href="/settings?tab=connections" className="text-[14.5px] text-accent hover:underline">{t('Settings')} ›</Link>}
          >
            <div className="divide-y divide-border">
              <Row className="md:px-5" title="Gmail" subtitle={t('Where broker emails are read from')}
                trailing={status(gmailState, gmail, tone.error)} />
              <Row className="md:px-5" title={t('ELD')} subtitle={eld?.provider ? t('Hours of service from {provider}', { provider: eld.provider }) : t('Hours of service from your ELD')}
                trailing={status(eldState, !!eld?.connected, tone.muted)} />
            </div>
          </ListCard>
        </div>
      </div>
    </div>
  )
}
