'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowRight, Check } from 'lucide-react'
import Rig, { TRAILER } from './rig'

/* The opening scene. One load, ODF-24187, Atlanta to Charlotte.
   On a laptop or desktop the hero is a pinned stage: the film plays, the
   copy lifts away, a rig rolls in, its trailer door rolls up on the real
   dashboard, the camera pulls into the map to find the route, and the two
   phone apps ride in. Phones, tablets and reduced motion get the same story
   as a plain sequence of screens. */

const DEMO = 'mailto:support@olinkgo.us?subject=Olink%20Dispatch%20demo'
const IMG = { w: 1389, h: 868 } // web dashboard captures
const CHROME = 34

type Screen = { key: string; tab: string; src: string; alt: string }
const SCREENS: Screen[] = [
  { key: 'home', tab: 'Home', src: '/landing/web-home.webp', alt: 'Olink Dispatch dashboard home: loads in flight, a load offer waiting and drivers on the road' },
  { key: 'approvals', tab: 'Approvals', src: '/landing/web-approvals.webp', alt: 'Approvals: a reefer load offer with the lane rate analysis and a drafted reply' },
  { key: 'loads', tab: 'Loads', src: '/landing/web-loads.webp', alt: 'Loads: every load with its route, driver, broker, rate and status' },
  { key: 'map', tab: 'Fleet map', src: '/landing/web-map.webp', alt: 'Fleet map: drivers placed by phone GPS across the Southeast' },
]

export const CHAPTERS = [
  { n: '01', at: 0.06, h: 'A broker emails at 4:52 AM.', p: 'Olink reads it before you are up, checks who really sent it and works out what they want.' },
  { n: '02', at: 0.18, h: 'The trailer opens on your dashboard.', p: 'Loads in flight, drivers on the road and the one thing that needs you, on one screen.' },
  { n: '03', at: 0.5, h: 'Load offers wait for your yes.', p: 'The reply is drafted with the lane history beside it. Only your tap sends it.' },
  { n: '04', at: 0.6, h: 'Every load, booked to delivered.', p: 'Status comes from the driver’s phone, so nobody has to call for it.' },
  { n: '05', at: 0.7, h: 'Route found. Atlanta to Charlotte.', p: 'Every truck on the live map, placed by the driver’s phone GPS.' },
  { n: '06', at: 0.86, h: 'And it rides in the cab.', p: 'The dispatcher app and the driver app, in English and Spanish.' },
]

/* route on the fleet-map capture, in its own pixels: Atlanta to Charlotte on I-85 */
const ROUTE = 'M650 568 C 664 564, 676 556, 688 548 S 712 535, 727 528'
const ZOOM = { x: 688, y: 548, s: 2.2 }

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const seg = (p: number, a: number, b: number) => clamp((p - a) / (b - a))
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

