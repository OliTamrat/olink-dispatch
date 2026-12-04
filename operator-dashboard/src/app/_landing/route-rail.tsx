'use client'

import { useEffect, useRef, useState } from 'react'
import { Truck } from 'lucide-react'

/* The page is one load: ODF-24187, Atlanta to Charlotte, 245 miles.
   Scrolling drives the truck down a road on the left edge. Every section is
   a stop on the route, placed where that section starts, so the truck pulls
   into a stop exactly as its section reaches the top of the screen.
   Phones and tablets get the same trip as a strip along the bottom edge. */

export type Stop = { id: string; label: string }

const TRIP_MILES = 245
const NAV = 68
const HUD = 112

type Geo = { w: number; h: number; d: string; minor: { y: number }[]; blocks: { x: number; y: number; w: number; h: number }[] }

function buildRoad(w: number, h: number): Geo {
  const y0 = 30
  const y1 = Math.max(y0 + 80, h - 26)
  const cx = w / 2
  const span = y1 - y0
  const pts: string[] = []
  for (let y = y0; y <= y1 + 0.1; y += 4) {
    const t = (y - y0) / span
    // a lane that wanders like a highway on a map, calm at both ends
    const env = Math.sin(Math.PI * t)
    const x = cx + env * (13 * Math.sin(t * Math.PI * 5.2) + 5 * Math.sin(t * Math.PI * 13.5 + 1.2))
    pts.push(`${pts.length ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`)
  }
  const minor: { y: number }[] = []
  for (let y = 58; y < h; y += 54) minor.push({ y })
  const blocks: Geo['blocks'] = []
  let s = 7
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280)
  for (let y = 40; y < h - 20; y += 54) {
    if (rnd() > 0.45) blocks.push({ x: 6 + rnd() * 6, y: y + 8 + rnd() * 10, w: 14 + rnd() * 6, h: 12 + rnd() * 14 })
    if (rnd() > 0.45) blocks.push({ x: w - 26 + rnd() * 4, y: y + 6 + rnd() * 12, w: 14 + rnd() * 6, h: 12 + rnd() * 14 })
  }
  return { w, h, d: pts.join(' '), minor, blocks }
}

