'use client'

import { Suspense, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { Eye, EyeOff } from 'lucide-react'
import { api, type InvitePreview, type StaffRole } from '@/lib/api'
import { cn } from '@/lib/utils'
import {
  AuthShell, BrandHeadline, MobileWordmark, Field, ErrorNote, Spinner, fieldCls, primaryWide,
} from '@/components/auth/AuthShell'

type Lang = 'en' | 'es'

// Dispatchers are often Spanish-speaking — the first page a new employee sees is bilingual.
const STRINGS = {
  en: {
    loading: 'Checking your invitation…',
    eyebrow: 'Invitation',
    headLead: 'Calm control',
    headRest: 'for the people who keep trucks moving.',
    asideBody: 'Your team runs dispatch on Olink: broker email, loads, drivers and pay in one place.',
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
    eyebrow: 'Invitación',
    headLead: 'Control sereno',
    headRest: 'para quienes mantienen los camiones en marcha.',
    asideBody: 'Tu equipo despacha con Olink: correos de brokers, cargas, conductores y pagos en un solo lugar.',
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
    <AuthShell
      aside={
        <>
          <BrandHeadline lead={t.headLead} rest={t.headRest} />
          <p className="text-[15px] text-t-muted mt-5 max-w-[46ch] leading-relaxed">{t.asideBody}</p>
          <p className="eyebrow mt-8">© 2026 Olink Technologies · olinkgo.us</p>
        </>
      }
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0"><MobileWordmark /></div>
        <div className="ml-auto inline-flex p-[3px] rounded-[10px] border border-border bg-surface" role="group" aria-label="Language">
          {(['en', 'es'] as const).map(l => (
            <button key={l} type="button" onClick={() => setLang(l)} aria-pressed={lang === l}
              className={cn(
                'px-2.5 py-1 rounded-[7px] font-mono text-[11px] tracking-[0.1em] transition-colors',
                lang === l ? 'bg-raised text-t-primary' : 'text-t-subtle hover:text-t-primary',
              )}>
              {l.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      {loadErr ? (
        <>
          <h1 className="font-display text-[34px] leading-[1.05] text-t-primary mt-6 mb-5">{t.invalidTitle}</h1>
          <ErrorNote>{loadErr}</ErrorNote>
        </>
      ) : !invite ? (
        <div className="mt-6 space-y-3" aria-label={t.loading}>
          <div className="skeleton h-9 w-3/4 rounded-lg" />
          <div className="skeleton h-4 w-2/3" />
          <p className="text-[13.5px] text-t-subtle pt-2">{t.loading}</p>
        </div>
      ) : (
        <>
          <p className="eyebrow mt-6 mb-3">{t.eyebrow}</p>
          <h1 className="font-display text-[34px] leading-[1.05] text-t-primary">{t.title(invite.carrier_name)}</h1>
          <p className="text-[14px] text-t-subtle mt-2 mb-8">{t.subtitle(t.roles[invite.role])}</p>

          <form onSubmit={submit} className="space-y-4">
            <Field label={t.email}>
              <input className={fieldCls} value={invite.email} disabled />
            </Field>

            {!invite.has_account && (
              <Field label={t.name}>
                <input className={fieldCls} value={name} onChange={e => setName(e.target.value)} required autoComplete="name" />
              </Field>
            )}

            <Field
              label={invite.has_account ? t.existingPassword : t.newPassword}
              hint={invite.has_account ? t.existingHint : undefined}
            >
              <div className="relative">
                <input className={`${fieldCls} pr-11`}
                  type={showPw ? 'text' : 'password'} value={pw} onChange={e => setPw(e.target.value)} required
                  autoComplete={invite.has_account ? 'current-password' : 'new-password'}
                  placeholder={invite.has_account ? '••••••••' : t.newPasswordHint} />
                <button type="button" onClick={() => setShowPw(v => !v)}
                  aria-label={showPw ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-t-subtle hover:text-t-primary transition-colors">
                  {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </Field>

            {!invite.has_account && (
              <Field label={t.confirm}>
                <input className={fieldCls} type={showPw ? 'text' : 'password'}
                  value={pw2} onChange={e => setPw2(e.target.value)} required autoComplete="new-password" />
              </Field>
            )}

            {error && <ErrorNote>{error}</ErrorNote>}

            <button type="submit" disabled={busy || !pw} className={`${primaryWide} mt-2`}>
              {busy ? <><Spinner /> {t.submitting}</> : t.submit}
            </button>
          </form>

          <p className="text-[12.5px] text-t-subtle mt-5 text-center">{t.expires(expires)}</p>
        </>
      )}

      <p className="text-center text-[13.5px] text-t-subtle mt-6">
        {t.haveAccount}{' '}
        <Link href="/login" className="text-accent hover:underline">{t.signIn}</Link>
      </p>
    </AuthShell>
  )
}

export default function AcceptInvitePage() {
  return (
    <Suspense fallback={null}>
      <AcceptInvite />
    </Suspense>
  )
}