export default function Haul() {
  const sec = useRef<HTMLElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const vid = useRef<HTMLVideoElement>(null)
  const truck = useRef<HTMLDivElement>(null)
  const door = useRef<HTMLDivElement>(null)
  const win = useRef<HTMLDivElement>(null)
  const zoom = useRef<HTMLDivElement>(null)
  const route = useRef<SVGPathElement>(null)
  const dot = useRef<SVGGElement>(null)
  const phones = useRef<HTMLDivElement>(null)
  const odo = useRef<HTMLSpanElement>(null)
  const [cine, setCine] = useState(false)
  const [screen, setScreen] = useState(0)
  const [chap, setChap] = useState(-1)
  const [found, setFound] = useState(false)

  /* which version: the pinned film, or the plain sequence */
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 900px) and (min-height: 560px) and (prefers-reduced-motion: no-preference)')
    const on = () => setCine(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])

  /* the film: start it once the page is idle, pause it when off screen */
  useEffect(() => {
    const v = vid.current
    if (!v) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduce) return
    const start = () => { if (!v.src) { v.src = '/hero-720.mp4'; v.load() } v.play().catch(() => {}) }
    const t = window.setTimeout(start, 350)
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) start(); else v.pause() }, { threshold: 0.02 })
    io.observe(v)
    return () => { window.clearTimeout(t); io.disconnect() }
  }, [])

  useEffect(() => {
    if (!cine) return
    const S = sec.current, st = stage.current, T = truck.current, D = door.current, Wn = win.current
    if (!S || !st || !T || !D || !Wn) return
    let geo = { vw: 0, vh: 0, tw: 0, tx: 0, ty: 0, th: 0, W: { x: 0, y: 0, w: 0, h: 0 }, Tr: { x: 0, y: 0, w: 0, h: 0 } }
    let len = 0
    let raf = 0
    let last = { s: -1, c: -2, f: false }

    const layout = () => {
      const vw = st.clientWidth, vh = st.clientHeight
      const tw = Math.min(vw * 0.6, 980)
      const th = tw * (TRAILER.vh / TRAILER.vw)
      const ty = vh - vh * 0.085 - th // the rig's top edge, wheels on the road
      const tx = (vw - tw) / 2
      const top = 68 + 116 // under the captions and the odometer
      const bottom = 64
      const ww = Math.min(1200, vw - 120, ((vh - top - bottom - CHROME) * IMG.w) / IMG.h)
      const wh = (ww * IMG.h) / IMG.w + CHROME
      const W = { x: (vw - ww) / 2, y: top + (vh - top - bottom - wh) / 2, w: ww, h: wh }
      const k = tw / TRAILER.vw
      const Tr = { x: tx + TRAILER.x * k, y: ty + TRAILER.y * k, w: TRAILER.w * k, h: TRAILER.h * k }
      geo = { vw, vh, tw, tx, ty, th, W, Tr }
      T.style.width = `${tw}px`
      T.style.left = `${tx}px`
      T.style.top = `${ty}px`
      Object.assign(D.style, { left: `${Tr.x}px`, top: `${Tr.y}px`, width: `${Tr.w}px`, height: `${Tr.h}px` })
      Object.assign(Wn.style, { left: `${W.x}px`, top: `${W.y}px`, width: `${W.w}px`, height: `${W.h}px` })
      if (phones.current) {
        phones.current.style.height = `${Math.min(wh * 0.92, vh - top - vh * 0.085 - 64)}px` // clear the odometer and the road
      }
      if (route.current) len = route.current.getTotalLength()
    }

    const frame = () => {
      raf = 0
      const r = S.getBoundingClientRect()
      const span = r.height - geo.vh
      const p = clamp(-r.top / (span || 1))
      const { vw, tw, tx, W, Tr } = geo

      st.style.setProperty('--copy', String(1 - seg(p, 0, 0.06)))
      st.classList.toggle('past', p > 0.05)
      st.style.setProperty('--scene', String(seg(p, 0.02, 0.09)))
      st.style.setProperty('--spin', `${(p * 5200).toFixed(1)}deg`)
      st.style.setProperty('--lanes', `${(-p * 9000).toFixed(0)}px`)

      // 1. the rig rolls in and parks
      const d = ease(seg(p, 0.05, 0.18))
      const e = ease(seg(p, 0.27, 0.4))
      const x = lerp(-tw - 40, tx, d) - tx
      T.style.transform = `translate3d(${x.toFixed(1)}px, ${(e * 70).toFixed(1)}px, 0)`
      T.style.opacity = String(1 - e)
      T.classList.toggle('moving', p > 0.04 && p < 0.18)

      // 2. the roll-up door
      const o = seg(p, 0.18, 0.27)
      D.style.transform = `translate3d(${x.toFixed(1)}px,0,0) scaleY(${(1 - o).toFixed(3)})`
      D.style.opacity = p < 0.05 || e > 0.02 ? '0' : '1'

      // 3. the trailer grows into the browser window
      const s0 = Tr.w / W.w
      const f = ease(seg(p, 0.86, 0.97))
      const s = lerp(s0, 1, e) * (1 - 0.12 * f)
      const cx = lerp(Tr.x + Tr.w / 2, W.x + W.w / 2, e) - (W.x + W.w / 2) - f * Math.min(W.w * 0.14, vw * 0.1)
      const cy = lerp(Tr.y + Tr.h / 2, W.y + W.h / 2, e) - (W.y + W.h / 2)
      const vis = lerp(Tr.h / s0, W.h, e)
      const inset = Math.max(0, (W.h - vis) / 2)
      const rad = lerp(4 / s0, 14, e)
      Wn.style.transform = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0) scale(${s.toFixed(4)})`
      Wn.style.clipPath = `inset(${inset.toFixed(1)}px 0 ${inset.toFixed(1)}px 0 round ${rad.toFixed(1)}px)`
      Wn.style.visibility = p > 0.175 ? 'visible' : 'hidden'
      Wn.style.filter = f > 0 ? `brightness(${(1 - 0.35 * f).toFixed(3)})` : ''
      Wn.classList.toggle('open', e > 0.98)

      // 4. screens, then the camera pulls into the map
      const sIdx = p < 0.5 ? 0 : p < 0.6 ? 1 : p < 0.7 ? 2 : 3
      const z = ease(seg(p, 0.7, 0.77))
      if (zoom.current) zoom.current.style.transform = `scale(${lerp(1, ZOOM.s, z).toFixed(3)})`
      const rr = seg(p, 0.75, 0.84)
      if (route.current && len) route.current.style.strokeDashoffset = String(len * (1 - rr))
      if (dot.current && route.current && len) {
        const q = route.current.getPointAtLength(len * rr)
        dot.current.setAttribute('transform', `translate(${q.x.toFixed(1)} ${q.y.toFixed(1)})`)
        dot.current.style.opacity = rr > 0 ? '1' : '0'
      }
      const isFound = rr >= 1

      // 5. the phones ride in
      if (phones.current) {
        phones.current.style.transform = `translate3d(${((1 - f) * 40).toFixed(1)}%, ${((1 - f) * 24).toFixed(1)}%, 0)`
        phones.current.style.opacity = String(f)
      }

      if (odo.current) {
        // same clock as the route rail: the whole page is the 245 mile trip
        const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight)
        odo.current.textContent = String(Math.round(245 * Math.min(1, Math.max(0, window.scrollY / max)))).padStart(3, '0')
      }

      let c = -1
      for (let i = 0; i < CHAPTERS.length; i++) if (p >= CHAPTERS[i].at) c = i
      if (sIdx !== last.s) { last.s = sIdx; setScreen(sIdx) }
      if (c !== last.c) { last.c = c; setChap(c) }
      if (isFound !== last.f) { last.f = isFound; setFound(isFound) }
    }

    const req = () => { if (!raf) raf = requestAnimationFrame(frame) }
    const re = () => { layout(); req() }
    layout()
    frame()
    window.addEventListener('scroll', req, { passive: true })
    window.addEventListener('resize', re)
    return () => {
      window.removeEventListener('scroll', req)
      window.removeEventListener('resize', re)
      if (raf) cancelAnimationFrame(raf)
      ;[T, D, Wn].forEach(el => el.removeAttribute('style'))
      st.classList.remove('past')
    }
  }, [cine])

  return (
    <section className={`hl${cine ? ' cine' : ''}`} id="top" ref={sec} aria-label="Olink Dispatch">
      <div className="hl-stage" ref={stage}>
        <video ref={vid} className="hl-vid" poster="/hero-poster.jpg" muted loop playsInline preload="none" aria-hidden="true" />
        <div className="hl-veil" aria-hidden="true" />
        <div className="hl-night" aria-hidden="true" />

        <div className="hl-bar top" aria-hidden="true">
          <span>Olink Dispatch</span><span>Load ODF-24187</span><span>Atlanta, GA → Charlotte, NC</span><span>245 mi</span>
        </div>
        <div className="hl-bar bot" aria-hidden="true" />

        <div className="hl-copy">
          <span className="hl-kicker">AI dispatch for small US trucking fleets</span>
          <h1 className="hl-h1">Broker email, handled.<br /><span>The yes stays yours.</span></h1>
          <p className="hl-lede">
            Olink reads your Gmail like a sharp dispatcher. It skips the junk, checks who sent each email,
            answers routine check calls and paperwork, and lines up load offers for your yes.
          </p>
          <div className="hl-acts">
            <a className="ld-btn pri" href="/register">Start your free trial <ArrowRight size={17} /></a>
            <a className="ld-btn sec" href={DEMO}>Book a demo</a>
          </div>
          <p className="hl-fine"><Check size={14} strokeWidth={2.6} /> Seven days free. No card to start.</p>
        </div>

        <div className="hl-sign" aria-hidden="true">
          <span className="tab">Exit 1</span>
          <b>Dispatch</b>
          <span className="via">Inbox · Loads · Drivers · Pay</span>
          <span className="arw"><ArrowDown size={20} strokeWidth={2.6} /></span>
        </div>

        <div className="hl-road" aria-hidden="true"><i className="hl-lanes" /><i className="hl-rail" /></div>
        <div className="hl-truck" ref={truck} aria-hidden="true"><Rig /></div>
        <div className="hl-door" ref={door} aria-hidden="true"><span>Olink Dispatch</span></div>

        <div className="hl-win" ref={win}>
          <div className="hl-chrome">
            <i /><i /><i />
            <span className="url">dispatch.olinkgo.us</span>
            <span className="tabs">
              {SCREENS.map((s, i) => <span key={s.key} className={i === screen ? 'on' : ''}>{s.tab}</span>)}
            </span>
          </div>
          <div className="hl-screens">
            {SCREENS.slice(0, 3).map((s, i) => (
              <img key={s.key} className={i === screen ? 'on' : ''} src={s.src} width={IMG.w} height={IMG.h} alt={i === screen ? s.alt : ''} loading="lazy" decoding="async" />
            ))}
            <div className={`hl-map${screen === 3 ? ' on' : ''}`}>
              <div className="hl-zoom" ref={zoom} style={{ transformOrigin: `${(ZOOM.x / IMG.w) * 100}% ${(ZOOM.y / IMG.h) * 100}%` }}>
                <img src={SCREENS[3].src} width={IMG.w} height={IMG.h} alt={screen === 3 ? SCREENS[3].alt : ''} loading="lazy" decoding="async" />
                <svg viewBox={`0 0 ${IMG.w} ${IMG.h}`} aria-hidden="true">
                  <path className="rt-under" d={ROUTE} />
                  <path className="rt" d={ROUTE} ref={route} style={{ strokeDasharray: 400, strokeDashoffset: 400 }} />
                  <g className="rt-dot" ref={dot}><circle r="5.5" /><circle r="2.2" className="core" /></g>
                  <text x="640" y="584" className="rt-t" textAnchor="end">ATL</text>
                  <text x="736" y="522" className="rt-t">CLT</text>
                </svg>
              </div>
              <div className={`hl-found${found ? ' on' : ''}`}>
                <span className="k">Route found</span>
                <b>Atlanta, GA → Charlotte, NC</b>
                <span>ODF-24187 · 245 mi · I-85 N · Jordan Hale, unit 101</span>
              </div>
            </div>
          </div>
        </div>

        <div className="hl-phones" ref={phones} aria-hidden="true">
          <div className="ld-phone"><img src="/landing/dispatch-map.webp" width={660} height={1434} alt="" loading="lazy" decoding="async" /></div>
          <div className="ld-phone"><img src="/landing/driver-home.webp" width={660} height={1434} alt="" loading="lazy" decoding="async" /></div>
        </div>

        <div className="hl-caps" aria-live="polite">
          {CHAPTERS.map((c, i) => (
            <div key={c.n} className={`hl-cap${i === chap ? ' on' : ''}`} aria-hidden={i !== chap}>
              <span className="n">{c.n}</span>
              <div><b>{c.h}</b><span>{c.p}</span></div>
            </div>
          ))}
        </div>

        <div className="hl-odo" aria-hidden="true">
          <span className="lab">Odometer</span>
          <span className="v"><span ref={odo}>000</span> mi</span>
          <span className="lab">of 245</span>
        </div>
        <a className="hl-skip" href="#dashboard">Skip the drive <ArrowDown size={14} /></a>
      </div>

      {/* phones, tablets, reduced motion: the same drive as a trip sheet */}
      <div className="hl-flat">
        <div className="ld-wrap">
          <div className="hl-sheet rv">
            <div className="hl-sheet-top">
              <span>Trip sheet</span><b>ODF-24187</b><span>Atlanta, GA → Charlotte, NC · 245 mi</span>
            </div>
            <ol>
              {CHAPTERS.map((c, i) => (
                <li key={c.n}>
                  <span className="n">{c.n}</span>
                  <span className="mm">MI {String(Math.round((245 * i) / (CHAPTERS.length - 1))).padStart(3, '0')}</span>
                  <div><b>{c.h}</b><span>{c.p}</span></div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </section>
  )
}
