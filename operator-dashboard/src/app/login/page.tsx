'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Truck, Bot, Eye, EyeOff, AlertCircle, Mail, MapPin, FileText, ArrowRight } from 'lucide-react'
import { api } from '@/lib/api'

export default function LoginPage() {
  const router = useRouter()
  const [email,    setEmail]    = useState('')
  const [password, setPassword] = useState('')
  const [showPw,   setShowPw]   = useState(false)
  const [loading,  setLoading]  = useState(false)
  const [error,    setError]    = useState<string | null>(null)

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
    <div className="min-h-screen flex">

      {/* ── Left panel ── */}
      <div
        className="hidden lg:flex lg:w-[55%] flex-col justify-between p-12 relative overflow-hidden"
        style={{ background: 'linear-gradient(135deg, #030712 0%, #0a1628 50%, #030e1f 100%)' }}
      >
        {/* Subtle grid */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            backgroundImage: 'linear-gradient(rgba(6,182,212,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(6,182,212,0.04) 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />

        {/* Glow orb */}
        <div
          className="absolute top-0 left-0 w-[500px] h-[500px] rounded-full pointer-events-none opacity-20"
          style={{ background: 'radial-gradient(circle, #06B6D4 0%, transparent 70%)', transform: 'translate(-30%, -30%)' }}
        />

        {/* Logo */}
        <div className="relative flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-cyan/10 border border-cyan/25 flex items-center justify-center">
            <Truck size={17} className="text-cyan" />
          </div>
          <div>
            <p className="text-[15px] font-bold text-white leading-tight">Olink Dispatch</p>
            <p className="text-[11px] text-white/35 leading-tight">Operator Console</p>
          </div>
        </div>

        {/* Main copy */}
        <div className="relative">
          <h2
            className="text-[42px] font-extrabold text-white leading-[1.1] mb-6"
            style={{ letterSpacing: '-0.02em' }}
          >
            Your AI dispatcher
            <br />
            <span className="text-cyan">never sleeps.</span>
          </h2>
          <p className="text-[15px] text-white/45 leading-relaxed max-w-xs mb-10">
            Broker emails answered, loads queued for review, and drivers tracked —
            all from one console.
          </p>

          {/* Feature bullets */}
          <div className="space-y-4">
            {[
              { icon: <Mail size={15} className="text-cyan" />,    text: 'AI reads & replies to broker emails in seconds' },
              { icon: <MapPin size={15} className="text-cyan" />,  text: 'Live driver map with GPS pings' },
              { icon: <FileText size={15} className="text-cyan" />, text: 'One-click settlements & driver payroll' },
            ].map(f => (
              <div key={f.text} className="flex items-center gap-3">
                <div className="w-7 h-7 rounded bg-cyan/8 border border-cyan/15 flex items-center justify-center flex-shrink-0">
                  {f.icon}
                </div>
                <span className="text-[13px] text-white/55">{f.text}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Bottom AI note */}
        <div className="relative flex items-center gap-2 px-4 py-3 rounded-xl border border-cyan/10 bg-cyan/5 w-fit">
          <Bot size={13} className="text-cyan flex-shrink-0" />
          <span className="text-[12px] text-white/45">Multi-agent pipeline · Gemini + Gmail API</span>
        </div>
      </div>

      {/* ── Right panel (form) ── */}
      <div className="flex-1 flex items-center justify-center p-8 bg-bg">
        <div className="w-full max-w-sm">

          {/* Mobile logo */}
          <div className="flex lg:hidden items-center gap-2.5 mb-10">
            <div className="w-8 h-8 rounded-lg bg-cyan/10 border border-cyan/30 flex items-center justify-center">
              <Truck size={15} className="text-cyan" />
            </div>
            <span className="font-bold text-[15px]">Olink Dispatch</span>
          </div>

          <h1 className="text-[26px] font-bold text-t-primary mb-1 tracking-tight">Welcome back</h1>
          <p className="text-[13px] text-t-subtle mb-8">Sign in to your dispatch console</p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-[11px] font-semibold text-t-subtle uppercase tracking-wider mb-1.5">
                Email address
              </label>
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                required
                autoComplete="email"
                placeholder="operator@carrier.com"
                className="w-full bg-raised border border-border rounded-md px-3 py-2.5 text-[13px] text-t-primary placeholder:text-t-subtle outline-none focus:border-cyan transition-colors"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-[11px] font-semibold text-t-subtle uppercase tracking-wider">
                  Password
                </label>
              </div>
              <div className="relative">
                <input
                  type={showPw ? 'text' : 'password'}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                  placeholder="••••••••"
                  className="w-full bg-raised border border-border rounded-md px-3 py-2.5 pr-10 text-[13px] text-t-primary placeholder:text-t-subtle outline-none focus:border-cyan transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPw(v => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-t-subtle hover:text-t-primary transition-colors"
                >
                  {showPw ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </div>

            {error && (
              <div className="flex items-center gap-2 px-3 py-2.5 bg-critical/10 border border-critical/30 rounded-md text-[12px] text-critical">
                <AlertCircle size={13} className="flex-shrink-0" />
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || !email || !password}
              className="w-full bg-cyan hover:bg-cyan-dim text-black font-bold py-3 rounded-md text-[14px] transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 mt-2"
            >
              {loading ? (
                <>
                  <span className="w-3.5 h-3.5 border-2 border-black/30 border-t-black rounded-full animate-spin" />
                  Signing in…
                </>
              ) : (
                <>
                  Sign in
                  <ArrowRight size={14} />
                </>
              )}
            </button>
          </form>

          <p className="text-center text-[12px] text-t-subtle mt-6">
            New carrier?{' '}
            <Link href="/register" className="text-cyan hover:underline font-medium">
              Create a free account
            </Link>
          </p>

          <div className="mt-8 pt-6 border-t border-border">
            <p className="text-[11px] text-t-subtle text-center">
              By signing in you agree to Olink&apos;s terms of service.
              <br />
              Built by{' '}
              <span className="text-t-muted">Olink Technologies</span>
            </p>
          </div>
        </div>
      </div>

    </div>
  )
}
