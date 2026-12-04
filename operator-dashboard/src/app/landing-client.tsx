'use client'

import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight, ArrowUpRight, Check, ChevronLeft, ChevronRight, FileText, Languages,
  ScrollText, Sunrise, Truck, Users, Wallet, PlugZap, Navigation,
} from 'lucide-react'
import Haul from './_landing/haul'
import Pipeline from './_landing/pipeline'
import RouteRail, { type Stop } from './_landing/route-rail'
import './landing.css'

/* CSS custom properties are not part of React.CSSProperties. */
const sv = (o: Record<string, string>) => o as React.CSSProperties

const DEMO = 'mailto:support@olinkgo.us?subject=Olink%20Dispatch%20demo'

const STOPS: Stop[] = [
  { id: 'top', label: 'Pickup · Atlanta' },
  { id: 'dashboard', label: 'The dashboard' },
  { id: 'how', label: 'How an email moves' },
  { id: 'rule', label: 'What sends itself' },
  { id: 'apps', label: 'The apps' },
  { id: 'office', label: 'The back office' },
  { id: 'trust', label: 'Built to be trusted' },
  { id: 'pricing', label: 'Pricing' },
  { id: 'company', label: 'Olink Technologies' },
  { id: 'faq', label: 'Questions' },
]

const NAV_LINKS = [
  { href: '#dashboard', label: 'Dashboard' },
  { href: '#how', label: 'How it works' },
  { href: '#apps', label: 'Apps' },
  { href: '#pricing', label: 'Pricing' },
  { href: '#company', label: 'Company' },
]

const TOUR = [
  { key: 'home', tab: 'Home', src: '/landing/web-home.webp', b: 'Home.', p: 'Loads in flight, drivers on the road and the one thing that needs you today.' },
  { key: 'approvals', tab: 'Approvals', src: '/landing/web-approvals.webp', b: 'Approvals.', p: 'A load offer with the lane rate analysis and the drafted reply beside it. Only your tap sends it.' },
  { key: 'loads', tab: 'Loads', src: '/landing/web-loads.webp', b: 'Loads.', p: 'Every load with its route, driver, broker, rate and status, booked to delivered.' },
  { key: 'map', tab: 'Fleet map', src: '/landing/web-map.webp', b: 'Fleet map.', p: 'Every truck on the map, placed by the driver’s phone GPS.' },
]

const COMPANY = 'https://olink-technologies.vercel.app'

type Shot = { src: string; b: string; s: string }
const SHOTS: Record<'dispatch' | 'driver', Shot[]> = {
  dispatch: [
    { src: 'dispatch-map', b: 'Live map', s: 'Every truck on the map, from the driver’s phone GPS.' },
    { src: 'dispatch-inbox', b: 'Inbox', s: 'Broker email sorted by what each one wants.' },
    { src: 'dispatch-approve', b: 'Approvals', s: 'A load offer with the lane rate beside it. Your tap decides.' },
    { src: 'dispatch-loads', b: 'Loads', s: 'Every load and where it stands, booked to delivered.' },
    { src: 'dispatch-fleet', b: 'Fleet', s: 'Drivers and trucks, and who is on a load right now.' },
    { src: 'dispatch-payroll', b: 'Payroll', s: 'Settlements built from delivered loads, deductions included.' },
    { src: 'dispatch-business', b: 'Business', s: 'Revenue delivered, payroll, the load board and settings.' },
  ],
  driver: [
    { src: 'driver-home', b: 'Home', s: 'The next stop, and one slide to check in on arrival.' },
    { src: 'driver-loads', b: 'Loads', s: 'Today’s load and what comes next.' },
    { src: 'driver-load', b: 'Load detail', s: 'Stops, times and paperwork for one load.' },
    { src: 'driver-fuel', b: 'Fuel', s: 'Fuel stops logged as they happen.' },
    { src: 'driver-pay', b: 'Pay', s: 'Earnings, load by load.' },
    { src: 'driver-account', b: 'Account', s: 'Language, notifications and location sharing.' },
  ],
}

