'use client'

/**
 * olinkgo.us landing, redesign v5: Blue Hour lilac with the dusk lane, in the
 * Dispatch kit (Plus Jakarta Sans and JetBrains Mono, from next/font). The
 * hero is the road clip from the live site; the console and the app screens show sample data and say so.
 * Prices stay blank until they are agreed.
 */
import { useEffect, useId, useRef, useState } from 'react'
import './landing-v5.css'
import { BORDERS, CITY, HIGHWAYS, LAND, LANE, MAP_H, MAP_W } from './lane-map-data'

/* ---------- icons: the Dispatch v5 set, 24px grid, 1.75 stroke ---------- */
const P = {
  truck: '<path d="M3 6.5h10.5v9H3zM13.5 9.5h4l3.5 3.5v2.5h-7.5"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
  inbox: '<path d="M3 13h5l1.5 2.5h5L16 13h5M5.5 5h13L21 13v6H3v-6z"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  map: '<path d="M9 4L3 6.5V20l6-2.5 6 2.5 6-2.5V4l-6 2.5zM9 4v13.5M15 6.5V20"/>',
  nav: '<path d="M4 11l16-7-7 16-2-7z"/>',
  fuel: '<path d="M5 21V5.5A1.5 1.5 0 016.5 4h7A1.5 1.5 0 0115 5.5V21M4 21h12M15 9h2l2 2v6.5a1.5 1.5 0 01-3 0V14h-1M7.5 8h5"/>',
  pay: '<path d="M3 7h18v11H3zM3 11h18M7 15h3"/>',
  chart: '<path d="M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6"/>',
  file: '<path d="M6 3h8.5L19 7.5V21H6zM14 3v5h5M9 13h6M9 17h6"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0113 0M16 4.5a3.5 3.5 0 010 7M18 14a6.5 6.5 0 013.5 6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0115 0"/>',
  layers: '<path d="M12 4l9 4.5-9 4.5-9-4.5zM3 13l9 4.5 9-4.5"/>',
  ar: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  play: '<path d="M8 5v14l11-7z"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  mail: '<path d="M3 6h18v12H3zM3 7l9 6 9-6"/>',
  container: '<path d="M2 6.5h16v9H2zM18 13.5h3M6 17.5h.01"/><circle cx="6" cy="17.5" r="1.8"/><circle cx="11" cy="17.5" r="1.8"/>',
} as const
type IconName = keyof typeof P

