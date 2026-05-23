'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Truck, Bot, Eye, EyeOff, AlertCircle, ChevronRight } from 'lucide-react'
import { api } from '@/lib/api'

interface Field { label: string; key: keyof FormState; type?: string; placeholder: string; required?: boolean }

interface FormState {
  company_name: string
  mc_number: string
  dot_number: string
  dispatch_email: string
  full_name: string
  email: string
  phone: string
  password: string
}

const CARRIER_FIELDS: Field[] = [
  { label: 'Company Name',     key: 'company_name',    placeholder: 'Nehim Trucking LLC',              required: true },
  { label: 'MC Number',        key: 'mc_number',       placeholder: 'MC-123456' },
  { label: 'DOT Number',       key: 'dot_number',      placeholder: '1234567' },
  { label: 'Dispatch Email',   key: 'dispatch_email',  placeholder: 'dispatch@yourcompany.com', type: 'email', required: true },
]

const OWNER_FIELDS: Field[] = [
  { label: 'Your Full Name',   key: 'full_name',       placeholder: 'Ayele Kassaye',                   required: true },
  { label: 'Login Email',      key: 'email',           placeholder: 'you@example.com', type: 'email',  required: true },
  { label: 'Phone',            key: 'phone',           placeholder: '+1 (202) 555-0100', type: 'tel' },
  { label: 'Password',         key: 'password',        placeholder: '••••••••',        type: 'password', required: true },
]

const inputCls = 'w-full bg-raised border border-border rounded-md px-3 py-2.5 text-[13px] text-t-primary placeholder:text-t-subtle outline-none focus:border-cyan transition-colors'
const labelCls = 'block text-[11px] font-semibold text-t-subtle uppercase tracking-wider mb-1.5'

export default function RegisterPage() {
  const router = useRouter()
  const [form, setForm] = useState<FormState>({
    company_name: '', mc_number: '', dot_number: '', dispatch_email: '',
    full_name: '', email: '', phone: '', password: '',
  })
  const [showPw, setShowPw]   = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)

  function set(k: keyof FormState, v: string) {
    setForm(f => ({ ...f, [k]: v }))
  }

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

  function renderField(f: Field) {
    const isPassword = f.key === 'password'
    return (
      <div key={f.key}>
        <label className={labelCls}>{f.label}{f.required && <span className="text-critical ml-0.5">*</span>}</label>
        <div className="relative">
          <input
            type={isPassword ? (showPw ? 'text' : 'password') : (f.type ?? 'text')}
            placeholder={f.placeholder}
            required={f.required}
            value={form[f.key]}
            onChange={e => set(f.key, e.target.value)}
            className={inputCls + (isPassword ? ' pr-10' : '')}
          />
          {isPassword && (
            <button type="button" onClick={() => setShowPw(v => !v)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-t-subtle hover:text-t-primary transition-colors">
              {showPw ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-bg flex items-center justify-center p-4">
      <div
        className="fixed inset-0 opacity-[0.03] pointer-events-none"
        style={{ backgroundImage: 'linear-gradient(#fff 1px,transparent 1px),linear-gradient(90deg,#fff 1px,transparent 1px)', backgroundSize: '48px 48px' }}
      />

      <div className="relative w-full max-w-md">
        {/* Logo */}
        <div className="flex items-center justify-center gap-2.5 mb-8">
          <div className="w-9 h-9 rounded-lg bg-cyan/10 border border-cyan/30 flex items-center justify-center">
            <Truck size={18} className="text-cyan" />
          </div>
          <div>
            <p className="text-[15px] font-bold text-t-primary leading-tight">Olink Dispatch</p>
            <p className="text-[11px] text-t-subtle leading-tight">New Carrier Signup</p>
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl p-6 shadow-2xl">
          <h1 className="text-[18px] font-semibold text-t-primary mb-1">Create your account</h1>
          <p className="text-[13px] text-t-subtle mb-6">Get your fleet on Olink Dispatch in 2 minutes</p>

          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Carrier section */}
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-cyan mb-3">Carrier Info</p>
              <div className="space-y-3">
                {CARRIER_FIELDS.map(renderField)}
              </div>
            </div>

            <div className="border-t border-border" />

            {/* Owner section */}
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-cyan mb-3">Owner / Admin</p>
              <div className="space-y-3">
                {OWNER_FIELDS.map(renderField)}
              </div>
            </div>

            <p className="text-[11px] text-t-subtle">
              Dispatch email is the Gmail inbox where broker emails arrive. Login email is for the dashboard.
            </p>

            {error && (
              <div className="flex items-center gap-2 px-3 py-2.5 bg-critical/10 border border-critical/30 rounded-md text-[12px] text-critical">
                <AlertCircle size={13} />
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || !form.company_name || !form.dispatch_email || !form.full_name || !form.email || !form.password}
              className="w-full flex items-center justify-center gap-2 bg-cyan hover:bg-cyan-dim text-black font-semibold py-2.5 rounded-md text-[13px] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? 'Creating account…' : <><span>Create account</span><ChevronRight size={14} /></>}
            </button>
          </form>
        </div>

        <p className="text-center text-[12px] text-t-subtle mt-4">
          Already have an account?{' '}
          <Link href="/login" className="text-cyan hover:underline">Sign in</Link>
        </p>

        <div className="flex items-center justify-center gap-1.5 mt-4 text-[11px] text-t-subtle">
          <Bot size={11} className="text-ai" />
          <span>14-day free trial · No credit card required</span>
        </div>
      </div>
    </div>
  )
}