const PLANS = [
  {
    name: 'Starter', range: '1–5 trucks', m: 99, y: 990,
    blurb: 'Everything a small fleet needs to run AI dispatch.',
    feats: [
      ['AI email triage and auto-replies'],
      ['Load offer drafts with rate analysis'],
      ['Driver app in the phone browser, plus SMS'],
      ['Approval queue and audit log'],
      ['Up to 5 trucks'],
    ],
  },
  {
    name: 'Growth', range: '6–20 trucks', m: 249, y: 2490, hl: true,
    blurb: 'Scale dispatch across a growing fleet.',
    feats: [
      ['Everything in Starter'],
      ['Lane history and counter-offer help'],
      ['Driver settlements and payroll'],
      ['AI Load Finder', 'coming soon'],
      ['Up to 20 trucks'],
    ],
  },
  {
    name: 'Enterprise', range: '21+ trucks', m: 599, y: 5990,
    blurb: 'The full platform for established carriers.',
    feats: [
      ['Everything in Growth'],
      ['Priority support and onboarding'],
      ['Custom integrations'],
      ['ELD sync with Motive and Samsara', 'coming soon'],
      ['Unlimited trucks'],
    ],
  },
]

const FAQ = [
  {
    q: 'Will Olink ever accept a load or commit to a rate?',
    a: 'No. It will not accept a load, agree a rate, commit to a pickup or sign anything. Every load offer waits in your Approvals queue with the lane and rate beside it, and only your tap answers it.',
  },
  {
    q: 'Which email does it work with?',
    a: 'Gmail and Google Workspace, connected with Google sign-in. There are no forwarding rules to set up. Outlook support is on the way.',
  },
  {
    q: 'Do my drivers need to download an app?',
    a: 'No. You text them a link and the driver app opens in their phone browser at driver.olinkgo.us. Driver texts and the app work in English and Spanish.',
  },
  {
    q: 'What happens to an email it can’t sort?',
    a: 'It stays in your inbox, flagged for a person. Anything Olink isn’t sure about waits for you rather than guessing, and every decision is written to the audit log.',
  },
  {
    q: 'Is my email used to train AI?',
    a: 'No. Email content is used to run your dispatch and nothing else. It is not used to train AI models. The privacy policy has the details.',
  },
  {
    q: 'Does it track hours of service?',
    a: 'Only from a connected ELD. Olink never guesses hours of service. ELD sync with Motive and Samsara is being connected now.',
  },
  {
    q: 'What does the free trial include?',
    a: 'Seven days of the full product with no card to start. When you pick a plan, payment is taken at checkout.',
  },
  {
    q: 'Can my office team use it too?',
    a: 'Yes. Invite owners, dispatchers, driver managers and accountants. Each role sees what that job needs, and every account sees only your company’s data.',
  },
]