function I({ n, className = '' }: { n: IconName; className?: string }) {
  return (
    <svg className={`i ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: P[n] }} />
  )
}

/* ---------- the lane mark: a rounded tile with the dusk lane crossing it ---------- */
function Mark() {
  const g = useId().replace(/:/g, '')
  const d = 'M5 26C12 26 13 17 18 13.5S25 7 27.5 7'
  return (
    <span className="mark" aria-hidden="true">
      <svg viewBox="0 0 32 32">
        <defs><linearGradient id={g} x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor="#6E8BFF" /><stop offset=".5" stopColor="#B9A8FF" /><stop offset="1" stopColor="#F3A98E" /></linearGradient></defs>
        <path d={d} fill="none" stroke={`url(#${g})`} strokeWidth={3.4} strokeLinecap="round" />
        <path d={d} fill="none" stroke="#fff" strokeWidth={1.2} strokeLinecap="round" strokeDasharray="1.5 4" opacity={0.55} />
        <circle cx="27" cy="7.2" r="2.7" fill="#fff" />
      </svg>
    </span>
  )
}

function Brand({ href = '#top' }: { href?: string }) {
  return <a className="brand" href={href} aria-label="Olink Dispatch home"><Mark /><span className="word">Olink Dispatch</span></a>
}

/* ---------- lane map: Census state lines, real cities, loads on real interstates (sample trucks) ---------- */
const LIVE = [{ k: 'ATL-CHI', t: '12', dur: 26 }, { k: 'KC-STL', t: '07', dur: 14 }, { k: 'DAL-MEM', t: '03', dur: 20 }, { k: 'GRR-CHI', t: '21', dur: 11 }, { k: 'NSH-ATL', t: '15', dur: 14 }]
/* label side for each city, so names sit clear of the lanes */
const LBL: Record<string, [number, number, 'start' | 'end']> = {
  CHI: [-10, -8, 'end'], GRR: [9, -7, 'start'], CLE: [9, -7, 'start'], IND: [10, 4, 'start'], STL: [-10, -7, 'end'], KC: [-10, -7, 'end'],
  OMA: [-10, -7, 'end'], DSM: [9, -7, 'start'], MEM: [-10, 4, 'end'], NSH: [-10, -6, 'end'], ATL: [10, 4, 'start'], DAL: [-10, 4, 'end'],
}
const mid = (d: string) => {
  const p = d.slice(1).split('L').map((s) => s.split(' ').map(Number))
  return p[Math.floor(p.length / 2)]
}

function LaneMap({ offer = false, slice = false, still = false }: { offer?: boolean; slice?: boolean; still?: boolean }) {
  const id = useId().replace(/:/g, '')
  return (
    <svg className="lanes" viewBox={`0 0 ${MAP_W} ${MAP_H}`} preserveAspectRatio={slice ? 'xMidYMid slice' : 'xMidYMid meet'} role="img" aria-label="Map of the Midwest and South with sample loads on their interstate routes">
      <defs>
        <linearGradient id={`${id}g`} gradientUnits="userSpaceOnUse" x1="200" y1="420" x2="600" y2="60"><stop offset="0" stopColor="#6E8BFF" /><stop offset=".5" stopColor="#B9A8FF" /><stop offset="1" stopColor="#F3A98E" /></linearGradient>
        <radialGradient id={`${id}v`} cx="50%" cy="50%" r="62%"><stop offset=".6" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#0A0B0E" stopOpacity=".8" /></radialGradient>
      </defs>
      <path className="land" d={LAND} />
      <path className="states" d={BORDERS} />
      <path className="hwy" d={HIGHWAYS} />
      {LIVE.map((l, n) => (
        <g key={l.k} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path id={`${id}p${n}`} d={LANE[l.k]} className="glow" stroke={`url(#${id}g)`} />
          <path d={LANE[l.k]} className="core" stroke={`url(#${id}g)`} />
          <path d={LANE[l.k]} className="flow" />
        </g>
      ))}
      {offer && (
        <path d={LANE['IND-CLE']} fill="none" stroke="#B9A8FF" strokeWidth={2.4} strokeDasharray="6 7" opacity={0.9} strokeLinecap="round" strokeLinejoin="round">
          {!still && <animate attributeName="stroke-dashoffset" from="0" to="-26" dur="1.2s" repeatCount="indefinite" />}
        </path>
      )}
      <g className="city">{Object.entries(CITY).map(([k, [x, y]]) => { const [dx, dy, an] = LBL[k]; return <g key={k}><circle cx={x} cy={y} r={4.5} /><text x={x + dx} y={y + dy} textAnchor={an}>{k}</text></g> })}</g>
      {LIVE.map((l, n) => {
        const [mx, my] = mid(LANE[l.k])
        return (
          <g key={l.k} className="trk" transform={still ? `translate(${mx} ${my})` : undefined}>
            <circle r={13} fill="rgba(185,168,255,.16)" />
            <circle r={8.5} fill="#0A0B0E" stroke="#fff" strokeWidth={2} />
            <text y={3.4} textAnchor="middle">{l.t}</text>
            {!still && <animateMotion dur={`${l.dur}s`} repeatCount="indefinite" rotate="0"><mpath href={`#${id}p${n}`} /></animateMotion>}
          </g>
        )
      })}
      {offer && (
        <g transform={`translate(${CITY.IND[0]} ${CITY.IND[1]})`}>
          <circle r={16} fill="none" stroke="#B9A8FF" strokeWidth={1.5} opacity={0.7}>
            {!still && <animate attributeName="r" values="8;22" dur="1.8s" repeatCount="indefinite" />}
            {!still && <animate attributeName="opacity" values=".8;0" dur="1.8s" repeatCount="indefinite" />}
          </circle>
        </g>
      )}
      <rect width={MAP_W} height={MAP_H} fill={`url(#${id}v)`} pointerEvents="none" />
    </svg>
  )
}

/* ---------- console snapshot, sample data ---------- */
function ConsoleMock({ still }: { still: boolean }) {
  const side: [IconName, string][] = [['layers', 'Command'], ['inbox', 'Inbox'], ['truck', 'Loads'], ['map', 'Fleet map'], ['users', 'Brokers'], ['file', 'Billing'], ['pay', 'Payroll']]
  return (
    <div className="mc">
      <aside className="mc-side" aria-hidden="true">
        <span className="brand"><Mark /><span className="word">Olink Dispatch</span></span>
        {side.map(([ic, label], i) => <a key={label} className={i === 0 ? 'on' : ''}><I n={ic} />{label}</a>)}
      </aside>
      <div className="mc-main">
        <div className="mc-hi">
          <p className="lab">Wednesday · sample data</p>
          <h4 style={{ marginTop: 8 }}>Good morning, Dana</h4>
          <p><b>3 load offers are waiting</b> · 4 of 6 trucks are on loads</p>
        </div>
        <div className="kpis card">
          <div><p>Booked this week</p><b className="num">$18,420</b><em>+12%</em></div>
          <div><p>Rate per mile</p><b className="num">$3.96</b><em>+$0.14</em></div>
          <div><p>Deadhead</p><b className="num">7.8%</b><em>−1.1 pts</em></div>
          <div><p>Loaded miles today</p><b className="num">2,140</b><em>on pace</em></div>
          <div><p>Reply time</p><b className="num">2 min</b><em className="w">3 waiting</em></div>
        </div>
        <div className="mc-grid">
          <div className="mc-map card"><span className="lab">Live lanes</span><LaneMap offer slice still={still} /></div>
          <div className="q card">
            <div className="top"><span className="lab">Clear the queue · 1 of 3</span><span className="st wt">Waiting on you</span></div>
            <div className="prog"><i /></div>
            <h5>Load offer · Pine Ridge Freight</h5>
            <div className="ln"><span>IND</span><i /><span>CLE</span></div>
            <div className="kv"><div>Rate<b>$1,120</b></div><div>Per mile<b>$3.54</b></div><div>Pickup<b>Wed 6 AM</b></div></div>
            <span className="st ok chip">Broker check passed</span>
            <p className="dr">Thanks, we can cover IND to CLE Wednesday 6 AM with a 53&apos; dry van at $1,120.</p>
            <div className="act"><span className="btn g">Pass</span><span className="btn g">Edit</span><span className="btn p">Approve and send</span></div>
          </div>
        </div>
      </div>
    </div>
  )
}

/* ---------- phone screens, sample data ---------- */
function DispatchPhone() {
  const tabs: [IconName, string][] = [['layers', 'Command'], ['inbox', 'Inbox'], ['truck', 'Loads'], ['map', 'Fleet'], ['chart', 'Business']]
  return (
    <div className="scr">
      <div className="sb"><span>6:02</span><span>●●●</span></div>
      <div className="hd2"><p className="lab">3 waiting · sample</p><h4>Command</h4></div>
      <div className="body">
        <div style={{ position: 'relative', paddingTop: 8 }}>
          <div className="oc card back" />
          <div className="oc card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><h5>Pine Ridge Freight</h5><span className="st wt">Offer</span></div>
            <div className="ln"><span>IND</span><i /><span>CLE</span></div>
            <div className="kv"><div>Rate<b>$1,120</b></div><div>Per mile<b>$3.54</b></div><div>Pickup<b>Wed 6 AM</b></div></div>
          </div>
        </div>
        <div className="sw"><span>← Pass</span><span className="r">Approve →</span></div>
        <div className="row2 card"><p>Truck 21 fits</p><span>22 mi deadhead</span></div>
        <div className="row2 card"><p>Check call answered</p><span>5:48</span></div>
      </div>
      <div className="spot" aria-hidden="true">
        <span className="cone" />
        {tabs.map(([ic, label], i) => <span key={label} className={`tb${i === 0 ? ' on' : ''}`}><I n={ic} />{label}{i === 1 && <em>3</em>}</span>)}
      </div>
    </div>
  )
}

function DriverPhone() {
  const tabs: [IconName, string][] = [['nav', 'Drive'], ['container', 'Loads'], ['fuel', 'Fuel'], ['pay', 'Pay'], ['user', 'Me']]
  return (
    <div className="scr">
      <div className="sb"><span>5:40</span><span>●●●</span></div>
      <div className="hd2"><p className="lab">Truck 21 · sample</p><h4>Drive</h4></div>
      <div className="body">
        <div className="big card">
          <p className="lab">Next stop · pickup</p>
          <h5>Indianapolis, IN</h5>
          <p>Wed 6:00 AM · Dock 4 · 22 mi</p>
          <span className="btn p">Start navigation</span>
        </div>
        <div className="hos">
          <div className="card"><b className="num">6h 10m</b><span>Drive left</span><div className="bar-hos"><i style={{ width: '56%' }} /></div></div>
          <div className="card"><b className="num">9h 40m</b><span>Shift left</span><div className="bar-hos"><i style={{ width: '70%' }} /></div></div>
          <div className="card"><b className="num">41h</b><span>Week left</span><div className="bar-hos"><i style={{ width: '58%' }} /></div></div>
        </div>
      </div>
      <div className="notch" aria-hidden="true">
        <svg className="edge" viewBox="0 0 240 84" preserveAspectRatio="none">
          <path d="M0 54.0 L2 44.0 L4 41.7 L6 43.4 L8 45.0 L10 46.5 L12 47.9 L14 49.1 L16 50.1 L18 50.9 L20 51.5 L22 51.9 L24 52.0 L26 51.9 L28 51.5 L30 50.9 L32 50.1 L34 49.1 L36 47.9 L38 46.5 L40 45.0 L42 43.4 L44 41.7 L46 40.0 L48 38.3 L50 36.6 L52 35.0 L54 33.5 L56 32.1 L58 30.9 L60 29.9 L62 29.1 L64 28.5 L66 28.1 L68 28.0 L70 28.0 L72 28.0 L74 28.0 L76 28.0 L78 28.0 L80 28.0 L82 28.0 L84 28.0 L86 28.0 L88 28.0 L90 28.0 L92 28.0 L94 28.0 L96 28.0 L98 28.0 L100 28.0 L102 28.0 L104 28.0 L106 28.0 L108 28.0 L110 28.0 L112 28.0 L114 28.0 L116 28.0 L118 28.0 L120 28.0 L122 28.0 L124 28.0 L126 28.0 L128 28.0 L130 28.0 L132 28.0 L134 28.0 L136 28.0 L138 28.0 L140 28.0 L142 28.0 L144 28.0 L146 28.0 L148 28.0 L150 28.0 L152 28.0 L154 28.0 L156 28.0 L158 28.0 L160 28.0 L162 28.0 L164 28.0 L166 28.0 L168 28.0 L170 28.0 L172 28.0 L174 28.0 L176 28.0 L178 28.0 L180 28.0 L182 28.0 L184 28.0 L186 28.0 L188 28.0 L190 28.0 L192 28.0 L194 28.0 L196 28.0 L198 28.0 L200 28.0 L202 28.0 L204 28.0 L206 28.0 L208 28.0 L210 28.0 L212 28.0 L214 28.0 L216 28.1 L218 28.3 L220 28.7 L222 29.3 L224 30.0 L226 30.9 L228 32.1 L230 33.5 L232 35.2 L234 37.4 L236 40.1 L238 44.0 L240 54.0 L240 58 Q240 84 214 84 L26 84 Q0 84 0 58 Z" fill="#14171F" stroke="rgba(238,234,227,.14)" />
        </svg>
        <span className="orb"><I n="nav" /></span>
        <div className="tabs">{tabs.map(([ic, label], i) => <span key={label} className={`tb${i === 0 ? ' on' : ''}`}><I n={ic} />{label}</span>)}</div>
      </div>
    </div>
  )
}

/* ---------- page ---------- */
const STOPS = [['console', 'Console'], ['rules', 'Rules'], ['apps', 'Apps'], ['how', 'Setup'], ['pricing', 'Pricing']] as const

/* Preview builds sit behind Vercel sign-in, and iPhone Safari loads video
   without that sign-in, so it gets the login page instead of the clip.
   Previews therefore play the same file from the public live site. */
const HERO_SRC = process.env.NEXT_PUBLIC_VERCEL_ENV === 'preview' ? 'https://olinkgo.us/hero-720.mp4' : '/hero-720.mp4'

/* Raw markup so the served HTML has every attribute iPhone Safari checks before it autoplays. */
const HERO_VIDEO = `<video src="${HERO_SRC}" poster="/hero-poster.jpg" muted autoplay loop playsinline webkit-playsinline preload="auto" disablepictureinpicture disableremoteplayback aria-hidden="true" tabindex="-1"></video>`

export default function LandingClient() {
  const [menu, setMenu] = useState(false)
  const [still, setStill] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const [app, setApp] = useState<'dispatch' | 'driver'>('dispatch')
  const vidRef = useRef<HTMLDivElement>(null)
  const railRef = useRef<HTMLDivElement>(null)
  const fillRef = useRef<HTMLDivElement>(null)
  const dotRef = useRef<HTMLDivElement>(null)
  const heroRef = useRef<HTMLElement>(null)
  const stopRefs = useRef<(HTMLDivElement | null)[]>([])

  /* reduced motion: show the finished demo, park the trucks */
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const set = () => setStill(mq.matches)
    set()
    mq.addEventListener('change', set)
    return () => mq.removeEventListener('change', set)
  }, [])

  /* hero clip. The <video> is written as raw HTML (HERO_VIDEO) so the page as
     served already carries muted, autoplay and playsinline: React drops the
     muted attribute from server HTML, and iPhone Safari only autoplays video
     it can see is muted. It plays whatever the Reduce Motion setting, like the
     live site; only data saver keeps the poster. If iOS still refuses (Low
     Power Mode), the clip starts on the visitor's first tap. */
  useEffect(() => {
    const v = vidRef.current?.querySelector('video')
    if (!v) return
    v.muted = true
    v.defaultMuted = true
    // Backup for a preview built without the env flag: never ask a signed-in host for the clip.
    if (location.hostname.endsWith('.vercel.app') && v.getAttribute('src')?.startsWith('/')) {
      v.src = 'https://olinkgo.us/hero-720.mp4'
    }
    const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
    if (c && (c.saveData || /^(slow-)?2g$/.test(c.effectiveType || ''))) {
      v.pause(); v.removeAttribute('src'); v.load(); return
    }
    const gestures = ['touchend', 'pointerup', 'keydown'] as const
    const show = () => { v.classList.add('on'); gestures.forEach(g => window.removeEventListener(g, retry)) }
    const go = () => { const pr = v.play(); if (pr && pr.catch) pr.catch(() => {}) }
    const retry = () => { if (v.paused) go() }
    v.addEventListener('playing', show)
    v.addEventListener('canplay', retry, { once: true })
    gestures.forEach(g => window.addEventListener(g, retry, { passive: true }))
    const back = () => { if (document.visibilityState === 'visible') retry() }
    document.addEventListener('visibilitychange', back)
    if (!v.paused) show(); else go()
    return () => {
      v.removeEventListener('playing', show)
      v.removeEventListener('canplay', retry)
      gestures.forEach(g => window.removeEventListener(g, retry))
      document.removeEventListener('visibilitychange', back)
    }
  }, [])

  /* header blur and the scroll rail */
  useEffect(() => {
    const secs = STOPS.map(([id]) => document.getElementById(id))
    const tick = () => {
      const y = window.scrollY, vh = window.innerHeight
      const max = Math.max(1, document.documentElement.scrollHeight - vh)
      setScrolled(y > 24)
      const rail = railRef.current, hero = heroRef.current
      if (!rail || !hero) return
      const H = rail.clientHeight
      rail.classList.toggle('on', y > hero.offsetHeight * 0.55)
      const p = y / max
      if (fillRef.current) fillRef.current.style.height = `${p * H}px`
      if (dotRef.current) dotRef.current.style.top = `${p * H - 13}px`
      secs.forEach((s, i) => {
        const el = stopRefs.current[i]
        if (!s || !el) return
        const a = Math.min(1, Math.max(0, (s.offsetTop - vh * 0.4) / max))
        el.style.top = `${a * H - 5}px`
        el.classList.toggle('hit', p >= a - 0.001)
      })
    }
    window.addEventListener('scroll', tick, { passive: true })
    window.addEventListener('resize', tick)
    tick()
    return () => { window.removeEventListener('scroll', tick); window.removeEventListener('resize', tick) }
  }, [])

  /* mobile menu: lock the page behind it, close on Escape */
  useEffect(() => {
    if (!menu) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false) }
    window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('keydown', esc); document.body.style.overflow = prev }
  }, [menu])

  const nav: [string, string][] = [['#console', 'Product'], ['#how', 'How it works'], ['#apps', 'Apps'], ['#pricing', 'Pricing'], ['#faq', 'Questions']]
  const dl = (ms: number) => ({ ['--dl' as string]: `${ms}ms` }) as React.CSSProperties

  return (
    <div className="lv5">
      <header className={`hd${scrolled || menu ? ' sc' : ''}`}>
        <div className="in row">
          <Brand />
          <nav className="nav" aria-label="Main">{nav.map(([h, l]) => <a key={h} href={h}>{l}</a>)}</nav>
          <div className="hr">
            <a className="btn q sm si" href="/login">Sign in</a>
            <a className="btn p sm" href="/register">Start free trial</a>
            <button className="menu-b" aria-label={menu ? 'Close menu' : 'Open menu'} aria-expanded={menu} aria-controls="lv5-sheet" onClick={() => setMenu(v => !v)}>
              <I n={menu ? 'x' : 'menu'} />
            </button>
          </div>
        </div>
        <div id="lv5-sheet" className={`sheet${menu ? ' on' : ''}`} hidden={!menu}>
          {nav.map(([h, l]) => <a key={h} href={h} onClick={() => setMenu(false)}>{l}</a>)}
          <a href="/login" onClick={() => setMenu(false)}>Sign in</a>
          <a className="btn p" href="/register">Start free trial</a>
        </div>
        <div className="lane-rule" />
      </header>

      <div className="rail" ref={railRef} aria-hidden="true">
        <div className="fill" ref={fillRef} />
        <div className="dot" ref={dotRef}><I n="truck" /></div>
        {STOPS.map(([id, label], i) => <div key={id} className="stop" ref={el => { stopRefs.current[i] = el }}><span>{label}</span></div>)}
      </div>

      <main id="top">
        <section className="hero" ref={heroRef} aria-labelledby="ht">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="poster" src="/hero-poster.jpg" alt="" />
          <div ref={vidRef} dangerouslySetInnerHTML={{ __html: HERO_VIDEO }} />
          <div className="sh" />
          <div className="in hc">
            <p className="pill glass rise" style={dl(60)}><span className="live" />Running live with Nehm Trucking, Chicago</p>
            <h1 id="ht" className="d rise" style={dl(140)}><span>Every broker email.</span><span>Every load offer.</span><span className="dusk">Handled before sunrise.</span></h1>
            <div className="hf rise" style={dl(240)}>
              <p className="sub">Olink reads every broker email, writes the reply in seconds and puts each load offer in front of you with the truck that fits. You approve. It sends.</p>
              <div className="ctas">
                <a className="btn p lg" href="/register">Start free trial<I n="ar" /></a>
                <a className="btn g lg" href="#console"><I n="play" />See the console</a>
              </div>
              <p className="lab fine">Seven days free · no card</p>
            </div>
          </div>
        </section>

        <section className="stats" aria-label="What it does today">
          <div className="in sg">
            <div><b className="num">Draft first</b><p>Each load offer arrives with a reply written for you to check.</p></div>
            <div><b className="num">You approve</b><p>Nothing goes to a broker until you tap Approve.</p></div>
            <div><b className="num">Day or night</b><p>New broker mail is read as it comes in.</p></div>
            <div><b className="num">On the record</b><p>Each offer, reply and change is kept in a history you can check.</p></div>
          </div>
        </section>

        <section id="console" className="sec" aria-labelledby="ct">
          <div className="in">
            <div className="kick"><i /><span className="lab">The console</span></div>
            <h2 id="ct" className="d">Your whole morning, on one map.</h2>
            <p className="lede">Every truck on its lane, every offer with the reply already written, and the hours each driver has left. Clear the queue in one pass.</p>
            <div className="browser" aria-label="Dispatcher console, sample data">
              <div className="fbar2"><i /><i /><i /><span>dispatch.olinkgo.us</span></div>
              <ConsoleMock still={still} />
            </div>
          </div>
        </section>

        <section id="rules" className="sec tight" aria-labelledby="rt">
          <div className="in">
            <div className="kick"><i /><span className="lab">The line it never crosses</span></div>
            <h2 id="rt" className="d">What sends itself, and what always waits.</h2>
            <p className="lede">Olink never accepts a rate or commits to a date for you. The split is built into the system, not a setting you have to remember.</p>
            <div className="split">
              <div className="sp card"><span className="st ok">Sends itself</span><h3 className="d">No money, no promise.</h3><p>Answered only from your verified carrier record. Nothing is made up.</p><ul><li><I n="check" />Info requests</li><li><I n="check" />Document requests</li><li><I n="check" />Check calls</li></ul></div>
              <div className="sp card wait"><span className="st wt">Waits for you</span><h3 className="d">Queued with the draft attached.</h3><p>Approve, edit or pass in one move. Mail it can&apos;t sort stays in your inbox, flagged.</p><ul><li><I n="clock" />Load offers</li><li><I n="clock" />Rate confirmations</li><li><I n="clock" />Anything unclear</li></ul></div>
            </div>
          </div>
        </section>

        <section id="apps" className="sec tight" aria-labelledby="at">
          <div className="in ag">
            <div>
              <div className="kick"><i /><span className="lab">Two apps, one fleet</span></div>
              <h2 id="at" className="d">The office in your pocket. The load in your driver&apos;s.</h2>
              <ul className="feat">
                <li><span className="ic"><I n="check" /></span><div><b>Olink Dispatch, for owners</b><span>Swipe right to approve and send, left to pass. The queue is clear before the coffee is.</span></div></li>
                <li><span className="ic"><I n="nav" /></span><div><b>Olink Driver, made for the cab</b><span>Next stop and hours left always in view. Big buttons a thumb can hit at a fuel island.</span></div></li>
                <li><span className="ic"><I n="pay" /></span><div><b>Pay drivers can read</b><span>Every settlement line in plain words, fuel and dispatch fee shown.</span></div></li>
              </ul>
            </div>
            <div className="appv" aria-label="Sample app screens">
              <div className="seg" role="tablist" aria-label="Choose an app">
                <button type="button" role="tab" id="tab-dispatch" aria-controls="ph-dispatch" aria-selected={app === 'dispatch'} onClick={() => setApp('dispatch')}>Olink Dispatch<small>For owners</small></button>
                <button type="button" role="tab" id="tab-driver" aria-controls="ph-driver" aria-selected={app === 'driver'} onClick={() => setApp('driver')}>Olink Driver<small>For drivers</small></button>
              </div>
              <div className="stage">
                <div className={`phone${app === 'dispatch' ? ' on' : ''}`} id="ph-dispatch" role="tabpanel" aria-labelledby="tab-dispatch" aria-hidden={app !== 'dispatch'}><DispatchPhone /></div>
                <div className={`phone${app === 'driver' ? ' on' : ''}`} id="ph-driver" role="tabpanel" aria-labelledby="tab-driver" aria-hidden={app !== 'driver'}><DriverPhone /></div>
              </div>
              <p className="lab cap">{app === 'dispatch' ? 'Olink Dispatch · sample screen' : 'Olink Driver · sample screen'}</p>
            </div>
          </div>
        </section>

        <section id="how" className="sec tight" aria-labelledby="st">
          <div className="in">
            <div className="kick"><i /><span className="lab">Setup</span></div>
            <h2 id="st" className="d">Three stops, then it runs without you.</h2>
            <p className="lede">No forwarding rules, no IT work. Authorize Gmail once and Olink starts reading the inbox the same minute.</p>
            <div className="stops">
              <div className="so"><span className="pin"><I n="mail" /></span><p className="lab n">Stop 1</p><h3 className="d">Connect Gmail</h3><p>One click gives read access to your dispatch inbox. Watching starts right away.</p></div>
              <div className="so"><span className="pin"><I n="check" /></span><p className="lab n">Stop 2</p><h3 className="d">Review and approve</h3><p>Info requests and check calls answer themselves. Load offers wait with a finished draft.</p></div>
              <div className="so"><span className="pin"><I n="truck" /></span><p className="lab n">Stop 3</p><h3 className="d">Track and settle</h3><p>Watch drivers on the map, move load status and build the week&apos;s settlements in one click.</p></div>
            </div>
          </div>
        </section>

        <section id="pricing" className="sec tight" aria-labelledby="pt">
          <div className="in">
            <div className="kick"><i /><span className="lab">What it costs</span></div>
            <h2 id="pt" className="d">One plan per fleet size. Everything included.</h2>
            <p className="lede">The only thing that changes is how many drivers you run.</p>
            <div className="tiers">
              <div className="tier card"><div className="top"><h3 className="d">Starter</h3><span className="ph-tag">Price to be set</span></div><div className="amt"><b className="num">$—</b><span>per month · up to 3 drivers</span></div><ul><li><I n="check" />Inbox watching and drafts</li><li><I n="check" />Both apps</li><li><I n="check" />Payroll and settlements</li></ul><a className="btn g" href="/register">Start free trial</a></div>
              <div className="tier card mid"><div className="top"><h3 className="d">Growth</h3><span className="ph-tag">Price to be set</span></div><div className="amt"><b className="num">$—</b><span>per month · up to 10 drivers</span></div><ul><li><I n="check" />Everything in Starter</li><li><I n="check" />Live fleet map and hours</li><li><I n="check" />IFTA reports</li></ul><a className="btn p" href="/register">Start free trial</a></div>
              <div className="tier card"><div className="top"><h3 className="d">Enterprise</h3><span className="ph-tag">Price to be set</span></div><div className="amt"><b className="num">$—</b><span>per month · 11 drivers and up</span></div><ul><li><I n="check" />Everything in Growth</li><li><I n="check" />Several dispatchers</li><li><I n="check" />Priority help</li></ul><a className="btn g" href="mailto:support@olinkgo.us?subject=Olink%20Dispatch%20Enterprise">Talk to us</a></div>
            </div>
            <p className="pnote">Prices are not set yet. Start the free trial and we will confirm your price before any charge.</p>
          </div>
        </section>

        <section className="quote" aria-label="From a customer">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/road-cta.jpg" alt="" loading="lazy" />
          <div className="sh" />
          <div className="in">
            <blockquote>&ldquo;Before Olink I was replying to broker emails at midnight. Now I <em className="dusk">only touch the load offers.</em>&rdquo;</blockquote>
            <p className="lab cite">Nehm H. · Owner, Nehm Trucking · Chicago</p>
          </div>
        </section>

        <section id="faq" className="sec" aria-labelledby="ft">
          <div className="in faq">
            <div><div className="kick"><i /><span className="lab">Questions</span></div><h2 id="ft" className="d">Everything worth asking first.</h2><p className="lede">Reply to the trial email and a person answers.</p></div>
            <div>
              <details open><summary>Will Olink ever accept a load or commit to a rate?<I n="plus" /></summary><p>Never. Olink won&apos;t accept a rate, commit to a pickup date or sign a document without your approval. Every load offer goes to your queue first.</p></details>
              <details><summary>Do my drivers need to download an app?<I n="plus" /></summary><p>No. You text them a link and it opens in their phone browser. Native apps for iOS and Android are there for drivers who want them.</p></details>
              <details><summary>How long does setup take?<I n="plus" /></summary><p>About an hour. Authorize Gmail, add your carrier details once and invite your drivers.</p></details>
              <details><summary>What happens to emails it can&apos;t sort?<I n="plus" /></summary><p>They stay in your inbox untouched and are flagged in the console. Every decision lands in the audit trail either way.</p></details>
            </div>
          </div>
        </section>

        <section className="end" aria-labelledby="et">
          <div className="in">
            <h2 id="et" className="d">Stop replying at midnight.</h2>
            <p className="lede">Seven days free. No setup fee, no card, no contract.</p>
            <div className="ctas"><a className="btn p lg" href="/register">Start free trial</a><a className="btn g lg" href="#console">See the console</a></div>
          </div>
        </section>
      </main>

      <footer>
        <div className="in fw">
          <div className="fb">
            <Brand />
            <p>The dispatch desk for small fleets. Every truck on its lane, every offer answered, every load billed.</p>
            <a className="fmail" href="mailto:support@olinkgo.us"><I n="mail" />support@olinkgo.us</a>
            <div className="stores" aria-label="Mobile apps, coming soon">
              <span className="store" role="img" aria-label="App Store, coming soon">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M16.4 12.6c0-2.4 2-3.6 2.1-3.7-1.1-1.7-2.9-1.9-3.5-1.9-1.5-.2-2.9.9-3.7.9-.8 0-1.9-.9-3.2-.8-1.6 0-3.2 1-4 2.5-1.7 3-.4 7.4 1.2 9.8.8 1.2 1.8 2.5 3 2.4 1.2 0 1.7-.8 3.2-.8 1.5 0 1.9.8 3.2.8 1.3 0 2.2-1.2 3-2.4.9-1.4 1.3-2.7 1.3-2.8 0 0-2.6-1-2.6-4zM14 5.5c.7-.8 1.1-1.9 1-3-1 0-2.1.6-2.8 1.4-.6.7-1.2 1.8-1 2.9 1 .1 2.1-.5 2.8-1.3z" /></svg>
                <span><small>Download on the</small><b>App Store</b></span><em>Coming soon</em>
              </span>
              <span className="store" role="img" aria-label="Google Play, coming soon">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#6E8BFF" d="M4 2.6 13.4 12 4 21.4c-.4-.2-.6-.6-.6-1.1V3.7c0-.5.2-.9.6-1.1z" /><path fill="#B9A8FF" d="m16.6 8.8-3.2 3.2L4 2.6c.3-.1.7-.1 1 .1l11.6 6.1z" /><path fill="#F3A98E" d="M16.6 15.2 5 21.3c-.3.2-.7.2-1 .1l9.4-9.4 3.2 3.2z" /><path fill="#9AA7FF" d="m20.1 10.8-3.5-2-3.2 3.2 3.2 3.2 3.5-2c.9-.5.9-1.9 0-2.4z" /></svg>
                <span><small>Get it on</small><b>Google Play</b></span><em>Coming soon</em>
              </span>
            </div>
          </div>
          <nav className="fcol" aria-label="Product"><h3>Product</h3><ul>
            <li><a href="https://dispatch.olinkgo.us">Web console</a></li>
            <li><a href="#apps">Dispatch app</a></li>
            <li><a href="#apps">Driver app</a></li>
            <li><a href="#pricing">Pricing</a></li>
          </ul></nav>
          <nav className="fcol" aria-label="Company"><h3>Company</h3><ul>
            <li><span className="plain">Olink Technologies</span></li>
            <li><span className="plain">About</span><span className="soon">Soon</span></li>
            <li><a href="mailto:support@olinkgo.us">Contact</a></li>
          </ul></nav>
          <nav className="fcol" aria-label="Resources"><h3>Resources</h3><ul>
            <li><a href="#faq">FAQ</a></li>
            <li><a href="/help">Support</a></li>
            <li><span className="plain">Status</span><span className="soon">Soon</span></li>
          </ul></nav>
          <nav className="fcol" aria-label="Legal"><h3>Legal</h3><ul>
            <li><a href="/privacy">Privacy</a></li>
            <li><span className="plain">Terms</span><span className="soon">Soon</span></li>
          </ul></nav>
        </div>
        <div className="froad" aria-hidden="true">
          <svg viewBox="0 0 1440 72" preserveAspectRatio="none">
            <defs><linearGradient id="lv5-fln" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="1440" y2="0"><stop offset="0" stopColor="#6E8BFF" /><stop offset=".5" stopColor="#B9A8FF" /><stop offset="1" stopColor="#F3A98E" /></linearGradient></defs>
            <line x1="0" y1="14" x2="1440" y2="14" stroke="rgba(255,255,255,.07)" />
            <line x1="0" y1="58" x2="1440" y2="58" stroke="rgba(255,255,255,.07)" />
            <line className="dash" x1="0" y1="36" x2="1440" y2="36" stroke="url(#lv5-fln)" strokeWidth={2} opacity={0.85} />
          </svg>
          <span className="rig"><Mark /></span>
        </div>
        <div className="in fbar">
          <span>&copy; 2026 Olink Technologies LLC. All rights reserved.</span>
          <span className="r"><span>A product of Olink Technologies</span><a href="mailto:support@olinkgo.us">support@olinkgo.us</a></span>
        </div>
      </footer>
    </div>
  )
}
