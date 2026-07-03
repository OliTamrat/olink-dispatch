'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Truck, Eye, EyeOff, AlertCircle, ArrowUpRight, CheckCircle2 } from 'lucide-react'
import { api } from '@/lib/api'

interface FormState {
  company_name: string; mc_number: string; dot_number: string; dispatch_email: string
  full_name: string; email: string; phone: string; password: string
  subscription_tier: string
}

const inputCls = 'w-full rounded-lg px-[13px] h-[40px] text-[13px] text-gray-900 placeholder:text-gray-300 outline-none transition-all'
const inputStyle: React.CSSProperties = { background: '#f9fafb', border: '1.5px solid #e5e7eb' }

function focusBorder(e: React.FocusEvent<HTMLInputElement>) {
  e.currentTarget.style.borderColor = '#0a0908'
  e.currentTarget.style.boxShadow = '0 0 0 3px rgba(10,9,8,0.06)'
}
function blurBorder(e: React.FocusEvent<HTMLInputElement>) {
  e.currentTarget.style.borderColor = '#e5e7eb'
  e.currentTarget.style.boxShadow = 'none'
}

export default function RegisterPage() {
  const router = useRouter()
  const [form, setForm] = useState<FormState>({
    company_name: '', mc_number: '', dot_number: '', dispatch_email: '',
    full_name: '', email: '', phone: '', password: '', subscription_tier: 'trial',
  })
  const [showPw,  setShowPw]  = useState(false)
  const [loading, setLoading] = useState(false)
  const [error,   setError]   = useState<string | null>(null)
  const [plans,   setPlans]   = useState<import('@/lib/api').Plan[]>([])

  useEffect(() => {
    api.plans().then(r => setPlans(r.plans)).catch(() => {})
  }, [])

  function set(k: keyof FormState, v: string) { setForm(f => ({ ...f, [k]: v })) }

  const videoRef = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    const onTime = () => {
      if (v.duration && v.currentTime >= v.duration - 0.3) {
        v.currentTime = 0
        v.play()
      }
    }
    v.addEventListener('timeupdate', onTime)
    return () => v.removeEventListener('timeupdate', onTime)
  }, [])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      const { access_token } = await api.register(form)
      localStorage.setItem('olink_token', access_token)
      const me = await api.me()
      localStorage.setItem('olink_user', me.full_name)
      localStorage.setItem('olink_carrier', me.carrier_name)
      router.replace('/dashboard')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex" style={{ fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif" }}>

      {/* ── Left: Video panel ── */}
      <div className="hidden lg:flex lg:w-[55%] relative overflow-hidden">
        <video
          ref={videoRef}
          autoPlay muted playsInline
          className="absolute inset-0 w-full h-full object-cover"
        >
          <source src="/hero-web.mp4" type="video/mp4" />
        </video>

        <div className="absolute inset-0" style={{ background: 'linear-gradient(to right, rgba(10,9,8,0.3) 0%, rgba(10,9,8,0.1) 50%, rgba(10,9,8,0.5) 100%)' }} />

        <div className="relative z-10 flex flex-col justify-between p-12 w-full">
          {/* Top: Logo */}
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: 'rgba(255,255,255,0.15)', backdropFilter: 'blur(12px)' }}>
              <Truck size={18} color="white" />
            </div>
            <div>
              <p className="text-[16px] font-bold text-white leading-tight">Olink Dispatch</p>
              <p className="text-[11px] text-white/50 leading-tight">AI-Powered Fleet Management</p>
            </div>
          </div>

          {/* Bottom: Social proof */}
          <div className="space-y-8">
            <div>
              <h2 className="text-[28px] font-extrabold text-white leading-tight" style={{ letterSpacing: '-0.03em' }}>
                Get your fleet on<br />autopilot in 2 minutes.
              </h2>
              <p className="text-[14px] text-white/60 mt-3 max-w-md leading-relaxed">
                Join carriers who save 15+ hours a week on email management with AI-powered dispatch.
              </p>
            </div>

            <div className="space-y-3">
              {[
                'AI reads & responds to broker emails',
                'Rate intelligence with lane history',
                'Driver management & live GPS tracking',
                'Payroll, settlements & document storage',
              ].map(item => (
                <div key={item} className="flex items-center gap-3">
                  <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
                  <span className="text-[13px] text-white/80">{item}</span>
                </div>
              ))}
            </div>

            <div className="flex items-center gap-4 pt-2">
              <div className="px-4 py-2 rounded-lg" style={{ background: 'rgba(255,255,255,0.08)' }}>
                <p className="text-[20px] font-bold text-white">$100</p>
                <p className="text-[10px] text-white/40 uppercase tracking-wider">per truck / mo</p>
              </div>
              <div className="px-4 py-2 rounded-lg" style={{ background: 'rgba(255,255,255,0.08)' }}>
                <p className="text-[20px] font-bold text-white">14 days</p>
                <p className="text-[10px] text-white/40 uppercase tracking-wider">free trial</p>
              </div>
              <div className="px-4 py-2 rounded-lg" style={{ background: 'rgba(255,255,255,0.08)' }}>
                <p className="text-[20px] font-bold text-white">No CC</p>
                <p className="text-[10px] text-white/40 uppercase tracking-wider">required</p>
              </div>
            </div>

            <p className="text-[11px] text-white/25">
              © 2026 Olink Technologies · olinkgo.us
            </p>
          </div>
        </div>
      </div>

      {/* ── Right: Form panel ── */}
      <div className="flex-1 flex items-center justify-center px-6 relative overflow-hidden" style={{ background: '#0a0908' }}>
        {/* Mobile video background (visible below lg) */}
        <video
          autoPlay muted loop playsInline
          className="absolute inset-0 w-full h-full object-cover lg:hidden"
          style={{ opacity: 0.3 }}
        >
          <source src="/hero-web.mp4" type="video/mp4" />
        </video>
        <div className="absolute inset-0 lg:hidden" style={{ background: 'rgba(10,9,8,0.5)' }} />
        <div
          className="w-full max-w-md rounded-2xl px-7 py-8 relative z-10"
          style={{
            background: 'rgba(255,255,255,0.97)',
            backdropFilter: 'blur(20px)',
            boxShadow: '0 32px 80px rgba(0,0,0,0.15), 0 0 0 1px rgba(0,0,0,0.04)',
          }}
        >
          {/* Header: logo + title inline */}
          <div className="flex items-center gap-3 mb-5">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ background: '#0a0908' }}>
              <Truck size={15} color="white" />
            </div>
            <div>
              <h1 className="text-[20px] font-extrabold text-gray-900 leading-tight" style={{ letterSpacing: '-0.03em' }}>Create your account</h1>
              <p className="text-[11px] text-gray-400 leading-tight">Get your fleet on Olink Dispatch in 2 minutes</p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">

            {/* ── Carrier Info ── */}
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-gray-400 mb-1.5">
                Carrier Info
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-0.5">
                    Company Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text" required placeholder="Nehm Trucking LLC"
                    value={form.company_name} onChange={e => set('company_name', e.target.value)}
                    className={inputCls} style={inputStyle}
                    onFocus={focusBorder} onBlur={blurBorder}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-0.5">
                    Dispatch Email <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="email" required placeholder="dispatch@yourcompany.com"
                    value={form.dispatch_email} onChange={e => set('dispatch_email', e.target.value)}
                    className={inputCls} style={inputStyle}
                    onFocus={focusBorder} onBlur={blurBorder}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-0.5">MC Number</label>
                  <input
                    type="text" placeholder="MC-123456"
                    value={form.mc_number} onChange={e => set('mc_number', e.target.value)}
                    className={inputCls} style={inputStyle}
                    onFocus={focusBorder} onBlur={blurBorder}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-0.5">DOT Number</label>
                  <input
                    type="text" placeholder="1234567"
                    value={form.dot_number} onChange={e => set('dot_number', e.target.value)}
                    className={inputCls} style={inputStyle}
                    onFocus={focusBorder} onBlur={blurBorder}
                  />
                </div>
              </div>
            </div>

            {/* Divider */}
            <div className="h-px" style={{ background: '#f0f0f0' }} />

            {/* ── Owner / Admin ── */}
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-gray-400 mb-1.5">
                Owner / Admin
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-0.5">
                    Full Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text" required placeholder="Ayele Kassaye"
                    value={form.full_name} onChange={e => set('full_name', e.target.value)}
                    className={inputCls} style={inputStyle}
                    onFocus={focusBorder} onBlur={blurBorder}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-0.5">Phone</label>
                  <input
                    type="tel" placeholder="+1 (202) 555-0100"
                    value={form.phone} onChange={e => set('phone', e.target.value)}
                    className={inputCls} style={inputStyle}
                    onFocus={focusBorder} onBlur={blurBorder}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-0.5">
                    Login Email <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="email" required placeholder="you@example.com"
                    value={form.email} onChange={e => set('email', e.target.value)}
                    className={inputCls} style={inputStyle}
                    onFocus={focusBorder} onBlur={blurBorder}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-0.5">
                    Password <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type={showPw ? 'text' : 'password'}
                      required placeholder="••••••••"
                      value={form.password} onChange={e => set('password', e.target.value)}
                      className={inputCls + ' pr-11'} style={inputStyle}
                      onFocus={focusBorder} onBlur={blurBorder}
                    />
                    <button type="button" onClick={() => setShowPw(v => !v)}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-300 hover:text-gray-600 transition-colors">
                      {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Divider */}
            <div className="h-px" style={{ background: '#f0f0f0' }} />

            {/* ── Plan ── */}
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-gray-400 mb-1.5">
                Choose your plan
              </p>
              <div className="space-y-2">
                {/* Free trial option */}
                <button
                  type="button"
                  onClick={() => set('subscription_tier', 'trial')}
                  className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-left transition-all"
                  style={{
                    background: form.subscription_tier === 'trial' ? '#0a0908' : '#f9fafb',
                    border: `1.5px solid ${form.subscription_tier === 'trial' ? '#0a0908' : '#e5e7eb'}`,
                  }}
                >
                  <div>
                    <p className="text-[13px] font-bold" style={{ color: form.subscription_tier === 'trial' ? '#fff' : '#111827' }}>
                      Free 14-day trial
                    </p>
                    <p className="text-[11px]" style={{ color: form.subscription_tier === 'trial' ? 'rgba(255,255,255,0.6)' : '#9ca3af' }}>
                      Full access · no credit card · pick a plan later
                    </p>
                  </div>
                  {form.subscription_tier === 'trial' && <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />}
                </button>

                {/* Paid plans */}
                {plans.map(p => {
                  const selected = form.subscription_tier === p.id
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => set('subscription_tier', p.id)}
                      className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-left transition-all"
                      style={{
                        background: selected ? '#0a0908' : '#f9fafb',
                        border: `1.5px solid ${selected ? '#0a0908' : '#e5e7eb'}`,
                      }}
                    >
                      <div>
                        <p className="text-[13px] font-bold" style={{ color: selected ? '#fff' : '#111827' }}>
                          {p.name} <span className="font-normal" style={{ color: selected ? 'rgba(255,255,255,0.6)' : '#9ca3af' }}>· {p.truck_range}</span>
                        </p>
                        <p className="text-[11px]" style={{ color: selected ? 'rgba(255,255,255,0.6)' : '#9ca3af' }}>
                          ${p.monthly_price}/mo · or ${p.yearly_price}/yr
                        </p>
                      </div>
                      {selected && <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />}
                    </button>
                  )
                })}
              </div>
              <p className="text-[11px] text-gray-400 mt-2">
                You won&apos;t be charged now — billing starts when you activate a plan from Settings.
              </p>
            </div>

            {error && (
              <div className="flex items-center gap-3 px-3 py-2 rounded-lg text-[12px]"
                style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#dc2626' }}>
                <AlertCircle size={13} className="flex-shrink-0" />
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || !form.company_name || !form.dispatch_email || !form.full_name || !form.email || !form.password}
              className="w-full inline-flex items-center justify-between rounded-full font-semibold text-[14px] transition-all hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
              style={{ background: '#0a0908', color: '#fff', padding: '10px 10px 10px 22px' }}
            >
              {loading ? (
                <span className="flex items-center gap-3 mx-auto">
                  <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Creating account...
                </span>
              ) : (
                <>
                  <span>Create account</span>
                  <span className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0" style={{ background: 'rgba(255,255,255,0.15)' }}>
                    <ArrowUpRight size={16} />
                  </span>
                </>
              )}
            </button>
          </form>

          <p className="text-center text-[13px] text-gray-400 mt-6">
            Already have an account?{' '}
            <Link href="/login" className="font-semibold text-gray-900 hover:underline">
              Sign in
            </Link>
          </p>

          <p className="text-center text-[11px] text-gray-300 mt-3">
            Free 14-day trial · No credit card required
          </p>

          {/* Mobile app download */}
          <div className="mt-5 pt-4 border-t border-gray-100">
            <p className="text-center text-[11px] text-gray-400 uppercase tracking-wider font-semibold mb-3">Get the mobile app</p>
            <div className="flex justify-center gap-3">
              <a href="#" className="flex items-center gap-2 px-4 py-2.5 rounded-xl transition-all hover:scale-105" style={{ background: 'linear-gradient(135deg, #1a1a2e 0%, #16213e 100%)' }}>
                <svg viewBox="0 0 24 24" className="w-5 h-5" style={{ fill: '#A2AAAD' }}><path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.8-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M13 3.5c.73-.83 1.94-1.46 2.94-1.5.13 1.17-.34 2.35-1.04 3.19-.69.85-1.83 1.51-2.95 1.42-.15-1.15.41-2.35 1.05-3.11z"/></svg>
                <div>
                  <div className="text-[8px] text-white/50 leading-none">Download on the</div>
                  <div className="text-[12px] text-white font-semibold leading-tight">App Store</div>
                </div>
              </a>
              <a href="#" className="flex items-center gap-2 px-4 py-2.5 rounded-xl transition-all hover:scale-105" style={{ background: 'linear-gradient(135deg, #01875f 0%, #00a86b 100%)' }}>
                <svg viewBox="0 0 24 24" className="w-5 h-5"><path fill="#EA4335" d="M3.61 1.81L13.79 12 3.61 22.19a1 1 0 01-.61-.92V2.73a1 1 0 01.61-.92z"/><path fill="#FBBC04" d="M17.5 8.5L14.5 10.8 13.79 12l.71 1.2 2.99 2.3 3.51-2.03a1 1 0 000-1.73L17.5 8.5z"/><path fill="#4285F4" d="M3.61 22.19L14.5 13.2l3 2.3-11.77 6.81a1 1 0 01-.12-.12z"/><path fill="#34A853" d="M14.5 10.8L3.61 1.81a.87.87 0 01.12-.12L15.5 8.5l-1 2.3z"/></svg>
                <div>
                  <div className="text-[8px] text-white/70 leading-none">Get it on</div>
                  <div className="text-[12px] text-white font-semibold leading-tight">Google Play</div>
                </div>
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