export default function LandingClient() {
  const root = useRef<HTMLDivElement>(null)
  const rail = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState(false)
  const [solid, setSolid] = useState(false)
  const [app, setApp] = useState<'dispatch' | 'driver'>('dispatch')
  const [yearly, setYearly] = useState(false)
  const [edge, setEdge] = useState({ start: true, end: false })
  const [tour, setTour] = useState(0)
  const [inHero, setInHero] = useState(true)

  /* nav background once the page moves; the route rail waits until the haul is over */
  useEffect(() => {
    const on = () => {
      setSolid(window.scrollY > 8)
      const h = document.getElementById('top')
      setInHero(!!h && window.scrollY < h.offsetHeight - window.innerHeight * 0.6)
    }
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])

  /* reveal on scroll */
  useEffect(() => {
    const els = Array.from(root.current?.querySelectorAll<HTMLElement>('.rv') ?? [])
    if (!('IntersectionObserver' in window)) { els.forEach(e => e.classList.add('in')); return }
    const io = new IntersectionObserver(es => {
      es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target) } })
    }, { threshold: 0.12, rootMargin: '0px 0px -60px 0px' })
    els.forEach(e => io.observe(e))
    return () => io.disconnect()
  }, [])

  /* mobile sheet: lock the page behind it, close on Escape */
  useEffect(() => {
    if (!menu) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false) }
    window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('keydown', esc); document.body.style.overflow = prev }
  }, [menu])

  /* app screens rail: arrows follow the scroll position */
  useEffect(() => {
    const el = rail.current
    if (!el) return
    el.scrollTo({ left: 0 })
    const on = () => setEdge({ start: el.scrollLeft < 8, end: el.scrollLeft + el.clientWidth > el.scrollWidth - 8 })
    on()
    el.addEventListener('scroll', on, { passive: true })
    window.addEventListener('resize', on)
    return () => { el.removeEventListener('scroll', on); window.removeEventListener('resize', on) }
  }, [app])

  const nudge = (d: number) => {
    const el = rail.current
    if (!el) return
    const card = el.querySelector<HTMLElement>('.ld-shot')
    el.scrollBy({ left: d * ((card?.offsetWidth ?? 300) + 28), behavior: 'smooth' })
  }

  const close = () => setMenu(false)

  return (
    <div className={`ld${inHero ? ' in-hero' : ''}`} ref={root}>
      <a className="ld-skip" href="#main">Skip to content</a>

      {/* ── nav ── */}
      <header className={`ld-nav${solid || menu ? ' solid' : ''}`}>
        <div className="ld-wrap">
          <a className="ld-brand" href="#top" onClick={close} aria-label="Olink Dispatch, back to top">
            <span className="ld-mark"><Truck size={16} strokeWidth={2.1} /></span>
            Olink Dispatch
          </a>
          <nav className="ld-links" aria-label="Sections">
            {NAV_LINKS.map(l => <a key={l.href} href={l.href}>{l.label}</a>)}
          </nav>
          <div className="ld-nav-r">
            <a className="ld-signin" href="/login">Sign in</a>
            <a className="ld-btn pri" href="/register">Start free trial</a>
            <button
              className={`ld-burger${menu ? ' on' : ''}`}
              aria-label={menu ? 'Close menu' : 'Open menu'}
              aria-expanded={menu}
              aria-controls="ld-sheet"
              onClick={() => setMenu(v => !v)}
            ><span /><span /></button>
          </div>
        </div>
      </header>
      <div className={`ld-sheet${menu ? ' on' : ''}`} id="ld-sheet" aria-hidden={!menu}>
        {NAV_LINKS.map((l, i) => (
          <a key={l.href} className="row" href={l.href} onClick={close} tabIndex={menu ? 0 : -1}>
            <small>0{i + 1}</small>{l.label}
          </a>
        ))}
        <div className="acts">
          <a className="ld-btn sec" href="/login" tabIndex={menu ? 0 : -1}>Sign in</a>
          <a className="ld-btn pri" href="/register" tabIndex={menu ? 0 : -1}>Start free trial</a>
          <span className="note">Seven days free · no card to start</span>
        </div>
      </div>
      <div className={`ld-scrim${menu ? ' on' : ''}`} onClick={close} aria-hidden="true" />

      <RouteRail stops={STOPS} hidden={menu} />

      <main className="ld-main" id="main">
        <Haul />

        {/* ── the dashboard ── */}
        <section className="ld-sec flush" id="dashboard">
          <div className="ld-wrap">
            <div className="ld-head split">
              <div>
                <span className="ld-eyebrow rv" data-exit="2">The dashboard</span>
                <h2 className="ld-h2 rv" style={sv({ '--d': '60ms' })}>The whole operation, <em>on one screen</em>.</h2>
              </div>
              <p className="ld-lede rv" style={sv({ '--d': '120ms' })}>
                This is the real web dashboard at dispatch.olinkgo.us, shown with a demo company. Inbox, approvals,
                loads, drivers and pay share one board, so nobody has to ask where a truck is.
              </p>
            </div>
            <div className="ld-tour-tabs rv" role="tablist" aria-label="Dashboard screens">
              {TOUR.map((t, i) => (
                <button key={t.key} role="tab" aria-selected={tour === i} aria-controls="ld-tour" onClick={() => setTour(i)}>
                  <small>0{i + 1}</small>{t.tab}
                </button>
              ))}
            </div>
            <div className="ld-tour-frame rv" id="ld-tour" role="tabpanel" aria-label={TOUR[tour].tab}>
              <div className="ld-tour-scroll">
                <div className="ld-tour-inner">
                  <div className="hl-chrome"><i /><i /><i /><span className="url">dispatch.olinkgo.us</span></div>
                  <div className="ld-tour-view">
                    {TOUR.map((t, i) => (
                      <img key={t.key} className={i === tour ? 'on' : ''} src={t.src} width={1389} height={868} loading="lazy" decoding="async"
                        alt={i === tour ? `Olink Dispatch web dashboard, ${t.tab}` : ''} aria-hidden={i !== tour} />
                    ))}
                  </div>
                </div>
              </div>
            </div>
            <span className="ld-swipe">Swipe across to see the whole screen</span>
            <div className="ld-tour-cap">
              <p aria-live="polite"><b>{TOUR[tour].b}</b>{TOUR[tour].p}</p>
              <a className="ld-btn sec" href="/register">Try it on your fleet <ArrowRight size={17} /></a>
            </div>
          </div>
        </section>

        {/* ── how an email moves ── */}
        <section className="ld-sec" id="how">
          <div className="ld-wrap">
            <div className="ld-head split">
              <div>
                <span className="ld-eyebrow rv" data-exit="3">How an email moves</span>
                <h2 className="ld-h2 rv" style={sv({ '--d': '60ms' })}>Five checks between a broker’s email and <em>your reply</em>.</h2>
              </div>
              <p className="ld-lede rv" style={sv({ '--d': '120ms' })}>
                Olink reads each email the way a careful dispatcher would, in order. Pick a sample to watch it run.
              </p>
            </div>
            <div className="rv" style={sv({ '--d': '120ms' })}><Pipeline /></div>
          </div>
        </section>

        {/* ── the rule ── */}
        <section className="ld-sec" id="rule">
          <div className="ld-wrap">
            <div className="ld-head split">
              <div>
                <span className="ld-eyebrow rv" data-exit="4">What sends itself</span>
                <h2 className="ld-h2 rv" style={sv({ '--d': '60ms' })}>Routine replies go out. <em>Money waits for you.</em></h2>
              </div>
              <p className="ld-lede rv" style={sv({ '--d': '120ms' })}>
                The line is fixed in the product, not a setting someone can bump. Olink never accepts a load,
                agrees a rate or signs for you.
              </p>
            </div>
            <div className="ld-rule">
              <div className="ld-lane rv" style={sv({ '--c': 'var(--green)' })}>
                <span className="ld-chip c-green">Can reply on its own</span>
                <h3>The questions you answer twenty times a day.</h3>
                <p>Only to brokers whose sender checks pass, and only when Olink is confident what the email wants.</p>
                <ul>
                  <li><span className="ld-tile" style={sv({ '--c': 'var(--blue)' })}><Navigation size={16} /></span>Check calls<small>status and ETA from the load</small></li>
                  <li><span className="ld-tile" style={sv({ '--c': 'var(--blue)' })}><FileText size={16} /></span>Info requests<small>MC, DOT, carrier details</small></li>
                  <li><span className="ld-tile" style={sv({ '--c': 'var(--amber)' })}><ScrollText size={16} /></span>Document requests<small>insurance certificate</small></li>
                </ul>
              </div>
              <div className="ld-lane rv" style={sv({ '--c': 'var(--amber)', '--d': '90ms' })}>
                <span className="ld-chip c-amber">Always waits for you</span>
                <h3>Anything that moves money or makes a promise.</h3>
                <p>These land in Approvals with a draft ready. You read it, change it if you like, and send it.</p>
                <ul>
                  <li><span className="ld-tile" style={sv({ '--c': 'var(--lilac)' })}><Truck size={16} /></span>Load offers<small>lane and rate side by side</small></li>
                  <li><span className="ld-tile" style={sv({ '--c': 'var(--green)' })}><FileText size={16} /></span>Rate confirmations<small>for your review</small></li>
                  <li><span className="ld-tile" style={sv({ '--c': 'var(--coral)' })}><Wallet size={16} /></span>W-9, EIN and banking asks<small>even from known brokers</small></li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* ── apps ── */}
        <section className="ld-sec" id="apps">
          <div className="ld-wrap">
            <div className="ld-head split">
              <div>
                <span className="ld-eyebrow rv" data-exit="5">The apps</span>
                <h2 className="ld-h2 rv" style={sv({ '--d': '60ms' })}>One system, from the office <em>to the cab</em>.</h2>
              </div>
              <p className="ld-lede rv" style={sv({ '--d': '120ms' })}>
                The dashboard, the dispatcher app and the driver app share one design and one set of words, so a
                status means the same thing on every screen. These are the real screens, shown with a demo company.
              </p>
            </div>
            <div className="ld-apps-top rv">
              <div className="ld-seg" role="tablist" aria-label="Which app">
                <button role="tab" aria-selected={app === 'dispatch'} onClick={() => setApp('dispatch')}>Dispatcher</button>
                <button role="tab" aria-selected={app === 'driver'} onClick={() => setApp('driver')}>Driver</button>
              </div>
              <div className="ld-arrows">
                <button className="ld-arrow" aria-label="Previous screens" disabled={edge.start} onClick={() => nudge(-1)}><ChevronLeft size={20} /></button>
                <button className="ld-arrow" aria-label="Next screens" disabled={edge.end} onClick={() => nudge(1)}><ChevronRight size={20} /></button>
              </div>
            </div>
            <div className="ld-shots" ref={rail} role="tabpanel" aria-label={app === 'dispatch' ? 'Dispatcher app screens' : 'Driver app screens'}>
              {SHOTS[app].map(s => (
                <figure className="ld-shot" key={app + s.src}>
                  <div className="ld-phone">
                    <img src={`/landing/${s.src}.webp`} width={660} height={1434} loading="lazy" decoding="async" alt={`${app === 'dispatch' ? 'Dispatcher' : 'Driver'} app: ${s.b}`} />
                  </div>
                  <figcaption><b>{s.b}</b><span>{s.s}</span></figcaption>
                </figure>
              ))}
            </div>
            <div className="ld-apps-note rv">
              {app === 'dispatch' ? (
                <span><b>Dispatchers</b> work from the web dashboard at <a href="https://dispatch.olinkgo.us">dispatch.olinkgo.us</a>.</span>
              ) : (
                <span><b>Drivers</b> open the app in their phone browser at <a href="https://driver.olinkgo.us">driver.olinkgo.us</a>. No app store needed.</span>
              )}
              <span>Dashboard, apps and driver texts in English and Spanish.</span>
            </div>
          </div>
        </section>

        {/* ── back office ── */}
        <section className="ld-sec" id="office">
          <div className="ld-wrap">
            <div className="ld-head split">
              <div>
                <span className="ld-eyebrow rv" data-exit="6">The back office</span>
                <h2 className="ld-h2 rv" style={sv({ '--d': '60ms' })}>The paperwork after the load, <em>done on the same board</em>.</h2>
              </div>
              <p className="ld-lede rv" style={sv({ '--d': '120ms' })}>
                Delivered loads turn into settlements, documents stay with their load, and your team sees what their job needs.
              </p>
            </div>
            <div className="ld-grid">
              <div className="ld-card rv">
                <span className="ld-tile" style={sv({ '--c': 'var(--green)' })}><Wallet size={17} /></span>
                <h3>Settlements and payroll</h3>
                <p>Weekly pay built from delivered loads, with recurring deductions applied to every settlement.</p>
                <div className="mini">
                  <div>Built from<b>Delivered loads</b></div>
                  <div>Deductions<b>Recurring, weekly</b></div>
                  <div>Covers<b>Drivers and office staff</b></div>
                </div>
              </div>
              <div className="ld-card rv" style={sv({ '--d': '70ms' })}>
                <span className="ld-tile" style={sv({ '--c': 'var(--amber)' })}><FileText size={17} /></span>
                <h3>Documents with the load</h3>
                <p>Rate confirmations, bills of lading and proof of delivery kept on the load they belong to.</p>
                <div className="mini">
                  <div>Rate con<b>On the load</b></div>
                  <div>BOL<b>On the load</b></div>
                  <div>POD<b>On the load</b></div>
                </div>
              </div>
              <div className="ld-card rv" style={sv({ '--d': '140ms' })}>
                <span className="ld-tile" style={sv({ '--c': 'var(--blue)' })}><Users size={17} /></span>
                <h3>Roles for the whole office</h3>
                <p>Owner, dispatcher, driver manager and accountant. Each role sees the screens that job needs.</p>
              </div>
              <div className="ld-card rv">
                <span className="ld-tile" style={sv({ '--c': 'var(--lilac)' })}><Sunrise size={17} /></span>
                <h3>The Olink brief</h3>
                <p>A plain-language read of your day, week or month. Every number in it is computed from your loads, never written by the AI.</p>
              </div>
              <div className="ld-card rv" style={sv({ '--d': '70ms' })}>
                <span className="ld-tile" style={sv({ '--c': 'var(--blue)' })}><Languages size={17} /></span>
                <h3>English and Spanish</h3>
                <p>The dashboard, the driver app and the texts drivers get, in the language each person picks.</p>
              </div>
              <div className="ld-card rv" style={sv({ '--d': '140ms' })}>
                <span className="ld-tile" style={sv({ '--c': 'var(--amber)' })}><PlugZap size={17} /></span>
                <h3>Load board and ELD <span className="ld-chip c-amber" style={{ marginLeft: 6, verticalAlign: 3 }}>Coming soon</span></h3>
                <p>Load board search and ELD sync with Motive and Samsara are being connected. Hours of service show only from a connected ELD.</p>
              </div>
            </div>
          </div>
        </section>

        {/* ── trust ── */}
        <section className="ld-sec" id="trust">
          <div className="ld-wrap">
            <div className="ld-head split">
              <div>
                <span className="ld-eyebrow rv" data-exit="7">Built to be trusted</span>
                <h2 className="ld-h2 rv" style={sv({ '--d': '60ms' })}>An assistant you can leave <em>alone with your inbox</em>.</h2>
              </div>
              <p className="ld-lede rv" style={sv({ '--d': '120ms' })}>
                Freight email is full of fraud and fine print. These rules are written into the product.
              </p>
            </div>
            <div className="ld-trust">
              {[
                ['It never takes a load for you', 'No accepted loads, no agreed rates, no signatures. Offers wait for your tap.'],
                ['It checks the sender first', 'Known broker domains plus SPF, DKIM and DMARC. Spoofed and blocked senders never get an automatic reply.'],
                ['It can’t make up a number', 'Every MC, DOT, phone number, amount, date and link in a draft is checked against your records before it can send.'],
                ['Banking asks always wait', 'Requests for a W-9, EIN or bank details go to your queue, even from a broker you know.'],
                ['Your data stays yours', 'Every record belongs to your company and every query is scoped to it. Your email is never used to train AI models.'],
                ['Everything is written down', 'Each AI action lands in the audit log: what came in, what Olink decided and what went out.'],
              ].map(([h, p], i) => (
                <div className="ld-tr rv" key={h} style={sv({ '--d': `${(i % 3) * 70}ms` })}>
                  <span className="ix">{i + 1}</span>
                  <h3>{h}</h3>
                  <p>{p}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ── pricing ── */}
        <section className="ld-sec" id="pricing">
          <div className="ld-wrap">
            <div className="ld-head split">
              <div>
                <span className="ld-eyebrow rv" data-exit="8">Pricing</span>
                <h2 className="ld-h2 rv" style={sv({ '--d': '60ms' })}>Priced by fleet size. <em>Seven days free.</em></h2>
              </div>
              <p className="ld-lede rv" style={sv({ '--d': '120ms' })}>
                Start with the full product and no card. Pick a plan when you are ready.
              </p>
            </div>
            <div className="ld-price-top rv">
              <div className="ld-seg" role="tablist" aria-label="Billing period">
                <button role="tab" aria-selected={!yearly} onClick={() => setYearly(false)}>Monthly</button>
                <button role="tab" aria-selected={yearly} onClick={() => setYearly(true)}>Yearly</button>
              </div>
              <span className="ld-save">Yearly is two months free</span>
            </div>
            <div className="ld-plans">
              {PLANS.map((p, i) => (
                <div className={`ld-plan rv${p.hl ? ' hl' : ''}`} key={p.name} style={sv({ '--d': `${i * 70}ms` })}>
                  <div className="nm">
                    <b>{p.name}</b>
                    <span className="rng">{p.range.toUpperCase()}</span>
                  </div>
                  <div className="amt">
                    <span className="n">${(yearly ? p.y : p.m).toLocaleString('en-US')}</span>
                    <span className="p">/ {yearly ? 'year' : 'month'}</span>
                  </div>
                  <div className="eq">{yearly ? `$${(p.y / 12).toFixed(2)} a month, billed yearly` : `or $${p.y.toLocaleString('en-US')} a year`}</div>
                  <p className="bl">{p.blurb}</p>
                  <ul>
                    {p.feats.map(([f, soon]) => (
                      <li key={f}><Check size={15} strokeWidth={2.4} /><span>{f}{soon && <span className="soon">{soon}</span>}</span></li>
                    ))}
                  </ul>
                  <a className={`ld-btn ${p.hl ? 'pri' : 'sec'}`} href="/register">Start free trial</a>
                </div>
              ))}
            </div>
            <div className="ld-price-fine rv">
              <span><Check size={15} strokeWidth={2.4} />Seven days free, no card to start</span>
              <span><Check size={15} strokeWidth={2.4} />No setup fee</span>
              <span><Check size={15} strokeWidth={2.4} />Prices in US dollars</span>
            </div>
          </div>
        </section>

        {/* ── the company ── */}
        <section className="ld-sec" id="company">
          <div className="ld-wrap">
            <div className="ld-head">
              <span className="ld-eyebrow rv" data-exit="9">The company behind it</span>
            </div>
            <div className="ld-co rv">
              <div className="decal">
                <span className="by">Built and run by</span>
                <p className="name">Olink<span>Technologies</span></p>
                <div className="tag"><span>Maryland, USA</span><span>Founder-led</span><span>Software company</span></div>
                <p className="story">
                  Olink Dispatch was built in the field first, sitting with dispatchers, then architected to run in production
                  from day one. <b>We build what we sell, and we run it.</b>
                </p>
                <p className="sig"><b>Oli Tamrat</b>, Founder and CEO. A certified cloud architect on Microsoft Azure and AWS who leads the design and engineering of every Olink product.</p>
                <div className="acts">
                  <a className="ld-btn dark" href={COMPANY} target="_blank" rel="noopener">Visit Olink Technologies <ArrowUpRight size={17} /></a>
                  <a className="ld-btn line" href="mailto:info@olinkgo.us">info@olinkgo.us</a>
                </div>
              </div>
              <div className="pr">
                {[
                  ['AI is accountable', 'Agents show their work, and a person approves anything that matters. Every decision is logged.'],
                  ['Safety is designed in', 'Safety shapes the product, not a settings page. In Dispatch, money and promises always wait for your yes.'],
                  ['Local by default', 'The user’s language, the user’s rules, the user’s data kept where it belongs.'],
                ].map(([h, p], i) => (
                  <div key={h}><i>0{i + 1}</i><h3>{h}</h3><p>{p}</p></div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* ── faq ── */}
        <section className="ld-sec" id="faq">
          <div className="ld-wrap ld-faq">
            <div className="ld-head" style={{ marginBottom: 0, alignContent: 'start' }}>
              <span className="ld-eyebrow rv" data-exit="10">Questions</span>
              <h2 className="ld-h2 rv" style={sv({ '--d': '60ms' })}>What owners ask <em>first</em>.</h2>
              <p className="ld-lede rv" style={sv({ '--d': '120ms' })}>
                Something else? Write to <a href="mailto:support@olinkgo.us">support@olinkgo.us</a> or read the <a href="/help">help centre</a>.
              </p>
            </div>
            <div>
              {FAQ.map(f => (
                <details className="ld-qa" key={f.q}>
                  <summary>{f.q}<i aria-hidden="true" /></summary>
                  <p>{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* ── closing ── */}
        <section className="ld-sec flush" style={{ paddingTop: 0 }}>
          <div className="ld-wrap">
            <div className="ld-cta rv">
              <span className="ld-eyebrow">Delivered · Charlotte, NC</span>
              <h2 className="ld-h2">Hand Olink the inbox. <em>Keep the yes.</em></h2>
              <p className="ld-lede">Connect Gmail, add your carrier details and invite your drivers. Seven days free, no card to start.</p>
              <div className="ld-cta-acts">
                <a className="ld-btn pri" href="/register">Start your free trial <ArrowRight size={17} /></a>
                <a className="ld-btn sec" href={DEMO}>Book a demo</a>
              </div>
              <i className="tape" aria-hidden="true" />
            </div>
          </div>
        </section>
      </main>

      {/* ── footer ── */}
      <footer className="ld-foot">
        <div className="ld-wrap">
          <div className="ld-foot-grid">
            <div className="ld-foot-brand">
              <a className="ld-brand" href="#top"><span className="ld-mark"><Truck size={16} strokeWidth={2.1} /></span>Olink Dispatch</a>
              <p>AI dispatch for small US trucking fleets. Reads the broker inbox, drafts the replies, tracks the drivers and runs the settlements.</p>
              <p>Built and run by <a href={COMPANY} target="_blank" rel="noopener">Olink Technologies</a>, Maryland, USA.</p>
            </div>
            <div>
              <h4>Product</h4>
              <ul>
                <li><a href="#dashboard">Dashboard</a></li>
                <li><a href="#how">How it works</a></li>
                <li><a href="#rule">What sends itself</a></li>
                <li><a href="#apps">Apps</a></li>
                <li><a href="#pricing">Pricing</a></li>
              </ul>
            </div>
            <div>
              <h4>Sign in</h4>
              <ul>
                <li><a href="https://dispatch.olinkgo.us">Dispatch dashboard</a></li>
                <li><a href="https://driver.olinkgo.us">Driver app</a></li>
                <li><a href="/register">Start free trial</a></li>
              </ul>
            </div>
            <div>
              <h4>Help</h4>
              <ul>
                <li><a href="mailto:support@olinkgo.us">support@olinkgo.us</a></li>
                <li><a href={DEMO}>Book a demo</a></li>
                <li><a href="/help">Help centre</a></li>
                <li><a href="/privacy">Privacy</a></li>
              </ul>
            </div>
          </div>
          <div className="ld-foot-bar">
            <span>&copy; 2026 Olink Technologies · Maryland, USA</span>
            <span className="mono">ODF-24187 · ATL → CLT · 245 MI · DELIVERED</span>
          </div>
        </div>
      </footer>
    </div>
  )
}
