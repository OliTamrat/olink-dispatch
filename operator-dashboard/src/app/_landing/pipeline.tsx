'use client'

import { useEffect, useRef, useState } from 'react'
import { Mail, Navigation, ShieldAlert } from 'lucide-react'

/* How one email moves through Olink, step by step. The three samples use
   made-up names; the steps and outcomes are the rules the product runs. */

type Row = { lab: string; val: string; chip: string; c: string }
type Sample = {
  key: string
  tab: string
  icon: JSX.Element
  c: string
  who: string
  initials: string
  org: string
  subj: string
  body: string
  rows: Row[]
  draftWho?: string
  draft?: string
  verdict: { c: string; b: string; s: string }
}

const STEPS = [
  { h: 'Is it freight?', p: 'A cheap filter skips newsletters, receipts and spam before any AI runs.' },
  { h: 'Who really sent it?', p: 'Known broker domains, SPF, DKIM and DMARC. Look-alike senders are held.' },
  { h: 'What does it want?', p: 'Load offer, rate confirmation, check call, info request, document request, or other.' },
  { h: 'Draft, then fact-check', p: 'Every MC, DOT, phone number, amount, date and link in a draft must match your records.' },
  { h: 'Send, or wait for you', p: 'Routine answers to verified brokers go out. Load offers and anything sensitive wait for you.' },
]

const SAMPLES: Sample[] = [
  {
    key: 'offer', tab: 'Load offer', icon: <Mail size={15} />, c: 'c-lilac',
    who: 'Dana Reyes', initials: 'DR', org: 'Ridgeline Logistics · broker',
    subj: 'Load available: Jacksonville, FL → Columbia, SC',
    body: 'Dry van, 42,000 lb, picks up tomorrow 8 AM. Paying $1,350. Can you cover it?',
    rows: [
      { lab: 'Freight?', val: 'Freight email, sent to the classifier', chip: 'Pass', c: 'c-green' },
      { lab: 'Sender', val: 'Known broker · SPF, DKIM, DMARC pass', chip: 'Verified', c: 'c-green' },
      { lab: 'Intent', val: 'Load offer · confidence 0.97', chip: 'Load offer', c: 'c-lilac' },
      { lab: 'Fact-check', val: '$1,350 and the pickup date match the email', chip: 'Clean', c: 'c-green' },
    ],
    draftWho: 'Draft · waiting in Approvals',
    draft: 'Hi Dana, thanks for the Jacksonville to Columbia load. Checking truck availability for tomorrow at 8 AM and will confirm shortly.',
    verdict: { c: 'c-amber', b: 'Waiting for you', s: 'Load offers never send themselves. It sits in Approvals with the lane and rate beside it.' },
  },
  {
    key: 'check', tab: 'Check call', icon: <Navigation size={15} />, c: 'c-blue',
    who: 'Marcus Webb', initials: 'MW', org: 'Summit Freight · broker',
    subj: 'Status on load ODF-24187?',
    body: 'Need an ETA for the Charlotte delivery, please.',
    rows: [
      { lab: 'Freight?', val: 'Freight email, sent to the classifier', chip: 'Pass', c: 'c-green' },
      { lab: 'Sender', val: 'Known broker · SPF, DKIM, DMARC pass', chip: 'Verified', c: 'c-green' },
      { lab: 'Intent', val: 'Check call · confidence 0.95', chip: 'Check call', c: 'c-blue' },
      { lab: 'Fact-check', val: 'Load number, status and ETA come from your records', chip: 'Clean', c: 'c-green' },
    ],
    draftWho: 'Reply · sent',
    draft: 'Thank you for the check call regarding Load ODF-24187. Current load status: in transit. Estimated arrival: 7:30 PM. Driver: Jordan Hale. We will keep you updated on any changes.',
    verdict: { c: 'c-green', b: 'Sent on its own', s: 'Check calls from verified brokers are answered from the load’s live status, and logged in the audit trail.' },
  },
  {
    key: 'spoof', tab: 'Look-alike sender', icon: <ShieldAlert size={15} />, c: 'c-coral',
    who: 'Accounts Payable', initials: 'AP', org: 'ridgeline-logistlcs · not the real domain',
    subj: 'New remit-to bank details for your invoices',
    body: 'Please send all future payments to the account below, effective today.',
    rows: [
      { lab: 'Freight?', val: 'Freight email, sent to the classifier', chip: 'Pass', c: 'c-green' },
      { lab: 'Sender', val: 'One letter off a known broker · DMARC fail', chip: 'Spoofed', c: 'c-coral' },
      { lab: 'Intent', val: 'Other · asks about banking', chip: 'Other', c: 'c-grey' },
      { lab: 'Reply', val: 'No automatic reply for this sender', chip: 'Held', c: 'c-coral' },
    ],
    verdict: { c: 'c-coral', b: 'Held for a person', s: 'Spoofed and blocked senders never get an automatic reply. It is flagged in your inbox.' },
  },
]