export default function RouteRail({ stops, hidden }: { stops: Stop[]; hidden?: boolean }) {
  const roadRef = useRef<HTMLDivElement>(null)
  const fillRef = useRef<SVGPathElement>(null)
  const doneRef = useRef<SVGPathElement>(null)
  const glowRef = useRef<SVGPathElement>(null)
  const rigRef = useRef<SVGGElement>(null)
  const tagRef = useRef<HTMLDivElement>(null)
  const miRef = useRef<HTMLSpanElement>(null)
  const stripRef = useRef<HTMLDivElement>(null)
  const stripDoneRef = useRef<HTMLElement>(null)
  const stripTruckRef = useRef<HTMLSpanElement>(null)
  const stripMiRef = useRef<HTMLSpanElement>(null)

  const [geo, setGeo] = useState<Geo | null>(null)
  const [fracs, setFracs] = useState<number[]>([])
  const [stopPts, setStopPts] = useState<{ x: number; y: number }[]>([])
  const [active, setActive] = useState(0)
  const [state, setState] = useState<'booked' | 'moving' | 'delivered'>('booked')
  const [stripOn, setStripOn] = useState(false)
  const [tag, setTag] = useState(false)
  const fracsRef = useRef<number[]>([])

  /* road geometry, rebuilt for the rail's real pixel size */
  useEffect(() => {
    const el = roadRef.current
    if (!el) return
    const measure = () => {
      const w = el.clientWidth
      const h = el.clientHeight - HUD
      if (w > 0 && h > 120) setGeo(buildRoad(w, h))
      else setGeo(null)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  /* where each stop sits on the trip: the scroll position at which its
     section reaches the top, as a share of the whole scroll */
  useEffect(() => {
    const compute = () => {
      const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight)
      const f = stops.map((s, i) => {
        if (i === 0) return 0
        const el = document.getElementById(s.id)
        if (!el) return 1
        const top = el.getBoundingClientRect().top + window.scrollY - NAV
        return Math.min(1, Math.max(0, top / max))
      })
      setFracs(f)
    }
    compute()
    const ro = new ResizeObserver(compute)
    ro.observe(document.body)
    window.addEventListener('load', compute)
    return () => { ro.disconnect(); window.removeEventListener('load', compute) }
  }, [stops])

  /* stop dots, placed on the drawn road */
  useEffect(() => {
    const p = fillRef.current
    if (!p || !geo || !fracs.length) { setStopPts([]); return }
    const L = p.getTotalLength()
    setStopPts([...fracs, 1].map(f => { const q = p.getPointAtLength(f * L); return { x: q.x, y: q.y } }))
  }, [geo, fracs])

  /* the drive */
  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let cur = -1
    let ang = 90
    let dir = 1
    let lastY = window.scrollY
    let raf = 0
    let idle: number | undefined
    let lastActive = -1
    let lastState = ''
    let tagTimer: number | undefined

    const target = () => {
      const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight)
      return Math.min(1, Math.max(0, window.scrollY / max))
    }

    const paint = () => {
      raf = 0
      const t = target()
      if (cur < 0 || reduce) cur = t
      else cur += (t - cur) * 0.085
      if (Math.abs(t - cur) < 0.00015) cur = t
      const moving = Math.abs(t - cur) > 0.0006

      // desktop road
      const p = fillRef.current
      const rig = rigRef.current
      if (p && rig) {
        const L = p.getTotalLength()
        const at = cur * L
        const q = p.getPointAtLength(at)
        const a = p.getPointAtLength(Math.max(0, at - 2))
        const b = p.getPointAtLength(Math.min(L, at + 2))
        let want = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI
        if (dir < 0) want += 180
        // turn the shortest way round, so a change of direction is a visible U-turn
        const dA = ((want - ang + 540) % 360) - 180
        ang += reduce ? dA : dA * 0.18
        const turning = !reduce && Math.abs(dA) > 0.2
        rig.setAttribute('transform', `translate(${q.x.toFixed(2)} ${q.y.toFixed(2)}) rotate(${ang.toFixed(2)})`)
        rig.classList.toggle('moving', moving)
        const off = `${(L - at).toFixed(2)}`
        for (const r of [doneRef.current, glowRef.current]) {
          if (!r) continue
          r.style.strokeDasharray = `${L.toFixed(2)} ${L.toFixed(2)}`
          r.style.strokeDashoffset = off
        }
        if (tagRef.current) tagRef.current.style.top = `${q.y.toFixed(1)}px`
        if (turning && !raf) raf = window.requestAnimationFrame(paint)
      }
      if (miRef.current) miRef.current.textContent = String(Math.round(cur * TRIP_MILES))

      // phone strip
      if (stripDoneRef.current) stripDoneRef.current.style.transform = `scaleX(${cur.toFixed(4)})`
      if (stripTruckRef.current) {
        stripTruckRef.current.style.left = `${(cur * 100).toFixed(2)}%`
        stripTruckRef.current.classList.toggle('rev', dir < 0)
      }
      if (stripMiRef.current) stripMiRef.current.textContent = `${Math.round(cur * TRIP_MILES)} mi`

      // which stop we are at
      const fr = fracsRef.current
      let i = 0
      for (let k = 0; k < fr.length; k++) if (fr[k] <= cur + 0.0025) i = k
      if (i !== lastActive) {
        lastActive = i
        setActive(i)
        if (i > 0 || cur > 0.001) {
          setTag(true)
          window.clearTimeout(tagTimer)
          tagTimer = window.setTimeout(() => setTag(false), 2200)
        }
      }
      const st = cur >= 0.995 ? 'delivered' : cur > 0.004 ? 'moving' : 'booked'
      if (st !== lastState) { lastState = st; setState(st as 'booked' | 'moving' | 'delivered') }

      if (cur !== t) { if (!raf) raf = window.requestAnimationFrame(paint) }
    }

    const kick = () => {
      const y = window.scrollY
      if (Math.abs(y - lastY) > 1) dir = y > lastY ? 1 : -1
      lastY = y
      setStripOn(y > window.innerHeight * 0.55)
      rigRef.current?.classList.remove('parked')
      window.clearTimeout(idle)
      idle = window.setTimeout(() => rigRef.current?.classList.add('parked'), 220)
      if (!raf) raf = window.requestAnimationFrame(paint)
    }

    kick()
    rigRef.current?.classList.add('parked')
    window.addEventListener('scroll', kick, { passive: true })
    window.addEventListener('resize', kick)
    return () => {
      window.removeEventListener('scroll', kick)
      window.removeEventListener('resize', kick)
      if (raf) window.cancelAnimationFrame(raf)
      window.clearTimeout(idle)
      window.clearTimeout(tagTimer)
    }
  }, [])

  /* the loop reads the latest stop positions without restarting */
  useEffect(() => {
    fracsRef.current = fracs
    window.dispatchEvent(new Event('resize'))
  }, [fracs, geo])

  const go = (id: string) => {
    const el = document.getElementById(id)
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const chip =
    state === 'delivered' ? <span className="ld-chip c-green">Delivered</span>
    : state === 'moving' ? <span className="ld-chip c-blue">In transit</span>
    : <span className="ld-chip c-lilac">Booked</span>

  const here = stops[active]

  return (
    <>
      <div className="ld-rail-road" ref={roadRef} aria-hidden="true">
        {geo && (
          <svg viewBox={`0 0 ${geo.w} ${geo.h}`} preserveAspectRatio="none">
            <defs>
              <linearGradient id="ld-beam" x1="0" x2="1" y1="0" y2="0">
                <stop offset="0" stopColor="#fff3d6" stopOpacity="0.55" />
                <stop offset="1" stopColor="#fff3d6" stopOpacity="0" />
              </linearGradient>
            </defs>
            {geo.minor.map(m => (
              <line key={m.y} className="r-minor" x1="0" x2={geo.w} y1={m.y} y2={m.y} />
            ))}
            {geo.blocks.map((b, i) => (
              <rect key={i} className="r-blk" x={b.x} y={b.y} width={b.w} height={b.h} rx="2" />
            ))}
            <path className="r-case" d={geo.d} />
            <path className="r-edge" d={geo.d} />
            <path className="r-fill" d={geo.d} ref={fillRef} />
            <path className="r-dash" d={geo.d} />
            <path className="r-glow" d={geo.d} ref={glowRef} />
            <path className="r-done" d={geo.d} ref={doneRef} />
            <text className="r-city" x={geo.w / 2} y="14" textAnchor="middle">ATL</text>
            <text className="r-city end" x={geo.w / 2} y={geo.h - 4} textAnchor="middle">CLT</text>

            {stopPts.map((pt, i) => {
              const last = i === stops.length
              const id = last ? stops[stops.length - 1].id : stops[i].id
              const done = last ? state === 'delivered' : i < active || (i === active && state === 'delivered')
              const on = !last && i === active && state !== 'delivered'
              return (
                <g
                  key={i}
                  className={`stop${done ? ' done' : ''}${on ? ' on' : ''}`}
                  transform={`translate(${pt.x.toFixed(2)} ${pt.y.toFixed(2)})`}
                  onClick={() => (last ? window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' }) : go(id))}
                >
                  <title>{last ? 'Charlotte, NC · delivered' : stops[i].label}</title>
                  <circle className="hit" r="14" />
                  <circle className="pulse" r="7" />
                  <circle className="ring" r={last ? 7 : 6} />
                  <circle className="core" r={last ? 3 : 2.4} />
                </g>
              )
            })}

            <g className="rig parked" ref={rigRef} transform="translate(-100 -100)">
              <circle className="halo" r="17" />
              <polygon className="beam" points="13,-4 46,-15 46,15 13,4" />
              <rect className="trailer" x="-23" y="-5" width="24" height="10" rx="1.6" />
              <rect className="cab" x="3" y="-5" width="10" height="10" rx="2.4" />
              <rect className="glass" x="9.2" y="-3.8" width="2.6" height="7.6" rx="1" />
              <rect className="tail" x="-24.5" y="-5" width="2" height="2.4" rx=".6" />
              <rect className="tail" x="-24.5" y="2.6" width="2" height="2.4" rx=".6" />
            </g>
          </svg>
        )}
        <div className={`ld-rail-tag${tag ? ' show' : ''}`} ref={tagRef}>
          <small>{state === 'delivered' ? 'CLT' : String(active + 1).padStart(2, '0')}</small>
          {state === 'delivered' ? 'Delivered in Charlotte' : here?.label}
        </div>
        <div className="ld-hud">
          <span className="id">ODF-24187</span>
          <span className="mi">
            <span ref={miRef}>0</span>
            <small>OF {TRIP_MILES} MI</small>
          </span>
          {chip}
        </div>
      </div>

      <div className={`ld-strip${stripOn ? ' show' : ''}${hidden ? ' hide' : ''}`} ref={stripRef} aria-hidden="true">
        <span className="city">ATL</span>
        <span className="track">
          <i className="done" ref={stripDoneRef} />
          <span className="truck" ref={stripTruckRef}><Truck size={14} strokeWidth={2} /></span>
        </span>
        <span className="city">CLT</span>
        <span className="mi" ref={stripMiRef}>0 mi</span>
      </div>
    </>
  )
}
