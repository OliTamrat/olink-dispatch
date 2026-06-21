'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Truck, Eye, EyeOff, AlertCircle, ArrowUpRight, Shield, Zap, BarChart3 } from 'lucide-react'
import { api } from '@/lib/api'

export default function LoginPage() {
  const router = useRouter()
  const [email,    setEmail]    = useState('')
  const [password, setPassword] = useState('')
  const [showPw,   setShowPw]   = useState(false)
  const [loading,  setLoading]  = useState(false)
  const [error,    setError]    = useState<string | null>(null)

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
      const { access_token } = await api.login(email, password)
      localStorage.setItem('olink_token', access_token)
      const me = await api.me()
      localStorage.setItem('olink_user', me.full_name)
      localStorage.setItem('olink_carrier', me.carrier_name)
      router.replace('/dashboard')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed')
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

        {/* Subtle gradient for text readability */}
        <div className="absolute inset-0" style={{ background: 'linear-gradient(to right, rgba(10,9,8,0.3) 0%, rgba(10,9,8,0.1) 50%, rgba(10,9,8,0.5) 100%)' }} />

        {/* Overlay content */}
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

          {/* Bottom: Value props */}
          <div className="space-y-8">
            <div>
              <h2 className="text-[32px] font-extrabold text-white leading-tight" style={{ letterSpacing: '-0.03em' }}>
                Your fleet,<br />fully automated.
              </h2>
              <p className="text-[14px] text-white/60 mt-3 max-w-md leading-relaxed">
                AI reads broker emails, drafts replies, and manages your loads — so you can focus on driving revenue.
              </p>
            </div>

            <div className="flex gap-6">
              {[
                { icon: Zap,       label: 'AI Email Agent',     desc: 'Auto-classify & draft' },
                { icon: Shield,    label: 'Rate Intelligence',  desc: 'Lane history & counters' },
                { icon: BarChart3, label: 'Live Fleet Map',     desc: 'Real-time GPS tracking' },
              ].map(f => (
                <div key={f.label} className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ background: 'rgba(255,255,255,0.1)' }}>
                    <f.icon size={14} className="text-white/80" />
                  </div>
                  <div>
                    <p className="text-[12px] font-semibold text-white">{f.label}</p>
                    <p className="text-[11px] text-white/40">{f.desc}</p>
                  </div>
                </div>
              ))}
            </div>

            <p className="text-[11px] text-white/25">
              © 2026 Olink Technologies · olinkgo.us
            </p>
          </div>
        </div>
      </div>

      {/* ── Right: Form panel ── */}
      <div className="flex-1 flex items-center justify-center px-6 py-12 relative overflow-hidden" style={{ background: '#0a0908' }}>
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
          className="w-full max-w-sm rounded-2xl p-8 relative z-10"
          style={{
            background: 'rgba(255,255,255,0.97)',
            backdropFilter: 'blur(20px)',
            boxShadow: '0 32px 80px rgba(0,0,0,0.15), 0 0 0 1px rgba(0,0,0,0.04)',
          }}
        >
          {/* Logo */}
          <div className="flex items-center gap-2.5 mb-8">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: '#0a0908' }}>
              <Truck size={15} color="white" />
            </div>
            <div>
              <p className="text-[14px] font-bold text-gray-900 leading-tight">Olink Dispatch</p>
              <p className="text-[11px] text-gray-400 leading-tight">Operator Console</p>
            </div>
          </div>

          <h1 className="text-[26px] font-extrabold text-gray-900 mb-1" style={{ letterSpacing: '-0.03em' }}>
            Welcome back
          </h1>
          <p className="text-[13px] text-gray-400 mb-7">Sign in to your dispatch console</p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                Email address
              </label>
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                required
                autoComplete="email"
                placeholder="operator@carrier.com"
                className="w-full rounded-xl px-4 py-3 text-[13px] text-gray-900 placeholder:text-gray-300 outline-none transition-all"
                style={{ background: '#f9fafb', border: '1.5px solid #e5e7eb' }}
                onFocus={e => { e.currentTarget.style.borderColor = '#0a0908'; e.currentTarget.style.boxShadow = '0 0 0 3px rgba(10,9,8,0.06)' }}
                onBlur={e => { e.currentTarget.style.borderColor = '#e5e7eb'; e.currentTarget.style.boxShadow = 'none' }}
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  type={showPw ? 'text' : 'password'}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                  placeholder="••••••••"
                  className="w-full rounded-xl px-4 py-3 pr-11 text-[13px] text-gray-900 placeholder:text-gray-300 outline-none transition-all"
                  style={{ background: '#f9fafb', border: '1.5px solid #e5e7eb' }}
                  onFocus={e => { e.currentTarget.style.borderColor = '#0a0908'; e.currentTarget.style.boxShadow = '0 0 0 3px rgba(10,9,8,0.06)' }}
                  onBlur={e => { e.currentTarget.style.borderColor = '#e5e7eb'; e.currentTarget.style.boxShadow = 'none' }}
                />
                <button
                  type="button"
                  onClick={() => setShowPw(v => !v)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-300 hover:text-gray-600 transition-colors"
                >
                  {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            {error && (
              <div className="flex items-center gap-2 px-4 py-3 rounded-xl text-[13px]"
                style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#dc2626' }}>
                <AlertCircle size={14} className="flex-shrink-0" />
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || !email || !password}
              className="w-full inline-flex items-center justify-between rounded-full font-semibold text-[14px] transition-all hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed mt-2"
              style={{ background: '#0a0908', color: '#fff', padding: '11px 11px 11px 22px' }}
            >
              {loading ? (
                <span className="flex items-center gap-2 mx-auto">
                  <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Signing in...
                </span>
              ) : (
                <>
                  <span>Sign in</span>
                  <span className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0" style={{ background: 'rgba(255,255,255,0.15)' }}>
                    <ArrowUpRight size={16} />
                  </span>
                </>
              )}
            </button>
          </form>

          <p className="text-center text-[13px] text-gray-400 mt-6">
            New carrier?{' '}
            <Link href="/register" className="font-semibold text-gray-900 hover:underline">
              Create a free account
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}
