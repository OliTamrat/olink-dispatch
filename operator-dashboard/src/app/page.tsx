'use client'

import { useState, useEffect, useRef } from 'react'
import Link from 'next/link'
import {
  Truck, Bot, Mail, MapPin, FileText, Zap, ArrowRight,
  CheckCircle, Inbox, TrendingUp, Users, BarChart3
} from 'lucide-react'

/* ─── Scroll-reveal hook ───────────────────────────────────────── */
function useInView(threshold = 0.15) {
  const ref = useRef<HTMLDivElement>(null)
  const [inView, setInView] = useState(false)
  useEffect(() => {
    const el = ref.current; if (!el) return
    const obs = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { setInView(true); obs.disconnect() }
    }, { threshold })
    obs.observe(el)
    return () => obs.disconnect()
  }, [threshold])
  return { ref, inView }
}

/* ─── Animated counter ─────────────────────────────────────────── */
function Counter({ target, suffix = '', decimals = 0, start }: {
  target: number; suffix?: string; decimals?: number; start: boolean
}) {
  const [val, setVal] = useState(0)
  useEffect(() => {
    if (!start) return
    let s: number | null = null
    const dur = 1800
    const tick = (ts: number) => {
      if (!s) s = ts
      const p = Math.min((ts - s) / dur, 1)
      const ease = 1 - Math.pow(1 - p, 3)
      setVal(parseFloat((ease * target).toFixed(decimals)))
      if (p < 1) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }, [start, target, decimals])
  return <>{decimals > 0 ? val.toFixed(decimals) : val}{suffix}</>
}

/* ─── Marquee items ────────────────────────────────────────────── */
const MARQUEE = [
  'EMAIL PIPELINE', 'AI AUTO-REPLY', 'APPROVAL QUEUE', 'LIVE GPS', 'DRIVER PWA',
  'LOAD MANAGEMENT', 'SETTLEMENTS', 'BROKER OUTREACH', 'DOCUMENT UPLOAD', 'CHECK CALLS',
  'RATE CONFIRMATIONS', 'FLEET TRACKING', 'MULTI-TENANT', 'REAL-TIME ALERTS',
]

export default function LandingPage() {
  const hero   = useInView(0.1)
  const stats  = useInView(0.3)
  const feat1  = useInView(0.15)
  const feat2  = useInView(0.15)
  const feat3  = useInView(0.15)
  const cta    = useInView(0.2)

  return (
    <div className="min-h-screen bg-black text-white overflow-x-hidden" style={{ fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif" }}>

      {/* Grain overlay */}
      <div
        className="fixed inset-0 pointer-events-none z-0 opacity-[0.025]"
        style={{
          backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 512 512' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.75' numOctaves='4'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`,
          backgroundRepeat: 'repeat',
          backgroundSize: '180px',
        }}
      />

      {/* ── NAV ─────────────────────────────────────────────────── */}
      <nav className="fixed top-0 inset-x-0 z-50 flex items-center justify-between px-8 h-16"
        style={{ background: 'linear-gradient(to bottom, rgba(0,0,0,0.9), transparent)', backdropFilter: 'blur(8px)' }}>
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded bg-cyan/15 border border-cyan/25 flex items-center justify-center">
            <Truck size={13} className="text-cyan" />
          </div>
          <span className="text-[14px] font-bold tracking-tight">Olink Dispatch</span>
        </div>
        <div className="hidden md:flex items-center gap-8 text-[13px] text-white/40">
          <a href="#features" className="hover:text-white transition-colors">Product</a>
          <a href="#how" className="hover:text-white transition-colors">How it works</a>
          <a href="#pricing" className="hover:text-white transition-colors">Pricing</a>
        </div>
        <div className="flex items-center gap-3">
          <Link href="/login" className="text-[13px] text-white/50 hover:text-white transition-colors">Sign in</Link>
          <Link
            href="/register"
            className="text-[13px] font-semibold px-4 py-2 rounded bg-white text-black hover:bg-white/90 transition-colors"
          >
            Start free
          </Link>
        </div>
      </nav>

      {/* ── HERO ────────────────────────────────────────────────── */}
      <section className="relative min-h-screen flex flex-col justify-center px-8 pt-20" style={{ zIndex: 1 }}>

        {/* Radial glow */}
        <div className="absolute inset-0 pointer-events-none"
          style={{ background: 'radial-gradient(ellipse 70% 50% at 50% 40%, rgba(6,182,212,0.08) 0%, transparent 70%)' }} />

        <div
          ref={hero.ref}
          className="max-w-6xl mx-auto w-full"
          style={{ opacity: hero.inView ? 1 : 0, transform: hero.inView ? 'translateY(0)' : 'translateY(32px)', transition: 'opacity 0.8s ease, transform 0.8s ease' }}
        >
          {/* Eyebrow */}
          <div className="flex items-center gap-2 mb-8">
            <div className="w-1.5 h-1.5 rounded-full bg-cyan animate-pulse" />
            <span className="text-[11px] font-semibold tracking-[0.18em] uppercase text-cyan/80">
              AI Dispatch Intelligence
            </span>
          </div>

          {/* Headline */}
          <h1
            className="font-extrabold leading-[0.95] tracking-tight mb-8 text-white"
            style={{ fontSize: 'clamp(52px, 9vw, 112px)', letterSpacing: '-0.04em' }}
          >
            Broker emails
            <br />
            <span style={{ WebkitTextStroke: '1px rgba(6,182,212,0.6)', color: 'transparent' }}>
              answered.
            </span>
            <br />
            Loads confirmed.
          </h1>

          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-6">
            <p className="text-[16px] text-white/40 leading-relaxed max-w-sm">
              Olink reads every broker email, drafts a professional reply, and queues
              load offers for your approval — all in under 3 seconds.
            </p>
            <div className="flex flex-col gap-3 flex-shrink-0">
              <Link
                href="/register"
                className="inline-flex items-center gap-2 bg-cyan text-black font-bold px-7 py-3.5 rounded text-[14px] hover:bg-cyan/90 transition-colors"
              >
                Start free trial <ArrowRight size={15} />
              </Link>
              <Link href="/login" className="text-[12px] text-white/30 hover:text-white/60 transition-colors pl-1">
                Already a carrier? Sign in →
              </Link>
            </div>
          </div>
        </div>

        {/* Dashboard preview mockup */}
        <div
          className="max-w-6xl mx-auto w-full mt-16"
          style={{ opacity: hero.inView ? 1 : 0, transform: hero.inView ? 'translateY(0)' : 'translateY(40px)', transition: 'opacity 1s ease 0.2s, transform 1s ease 0.2s' }}
        >
          <div
            className="rounded-xl overflow-hidden border border-white/8"
            style={{ background: 'linear-gradient(180deg, #0d0d0f 0%, #080809 100%)', boxShadow: '0 0 80px rgba(6,182,212,0.06), 0 40px 80px rgba(0,0,0,0.6)' }}
          >
            {/* Browser chrome */}
            <div className="flex items-center gap-2 px-4 py-3 border-b border-white/5">
              <div className="w-2.5 h-2.5 rounded-full bg-white/10" />
              <div className="w-2.5 h-2.5 rounded-full bg-white/10" />
              <div className="w-2.5 h-2.5 rounded-full bg-white/10" />
              <div className="ml-4 flex-1 max-w-[200px] bg-white/5 rounded text-[10px] text-white/20 px-3 py-1 text-center">
                dispatch.olinkgo.us
              </div>
            </div>

            {/* Mock dashboard */}
            <div className="flex h-[340px]">
              {/* Sidebar */}
              <div className="w-[180px] border-r border-white/5 p-4 flex flex-col gap-1 flex-shrink-0">
                <div className="flex items-center gap-2 px-2 py-2 mb-2">
                  <Truck size={13} className="text-cyan" />
                  <span className="text-[11px] font-bold text-white/80">Olink Dispatch</span>
                </div>
                {['Dashboard', 'Inbox', 'Approvals', 'Loads', 'Drivers', 'Fleet Map', 'Payroll'].map((item, i) => (
                  <div
                    key={item}
                    className={`flex items-center gap-2.5 px-2 py-1.5 rounded text-[10px] ${i === 2 ? 'bg-cyan/10 text-cyan' : 'text-white/25 hover:text-white/50'}`}
                  >
                    <div className={`w-1 h-1 rounded-full ${i === 2 ? 'bg-cyan' : 'bg-white/15'}`} />
                    {item}
                    {i === 2 && (
                      <span className="ml-auto bg-cyan/20 text-cyan text-[8px] font-bold px-1.5 py-0.5 rounded-full">3</span>
                    )}
                  </div>
                ))}
              </div>

              {/* Main content */}
              <div className="flex-1 p-5 overflow-hidden">
                <div className="text-[11px] text-white/30 mb-4 font-medium">APPROVAL QUEUE · 3 pending</div>
                <div className="space-y-2.5">
                  {[
                    { broker: 'Echo Global Logistics', subject: 'Load offer: Chicago IL → Atlanta GA', intent: 'load_offer', time: '2m ago', glow: true },
                    { broker: 'TQL Transport', subject: 'Available trucks for Southeast lanes?', intent: 'info_request', time: '8m ago', glow: false },
                    { broker: 'Coyote Logistics', subject: 'Rate confirmation #RC-2024-8821', intent: 'rate_conf', time: '14m ago', glow: false },
                  ].map(row => (
                    <div
                      key={row.broker}
                      className="flex items-center gap-3 p-3 rounded-lg border text-[10px]"
                      style={{
                        borderColor: row.glow ? 'rgba(6,182,212,0.2)' : 'rgba(255,255,255,0.05)',
                        background: row.glow ? 'rgba(6,182,212,0.04)' : 'rgba(255,255,255,0.02)',
                        boxShadow: row.glow ? '0 0 12px rgba(6,182,212,0.05)' : 'none',
                      }}
                    >
                      <div className="w-6 h-6 rounded bg-white/5 flex items-center justify-center flex-shrink-0">
                        <Mail size={10} className={row.glow ? 'text-cyan' : 'text-white/30'} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className={`font-semibold truncate ${row.glow ? 'text-white/90' : 'text-white/40'}`}>{row.broker}</div>
                        <div className="text-white/25 truncate">{row.subject}</div>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <span className={`px-1.5 py-0.5 rounded-full text-[8px] font-semibold ${row.intent === 'load_offer' ? 'bg-blue-500/15 text-blue-400' : row.intent === 'rate_conf' ? 'bg-purple-500/15 text-purple-400' : 'bg-green-500/15 text-green-400'}`}>
                          {row.intent === 'load_offer' ? 'LOAD OFFER' : row.intent === 'rate_conf' ? 'RATE CONF' : 'INFO REQ'}
                        </span>
                        <span className="text-white/20">{row.time}</span>
                        {row.glow && (
                          <div className="flex gap-1">
                            <div className="px-2 py-1 rounded text-[8px] font-semibold bg-cyan/15 text-cyan cursor-pointer">Approve</div>
                            <div className="px-2 py-1 rounded text-[8px] text-white/30 border border-white/10 cursor-pointer">Edit</div>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* AI draft preview */}
                <div className="mt-4 p-3 rounded-lg border border-cyan/10 bg-cyan/[0.03]">
                  <div className="flex items-center gap-1.5 mb-2">
                    <Bot size={9} className="text-cyan" />
                    <span className="text-[9px] font-semibold text-cyan/60 uppercase tracking-wider">AI Draft Ready</span>
                  </div>
                  <div className="text-[9px] text-white/30 leading-relaxed">
                    Dear Echo Freight Team, Thank you for the load opportunity. We have capacity available for the Chicago, IL to Atlanta, GA lane. Truck is available — please send the rate confirmation for our review. Best regards, Nehm Trucking Dispatch · MC# 123456
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── MARQUEE ─────────────────────────────────────────────── */}
      <section className="border-y border-white/5 py-5 overflow-hidden mt-12" style={{ zIndex: 1, position: 'relative' }}>
        <div style={{ display: 'flex', animation: 'marquee 28s linear infinite', whiteSpace: 'nowrap' }}>
          {[...MARQUEE, ...MARQUEE].map((item, i) => (
            <span key={i} className="inline-flex items-center gap-3 text-[11px] font-semibold tracking-[0.15em] text-white/20 mx-6 uppercase">
              {item}
              <span className="w-1 h-1 rounded-full bg-cyan/30 inline-block" />
            </span>
          ))}
        </div>
        <style>{`@keyframes marquee { from { transform: translateX(0) } to { transform: translateX(-50%) } }`}</style>
      </section>

      {/* ── STATS ───────────────────────────────────────────────── */}
      <section className="py-24 px-8 relative" style={{ zIndex: 1 }}>
        <div ref={stats.ref} className="max-w-5xl mx-auto grid grid-cols-2 md:grid-cols-4 gap-px bg-white/5 rounded-2xl overflow-hidden border border-white/5">
          {[
            { target: 3, suffix: 's', label: 'AI reply time', pre: '<' },
            { target: 100, suffix: '%', label: 'Emails monitored' },
            { target: 4.9, suffix: '/5', label: 'Operator rating', decimals: 1 },
            { target: 0, suffix: '', label: 'Missed load offers' },
          ].map(s => (
            <div key={s.label} className="bg-black px-8 py-10 text-center">
              <div
                className="font-extrabold text-white mb-2"
                style={{ fontSize: 'clamp(36px, 5vw, 56px)', letterSpacing: '-0.03em', lineHeight: 1 }}
              >
                {s.pre}<Counter target={s.target} suffix={s.suffix} decimals={s.decimals ?? 0} start={stats.inView} />
              </div>
              <div className="text-[12px] text-white/30 font-medium">{s.label}</div>
            </div>
          ))}
        </div>
      </section>

      {/* ── FEATURES ────────────────────────────────────────────── */}
      <section id="features" className="py-8 px-8 relative" style={{ zIndex: 1 }}>
        <div className="max-w-6xl mx-auto">

          {/* Label */}
          <div className="flex items-center gap-3 mb-20">
            <div className="h-px flex-1 bg-white/5" />
            <span className="text-[10px] font-semibold tracking-[0.2em] uppercase text-white/20">Core capabilities</span>
            <div className="h-px flex-1 bg-white/5" />
          </div>

          {/* Feature 1: Email AI */}
          <div
            ref={feat1.ref}
            className="grid md:grid-cols-2 gap-16 items-center mb-28"
            style={{ opacity: feat1.inView ? 1 : 0, transform: feat1.inView ? 'translateY(0)' : 'translateY(40px)', transition: 'opacity 0.7s ease, transform 0.7s ease' }}
          >
            <div>
              <div className="text-[10px] font-bold tracking-[0.2em] uppercase text-cyan/60 mb-4">01 — Email Intelligence</div>
              <h2 className="font-extrabold mb-5 leading-tight" style={{ fontSize: 'clamp(32px, 5vw, 52px)', letterSpacing: '-0.03em' }}>
                Every broker email.
                <br />
                <span className="text-white/30">Handled instantly.</span>
              </h2>
              <p className="text-[15px] text-white/40 leading-relaxed mb-8">
                Gemini reads and classifies every inbound email. Info requests and check
                calls auto-send a professional reply. Load offers queue for your review
                with a full AI-drafted response ready to approve.
              </p>
              <div className="space-y-3">
                {['Auto-classifies intent in milliseconds', 'Never invents MC#, rates, or carrier data', 'Formal business-grade email prose'].map(f => (
                  <div key={f} className="flex items-center gap-3 text-[13px] text-white/50">
                    <CheckCircle size={14} className="text-cyan flex-shrink-0" />
                    {f}
                  </div>
                ))}
              </div>
            </div>
            {/* Visual */}
            <div className="rounded-xl border border-white/6 overflow-hidden" style={{ background: '#0a0a0c' }}>
              <div className="border-b border-white/5 px-5 py-3 flex items-center gap-2">
                <Mail size={12} className="text-cyan" />
                <span className="text-[11px] text-white/30 font-medium">Inbox · nehm332@gmail.com</span>
                <span className="ml-auto text-[9px] font-bold bg-cyan/15 text-cyan px-2 py-0.5 rounded-full">LIVE</span>
              </div>
              <div className="p-5 space-y-3">
                {[
                  { from: 'jsmith@echogl.com', sub: 'Load CHI→ATL – do you have trucks?', tag: 'info_request', auto: true },
                  { from: 'dispatch@tql.com', sub: 'Check call – load #TQL-88921', tag: 'check_call', auto: true },
                  { from: 'rates@coyote.com', sub: 'Load offer: Dallas TX → Memphis TN', tag: 'load_offer', auto: false },
                ].map(row => (
                  <div key={row.sub} className="flex items-start gap-3 p-3 rounded-lg border border-white/5 bg-white/[0.02]">
                    <div className="w-6 h-6 rounded-full bg-white/5 flex items-center justify-center flex-shrink-0 text-[8px] text-white/30 font-bold mt-0.5">
                      {row.from[0].toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[10px] text-white/50 font-medium truncate">{row.from}</div>
                      <div className="text-[9px] text-white/25 truncate">{row.sub}</div>
                    </div>
                    <div className={`text-[8px] font-bold px-1.5 py-0.5 rounded-full flex-shrink-0 ${row.auto ? 'bg-green-500/15 text-green-400' : 'bg-blue-500/15 text-blue-400'}`}>
                      {row.auto ? 'AUTO-SENT' : 'QUEUED'}
                    </div>
                  </div>
                ))}
                <div className="flex items-center gap-2 pt-1">
                  <Bot size={10} className="text-cyan/50" />
                  <span className="text-[9px] text-white/20">2 replies sent · 1 queued for approval · 0 missed</span>
                </div>
              </div>
            </div>
          </div>

          {/* Feature 2: Approval Queue */}
          <div
            ref={feat2.ref}
            className="grid md:grid-cols-2 gap-16 items-center mb-28"
            style={{ opacity: feat2.inView ? 1 : 0, transform: feat2.inView ? 'translateY(0)' : 'translateY(40px)', transition: 'opacity 0.7s ease, transform 0.7s ease' }}
          >
            {/* Visual first on desktop */}
            <div className="order-2 md:order-1 rounded-xl border border-white/6 overflow-hidden" style={{ background: '#0a0a0c' }}>
              <div className="border-b border-white/5 px-5 py-3 flex items-center gap-2">
                <Inbox size={12} className="text-cyan" />
                <span className="text-[11px] text-white/30 font-medium">Approval Queue</span>
              </div>
              <div className="p-5">
                <div className="rounded-lg border border-cyan/15 bg-cyan/[0.03] p-4 mb-4">
                  <div className="flex items-center gap-2 mb-3">
                    <div className="w-5 h-5 rounded bg-cyan/15 flex items-center justify-center">
                      <Bot size={9} className="text-cyan" />
                    </div>
                    <div className="text-[10px] font-semibold text-white/60">AI-drafted reply · load_offer</div>
                    <div className="ml-auto text-[8px] text-white/20">Echo Global · 3m ago</div>
                  </div>
                  <div className="text-[9px] text-white/35 leading-relaxed bg-black/30 rounded p-3 font-mono">
                    Dear Echo Freight Team,<br /><br />
                    Thank you for the load opportunity. We have capacity available for the Chicago, IL to Atlanta, GA lane.<br /><br />
                    Truck is available — please send the rate confirmation for our review.<br /><br />
                    Best regards,<br />
                    Nehm Trucking Dispatch<br />
                    MC# 123456 · +1 (312) 555-0192
                  </div>
                  <div className="flex gap-2 mt-3">
                    <div className="flex-1 text-center py-2 rounded text-[10px] font-bold bg-cyan/15 text-cyan cursor-pointer">
                      Approve &amp; Send
                    </div>
                    <div className="px-3 py-2 rounded text-[10px] text-white/30 border border-white/8 cursor-pointer">Edit</div>
                    <div className="px-3 py-2 rounded text-[10px] text-white/30 border border-white/8 cursor-pointer">Reject</div>
                  </div>
                </div>
              </div>
            </div>
            <div className="order-1 md:order-2">
              <div className="text-[10px] font-bold tracking-[0.2em] uppercase text-cyan/60 mb-4">02 — Approval Queue</div>
              <h2 className="font-extrabold mb-5 leading-tight" style={{ fontSize: 'clamp(32px, 5vw, 52px)', letterSpacing: '-0.03em' }}>
                You stay in
                <br />
                <span className="text-white/30">control.</span>
              </h2>
              <p className="text-[15px] text-white/40 leading-relaxed mb-8">
                Load offers never auto-send. Every draft lands in your queue with full
                context — broker, subject, intent classification, and a ready-to-send
                professional reply. One click approves. You can edit anything before it goes.
              </p>
              <div className="space-y-3">
                {['Edit AI draft before sending', 'Approve with one click', 'Full audit log of every action'].map(f => (
                  <div key={f} className="flex items-center gap-3 text-[13px] text-white/50">
                    <CheckCircle size={14} className="text-cyan flex-shrink-0" />
                    {f}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Feature 3: Fleet + Payroll */}
          <div
            ref={feat3.ref}
            className="grid md:grid-cols-2 gap-16 items-center mb-16"
            style={{ opacity: feat3.inView ? 1 : 0, transform: feat3.inView ? 'translateY(0)' : 'translateY(40px)', transition: 'opacity 0.7s ease, transform 0.7s ease' }}
          >
            <div>
              <div className="text-[10px] font-bold tracking-[0.2em] uppercase text-cyan/60 mb-4">03 — Fleet &amp; Payroll</div>
              <h2 className="font-extrabold mb-5 leading-tight" style={{ fontSize: 'clamp(32px, 5vw, 52px)', letterSpacing: '-0.03em' }}>
                Drivers tracked.
                <br />
                <span className="text-white/30">Payroll done.</span>
              </h2>
              <p className="text-[15px] text-white/40 leading-relaxed mb-8">
                Live GPS map shows every driver on the road. Assign loads, track delivery
                status, and generate driver settlements from completed loads in one click —
                with fleet card fuel deductions pulled automatically.
              </p>
              <div className="space-y-3">
                {['Real-time GPS via driver PWA', 'Auto-pull loads into settlements', 'Fleet card fuel deductions sync'].map(f => (
                  <div key={f} className="flex items-center gap-3 text-[13px] text-white/50">
                    <CheckCircle size={14} className="text-cyan flex-shrink-0" />
                    {f}
                  </div>
                ))}
              </div>
            </div>
            <div className="rounded-xl border border-white/6 overflow-hidden" style={{ background: '#0a0a0c' }}>
              <div className="border-b border-white/5 px-5 py-3 flex items-center gap-2">
                <MapPin size={12} className="text-cyan" />
                <span className="text-[11px] text-white/30 font-medium">Fleet Map · 4 drivers active</span>
              </div>
              <div className="p-5 space-y-3">
                {[
                  { name: 'Abdi H.', status: 'In transit', route: 'Chicago → Atlanta', eta: '4h 20m', ping: '2m ago', active: true },
                  { name: 'Mussa K.', status: 'Available', route: 'Memphis TN', eta: '—', ping: '5m ago', active: false },
                  { name: 'Dawit T.', status: 'Delivered', route: 'Dallas TX', eta: 'Done', ping: '1h ago', active: false },
                ].map(d => (
                  <div key={d.name} className="flex items-center gap-3 p-3 rounded-lg border border-white/5 bg-white/[0.02]">
                    <div className="w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-bold flex-shrink-0"
                      style={{ background: d.active ? 'rgba(6,182,212,0.15)' : 'rgba(255,255,255,0.05)', color: d.active ? '#06B6D4' : 'rgba(255,255,255,0.3)' }}>
                      {d.name.split(' ').map(n => n[0]).join('')}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[11px] font-semibold text-white/70">{d.name}</div>
                      <div className="text-[9px] text-white/25">{d.route}</div>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <div className={`text-[9px] font-semibold ${d.status === 'In transit' ? 'text-cyan' : d.status === 'Available' ? 'text-green-400' : 'text-white/25'}`}>
                        {d.status}
                      </div>
                      <div className="text-[8px] text-white/20">ETA {d.eta}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── HOW IT WORKS ────────────────────────────────────────── */}
      <section id="how" className="py-24 px-8 border-t border-white/5 relative" style={{ zIndex: 1 }}>
        <div className="max-w-5xl mx-auto">
          <div className="text-center mb-16">
            <div className="text-[10px] font-bold tracking-[0.2em] uppercase text-white/20 mb-4">Setup</div>
            <h2 className="font-extrabold" style={{ fontSize: 'clamp(32px, 5vw, 56px)', letterSpacing: '-0.03em' }}>
              Live in 10 minutes.
            </h2>
          </div>
          <div className="grid md:grid-cols-3 gap-6">
            {[
              { n: '01', icon: <Truck size={20} className="text-cyan" />, title: 'Create your carrier profile', desc: 'Add your MC#, DOT, insurance URL, and dispatch email. That data — and only that data — goes into every broker reply.' },
              { n: '02', icon: <Mail size={20} className="text-cyan" />, title: 'Connect your Gmail inbox', desc: 'One OAuth click. Olink monitors your inbox 24/7 via Gmail API + Pub/Sub. Watch tokens auto-renew every 6 days.' },
              { n: '03', icon: <Zap size={20} className="text-cyan" />, title: 'Approve, edit, or let it fly', desc: 'Info requests auto-send. Load offers queue for review with an AI draft ready. You control every load commitment.' },
            ].map(s => (
              <div key={s.n} className="p-6 rounded-xl border border-white/6 bg-white/[0.02]">
                <div className="flex items-center justify-between mb-5">
                  <div className="w-10 h-10 rounded-lg bg-cyan/8 border border-cyan/15 flex items-center justify-center">
                    {s.icon}
                  </div>
                  <span className="text-[28px] font-extrabold text-white/5" style={{ letterSpacing: '-0.04em' }}>{s.n}</span>
                </div>
                <h3 className="font-bold text-[15px] text-white/80 mb-2">{s.title}</h3>
                <p className="text-[13px] text-white/35 leading-relaxed">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── CTA ─────────────────────────────────────────────────── */}
      <section className="py-24 px-8 relative" style={{ zIndex: 1 }}>
        <div
          ref={cta.ref}
          className="max-w-5xl mx-auto rounded-2xl overflow-hidden relative p-16 text-center"
          style={{
            background: 'linear-gradient(135deg, rgba(6,182,212,0.08) 0%, rgba(0,0,0,0) 60%)',
            border: '1px solid rgba(6,182,212,0.12)',
            opacity: cta.inView ? 1 : 0,
            transform: cta.inView ? 'translateY(0)' : 'translateY(24px)',
            transition: 'opacity 0.7s ease, transform 0.7s ease',
          }}
        >
          <div className="absolute inset-0 pointer-events-none"
            style={{ background: 'radial-gradient(ellipse 60% 60% at 50% 0%, rgba(6,182,212,0.06) 0%, transparent 70%)' }} />
          <div className="relative">
            <h2
              className="font-extrabold text-white mb-4"
              style={{ fontSize: 'clamp(36px, 6vw, 72px)', letterSpacing: '-0.04em', lineHeight: 1 }}
            >
              Ready to automate
              <br />
              <span className="text-cyan">your dispatch?</span>
            </h2>
            <p className="text-[15px] text-white/40 mb-10 max-w-md mx-auto">
              Join carriers already handling broker emails with AI. Free to start.
            </p>
            <div className="flex items-center justify-center gap-4">
              <Link
                href="/register"
                className="inline-flex items-center gap-2 bg-cyan text-black font-bold px-8 py-4 rounded text-[15px] hover:bg-cyan/90 transition-colors"
              >
                Create free account <ArrowRight size={16} />
              </Link>
              <Link href="/login" className="text-[14px] text-white/30 hover:text-white/60 transition-colors">
                Sign in →
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ── FOOTER ──────────────────────────────────────────────── */}
      <footer className="border-t border-white/5 py-10 px-8 relative" style={{ zIndex: 1 }}>
        <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Truck size={13} className="text-white/20" />
            <span className="text-[13px] font-bold text-white/20 tracking-tight">Olink Dispatch</span>
          </div>
          <p className="text-[11px] text-white/15">
            © 2026 Olink Technologies · olinkgo.us
          </p>
          <div className="flex items-center gap-6">
            <Link href="/login" className="text-[11px] text-white/20 hover:text-white/50 transition-colors">Sign in</Link>
            <Link href="/register" className="text-[11px] text-white/20 hover:text-white/50 transition-colors">Register</Link>
          </div>
        </div>
      </footer>

    </div>
  )
}
