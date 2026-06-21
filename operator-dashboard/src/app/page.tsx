'use client'

import { useState, useEffect, useRef } from 'react'
import Link from 'next/link'
import { ArrowUpRight, Truck, Mail, MapPin, FileText, CheckCircle, Plus, Minus, Bot, Star } from 'lucide-react'

/* ── Pill button — the signature style from the reference ── */
function PillBtn({ href, children, light = false }: { href: string; children: React.ReactNode; light?: boolean }) {
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-3 rounded-full font-semibold text-[15px] transition-opacity hover:opacity-80"
      style={{
        background: light ? 'rgba(255,255,255,0.12)' : '#fff',
        color: light ? '#fff' : '#111',
        border: light ? '1px solid rgba(255,255,255,0.18)' : '1px solid rgba(0,0,0,0.08)',
        padding: '8px 8px 8px 22px',
        backdropFilter: light ? 'blur(8px)' : 'none',
      }}
    >
      {children}
      <span
        className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0"
        style={{ background: light ? '#fff' : '#111', color: light ? '#111' : '#fff' }}
      >
        <ArrowUpRight size={16} />
      </span>
    </Link>
  )
}

/* ── FAQ accordion item ── */
function FaqItem({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="border-b border-gray-100 last:border-0">
      <button
        onClick={() => setOpen(v => !v)}
        className="w-full flex items-center justify-between py-5 text-left gap-6"
      >
        <span className="text-[16px] font-medium text-gray-800">{q}</span>
        <span className="w-7 h-7 rounded-full border border-gray-200 flex items-center justify-center flex-shrink-0 text-gray-400">
          {open ? <Minus size={13} /> : <Plus size={13} />}
        </span>
      </button>
      {open && (
        <p className="text-[14px] text-gray-500 leading-relaxed pb-5 pr-10">{a}</p>
      )}
    </div>
  )
}

/* ── Scroll reveal ── */
function Reveal({ children, delay = 0 }: { children: React.ReactNode; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [vis, setVis] = useState(false)
  useEffect(() => {
    const el = ref.current; if (!el) return
    const obs = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { setVis(true); obs.disconnect() }
    }, { threshold: 0.1 })
    obs.observe(el)
    return () => obs.disconnect()
  }, [])
  return (
    <div
      ref={ref}
      style={{
        opacity: vis ? 1 : 0,
        transform: vis ? 'translateY(0)' : 'translateY(20px)',
        transition: `opacity 0.6s ease ${delay}ms, transform 0.6s ease ${delay}ms`,
      }}
    >
      {children}
    </div>
  )
}

