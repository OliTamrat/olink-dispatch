/* A 53-foot dry van and sleeper cab, side view, facing right.
   viewBox 0 0 1000 300. The trailer box is x 24–664, y 34–226: the haul
   scene opens that box onto the dashboard, so keep TRAILER in step. */

export const TRAILER = { x: 24, y: 34, w: 640, h: 192, vw: 1000, vh: 300 }

function Wheel({ cx, cy = 252 }: { cx: number; cy?: number }) {
  return (
    <g className="rg-wheel" transform={`translate(${cx} ${cy})`}>
      <circle r="35" fill="#0b0c0f" />
      <circle r="35" fill="none" stroke="#2b2e36" strokeWidth="3" />
      <g className="rg-spin">
        <circle r="19" fill="#9aa0aa" />
        <circle r="19" fill="none" stroke="#5c616b" strokeWidth="2" />
        {[0, 60, 120, 180, 240, 300].map(a => (
          <circle key={a} r="2.6" fill="#3a3e46" transform={`rotate(${a}) translate(12 0)`} />
        ))}
        <circle r="6" fill="#5c616b" />
      </g>
    </g>
  )
}

export default function Rig() {
  return (
    <svg className="rg" viewBox="0 0 1000 300" aria-hidden="true">
      <defs>
        <linearGradient id="rg-box" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f4f2ec" />
          <stop offset="1" stopColor="#c9c6bf" />
        </linearGradient>
        <linearGradient id="rg-cab" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f7c34a" />
          <stop offset="1" stopColor="#c98a12" />
        </linearGradient>
        <linearGradient id="rg-glass" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3a4150" />
          <stop offset="1" stopColor="#0d1016" />
        </linearGradient>
        <radialGradient id="rg-beam" cx="0" cy="0.5" r="1">
          <stop offset="0" stopColor="rgba(255,236,190,.55)" />
          <stop offset="1" stopColor="rgba(255,236,190,0)" />
        </radialGradient>
      </defs>

      {/* road shadow */}
      <ellipse cx="500" cy="288" rx="480" ry="9" fill="rgba(0,0,0,.55)" />

      {/* headlight beam */}
      <polygon className="rg-beam" points="968,196 1000,170 1000,236" fill="url(#rg-beam)" />

      {/* trailer */}
      <rect x="24" y="34" width="640" height="192" rx="5" fill="url(#rg-box)" />
      {Array.from({ length: 15 }, (_, i) => (
        <line key={i} x1={24 + (i + 1) * 40} y1="38" x2={24 + (i + 1) * 40} y2="222" stroke="rgba(0,0,0,.07)" strokeWidth="2" />
      ))}
      <rect x="24" y="34" width="640" height="8" rx="3" fill="#b9b6ae" />
      <rect x="24" y="218" width="640" height="10" fill="#8f8c86" />
      <rect x="18" y="40" width="8" height="182" rx="2" fill="#a7a49d" />
      <rect x="16" y="200" width="6" height="16" rx="2" fill="#ff5a4a" className="rg-tail" />
      <rect x="16" y="60" width="6" height="10" rx="2" fill="#ff8a3d" />
      {/* side marker lights */}
      {[120, 344, 568].map(x => <rect key={x} x={x} y="214" width="12" height="5" rx="2" fill="#ffb13d" />)}
      {/* undercarriage */}
      <rect x="60" y="226" width="190" height="10" fill="#2a2d33" />
      <rect x="520" y="226" width="10" height="34" fill="#3a3d44" />
      <rect x="512" y="258" width="26" height="6" rx="2" fill="#3a3d44" />
      <rect x="300" y="228" width="160" height="22" rx="3" fill="#24272d" />
      <Wheel cx={96} />
      <Wheel cx={182} />

      {/* fifth wheel and frame */}
      <rect x="640" y="224" width="300" height="16" fill="#1c1e23" />
      <rect x="654" y="214" width="70" height="12" fill="#2a2d33" />

      {/* sleeper */}
      <path d="M680 64 h112 v164 h-112 z" fill="url(#rg-cab)" />
      <path d="M680 64 q10-20 34-22 h78 v22 z" fill="#d89a1c" />
      <rect x="696" y="96" width="44" height="30" rx="4" fill="url(#rg-glass)" />
      {/* cab */}
      <path d="M792 42 h70 q18 0 24 18 l22 86 h46 q14 0 18 12 l4 40 v32 h-184 z" fill="url(#rg-cab)" />
      <path d="M808 58 h48 q10 0 13 10 l18 70 h-79 z" fill="url(#rg-glass)" />
      <rect x="800" y="150" width="4" height="40" rx="2" fill="#a86d08" />
      <line x1="792" y1="146" x2="920" y2="146" stroke="#a86d08" strokeWidth="2" />
      <rect x="788" y="64" width="6" height="44" rx="2" fill="#2a2d33" />
      <rect x="772" y="70" width="18" height="30" rx="3" fill="#1c1e23" />
      {/* grille, bumper, light */}
      <rect x="958" y="160" width="16" height="56" rx="3" fill="#2a2d33" />
      <rect x="944" y="214" width="40" height="18" rx="4" fill="#9aa0aa" />
      <rect x="962" y="168" width="14" height="12" rx="3" fill="#fff3d0" className="rg-head" />
      {/* exhaust stack */}
      <rect x="776" y="6" width="9" height="92" rx="3" fill="#b8bcc4" />
      {/* fuel tank and step */}
      <rect x="826" y="210" width="74" height="26" rx="12" fill="#c4c8cf" />
      <Wheel cx={722} />
      <Wheel cx={806} />
      <Wheel cx={918} />
    </svg>
  )
}
