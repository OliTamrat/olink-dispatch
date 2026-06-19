import Link from 'next/link'
import { Truck, Bot, Mail, MapPin, CheckSquare, FileText, Zap, Shield, ArrowRight, Clock, TrendingUp, Users, Inbox } from 'lucide-react'

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-black text-white overflow-x-hidden">

      {/* Grid background */}
      <div
        className="fixed inset-0 pointer-events-none"
        style={{
          backgroundImage: 'linear-gradient(rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.03) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
        }}
      />

      {/* Nav */}
      <nav className="fixed top-0 inset-x-0 z-50 border-b border-white/5 backdrop-blur-xl bg-black/70">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-cyan/10 border border-cyan/30 flex items-center justify-center">
              <Truck size={15} className="text-cyan" />
            </div>
            <span className="font-bold text-[15px] tracking-tight">Olink Dispatch</span>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/login"
              className="text-[13px] text-white/60 hover:text-white transition-colors"
            >
              Sign in
            </Link>
            <Link
              href="/register"
              className="text-[13px] font-semibold bg-cyan hover:bg-cyan-dim text-black px-4 py-2 rounded-md transition-colors"
            >
              Get started free
            </Link>
          </div>
        </div>
      </nav>

      {/* Hero */}
      <section className="relative pt-40 pb-28 px-6">
        <div className="max-w-4xl mx-auto text-center">

          {/* Badge */}
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-cyan/20 bg-cyan/5 text-cyan text-[12px] font-medium mb-8">
            <Bot size={11} />
            AI-powered · Multi-agent dispatch
          </div>

          {/* Headline */}
          <h1
            className="text-[56px] font-extrabold leading-[1.08] tracking-tight mb-6"
            style={{ letterSpacing: '-0.03em' }}
          >
            Broker emails answered.
            <br />
            <span className="text-cyan">Loads confirmed.</span>
            <br />
            While you sleep.
          </h1>

          <p className="text-[18px] text-white/55 max-w-xl mx-auto mb-10 leading-relaxed">
            Olink Dispatch reads every broker email, drafts a professional reply in seconds,
            and queues anything needing your eyes — so you never miss a load opportunity.
          </p>

          <div className="flex items-center justify-center gap-4">
            <Link
              href="/register"
              className="inline-flex items-center gap-2 bg-cyan hover:bg-cyan-dim text-black font-bold px-7 py-3.5 rounded-lg text-[15px] transition-colors"
            >
              Start free trial
              <ArrowRight size={16} />
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center gap-2 border border-white/10 hover:border-white/20 text-white/70 hover:text-white px-7 py-3.5 rounded-lg text-[15px] transition-colors"
            >
              Sign in to console
            </Link>
          </div>
        </div>
      </section>

      {/* Stats bar */}
      <section className="border-y border-white/5 bg-white/[0.02] py-10 px-6">
        <div className="max-w-4xl mx-auto grid grid-cols-2 md:grid-cols-4 gap-8 text-center">
          {[
            { value: '< 3s', label: 'AI reply time' },
            { value: '24 / 7', label: 'Email monitoring' },
            { value: '100%', label: 'Audit trail logged' },
            { value: '0', label: 'Missed load offers' },
          ].map(s => (
            <div key={s.label}>
              <div className="text-[32px] font-extrabold text-cyan tracking-tight">{s.value}</div>
              <div className="text-[13px] text-white/45 mt-1">{s.label}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Features */}
      <section className="py-28 px-6">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-16">
            <p className="text-[12px] font-semibold uppercase tracking-widest text-cyan/70 mb-3">What it does</p>
            <h2 className="text-[36px] font-bold tracking-tight">Everything dispatch. One platform.</h2>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
            {[
              {
                icon: <Mail size={20} className="text-cyan" />,
                title: 'AI Email Auto-Reply',
                desc: 'Gemini reads every broker email, classifies intent, and drafts a professional reply using only your verified carrier data — MC#, DOT, insurance URLs, truck availability.',
              },
              {
                icon: <Inbox size={20} className="text-cyan" />,
                title: 'Approval Queue',
                desc: 'Load offers and rate confirmations land in your review queue. Edit the AI draft or approve with one click. Nothing sends without your sign-off.',
              },
              {
                icon: <MapPin size={20} className="text-cyan" />,
                title: 'Live Driver Map',
                desc: 'Real-time GPS pings from drivers on the road. See ETAs, load status, and last-check timestamps on a live map without calling anyone.',
              },
              {
                icon: <FileText size={20} className="text-cyan" />,
                title: 'Settlements & Payroll',
                desc: 'Auto-pull completed loads per driver, add deductions (fuel cards, insurance, advances), generate a settlement PDF in one click.',
              },
              {
                icon: <TrendingUp size={20} className="text-cyan" />,
                title: 'Load Management',
                desc: 'Create loads, assign drivers, track status from Available → Dispatched → In Transit → Delivered. Upload rate confirmations and BOLs per load.',
              },
              {
                icon: <Users size={20} className="text-cyan" />,
                title: 'Driver PWA',
                desc: 'Drivers get a mobile web app to log fuel, view load instructions, report status, and confirm delivery — no app store required.',
              },
            ].map(f => (
              <div
                key={f.title}
                className="border border-white/6 bg-white/[0.025] rounded-xl p-6 hover:border-cyan/20 hover:bg-cyan/[0.03] transition-colors"
              >
                <div className="w-10 h-10 rounded-lg bg-cyan/8 border border-cyan/15 flex items-center justify-center mb-4">
                  {f.icon}
                </div>
                <h3 className="font-semibold text-[15px] mb-2">{f.title}</h3>
                <p className="text-[13px] text-white/45 leading-relaxed">{f.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="py-24 px-6 border-t border-white/5">
        <div className="max-w-3xl mx-auto">
          <div className="text-center mb-16">
            <p className="text-[12px] font-semibold uppercase tracking-widest text-cyan/70 mb-3">How it works</p>
            <h2 className="text-[36px] font-bold tracking-tight">Set up in under 10 minutes</h2>
          </div>

          <div className="space-y-6">
            {[
              {
                step: '01',
                icon: <Truck size={18} className="text-cyan" />,
                title: 'Connect your carrier profile',
                desc: 'Add your MC#, DOT, insurance certificate URL, and dispatch email. Olink uses these — and only these — when drafting broker replies.',
              },
              {
                step: '02',
                icon: <Mail size={18} className="text-cyan" />,
                title: 'Link your Gmail inbox',
                desc: 'OAuth one-click. Olink monitors inbound emails via Gmail API + Pub/Sub. Broker messages are classified in real time.',
              },
              {
                step: '03',
                icon: <CheckSquare size={18} className="text-cyan" />,
                title: 'Approve, edit, or let it fly',
                desc: 'Info requests and check calls auto-send. Load offers queue for your review. You stay in control of every load commitment.',
              },
            ].map((s, i) => (
              <div key={s.step} className="flex gap-6 p-6 border border-white/6 bg-white/[0.02] rounded-xl">
                <div className="flex-shrink-0 w-10 h-10 rounded-lg bg-cyan/8 border border-cyan/15 flex items-center justify-center">
                  {s.icon}
                </div>
                <div>
                  <div className="flex items-center gap-2 mb-1.5">
                    <span className="text-[11px] font-mono text-cyan/50">{s.step}</span>
                    <h3 className="font-semibold text-[15px]">{s.title}</h3>
                  </div>
                  <p className="text-[13px] text-white/45 leading-relaxed">{s.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Trust bar */}
      <section className="py-20 px-6 border-t border-white/5 bg-white/[0.01]">
        <div className="max-w-4xl mx-auto">
          <div className="grid md:grid-cols-3 gap-8">
            {[
              {
                icon: <Shield size={20} className="text-cyan" />,
                title: 'Data you control',
                desc: 'The AI only quotes field values stored in your carrier profile. It never invents MC numbers, rates, or driver names.',
              },
              {
                icon: <Zap size={20} className="text-cyan" />,
                title: 'Full audit trail',
                desc: 'Every agent action is logged — who drafted what, when it was approved, what was sent. Exportable on demand.',
              },
              {
                icon: <Clock size={20} className="text-cyan" />,
                title: 'Always-on monitoring',
                desc: 'Gmail inbox watched 24/7 via Pub/Sub push. Watch tokens auto-renew. No cron jobs to babysit.',
              },
            ].map(t => (
              <div key={t.title} className="flex gap-4">
                <div className="flex-shrink-0 w-9 h-9 rounded-lg bg-cyan/8 border border-cyan/15 flex items-center justify-center">
                  {t.icon}
                </div>
                <div>
                  <h3 className="font-semibold text-[14px] mb-1">{t.title}</h3>
                  <p className="text-[13px] text-white/40 leading-relaxed">{t.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-28 px-6 border-t border-white/5">
        <div className="max-w-2xl mx-auto text-center">
          <div className="w-14 h-14 rounded-2xl bg-cyan/10 border border-cyan/20 flex items-center justify-center mx-auto mb-8">
            <Truck size={24} className="text-cyan" />
          </div>
          <h2 className="text-[40px] font-extrabold tracking-tight mb-4" style={{ letterSpacing: '-0.02em' }}>
            Ready to automate dispatch?
          </h2>
          <p className="text-[16px] text-white/50 mb-10">
            Join carriers already handling broker emails with AI. Free to start — no credit card required.
          </p>
          <div className="flex items-center justify-center gap-4">
            <Link
              href="/register"
              className="inline-flex items-center gap-2 bg-cyan hover:bg-cyan-dim text-black font-bold px-8 py-4 rounded-lg text-[15px] transition-colors"
            >
              Create your account
              <ArrowRight size={16} />
            </Link>
            <Link
              href="/login"
              className="text-[14px] text-white/50 hover:text-white transition-colors"
            >
              Already have an account →
            </Link>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-white/5 py-10 px-6">
        <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Truck size={14} className="text-cyan/60" />
            <span className="text-[13px] font-semibold text-white/40">Olink Dispatch</span>
          </div>
          <p className="text-[12px] text-white/25">
            Built by Olink Technologies · dispatch.olinkgo.us
          </p>
          <div className="flex items-center gap-5">
            <Link href="/login" className="text-[12px] text-white/30 hover:text-white/60 transition-colors">Sign in</Link>
            <Link href="/register" className="text-[12px] text-white/30 hover:text-white/60 transition-colors">Register</Link>
          </div>
        </div>
      </footer>

    </div>
  )
}
