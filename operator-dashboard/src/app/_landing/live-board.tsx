'use client'

import { useEffect, useRef, useState } from 'react'
import { Mail, Navigation, FileText, ReceiptText, ShieldAlert, Filter } from 'lucide-react'

/* Hero visual: a demo board for a small fleet, the same colours and words the
   dashboard uses. The feed is sample activity from the demo company, labelled
   as such on the board itself. */

type Ev = { c: string; icon: JSX.Element; t: string; m: string }

const EVENTS: Ev[] = [
  { c: 'c-lilac', icon: <Mail size={16} />, t: 'Load offer · Jacksonville → Columbia', m: '$1,350 · waiting for your yes' },
  { c: 'c-blue', icon: <Navigation size={16} />, t: 'Check call answered', m: 'ODF-24187 · in transit, ETA sent' },
  { c: 'c-amber', icon: <FileText size={16} />, t: 'Document request answered', m: 'Insurance certificate · verified broker' },
  { c: 'c-green', icon: <ReceiptText size={16} />, t: 'Rate confirmation in for review', m: 'ODF-24187 · $1,850 · Atlanta → Charlotte' },
  { c: 'c-coral', icon: <ShieldAlert size={16} />, t: 'Look-alike sender held', m: 'Asked to change bank details · no reply' },
  { c: 'c-grey', icon: <Filter size={16} />, t: 'Newsletter skipped', m: 'Not freight · no AI call made' },
]

/* rough south-east projection inside a 640 × 360 box */
const C = {
  NSH: { x: 135, y: 52, n: 'NASHVILLE' },
  CHA: { x: 248, y: 104, n: 'CHATTANOOGA' },
  BHM: { x: 134, y: 172, n: 'BIRMINGHAM' },
  ATL: { x: 322, y: 162, n: 'ATLANTA' },
  GVL: { x: 466, y: 112, n: 'GREENVILLE' },
  CLT: { x: 590, y: 92, n: 'CHARLOTTE' },
  COL: { x: 572, y: 156, n: 'COLUMBIA' },
  SAV: { x: 566, y: 250, n: 'SAVANNAH' },
  JAX: { x: 528, y: 318, n: 'JACKSONVILLE' },
}

export default function LiveBoard() {
  const ref = useRef<HTMLDivElement>(null)
  const [n, setN] = useState(3)
  const [live, setLive] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setLive(e.isIntersecting), { threshold: 0.2 })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  useEffect(() => {
    if (!live || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const id = window.setInterval(() => setN(v => v + 1), 2800)
    return () => window.clearInterval(id)
  }, [live])

  const shown = [n - 3, n - 2, n - 1].map(k => ({ k, e: EVENTS[((k % EVENTS.length) + EVENTS.length) % EVENTS.length] }))

  return (
    <div className="ld-board" ref={ref}>
      <div className="ld-board-bar">
        <span className="ld-live-dot" aria-hidden="true" />
        <b>Olink Demo Freight</b>
        <span className="tag">Demo board</span>
      </div>
      <div className="ld-board-stats">
        <div><div className="n">3</div><div className="l">In transit</div></div>
        <div><div className="n warn">2</div><div className="l">Waiting on you</div></div>
        <div><div className="n">4</div><div className="l">Delivered this week</div></div>
      </div>
      <div className="ld-map">
        <svg viewBox="0 0 640 360" role="img" aria-label="Map of a demo fleet's lanes across the South East, with one truck moving from Atlanta to Charlotte">
          <defs>
            <pattern id="ld-dots" width="16" height="16" patternUnits="userSpaceOnUse">
              <circle className="grid" cx="1" cy="1" r="1" />
            </pattern>
            <radialGradient id="ld-truck-glow">
              <stop offset="0" stopColor="#b9a8ff" stopOpacity=".55" />
              <stop offset="1" stopColor="#b9a8ff" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="640" height="360" fill="url(#ld-dots)" />
          <path className="lane" d={`M${C.ATL.x} ${C.ATL.y} Q 290 120 ${C.CHA.x} ${C.CHA.y} T ${C.NSH.x} ${C.NSH.y}`} />
          <path className="lane" d={`M${C.ATL.x} ${C.ATL.y} Q 230 182 ${C.BHM.x} ${C.BHM.y}`} />
          <path className="lane" d={`M${C.ATL.x} ${C.ATL.y} Q 460 200 ${C.SAV.x} ${C.SAV.y}`} />
          <path className="lane" d={`M${C.COL.x} ${C.COL.y} L ${C.CLT.x} ${C.CLT.y}`} />
          <path className="lane" style={{ stroke: 'rgba(185,168,255,.5)' }} d={`M${C.JAX.x} ${C.JAX.y} Q 600 240 ${C.COL.x} ${C.COL.y}`} />
          <path id="ld-hot" className="lane hot" d={`M${C.ATL.x} ${C.ATL.y} C 380 140 420 118 ${C.GVL.x} ${C.GVL.y} S 540 96 ${C.CLT.x} ${C.CLT.y}`} />

          <circle className="offer-ring" cx={C.JAX.x} cy={C.JAX.y} r="8" />
          {Object.entries(C).map(([k, c]) => (
            <g key={k}>
              <circle className="city" cx={c.x} cy={c.y} r={k === 'ATL' || k === 'CLT' ? 4.5 : 3.2} />
              <text className="city-t" x={c.x + (c.x > 540 ? -8 : 8)} y={c.y - 8} textAnchor={c.x > 540 ? 'end' : 'start'}>{c.n}</text>
            </g>
          ))}

          <g>
            <circle r="16" fill="url(#ld-truck-glow)" />
            <circle r="5.5" fill="#b9a8ff" stroke="#0a0b0e" strokeWidth="2" />
            <animateMotion dur="16s" repeatCount="indefinite" rotate="auto">
              <mpath href="#ld-hot" />
            </animateMotion>
          </g>
        </svg>
        <div className="ld-feed" aria-live="off">
          {shown.map(({ k, e }) => (
            <div className="ld-ev" key={k}>
              <span className={`ld-tile ${e.c}`}>{e.icon}</span>
              <span className="tx">
                <span className="t" style={{ display: 'block' }}>{e.t}</span>
                <span className="m" style={{ display: 'block' }}>{e.m}</span>
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
