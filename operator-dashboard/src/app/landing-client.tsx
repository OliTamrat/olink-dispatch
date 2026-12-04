'use client'

import { useEffect, useState } from 'react'
import { Truck } from 'lucide-react'
import { initLanding } from './landing-motion'
import './landing.css'

/* CSS custom properties are not part of React.CSSProperties. */
const sv = (o: Record<string, string>) => o as React.CSSProperties

export default function LandingClient() {
  const [menu, setMenu] = useState(false)

  useEffect(() => initLanding(), [])

  /* mobile sheet: lock the page behind it, close on Escape */
  useEffect(() => {
    if (!menu) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false) }
    window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('keydown', esc); document.body.style.overflow = prev }
  }, [menu])

  return (
    <>
      <div className="grain" aria-hidden="true"></div>
      
      <nav className="nav" id="nav">
        <a className="nav-brand" href="#c1">
          <span className="nav-mark"><Truck size={15} color="#fffdf7" /></span>
          Olink Dispatch
        </a>
        <div className="nav-links">
          <a className="nav-link" href="#c3">Product</a>
          <a className="nav-link" href="#c4">How it runs</a>
          <a className="nav-link" href="#c6">Pricing</a>
          <a className="nav-link" href="#c7">Questions</a>
        </div>
        <div className="nav-cta">
          <a className="nav-in" href="/login">Sign in</a>
          <a className="nav-go" href="/register">Start free trial</a>
          <button
            className={`nav-burger${menu ? ' on' : ''}`}
            id="nav-burger"
            aria-label={menu ? 'Close menu' : 'Open menu'}
            aria-expanded={menu}
            aria-controls="nav-sheet"
            onClick={() => setMenu(v => !v)}
          ><i></i><i></i></button>
        </div>

        <div className={`nav-sheet${menu ? ' on' : ''}`} id="nav-sheet" aria-hidden={!menu}>
          <a href="#c3" onClick={() => setMenu(false)}><span className="ns-n">01</span>Product</a>
          <a href="#c4" onClick={() => setMenu(false)}><span className="ns-n">02</span>How it runs</a>
          <a href="#c5" onClick={() => setMenu(false)}><span className="ns-n">03</span>What sends itself</a>
          <a href="#c6" onClick={() => setMenu(false)}><span className="ns-n">04</span>Pricing</a>
          <a href="#c7" onClick={() => setMenu(false)}><span className="ns-n">05</span>Questions</a>
          <div className="ns-foot">
            <a className="ns-in" href="/login">Sign in</a>
            <a className="ns-go" href="/register">Start free trial</a>
            <span className="ns-note">Seven days free · no card</span>
          </div>
        </div>
      </nav>
      <div className={`nav-scrim${menu ? ' on' : ''}`} onClick={() => setMenu(false)} aria-hidden="true"></div>
      {/* the lane, rebuilt for a phone: the route runs along the bottom edge */}
      <div className="mroad" id="mroad" aria-hidden="true">
        <div className="mroad-strip">
          <i className="mroad-done" id="mroad-done"></i>
          <span className="mroad-rig" id="mroad-rig">
            <Truck size={16} strokeWidth={1.9} aria-hidden="true" />
          </span>
        </div>
        <div className="mroad-meta"><b id="mroad-mi">0</b> mi · <span id="mroad-state">Parked</span></div>
      </div>
      
      
      
      {/* the lane: one route, drawn by scroll */}
      <svg className="lane-svg" id="lane" aria-hidden="true">
        <defs>
          <linearGradient id="beamGrad" x1="0" y1="1" x2="0" y2="0">
            <stop offset="0%" stopColor="#ffd9a8" stopOpacity=".85"/>
            <stop offset="100%" stopColor="#ffd9a8" stopOpacity="0"/>
          </linearGradient>
        </defs>
        <g id="lane-map"></g>
      </svg>
      <div className="hud" id="hud">
        <div className="hud-mi" id="hud-mi">0</div>
        <div className="hud-u">miles run</div>
        <div className="hud-s"><em></em><span id="hud-state">Parked</span></div>
      </div>
      
      {/* ══════ NIGHT ══════ */}
      <div className="night">
      
      <header className="hero" id="c1">
        <div className="hero-img" data-par="0.16">
          <video className="hero-vid" data-src="/hero-720.mp4" poster="/hero-poster.jpg"
                 muted loop playsInline preload="none" aria-hidden="true" />
        </div>
        <div className="hero-veil"></div>
        <div className="mile" aria-hidden="true">
          <div className="mile-sign"><span className="mile-w">MILE</span><span className="mile-n" id="mile-n">0</span></div>
          <div className="mile-post"></div>
          <span className="mile-l">Scroll</span>
        </div>
        <div className="hero-in">
          <span className="chap">Olink Dispatch</span>
          <h1><span className="h1-l" data-split>Automate your dispatch.</span><em className="acc" data-split>Win every load.</em></h1>
          <div className="hero-foot">
            <p>Olink reads every broker email the moment it lands, answers the routine ones from your verified carrier record, and puts every load offer in front of you with the reply already written. Nothing that arrives at midnight has to be answered at midnight.</p>
            <div className="hero-live">
              <a className="pill hero-pill" href="/register">Start free trial<i>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><line x1="7" y1="17" x2="17" y2="7"/><polyline points="7 7 17 7 17 17"/></svg>
                <svg className="ghost" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><line x1="7" y1="17" x2="17" y2="7"/><polyline points="7 7 17 7 17 17"/></svg>
              </i></a>
              <div className="hero-live-r"><em></em> Running live with Nehm Trucking, Chicago</div>
              <div className="hero-live-r" style={sv({color:'var(--n-ink4)'})}>Seven days free · no card</div>
            </div>
            
          </div>
        </div>
      </header>
      
      <section className="ledger" id="c2">
        <div className="ledger-row">
          <div className="card card--photo ph-band lcell rv">
            <div className="lcell-top">
              <span className="card-k">01</span>
              <svg className="viz" width="52" height="26" viewBox="0 0 52 26" aria-hidden="true">
                <path className="spark" d="M2 4 L11 9 L20 6 L29 15 L38 19 L50 22"/>
              </svg>
            </div>
            <div className="card-n"><span data-to="3" data-pre="&lt;" data-suf="s">&lt;0s</span></div>
            <div className="card-l">Average reply time</div>
            <div className="card-d">From the moment a broker email lands to a draft being ready.</div>
          </div>
          <div className="card card--photo ph-hero lcell rv" style={sv({'--d':'90ms'})}>
            <div className="lcell-top">
              <span className="card-k">02</span>
              <svg className="viz" width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
                <circle className="ringbg" cx="16" cy="16" r="14"/>
                <circle className="ringfg" cx="16" cy="16" r="14"/>
              </svg>
            </div>
            <div className="card-n"><span data-to="100" data-suf="%">0%</span></div>
            <div className="card-l">Emails logged</div>
            <div className="card-d">Every inbound message classified and written to the audit trail.</div>
          </div>
          <div className="card card--photo ph-cta lcell rv" style={sv({'--d':'180ms'})}>
            <div className="lcell-top">
              <span className="card-k">03</span>
              <svg className="viz wk" width="52" height="26" viewBox="0 0 52 26" aria-hidden="true">
                <rect x="0"  y="6" width="5" height="14" rx="1.5"/><rect x="8"  y="3" width="5" height="20" rx="1.5"/>
                <rect x="16" y="8" width="5" height="12" rx="1.5"/><rect x="24" y="2" width="5" height="22" rx="1.5"/>
                <rect x="32" y="7" width="5" height="13" rx="1.5"/><rect x="40" y="4" width="5" height="18" rx="1.5"/>
                <rect x="47" y="9" width="5" height="10" rx="1.5"/>
              </svg>
            </div>
            <div className="card-n">24/7</div>
            <div className="card-l">Inbox monitoring</div>
            <div className="card-d">Gmail push, not polling. Nothing waits for a cron job to notice it.</div>
          </div>
          <div className="card card--photo ph-quote lcell rv" style={sv({'--d':'270ms'})}>
            <div className="lcell-top">
              <span className="card-k">04</span>
              <svg className="viz" width="28" height="32" viewBox="0 0 28 32" aria-hidden="true">
                <path className="shield" d="M14 2 L25 7 V16 C25 23 20 28 14 30 C8 28 3 23 3 16 V7 Z"/>
                <path className="shield" d="M9.5 16 L13 19.5 L19 12.5" style={sv({strokeDasharray:'40', strokeDashoffset:'40'})}/>
              </svg>
            </div>
            <div className="card-n">0</div>
            <div className="card-l">Missed load offers</div>
            <div className="card-d">Offers never auto-send. They queue until you approve them.</div>
          </div>
        </div>
      </section>
      
      <section className="mark" aria-label="Olink Dispatch">
        <div className="mark-meta">
          <span>Olink Dispatch</span>
          <span>AI dispatch for small US fleets</span>
          <span>by Olink Technologies</span>
        </div>
        <div className="mark-word" aria-hidden="true"><span data-par="0.05">Dispatch</span></div>
      </section>

      <section className="prod" id="c3">
        <div className="prod-top">
          <div className="rv">
            <span className="chap">The product</span>
            <h2>Not a screenshot. <em className="acc">The actual thing.</em></h2>
          </div>
          <p className="rv" style={sv({'--d':'100ms'})}>Everything below runs in your browser right now. Click a broker email and watch it get classified, approve a load, follow the fleet, run a settlement.</p>
        </div>
      
        <div className="prod-stage">
          <nav className="frail" id="frail" aria-label="Product areas">
            <button className="card fitem on" data-v="inbox"><span className="card-k">01</span><span><span className="fitem-t">AI Email Auto-Reply</span><span className="fitem-d"><span>Every broker email is sorted by intent the moment it lands. Routine questions get a reply built only from your carrier record, and every MC, DOT, phone number and dollar figure in it is checked against that record before it can send.</span></span></span><span className="fitem-bar"><i></i></span></button>
            <button className="card fitem" data-v="approvals"><span className="card-k">02</span><span><span className="fitem-t">Approval Queue</span><span className="fitem-d"><span>Load offers and rate confirmations land here with the reply already written. Approve it, edit it or turn it down. Anything that commits a rate or a date waits for you.</span></span></span><span className="fitem-bar"><i></i></span></button>
            <button className="card fitem" data-v="fleet"><span className="card-k">03</span><span><span className="fitem-t">Live Fleet Map</span><span className="fitem-d"><span>Positions come straight from the driver app, so you see every truck without a check call. Assign the next load and move its status from the same screen.</span></span></span><span className="fitem-bar"><i></i></span></button>
            <button className="card fitem" data-v="pay"><span className="card-k">04</span><span><span className="fitem-t">Settlements</span><span className="fitem-d"><span>Delivered loads roll into each driver&rsquo;s weekly settlement, with fuel and the dispatch fee deducted, ready for you to review and pay.</span></span></span><span className="fitem-bar"><i></i></span></button>
          </nav>
          <p className="frail-note" id="frail-note" aria-live="polite"></p>
      
          <div className="rv" style={sv({'--d':'140ms'})}>
            <div className="win" id="win">
              <div className="win-bar">
                <div className="dots"><i></i><i></i><i></i></div>
                <span className="win-url">dispatch.olinkgo.us</span>
                <span className="win-badge" id="clock">09:41</span>
              </div>
              <div className="win-body">
                <nav className="sidebar" id="sidebar" aria-label="Sections">
                  <button className="sb on" data-v="inbox" aria-label="Inbox"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m2 7 10 7 10-7"/></svg></button>
                  <button className="sb" data-v="approvals" aria-label="Approvals"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="m9 15 2 2 4-4"/></svg></button>
                  <button className="sb" data-v="fleet" aria-label="Fleet"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="10" r="3"/><path d="M12 2a8 8 0 0 0-8 8c0 5.25 8 12 8 12s8-6.75 8-12a8 8 0 0 0-8-8z"/></svg></button>
                  <button className="sb" data-v="pay" aria-label="Settlements"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/></svg></button>
                </nav>
                <div className="stage">
                  <div className="view on" data-view="inbox">
                    <div className="vhead"><span className="vtitle">Inbox</span><span className="vsub">monitoring</span></div>
                    <div id="mail-list"></div>
                    <div className="draft" id="draft-box" hidden={true}>
                      <div className="draft-h">Drafted by <b>Gemini</b> · <span id="draft-ms">2.4s</span></div>
                      <div className="draft-t" id="typer"></div>
                      <div className="draft-acts"><button className="db pri" id="send-btn">Approve &amp; send</button><button className="db">Edit draft</button></div>
                    </div>
                  </div>
                  <div className="view" data-view="approvals">
                    <div className="vhead"><span className="vtitle">Approval queue</span><span className="vsub" id="apv-count">3 waiting</span></div>
                    <div id="apv-list"></div>
                  </div>
                  <div className="view" data-view="fleet">
                    <div className="vhead"><span className="vtitle">Fleet map</span><span className="vsub">3 on load</span></div>
                    <div className="map">
                      <svg viewBox="0 0 660 256" preserveAspectRatio="xMidYMid slice">
                        <path id="ln1" className="mlane" d="M60 204 C 170 184, 226 120, 330 126 S 500 164, 604 78"/>
                        <path id="ln2" className="mlane" d="M74 82 C 190 62, 250 136, 360 152 S 520 100, 610 174"/>
                        <path id="ln3" className="mlane" d="M50 134 C 190 224, 300 48, 420 100 S 540 216, 620 134"/>
                        <circle className="city" cx="60" cy="204" r="3"/><text className="city-t" x="70" y="214">ATL</text>
                        <circle className="city" cx="604" cy="78" r="3"/><text className="city-t" x="556" y="70">CHI</text>
                        <circle className="city" cx="74" cy="82" r="3"/><text className="city-t" x="84" y="74">DAL</text>
                        <circle className="city" cx="610" cy="174" r="3"/><text className="city-t" x="560" y="190">MEM</text>
                        <g id="trucks"></g>
                      </svg>
                    </div>
                    <div className="fleet-list">
                      <div className="fcard"><div className="fcard-n"><em></em> Ahmad K.</div><div className="fcard-m">ATL → CHI · <span>184</span> mi</div></div>
                      <div className="fcard"><div className="fcard-n"><em style={sv({background:'var(--sky)'})}></em> Marcus D.</div><div className="fcard-m">DAL → MEM · <span>312</span> mi</div></div>
                      <div className="fcard"><div className="fcard-n"><em style={sv({background:'var(--sun)'})}></em> Yonas T.</div><div className="fcard-m">IND → CLE · <span>97</span> mi</div></div>
                    </div>
                  </div>
                  <div className="view" data-view="pay">
                    <div className="vhead"><span className="vtitle">Settlement · Ahmad K.</span><span className="vsub">week 34</span></div>
                    <div className="pay" id="pay-sheet">
                      <div className="pay-r"><span>Load 44812 · ATL → CHI</span><b>$2,800.00</b></div>
                      <div className="pay-r"><span>Load 44819 · CHI → IND</span><b>$1,240.00</b></div>
                      <div className="pay-r"><span>Load 44826 · IND → CLE</span><b>$1,610.00</b></div>
                      <div className="pay-r neg"><span>Fuel card deductions</span><b>−$842.35</b></div>
                      <div className="pay-r neg"><span>Dispatch fee · 9%</span><b>−$509.40</b></div>
                      <div className="pay-tot"><span>Net pay</span><b id="net">$0.00</b></div>
                    </div>
                  </div>
                </div>
              </div>
              <div className="toasts" id="toasts"></div>
            </div>
          </div>
        </div>
      </section>
      
      <section className="guard">
        <div className="guard-top">
          <div className="rv">
            <span className="chap">Under the hood</span>
            <h2>Guardrails, <em className="acc">built in.</em></h2>
          </div>
          <p className="rv" style={sv({'--d':'100ms'})}>An AI that writes to brokers in your name has to be held to your record. These checks run on every email, whether you are watching or not.</p>
        </div>
        <div className="guard-row">
          <div className="card gstat rv"><span className="card-k">01</span><div className="card-n">5</div><div className="card-l">Known intents</div><p className="card-d">Info request, load offer, rate confirmation, check call and document request. Anything else waits for you.</p></div>
          <div className="card gstat rv" style={sv({'--d':'80ms'})}><span className="card-k">02</span><div className="card-n">85<small>%</small></div><div className="card-l">Confidence gate</div><p className="card-d">The default bar for a reply to send itself. Below it, the email goes to your queue.</p></div>
          <div className="card gstat rv" style={sv({'--d':'160ms'})}><span className="card-k">03</span><div className="card-n">3</div><div className="card-l">Sender checks</div><p className="card-d">SPF, DKIM and DMARC are read on every message, so a spoofed broker is easy to spot.</p></div>
          <div className="card gstat rv" style={sv({'--d':'240ms'})}><span className="card-k">04</span><div className="card-n">7</div><div className="card-l">Facts verified</div><p className="card-d">MC, DOT, EIN, phone, dollar amount, date and link. One mismatch and the draft is held.</p></div>
        </div>
      </section>

      <div className="pin-outer" id="c4">
        <div className="pin">
          <div className="pin-img" data-par="0.1"></div>
          <div className="pin-veil"></div>
          <div className="pin-in">
            <div className="pin-l">
              <span className="chap">How it runs</span>
              <h2>Three steps, <em className="acc">then it runs without you.</em></h2>
              <p>No forwarding rules, no IT work, no dispatcher salary. You authorize Gmail once and Olink starts reading the inbox the same minute.</p>
            </div>
            <div className="psteps" id="psteps">
              <div className="pstep on"><span className="pstep-n">01</span><div><h3>Connect Gmail</h3><p>One click authorizes read access to your dispatch inbox. Monitoring starts immediately through the Gmail API — nothing to forward, nothing to configure.</p></div></div>
              <div className="pstep"><span className="pstep-n">02</span><div><h3>Review and approve</h3><p>Info requests and check calls reply on their own. Load offers land in your queue with a finished draft waiting on a single tap.</p></div></div>
              <div className="pstep"><span className="pstep-n">03</span><div><h3>Track and settle</h3><p>Watch drivers live on the map, advance load status, and generate the week's settlements from completed loads in one click.</p></div></div>
            </div>
          </div>
          <div className="pin-prog"><i id="pin-bar"></i></div>
        </div>
      </div>
      
      </div>{/* /night */}
      
      {/* ══════ HALL ══════ */}
      <div className="hall">
      
      <section className="split" id="c5">
        <div className="split-head">
          <div className="rv">
            <span className="chap">The rule</span>
            <h2>What sends itself, <em className="acc">and what always waits.</em></h2>
          </div>
          <p className="rv" style={sv({'--d':'100ms'})}>This is the line the whole product is built on. Olink will never accept a rate or commit to a date on your behalf. The split below is enforced in the system, not a setting you have to remember to turn on.</p>
        </div>
        <div className="yard">
          <svg className="yard-road" id="yard-road" aria-hidden="true"><g id="yard-g"></g></svg>
      
          <div className="gate"><span className="gate-t">Gemini</span><span className="gate-s">classify</span></div>
          <span className="gate-lbl">Every inbound email</span>
      
          <div className="exit ex-auto rv" style={sv({'--d':'90ms'})} id="ex-auto">
            <div className="sign sign-green"><span className="sign-x">EXIT</span><span className="sign-t">Sends itself</span></div>
            <div className="exit-chips">
              <span className="echip"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>Info requests</span>
              <span className="echip"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>Check calls</span>
              <span className="echip"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>Document requests</span>
            </div>
            <p className="exit-note">No money, no promise. Drawn only from your carrier record: MC, DOT, insurance, availability. If a draft carries a number the record does not, it is held for you instead.</p>
          </div>
      
          <div className="exit ex-hold rv" style={sv({'--d':'150ms'})} id="ex-hold">
            <div className="sign sign-amber"><span className="sign-x">EXIT</span><span className="sign-t">Waits for you</span></div>
            <div className="exit-chips">
              <span className="echip"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>Load offers</span>
              <span className="echip"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>Rate confirmations</span>
              <span className="echip"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>Anything unclassified</span>
            </div>
            <p className="exit-note">Queued with a finished draft attached. Unclassifiable mail is never guessed at &mdash; it stays in your inbox, flagged, until a person reads it.</p>
          </div>
        </div>
        </section>
      
      <section className="seats">
        <div className="seats-head rv">
          <span className="chap">Who it serves</span>
          <h2>One system, <em className="acc">every seat in the cab.</em></h2>
        </div>
        <div className="seat-list">
          <article className="card card--photo ph-hero seat rv"><span className="card-k">01</span><div><h3 className="seat-t">Dispatcher</h3><p className="card-d">The web console and the dispatch app. Inbox, approval queue and fleet map in one place, on a desk or on the road.</p></div></article>
          <article className="card card--photo ph-band seat rv" style={sv({'--d':'70ms'})}><span className="card-k">02</span><div><h3 className="seat-t">Driver</h3><p className="card-d">Loads, status updates and location from the driver app on iPhone and Android, or a link you text them that opens in the browser.</p></div></article>
          <article className="card card--photo ph-cta seat rv" style={sv({'--d':'140ms'})}><span className="card-k">03</span><div><h3 className="seat-t">Owner</h3><p className="card-d">Weekly settlements, stored documents and a full audit trail of every action the AI took on your behalf.</p></div></article>
        </div>
      </section>

      <section className="cost" id="c6">
        <div className="cost-grid">
          <div className="cost-l rv">
            <span className="chap">What it costs</span>
            <h2>Starts at $99. <em className="acc">Grows when you do.</em></h2>
            <p>Everything is included at every size &mdash; the only thing that changes is how many drivers you run. Move the slider to find your number.</p>
            <div className="ctable">
              <div className="ctr"><span>AI inbox monitoring</span><b>included</b></div>
              <div className="ctr"><span>Load-offer drafting</span><b>included</b></div>
              <div className="ctr"><span>Driver app, iOS and Android</span><b>included</b></div>
              <div className="ctr"><span>Payroll and settlements</span><b>included</b></div>
              <div className="ctr"><span>Setup fee</span><b>$0</b></div>
              <div className="ctr"><span>Contract</span><b>none</b></div>
              <div className="ctr tot"><span>First seven days</span><b>free</b></div>
            </div>
          </div>
      
          <div className="card price-card rv" style={sv({'--d':'100ms'})}>
            <span className="pc-tier" id="tier-name">Starter</span>
            <div className="pc-amt"><span className="pc-cur">$</span><span className="pc-num" id="price-amt">99</span></div>
            <div className="pc-per">per month · billed monthly</div>
            <div>
              <div className="slider-top">
                <label className="slider-lbl" htmlFor="drivers">How many drivers?</label>
                <span className="slider-val"><span id="drv-n">2</span> drivers</span>
              </div>
              <input type="range" id="drivers" min="1" max="40" defaultValue="2" step="1" aria-label="Number of drivers" />
              <div className="slider-ticks"><span>1</span><span>10</span><span>20</span><span>30</span><span>40+</span></div>
            </div>
            <ul className="pc-feats">
              <li><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>Unlimited broker email</li>
              <li><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>Live fleet map</li>
              <li><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>Document storage</li>
              <li><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>Full audit trail</li>
            </ul>
            <a href="/register" className="pill">Start free trial<i>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><line x1="7" y1="17" x2="17" y2="7"/><polyline points="7 7 17 7 17 17"/></svg>
              <svg className="ghost" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><line x1="7" y1="17" x2="17" y2="7"/><polyline points="7 7 17 7 17 17"/></svg>
            </i></a>
            <p className="pc-note">No card to start. Cancel any time.</p>
          </div>
        </div>
      </section>
      
      <section className="quote">
        <div className="quote-grid">
        <div className="quote-img"><div data-par="0.08"></div></div>
        <div className="quote-body">
          <blockquote className="rv">Before Olink I was replying to broker emails at midnight. Now I <span>only touch the load offers.</span></blockquote>
          <div className="who rv" style={sv({'--d':'100ms'})}>
            <div className="who-av">NH</div>
            <div><div className="who-n">Nehm H.</div><div className="who-r">Owner, Nehm Trucking · Chicago</div></div>
          </div>
        </div>
        </div>
      </section>
      
      <section className="faq" id="c7">
        <div className="faq-grid">
          <div className="faq-side rv">
            <span className="chap">Questions</span>
            <h2>Everything worth <em className="acc">asking first.</em></h2>
            <p>Still unsure? Reply to the trial email and a person answers — there is no chatbot on the other end.</p>
          </div>
          <div>
            <div className="card card--paper qa rv"><span className="card-k">01</span><h3>Will Olink ever accept a load or commit to a rate?</h3><p>Never — it is a hard rule in the system. Olink will not accept a rate, commit to a pickup date, or sign a document without your explicit approval. Every load offer goes to your queue first.</p></div>
            <div className="card card--paper qa rv" style={sv({'--d':'70ms'})}><span className="card-k">02</span><h3>Do my drivers need to download an app?</h3><p>No. You text them a link and it opens in their phone browser. Native apps for iOS and Android exist for drivers who want them, but nothing is required to get started this week.</p></div>
          </div>
          <div>
            <div className="card card--paper qa rv" style={sv({'--d':'140ms'})}><span className="card-k">03</span><h3>How long does setup take?</h3><p>About an hour. You authorize Gmail in one click, add your carrier details once — MC, DOT, insurance — and invite your drivers. There are no forwarding rules to maintain and no IT work.</p></div>
            <div className="card card--paper qa rv" style={sv({'--d':'210ms'})}><span className="card-k">04</span><h3>What happens to emails it cannot classify?</h3><p>They stay in your inbox untouched and are flagged in the dashboard. Olink never guesses. Anything outside the five known intents waits for a human, and every decision lands in the audit log either way.</p></div>
            <div className="card card--paper qa rv" style={sv({'--d':'280ms'})}><span className="card-k">05</span><h3>What stops it from making something up?</h3><p>Two checks. A reply only sends itself when the classifier clears your confidence bar, 85% unless you change it. Then every MC, DOT, phone number, dollar amount, date and link in the draft is matched against your carrier record. If either check fails, the email waits in your queue.</p></div>
          </div>
        </div>
      </section>
      </div>{/* /hall */}
      
      {/* ══════ NIGHT ══════ */}
      <div className="night">
      <section className="cta" id="c8">
        <div className="cta-img" data-par="0.12"></div>
        <div className="cta-veil"></div>
        <div className="cta-in">
          <div>
            <span className="chap rv">Begin</span>
            <h2 className="rv" style={sv({'--d':'60ms'})}>Stop replying <em className="acc">at midnight.</em></h2>
            <p className="rv" style={sv({'--d':'120ms'})}>Seven days free. No setup fee, no card, no contract. Your inbox is monitored within the hour.</p>
            <div className="rv" style={sv({'--d':'180ms'})}>
              <a href="/register" className="pill">Start free trial<i>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><line x1="7" y1="17" x2="17" y2="7"/><polyline points="7 7 17 7 17 17"/></svg>
                <svg className="ghost" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><line x1="7" y1="17" x2="17" y2="7"/><polyline points="7 7 17 7 17 17"/></svg>
              </i></a>
            </div>
          </div>
          <div className="cta-side rv" style={sv({'--d':'220ms'})}>
            <div><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>Gmail authorized in one click — no forwarding rules</div>
            <div><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>Drivers invited by text, no app store required</div>
            <div><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>Every AI action written to an audit trail</div>
          </div>
        </div>
      </section>
      <footer>
        <div className="f-grid">
          <div className="f-brand">
            <div className="f-brand-n">Olink Dispatch</div>
            <p>AI dispatch for small US trucking fleets. Reads the broker inbox, drafts the replies, tracks the drivers, runs the settlements.</p>
            <span className="f-live"><em></em> Running live with Nehm Trucking, Chicago</span>
          </div>
          <div className="f-col">
            <div className="f-h">Product</div>
            <ul>
              <li><a href="#c3">The product</a></li>
              <li><a href="#c4">How it runs</a></li>
              <li><a href="#c5">What sends itself</a></li>
              <li><a href="#c6">Pricing</a></li>
            </ul>
          </div>
          <div className="f-col">
            <div className="f-h">Sign in</div>
            <ul>
              <li><a href="https://dispatch.olinkgo.us">Operator dashboard</a></li>
              <li><a href="https://driver.olinkgo.us">Driver app</a></li>
              <li><a href="#c7">Questions</a></li>
            </ul>
          </div>
          <div className="f-col">
            <div className="f-h">Contact</div>
            <ul>
              <li><a href="mailto:support@olinkgo.us">support@olinkgo.us</a></li>
              <li><a href="mailto:support@olinkgo.us?subject=Olink%20Dispatch%20demo">Book a demo</a></li>
              <li><a href="/help">Support centre</a></li>
            </ul>
          </div>
        </div>
        <div className="f-word" aria-hidden="true">Olink</div>
        <div className="f-bar">
          <span>&copy; 2026 Olink Technologies &middot; olinkgo.us</span>
          <span className="f-end"><i></i> End of route &middot; mile 620</span>
          <span><a href="/privacy">Privacy</a> &nbsp;&middot;&nbsp; <a href="/help">Support</a></span>
        </div>
      </footer>
      </div>
    </>
  )
}