export default function LandingPage() {
  return (
    <div style={{ fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif" }}>

      {/* ── NAV ── */}
      <nav
        className="fixed top-0 inset-x-0 z-50 flex items-center justify-between px-8 h-16"
        style={{ background: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(12px)' }}
      >
        <div className="flex items-center gap-2">
          <Truck size={16} className="text-white" />
          <span className="text-[14px] font-bold text-white tracking-tight">Olink Dispatch</span>
        </div>
        <div className="hidden md:flex items-center gap-8">
          <a href="#features" className="text-[13px] text-white/60 hover:text-white transition-colors">Product</a>
          <a href="#pricing" className="text-[13px] text-white/60 hover:text-white transition-colors">Pricing</a>
          <a href="#faq" className="text-[13px] text-white/60 hover:text-white transition-colors">FAQ</a>
        </div>
        <div className="flex items-center gap-3">
          <Link href="/login" className="text-[13px] text-white/60 hover:text-white transition-colors">Sign in</Link>
          <Link
            href="/register"
            className="text-[13px] font-semibold px-4 py-2 rounded-full bg-white text-black hover:bg-white/90 transition-colors"
          >
            Get started
          </Link>
        </div>
      </nav>

      {/* ── HERO — full-viewport with truck video background ── */}
      <section
        className="relative min-h-screen flex flex-col justify-end pb-24 px-10"
        style={{ background: '#0a0908' }}
      >

        {/* ── Video layer (z-0) ── */}
        <video
          autoPlay
          muted
          loop
          playsInline
          className="absolute inset-0 w-full h-full object-cover"
          style={{ zIndex: 0 }}
        >
          <source src="/hero-web.mp4" type="video/mp4" />
        </video>

        {/* ── Gradient overlays (z-1) — light scrim for text readability ── */}
        <div
          className="absolute inset-0"
          style={{
            zIndex: 1,
            background: 'linear-gradient(to right, rgba(10,9,8,0.95) 0%, rgba(10,9,8,0.85) 25%, rgba(10,9,8,0.45) 50%, rgba(10,9,8,0.05) 75%, rgba(10,9,8,0.0) 100%)',
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            zIndex: 1,
            background: 'linear-gradient(to top, rgba(10,9,8,0.8) 0%, transparent 20%)',
          }}
        />

        {/* ── Content (z-10 — always on top) ── */}
        <div className="relative max-w-5xl" style={{ zIndex: 10 }}>
          {/* Eyebrow */}
          <div className="flex items-center gap-3 mb-6">
            <div className="w-8 h-px bg-white/40" />
            <span className="text-[13px] text-white/50 tracking-wide">AI dispatch platform</span>
          </div>

          {/* Headline */}
          <h1
            className="text-white font-extrabold mb-6 leading-[1.0]"
            style={{ fontSize: 'clamp(48px, 8vw, 96px)', letterSpacing: '-0.03em' }}
          >
            Automate your dispatch.
            <br />
            Win every load.
          </h1>

          <p className="text-[16px] text-white/50 max-w-md mb-10 leading-relaxed">
            Olink reads every broker email, drafts a professional reply in seconds,
            and queues load offers for your review — so you never miss an opportunity.
          </p>

          <div className="flex items-center gap-5 flex-wrap">
            <PillBtn href="/register" light>Start free trial</PillBtn>
            <Link href="/login" className="text-[14px] text-white/40 hover:text-white/70 transition-colors">
              Sign in →
            </Link>
          </div>

          {/* App store badges */}
          <div className="flex items-center gap-3 mt-8">
            <a href="#" className="flex items-center gap-2.5 px-5 py-3 rounded-xl transition-all hover:scale-105 hover:shadow-lg" style={{ background: 'linear-gradient(135deg, #1a1a2e 0%, #16213e 100%)', border: '1px solid rgba(255,255,255,0.12)' }}>
              <svg viewBox="0 0 24 24" className="w-6 h-6" style={{ fill: '#A2AAAD' }}><path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.8-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M13 3.5c.73-.83 1.94-1.46 2.94-1.5.13 1.17-.34 2.35-1.04 3.19-.69.85-1.83 1.51-2.95 1.42-.15-1.15.41-2.35 1.05-3.11z"/></svg>
              <div>
                <div className="text-[9px] text-white/50 leading-none">Download on the</div>
                <div className="text-[14px] text-white font-semibold leading-tight">App Store</div>
              </div>
            </a>
            <a href="#" className="flex items-center gap-2.5 px-5 py-3 rounded-xl transition-all hover:scale-105 hover:shadow-lg" style={{ background: 'linear-gradient(135deg, #01875f 0%, #00a86b 100%)', border: '1px solid rgba(255,255,255,0.12)' }}>
              <svg viewBox="0 0 512 512" className="w-6 h-6"><path fill="#FFD400" d="M270.7 7.3L402 139c6 6 2 16-6 16H256V7.3z"/><path fill="#00F076" d="M142 139L270.7 7.3V155H116c-8 0-12-10-6-16z"/><path fill="#00D3FF" d="M142 373l128.7 131.7V373H116c-8 0-12 10-6 16z"/><path fill="#FF3E30" d="M270.7 504.7L402 373c6-6 2-16-6-16H270.7v147.7z"/><path fill="#FFD400" d="M270.7 155H396c8 0 12 10 6 16L270.7 302V155z"/><path fill="#00F076" d="M116 155h154.7v147L139 171c-6-6-2-16 6-16z"/><path fill="#00D3FF" d="M270.7 302v147H116c-8 0-12-10-6-16l160.7-131z"/><path fill="#FF3E30" d="M270.7 302l131-131c6-6 16-2 16 6v125H270.7z"/></svg>
              <div>
                <div className="text-[9px] text-white/70 leading-none">Get it on</div>
                <div className="text-[14px] text-white font-semibold leading-tight">Google Play</div>
              </div>
            </a>
          </div>

          {/* Social proof */}
          <div className="flex items-center gap-3 mt-6">
            <div className="flex -space-x-1">
              {['#8B7355','#6B8E7F','#7A6B8A','#8E7A6B'].map((c, i) => (
                <div key={i} className="w-7 h-7 rounded-full border-2 border-white/10" style={{ background: c }} />
              ))}
            </div>
            <div className="flex items-center gap-1">
              {[1,2,3,4,5].map(i => <Star key={i} size={12} fill="#F59E0B" color="#F59E0B" />)}
            </div>
            <span className="text-[13px] text-white/40">Trusted by US carriers</span>
          </div>
        </div>
      </section>

      {/* ── STATS — pure white ── */}
      <section className="bg-white py-20 px-10">
        <Reveal>
          <div className="max-w-5xl mx-auto grid grid-cols-2 md:grid-cols-4 gap-10">
            {[
              { value: '< 3s',  label: 'AI reply time' },
              { value: '24/7',  label: 'Inbox monitoring' },
              { value: '100%',  label: 'Emails logged' },
              { value: '0',     label: 'Missed load offers' },
            ].map(s => (
              <div key={s.label}>
                <div
                  className="font-extrabold text-gray-900 mb-1"
                  style={{ fontSize: 'clamp(32px, 4vw, 52px)', letterSpacing: '-0.03em' }}
                >
                  {s.value}
                </div>
                <div className="text-[13px] text-gray-400 font-medium">{s.label}</div>
              </div>
            ))}
          </div>
        </Reveal>
      </section>

      {/* ── FEATURES — white, alternating ── */}
      <section id="features" className="bg-white py-6 px-10">
        <div className="max-w-5xl mx-auto space-y-4">

          {/* Label */}
          <Reveal>
            <div className="text-center py-12">
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-gray-300 mb-3">What it does</p>
              <h2
                className="font-extrabold text-gray-900"
                style={{ fontSize: 'clamp(28px, 5vw, 52px)', letterSpacing: '-0.03em' }}
              >
                Everything dispatch.
                <br />One platform.
              </h2>
            </div>
          </Reveal>

          {/* Feature cards */}
          {[
            {
              icon: <Mail size={22} className="text-gray-700" />,
              tag: '01',
              title: 'AI Email Auto-Reply',
              desc: 'Gemini reads every inbound broker email, classifies intent, and drafts a professional reply using only your verified carrier data — MC#, DOT, insurance, truck availability. Info requests and check calls send automatically. Load offers queue for your review.',
              bullets: ['Auto-classifies intent in milliseconds', 'Never invents MC numbers or rates', 'Formal business-grade prose, every time'],
            },
            {
              icon: <FileText size={22} className="text-gray-700" />,
              tag: '02',
              title: 'Approval Queue',
              desc: 'Every load offer and rate confirmation lands in your review queue with a ready-to-send AI draft. Edit it, approve it, or reject it — nothing goes to a broker without your sign-off. Full audit log of every action.',
              bullets: ['One-click approve or edit before sending', 'See broker name, subject, and intent at a glance', 'Complete audit trail of every decision'],
            },
            {
              icon: <MapPin size={22} className="text-gray-700" />,
              tag: '03',
              title: 'Fleet & Driver Management',
              desc: 'Real-time GPS map shows every driver on the road. Assign loads, advance status from dispatched through delivered, upload rate confirmations and BOLs per load, and generate driver settlements from completed loads in one click.',
              bullets: ['Live GPS pings from the driver PWA', 'Auto-pull loads into payroll settlements', 'Fleet card fuel deductions synced automatically'],
            },
          ].map((f, i) => (
            <Reveal key={f.tag} delay={i * 80}>
              <div
                className="grid md:grid-cols-2 gap-10 items-center py-14 border-t border-gray-100"
              >
                <div className={i % 2 === 1 ? 'md:order-2' : ''}>
                  <div className="flex items-center gap-3 mb-5">
                    <div className="w-10 h-10 rounded-xl bg-gray-50 border border-gray-100 flex items-center justify-center">
                      {f.icon}
                    </div>
                    <span className="text-[11px] font-bold tracking-[0.18em] uppercase text-gray-300">{f.tag}</span>
                  </div>
                  <h3
                    className="font-extrabold text-gray-900 mb-4"
                    style={{ fontSize: 'clamp(22px, 3vw, 36px)', letterSpacing: '-0.02em' }}
                  >
                    {f.title}
                  </h3>
                  <p className="text-[14px] text-gray-500 leading-relaxed mb-6">{f.desc}</p>
                  <div className="space-y-2.5">
                    {f.bullets.map(b => (
                      <div key={b} className="flex items-start gap-2.5 text-[13px] text-gray-500">
                        <CheckCircle size={15} className="text-gray-700 flex-shrink-0 mt-0.5" />
                        {b}
                      </div>
                    ))}
                  </div>
                </div>
                {/* Visual panel */}
                <div className={`rounded-2xl border border-gray-100 overflow-hidden bg-gray-50 ${i % 2 === 1 ? 'md:order-1' : ''}`}>
                  {i === 0 && (
                    <div className="p-6 space-y-3">
                      <div className="text-[11px] font-semibold text-gray-400 uppercase tracking-wider mb-4">
                        Inbox · nehm332@gmail.com
                      </div>
                      {[
                        { from: 'Echo Global Logistics', sub: 'Do you have trucks for CHI→ATL?', tag: 'Auto-sent', color: '#10B981' },
                        { from: 'TQL Transport', sub: 'Check call — load #TQL-88921', tag: 'Auto-sent', color: '#10B981' },
                        { from: 'Coyote Logistics', sub: 'Load offer: Dallas TX → Memphis TN', tag: 'Queued', color: '#3B82F6' },
                      ].map(r => (
                        <div key={r.from} className="flex items-center gap-3 bg-white rounded-xl p-3.5 border border-gray-100">
                          <div className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center text-[11px] font-bold text-gray-500 flex-shrink-0">
                            {r.from[0]}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="text-[12px] font-semibold text-gray-700 truncate">{r.from}</div>
                            <div className="text-[11px] text-gray-400 truncate">{r.sub}</div>
                          </div>
                          <span className="text-[10px] font-bold px-2 py-1 rounded-full flex-shrink-0"
                            style={{ background: `${r.color}15`, color: r.color }}>
                            {r.tag}
                          </span>
                        </div>
                      ))}
                      <div className="flex items-center gap-2 pt-1">
                        <Bot size={11} className="text-gray-300" />
                        <span className="text-[11px] text-gray-300">2 auto-sent · 1 queued for review</span>
                      </div>
                    </div>
                  )}
                  {i === 1 && (
                    <div className="p-6">
                      <div className="text-[11px] font-semibold text-gray-400 uppercase tracking-wider mb-4">
                        Approval Queue
                      </div>
                      <div className="bg-white rounded-xl border border-gray-100 p-4">
                        <div className="flex items-center justify-between mb-3">
                          <div>
                            <div className="text-[12px] font-semibold text-gray-700">Echo Global Logistics</div>
                            <div className="text-[11px] text-gray-400">Load offer · CHI → ATL</div>
                          </div>
                          <span className="text-[10px] font-bold px-2 py-1 rounded-full bg-blue-50 text-blue-600">LOAD OFFER</span>
                        </div>
                        <div className="bg-gray-50 rounded-lg p-3 text-[11px] text-gray-500 leading-relaxed font-mono mb-3">
                          Dear Echo Freight Team,<br /><br />
                          Thank you for the load opportunity. Truck is available — please send the rate confirmation for our review.<br /><br />
                          Best regards, Nehm Trucking · MC# 123456
                        </div>
                        <div className="flex gap-2">
                          <button className="flex-1 py-2 rounded-full bg-gray-900 text-white text-[12px] font-semibold">Approve &amp; Send</button>
                          <button className="px-4 py-2 rounded-full border border-gray-200 text-[12px] text-gray-500">Edit</button>
                          <button className="px-4 py-2 rounded-full border border-gray-200 text-[12px] text-gray-500">Reject</button>
                        </div>
                      </div>
                    </div>
                  )}
                  {i === 2 && (
                    <div className="p-6 space-y-3">
                      <div className="text-[11px] font-semibold text-gray-400 uppercase tracking-wider mb-4">
                        Fleet Map · 3 drivers active
                      </div>
                      {[
                        { init: 'AH', name: 'Abdi H.', status: 'In transit', route: 'Chicago → Atlanta', color: '#06B6D4' },
                        { init: 'MK', name: 'Mussa K.', status: 'Available', route: 'Memphis, TN', color: '#10B981' },
                        { init: 'DT', name: 'Dawit T.', status: 'Delivered', route: 'Dallas, TX', color: '#9CA3AF' },
                      ].map(d => (
                        <div key={d.name} className="flex items-center gap-3 bg-white rounded-xl p-3.5 border border-gray-100">
                          <div className="w-9 h-9 rounded-full flex items-center justify-center text-[12px] font-bold flex-shrink-0 text-white"
                            style={{ background: d.color }}>
                            {d.init}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="text-[12px] font-semibold text-gray-700">{d.name}</div>
                            <div className="text-[11px] text-gray-400 truncate">{d.route}</div>
                          </div>
                          <span className="text-[11px] font-semibold flex-shrink-0" style={{ color: d.color }}>{d.status}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* ── PRICING — light gray bg ── */}
      <section id="pricing" className="py-24 px-10" style={{ background: '#f7f7f5' }}>
        <div className="max-w-5xl mx-auto">
          <Reveal>
            <div className="text-center mb-14">
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-gray-300 mb-3">Pricing</p>
              <h2
                className="font-extrabold text-gray-900"
                style={{ fontSize: 'clamp(28px, 4vw, 48px)', letterSpacing: '-0.03em' }}
              >
                Simple, carrier-friendly plans
              </h2>
            </div>
          </Reveal>
          <div className="grid md:grid-cols-3 gap-5">
            {[
              {
                price: '$99', period: '/mo',
                name: 'Starter',
                desc: 'Perfect for owner-operators and small fleets getting started.',
                features: ['1 Gmail inbox connected', 'AI email auto-reply', 'Approval queue', 'Up to 5 drivers', 'Load management'],
              },
              {
                price: '$199', period: '/mo',
                name: 'Growth',
                desc: 'For growing fleets that need full dispatch automation.',
                features: ['3 Gmail inboxes', 'Everything in Starter', 'Driver PWA access', 'Payroll & settlements', 'GPS fleet map', 'Document uploads'],
                highlight: true,
              },
              {
                price: 'Custom', period: '',
                name: 'Enterprise',
                desc: 'Multi-tenant, white-glove onboarding, and custom integrations.',
                features: ['Unlimited inboxes', 'Everything in Growth', 'ELD integration', 'Custom domain', 'Dedicated support', 'SLA guarantee'],
              },
            ].map((plan, i) => (
              <Reveal key={plan.name} delay={i * 80}>
                <div
                  className="rounded-2xl p-6 flex flex-col h-full"
                  style={{
                    background: plan.highlight ? '#111' : '#fff',
                    color: plan.highlight ? '#fff' : '#111',
                    border: plan.highlight ? 'none' : '1px solid #eee',
                  }}
                >
                  <div className="mb-6">
                    <div className="text-[12px] font-semibold mb-1" style={{ color: plan.highlight ? 'rgba(255,255,255,0.4)' : '#9CA3AF' }}>
                      {plan.name}
                    </div>
                    <div className="flex items-end gap-1 mb-2">
                      <span className="font-extrabold" style={{ fontSize: '42px', letterSpacing: '-0.03em' }}>{plan.price}</span>
                      <span className="text-[14px] mb-2" style={{ color: plan.highlight ? 'rgba(255,255,255,0.4)' : '#9CA3AF' }}>{plan.period}</span>
                    </div>
                    <p className="text-[13px]" style={{ color: plan.highlight ? 'rgba(255,255,255,0.5)' : '#6B7280' }}>{plan.desc}</p>
                  </div>
                  <div className="space-y-2.5 flex-1 mb-8">
                    {plan.features.map(f => (
                      <div key={f} className="flex items-center gap-2.5 text-[13px]">
                        <CheckCircle size={14} style={{ color: plan.highlight ? 'rgba(255,255,255,0.6)' : '#374151', flexShrink: 0 }} />
                        <span style={{ color: plan.highlight ? 'rgba(255,255,255,0.75)' : '#374151' }}>{f}</span>
                      </div>
                    ))}
                  </div>
                  <Link
                    href="/register"
                    className="inline-flex items-center gap-3 rounded-full font-semibold text-[14px] transition-opacity hover:opacity-80"
                    style={{
                      background: plan.highlight ? '#fff' : '#111',
                      color: plan.highlight ? '#111' : '#fff',
                      padding: '8px 8px 8px 20px',
                    }}
                  >
                    Get started
                    <span className="w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0"
                      style={{ background: plan.highlight ? '#111' : '#fff', color: plan.highlight ? '#fff' : '#111' }}>
                      <ArrowUpRight size={14} />
                    </span>
                  </Link>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ── TESTIMONIAL — white ── */}
      <section className="bg-white py-24 px-10">
        <Reveal>
          <div className="max-w-3xl mx-auto text-center">
            <div className="flex justify-center gap-1 mb-8">
              {[1,2,3,4,5].map(i => <Star key={i} size={18} fill="#F59E0B" color="#F59E0B" />)}
            </div>
            <blockquote
              className="font-medium text-gray-800 mb-6"
              style={{ fontSize: 'clamp(18px, 2.5vw, 28px)', lineHeight: 1.4, letterSpacing: '-0.01em' }}
            >
              &ldquo;Before Olink, I was manually replying to every broker email at midnight.
              Now the AI handles info requests instantly and I only touch the load offers.
              We haven&rsquo;t missed a single opportunity since day one.&rdquo;
            </blockquote>
            <div className="flex items-center justify-center gap-3">
              <div className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center text-[13px] font-bold text-gray-500">NH</div>
              <div className="text-left">
                <div className="text-[14px] font-semibold text-gray-800">Nehm H.</div>
                <div className="text-[12px] text-gray-400">Owner, Nehm Trucking · Chicago, IL</div>
              </div>
            </div>
          </div>
        </Reveal>
      </section>

      {/* ── FAQ — white ── */}
      <section id="faq" className="bg-white py-16 px-10 border-t border-gray-100">
        <div className="max-w-2xl mx-auto">
          <Reveal>
            <div className="text-center mb-12">
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-gray-300 mb-3">FAQ</p>
              <h2
                className="font-extrabold text-gray-900"
                style={{ fontSize: 'clamp(26px, 4vw, 44px)', letterSpacing: '-0.03em' }}
              >
                Everything you need to know
              </h2>
            </div>
          </Reveal>
          <Reveal delay={100}>
            <div>
              <FaqItem
                q="How does the AI email auto-reply work?"
                a="Olink connects to your Gmail inbox via OAuth. When a broker email arrives, Gemini classifies the intent (info request, check call, load offer, etc.) and drafts a professional reply using only your verified carrier data — MC#, DOT, truck availability, insurance URL. It never invents data."
              />
              <FaqItem
                q="Which emails auto-send vs. go to the approval queue?"
                a="Info requests and check calls auto-send — these are routine and safe. Load offers, rate confirmations, and anything requiring a commitment queue for your review. You can edit the AI draft or approve with one click."
              />
              <FaqItem
                q="How do drivers use the app?"
                a="Drivers get a link to the Olink driver PWA — no App Store required. They log fuel, view load instructions, update delivery status, and the GPS pings their location to your fleet map automatically."
              />
              <FaqItem
                q="Does it work with any Gmail account?"
                a="Yes. You connect any Gmail or Google Workspace inbox via OAuth. The connection auto-renews every 6 days so your inbox is always monitored without any manual action."
              />
              <FaqItem
                q="What happens if a broker sends a rate I shouldn't accept?"
                a="The AI never accepts or quotes a specific dollar rate. For any load offer, the reply always says: 'Truck is available — please send the rate confirmation for our review.' Nothing is committed without your approval."
              />
            </div>
          </Reveal>
        </div>
      </section>

      {/* ── CTA BANNER — dark atmospheric (like the template's footer CTA) ── */}
      <section
        className="relative py-32 px-10 overflow-hidden"
        style={{
          background: 'linear-gradient(160deg, #0c0b09 0%, #1a1308 35%, #0f0c08 65%, #090909 100%)',
        }}
      >
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: 'radial-gradient(ellipse 80% 60% at 50% 100%, rgba(140,85,15,0.14) 0%, transparent 70%)',
          }}
        />
        <Reveal>
          <div className="relative max-w-3xl mx-auto text-center">
            <h2
              className="font-extrabold text-white mb-4"
              style={{ fontSize: 'clamp(32px, 6vw, 72px)', letterSpacing: '-0.03em', lineHeight: 1.0 }}
            >
              Ready to automate
              <br />your dispatch?
            </h2>
            <p className="text-[15px] text-white/40 mb-10">
              Free to start. No credit card required.
            </p>
            <PillBtn href="/register" light>Start free trial</PillBtn>
          </div>
        </Reveal>
      </section>

      {/* ── FOOTER — near-black ── */}
      <footer className="py-16 px-10" style={{ background: '#0a0a0a' }}>
        <div className="max-w-5xl mx-auto flex flex-col md:flex-row justify-between gap-10">
          {/* Brand */}
          <div className="max-w-xs">
            <div className="flex items-center gap-2 mb-4">
              <Truck size={15} className="text-white/40" />
              <span className="text-[14px] font-bold text-white/60 tracking-tight">Olink Dispatch</span>
            </div>
            <p className="text-[13px] text-white/25 leading-relaxed">
              AI-powered dispatch automation for small US trucking fleets.
              Built by Olink Technologies.
            </p>
          </div>

          {/* Links */}
          <div className="flex gap-16">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-widest text-white/20 mb-4">Sections</div>
              <div className="space-y-3">
                {['Product', 'Pricing', 'FAQ'].map(l => (
                  <a key={l} href={`#${l.toLowerCase()}`} className="block text-[13px] text-white/35 hover:text-white/60 transition-colors">{l}</a>
                ))}
                <Link href="/login" className="block text-[13px] text-white/35 hover:text-white/60 transition-colors">Sign in</Link>
              </div>
            </div>
            <div>
              <div className="text-[11px] font-bold uppercase tracking-widest text-white/20 mb-4">Account</div>
              <div className="space-y-3">
                <Link href="/register" className="block text-[13px] text-white/35 hover:text-white/60 transition-colors">Register</Link>
                <Link href="/login" className="block text-[13px] text-white/35 hover:text-white/60 transition-colors">Operator login</Link>
                <a href="https://driver.olinkgo.us" className="block text-[13px] text-white/35 hover:text-white/60 transition-colors">Driver app</a>
              </div>
            </div>
          </div>
        </div>

        <div className="max-w-5xl mx-auto mt-12 pt-6 border-t border-white/5 flex items-center justify-between">
          <span className="text-[11px] text-white/15">© 2026 Olink Technologies</span>
          <span className="text-[11px] text-white/15">olinkgo.us</span>
        </div>
      </footer>

    </div>
  )
}
