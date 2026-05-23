'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Truck, Bot, Eye, EyeOff, AlertCircle } from 'lucide-react'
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
      // Fetch user profile and store for header display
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
    <div className="min-h-screen bg-bg flex items-center justify-center p-4">
      {/* Background grid */}
      <div
        className="fixed inset-0 opacity-[0.03] pointer-events-none"
        style={{ backgroundImage: 'linear-gradient(#fff 1px,transparent 1px),linear-gradient(90deg,#fff 1px,transparent 1px)', backgroundSize: '48px 48px' }}
      />

      <div className="relative w-full max-w-sm">
        {/* Logo */}
        <div className="flex items-center justify-center gap-2.5 mb-8">
          <div className="w-9 h-9 rounded-lg bg-cyan/10 border border-cyan/30 flex items-center justify-center">
            <Truck size={18} className="text-cyan" />
          </div>
          <div>
            <p className="text-[15px] font-bold text-t-primary leading-tight">Olink Dispatch</p>
            <p className="text-[11px] text-t-subtle leading-tight">Operator Console</p>
          </div>
        </div>

        {/* Card */}
        <div className="bg-card border border-border rounded-xl p-6 shadow-2xl">
          <h1 className="text-[18px] font-semibold text-t-primary mb-1">Sign in</h1>
          <p className="text-[13px] text-t-subtle mb-6">Access your dispatch dashboard</p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-[11px] font-semibold text-t-subtle uppercase tracking-wider mb-1.5">
                Email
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
              <label className="block text-[11px] font-semibold text-t-subtle uppercase tracking-wider mb-1.5">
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
                <AlertCircle size={13} />
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || !email || !password}
              className="w-full bg-cyan hover:bg-cyan-dim text-black font-semibold py-2.5 rounded-md text-[13px] transition-colors disabled:opacity-50 disabled:cursor-not-allowed mt-2"
            >
              {loading ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
        </div>

        <p className="text-center text-[12px] text-t-subtle mt-4">
          New carrier?{' '}
          <Link href="/register" className="text-cyan hover:underline">Create an account</Link>
        </p>

        {/* AI note */}
        <div className="flex items-center justify-center gap-1.5 mt-4 text-[11px] text-t-subtle">
          <Bot size={11} className="text-ai" />
          <span>AI pipeline active · Multi-agent dispatch</span>
        </div>
      </div>
    </div>
  )
}