export default function Pipeline() {
  const ref = useRef<HTMLDivElement>(null)
  const [tab, setTab] = useState(0)
  const [step, setStep] = useState(-1)
  const [typed, setTyped] = useState(0)
  const [done, setDone] = useState(false)
  const [inView, setInView] = useState(false)
  const [picked, setPicked] = useState(false)
  const s = SAMPLES[tab]

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0.3 })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  useEffect(() => {
    if (!inView) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const draft = SAMPLES[tab].draft ?? ''
    if (reduce) { setStep(STEPS.length); setTyped(draft.length); setDone(true); return }
    setStep(-1); setTyped(0); setDone(false)
    const timers: number[] = []
    let k = 0
    for (let i = 0; i < STEPS.length; i++) timers.push(window.setTimeout(() => setStep(i), 350 + i * 760))
    const typeAt = 350 + 4 * 760
    let iv = 0
    timers.push(window.setTimeout(() => {
      iv = window.setInterval(() => {
        k += 3
        setTyped(Math.min(k, draft.length))
        if (k >= draft.length) {
          window.clearInterval(iv)
          setStep(STEPS.length)
          setDone(true)
          if (!picked) timers.push(window.setTimeout(() => setTab(t => (t + 1) % SAMPLES.length), 5200))
        }
      }, 22)
    }, draft ? typeAt : typeAt - 400))
    return () => { timers.forEach(t => window.clearTimeout(t)); window.clearInterval(iv) }
  }, [tab, inView, picked])

  const rowsShown = Math.max(0, Math.min(s.rows.length, step))

  return (
    <div className="ld-pipe" ref={ref}>
      <div>
        <div className="ld-tabs" role="tablist" aria-label="Sample emails">
          {SAMPLES.map((x, i) => (
            <button
              key={x.key}
              role="tab"
              className="ld-tab"
              aria-selected={i === tab}
              onClick={() => { setPicked(true); setTab(i) }}
            >
              <span className={x.c} style={{ color: 'var(--c)', display: 'inline-flex' }}>{x.icon}</span>
              {x.tab}
            </button>
          ))}
        </div>
        <ol className="ld-steps" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {STEPS.map((st, i) => (
            <li key={st.h} className={`ld-step${i === step ? ' on' : ''}${i < step ? ' done' : ''}`}>
              <span className="k">{i < step ? '✓' : `0${i + 1}`}</span>
              <div>
                <h3>{st.h}</h3>
                <p>{st.p}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>

      <div className="ld-console" role="tabpanel" aria-label={`${s.tab} sample`}>
        <div className="ld-console-bar">
          <i /><i /><i />
          <span>Inbox · sample email</span>
          <em>{done ? 'Done' : step >= 0 ? `Step ${Math.min(step + 1, STEPS.length)} of ${STEPS.length}` : 'New'}</em>
        </div>
        <div className="ld-mail">
          <div className="from">
            <span className="ld-av">{s.initials}</span>
            <span><b>{s.who}</b> · {s.org}</span>
          </div>
          <p className="subj">{s.subj}</p>
          <p className="body">{s.body}</p>
        </div>
        <div className="ld-results" aria-live="polite">
          {s.rows.slice(0, rowsShown).map(r => (
            <div className="ld-res" key={s.key + r.lab}>
              <span className="lab">{r.lab}</span>
              <span className="val">{r.val}</span>
              <span className={`ld-chip ${r.c}`}>{r.chip}</span>
            </div>
          ))}
          {s.draft && step >= 4 && (
            <div className="ld-draft" key={s.key + 'd'}>
              <div className="who">{s.draftWho}</div>
              {s.draft.slice(0, typed)}
              {!done && <span className="ld-caret" aria-hidden="true" />}
            </div>
          )}
          {done && (
            <div className={`ld-verdict ${s.verdict.c}`} key={s.key + 'v'}>
              <b style={{ color: 'var(--c)' }}>{s.verdict.b}</b>
              <span>{s.verdict.s}</span>
            </div>
          )}
          <p className="ld-sample">Sample email with made-up names. The steps and outcomes are the rules Olink runs.</p>
        </div>
      </div>
    </div>
  )
}
