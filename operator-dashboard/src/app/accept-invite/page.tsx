'use client'

import { Suspense, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { AlertCircle, ArrowUpRight, Eye, EyeOff, Truck } from 'lucide-react'
import { api, type InvitePreview, type StaffRole } from '@/lib/api'

type Lang = 'en' | 'es'

// Dispatchers are often Spanish-speaking — the first page a new employee sees is bilingual.
const STRINGS = {
  en: {
    loading: 'Checking your invitation…',
    invalidTitle: 'Invite not valid',
    title: (c: string) => `Join ${c}`,
    subtitle: (r: string) => `You've been invited to Olink Dispatch as ${r}.`,
    name: 'Your name',
    email: 'Email',
    newPassword: 'Create a password',
    newPasswordHint: 'At least 8 characters',
    confirm: 'Confirm password',
    existingPassword: 'Your Olink password',
    existingHint: 'You already have an Olink account with this email. Enter its password to add this company.',
    mismatch: "Passwords don't match.",
    tooShort: 'Password must be at least 8 characters.',
    submit: 'Accept and sign in',
    submitting: 'Joining…',
    expires: (d: string) => `This invitation expires on ${d}.`,
    haveAccount: 'Already joined?',
    signIn: 'Sign in',
    roles: {
      owner: 'an owner', dispatcher: 'a dispatcher', driver_manager: 'a driver manager',
      accountant: 'an accountant', read_only: 'a read-only member',
    } as Record<StaffRole, string>,
  },
  es: {
    loading: 'Verificando tu invitación…',
    invalidTitle: 'Invitación no válida',
    title: (c: string) => `Únete a ${c}`,
    subtitle: (r: string) => `Te invitaron a Olink Dispatch como ${r}.`,
    name: 'Tu nombre',
    email: 'Correo electrónico',
    newPassword: 'Crea una contraseña',
    newPasswordHint: 'Mínimo 8 caracteres',
    confirm: 'Confirma la contraseña',
    existingPassword: 'Tu contraseña de Olink',
    existingHint: 'Ya tienes una cuenta de Olink con este correo. Ingresa su contraseña para agregar esta empresa.',
    mismatch: 'Las contraseñas no coinciden.',
    tooShort: 'La contraseña debe tener al menos 8 caracteres.',
    submit: 'Aceptar e iniciar sesión',
    submitting: 'Uniéndote…',
    expires: (d: string) => `Esta invitación vence el ${d}.`,
    haveAccount: '¿Ya te uniste?',
    signIn: 'Inicia sesión',
    roles: {
      owner: 'propietario', dispatcher: 'despachador', driver_manager: 'gerente de conductores',
      accountant: 'contador', read_only: 'miembro de solo lectura',
    } as Record<StaffRole, string>,
  },
}

const inputStyle = { background: '#f9fafb', border: '1.5px solid #e5e7eb' }
const inputCls = 'w-full rounded-xl px-4 py-3 text-[13px] text-gray-900 placeholder:text-gray-300 outline-none transition-all'
const labelCls = 'block text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1.5'

function AcceptInvite() {
  const router = useRouter()
  const token = useSearchParams().get('token') ?? ''

  const [lang, setLang] = useState<Lang>('en')
  const t = STRINGS[lang]

  const [invite,  setInvite]  = useState<InvitePreview | null>(null)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [name,    setName]    = useState('')
  const [pw,      setPw]      = useState('')
  const [pw2,     setPw2]     = useState('')
  const [showPw,  setShowPw]  = useState(false)
  const [busy,    setBusy]    = useState(false)
  const [error,   setError]   = useState<string | null>(null)

  useEffect(() => {
    if (typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('es')) setLang('es')
  }, [])

  useEffect(() => {
    if (!token) { setLoadErr('This invite link is incomplete. Open the link from your email again.'); return }
    api.invitePreview(token)
      .then(inv => { setInvite(inv); setName(inv.full_name) })
      .catch(e => setLoadErr((e as Error).message))
  }, [token])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!invite) return
    setError(null)
    if (!invite.has_account) {
      if (pw.length < 8) { setError(t.tooShort); return }
      if (pw !== pw2) { setError(t.mismatch); return }
    }
    setBusy(true)
    try {
      const res = await api.acceptInvite({ token, password: pw, full_name: name.trim() })
      localStorage.setItem('olink_token', res.access_token)
      const me = await api.me()
      localStorage.setItem('olink_user', me.full_name)
      localStorage.setItem('olink_carrier', me.carrier_name)
      router.replace('/dashboard')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  const expires = invite
    ? new Date(invite.expires_at).toLocaleDateString(lang === 'es' ? 'es-US' : 'en-US', { month: 'long', day: 'numeric', year: 'numeric' })
    : ''

  return (
    <div className="min-h-screen flex items-center justify-center px-6 py-12"
      style={{ background: '#0a0908', fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif" }}>
      <div className="w-full max-w-sm rounded-2xl p-8"
        style={{ background: 'rgba(255,255,255,0.97)', boxShadow: '0 32px 80px rgba(0,0,0,0.15)' }}>

        <div className="flex items-center justify-between mb-8">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: '#0a0908' }}>
              <Truck size={15} color="white" />
            </div>
            <p className="text-[14px] font-bold text-gray-900">Olink Dispatch</p>
          </div>
          <div className="flex rounded-full p-0.5 text-[11px] font-semibold" style={{ background: '#f3f4f6' }}>
            {(['en', 'es'] as const).map(l => (
              <button key={l} type="button" onClick={() => setLang(l)}
                className="px-2.5 py-1 rounded-full transition-colors"
                style={lang === l ? { background: '#0a0908', color: '#fff' } : { color: '#6b7280' }}>
                {l.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        {loadErr ? (
          <>
            <h1 className="text-[22px] font-extrabold text-gray-900 mb-3">{t.invalidTitle}</h1>
            <div className="flex items-start gap-2 px-4 py-3 rounded-xl text-[13px]"
              style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#dc2626' }}>
              <AlertCircle size={14} className="flex-shrink-0 mt-0.5" /> {loadErr}
            </div>
          </>
        ) : !invite ? (
          <p className="text-[13px] text-gray-400">{t.loading}</p>
        ) : (
          <>
            <h1 className="text-[24px] font-extrabold text-gray-900 mb-1" style={{ letterSpacing: '-0.03em' }}>
              {t.title(invite.carrier_name)}
            </h1>
            <p className="text-[13px] text-gray-500 mb-6">{t.subtitle(t.roles[invite.role])}</p>

            <form onSubmit={submit} className="space-y-4">
              <div>
                <label className={labelCls}>{t.email}</label>
                <input className={inputCls} style={{ ...inputStyle, color: '#6b7280' }} value={invite.email} disabled />
              </div>

              {!invite.has_account && (
                <div>
                  <label className={labelCls}>{t.name}</label>
                  <input className={inputCls} style={inputStyle} value={name} onChange={e => setName(e.target.value)} required autoComplete="name" />
                </div>
              )}

              <div>
                <label className={labelCls}>{invite.has_account ? t.existingPassword : t.newPassword}</label>
                <div className="relative">
                  <input className={`${inputCls} pr-11`} style={inputStyle}
                    type={showPw ? 'text' : 'password'} value={pw} onChange={e => setPw(e.target.value)} required
                    autoComplete={invite.has_account ? 'current-password' : 'new-password'}
                    placeholder={invite.has_account ? '••••••••' : t.newPasswordHint} />
                  <button type="button" onClick={() => setShowPw(v => !v)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-300 hover:text-gray-600 transition-colors">
                    {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
                {invite.has_account && <p className="text-[11px] text-gray-400 mt-1.5">{t.existingHint}</p>}
              </div>

              {!invite.has_account && (
                <div>
                  <label className={labelCls}>{t.confirm}</label>
                  <input className={inputCls} style={inputStyle} type={showPw ? 'text' : 'password'}
                    value={pw2} onChange={e => setPw2(e.target.value)} required autoComplete="new-password" />
                </div>
              )}

              {error && (
                <div className="flex items-center gap-2 px-4 py-3 rounded-xl text-[13px]"
                  style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#dc2626' }}>
                  <AlertCircle size={14} className="flex-shrink-0" /> {error}
                </div>
              )}

              <button type="submit" disabled={busy || !pw}
                className="w-full inline-flex items-center justify-between rounded-full font-semibold text-[14px] transition-all hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed mt-2"
                style={{ background: '#0a0908', color: '#fff', padding: '11px 11px 11px 22px' }}>
                <span>{busy ? t.submitting : t.submit}</span>
                <span className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0" style={{ background: 'rgba(255,255,255,0.15)' }}>
                  <ArrowUpRight size={16} />
                </span>
              </button>
            </form>

            <p className="text-[11px] text-gray-400 mt-5 text-center">{t.expires(expires)}</p>
          </>
        )}

        <p className="text-center text-[13px] text-gray-400 mt-6">
          {t.haveAccount}{' '}
          <Link href="/login" className="font-semibold text-gray-900 hover:underline">{t.signIn}</Link>
        </p>
      </div>
    </div>
  )
}

export default function AcceptInvitePage() {
  return (
    <Suspense fallback={null}>
      <AcceptInvite />
    </Suspense>
  )
}
